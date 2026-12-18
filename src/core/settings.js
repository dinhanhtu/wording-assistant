(function (root) {
  'use strict';
  var W = root.__wording;
  var host = null;
  var shadow = null;
  var panel = null;
  var saveCb = null;

  function panelStyle() {
    return [
      ':host{all:initial}',
      '.backdrop{position:fixed;inset:0;background:rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;z-index:2147483646;pointer-events:auto}',
      '.card{width:min(420px,calc(100vw - 32px));max-height:calc(100vh - 40px);overflow:auto;box-sizing:border-box;' +
        'background:#fff;color:#1f2328;border:1px solid #d0d7de;border-radius:10px;padding:16px;' +
        'box-shadow:0 12px 40px rgba(0,0,0,.25);font:13px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}',
      '@media (prefers-color-scheme: dark){.card{background:#1f2328;color:#e6edf3;border-color:#3d444d}}',
      'h2{margin:0 0 12px;font-size:15px}',
      'label{display:block;margin:8px 0 2px;font-size:12px;opacity:.85}',
      'input,select{width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #d0d7de;border-radius:6px;' +
        'font:inherit;background:#fff;color:inherit}',
      '@media (prefers-color-scheme: dark){input,select{background:#0d1117;border-color:#3d444d}}',
      '.row2{display:flex;gap:10px}.row2>div{flex:1}',
      '.check{display:flex;align-items:center;gap:6px;margin:4px 0}.check input{width:auto}',
      '.acts{display:flex;gap:8px;justify-content:flex-end;margin-top:14px}',
      'button{font:inherit;padding:5px 12px;border-radius:6px;border:1px solid #d0d7de;background:#f6f8fa;color:inherit;cursor:pointer}',
      '.primary{background:#1f883d;border-color:#1f883d;color:#fff}',
      '.hint{font-size:11px;opacity:.65;margin-top:3px}'
    ].join('\n');
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function field(labelText, input, hint) {
    var wrap = el('div');
    wrap.appendChild(el('label', null, labelText));
    wrap.appendChild(input);
    if (hint) wrap.appendChild(el('div', 'hint', hint));
    return wrap;
  }

  function ensure() {
    if (host) return;
    host = document.createElement('div');
    host.id = 'wording-settings-host';
    shadow = host.attachShadow({ mode: 'open' });
    var st = document.createElement('style');
    st.textContent = panelStyle();
    shadow.appendChild(st);
  }

  function checkbox(label, checked) {
    var input = el('input');
    input.type = 'checkbox';
    input.checked = !!checked;
    var wrap = el('label', 'check');
    wrap.appendChild(input);
    wrap.appendChild(document.createTextNode(' ' + label));
    return { wrap: wrap, input: input };
  }

  function buildPanel(cfg) {
    panel = el('div', 'backdrop');
    var card = el('div', 'card');
    card.appendChild(el('h2', null, 'Wording Assistant'));

    var enabled = el('input');
    enabled.type = 'checkbox';
    enabled.checked = !!cfg.enabled;
    var checkWrap = el('label', 'check');
    checkWrap.appendChild(enabled);
    checkWrap.appendChild(document.createTextNode(' Enable inline wording checks'));
    card.appendChild(checkWrap);

    var model = el('input');
    model.type = 'text';
    model.value = cfg.model;
    model.setAttribute('list', 'wording-models');
    var dl = el('datalist');
    dl.id = 'wording-models';
    W.config.PRESETS.forEach(function (p) {
      var o = document.createElement('option');
      o.value = p;
      dl.appendChild(o);
    });
    card.appendChild(field('Model', model, 'Any chat model id served by your OpenAI-compatible endpoint, e.g. qwen3.6-flash'));
    card.appendChild(dl);

    var baseUrl = el('input');
    baseUrl.type = 'url';
    baseUrl.value = cfg.baseUrl;
    card.appendChild(field('API base URL', baseUrl, 'OpenAI-compatible base URL, e.g. http://localhost:4000/v1'));

    var apiKey = el('input');
    apiKey.type = 'password';
    apiKey.value = cfg.apiKey;
    apiKey.autocomplete = 'off';
    card.appendChild(field('API key', apiKey, 'Sent as Authorization: Bearer <key>. Leave empty if not needed.'));

    var row2 = el('div', 'row2');
    var language = el('input');
    language.type = 'text';
    language.value = cfg.language;
    row2.appendChild(field('Language', language, 'auto or e.g. English'));
    var tone = document.createElement('select');
    W.config.TONES.forEach(function (t) {
      var o = document.createElement('option');
      o.value = t;
      o.textContent = t;
      if (t === cfg.tone) o.selected = true;
      tone.appendChild(o);
    });
    row2.appendChild(field('Tone', tone));
    card.appendChild(row2);

    var learnLang = document.createElement('select');
    W.config.LEARN_LANGUAGES.forEach(function (l) {
      var o = document.createElement('option');
      o.value = l;
      o.textContent = l;
      if (l === cfg.learnLanguage) o.selected = true;
      learnLang.appendChild(o);
    });
    card.appendChild(field('Learn: translate into', learnLang, 'Language for the Learn button translation and explanations'));

    var debounce = el('input');
    debounce.type = 'number';
    debounce.min = '50';
    debounce.step = '50';
    debounce.value = String(cfg.debounceMs);
    card.appendChild(field('Debounce (ms)', debounce));

    var translateButton = checkbox('Show a Translate button on selected text', cfg.translateButton);
    card.appendChild(translateButton.wrap);
    var autoTranslate = checkbox('Show the translation automatically when selecting (one model call per selection)', cfg.autoTranslate);
    card.appendChild(autoTranslate.wrap);
    var replyEnabled = checkbox('Show a Reply button on selected text', cfg.replyEnabled);
    card.appendChild(replyEnabled.wrap);
    var helperUrl = el('input');
    helperUrl.type = 'url';
    helperUrl.value = cfg.replyHelperUrl;
    card.appendChild(field('Reply helper URL', helperUrl, 'Local helper that retrieves project context (default http://127.0.0.1:9322)'));
    var helperToken = el('input');
    helperToken.type = 'password';
    helperToken.value = cfg.replyHelperToken;
    helperToken.autocomplete = 'off';
    card.appendChild(field('Reply helper token', helperToken));
    var row3 = el('div', 'row2');
    var maxChars = el('input');
    maxChars.type = 'number';
    maxChars.min = '1000';
    maxChars.max = '20000';
    maxChars.step = '500';
    maxChars.value = String(cfg.maxContextChars);
    row3.appendChild(field('Max context characters', maxChars));
    var maxSentences = el('input');
    maxSentences.type = 'number';
    maxSentences.min = '5';
    maxSentences.max = '200';
    maxSentences.step = '5';
    maxSentences.value = String(cfg.maxContextSentences);
    row3.appendChild(field('Max context sentences', maxSentences, 'Context is cut at a sentence end'));
    card.appendChild(row3);
    var learn = checkbox('Learn my writing style for replies (stored only in this browser)', cfg.learnStyle);
    card.appendChild(learn.wrap);
    var clear = el('button', null, 'Clear style data');
    clear.type = 'button';
    clear.addEventListener('click', function () {
      try { root.localStorage.removeItem('wording:style'); } catch (e) {}
      clear.textContent = 'Style data cleared';
    });
    card.appendChild(clear);

    var acts = el('div', 'acts');
    var cancel = el('button', null, 'Cancel');
    var save = el('button', 'primary', 'Save');
    acts.appendChild(cancel);
    acts.appendChild(save);
    card.appendChild(acts);
    panel.appendChild(card);

    cancel.addEventListener('click', close);
    panel.addEventListener('click', function (e) { if (e.target === panel) close(); });
    save.addEventListener('click', function () {
      var next = W.config.normalizeConfig({
        enabled: enabled.checked,
        replyEnabled: replyEnabled.input.checked,
        translateButton: translateButton.input.checked,
        autoTranslate: autoTranslate.input.checked,
        replyHelperUrl: helperUrl.value,
        replyHelperToken: helperToken.value,
        learnStyle: learn.input.checked,
        learnLanguage: learnLang.value,
        // Reply options this panel does not show must survive a save.
        replyHelperMode: cfg.replyHelperMode,
        replyTone: cfg.replyTone,
        replyLength: cfg.replyLength,
        projectIds: cfg.projectIds,
        sources: cfg.sources,
        autoProjects: cfg.autoProjects,
        groundedOnly: cfg.groundedOnly,
        maxSnippets: cfg.maxSnippets,
        maxContextChars: Number(maxChars.value),
        maxContextSentences: Number(maxSentences.value),
        model: model.value,
        baseUrl: baseUrl.value,
        apiKey: apiKey.value,
        language: language.value,
        tone: tone.value,
        debounceMs: Number(debounce.value)
      });
      var cb = saveCb;
      close();
      if (cb) cb(next);
    });
  }

  function close() {
    if (host && host.parentNode) host.parentNode.removeChild(host);
    host = null;
    shadow = null;
    panel = null;
    saveCb = null;
  }

  function open(cfg, onSave) {
    ensure();
    if (panel) {
      try { panel.remove(); } catch (e) {}
    }
    saveCb = onSave;
    buildPanel(W.config.normalizeConfig(cfg));
    shadow.appendChild(panel);
    if (!host.parentNode) (document.body || document.documentElement).appendChild(host);
  }

  function mountBadge(getConfig, onSave) {
    if (document.getElementById('wording-badge-host')) return;
    var bHost = document.createElement('div');
    bHost.id = 'wording-badge-host';
    var bShadow = bHost.attachShadow({ mode: 'open' });
    var st = document.createElement('style');
    st.textContent = ':host{all:initial}' +
      '.badge{position:fixed;right:14px;bottom:14px;width:30px;height:30px;border-radius:50%;' +
      'border:1px solid rgba(0,0,0,.2);background:#2f6fed;color:#fff;font:700 14px/1 system-ui,sans-serif;' +
      'cursor:pointer;opacity:.55;z-index:2147483645;box-shadow:0 2px 8px rgba(0,0,0,.2);pointer-events:auto}' +
      '.badge:hover{opacity:1}.badge.err{background:#d93025;opacity:1}';
    bShadow.appendChild(st);
    var btn = document.createElement('button');
    btn.className = 'badge';
    btn.type = 'button';
    btn.title = 'Wording Assistant settings';
    btn.textContent = 'W';
    btn.addEventListener('click', function () {
      open(getConfig(), function (next) { onSave(next); });
    });
    bShadow.appendChild(btn);
    (document.body || document.documentElement).appendChild(bHost);
    badgeBtn = btn;
  }

  var badgeBtn = null;
  // The badge is the only always-visible control, so it carries the last check's failure.
  function setBadgeError(message) {
    if (!badgeBtn) return;
    badgeBtn.classList.toggle('err', !!message);
    badgeBtn.textContent = message ? '!' : 'W';
    badgeBtn.title = message ? 'Wording check failed: ' + message : 'Wording Assistant settings';
  }

  W.settings = { open: open, close: close, mountBadge: mountBadge, setBadgeError: setBadgeError };
})(globalThis);
