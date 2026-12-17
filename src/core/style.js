(function (root) {
  'use strict';
  var W = root.__wording;

  // Local-only writing-style profile. It is built from plain counters and a few
  // short redacted examples; no model is involved and nothing here touches the
  // network. Persistence is delegated to a sink supplied by the host.
  var MIN_CHARS = 20;
  var MAX_CHARS = 2000;
  var MAX_EXAMPLES = 8;
  var EXAMPLE_CHARS = 240;
  var MIN_SAMPLES = 3;
  var FLAGS = ['contractions', 'exclaims', 'questions', 'emoji', 'lowercaseStarts', 'noFinalPunct', 'bullets'];
  var sink = null;

  function empty() {
    var stats = {};
    FLAGS.forEach(function (k) { stats[k] = 0; });
    return { v: 1, samples: 0, n: 0, words: 0, sentences: 0, stats: stats, greetings: {}, signoffs: {}, examples: [] };
  }

  function redact(text) {
    return String(text || '')
      .replace(/[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+/g, '[email]')
      .replace(/\bhttps?:\/\/\S+|\bwww\.\S+/gi, '[link]')
      .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[token]')
      .replace(/\+?\d[\d\s().-]{7,}\d/g, '[number]');
  }

  function eligible(text) {
    var t = String(text || '').trim();
    return t.length >= MIN_CHARS && t.length <= MAX_CHARS && /\p{L}/u.test(t);
  }

  function bump(map, key) {
    if (!key) return;
    map[key] = (map[key] || 0) + 1;
  }

  function firstWord(re, line) {
    var m = re.exec(line.trim());
    return m ? m[1].toLowerCase() : '';
  }

  function features(text) {
    var lines = text.split(/\n+/).map(function (l) { return l.trim(); }).filter(Boolean);
    var letter = /\p{L}/u.exec(text);
    return {
      words: (text.match(/\S+/g) || []).length,
      sentences: Math.max(1, (text.match(/[^.!?\n]+[.!?]*/g) || []).filter(function (s) { return /\p{L}/u.test(s); }).length),
      flags: {
        contractions: /\b\w+['\u2019](s|t|re|ve|ll|d|m)\b/i.test(text),
        exclaims: text.indexOf('!') !== -1,
        questions: text.indexOf('?') !== -1,
        emoji: /\p{Extended_Pictographic}/u.test(text),
        lowercaseStarts: !!letter && letter[0] !== letter[0].toUpperCase(),
        noFinalPunct: !/[.!?\u2026)"']$/.test(text.trim()),
        bullets: lines.some(function (l) { return /^([-*\u2022]|\d+[.)])\s/.test(l); })
      },
      greeting: lines.length ? firstWord(/^(hi|hello|hey|dear|good (?:morning|afternoon|evening))\b/i, lines[0]) : '',
      signoff: lines.length > 1
        ? firstWord(/^(thanks|thank you|best regards|kind regards|best|regards|cheers|sincerely|thx)\b/i, lines[lines.length - 1])
        : ''
    };
  }

  function addExample(list, text, source, now) {
    var ex = redact(text).trim().slice(0, EXAMPLE_CHARS);
    var key = ex.toLowerCase();
    var out = list.filter(function (e) { return e.t.toLowerCase() !== key; });
    out.unshift({ t: ex, ts: now, src: source });
    var kept = { typed: 0, accepted: 0 };
    return out.filter(function (e) {
      kept[e.src] = (kept[e.src] || 0) + 1;
      return kept[e.src] <= MAX_EXAMPLES;
    });
  }

  // Accepted rewrites/suggestions are text the user approved, so they weigh double.
  function update(profile, text, source, now) {
    if (!eligible(text)) return profile || empty();
    var p = JSON.parse(JSON.stringify(profile && profile.v === 1 ? profile : empty()));
    var src = source === 'accepted' ? 'accepted' : 'typed';
    var w = src === 'accepted' ? 2 : 1;
    var f = features(String(text).trim());
    p.samples += 1;
    p.n += w;
    p.words += f.words * w;
    p.sentences += f.sentences * w;
    FLAGS.forEach(function (k) { if (f.flags[k]) p.stats[k] = (p.stats[k] || 0) + w; });
    for (var i = 0; i < w; i++) {
      bump(p.greetings, f.greeting);
      bump(p.signoffs, f.signoff);
    }
    p.examples = addExample(p.examples, text, src, now || Date.now());
    return p;
  }

  function top(map, n, min) {
    var best = '';
    var count = 0;
    Object.keys(map || {}).forEach(function (k) {
      if (map[k] > count) { best = k; count = map[k]; }
    });
    return count / n >= min ? best : '';
  }

  function describe(profile) {
    if (!profile || profile.samples < MIN_SAMPLES || !profile.n) return null;
    var n = profile.n;
    var rate = function (k) { return (profile.stats[k] || 0) / n; };
    var perSentence = profile.words / Math.max(1, profile.sentences);
    var perMessage = profile.words / n;
    var out = [];
    out.push(perSentence <= 8 ? 'short, punchy sentences' : perSentence >= 20 ? 'long, detailed sentences' : 'medium-length sentences');
    out.push(perMessage < 25 ? 'brief messages' : perMessage > 80 ? 'long messages' : 'moderate-length messages');
    if (rate('contractions') > 0.4) out.push('uses contractions');
    else if (rate('contractions') < 0.1) out.push('avoids contractions');
    if (rate('exclaims') > 0.3) out.push('often uses exclamation marks');
    if (rate('questions') > 0.3) out.push('often asks questions');
    if (rate('emoji') > 0.15) out.push('uses emoji');
    if (rate('lowercaseStarts') > 0.5) out.push('often starts in lowercase');
    if (rate('noFinalPunct') > 0.5) out.push('often omits final punctuation');
    if (rate('bullets') > 0.25) out.push('likes bullet lists');
    var greet = top(profile.greetings, n, 0.3);
    var sign = top(profile.signoffs, n, 0.3);
    if (greet) out.push('usually opens with "' + greet + '"');
    if (sign) out.push('usually closes with "' + sign + '"');
    return out.join('; ');
  }

  function exemplars(profile, n) {
    var list = (profile && profile.examples) || [];
    return list.filter(function (e) { return e.t.length >= MIN_CHARS; })
      .sort(function (a, b) {
        if (a.src !== b.src) return a.src === 'accepted' ? -1 : 1;
        return b.ts - a.ts;
      })
      .slice(0, n == null ? 3 : n)
      .map(function (e) { return e.t; });
  }

  // What may be sent to the model endpoint: a trait sentence and a few redacted
  // snippets, never the raw profile. Null when learning is off or too little data.
  function summary(profile, cfg) {
    if (!cfg || cfg.learnStyle === false) return null;
    var description = describe(profile);
    if (!description) return null;
    return { description: description, examples: exemplars(profile, 3), samples: profile.samples };
  }

  function setSink(fn) { sink = typeof fn === 'function' ? fn : null; }

  // Called from field/accept paths; a no-op when learning is off or no sink is set.
  function observe(text, source, cfg) {
    if (!sink || !cfg || cfg.learnStyle === false || !eligible(text)) return false;
    try { sink(redact(String(text).trim()), source === 'accepted' ? 'accepted' : 'typed'); } catch (e) { return false; }
    return true;
  }

  W.style = {
    MIN_SAMPLES: MIN_SAMPLES,
    empty: empty,
    redact: redact,
    eligible: eligible,
    update: update,
    describe: describe,
    exemplars: exemplars,
    summary: summary,
    setSink: setSink,
    observe: observe
  };
})(globalThis);
