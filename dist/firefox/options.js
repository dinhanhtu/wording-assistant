(function () {
  'use strict';
  var api = globalThis.browser || globalThis.chrome;
  var cfgMod = globalThis.__wording.config;
  var $ = function (id) { return document.getElementById(id); };
  var projects = [];
  var picked = [];

  function el(tag, props) { return Object.assign(document.createElement(tag), props || {}); }

  function ask(type, payload) {
    return Promise.resolve(api.runtime.sendMessage({ type: type, payload: payload })).then(function (resp) {
      if (!resp || !resp.ok) throw new Error((resp && resp.error) || 'No response');
      return resp.data;
    });
  }

  function fillSelect(id, values) {
    values.forEach(function (v) { $(id).appendChild(el('option', { value: v, textContent: v })); });
  }

  function checkbox(wrap, value, label, checked, cls) {
    var l = el('label', { className: 'check' });
    var cb = el('input', { type: 'checkbox', value: value, checked: checked });
    cb.className = cls;
    l.appendChild(cb);
    l.appendChild(document.createTextNode(label));
    wrap.appendChild(l);
  }

  function renderProjects() {
    var wrap = $('projectBoxes');
    while (wrap.firstChild) wrap.removeChild(wrap.firstChild);
    projects.forEach(function (p) {
      var id = p.id || p.name;
      checkbox(wrap, id, p.name || id, picked.indexOf(id) !== -1, 'proj');
    });
  }

  function loadProjects() {
    $('projectStatus').textContent = 'Loading...';
    return ask('reply:projects').then(function (list) {
      projects = list || [];
      renderProjects();
      $('projectStatus').textContent = projects.length + ' projects';
    }).catch(function (err) {
      $('projectStatus').textContent = 'Failed (is the helper running? save first): ' + String((err && err.message) || err);
    });
  }

  function refreshStyleStatus() {
    return ask('wording:style-get').then(function (s) {
      $('styleStatus').textContent = s.samples
        ? s.samples + ' sample' + (s.samples === 1 ? '' : 's') + ' learned, stored locally' + (s.ready ? '' : ' (not enough to use yet)')
        : 'Nothing learned yet';
    }).catch(function () { $('styleStatus').textContent = ''; });
  }

  function load(cfg) {
    $('replyEnabled').checked = cfg.replyEnabled;
    $('replyHelperMode').checked = cfg.replyHelperMode;
    $('replyHelperUrl').value = cfg.replyHelperUrl;
    $('replyHelperToken').value = cfg.replyHelperToken;
    $('replyTone').value = cfg.replyTone;
    $('replyLength').value = cfg.replyLength;
    $('maxSnippets').value = String(cfg.maxSnippets);
    $('maxContextChars').value = String(cfg.maxContextChars);
    $('maxContextSentences').value = String(cfg.maxContextSentences);
    $('autoProjects').checked = cfg.autoProjects;
    $('groundedOnly').checked = cfg.groundedOnly;
    $('learnStyle').checked = cfg.learnStyle;
    $('learnLanguage').value = cfg.learnLanguage;
    $('translateButton').checked = cfg.translateButton;
    $('autoTranslate').checked = cfg.autoTranslate;
    picked = (cfg.projectIds || []).slice();
    document.querySelectorAll('.src').forEach(function (cb) { cb.checked = !!cfg.sources[cb.value]; });
    renderProjects();
    refreshStyleStatus();
  }

  function collect() {
    var sources = {};
    document.querySelectorAll('.src').forEach(function (cb) { sources[cb.value] = cb.checked; });
    var ids = projects.length
      ? Array.prototype.map.call(document.querySelectorAll('.proj:checked'), function (cb) { return cb.value; })
      : picked;
    return {
      replyEnabled: $('replyEnabled').checked,
      replyHelperMode: $('replyHelperMode').checked,
      replyHelperUrl: $('replyHelperUrl').value,
      replyHelperToken: $('replyHelperToken').value,
      replyTone: $('replyTone').value,
      replyLength: $('replyLength').value,
      maxSnippets: Number($('maxSnippets').value),
      maxContextChars: Number($('maxContextChars').value),
      maxContextSentences: Number($('maxContextSentences').value),
      autoProjects: $('autoProjects').checked,
      groundedOnly: $('groundedOnly').checked,
      learnStyle: $('learnStyle').checked,
      learnLanguage: $('learnLanguage').value,
      translateButton: $('translateButton').checked,
      autoTranslate: $('autoTranslate').checked,
      sources: sources,
      projectIds: ids
    };
  }

  document.addEventListener('DOMContentLoaded', function () {
    fillSelect('replyTone', cfgMod.REPLY_TONES);
    fillSelect('replyLength', cfgMod.LENGTHS);
    fillSelect('learnLanguage', cfgMod.LEARN_LANGUAGES);
    cfgMod.SOURCE_KEYS.forEach(function (k) { checkbox($('sourceBoxes'), k, k, true, 'src'); });
    $('loadProjects').addEventListener('click', loadProjects);
    $('clearStyle').addEventListener('click', function () {
      ask('wording:style-clear').then(refreshStyleStatus);
    });
  });

  // options.js calls these when it loads and saves the shared config object.
  globalThis.__wordingOptionsHooks = { load: load, collect: collect };
})();

