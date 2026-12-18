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
    translateButton: true,
    // Costs one model call per selection, so it is opt-in.
    autoTranslate: false,
    authMode: 'apiKey',
    helperUrl: 'http://127.0.0.1:9321',
    replyEnabled: true,
    replyTone: 'professional',
    replyLength: 'medium',
    replyHelperMode: true,
    replyHelperUrl: 'http://127.0.0.1:9322',
    replyHelperToken: '',
    completeViaHelper: false,
    projectIds: [],
    sources: {
      rag: true,
      tasks: true,
      behaviors: true,
      learnings: true,
      features: true,
      architecture: false,
      // Cross-project notes outrank the selected project's own docs, so it is opt-in.
      memory: false
    },
    groundedOnly: false,
    maxSnippets: 8,
    maxContextChars: 6000,
    maxContextSentences: 60,
    autoProjects: true,
    learnStyle: true,
    learnLanguage: 'Vietnamese'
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
  var REPLY_TONES = ['professional', 'friendly', 'direct', 'formal', 'concise', 'empathetic', 'casual'];
  var LENGTHS = ['short', 'medium', 'detailed'];
  var LEARN_LANGUAGES = ['Vietnamese', 'Chinese', 'Japanese', 'Korean', 'Thai', 'Indonesian', 'Spanish', 'French', 'German'];
  var REFINES = ['shorter', 'warmer', 'more-technical', 'ask-clarifying', 'bullets', 'more-formal'];
  var SOURCE_KEYS = ['rag', 'tasks', 'behaviors', 'learnings', 'features', 'architecture', 'memory'];

  function normalizeSources(input) {
    var out = {};
    SOURCE_KEYS.forEach(function (k) {
      out[k] = DEFAULTS.sources[k];
      if (input && typeof input === 'object' && input[k] !== undefined && input[k] !== null) {
        out[k] = !!input[k];
      }
    });
    return out;
  }

  function normalizeConfig(input) {
    var cfg = Object.assign({}, DEFAULTS);
    if (input && typeof input === 'object') {
      Object.keys(DEFAULTS).forEach(function (k) {
        if (k === 'sources') return;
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
    cfg.translateButton = cfg.translateButton !== false;
    cfg.autoTranslate = !!cfg.autoTranslate;
    cfg.authMode = cfg.authMode === 'ompGateway' ? 'ompGateway' : 'apiKey';
    cfg.helperUrl = String(cfg.helperUrl || DEFAULTS.helperUrl).trim().replace(/\/+$/, '');
    cfg.replyEnabled = cfg.replyEnabled !== false;
    cfg.replyTone = REPLY_TONES.indexOf(cfg.replyTone) !== -1 ? cfg.replyTone : DEFAULTS.replyTone;
    cfg.replyLength = LENGTHS.indexOf(cfg.replyLength) !== -1 ? cfg.replyLength : DEFAULTS.replyLength;
    cfg.replyHelperMode = !!cfg.replyHelperMode;
    cfg.replyHelperUrl = String(cfg.replyHelperUrl || DEFAULTS.replyHelperUrl).trim().replace(/\/+$/, '');
    cfg.replyHelperToken = String(cfg.replyHelperToken || '');
    cfg.completeViaHelper = !!cfg.completeViaHelper;
    cfg.projectIds = Array.isArray(cfg.projectIds)
      ? cfg.projectIds.map(function (p) { return String(p || '').trim(); })
        .filter(Boolean).filter(function (p, i, a) { return a.indexOf(p) === i; }).slice(0, 20)
      : [];
    cfg.sources = normalizeSources(input && input.sources);
    cfg.groundedOnly = !!cfg.groundedOnly;
    cfg.maxSnippets = Math.min(20, Math.max(1, Number(cfg.maxSnippets) || DEFAULTS.maxSnippets));
    cfg.maxContextChars = Math.min(20000, Math.max(1000, Number(cfg.maxContextChars) || DEFAULTS.maxContextChars));
    cfg.maxContextSentences = Math.min(200, Math.max(5, Number(cfg.maxContextSentences) || DEFAULTS.maxContextSentences));
    cfg.autoProjects = cfg.autoProjects !== false;
    cfg.learnStyle = cfg.learnStyle !== false;
    cfg.learnLanguage = LEARN_LANGUAGES.indexOf(cfg.learnLanguage) !== -1 ? cfg.learnLanguage : DEFAULTS.learnLanguage;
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
    REPLY_TONES: REPLY_TONES,
    LENGTHS: LENGTHS,
    LEARN_LANGUAGES: LEARN_LANGUAGES,
    REFINES: REFINES,
    SOURCE_KEYS: SOURCE_KEYS,
    normalizeSources: normalizeSources,
    normalizeConfig: normalizeConfig,
    chatUrl: chatUrl
  };
})(globalThis);
