(function (root) {
  'use strict';
  var W = root.__wording;
  var api = null;
  var started = false;
  var timer = null;
  var current = null;
  var seq = 0;
  var controller = null;
  var listeners = [];

  function on(el, type, fn, capture) {
    el.addEventListener(type, fn, !!capture);
    listeners.push([el, type, fn, !!capture]);
  }

  function cfg() { return api.getConfig(); }

  function selectionContext() {
    var c = cfg();
    if (!c.enabled || !c.selectionAction) return null;
    var active = document.activeElement;
    var field = W.fields.resolveField(active);
    if (field && !W.fields.isDisabledField(field)) {
      var sel = W.fields.getFieldSelection(field);
      if (sel && sel.text) {
        var lead = sel.text.length - sel.text.replace(/^\s+/, '').length;
        var trail = sel.text.length - sel.text.replace(/\s+$/, '').length;
        var text = sel.text.trim();
        if (text.length >= c.selectionMinChars) {
          return {
            kind: 'field',
            field: field,
            start: sel.start + lead,
            end: sel.end - trail,
            text: text,
            rect: sel.rect
          };
        }
      }
    }
    var selObj = window.getSelection();
    if (selObj && selObj.rangeCount && !selObj.isCollapsed) {
      var pageText = String(selObj.toString() || '').trim();
      if (pageText.length >= c.selectionMinChars) {
        var range = selObj.getRangeAt(0);
        var common = range.commonAncestorContainer;
        var el = common.nodeType === 1 ? common : common.parentElement;
        if (el && el.closest && el.closest('#wording-assistant-host, #wording-settings-host')) return null;
        var rect = range.getBoundingClientRect();
        if (rect && (rect.width > 0 || rect.height > 0)) {
          return {
            kind: 'page',
            range: range.cloneRange(),
            text: pageText,
            rect: rect
          };
        }
      }
    }
    return null;
  }

  function cancelRequest() {
    if (controller) {
      try { controller.abort(); } catch (e) {}
      controller = null;
    }
    seq++;
  }

  function refresh() {
    if (!started || !api) return;
    var ctx = selectionContext();
    if (!ctx) {
      current = null;
      W.overlay.hideSelectionAction();
      W.translate.hideLive();
      return;
    }
    if (current && current.kind === ctx.kind && current.text === ctx.text &&
        current.start === ctx.start && current.end === ctx.end) return;
    current = ctx;
    var c = cfg();
    W.overlay.showSelectionAction(ctx.field || null, ctx.rect, function () {
      openRewrite(ctx);
    }, c.shadowMode, c.replyEnabled ? function () {
      W.replyFlow.open(api, ctx);
    } : null, c.translateButton ? function () {
      W.translate.open(api, ctx);
    } : null);
    if (c.autoTranslate) W.translate.live(api, ctx);
  }

  function scheduleRefresh() {
    clearTimeout(timer);
    timer = setTimeout(refresh, 90);
  }

  function showError(ctx, message) {
    var c = cfg();
    W.overlay.showRewrite(ctx.field || null, ctx.rect, {
      status: 'error',
      original: ctx.text,
      error: message,
      shadowMode: c.shadowMode,
      tones: (W.config.REWRITE_TONES || []).slice(),
      onTone: function (nextTone) { openRewrite(ctx, nextTone); },
      onDismiss: function () {
        current = null;
        W.overlay.clearSelection();
      }
    });
  }

  async function openRewrite(ctx, toneOverride) {
    var c = cfg();
    if (!c.enabled) return;
    cancelRequest();
    var mySeq = ++seq;
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    controller = ctrl;
    var tones = (W.config.REWRITE_TONES || ['professional', 'simple', 'casual', 'formal', 'meeting']).slice();
    var tone = toneOverride || c.tone;
    var activeTone = tones.indexOf(tone) !== -1 ? tone : '';
    var common = {
      original: ctx.text,
      tones: tones,
      activeTone: activeTone,
      onTone: function (nextTone) { openRewrite(ctx, nextTone); }
    };
    W.overlay.showRewrite(ctx.field || null, ctx.rect, Object.assign({}, common, {
      status: 'loading',
      shadowMode: c.shadowMode,
      onDismiss: function () {
        if (ctrl) {
          try { ctrl.abort(); } catch (e) {}
        }
        cancelRequest();
        current = null;
        W.overlay.clearSelection();
      }
    }));
    try {
      var result = await api.rewrite(ctx.text, ctrl ? ctrl.signal : undefined, toneOverride);
      if (mySeq !== seq) return;
      var canApply = ctx.kind === 'field';
      var ready;
      var learn = W.learn.controller(function (text) { return api.explain(text); }, function () {
        if (mySeq === seq && W.overlay.getDebug().rewriteVisible) {
          ready.learn = learn.get();
          W.overlay.showRewrite(ctx.field || null, ctx.rect, ready);
        }
      });
      ready = Object.assign({}, common, {
        status: 'ready',
        result: result,
        canApply: canApply,
        shadowMode: c.shadowMode,
        onLearn: function () { learn.toggle(result); },
        onApply: function () {
          if (!canApply) return;
          if (ctx.field && ctx.field.isConnected) {
            var now = ctx.field.isContentEditable ? ctx.field.textContent : ctx.field.value;
            if (now.slice(ctx.start, ctx.end) === ctx.text &&
                W.fields.applySuggestion(ctx.field, {
                  start: ctx.start, end: ctx.end, suggestion: result
                })) {
              W.style.observe(result, 'accepted', c);
              current = null;
              W.overlay.clearSelection();
              return;
            }
          }
          showError(ctx, 'The selected text changed; select it again.');
        },
        onCopy: function (text) {
          var value = text || result;
          var done = function () {
            current = null;
            W.overlay.clearSelection();
          };
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(value).then(done).catch(done);
          } else {
            done();
          }
        },
        onDismiss: function () {
          current = null;
          W.overlay.clearSelection();
        }
      });
      W.overlay.showRewrite(ctx.field || null, ctx.rect, ready);
    } catch (err) {
      if (mySeq !== seq) return;
      if (err && err.name === 'AbortError') return;
      showError(ctx, String((err && err.message) || err));
    }
  }

  function attach(apiInstance) {
    api = apiInstance;
    if (started) return;
    started = true;
    on(document, 'mouseup', scheduleRefresh, true);
    on(document, 'keyup', scheduleRefresh, true);
    on(document, 'selectionchange', scheduleRefresh, true);
    on(document, 'pointerdown', function (e) {
      var host = document.getElementById('wording-assistant-host');
      if (host && e.target === host) return;
      W.overlay.clearSelection();
    }, true);
  }

  function detach() {
    started = false;
    clearTimeout(timer);
    timer = null;
    cancelRequest();
    listeners.forEach(function (l) { l[0].removeEventListener(l[1], l[2], l[3]); });
    listeners = [];
    current = null;
    W.overlay.clearSelection();
  }

  function reset() { current = null; }

  W.selection = { attach: attach, detach: detach, refresh: refresh, reset: reset };
})(globalThis);
