import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
require(path.join(root, 'src/core/config.js'));
require(path.join(root, 'src/core/prompt.js'));
const W = globalThis.__wording;

test('normalizeConfig fills defaults and clamps bounds', () => {
  const def = W.config.normalizeConfig();
  assert.equal(def.model, 'qwen3.6-flash');
  assert.equal(def.baseUrl, 'http://localhost:4000/v1');
  assert.equal(def.enabled, true);
  assert.equal(def.shadowMode, 'closed');

  const clamped = W.config.normalizeConfig({
    debounceMs: 1, maxIssues: 999, tone: 'bogus', shadowMode: 'open', model: ''
  });
  assert.equal(clamped.debounceMs, 50);
  assert.equal(clamped.maxIssues, 20);
  assert.equal(clamped.tone, 'neutral');
  assert.equal(clamped.shadowMode, 'open');
  assert.equal(clamped.model, 'qwen3.6-flash');
});

test('chatUrl handles base variants', () => {
  assert.equal(W.config.chatUrl('http://localhost:4000/v1'), 'http://localhost:4000/v1/chat/completions');
  assert.equal(W.config.chatUrl('http://localhost:4000/v1/'), 'http://localhost:4000/v1/chat/completions');
  assert.equal(W.config.chatUrl('http://localhost:4000/v1/chat/completions'),
    'http://localhost:4000/v1/chat/completions');
  assert.equal(W.config.chatUrl('http://localhost:4000'), 'http://localhost:4000/v1/chat/completions');
});

test('buildMessages carries text, tone and schema', () => {
  const msgs = W.prompt.buildMessages('teh cat', {
    language: 'English', tone: 'concise', maxIssues: 3
  });
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].role, 'system');
  assert.match(msgs[0].content, /English/);
  assert.match(msgs[0].content, /concise/);
  assert.match(msgs[0].content, /at most 3/);
  assert.match(msgs[0].content, /"issues"/);
  assert.equal(msgs[1].content, 'teh cat');
});

test('parseIssues accepts fenced JSON with valid offsets', () => {
  const text = 'I has teh cat';
  const raw = '```json\n{"issues":[{"start":6,"end":9,"original":"teh","suggestion":"the","reason":"Spelling","severity":"spelling"}]}\n```';
  const out = W.prompt.parseIssues(raw, text);
  assert.equal(out.length, 1);
  assert.equal(out[0].original, 'teh');
  assert.equal(out[0].suggestion, 'the');
  assert.equal(out[0].severity, 'spelling');
  assert.equal(out[0].reason, 'Spelling');
});

test('parseIssues relocates mismatched offsets using original text', () => {
  const text = 'One two teh three teh four';
  const raw = JSON.stringify({
    issues: [
      { start: 0, end: 3, original: 'teh', suggestion: 'the' },
      { start: 20, end: 23, original: 'teh', suggestion: 'the' }
    ]
  });
  const out = W.prompt.parseIssues(raw, text);
  assert.equal(out.length, 2);
  assert.equal(out[0].start, 8);
  assert.equal(out[1].start, 18);
  assert.equal(text.slice(out[0].start, out[0].end), 'teh');
  assert.equal(text.slice(out[1].start, out[1].end), 'teh');
});

test('parseIssues drops invalid, unchanged, duplicate and overlapping issues', () => {
  const text = 'alpha beta gamma';
  const raw = {
    issues: [
      { start: 0, end: 5, original: 'alpha', suggestion: 'alpha', reason: 'same' },
      { start: 0, end: 5, original: 'alpha', suggestion: 'ALPHA', reason: 'ok' },
      { start: 0, end: 5, original: 'alpha', suggestion: 'ALPHA', reason: 'dup' },
      { start: 6, end: 10, original: 'zzzz', suggestion: 'x' },
      { start: 2, end: 9, original: 'pha bet', suggestion: 'overlap' },
      { start: 11, end: 16, original: 'gamma', suggestion: 'Gamma', severity: 'grammar' }
    ]
  };
  const out = W.prompt.parseIssues(raw, text, 5);
  assert.deepEqual(out.map((i) => i.suggestion), ['ALPHA', 'Gamma']);
  assert.equal(out[1].severity, 'grammar');
});

test('parseIssues handles array root, empty object, cap and garbage', () => {
  const text = 'aa bb cc dd';
  assert.equal(W.prompt.parseIssues('{"issues":[]}', text).length, 0);
  assert.equal(W.prompt.parseIssues('{}', text).length, 0);
  const arr = [
    { start: 0, end: 2, original: 'aa', suggestion: 'AA' },
    { start: 3, end: 5, original: 'bb', suggestion: 'BB' },
    { start: 6, end: 8, original: 'cc', suggestion: 'CC' }
  ];
  assert.equal(W.prompt.parseIssues(arr, text, 2).length, 2);
  assert.throws(() => W.prompt.parseIssues('not json at all', text), /not valid JSON/);
});

test('normalizeSeverity maps synonyms and defaults to wording', () => {
  const text = 'one two';
  const out = W.prompt.parseIssues({
    issues: [
      { start: 0, end: 3, original: 'one', suggestion: '1', severity: 'Grammar issue' },
      { start: 4, end: 7, original: 'two', suggestion: '2', severity: 'clarity' },
      { start: 0, end: 3, original: 'one', suggestion: 'uno', severity: 'whatever' }
    ]
  }, text, 5);
  assert.equal(out[0].severity, 'grammar');
});


test('buildRewriteMessages and parseRewrite handle JSON, fenced JSON and plain text', () => {
  const msgs = W.prompt.buildRewriteMessages('i has a idea', { language: 'English', tone: 'concise' });
  assert.equal(msgs.length, 2);
  assert.match(msgs[0].content, /rewrites the selected sentence/);
  assert.match(msgs[0].content, /"rewrite"/);
  assert.equal(msgs[1].content, 'i has a idea');

  assert.equal(W.prompt.parseRewrite('{"rewrite":"I have an idea."}'), 'I have an idea.');
  assert.equal(W.prompt.parseRewrite('```json\n{"rewrite":"I have an idea."}\n```'), 'I have an idea.');
  assert.equal(W.prompt.parseRewrite('{"suggestion":"Better."}'), 'Better.');
  assert.equal(W.prompt.parseRewrite('Plain rewritten text.'), 'Plain rewritten text.');
  assert.equal(W.prompt.parseRewrite({ rewrite: '  Object rewrite  ' }), 'Object rewrite');
  assert.throws(() => W.prompt.parseRewrite(''), /empty rewrite/);
  assert.throws(() => W.prompt.parseRewrite('{}'), /empty rewrite/);
});


test('tone instructions cover new rewrite tones', () => {
  for (const tone of ['professional', 'simple', 'casual', 'formal', 'meeting']) {
    assert.ok(W.config.TONES.includes(tone), tone + ' in TONES');
    assert.ok(W.config.REWRITE_TONES.includes(tone), tone + ' in REWRITE_TONES');
    const msgs = W.prompt.buildRewriteMessages('some text', { tone: tone, language: 'auto' });
    assert.match(msgs[0].content, /professional|simple|casual|formal|meeting/i);
  }
  assert.match(W.prompt.buildRewriteMessages('x', { tone: 'meeting' })[0].content, /meeting/);
  assert.match(W.prompt.buildRewriteMessages('x', { tone: 'simple' })[0].content, /simple/i);
  assert.match(W.prompt.buildRewriteMessages('x', { tone: 'casual' })[0].content, /casual/i);
  assert.match(W.prompt.buildRewriteMessages('x', { tone: 'formal' })[0].content, /formal/i);
});
