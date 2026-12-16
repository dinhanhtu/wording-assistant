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
