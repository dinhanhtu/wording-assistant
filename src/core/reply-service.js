(function (root) {
  'use strict';
  var W = root.__wording;

  // Context retrieval and drafting for Reply. It runs wherever the model call is
  // allowed to happen: the extension background or the page (userscript).

  function headers(cfg, extra) {
    var out = Object.assign({}, extra || {});
    if (cfg.replyHelperToken) out['X-Reply-Token'] = cfg.replyHelperToken;
    return out;
  }

  async function helperFetch(cfg, path, body) {
    var base = String(cfg.replyHelperUrl || '').replace(/\/+$/, '');
    if (!base) throw new Error('No Reply helper URL configured');
    var opts = { headers: headers(cfg) };
    if (body !== undefined) {
      opts.method = 'POST';
      opts.headers = headers(cfg, { 'Content-Type': 'application/json' });
      opts.body = JSON.stringify(body);
    }
    var res = await fetch(base + path, opts);
    var text = await res.text();
    var data;
    try { data = JSON.parse(text); } catch (e) { data = null; }
    if (!res.ok) throw new Error((data && data.error) || ('helper HTTP ' + res.status));
    if (data === null) throw new Error('helper returned non-JSON response');
    return data;
  }

  function normalize(raw) {
    var out = raw && typeof raw === 'object' ? raw : { reply: String(raw || '') };
    out.reply = String(out.reply || '').trim();
    out.missing = String(out.missing || '').trim();
    ['snippets', 'warnings', 'projects', 'projectIds', 'contextErrors'].forEach(function (k) {
      out[k] = Array.isArray(out[k]) ? out[k] : [];
    });
    return out;
  }

  async function viaHelper(payload, cfg, style) {
    return helperFetch(cfg, '/generate', Object.assign({}, payload, {
      projectIds: Array.isArray(payload.projectIds) ? payload.projectIds : cfg.projectIds,
      autoProjects: cfg.autoProjects,
      sources: payload.sources || cfg.sources,
      maxSnippets: cfg.maxSnippets,
      maxContextChars: cfg.maxContextChars,
      maxContextSentences: cfg.maxContextSentences,
      groundedOnly: payload.groundedOnly !== undefined ? payload.groundedOnly : cfg.groundedOnly,
      language: cfg.language,
      learnStyle: cfg.learnStyle,
      style: style || undefined
    }));
  }

  async function retrieve(payload, cfg) {
    var out = { snippets: [], projectIds: [], errors: [] };
    try {
      var ctx = await helperFetch(cfg, '/context', {
        text: payload.text || '',
        page: payload.page || {},
        projectIds: Array.isArray(payload.projectIds) ? payload.projectIds : cfg.projectIds,
        autoProjects: cfg.autoProjects,
        sources: payload.sources || cfg.sources,
        maxSnippets: cfg.maxSnippets,
        maxContextChars: cfg.maxContextChars,
        maxContextSentences: cfg.maxContextSentences
      });
      out.snippets = Array.isArray(ctx.snippets) ? ctx.snippets : [];
      out.projectIds = Array.isArray(ctx.projectIds) ? ctx.projectIds : [];
      (ctx.errors || []).forEach(function (e) {
        out.errors.push((e.provider || 'context') + ': ' + (e.error || String(e)));
      });
    } catch (err) {
      out.errors.push('helper: ' + String((err && err.message) || err));
    }
    return out;
  }

  async function direct(payload, cfg, style, signal) {
    var ctx = Array.isArray(payload.snippets)
      ? { snippets: payload.snippets, projectIds: [], errors: [] }
      : await retrieve(payload, cfg);
    var request = {
      text: payload.text || '',
      page: payload.page || {},
      tone: payload.tone || cfg.replyTone,
      length: payload.length || cfg.replyLength,
      groundedOnly: payload.groundedOnly !== undefined ? !!payload.groundedOnly : cfg.groundedOnly,
      refine: payload.refine || '',
      previousDraft: payload.previousDraft || '',
      snippets: ctx.snippets,
      style: style || undefined
    };
    var messages = W.replyPrompt.buildReplyMessages(request, cfg);
    var raw = await W.model.directFetch({ messages: messages, config: cfg, signal: signal });
    var parsed = W.replyPrompt.parseReply(raw);
    return {
      reply: parsed.reply,
      missing: parsed.missing,
      snippets: ctx.snippets,
      projectIds: ctx.projectIds,
      warnings: ctx.errors.length
        ? ['Some local context was unavailable (' + ctx.errors.length + ' issue' + (ctx.errors.length === 1 ? '' : 's') + ').']
        : [],
      contextErrors: ctx.errors
    };
  }

  async function generate(payload, cfg, style, signal) {
    payload = payload || {};
    var s = cfg.learnStyle === false ? null : style;
    var out = normalize(cfg.replyHelperMode
      ? await viaHelper(payload, cfg, s)
      : await direct(payload, cfg, s, signal));
    out.styleSamples = s ? s.samples : 0;
    return out;
  }

  async function projects(cfg) {
    try {
      var data = await helperFetch(cfg, '/projects');
      return Array.isArray(data) ? data : (data.projects || []);
    } catch (e) {
      return [];
    }
  }

  async function health(cfg) {
    try {
      return await helperFetch(cfg, '/healthz');
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  }

  W.replyService = {
    generate: generate,
    projects: projects,
    health: health,
    helperFetch: helperFetch,
    normalize: normalize
  };
})(globalThis);
