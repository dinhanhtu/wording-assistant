(function (root) {
  'use strict';
  var W = root.__wording;
  var MAX_POINTS = 4;

  function system(lang) {
    return [
      'You are an English coach for a ' + lang + ' speaking professional. Reply with JSON only, no markdown:',
      '{"translation": string, "points": [{"quote": string, "pattern": string, "meaning": string, "example": string}]}',
      'translation: a natural ' + lang + ' translation of the whole text, keeping names, numbers, code and tone.',
      'If the text is already ' + lang + ', translate it into natural English instead and teach that English.',
      'points: 2 to 4 grammar points or phrase patterns worth reusing that really occur in the English version.',
      'quote: the exact English words from the text that show it.',
      'pattern: the reusable structure with blanks, for example "I would like to + verb".',
      'meaning: when and why a native speaker uses it, in ' + lang + ', one or two sentences.',
      'example: a NEW English sentence reusing the pattern in a real workplace or daily situation, not copied from the text.',
      'Skip trivial grammar such as plain present tense.'
    ].join('\n');
  }

  function buildMessages(text, cfg) {
    var body = String(text || '').slice(0, (cfg && cfg.maxTextChars) || 4000);
    var lang = (cfg && cfg.learnLanguage) || W.config.DEFAULTS.learnLanguage;
    return [{ role: 'system', content: system(lang) }, { role: 'user', content: body }];
  }

  function str(v) { return typeof v === 'string' ? v.trim() : ''; }

  function parse(raw) {
    var s = String(raw || '');
    var a = s.indexOf('{');
    var b = s.lastIndexOf('}');
    var data;
    try { data = JSON.parse(a !== -1 && b > a ? s.slice(a, b + 1) : s); } catch (e) {
      throw new Error('Model output is not valid JSON');
    }
    var points = (Array.isArray(data && data.points) ? data.points : []).map(function (p) {
      return p && { quote: str(p.quote), pattern: str(p.pattern), meaning: str(p.meaning), example: str(p.example) };
    }).filter(function (p) { return p && p.pattern && p.meaning; }).slice(0, MAX_POINTS);
    var translation = str(data && data.translation);
    if (!translation && !points.length) throw new Error('Model returned nothing to learn from');
    return { translation: translation, points: points };
  }

  async function explain(text, cfg, transport, signal) {
    var messages = buildMessages(text, cfg);
    var raw = transport
      ? await transport({ messages: messages, config: cfg, text: text, signal: signal, kind: 'learn' })
      : await W.model.directFetch({ messages: messages, config: cfg, signal: signal });
    return parse(raw);
  }

  // One per card session. A stale answer (new draft, dismissed card) must not repaint over the current view.
  function controller(run, repaint) {
    var state = null;
    var n = 0;
    return {
      get: function () { return state; },
      reset: function () { n++; state = null; },
      // Ready hides the panel; loading ignores the click; error or nothing asks again.
      toggle: async function (text) {
        if (state && state.status === 'ready') { state = null; repaint(); return; }
        if (state && state.status === 'loading') return;
        var mine = ++n;
        state = { status: 'loading' };
        repaint();
        try {
          var data = await run(text);
          if (mine !== n) return;
          state = { status: 'ready', data: data };
        } catch (err) {
          if (mine !== n) return;
          state = { status: 'error', error: String((err && err.message) || err) };
        }
        repaint();
      }
    };
  }

  function label(state) { return state && state.status === 'ready' ? 'Hide learn' : 'Learn'; }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    e.className = cls;
    if (text) e.textContent = text;
    return e;
  }

  function render(parent, state) {
    if (!state) return;
    var box = el('div', 'ln');
    if (state.status === 'loading') {
      box.appendChild(el('div', 'ln-wait', 'Translating and explaining...'));
    } else if (state.status === 'error') {
      box.appendChild(el('div', 'ln-err', state.error));
    } else {
      var d = state.data;
      if (d.translation) {
        box.appendChild(el('div', 'ln-title', 'Translation'));
        box.appendChild(el('div', 'ln-tr', d.translation));
      }
      if (d.points.length) box.appendChild(el('div', 'ln-title', 'Grammar to reuse'));
      d.points.forEach(function (p) {
        var row = el('div', 'ln-pt');
        if (p.quote) row.appendChild(el('div', 'ln-quote', '\u201c' + p.quote + '\u201d'));
        row.appendChild(el('div', 'ln-pattern', p.pattern));
        row.appendChild(el('div', 'ln-meaning', p.meaning));
        if (p.example) row.appendChild(el('div', 'ln-example', 'e.g. ' + p.example));
        box.appendChild(row);
      });
    }
    parent.appendChild(box);
  }

  // Shared by the Reply and rewrite cards, which live in one shadow root.
  var CSS = [
    '.ln{margin-top:9px;padding-top:7px;border-top:1px solid rgba(128,128,128,.25);font-size:12px;line-height:1.45}',
    '.ln-title{font-size:10px;text-transform:uppercase;letter-spacing:.04em;opacity:.6;margin:6px 0 3px}',
    '.ln-tr,.ln-meaning,.ln-example,.ln-pattern,.ln-quote{white-space:pre-wrap;word-break:break-word;user-select:text}',
    '.ln-pt{margin-bottom:7px;padding-left:7px;border-left:2px solid #2f6fed}',
    '.ln-quote{opacity:.65;font-style:italic}',
    '.ln-pattern{font-weight:600}',
    '.ln-example{opacity:.85}',
    '.ln-wait{opacity:.75}',
    '.ln-err{color:#d00;white-space:pre-wrap;word-break:break-word}'
  ].join('\n');

  W.learn = {
    buildMessages: buildMessages, parse: parse, explain: explain,
    controller: controller, label: label, render: render, CSS: CSS
  };
})(globalThis);
