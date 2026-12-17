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

  // A phone cannot reach the model, so wording checks go through the helper, which holds the endpoint and key.
  if (cfg.completeViaHelper && cfg.replyHelperUrl) {
    WA.setTransport(async function (req) {
      var c = WA.getConfig();
      var res = await fetch(c.replyHelperUrl + '/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Reply-Token': c.replyHelperToken },
        body: JSON.stringify({ messages: req.messages }),
        signal: req.signal
      });
      var data = await res.json().catch(function () { return null; });
      if (!res.ok || !data) throw new Error((data && data.error) || ('helper HTTP ' + res.status));
      return data.content;
    });
  } else if (root.WordingNative && typeof root.WordingNative.complete === 'function') {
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

  // Style stays in this origin's localStorage; only a derived summary is ever
  // placed in a reply prompt.
  var STYLE_KEY = 'wording:style';
  var W = root.__wording;
  function loadStyle() {
    try { return JSON.parse(root.localStorage.getItem(STYLE_KEY) || 'null') || W.style.empty(); } catch (e) { return W.style.empty(); }
  }
  W.style.setSink(function (text, source) {
    try {
      root.localStorage.setItem(STYLE_KEY, JSON.stringify(W.style.update(loadStyle(), text, source, Date.now())));
    } catch (e) {}
  });
  WA.setStyleProvider(function () { return W.style.summary(loadStyle(), WA.getConfig()); });
  // A projects pick made in the Reply card must survive a reload.
  WA.onProjectsChange = function () { persist(WA.getConfig()); };

  WA.onCheckStatus = function (error) { W.settings.setBadgeError(error); };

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
