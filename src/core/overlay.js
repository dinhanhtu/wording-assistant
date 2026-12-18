(function (root) {
  'use strict';
  var W = root.__wording;
  var host = null;
  var shadow = null;
  var layer = null;
  var pop = null;
  var entries = [];
  var handlers = null;
  var tipIssue = null;
  var pinned = false;
  var hideTimer = null;
  var selBtn = null;
  var rwCard = null;
  var selHandler = null;
  var replyBtn = null;
  var replyHandler = null;
  var translateBtn = null;
  var translateHandler = null;
  var clearHooks = [];
  var rwState = null;

  function squiggle(hex) {
    return 'url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' ' +
      'width=\'4\' height=\'3\'%3E%3Cpath d=\'M0 2 Q1 0 2 2 T4 2\' fill=\'none\' ' +
      'stroke=\'%23' + hex + '\' stroke-width=\'1\'/%3E%3C/svg%3E")';
  }

  function styleText() {
    return [
      ':host{all:initial;position:fixed;inset:0;width:auto;height:auto;margin:0;border:0;padding:0;' +
        'background:transparent;pointer-events:none;z-index:2147483647;overflow:visible;max-width:none;max-height:none}',
      '.layer{position:fixed;inset:0;pointer-events:none}',
      '.mark{position:fixed;height:4px;pointer-events:auto;cursor:pointer;' +
        'background-repeat:repeat-x;background-position:left bottom;background-size:4px 3px}',
      '.sev-wording{background-image:' + squiggle('2f6fed') + '}',
      '.sev-grammar{background-image:' + squiggle('d00') + '}',
      '.sev-spelling{background-image:' + squiggle('d00') + '}',
      '.sev-clarity{background-image:' + squiggle('c77700') + '}',
      '.sev-tone{background-image:' + squiggle('8a3ffc') + '}',
      '.pop{position:fixed;display:none;max-width:320px;min-width:210px;box-sizing:border-box;' +
        'background:#fff;color:#1f2328;border:1px solid #d0d7de;border-radius:8px;' +
        'box-shadow:0 6px 24px rgba(0,0,0,.18);padding:10px 12px;' +
        'font:13px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;pointer-events:auto;z-index:2}',
      '@media (prefers-color-scheme: dark){.pop{background:#1f2328;color:#e6edf3;border-color:#3d444d}}',
      '.lab{font-size:11px;text-transform:uppercase;letter-spacing:.04em;opacity:.65}',
      '.row{display:flex;gap:6px;align-items:baseline;margin:4px 0;word-break:break-word}',
      '.orig{text-decoration:line-through;text-decoration-color:#d00;opacity:.8}',
      '.arrow{opacity:.6}',
      '.sugg{font-weight:600;color:#1a7f37}',
      '@media (prefers-color-scheme: dark){.sugg{color:#7ee787}}',
      '.reason{margin-top:6px;font-size:12px;opacity:.85}',
      '.acts{display:flex;gap:6px;justify-content:flex-end;margin-top:8px}',
      '.acts button{font:inherit;font-size:12px;padding:3px 10px;border-radius:6px;' +
        'border:1px solid #d0d7de;background:#f6f8fa;color:inherit;cursor:pointer}',
      '@media (prefers-color-scheme: dark){.acts button{background:#2d333b;border-color:#444c56}}',
      '.acts .apply{background:#1f883d;border-color:#1f883d;color:#fff}',
      '.selbtn{position:fixed;display:none;pointer-events:auto;padding:3px 10px;border-radius:999px;' +
        'border:1px solid #2f6fed;background:#2f6fed;color:#fff;' +
        'font:600 12px/1.35 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;cursor:pointer;' +
        'box-shadow:0 2px 8px rgba(0,0,0,.22);z-index:3}',
      '.replybtn{background:#1f883d;border-color:#1f883d}',
      '.translatebtn{background:#8250df;border-color:#8250df}',
      '.rw{position:fixed;display:none;width:min(380px,calc(100vw - 16px));max-height:min(360px,calc(100vh - 16px));' +
        'overflow:auto;box-sizing:border-box;background:#fff;color:#1f2328;border:1px solid #d0d7de;' +
        'border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.18);padding:10px 12px;' +
        'font:13px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;pointer-events:auto;z-index:4}',
      '@media (prefers-color-scheme: dark){.rw{background:#1f2328;color:#e6edf3;border-color:#3d444d}}',
      '.orig-snip{font-size:12px;opacity:.65;white-space:pre-wrap;word-break:break-word;margin:4px 0 6px;' +
        'padding-bottom:6px;border-bottom:1px solid rgba(128,128,128,.25)}',
      '.result{white-space:pre-wrap;word-break:break-word;font-weight:500}',
      '.err{color:#d00}',
      '.tones{display:flex;flex-wrap:wrap;gap:4px;margin-top:8px}',
      '.tones button{font:inherit;font-size:11px;padding:2px 8px;border-radius:999px;' +
        'border:1px solid #d0d7de;background:#f6f8fa;color:inherit;cursor:pointer}',
      '@media (prefers-color-scheme: dark){.tones button{background:#2d333b;border-color:#444c56}}',
      '.tones button.active{background:#2f6fed;border-color:#2f6fed;color:#fff}'
    ].join('\n') + '\n' + W.learn.CSS + '\n' + W.translate.CSS;
  }

  function bindPopup() {
    pop.addEventListener('mouseenter', function () { clearTimeout(hideTimer); });
    pop.addEventListener('mouseleave', function () { if (!pinned) scheduleHide(250); });
    pop.addEventListener('mousedown', function (e) { e.preventDefault(); });
    pop.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('button[data-act]') : null;
      if (!btn || !tipIssue) return;
      var issue = tipIssue;
      var act = btn.getAttribute('data-act');
      var cbs = handlers;
      hide(true);
      if (act === 'apply' && cbs && cbs.onApply) cbs.onApply(issue);
      if (act === 'dismiss' && cbs && cbs.onDismiss) cbs.onDismiss(issue);
    });
  }

  function ensureHost(field, mode) {
    var parent = (field && field.closest && field.closest('dialog:modal')) || document.documentElement;
    if (!host) {
      host = document.createElement('div');
      host.id = 'wording-assistant-host';
      shadow = host.attachShadow({ mode: mode === 'open' ? 'open' : 'closed' });
      var st = document.createElement('style');
      st.textContent = styleText();
      shadow.appendChild(st);
      layer = document.createElement('div');
      layer.className = 'layer';
      shadow.appendChild(layer);
      pop = document.createElement('div');
      pop.className = 'pop';
      pop.setAttribute('role', 'tooltip');
      shadow.appendChild(pop);
      selBtn = document.createElement('button');
      selBtn.type = 'button';
      selBtn.className = 'selbtn';
      selBtn.textContent = 'Wording';
      selBtn.addEventListener('mousedown', function (e) { e.preventDefault(); });
      selBtn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        var fn = selHandler;
        if (fn) fn();
      });
      shadow.appendChild(selBtn);
      replyBtn = document.createElement('button');
      replyBtn.type = 'button';
      replyBtn.className = 'selbtn replybtn';
      replyBtn.textContent = 'Reply';
      replyBtn.addEventListener('mousedown', function (e) { e.preventDefault(); });
      replyBtn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        var fn = replyHandler;
        if (fn) fn();
      });
      shadow.appendChild(replyBtn);
      translateBtn = document.createElement('button');
      translateBtn.type = 'button';
      translateBtn.className = 'selbtn translatebtn';
      translateBtn.textContent = 'Translate';
      translateBtn.addEventListener('mousedown', function (e) { e.preventDefault(); });
      translateBtn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        var fn = translateHandler;
        if (fn) fn();
      });
      shadow.appendChild(translateBtn);
      rwCard = document.createElement('div');
      rwCard.className = 'rw';
      rwCard.addEventListener('mousedown', function (e) { e.preventDefault(); });
      rwCard.addEventListener('click', function (e) {
        if (!rwState) return;
        var toneBtn = e.target && e.target.closest ? e.target.closest('button[data-tone]') : null;
        if (toneBtn && rwState.onTone) {
          rwState.onTone(toneBtn.getAttribute('data-tone'));
          return;
        }
        var btn = e.target && e.target.closest ? e.target.closest('button[data-act]') : null;
        if (!btn) return;
        var act = btn.getAttribute('data-act');
        var st = rwState;
        if (act === 'dismiss') {
          if (st.onDismiss) st.onDismiss();
          return;
        }
        if (act === 'apply' && st.onApply) st.onApply(st.result);
        if (act === 'copy' && st.onCopy) st.onCopy(st.result);
        if (act === 'learn' && st.onLearn) st.onLearn();
      });
      shadow.appendChild(rwCard);
      bindPopup();
    }
    if (host.parentNode !== parent) parent.appendChild(host);
    try {
      if (host.getAttribute('popover') !== 'manual') host.setAttribute('popover', 'manual');
      if (typeof host.showPopover === 'function' && !host.matches(':popover-open')) host.showPopover();
    } catch (e) {}
    return shadow;
  }

  function clearMarks() {
    if (!layer) return;
    while (layer.firstChild) layer.removeChild(layer.firstChild);
  }

  function scheduleHide(delay) {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(function () {
      if (!pinned) hide(true);
    }, delay);
  }

  function showTip(issue, rect) {
    tipIssue = issue;
    while (pop.firstChild) pop.removeChild(pop.firstChild);
    var lab = document.createElement('div');
    lab.className = 'lab';
    lab.textContent = issue.severity;
    pop.appendChild(lab);
    var row = document.createElement('div');
    row.className = 'row';
    var orig = document.createElement('span');
    orig.className = 'orig';
    orig.textContent = issue.original;
    var arrow = document.createElement('span');
    arrow.className = 'arrow';
    arrow.textContent = '\u2192';
    var sugg = document.createElement('span');
    sugg.className = 'sugg';
    sugg.textContent = issue.suggestion;
    row.appendChild(orig);
    row.appendChild(arrow);
    row.appendChild(sugg);
    pop.appendChild(row);
    if (issue.reason) {
      var reason = document.createElement('div');
      reason.className = 'reason';
      reason.textContent = issue.reason;
      pop.appendChild(reason);
    }
    var acts = document.createElement('div');
    acts.className = 'acts';
    ['apply', 'dismiss'].forEach(function (act) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-act', act);
      b.className = act;
      b.textContent = act === 'apply' ? 'Apply' : 'Dismiss';
      acts.appendChild(b);
    });
    pop.appendChild(acts);
    pop.style.display = 'block';
    pop.style.visibility = 'hidden';
    var pw = pop.offsetWidth;
    var ph = pop.offsetHeight;
    var left = Math.min(window.innerWidth - pw - 8, Math.max(8, rect.left));
    var top = rect.bottom + 6;
    if (top + ph > window.innerHeight - 8) top = Math.max(8, rect.top - ph - 6);
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(top) + 'px';
    pop.style.visibility = 'visible';
  }

  function hide(force) {
    if (pinned && !force) return;
    clearTimeout(hideTimer);
    if (pop) pop.style.display = 'none';
    tipIssue = null;
    if (force) pinned = false;
  }

  function render(field, issues, cbs, shadowMode) {
    handlers = cbs || {};
    clearMarks();
    hide(true);
    entries = [];
    if (!field || !issues || !issues.length) return;
    ensureHost(field, shadowMode || 'closed');
    var measured = W.fields.measureIssueRects(field, issues);
    measured.forEach(function (entry, issueIndex) {
      var issue = entry.issue;
      var anchor = null;
      entry.rects.forEach(function (r) {
        var el = document.createElement('div');
        el.className = 'mark sev-' + issue.severity;
        el.style.left = Math.round(r.left) + 'px';
        el.style.top = Math.round(r.bottom - 4) + 'px';
        el.style.width = Math.max(4, Math.round(r.width)) + 'px';
        el.dataset.index = String(issueIndex);
        if (!anchor) anchor = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        var rect = anchor;
        el.addEventListener('mousedown', function (e) { e.preventDefault(); });
        el.addEventListener('mouseenter', function () {
          clearTimeout(hideTimer);
          if (!pinned) showTip(issue, rect);
        });
        el.addEventListener('mouseleave', function () {
          if (!pinned) scheduleHide(220);
        });
        el.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          pinned = true;
          clearTimeout(hideTimer);
          showTip(issue, rect);
        });
        layer.appendChild(el);
      });
      entries.push({ issue: issue, anchor: anchor });
    });
  }

  function placeNear(el, rect, preferBelow) {
    el.style.display = 'block';
    el.style.visibility = 'hidden';
    var w = el.offsetWidth;
    var h = el.offsetHeight;
    var left = Math.min(window.innerWidth - w - 8, Math.max(8, rect.left));
    var top = rect.bottom + 6;
    if (preferBelow === false || top + h > window.innerHeight - 8) {
      top = Math.max(8, rect.top - h - 6);
    }
    el.style.left = Math.round(left) + 'px';
    el.style.top = Math.round(top) + 'px';
    el.style.visibility = 'visible';
  }

  function showSelectionAction(field, rect, onClick, shadowMode, onReply, onTranslate) {
    ensureHost(field, shadowMode || 'closed');
    selHandler = onClick || null;
    replyHandler = onReply || null;
    translateHandler = onTranslate || null;
    // The native touch callout (Copy / Look Up / Translate) and the selection handles sit right at the selection and
    // can land on either side of it, so on touch screens the buttons dock to a screen edge instead of following it.
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
      var vv = window.visualViewport;
      var vpTop = vv ? vv.offsetTop : 0;
      var vpH = vv ? vv.height : window.innerHeight;
      selBtn.style.display = 'block';
      selBtn.style.visibility = 'visible';
      var dockTop = rect.bottom > vpTop + vpH - 110 ? vpTop + 12 : vpTop + vpH - selBtn.offsetHeight - 16;
      selBtn.style.left = '12px';
      selBtn.style.top = Math.round(dockTop) + 'px';
    } else {
      placeNear(selBtn, rect, true);
    }
    // Extra buttons sit right of the previous one; all share the Wording button's vertical slot.
    var prev = selBtn;
    [[replyBtn, onReply], [translateBtn, onTranslate]].forEach(function (pair) {
      var btn = pair[0];
      if (!pair[1]) {
        btn.style.display = 'none';
        return;
      }
      placeNear(btn, rect, true);
      var left = (parseInt(prev.style.left, 10) || 0) + prev.offsetWidth + 6;
      btn.style.left = Math.max(8, Math.min(window.innerWidth - btn.offsetWidth - 8, left)) + 'px';
      btn.style.top = selBtn.style.top;
      prev = btn;
    });
  }

  function hideSelectionAction() {
    if (selBtn) selBtn.style.display = 'none';
    if (replyBtn) replyBtn.style.display = 'none';
    if (translateBtn) translateBtn.style.display = 'none';
    selHandler = null;
    replyHandler = null;
    translateHandler = null;
  }

  function clearSelection() {
    hideSelectionAction();
    if (rwCard) rwCard.style.display = 'none';
    rwState = null;
    clearHooks.forEach(function (fn) { fn(); });
  }

  function clearRewrite() {
    if (rwCard) rwCard.style.display = 'none';
    rwState = null;
  }

  // Lets the Reply card close itself whenever the selection UI is dismissed.
  function onClear(fn) { clearHooks.push(fn); }

  // Shadow root and placement for sibling UI (the Reply card).
  function mount(field, mode) {
    ensureHost(field, mode || 'closed');
    return shadow;
  }

  function showRewrite(field, rect, state) {
    ensureHost(field, state.shadowMode || 'closed');
    clearHooks.forEach(function (fn) { fn(); });
    hideSelectionAction();
    rwState = state;
    while (rwCard.firstChild) rwCard.removeChild(rwCard.firstChild);
    var title = document.createElement('div');
    title.className = 'lab';
    var heading = state.title || 'Wording';
    title.textContent = state.status === 'loading' ? heading + '\u2026' : heading;
    rwCard.appendChild(title);
    if (state.original) {
      var orig = document.createElement('div');
      orig.className = 'orig-snip';
      orig.textContent = state.original;
      rwCard.appendChild(orig);
    }
    if (state.status === 'loading') {
      var wait = document.createElement('div');
      wait.className = 'reason';
      wait.textContent = state.waitText || 'Rewriting...';
      rwCard.appendChild(wait);
    } else if (state.status === 'error') {
      var err = document.createElement('div');
      err.className = 'err';
      err.textContent = state.error || 'Failed to reword';
      rwCard.appendChild(err);
    } else {
      var res = document.createElement('div');
      res.className = 'result';
      res.textContent = state.result;
      rwCard.appendChild(res);
      W.learn.render(rwCard, state.learn);
    }
    if (state.tones && state.tones.length) {
      var tonesRow = document.createElement('div');
      tonesRow.className = 'tones';
      state.tones.forEach(function (t) {
        var tb = document.createElement('button');
        tb.type = 'button';
        tb.setAttribute('data-tone', t);
        tb.textContent = t.charAt(0).toUpperCase() + t.slice(1);
        if (state.activeTone === t) tb.className = 'active';
        tonesRow.appendChild(tb);
      });
      rwCard.appendChild(tonesRow);
    }
    var acts = document.createElement('div');
    acts.className = 'acts';
    if (state.status === 'ready') {
      if (state.canApply) {
        var applyBtn = document.createElement('button');
        applyBtn.type = 'button';
        applyBtn.setAttribute('data-act', 'apply');
        applyBtn.className = 'apply';
        applyBtn.textContent = 'Replace';
        acts.appendChild(applyBtn);
      }
      if (state.onLearn) {
        var learnBtn = document.createElement('button');
        learnBtn.type = 'button';
        learnBtn.setAttribute('data-act', 'learn');
        learnBtn.textContent = W.learn.label(state.learn);
        acts.appendChild(learnBtn);
      }
      if (state.onCopy) {
        var copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.setAttribute('data-act', 'copy');
        copyBtn.textContent = 'Copy';
        acts.appendChild(copyBtn);
      }
    }
    var dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.setAttribute('data-act', 'dismiss');
    dismissBtn.textContent = 'Dismiss';
    acts.appendChild(dismissBtn);
    rwCard.appendChild(acts);
    placeNear(rwCard, rect, true);
  }

  function clear() {
    clearMarks();
    hide(true);
    clearSelection();
    entries = [];
  }

  function getDebug() {
    return {
      host: !!host,
      marks: layer ? layer.querySelectorAll('.mark').length : 0,
      issues: entries.length,
      popVisible: !!pop && pop.style.display === 'block',
      popText: pop ? pop.textContent : '',
      selButtonVisible: !!selBtn && selBtn.style.display !== 'none',
      replyButtonVisible: !!replyBtn && replyBtn.style.display !== 'none',
      translateButtonVisible: !!translateBtn && translateBtn.style.display !== 'none',
      rewriteVisible: !!rwCard && rwCard.style.display !== 'none',
      rewriteText: rwCard ? rwCard.textContent : ''
    };
  }

  W.overlay = {
    render: render,
    clear: clear,
    hide: hide,
    showSelectionAction: showSelectionAction,
    hideSelectionAction: hideSelectionAction,
    clearSelection: clearSelection,
    onClear: onClear,
    mount: mount,
    clearRewrite: clearRewrite,
    placeNear: placeNear,
    showRewrite: showRewrite,
    getDebug: getDebug
  };
})(globalThis);
