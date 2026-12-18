(function () {
  'use strict';
  var api = globalThis.browser || globalThis.chrome;
  var W = globalThis.__wording;
  var cfgMod = W.config;
  var STYLE_KEY = 'wordingStyle';

  function extractContent(data) {
    if (!data) return null;
    if (typeof data === 'string') return data;
    var choice = data.choices && data.choices[0];
    var content = choice && choice.message ? choice.message.content : undefined;
    if (content === undefined && choice && choice.text !== undefined) content = choice.text;
    if (content === undefined) content = data.content;
    if (Array.isArray(content)) {
      return content.map(function (part) {
        return typeof part === 'string' ? part : (part && part.text ? part.text : '');
      }).join('');
    }
    return content;
  }

  async function getConfig() {
    var res = await api.storage.local.get('wordingConfig');
    return cfgMod.normalizeConfig((res && res.wordingConfig) || {});
  }

  // The options page copies the gateway URL and key into the config only when "Connect" is pressed; a config
  // saved without that step would otherwise send no key and every model call would fail with a bare 401.
  async function withGateway(cfg) {
    if (cfg.authMode !== 'ompGateway' || cfg.apiKey) return cfg;
    var res = await fetch(cfg.helperUrl.replace(/\/+$/, '') + '/config');
    if (!res.ok) throw new Error('OAuth helper /config failed (' + res.status + ')');
    var gw = await res.json();
    return Object.assign({}, cfg, { baseUrl: gw.gatewayUrl || cfg.baseUrl, apiKey: gw.gatewayToken || '' });
  }

  async function complete(msg) {
    var cfg = await withGateway(await getConfig());
    if (!cfg.enabled && msg.type !== 'wording:test') {
      throw new Error('Wording Assistant is disabled');
    }
    var url = cfgMod.chatUrl(cfg.baseUrl);
    var headers = { 'Content-Type': 'application/json' };
    if (cfg.apiKey) headers.Authorization = 'Bearer ' + cfg.apiKey;
    var body = { model: cfg.model, messages: msg.messages, temperature: 0.2 };
    var res = await fetch(url, { method: 'POST', headers: headers, body: JSON.stringify(body) });
    var text = await res.text();
    if (!res.ok) throw new Error('Model request failed (' + res.status + '): ' + text.slice(0, 200));
    var data;
    try { data = JSON.parse(text); } catch (e) { throw new Error('Endpoint returned non-JSON HTTP body'); }
    var content = extractContent(data);
    if (typeof content !== 'string') throw new Error('Model response is missing message content');
    return content;
  }

  // Style lives only in storage.local (never sync). Writes are serialized so two
  // fast focusouts cannot overwrite each other's read-modify-write.
  var styleQueue = Promise.resolve();

  async function getStyle() {
    var res = await api.storage.local.get(STYLE_KEY);
    return (res && res[STYLE_KEY]) || W.style.empty();
  }

  function observeStyle(msg) {
    styleQueue = styleQueue.then(async function () {
      var cfg = await getConfig();
      if (!cfg.enabled || cfg.learnStyle === false) return;
      var next = W.style.update(await getStyle(), String(msg.text || ''), msg.source, Date.now());
      var o = {};
      o[STYLE_KEY] = next;
      await api.storage.local.set(o);
    }).catch(function () {});
    return styleQueue;
  }

  function clearStyle() {
    styleQueue = styleQueue.then(function () { return api.storage.local.remove(STYLE_KEY); }).catch(function () {});
    return styleQueue;
  }

  async function replyHandle(kind, payload) {
    var cfg = await getConfig();
    if (kind === 'generate') {
      var summary = W.style.summary(await getStyle(), cfg);
      return W.replyService.generate(payload || {}, cfg, summary);
    }
    if (kind === 'projects') return W.replyService.projects(cfg);
    if (kind === 'health') return W.replyService.health(cfg);
    if (kind === 'setProjects') {
      var res = await api.storage.local.get('wordingConfig');
      var stored = Object.assign({}, (res && res.wordingConfig) || {}, {
        projectIds: Array.isArray(payload && payload.projectIds) ? payload.projectIds : []
      });
      await api.storage.local.set({ wordingConfig: stored });
      return true;
    }
    throw new Error('Unknown reply request: ' + kind);
  }

  async function handle(msg) {
    var type = msg.type;
    if (type === 'wording:complete' || type === 'wording:test') return complete(msg);
    if (type === 'wording:style-observe') { await observeStyle(msg.payload || {}); return true; }
    if (type === 'wording:style-clear') { await clearStyle(); return true; }
    if (type === 'wording:style-get') {
      await styleQueue;
      var p = await getStyle();
      return { samples: p.samples || 0, ready: !!W.style.describe(p) };
    }
    return replyHandle(type.slice('reply:'.length), msg.payload);
  }

  function handles(msg) {
    return !!msg && typeof msg.type === 'string' &&
      (msg.type.indexOf('wording:') === 0 || msg.type.indexOf('reply:') === 0);
  }

  api.runtime.onInstalled.addListener(function () {
    api.storage.local.get('wordingConfig').then(function (res) {
      if (!res || !res.wordingConfig) {
        api.storage.local.set({ wordingConfig: cfgMod.normalizeConfig({}) });
      }
    }).catch(function () {});
  });

  api.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!handles(msg)) return;
    handle(msg).then(function (data) {
      sendResponse({ ok: true, data: data });
    }).catch(function (err) {
      sendResponse({ ok: false, error: String((err && err.message) || err) });
    });
    return true;
  });
})();
