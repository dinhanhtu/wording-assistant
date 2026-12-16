(function () {
  'use strict';
  var api = globalThis.browser || globalThis.chrome;
  var cfgMod = globalThis.__wording.config;
  var $ = function (id) { return document.getElementById(id); };

  function setStatus(text) {
    $('status').textContent = text || '';
  }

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

  function load() {
    return Promise.resolve(api.storage.local.get('wordingConfig')).then(function (res) {
      var cfg = cfgMod.normalizeConfig(
        Object.assign({}, (res && res.wordingConfig) || {}, { showSettingsButton: false })
      );
      $('enabled').checked = cfg.enabled;
      $('model').value = cfg.model;
      $('baseUrl').value = cfg.baseUrl;
      $('apiKey').value = cfg.apiKey;
      $('language').value = cfg.language;
      $('tone').value = cfg.tone;
      $('debounceMs').value = String(cfg.debounceMs);
    });
  }

  function save() {
    return Promise.resolve(api.storage.local.get('wordingConfig')).then(function (res) {
      var merged = Object.assign({}, (res && res.wordingConfig) || {}, {
        enabled: $('enabled').checked,
        model: $('model').value,
        baseUrl: $('baseUrl').value,
        apiKey: $('apiKey').value,
        language: $('language').value,
        tone: $('tone').value,
        debounceMs: Number($('debounceMs').value),
        showSettingsButton: false
      });
      var cfg = cfgMod.normalizeConfig(merged);
      return Promise.resolve(api.storage.local.set({ wordingConfig: cfg })).then(function () {
        return cfg;
      });
    });
  }

  function testModel() {
    setStatus('Testing...');
    return save().then(function (cfg) {
      var messages = [
        { role: 'system', content: 'Reply with only the word OK.' },
        { role: 'user', content: 'Test' }
      ];
      return Promise.resolve(api.runtime.sendMessage({ type: 'wording:test', messages: messages }));
    }).then(function (resp) {
      if (!resp || !resp.ok) throw new Error((resp && resp.error) || 'No response');
      setStatus('OK: ' + String(resp.content).slice(0, 60));
    }).catch(function (err) {
      setStatus('Failed: ' + String((err && err.message) || err));
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    fillPresets();
    load().catch(function (err) { setStatus('Load failed: ' + err.message); });
    $('save').addEventListener('click', function () {
      save().then(function () { setStatus('Saved'); })
        .catch(function (err) { setStatus('Save failed: ' + err.message); });
    });
    $('test').addEventListener('click', testModel);
  });
})();
