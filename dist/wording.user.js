// ==UserScript==
// @name         Wording Assistant
// @namespace    https://local/wording
// @version      0.1.1
// @description  Inline wording suggestions with any OpenAI-compatible model
// @match        *://*/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function (root) {
  'use strict';
  var W = (root.__wording = root.__wording || {});

  var DEFAULTS = {
    enabled: true,
    baseUrl: 'http://localhost:4000/v1',
    apiKey: '',
    model: 'qwen3.6-flash',
    language: 'auto',
    tone: 'neutral',
    debounceMs: 700,
    minChars: 6,
    maxIssues: 5,
    maxTextChars: 4000,
    showSettingsButton: false,
    shadowMode: 'closed',
    selectionAction: true,
    selectionMinChars: 4,
    authMode: 'apiKey',
    helperUrl: 'http://127.0.0.1:9321'
  };

  var PRESETS = [
    'qwen3.6-flash',
    'qwen-gw-32b',
    'qwen-gw-next-80b',
    'qwen-gw-235b',
    'qwen-gw-coder-next',
    'gemini-gw-2-5-flash',
    'gpt-4o-mini',
    'alibaba-token-plan/qwen3.6-flash',
    'alibaba-token-plan/qwen3.8-flash',
    'anthropic/claude-sonnet-5-5',
    'anthropic/claude-haiku-5-5',
    'google/gemini-3.7-flash'
  ];

  var TONES = ['neutral', 'professional', 'simple', 'casual', 'formal', 'meeting', 'concise', 'friendly', 'academic'];
  var REWRITE_TONES = ['professional', 'simple', 'casual', 'formal', 'meeting'];

  function normalizeConfig(input) {
    var cfg = Object.assign({}, DEFAULTS);
    if (input && typeof input === 'object') {
      Object.keys(DEFAULTS).forEach(function (k) {
        if (input[k] !== undefined && input[k] !== null) cfg[k] = input[k];
      });
    }
    cfg.enabled = !!cfg.enabled;
    cfg.baseUrl = String(cfg.baseUrl || '').trim();
    cfg.apiKey = String(cfg.apiKey || '');
    cfg.model = String(cfg.model || '').trim() || DEFAULTS.model;
    cfg.language = String(cfg.language || 'auto').trim() || 'auto';
    cfg.tone = TONES.indexOf(cfg.tone) !== -1 ? cfg.tone : DEFAULTS.tone;
    cfg.debounceMs = Math.min(10000, Math.max(50, Number(cfg.debounceMs) || DEFAULTS.debounceMs));
    cfg.minChars = Math.max(1, Number(cfg.minChars) || DEFAULTS.minChars);
    cfg.maxIssues = Math.min(20, Math.max(1, Number(cfg.maxIssues) || DEFAULTS.maxIssues));
    cfg.maxTextChars = Math.max(200, Number(cfg.maxTextChars) || DEFAULTS.maxTextChars);
    cfg.showSettingsButton = !!cfg.showSettingsButton;
    cfg.shadowMode = cfg.shadowMode === 'open' ? 'open' : 'closed';
    cfg.selectionAction = cfg.selectionAction !== false;
    cfg.selectionMinChars = Math.max(1, Number(cfg.selectionMinChars) || DEFAULTS.selectionMinChars);
    cfg.authMode = cfg.authMode === 'ompGateway' ? 'ompGateway' : 'apiKey';
    cfg.helperUrl = String(cfg.helperUrl || DEFAULTS.helperUrl).trim().replace(/\/+$/, '');
    return cfg;
  }

  function chatUrl(baseUrl) {
    var u = String(baseUrl || '').trim().replace(/\/+$/, '');
    if (!u) u = DEFAULTS.baseUrl;
    if (/\/chat\/completions$/.test(u)) return u;
    if (/\/v1$/.test(u)) return u + '/chat/completions';
    return u + '/v1/chat/completions';
  }

  W.config = {
    DEFAULTS: DEFAULTS,
    PRESETS: PRESETS,
    TONES: TONES,
    REWRITE_TONES: REWRITE_TONES,
    normalizeConfig: normalizeConfig,
    chatUrl: chatUrl
  };
})(globalThis);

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

