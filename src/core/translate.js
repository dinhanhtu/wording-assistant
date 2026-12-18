(function (root) {
  'use strict';
  var W = root.__wording;
  // selection.js already waits 90 ms for the selection to settle, so this only covers a drag that pauses.
  var LIVE_DELAY = 120;
  var CACHE_MAX = 20;
  var cache = new Map();
  var box = null;
  var timer = null;
  var seq = 0;
  var hooked = false;

  function system(lang) {
    return [
      'You are a translator. Translate the user\'s text into ' + lang + '.',
      'If the text is already ' + lang + ', translate it into natural English instead.',
      'Keep names, numbers, code, links and line breaks. Reply with the translation only, no quotes or notes.'
    ].join('\n');
  }

  function buildMessages(text, cfg) {
    var body = String(text || '').slice(0, (cfg && cfg.maxTextChars) || 4000);
    var lang = (cfg && cfg.learnLanguage) || W.config.DEFAULTS.learnLanguage;
    return [{ role: 'system', content: system(lang) }, { role: 'user', content: body }];
  }

  async function run(text, cfg, transport, signal) {
    var messages = buildMessages(text, cfg);
    var raw = transport
      ? await transport({ messages: messages, config: cfg, text: text, signal: signal, kind: 'translate' })
      : await W.model.directFetch({ messages: messages, config: cfg, signal: signal });
    var out = String(raw || '').trim();
    if (!out) throw new Error('Model returned no translation');
    return out;
  }

  // The button and the live preview often translate the same selection back to back.
  function cached(api, text) {
    var key = api.getConfig().learnLanguage + '\n' + text;
    if (!cache.has(key)) {
      var p = api.translate(text);
      p.catch(function () { cache.delete(key); });
      cache.set(key, p);
      if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    }
    return cache.get(key);
  }

  function hideLive() {
    clearTimeout(timer);
    seq++;
    if (box) box.style.display = 'none';
  }

  // Cards and live previews share one sequence: any newer UI or a dismissed selection drops a late answer.
  function hookOnce() {
    if (hooked) return;
    hooked = true;
    W.overlay.onClear(hideLive);
  }

  function paint(ctx, c, kind, text) {
    var shadow = W.overlay.mount(ctx.field || null, c.shadowMode);
    if (!box) {
      box = document.createElement('div');
      box.addEventListener('mousedown', function (e) { e.preventDefault(); });
      shadow.appendChild(box);
    }
    box.className = 'live ' + kind;
    box.textContent = text;
    W.overlay.placeNear(box, ctx.rect, false);
  }

  function live(api, ctx) {
    hookOnce();
    hideLive();
    var mine = seq;
    timer = setTimeout(async function () {
      var c = api.getConfig();
      paint(ctx, c, 'wait', 'Translating...');
      try {
        var out = await cached(api, ctx.text);
        if (mine === seq) paint(ctx, c, 'ok', out);
      } catch (err) {
        if (mine === seq) paint(ctx, c, 'err', String((err && err.message) || err));
      }
    }, LIVE_DELAY);
  }

  async function open(api, ctx) {
    hookOnce();
    var c = api.getConfig();
    var dismiss = function () {
      W.selection.reset();
      W.overlay.clearSelection();
    };
    var base = {
      title: 'Translation', waitText: 'Translating...', original: ctx.text,
      shadowMode: c.shadowMode, onDismiss: dismiss
    };
    var show = function (state) { W.overlay.showRewrite(ctx.field || null, ctx.rect, Object.assign({}, base, state)); };
    show({ status: 'loading' });
    // showRewrite runs the clear hooks, so the sequence is taken only after it.
    var mine = seq;
    try {
      var result = await cached(api, ctx.text);
      if (mine !== seq) return;
      var ready;
      var learn = W.learn.controller(function (text) { return api.explain(text); }, function () {
        if (W.overlay.getDebug().rewriteVisible) {
          ready.learn = learn.get();
          show(ready);
        }
      });
      ready = {
        status: 'ready', result: result,
        onLearn: function () { learn.toggle(ctx.text); },
        onCopy: function (text) {
          var done = function () { dismiss(); };
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text || result).then(done).catch(done);
          } else {
            done();
          }
        }
      };
      show(ready);
    } catch (err) {
      if (mine === seq) show({ status: 'error', error: String((err && err.message) || err) });
    }
  }

  var CSS = [
    '.live{position:fixed;display:none;max-width:min(420px,calc(100vw - 16px));max-height:30vh;overflow:auto;' +
      'box-sizing:border-box;background:#fff;color:#1f2328;border:1px solid #d0d7de;border-left:3px solid #8250df;' +
      'border-radius:8px;box-shadow:0 4px 16px rgba(0,0,0,.16);padding:6px 10px;' +
      'font:12.5px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;white-space:pre-wrap;' +
      'word-break:break-word;pointer-events:auto;z-index:4}',
    '@media (prefers-color-scheme: dark){.live{background:#1f2328;color:#e6edf3;border-color:#3d444d;border-left-color:#8250df}}',
    '.live.wait{opacity:.7}',
    '.live.err{color:#d00}'
  ].join('\n');

  W.translate = {
    buildMessages: buildMessages, run: run, open: open, live: live, hideLive: hideLive, CSS: CSS
  };
})(globalThis);