(function () {
  'use strict';
  var api = globalThis.browser || globalThis.chrome;
  var cfgMod = globalThis.__wording.config;
  var $ = function (id) { return document.getElementById(id); };
  var allModels = [];
  var loginId = null;
  var loginTimer = null;

  function setStatus(text) { $('status').textContent = text || ''; }

  function fillPresets() {
    var dl = $('model-presets');
    cfgMod.PRESETS.forEach(function (p) {
      var o = document.createElement('option');
      o.value = p;
      dl.appendChild(o);
    });
    var tone = $('tone');
    cfgMod.TONES.forEach(function (t) {
      var o = document.createElement('option');
      o.value = t;
      o.textContent = t;
      tone.appendChild(o);
    });
  }

  function updateAuthUi() {
    var oauth = $('authMode').value === 'ompGateway';
    $('oauthBox').style.display = oauth ? 'block' : 'none';
    $('modelPicker').style.display = oauth ? 'block' : 'none';
  }

  function load() {
    return Promise.resolve(api.storage.local.get('wordingConfig')).then(function (res) {
      var cfg = cfgMod.normalizeConfig(
        Object.assign({}, (res && res.wordingConfig) || {}, { showSettingsButton: false })
      );
      $('enabled').checked = cfg.enabled;
      $('selectionAction').checked = cfg.selectionAction;
      $('authMode').value = cfg.authMode;
      $('helperUrl').value = cfg.helperUrl;
      $('model').value = cfg.model;
      $('baseUrl').value = cfg.baseUrl;
      $('apiKey').value = cfg.apiKey;
      $('language').value = cfg.language;
      $('tone').value = cfg.tone;
      $('debounceMs').value = String(cfg.debounceMs);
      globalThis.__wordingOptionsHooks.load(cfg);
      updateAuthUi();
    });
  }

  function save() {
    return Promise.resolve(api.storage.local.get('wordingConfig')).then(function (res) {
      var merged = Object.assign({}, (res && res.wordingConfig) || {}, {
        enabled: $('enabled').checked,
        selectionAction: $('selectionAction').checked,
        authMode: $('authMode').value,
        helperUrl: $('helperUrl').value,
        model: $('model').value,
        baseUrl: $('baseUrl').value,
        apiKey: $('apiKey').value,
        language: $('language').value,
        tone: $('tone').value,
        debounceMs: Number($('debounceMs').value),
        showSettingsButton: false
      }, globalThis.__wordingOptionsHooks.collect());
      var cfg = cfgMod.normalizeConfig(merged);
      return Promise.resolve(api.storage.local.set({ wordingConfig: cfg })).then(function () {
        return cfg;
      });
    });
  }

  function testModel() {
    setStatus('Testing...');
    return save().then(function () {
      var messages = [
        { role: 'system', content: 'Reply with only the word OK.' },
        { role: 'user', content: 'Test' }
      ];
      return Promise.resolve(api.runtime.sendMessage({ type: 'wording:test', messages: messages }));
    }).then(function (resp) {
      if (!resp || !resp.ok) throw new Error((resp && resp.error) || 'No response');
      setStatus('OK: ' + String(resp.data).slice(0, 60));
    }).catch(function (err) {
      setStatus('Failed: ' + String((err && err.message) || err));
    });
  }

  function helperFetch(path, options) {
    var base = $('helperUrl').value.trim().replace(/\/+$/, '') || 'http://127.0.0.1:9321';
    return fetch(base + path, options).then(function (res) {
      return res.text().then(function (text) {
        var data;
        try { data = JSON.parse(text); } catch (e) { data = null; }
        if (!res.ok) {
          throw new Error((data && data.error) || ('helper HTTP ' + res.status));
        }
        return data;
      });
    });
  }

  function renderModelOptions(filterText) {
    var select = $('modelSelect');
    var filter = String(filterText || '').trim().toLowerCase();
    while (select.firstChild) select.removeChild(select.firstChild);
    var shown = 0;
    allModels.forEach(function (id) {
      if (filter && id.toLowerCase().indexOf(filter) === -1) return;
      var o = document.createElement('option');
      o.value = id;
      o.textContent = id;
      select.appendChild(o);
      shown++;
    });
    $('modelStatus').textContent = shown + ' of ' + allModels.length + ' models';
  }

  function loadModels() {
    $('modelStatus').textContent = 'Loading models...';
    return helperFetch('/models').then(function (data) {
      var list = (data && data.data) || [];
      allModels = list.map(function (m) { return String(m.id || ''); }).filter(Boolean).sort();
      renderModelOptions($('modelFilter').value);
      if (!$('model').value && allModels.length) $('model').value = allModels[0];
    }).catch(function (err) {
      $('modelStatus').textContent = 'Load failed: ' + String((err && err.message) || err);
    });
  }

  function renderProviders(providers) {
    var wrap = $('providerRows');
    while (wrap.firstChild) wrap.removeChild(wrap.firstChild);
    (providers || []).forEach(function (p) {
      var row = document.createElement('div');
      row.className = 'provider-row';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'Login ' + p.label;
      btn.addEventListener('click', function () { startLogin(p.id); });
      var st = document.createElement('span');
      st.className = 'provider-status';
      st.textContent = p.loggedIn ? 'logged in' : 'not logged in';
      row.appendChild(btn);
      row.appendChild(st);
      wrap.appendChild(row);
    });
  }

  function stopLoginPoll() {
    clearTimeout(loginTimer);
    loginTimer = null;
  }

  function updateLoginUi(session) {
    var progress = $('loginProgress');
    while (progress.firstChild) progress.removeChild(progress.firstChild);
    if (!session) return;
    if (session.instructions) {
      var instr = document.createElement('div');
      instr.textContent = session.instructions;
      progress.appendChild(instr);
    }
    if (session.url) {
      var link = document.createElement('a');
      link.href = session.url;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = 'Open login page';
      progress.appendChild(link);
    }
    if (session.running && !session.url && !session.prompt) {
      progress.appendChild(document.createTextNode('Starting login...'));
    }
    if (session.done) {
      progress.appendChild(document.createTextNode(session.status === 'done' ? 'Login complete.' : ('Login failed: ' + (session.error || session.status))));
    }
    var box = $('promptBox');
    if (session.prompt && !session.done) {
      box.style.display = 'block';
      $('promptLabel').textContent = session.prompt;
    } else {
      box.style.display = 'none';
    }
  }

  function pollLogin() {
    if (!loginId) return;
    helperFetch('/login/' + encodeURIComponent(loginId)).then(function (session) {
      updateLoginUi(session);
      if (session.done) {
        stopLoginPoll();
        if (session.status === 'done') {
          $('oauthStatus').textContent = 'Logged in. Refreshing models...';
          helperFetch('/providers?refresh=1').then(function (d) {
            renderProviders(d.providers || []);
            return loadModels();
          }).catch(function () {});
        }
        return;
      }
      loginTimer = setTimeout(pollLogin, 1200);
    }).catch(function (err) {
      $('loginProgress').textContent = 'Poll failed: ' + String((err && err.message) || err);
      stopLoginPoll();
    });
  }

  function startLogin(provider) {
    stopLoginPoll();
    $('loginBox').style.display = 'block';
    $('loginProgress').textContent = 'Starting login...';
    $('promptBox').style.display = 'none';
    helperFetch('/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: provider })
    }).then(function (session) {
      loginId = session.id;
      updateLoginUi(session);
      pollLogin();
    }).catch(function (err) {
      $('loginProgress').textContent = 'Login failed: ' + String((err && err.message) || err);
    });
  }

  function sendPrompt() {
    if (!loginId) return;
    var text = $('promptInput').value;
    helperFetch('/login/' + encodeURIComponent(loginId) + '/input', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: text })
    }).then(function (session) {
      $('promptInput').value = '';
      updateLoginUi(session);
    }).catch(function (err) {
      $('loginProgress').textContent = 'Input failed: ' + String((err && err.message) || err);
    });
  }

  function connectOauth() {
    $('oauthStatus').textContent = 'Connecting...';
    helperFetch('/config').then(function (cfg) {
      $('baseUrl').value = cfg.gatewayUrl || '';
      $('apiKey').value = cfg.gatewayToken || '';
      $('oauthStatus').textContent = 'Connected. Pick a model and Save.';
      renderProviders(cfg.providers || []);
      $('loginBox').style.display = 'block';
      return loadModels();
    }).catch(function (err) {
      $('oauthStatus').textContent = 'Connect failed (is the helper service running?): ' +
        String((err && err.message) || err);
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    fillPresets();
    load().catch(function (err) { setStatus('Load failed: ' + err.message); });
    $('authMode').addEventListener('change', updateAuthUi);
    $('save').addEventListener('click', function () {
      save().then(function () { setStatus('Saved'); })
        .catch(function (err) { setStatus('Save failed: ' + err.message); });
    });
    $('test').addEventListener('click', testModel);
    $('connectOauth').addEventListener('click', connectOauth);
    $('loadModels').addEventListener('click', loadModels);
    $('modelFilter').addEventListener('input', function () {
      renderModelOptions($('modelFilter').value);
    });
    $('modelSelect').addEventListener('change', function () {
      if ($('modelSelect').value) $('model').value = $('modelSelect').value;
    });
    $('promptSend').addEventListener('click', sendPrompt);
  });
})();