(function (root) {
  'use strict';
  var W = root.__wording;

  function extractContent(data) {
    if (!data) return null;
    if (typeof data === 'string') return data;
    var choice = data.choices && data.choices[0];
    var content = choice && choice.message ? choice.message.content : undefined;
    if (content === undefined && choice && choice.text !== undefined) content = choice.text;
    if (content === undefined) content = data.content;
    if (Array.isArray(content)) {
      return content.map(function (part) {
        return typeof part === 'string' ? part : (part && part.text ? part.text : '');
      }).join('');
    }
    return content;
  }

  async function directFetch(request) {
    var cfg = request.config;
    var url = W.config.chatUrl(cfg.baseUrl);
    var headers = { 'Content-Type': 'application/json' };
    if (cfg.apiKey) headers.Authorization = 'Bearer ' + cfg.apiKey;
    var body = { model: cfg.model, messages: request.messages, temperature: 0.2 };
    var res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify(body),
        signal: request.signal
      });
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      throw new Error('Could not reach model endpoint ' + url + ': ' +
        (err && err.message ? err.message : err));
    }
    var text = await res.text();
    if (!res.ok) {
      throw new Error('Model request failed (' + res.status + '): ' + text.slice(0, 200));
    }
    var data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      throw new Error('Model endpoint returned non-JSON HTTP body');
    }
    var content = extractContent(data);
    if (typeof content !== 'string') throw new Error('Model response is missing message content');
    return content;
  }

  async function checkText(text, cfg, transport, signal) {
    var messages = W.prompt.buildMessages(text, cfg);
    var raw = transport
      ? await transport({ messages: messages, config: cfg, text: text, signal: signal, kind: 'check' })
      : await directFetch({ messages: messages, config: cfg, signal: signal });
    return W.prompt.parseIssues(raw, text, cfg.maxIssues);
  }

  async function rewriteText(text, cfg, transport, signal) {
    var messages = W.prompt.buildRewriteMessages(text, cfg);
    var raw = transport
      ? await transport({ messages: messages, config: cfg, text: text, signal: signal, kind: 'rewrite' })
      : await directFetch({ messages: messages, config: cfg, signal: signal });
    return W.prompt.parseRewrite(raw);
  }

  W.model = {
    checkText: checkText,
    rewriteText: rewriteText,
    directFetch: directFetch,
    extractContent: extractContent
  };
})(globalThis);

