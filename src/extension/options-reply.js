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
