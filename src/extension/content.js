(function () {
  'use strict';
  var api = globalThis.browser || globalThis.chrome;
  var WA = globalThis.WordingAssistant;
  if (!api || !WA) return;

  function sendRequest(req) {
    var p = api.runtime.sendMessage({ type: 'wording:complete', messages: req.messages });
    return Promise.resolve(p).then(function (resp) {
      if (!resp) throw new Error('No response from Wording background');
      if (!resp.ok) throw new Error(resp.error || 'Model request failed');
      return resp.content;
    });
  }

  WA.setTransport(sendRequest);

  function applyStored(res) {
    var stored = (res && res.wordingConfig) || {};
    var cfg = globalThis.__wording.config.normalizeConfig(
      Object.assign({}, stored, { showSettingsButton: false })
    );
    WA.start(cfg);
  }

  Promise.resolve(api.storage.local.get('wordingConfig'))
    .then(applyStored)
    .catch(function (err) {
      console.warn('[WordingAssistant] config load failed', err);
      WA.start({ showSettingsButton: false });
    });

  if (api.storage.onChanged) {
    api.storage.onChanged.addListener(function (changes, area) {
      if (changes && changes.wordingConfig) {
        applyStored({ wordingConfig: changes.wordingConfig.newValue });
      }
    });
  }
})();