(function (root) {
  'use strict';
  var W = root.__wording;
  var mirrorEl = null;

  function editableRoot(el) {
    if (!el || !el.isContentEditable) return null;
    var node = el;
    while (node.parentElement && node.parentElement.isContentEditable) node = node.parentElement;
    return node;
  }

  function resolveField(target) {
    if (!target || target.nodeType !== 1) return null;
    if (target.tagName === 'TEXTAREA') return target;
    if (target.tagName === 'INPUT') {
      var type = (target.getAttribute('type') || 'text').toLowerCase();
      if (type === '' || type === 'text' || type === 'search' ||
          type === 'email' || type === 'url') return target;
      return null;
    }
    return editableRoot(target);
  }

  function isDisabledField(field) {
    if (!field) return true;
    if (field.disabled || field.readOnly) return true;
    if (field.tagName === 'INPUT' &&
        (field.getAttribute('type') || '').toLowerCase() === 'password') return true;
    if (field.closest && field.closest('[data-wording-ignore]')) return true;
    return false;
  }

  function getText(field) {
    if (!field) return '';
    if (field.isContentEditable) return field.textContent || '';
    return field.value || '';
  }

  function rangeFromOffsets(field, start, end) {
    var doc = field.ownerDocument || document;
    var walker = doc.createTreeWalker(field, NodeFilter.SHOW_TEXT, null);
    var pos = 0, startNode = null, startOffset = 0, endNode = null, endOffset = 0;
    var node;
    while ((node = walker.nextNode())) {
      var len = node.nodeValue.length;
      if (!startNode && start <= pos + len) {
        startNode = node;
        startOffset = Math.min(len, Math.max(0, start - pos));
      }
      if (!endNode && end <= pos + len) {
        endNode = node;
        endOffset = Math.min(len, Math.max(0, end - pos));
      }
      if (startNode && endNode) break;
      pos += len;
    }
    if (!startNode || !endNode) return null;
    var range = doc.createRange();
    range.setStart(startNode, startOffset);
    range.setEnd(endNode, endOffset);
    return range;
  }

  function domRects(range) {
    var out = [];
    if (!range) return out;
    var list = range.getClientRects();
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (r.width > 0 && r.height > 0) {
        out.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
      }
    }
    return out;
  }

  function measureContentEditable(field, issues) {
    return issues.map(function (issue, index) {
      var range = rangeFromOffsets(field, issue.start, issue.end);
      return { issue: issue, index: index, rects: domRects(range) };
    });
  }

  function buildMirror(field) {
    var cs = getComputedStyle(field);
    var rect = field.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    var doc = field.ownerDocument;
    var parent = doc.body || doc.documentElement;
    if (!mirrorEl) mirrorEl = doc.createElement('div');
    var m = mirrorEl;
    if (m.parentNode !== parent) parent.appendChild(m);
    m.setAttribute('aria-hidden', 'true');
    var s = m.style;
    s.cssText = 'position:fixed;visibility:hidden;pointer-events:none;margin:0;' +
      'background:transparent;overflow:hidden;z-index:-1;';
    s.left = rect.left + 'px';
    s.top = rect.top + 'px';
    s.width = rect.width + 'px';
    s.height = rect.height + 'px';
    s.boxSizing = cs.boxSizing;
    s.paddingTop = cs.paddingTop;
    s.paddingRight = cs.paddingRight;
    s.paddingBottom = cs.paddingBottom;
    s.paddingLeft = cs.paddingLeft;
    s.borderTopWidth = cs.borderTopWidth;
    s.borderRightWidth = cs.borderRightWidth;
    s.borderBottomWidth = cs.borderBottomWidth;
    s.borderLeftWidth = cs.borderLeftWidth;
    s.borderTopStyle = cs.borderTopStyle;
    s.borderRightStyle = cs.borderRightStyle;
    s.borderBottomStyle = cs.borderBottomStyle;
    s.borderLeftStyle = cs.borderLeftStyle;
    s.borderTopColor = cs.borderTopColor;
    s.borderRightColor = cs.borderRightColor;
    s.borderBottomColor = cs.borderBottomColor;
    s.borderLeftColor = cs.borderLeftColor;
    s.fontFamily = cs.fontFamily;
    s.fontSize = cs.fontSize;
    s.fontWeight = cs.fontWeight;
    s.fontStyle = cs.fontStyle;
    s.lineHeight = cs.lineHeight;
    s.letterSpacing = cs.letterSpacing;
    s.wordSpacing = cs.wordSpacing;
    s.textTransform = cs.textTransform;
    s.textIndent = cs.textIndent;
    s.textAlign = cs.textAlign;
    s.direction = cs.direction;
    s.whiteSpace = field.tagName === 'INPUT' ? 'pre'
      : (cs.whiteSpace === 'nowrap' ? 'pre' : 'pre-wrap');
    s.overflowWrap = cs.overflowWrap;
    s.wordBreak = cs.wordBreak;
    return m;
  }

  function measureInput(field, issues, text) {
    var m = buildMirror(field);
    if (!m) {
      return issues.map(function (issue, index) { return { issue: issue, index: index, rects: [] }; });
    }
    var doc = field.ownerDocument;
    var frag = doc.createDocumentFragment();
    var spans = [];
    var pos = 0;
    issues.forEach(function (issue, i) {
      if (issue.start > pos) frag.appendChild(doc.createTextNode(text.slice(pos, issue.start)));
      var span = doc.createElement('span');
      span.textContent = text.slice(issue.start, issue.end) || '\u200b';
      frag.appendChild(span);
      spans.push(span);
      pos = issue.end;
    });
    if (pos < text.length) frag.appendChild(doc.createTextNode(text.slice(pos)));
    if (text.endsWith('\n')) frag.appendChild(doc.createTextNode('\u200b'));
    while (m.firstChild) m.removeChild(m.firstChild);
    m.appendChild(frag);
    m.scrollTop = field.scrollTop || 0;
    m.scrollLeft = field.scrollLeft || 0;
    var out = issues.map(function (issue, i) {
      var span = spans[i];
      var rects = [];
      if (span) {
        var list = span.getClientRects();
        for (var k = 0; k < list.length; k++) {
          var r = list[k];
          if (r.width > 0 && r.height > 0) {
            rects.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
          }
        }
      }
      return { issue: issue, index: i, rects: rects };
    });
    m.remove();
    return out;
  }

  function measureIssueRects(field, issues) {
    var text = getText(field);
    if (field.isContentEditable) return measureContentEditable(field, issues);
    return measureInput(field, issues, text);
  }

  function dispatchInput(field, suggestion) {
    var event;
    try {
      event = new InputEvent('input', {
        bubbles: true,
        inputType: 'insertReplacementText',
        data: suggestion
      });
    } catch (e) {
      event = new Event('input', { bubbles: true });
    }
    field.dispatchEvent(event);
  }

  function applySuggestion(field, issue) {
    if (!field || !issue) return false;
    var doc = field.ownerDocument || document;
    var sel = window.getSelection();
    if (field.isContentEditable) {
      var range = rangeFromOffsets(field, issue.start, issue.end);
      if (!range) return false;
      var before = field.textContent || '';
      var expected = before.slice(0, issue.start) + issue.suggestion + before.slice(issue.end);
      field.focus();
      var usedExec = false;
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(range);
        try { usedExec = doc.execCommand('insertText', false, issue.suggestion); } catch (e) { usedExec = false; }
      }
      if (!usedExec || (field.textContent || '') !== expected) {
        var r2 = rangeFromOffsets(field, issue.start, issue.end);
        if (!r2) return false;
        r2.deleteContents();
        var node = doc.createTextNode(issue.suggestion);
        r2.insertNode(node);
        try {
          var caret = doc.createRange();
          caret.setStartAfter(node);
          caret.collapse(true);
          sel.removeAllRanges();
          sel.addRange(caret);
        } catch (e) {}
      }
      dispatchInput(field, issue.suggestion);
      return true;
    }
    var value = field.value || '';
    var next = value.slice(0, issue.start) + issue.suggestion + value.slice(issue.end);
    field.focus();
    var usedExecInput = false;
    try {
      field.setSelectionRange(issue.start, issue.end);
      usedExecInput = doc.execCommand('insertText', false, issue.suggestion);
    } catch (e) { usedExecInput = false; }
    if (!usedExecInput || field.value !== next) {
      var proto = field.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      var desc = Object.getOwnPropertyDescriptor(proto, 'value');
      try {
        if (desc && desc.set) desc.set.call(field, next);
        else field.value = next;
      } catch (e) {
        field.value = next;
      }
      if (field.value !== next) field.value = next;
    }
    try {
      var pos = issue.start + issue.suggestion.length;
      field.setSelectionRange(pos, pos);
    } catch (e) {}
    dispatchInput(field, issue.suggestion);
    return true;
  }

  function unionRects(rects) {
    if (!rects.length) return null;
    var left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    rects.forEach(function (r) {
      left = Math.min(left, r.left);
      top = Math.min(top, r.top);
      right = Math.max(right, r.right);
      bottom = Math.max(bottom, r.bottom);
    });
    return { left: left, top: top, right: right, bottom: bottom, width: right - left, height: bottom - top };
  }

  function domOffset(field, node, offset) {
    var walked = 0;
    var found = -1;
    function visit(el) {
      if (found !== -1) return true;
      if (el === node && el.nodeType === 3) {
        found = walked + Math.min(offset, el.nodeValue.length);
        return true;
      }
      if (el.nodeType === 3) {
        walked += el.nodeValue.length;
        return false;
      }
      if (el.nodeType === 1) {
        for (var i = 0; i < el.childNodes.length; i++) {
          if (el === node && i === offset) {
            found = walked;
            return true;
          }
          if (visit(el.childNodes[i])) return true;
        }
        if (el === node && offset >= el.childNodes.length) {
          found = walked;
          return true;
        }
      }
      return false;
    }
    visit(field);
    return found;
  }

  function getFieldSelection(field) {
    if (!field) return null;
    if (!field.isContentEditable) {
      var start = field.selectionStart;
      var end = field.selectionEnd;
      if (start == null || end == null || end <= start) return null;
      var text = field.value.slice(start, end);
      if (!text) return null;
      var measured = measureInput(field, [{ start: start, end: end, original: text }], field.value);
      var rects = measured.length ? measured[0].rects : [];
      var rect = unionRects(rects) || field.getBoundingClientRect();
      return { start: start, end: end, text: text, rect: rect, rects: rects };
    }
    var sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
    var range = sel.getRangeAt(0);
    var common = range.commonAncestorContainer;
    if (common !== field && !field.contains(common)) return null;
    var s = domOffset(field, range.startContainer, range.startOffset);
    var e = domOffset(field, range.endContainer, range.endOffset);
    if (s < 0 || e <= s) return null;
    var selectedText = (field.textContent || '').slice(s, e);
    if (!selectedText) return null;
    var domRectsList = domRects(range);
    var b = range.getBoundingClientRect();
    var r = (b.width > 0 || b.height > 0) ? { left: b.left, top: b.top, right: b.right, bottom: b.bottom, width: b.width, height: b.height } : unionRects(domRectsList);
    if (!r) return null;
    return { start: s, end: e, text: selectedText, rect: r, rects: domRectsList };
  }

  W.fields = {
    resolveField: resolveField,
    isDisabledField: isDisabledField,
    getText: getText,
    measureIssueRects: measureIssueRects,
    applySuggestion: applySuggestion,
    getFieldSelection: getFieldSelection
  };
})(globalThis);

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

  function showSelectionAction(field, rect, onClick, shadowMode) {
    ensureHost(field, shadowMode || 'closed');
    selHandler = onClick || null;
    placeNear(selBtn, rect, true);
  }

  function hideSelectionAction() {
    if (selBtn) selBtn.style.display = 'none';
    selHandler = null;
  }

  function clearSelection() {
    if (selBtn) selBtn.style.display = 'none';
    if (rwCard) rwCard.style.display = 'none';
    selHandler = null;
    rwState = null;
  }

  function showRewrite(field, rect, state) {
    ensureHost(field, state.shadowMode || 'closed');
    hideSelectionAction();
    rwState = state;
    while (rwCard.firstChild) rwCard.removeChild(rwCard.firstChild);
    var title = document.createElement('div');
    title.className = 'lab';
    title.textContent = state.status === 'loading' ? 'Wording\u2026' : 'Wording';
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
      wait.textContent = 'Rewriting...';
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
    showRewrite: showRewrite,
    getDebug: getDebug
  };
})(globalThis);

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
        if (el && el.closest && el.closest('#wording-assistant-host, #wording-settings-host, #reply-assistant-host, #reply-settings-host')) return null;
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
      return;
    }
    if (current && current.kind === ctx.kind && current.text === ctx.text &&
        current.start === ctx.start && current.end === ctx.end) return;
    current = ctx;
    var c = cfg();
    W.overlay.showSelectionAction(ctx.field || null, ctx.rect, function () {
      openRewrite(ctx);
    }, c.shadowMode);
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
      W.overlay.showRewrite(ctx.field || null, ctx.rect, Object.assign({}, common, {
        status: 'ready',
        result: result,
        canApply: canApply,
        shadowMode: c.shadowMode,
        onApply: function () {
          if (!canApply) return;
          if (ctx.field && ctx.field.isConnected) {
            var now = ctx.field.isContentEditable ? ctx.field.textContent : ctx.field.value;
            if (now.slice(ctx.start, ctx.end) === ctx.text &&
                W.fields.applySuggestion(ctx.field, {
                  start: ctx.start, end: ctx.end, suggestion: result
                })) {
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
      }));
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

  W.selection = { attach: attach, detach: detach, refresh: refresh };
})(globalThis);

(function (root) {
  'use strict';
  var W = root.__wording;
  var overlay = W.overlay;
  var cfg = W.config.normalizeConfig();
  var transport = null;
  var started = false;
  var activeField = null;
  var states = new WeakMap();
  var seq = 0;
  var rafPending = false;
  var listeners = [];

  function stateFor(field) {
    var st = states.get(field);
    if (!st) {
      st = {
        issues: [], checked: false, lastText: null, timer: null,
        seq: 0, controller: null, dismissed: new Set(),
        lastError: null, composing: false
      };
      states.set(field, st);
    }
    return st;
  }

  function on(el, type, fn, capture) {
    el.addEventListener(type, fn, !!capture);
    listeners.push([el, type, fn, !!capture]);
  }

  function isActive(field) { return !!field && field === activeField; }

  function cancelPending(st) {
    clearTimeout(st.timer);
    st.timer = null;
    if (st.controller) {
      try { st.controller.abort(); } catch (e) {}
      st.controller = null;
    }
    st.seq = ++seq;
  }

  function clearFieldView(field) {
    var st = states.get(field);
    if (st) { st.issues = []; st.checked = false; }
    if (isActive(field)) overlay.clear();
  }

  function schedule(field, delay) {
    if (!cfg.enabled || !field || W.fields.isDisabledField(field)) return;
    var st = stateFor(field);
    clearTimeout(st.timer);
    st.timer = setTimeout(function () {
      st.timer = null;
      runCheck(field);
    }, delay == null ? cfg.debounceMs : delay);
  }

  async function runCheck(field) {
    if (!cfg.enabled || !field || W.fields.isDisabledField(field)) return;
    var text = W.fields.getText(field);
    if (text.trim().length < cfg.minChars || !/\p{L}/u.test(text)) {
      clearFieldView(field);
      return;
    }
    var st = stateFor(field);
    if (st.lastText === text && st.checked) {
      if (isActive(field)) renderField(field);
      return;
    }
    cancelPending(st);
    st.seq = ++seq;
    var mySeq = st.seq;
    st.lastText = text;
    st.checked = false;
    st.lastError = null;
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    st.controller = controller;
    var sendText = text.slice(0, cfg.maxTextChars);
    try {
      var issues = await W.model.checkText(
        sendText, cfg, transport, controller ? controller.signal : undefined
      );
      if (mySeq !== st.seq) return;
      if (W.fields.getText(field) !== text) return;
      if (!cfg.enabled) return;
      st.issues = issues.filter(function (issue) {
        return !st.dismissed.has(W.prompt.issueSignature(issue));
      });
      st.checked = true;
      if (isActive(field)) renderField(field);
    } catch (err) {
      if (mySeq !== st.seq) return;
      if (err && err.name === 'AbortError') return;
      st.lastError = String((err && err.message) || err);
      st.checked = false;
      try { console.warn('[WordingAssistant]', st.lastError); } catch (e) {}
    }
  }

  function renderField(field) {
    var st = states.get(field);
    if (!cfg.enabled || !isActive(field) || !st || !st.issues || !st.issues.length) {
      if (isActive(field)) overlay.clear();
      return;
    }
    overlay.render(field, st.issues, {
      onApply: function (issue) {
        var ok = W.fields.applySuggestion(field, issue);
        if (!ok) return;
        var after = stateFor(field);
        if (after.lastText === W.fields.getText(field)) {
          after.issues = [];
          after.checked = false;
          after.lastText = null;
          overlay.clear();
          schedule(field, cfg.debounceMs);
        }
      },
      onDismiss: function (issue) {
        st.dismissed.add(W.prompt.issueSignature(issue));
        st.issues = st.issues.filter(function (x) { return x !== issue; });
        renderField(field);
      }
    }, cfg.shadowMode);
  }

  function handleInput(field) {
    if (!cfg.enabled || !field) return;
    var st = stateFor(field);
    if (st.composing) return;
    cancelPending(st);
    st.issues = [];
    st.checked = false;
    st.lastText = null;
    st.dismissed = new Set();
    overlay.clear();
    schedule(field, cfg.debounceMs);
  }

  function reposition() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(function () {
      rafPending = false;
      if (!activeField || !cfg.enabled) return;
      var st = states.get(activeField);
      if (st && st.issues && st.issues.length) renderField(activeField);
    });
  }

  function bind() {
    on(document, 'focusin', function (e) {
      var field = W.fields.resolveField(e.target);
      if (!field || W.fields.isDisabledField(field)) return;
      if (activeField !== field) {
        activeField = field;
        overlay.clear();
      }
      if (!cfg.enabled) return;
      var st = stateFor(field);
      if (st.lastText === W.fields.getText(field) && st.checked && st.issues.length) {
        renderField(field);
      } else {
        schedule(field, 150);
      }
    }, true);

    on(document, 'input', function (e) {
      if (e.isComposing) return;
      var field = W.fields.resolveField(e.target);
      if (field && field === activeField) handleInput(field);
    }, true);

    on(document, 'compositionstart', function (e) {
      var field = W.fields.resolveField(e.target);
      if (field && field === activeField) stateFor(field).composing = true;
    }, true);

    on(document, 'compositionend', function (e) {
      var field = W.fields.resolveField(e.target);
      if (!field || field !== activeField) return;
      stateFor(field).composing = false;
      handleInput(field);
    }, true);

    on(document, 'focusout', function (e) {
      var field = W.fields.resolveField(e.target);
      if (!field || field !== activeField) return;
      setTimeout(function () {
        var next = W.fields.resolveField(document.activeElement);
        if (!next) {
          activeField = null;
          overlay.clear();
        }
      }, 0);
    }, true);

    on(window, 'scroll', reposition, true);
    on(window, 'resize', reposition, true);

    on(document, 'keydown', function (e) {
      if (e.key === 'Escape') overlay.hide(true);
    }, true);

    on(document, 'pointerdown', function (e) {
      var host = document.getElementById('wording-assistant-host');
      if (host && e.target === host) return;
      if (activeField && (e.target === activeField ||
          (e.composedPath && e.composedPath().indexOf(activeField) !== -1))) return;
      overlay.hide(true);
      overlay.clearSelection();
    }, true);
  }

  function configure(next) {
    var prev = cfg;
    cfg = W.config.normalizeConfig(Object.assign({}, cfg, next || {}));
    if (!cfg.enabled) {
      overlay.clear();
      if (activeField) cancelPending(stateFor(activeField));
      return api;
    }
    if (activeField) {
      var st = stateFor(activeField);
      if (prev.model !== cfg.model || prev.baseUrl !== cfg.baseUrl ||
          prev.apiKey !== cfg.apiKey || prev.language !== cfg.language ||
          prev.tone !== cfg.tone) {
        st.lastText = null;
        st.checked = false;
      }
      schedule(activeField, 150);
    }
    return api;
  }

  var api = {
    version: '0.1.0',
    configure: configure,
    getConfig: function () { return Object.assign({}, cfg); },
    setTransport: function (fn) { transport = typeof fn === 'function' ? fn : null; },
    start: function (next) {
      if (next) configure(next);
      if (!started) {
        started = true;
        bind();
        if (W.selection && W.selection.attach) W.selection.attach(api);
      }
      if (activeField) schedule(activeField, 100);
      return api;
    },
    stop: function () {
      started = false;
      if (W.selection && W.selection.detach) W.selection.detach();
      listeners.forEach(function (l) { l[0].removeEventListener(l[1], l[2], l[3]); });
      listeners = [];
      overlay.clear();
      return api;
    },
    enable: function () { return configure({ enabled: true }); },
    disable: function () { return configure({ enabled: false }); },
    check: function (field) {
      var f = field || activeField;
      if (!f) return;
      var st = stateFor(f);
      st.dismissed = new Set();
      st.lastText = null;
      runCheck(f);
    },
    rewrite: function (text, signal, tone) {
      var c = cfg;
      if (tone && tone !== cfg.tone) {
        c = W.config.normalizeConfig(Object.assign({}, cfg, { tone: tone }));
      }
      return W.model.rewriteText(String(text || '').slice(0, c.maxTextChars), c, transport, signal);
    },
    openSettings: function (onSave) {
      if (W.settings && W.settings.open) {
        W.settings.open(api.getConfig(), function (next) {
          api.configure(next);
          if (onSave) onSave(api.getConfig());
        });
      }
    },
    getState: function () {
      var st = activeField ? states.get(activeField) : null;
      return {
        started: started,
        activeTag: activeField ? activeField.tagName : null,
        issues: st && st.issues ? st.issues.slice() : [],
        checked: !!(st && st.checked),
        lastError: st ? st.lastError : null,
        text: activeField ? W.fields.getText(activeField) : '',
        overlay: overlay.getDebug()
      };
    },
    _internals: { W: W }
  };

  root.WordingAssistant = api;
})(globalThis);

