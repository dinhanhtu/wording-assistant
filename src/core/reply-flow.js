(function (root) {
  'use strict';
  var W = root.__wording;
  var api = null;
  var seq = 0;
  var session = null;

  function cfg() { return api.getConfig(); }

  function end() {
    seq++;
    session = null;
    W.replyCard.hide();
  }

  function selectedSnippets(s) {
    return (s.snippets || []).filter(function (sn, i) { return !s.excluded[i]; });
  }

  // selection.js dedupes on the selected text; without this a dismissed card
  // would never offer Reply again for the same selection.
  function close() {
    W.selection.reset();
    W.overlay.clearSelection();
  }

  function copyText(text) {
    if (!text) return;
    var fallback = function () {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;opacity:0';
        document.documentElement.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.documentElement.removeChild(ta);
      } catch (e) {}
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(fallback);
    } else {
      fallback();
    }
  }

  function apply(s, text) {
    var ctx = s.ctx;
    if (ctx.kind !== 'field' || !ctx.field || !ctx.field.isConnected) return copyText(text);
    var now = ctx.field.isContentEditable ? ctx.field.textContent : ctx.field.value;
    if (now.slice(ctx.start, ctx.end) === ctx.text &&
        W.fields.applySuggestion(ctx.field, { start: ctx.start, end: ctx.end, suggestion: text })) {
      close();
      return;
    }
    render(s, 'error', 'The selected text changed; select it again.');
  }

  function render(s, status, message) {
    var c = cfg();
    W.replyCard.show(s.ctx.field || null, s.ctx.rect, {
      status: status,
      original: s.ctx.text,
      result: s.result,
      missing: s.missing,
      error: message || '',
      snippets: s.snippets,
      excluded: s.excluded,
      projects: s.projects,
      selectedProjects: s.projectIds,
      warnings: s.warnings,
      styleSamples: s.styleSamples,
      tones: W.config.REPLY_TONES.slice(),
      tone: s.tone,
      refines: W.config.REFINES.slice(),
      refine: s.refine,
      learn: s.learn.get(),
      onLearn: function () { s.learn.toggle(s.result); },
      groundedOnly: c.groundedOnly,
      canApply: s.ctx.kind === 'field',
      shadowMode: c.shadowMode,
      onTone: function (tone) { s.tone = tone; run(s, { tone: tone, keepContext: true }); },
      onRefine: function (refine) { run(s, { refine: refine, keepContext: true }); },
      onProject: function (id) {
        var i = s.projectIds.indexOf(id);
        if (i === -1) s.projectIds.push(id);
        else s.projectIds.splice(i, 1);
        api.setProjects(s.projectIds);
        run(s, {});
      },
      onToggleSnippet: function (index, checked) {
        if (checked) delete s.excluded[index];
        else s.excluded[index] = true;
        render(s, 'ready', '');
      },
      onRegenerate: function () { run(s, { keepContext: true }); },
      onCopy: function (text) { copyText(text || s.result); },
      onApply: function (text) { apply(s, text || s.result); },
      onDismiss: close
    });
  }

  function merge(s, res, keepContext) {
    s.result = res.reply || '';
    s.missing = res.missing || '';
    s.styleSamples = res.styleSamples || 0;
    if (!keepContext || !s.snippets.length) {
      s.snippets = res.snippets || [];
      s.excluded = {};
    }
    if (!s.projectIds.length && res.projectIds && res.projectIds.length) s.projectIds = res.projectIds.slice();
    var warns = (res.warnings || []).slice();
    (res.contextErrors || []).forEach(function (e) { warns.push('Context: ' + e); });
    s.warnings = warns.filter(Boolean).slice(0, 4);
  }

  // keepContext re-drafts from the snippets the user already curated.
  async function run(s, o) {
    seq++;
    var mine = seq;
    var keep = !!o.keepContext;
    // A refinement reshapes the previous draft once; any other redraft starts clean, so only the chip that made this draft stays lit.
    s.refine = o.refine || '';
    s.learn.reset();
    render(s, 'loading', '');
    try {
      var res = await api.generateReply({
        text: s.ctx.text,
        page: { title: document.title || '', url: location.href || '' },
        tone: o.tone || s.tone,
        length: s.length,
        projectIds: s.projectIds.slice(),
        refine: o.refine || '',
        previousDraft: s.result || '',
        snippets: keep && s.snippets.length ? selectedSnippets(s) : undefined
      });
      if (mine !== seq || session !== s) return;
      merge(s, res, keep);
      render(s, 'ready', '');
    } catch (err) {
      if (mine !== seq || session !== s || (err && err.name === 'AbortError')) return;
      render(s, 'error', String((err && err.message) || err));
    }
  }

  function open(apiInstance, ctx) {
    api = apiInstance;
    var c = cfg();
    if (!c.replyEnabled) return;
    seq++;
    var s = session = {
      ctx: ctx,
      tone: c.replyTone,
      length: c.replyLength,
      projectIds: (c.projectIds || []).slice(),
      projects: [],
      snippets: [],
      excluded: {},
      result: '',
      missing: '',
      warnings: [],
      styleSamples: 0
    };
    s.learn = W.learn.controller(function (text) { return api.explain(text); }, function () {
      if (session === s && s.result) render(s, 'ready', '');
    });
    run(s, {});
    api.fetchProjects().then(function (projects) {
      if (session !== s || !projects || !projects.length) return;
      s.projects = projects;
      if (s.result) render(s, 'ready', '');
    }).catch(function () {});
  }

  W.overlay.onClear(end);

  W.replyFlow = { open: open, end: end };
})(globalThis);
