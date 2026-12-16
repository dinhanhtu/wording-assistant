(function () {
  'use strict';
  var api = globalThis.browser || globalThis.chrome;
  var cfgMod = globalThis.__wording.config;
  var $ = function (id) { return document.getElementById(id); };

  function load() {
    return Promise.resolve(api.storage.local.get('wordingConfig')).then(function (res) {
      var cfg = cfgMod.normalizeConfig((res && res.wordingConfig) || {});
      $('enabled').checked = cfg.enabled;
      $('model').value = cfg.model;
    });
  }

  function save() {
    return Promise.resolve(api.storage.local.get('wordingConfig')).then(function (res) {
      var merged = Object.assign({}, (res && res.wordingConfig) || {}, {
        enabled: $('enabled').checked,
        model: $('model').value,
        showSettingsButton: false
      });
      var cfg = cfgMod.normalizeConfig(merged);
      return Promise.resolve(api.storage.local.set({ wordingConfig: cfg })).then(function () {
        $('status').textContent = 'Saved';
      });
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    var dl = $('model-presets');
    cfgMod.PRESETS.forEach(function (p) {
      var o = document.createElement('option');
      o.value = p;
      dl.appendChild(o);
    });
    load().catch(function () { $('status').textContent = 'Load failed'; });
    $('save').addEventListener('click', function () { save().catch(function () { $('status').textContent = 'Save failed'; }); });
    $('settings').addEventListener('click', function () {
      if (api.runtime.openOptionsPage) api.runtime.openOptionsPage();
    });
  });
})();
