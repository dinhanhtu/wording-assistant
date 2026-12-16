(function () {
  'use strict';
  var api = globalThis.browser || globalThis.chrome;
  var cfgMod = globalThis.__wording.config;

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

  async function handle(msg) {
    if (!msg || (msg.type !== 'wording:complete' && msg.type !== 'wording:test')) return;
    var cfg = await getConfig();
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

  api.runtime.onInstalled.addListener(function () {
    api.storage.local.get('wordingConfig').then(function (res) {
      if (!res || !res.wordingConfig) {
        api.storage.local.set({ wordingConfig: cfgMod.normalizeConfig({}) });
      }
    }).catch(function () {});
  });

  api.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg || (msg.type !== 'wording:complete' && msg.type !== 'wording:test')) return;
    handle(msg).then(function (content) {
      sendResponse({ ok: true, content: content });
    }).catch(function (err) {
      sendResponse({ ok: false, error: String((err && err.message) || err) });
    });
    return true;
  });
})();