(function (root) {
  'use strict';
  var W = root.__wording;
  var host = null;
  var shadow = null;
  var panel = null;
  var saveCb = null;

  function panelStyle() {
    return [
      ':host{all:initial}',
      '.backdrop{position:fixed;inset:0;background:rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;z-index:2147483646;pointer-events:auto}',
      '.card{width:min(420px,calc(100vw - 32px));max-height:calc(100vh - 40px);overflow:auto;box-sizing:border-box;' +
        'background:#fff;color:#1f2328;border:1px solid #d0d7de;border-radius:10px;padding:16px;' +
        'box-shadow:0 12px 40px rgba(0,0,0,.25);font:13px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}',
      '@media (prefers-color-scheme: dark){.card{background:#1f2328;color:#e6edf3;border-color:#3d444d}}',
      'h2{margin:0 0 12px;font-size:15px}',
      'label{display:block;margin:8px 0 2px;font-size:12px;opacity:.85}',
      'input,select{width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #d0d7de;border-radius:6px;' +
        'font:inherit;background:#fff;color:inherit}',
      '@media (prefers-color-scheme: dark){input,select{background:#0d1117;border-color:#3d444d}}',
      '.row2{display:flex;gap:10px}.row2>div{flex:1}',
      '.check{display:flex;align-items:center;gap:6px;margin:4px 0}.check input{width:auto}',
      '.acts{display:flex;gap:8px;justify-content:flex-end;margin-top:14px}',
      'button{font:inherit;padding:5px 12px;border-radius:6px;border:1px solid #d0d7de;background:#f6f8fa;color:inherit;cursor:pointer}',
      '.primary{background:#1f883d;border-color:#1f883d;color:#fff}',
      '.hint{font-size:11px;opacity:.65;margin-top:3px}'
    ].join('\n');
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function field(labelText, input, hint) {
    var wrap = el('div');
    wrap.appendChild(el('label', null, labelText));
    wrap.appendChild(input);
    if (hint) wrap.appendChild(el('div', 'hint', hint));
    return wrap;
  }

  function ensure() {
    if (host) return;
    host = document.createElement('div');
    host.id = 'wording-settings-host';
    shadow = host.attachShadow({ mode: 'open' });
    var st = document.createElement('style');
    st.textContent = panelStyle();
    shadow.appendChild(st);
  }

  function buildPanel(cfg) {
    panel = el('div', 'backdrop');
    var card = el('div', 'card');
    card.appendChild(el('h2', null, 'Wording Assistant'));

    var enabled = el('input');
    enabled.type = 'checkbox';
    enabled.checked = !!cfg.enabled;
    var checkWrap = el('label', 'check');
    checkWrap.appendChild(enabled);
    checkWrap.appendChild(document.createTextNode(' Enable inline wording checks'));
    card.appendChild(checkWrap);

    var model = el('input');
    model.type = 'text';
    model.value = cfg.model;
    model.setAttribute('list', 'wording-models');
    var dl = el('datalist');
    dl.id = 'wording-models';
    W.config.PRESETS.forEach(function (p) {
      var o = document.createElement('option');
      o.value = p;
      dl.appendChild(o);
    });
    card.appendChild(field('Model', model, 'Any chat model id served by your OpenAI-compatible endpoint, e.g. qwen3.6-flash'));
    card.appendChild(dl);

    var baseUrl = el('input');
    baseUrl.type = 'url';
    baseUrl.value = cfg.baseUrl;
    card.appendChild(field('API base URL', baseUrl, 'OpenAI-compatible base URL, e.g. http://localhost:4000/v1'));

    var apiKey = el('input');
    apiKey.type = 'password';
    apiKey.value = cfg.apiKey;
    apiKey.autocomplete = 'off';
    card.appendChild(field('API key', apiKey, 'Sent as Authorization: Bearer <key>. Leave empty if not needed.'));

    var row2 = el('div', 'row2');
    var language = el('input');
    language.type = 'text';
    language.value = cfg.language;
    row2.appendChild(field('Language', language, 'auto or e.g. English'));
    var tone = document.createElement('select');
    W.config.TONES.forEach(function (t) {
      var o = document.createElement('option');
      o.value = t;
      o.textContent = t;
      if (t === cfg.tone) o.selected = true;
      tone.appendChild(o);
    });
    row2.appendChild(field('Tone', tone));
    card.appendChild(row2);

    var debounce = el('input');
    debounce.type = 'number';
    debounce.min = '50';
    debounce.step = '50';
    debounce.value = String(cfg.debounceMs);
    card.appendChild(field('Debounce (ms)', debounce));

    var acts = el('div', 'acts');
    var cancel = el('button', null, 'Cancel');
    var save = el('button', 'primary', 'Save');
    acts.appendChild(cancel);
    acts.appendChild(save);
    card.appendChild(acts);
    panel.appendChild(card);

    cancel.addEventListener('click', close);
    panel.addEventListener('click', function (e) { if (e.target === panel) close(); });
    save.addEventListener('click', function () {
      var next = W.config.normalizeConfig({
        enabled: enabled.checked,
        model: model.value,
        baseUrl: baseUrl.value,
        apiKey: apiKey.value,
        language: language.value,
        tone: tone.value,
        debounceMs: Number(debounce.value)
      });
      var cb = saveCb;
      close();
      if (cb) cb(next);
    });
  }

  function close() {
    if (host && host.parentNode) host.parentNode.removeChild(host);
    host = null;
    shadow = null;
    panel = null;
    saveCb = null;
  }

  function open(cfg, onSave) {
    ensure();
    if (panel) {
      try { panel.remove(); } catch (e) {}
    }
    saveCb = onSave;
    buildPanel(W.config.normalizeConfig(cfg));
    shadow.appendChild(panel);
    if (!host.parentNode) (document.body || document.documentElement).appendChild(host);
  }

  function mountBadge(getConfig, onSave) {
    if (document.getElementById('wording-badge-host')) return;
    var bHost = document.createElement('div');
    bHost.id = 'wording-badge-host';
    var bShadow = bHost.attachShadow({ mode: 'open' });
    var st = document.createElement('style');
    st.textContent = ':host{all:initial}' +
      '.badge{position:fixed;right:14px;bottom:14px;width:30px;height:30px;border-radius:50%;' +
      'border:1px solid rgba(0,0,0,.2);background:#2f6fed;color:#fff;font:700 14px/1 system-ui,sans-serif;' +
      'cursor:pointer;opacity:.55;z-index:2147483645;box-shadow:0 2px 8px rgba(0,0,0,.2);pointer-events:auto}' +
      '.badge:hover{opacity:1}';
    bShadow.appendChild(st);
    var btn = document.createElement('button');
    btn.className = 'badge';
    btn.type = 'button';
    btn.title = 'Wording Assistant settings';
    btn.textContent = 'W';
    btn.addEventListener('click', function () {
      open(getConfig(), function (next) { onSave(next); });
    });
    bShadow.appendChild(btn);
    (document.body || document.documentElement).appendChild(bHost);
  }

  W.settings = { open: open, close: close, mountBadge: mountBadge };
})(globalThis);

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

  if (root.WordingNative && typeof root.WordingNative.complete === 'function') {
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
