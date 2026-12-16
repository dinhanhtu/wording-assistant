(function (root) {
  'use strict';
  var WA = root.WordingAssistant;
  if (!WA) return;
  var STORAGE_KEY = 'wording:config';
  var stored = {};
  try {
    stored = JSON.parse(root.localStorage.getItem(STORAGE_KEY) || '{}') || {};
  } catch (e) {}
  var injected = root.__WORDING_CONFIG__ && typeof root.__WORDING_CONFIG__ === 'object'
    ? root.__WORDING_CONFIG__ : {};
  var cfg = Object.assign({}, stored, injected);
  if (cfg.showSettingsButton === undefined) cfg.showSettingsButton = !root.__WORDING_NO_UI__;

  if (root.WordingNative && typeof root.WordingNative.complete === 'function') {
    WA.setTransport(function (req) {
      var payload = JSON.stringify({
        model: req.config.model,
        messages: req.messages
      });
      return Promise.resolve(root.WordingNative.complete(payload));
    });
  }

  function persist(next) {
    try { root.localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch (e) {}
  }

  WA.start(cfg);

  if (cfg.showSettingsButton && WA.openSettings && root.__wording && root.__wording.settings) {
    root.__wording.settings.mountBadge(function () {
      return WA.getConfig();
    }, function (next) {
      WA.configure(next);
      persist(WA.getConfig());
    });
  }
})(globalThis);
