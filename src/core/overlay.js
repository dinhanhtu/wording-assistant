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
      '.acts .apply{background:#1f883d;border-color:#1f883d;color:#fff}'
    ].join('\n');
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

  function clear() {
    clearMarks();
    hide(true);
    entries = [];
  }

  function getDebug() {
    return {
      host: !!host,
      marks: layer ? layer.querySelectorAll('.mark').length : 0,
      issues: entries.length,
      popVisible: !!pop && pop.style.display === 'block',
      popText: pop ? pop.textContent : ''
    };
  }

  W.overlay = { render: render, clear: clear, hide: hide, getDebug: getDebug };
})(globalThis);
