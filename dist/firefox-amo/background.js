(function (root) {
  'use strict';
  var W = (root.__wording = root.__wording || {});

  var DEFAULTS = {
    enabled: true,
    baseUrl: 'http://localhost:4000/v1',
    apiKey: '',
    model: 'qwen3.6-flash',
    language: 'auto',
    tone: 'neutral',
    debounceMs: 700,
    minChars: 6,
    maxIssues: 5,
    maxTextChars: 4000,
    showSettingsButton: false,
    shadowMode: 'closed',
    selectionAction: true,
    selectionMinChars: 4,
    authMode: 'apiKey',
    helperUrl: 'http://127.0.0.1:9321'
  };

  var PRESETS = [
    'qwen3.6-flash',
    'qwen-gw-32b',
    'qwen-gw-next-80b',
    'qwen-gw-235b',
    'qwen-gw-coder-next',
    'gemini-gw-2-5-flash',
    'gpt-4o-mini',
    'alibaba-token-plan/qwen3.6-flash',
    'alibaba-token-plan/qwen3.8-flash',
    'anthropic/claude-sonnet-5-5',
    'anthropic/claude-haiku-5-5',
    'google/gemini-3.7-flash'
  ];

  var TONES = ['neutral', 'professional', 'simple', 'casual', 'formal', 'meeting', 'concise', 'friendly', 'academic'];
  var REWRITE_TONES = ['professional', 'simple', 'casual', 'formal', 'meeting'];

  function normalizeConfig(input) {
    var cfg = Object.assign({}, DEFAULTS);
    if (input && typeof input === 'object') {
      Object.keys(DEFAULTS).forEach(function (k) {
        if (input[k] !== undefined && input[k] !== null) cfg[k] = input[k];
      });
    }
    cfg.enabled = !!cfg.enabled;
    cfg.baseUrl = String(cfg.baseUrl || '').trim();
    cfg.apiKey = String(cfg.apiKey || '');
    cfg.model = String(cfg.model || '').trim() || DEFAULTS.model;
    cfg.language = String(cfg.language || 'auto').trim() || 'auto';
    cfg.tone = TONES.indexOf(cfg.tone) !== -1 ? cfg.tone : DEFAULTS.tone;
    cfg.debounceMs = Math.min(10000, Math.max(50, Number(cfg.debounceMs) || DEFAULTS.debounceMs));
    cfg.minChars = Math.max(1, Number(cfg.minChars) || DEFAULTS.minChars);
    cfg.maxIssues = Math.min(20, Math.max(1, Number(cfg.maxIssues) || DEFAULTS.maxIssues));
    cfg.maxTextChars = Math.max(200, Number(cfg.maxTextChars) || DEFAULTS.maxTextChars);
    cfg.showSettingsButton = !!cfg.showSettingsButton;
    cfg.shadowMode = cfg.shadowMode === 'open' ? 'open' : 'closed';
    cfg.selectionAction = cfg.selectionAction !== false;
    cfg.selectionMinChars = Math.max(1, Number(cfg.selectionMinChars) || DEFAULTS.selectionMinChars);
    cfg.authMode = cfg.authMode === 'ompGateway' ? 'ompGateway' : 'apiKey';
    cfg.helperUrl = String(cfg.helperUrl || DEFAULTS.helperUrl).trim().replace(/\/+$/, '');
    return cfg;
  }

  function chatUrl(baseUrl) {
    var u = String(baseUrl || '').trim().replace(/\/+$/, '');
    if (!u) u = DEFAULTS.baseUrl;
    if (/\/chat\/completions$/.test(u)) return u;
    if (/\/v1$/.test(u)) return u + '/chat/completions';
    return u + '/v1/chat/completions';
  }

  W.config = {
    DEFAULTS: DEFAULTS,
    PRESETS: PRESETS,
    TONES: TONES,
    REWRITE_TONES: REWRITE_TONES,
    normalizeConfig: normalizeConfig,
    chatUrl: chatUrl
  };
})(globalThis);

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
