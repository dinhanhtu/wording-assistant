(function (root) {
  'use strict';
  var W = root.__wording;

  function languageLine(cfg) {
    return cfg.language && cfg.language !== 'auto'
      ? 'The text is in ' + cfg.language + '; use that language.'
      : 'Detect and preserve the language of the text.';
  }

  var TONE_INSTRUCTIONS = {
    professional: 'Use a polished, professional tone.',
    simple: 'Use simple, plain wording that is easy to understand.',
    casual: 'Use a casual, conversational tone.',
    formal: 'Use a formal, business-appropriate tone.',
    meeting: 'Use a clear, concise tone suitable for a meeting update or meeting notes.',
    concise: 'Keep the wording concise and direct.',
    friendly: 'Use a warm, friendly tone.',
    academic: 'Use a formal, academic tone.'
  };

  function toneLine(cfg) {
    if (!cfg.tone || cfg.tone === 'neutral') return '';
    return ' ' + (TONE_INSTRUCTIONS[cfg.tone] || ('Prefer a ' + cfg.tone + ' tone.'));
  }

  function buildMessages(text, cfg) {
    var language = languageLine(cfg);
    var tone = toneLine(cfg);
    var system = [
      'You are an inline wording assistant that reviews text a user is typing in a web form.',
      language,
      'Find concise improvements to wording, grammar, spelling, clarity, or tone.' + tone,
      'Return ONLY a JSON object with this shape: {"issues":[{"start":0,"end":3,"original":"teh","suggestion":"the","reason":"Spelling","severity":"spelling"}]}.',
      'start and end are 0-based character offsets into the user text; original must exactly match the substring at [start,end].',
      'Use severity one of: grammar, spelling, wording, clarity, tone.',
      'Only include genuine, useful issues; return at most ' + (cfg.maxIssues || 5) + ' issues sorted by start.',
      'If nothing needs improvement return {"issues":[]}. Do not use markdown fences or add any text outside the JSON.'
    ].join(' ');
    return [
      { role: 'system', content: system },
      { role: 'user', content: String(text) }
    ];
  }

  function extractCandidate(raw) {
    if (raw && typeof raw === 'object') return raw;
    if (typeof raw !== 'string') throw new Error('Model returned no text');
    var s = raw.trim();
    s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    try { return JSON.parse(s); } catch (e) {}
    var first = s.indexOf('{');
    var last = s.lastIndexOf('}');
    if (first !== -1 && last > first) {
      try { return JSON.parse(s.slice(first, last + 1)); } catch (e) {}
    }
    var a = s.indexOf('[');
    var b = s.lastIndexOf(']');
    if (a !== -1 && b > a) {
      try { return JSON.parse(s.slice(a, b + 1)); } catch (e) {}
    }
    throw new Error('Model output is not valid JSON');
  }

  function normalizeSeverity(v) {
    var s = String(v || '').toLowerCase();
    if (s.indexOf('gramm') !== -1) return 'grammar';
    if (s.indexOf('spell') !== -1) return 'spelling';
    if (s.indexOf('clarity') !== -1 || s.indexOf('clear') !== -1) return 'clarity';
    if (s.indexOf('tone') !== -1) return 'tone';
    return 'wording';
  }

  function locateOriginal(text, original, hint) {
    if (!original) return -1;
    var idx = text.indexOf(original);
    if (idx === -1) return -1;
    if (!(hint >= 0)) return idx;
    var best = idx;
    var bestDist = Math.abs(idx - hint);
    var next = idx;
    while ((next = text.indexOf(original, next + 1)) !== -1) {
      var d = Math.abs(next - hint);
      if (d < bestDist) { best = next; bestDist = d; }
    }
    return best;
  }

  function normalizeIssue(item, text) {
    if (!item || typeof item !== 'object') return null;
    var original = item.original != null ? String(item.original)
      : (item.text != null ? String(item.text) : '');
    var suggestion = item.suggestion != null ? String(item.suggestion)
      : (item.replacement != null ? String(item.replacement) : '');
    var start = Number.isInteger(item.start) ? item.start : -1;
    var end = Number.isInteger(item.end) ? item.end : -1;
    if (!original && start >= 0 && end > start && end <= text.length) {
      original = text.slice(start, end);
    }
    if (end <= start && original && start >= 0) end = start + original.length;
    var matches = start >= 0 && end <= text.length && end > start &&
      text.slice(start, end) === original;
    if (!matches) {
      var idx = locateOriginal(text, original, start);
      if (idx === -1) return null;
      start = idx;
      end = idx + original.length;
    }
    if (!original || suggestion === original) return null;
    if (start < 0 || end > text.length || end <= start) return null;
    var reason = item.reason != null ? String(item.reason)
      : (item.explanation != null ? String(item.explanation) : '');
    return {
      start: start,
      end: end,
      original: original,
      suggestion: suggestion,
      reason: reason,
      severity: normalizeSeverity(item.severity || item.type)
    };
  }

  function parseIssues(raw, text, maxIssues) {
    text = String(text || '');
    var data = extractCandidate(raw);
    var list = Array.isArray(data) ? data
      : (data && Array.isArray(data.issues) ? data.issues : null);
    if (!list) {
      if (data && typeof data === 'object') return [];
      throw new Error('Model output missing issues array');
    }
    var out = [];
    var seen = new Set();
    for (var i = 0; i < list.length; i++) {
      var issue = normalizeIssue(list[i], text);
      if (!issue) continue;
      var key = issue.start + ':' + issue.end + ':' + issue.suggestion;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(issue);
    }
    out.sort(function (a, b) { return a.start - b.start || a.end - b.end; });
    var filtered = [];
    var lastEnd = -1;
    for (var j = 0; j < out.length; j++) {
      if (out[j].start < lastEnd) continue;
      filtered.push(out[j]);
      lastEnd = out[j].end;
    }
    return filtered.slice(0, maxIssues || 5);
  }

  function issueSignature(issue) {
    return issue.start + ':' + issue.end + ':' + issue.original + ':' + issue.suggestion;
  }

  function buildRewriteMessages(text, cfg) {
    var system = [
      'You are a writing assistant that rewrites the selected sentence or paragraph.',
      languageLine(cfg),
      'Improve wording, grammar, clarity and flow while preserving the original meaning, intent and level of detail.' + toneLine(cfg),
      'Return ONLY a JSON object of the form {"rewrite":"<rewritten text>"}. Do not include explanations or markdown fences.',
      'Keep the same language and paragraph breaks. If no improvement is needed, return the original text.'
    ].join(' ');
    return [
      { role: 'system', content: system },
      { role: 'user', content: String(text) }
    ];
  }

  function rewriteValue(data) {
    if (!data || typeof data !== 'object') return null;
    var v = data.rewrite !== undefined ? data.rewrite
      : (data.suggestion !== undefined ? data.suggestion : data.text);
    return typeof v === 'string' ? v.trim() : null;
  }

  function parseRewrite(raw) {
    var out = '';
    if (raw && typeof raw === 'object') {
      out = rewriteValue(raw) || '';
    } else if (typeof raw === 'string') {
      var s = raw.trim();
      s = s.replace(/^```(?:json|text)?\s*/i, '').replace(/\s*```$/, '').trim();
      if (s) {
        if (s[0] === '{' || s[0] === '[') {
          try {
            out = rewriteValue(JSON.parse(s)) || '';
          } catch (e) {}
          if (!out) {
            var first = s.indexOf('{');
            var last = s.lastIndexOf('}');
            if (first !== -1 && last > first && (first !== 0 || last !== s.length - 1)) {
              try { out = rewriteValue(JSON.parse(s.slice(first, last + 1))) || ''; } catch (e) {}
            }
          }
          if (!out) throw new Error('Model returned an empty rewrite');
        } else {
          out = s;
        }
      }
    }
    out = String(out || '').trim();
    if (!out) throw new Error('Model returned an empty rewrite');
    return out;
  }

  W.prompt = {
    buildMessages: buildMessages,
    buildRewriteMessages: buildRewriteMessages,
    parseIssues: parseIssues,
    parseRewrite: parseRewrite,
    issueSignature: issueSignature
  };
})(globalThis);
