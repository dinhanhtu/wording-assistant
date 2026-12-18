(function (root) {
  'use strict';
  var W = root.__wording;
  var card = null;
  var state = null;
  var LABELS = {
    shorter: 'Shorter', warmer: 'Warmer', 'more-technical': 'Technical',
    'ask-clarifying': 'Clarify', bullets: 'Bullets', 'more-formal': 'Formal'
  };

  // Every rule is scoped under .reply so it cannot restyle the rewrite card,
  // which shares this shadow root and several class names.
  var CSS = [
    '.reply{position:fixed;display:none;width:min(460px,calc(100vw - 16px));max-height:min(74vh,620px);' +
      'overflow:auto;box-sizing:border-box;background:#fff;color:#1f2328;border:1px solid #d0d7de;' +
      'border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.22);padding:11px 13px;' +
      'font:13px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;pointer-events:auto;z-index:4}',
    '@media (prefers-color-scheme: dark){.reply{background:#1f2328;color:#e6edf3;border-color:#3d444d}}',
    '.reply .head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px}',
    '.reply .lab{font-size:11px;text-transform:uppercase;letter-spacing:.05em;opacity:.65;font-weight:600}',
    '.reply .badges{display:flex;gap:4px}',
    '.reply .badge{font-size:10px;padding:1px 7px;border-radius:999px;border:1px solid rgba(128,128,128,.4);opacity:.8;white-space:nowrap}',
    '.reply .orig{font-size:11px;opacity:.65;white-space:pre-wrap;word-break:break-word;margin:2px 0 7px;' +
      'padding-bottom:7px;border-bottom:1px solid rgba(128,128,128,.25);max-height:72px;overflow:hidden}',
    '.reply .result{white-space:pre-wrap;word-break:break-word;font-weight:500;user-select:text;font-size:13.5px;line-height:1.5}',
    '.reply .missing{margin-top:6px;font-size:11.5px;opacity:.75;font-style:italic}',
    '.reply .err{color:#d00;font-size:12px;white-space:pre-wrap;word-break:break-word}',
    '.reply .warn{margin-top:5px;font-size:11px;color:#9a6700;white-space:pre-wrap;word-break:break-word}',
    '@media (prefers-color-scheme: dark){.reply .warn{color:#d29922}}',
    '.reply .wait{font-size:12px;opacity:.75}',
    '.reply .sect{margin-top:9px}',
    '.reply .sect-title{font-size:10px;text-transform:uppercase;letter-spacing:.04em;opacity:.6;margin-bottom:4px}',
    '.reply .snips{display:flex;flex-direction:column;gap:4px;max-height:150px;overflow:auto}',
    '.reply .snip{display:flex;gap:6px;align-items:flex-start;font-size:11px;line-height:1.35;' +
      'padding:4px 6px;border:1px solid rgba(128,128,128,.25);border-radius:6px}',
    '.reply .snip input{margin:2px 0 0;flex:none;width:auto}',
    '.reply .snip .body{min-width:0;flex:1}',
    '.reply .snip .meta{font-weight:600;opacity:.85;word-break:break-word}',
    '.reply .snip .txt{opacity:.7;word-break:break-word}',
    '.reply .snip.excluded{opacity:.5}',
    '.reply .projects{display:flex;flex-wrap:wrap;gap:4px;max-height:76px;overflow:auto;padding-bottom:2px}',
    '.reply .chipbtn,.reply .tones button{font:inherit;font-size:11px;padding:2px 8px;border-radius:999px;' +
      'border:1px solid #d0d7de;background:#f6f8fa;color:inherit;cursor:pointer;white-space:nowrap}',
    '@media (prefers-color-scheme: dark){.reply .chipbtn,.reply .tones button{background:#2d333b;border-color:#444c56}}',
    '.reply .chipbtn.active,.reply .tones button.active{background:#2f6fed;border-color:#2f6fed;color:#fff}',
    '.reply .row{display:flex;flex-wrap:wrap;gap:4px;margin-top:7px}',
    '.reply .refines button{font:inherit;font-size:10.5px;padding:1px 7px;border-radius:6px;' +
      'border:1px dashed rgba(128,128,128,.5);background:transparent;color:inherit;cursor:pointer}',
    '.reply .refines button:hover{background:rgba(128,128,128,.12)}',
    '.reply .refines button.active{background:#2f6fed;border:1px solid #2f6fed;color:#fff}',
    '.reply .acts{display:flex;gap:6px;justify-content:flex-end;margin-top:9px;flex-wrap:wrap}',
    '.reply .acts button{font:inherit;font-size:12px;padding:4px 10px;border-radius:6px;' +
      'border:1px solid #d0d7de;background:#f6f8fa;color:inherit;cursor:pointer}',
    '@media (prefers-color-scheme: dark){.reply .acts button{background:#2d333b;border-color:#444c56}}',
    '.reply .acts .apply{background:#1f883d;border-color:#1f883d;color:#fff}',
    '.reply .acts .copy{background:#2f6fed;border-color:#2f6fed;color:#fff}'
  ].join('\n');

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function button(cls, label, attr, value) {
    var b = el('button', cls, label);
    b.type = 'button';
    b.setAttribute(attr, value);
    return b;
  }

  function closest(e, sel) { return e.target && e.target.closest ? e.target.closest(sel) : null; }

  function onClick(e) {
    if (!state) return;
    var t = closest(e, 'button[data-tone]');
    if (t && state.onTone) return state.onTone(t.getAttribute('data-tone'));
    var r = closest(e, 'button[data-refine]');
    if (r && state.onRefine) return state.onRefine(r.getAttribute('data-refine'));
    var p = closest(e, 'button[data-project]');
    if (p && state.onProject) return state.onProject(p.getAttribute('data-project'));
    var b = closest(e, 'button[data-act]');
    if (!b) return;
    var act = b.getAttribute('data-act');
    if (act === 'dismiss' && state.onDismiss) state.onDismiss();
    else if (act === 'apply' && state.onApply) state.onApply(state.result);
    else if (act === 'copy' && state.onCopy) state.onCopy(state.result);
    else if (act === 'regen' && state.onRegenerate) state.onRegenerate();
    else if (act === 'learn' && state.onLearn) state.onLearn();
  }

  function ensure(field, mode) {
    var shadow = W.overlay.mount(field, mode);
    if (card && card.getRootNode() === shadow) return;
    var st = document.createElement('style');
    st.textContent = CSS;
    shadow.appendChild(st);
    card = el('div', 'reply');
    card.addEventListener('mousedown', function (e) { e.preventDefault(); });
    card.addEventListener('click', onClick);
    card.addEventListener('change', function (e) {
      var input = e.target;
      if (!input || !input.matches || !input.matches('input[data-snip]') || !state || !state.onToggleSnippet) return;
      state.onToggleSnippet(Number(input.getAttribute('data-snip')), input.checked);
    });
    shadow.appendChild(card);
  }

  function renderSnippets(section, snips, excluded) {
    if (!snips.length) return;
    section.appendChild(el('div', 'sect-title', 'Context (' + snips.length + ')'));
    var list = el('div', 'snips');
    snips.forEach(function (s, i) {
      var row = el('label', 'snip' + (excluded[i] ? ' excluded' : ''));
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !excluded[i];
      cb.setAttribute('data-snip', String(i));
      row.appendChild(cb);
      var body = el('div', 'body');
      var meta = [s.id || ('S' + (i + 1)), s.sourceType || 'context', s.projectName || s.projectId || '', s.title || ''].filter(Boolean);
      body.appendChild(el('div', 'meta', meta.join(' \u00b7 ')));
      body.appendChild(el('div', 'txt', String(s.text || '').replace(/\s+/g, ' ').slice(0, 220)));
      row.appendChild(body);
      list.appendChild(row);
    });
    section.appendChild(list);
  }

  function renderProjects(section, projects, selected) {
    if (!projects.length) return;
    section.appendChild(el('div', 'sect-title', 'Projects'));
    var wrap = el('div', 'projects');
    projects.slice(0, 40).forEach(function (p) {
      var id = p.id || p.name;
      var b = button('chipbtn' + (selected.indexOf(id) !== -1 ? ' active' : ''), p.name || id, 'data-project', id);
      if (p.path) b.title = p.path;
      wrap.appendChild(b);
    });
    section.appendChild(wrap);
  }

  function render(s) {
    while (card.firstChild) card.removeChild(card.firstChild);
    var head = el('div', 'head');
    head.appendChild(el('div', 'lab', 'Reply'));
    var badges = el('div', 'badges');
    var count = (s.snippets || []).length;
    if (s.status === 'loading') badges.appendChild(el('div', 'badge', 'working...'));
    if (s.status === 'ready') {
      var text = count ? count + ' source' + (count === 1 ? '' : 's') : 'no context';
      badges.appendChild(el('div', 'badge', text + (s.groundedOnly ? ' \u00b7 grounded' : '')));
      if (s.styleSamples) badges.appendChild(el('div', 'badge', 'your style \u00b7 ' + s.styleSamples));
    }
    head.appendChild(badges);
    card.appendChild(head);
    if (s.original) card.appendChild(el('div', 'orig', String(s.original).slice(0, 400)));
    if (s.status === 'loading') {
      card.appendChild(el('div', 'wait', 'Retrieving local context and drafting...'));
    } else if (s.status === 'error') {
      card.appendChild(el('div', 'err', s.error || 'Failed to generate reply'));
    } else {
      card.appendChild(el('div', 'result', s.result || ''));
      if (s.missing) card.appendChild(el('div', 'missing', 'Missing info: ' + s.missing));
      W.learn.render(card, s.learn);
    }
    (s.warnings || []).forEach(function (w) { card.appendChild(el('div', 'warn', w)); });
    if (s.status === 'ready') {
      var sect = el('div', 'sect');
      renderProjects(sect, s.projects || [], s.selectedProjects || []);
      renderSnippets(sect, s.snippets || [], s.excluded || {});
      if (sect.firstChild) card.appendChild(sect);
    }
    if (s.tones && s.tones.length) {
      var tones = el('div', 'row tones');
      s.tones.forEach(function (t) {
        tones.appendChild(button(s.tone === t ? 'active' : '', t.charAt(0).toUpperCase() + t.slice(1), 'data-tone', t));
      });
      card.appendChild(tones);
    }
    if (s.status === 'ready' && s.refines && s.refines.length) {
      var refines = el('div', 'row refines');
      s.refines.forEach(function (r) { refines.appendChild(button(s.refine === r ? 'active' : '', LABELS[r] || r, 'data-refine', r)); });
      card.appendChild(refines);
    }
    var acts = el('div', 'acts');
    if (s.status === 'ready') {
      if (s.canApply) acts.appendChild(button('apply', 'Replace', 'data-act', 'apply'));
      acts.appendChild(button('copy', 'Copy', 'data-act', 'copy'));
      if (s.onLearn) acts.appendChild(button('', W.learn.label(s.learn), 'data-act', 'learn'));
      if (s.onRegenerate) acts.appendChild(button('', 'Regenerate', 'data-act', 'regen'));
    }
    acts.appendChild(button('', 'Dismiss', 'data-act', 'dismiss'));
    card.appendChild(acts);
  }

  function show(field, rect, next) {
    ensure(field, next.shadowMode);
    W.overlay.hideSelectionAction();
    W.overlay.clearRewrite();
    state = next;
    render(next);
    W.overlay.placeNear(card, rect, true);
  }

  function hide() {
    if (card) card.style.display = 'none';
    state = null;
  }

  function getDebug() {
    return {
      visible: !!card && card.style.display !== 'none',
      text: card ? card.textContent : '',
      snippetCount: card ? card.querySelectorAll('input[data-snip]').length : 0,
      projectCount: card ? card.querySelectorAll('button[data-project]').length : 0,
      toneCount: card ? card.querySelectorAll('button[data-tone]').length : 0
    };
  }

  W.replyCard = { show: show, hide: hide, getDebug: getDebug };
})(globalThis);
