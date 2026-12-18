import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
require(path.join(root, 'src/core/config.js'));
require(path.join(root, 'src/core/learn.js'));
const L = globalThis.__wording.learn;

test('parse keeps translation and well-formed points, caps at four, tolerates fences and prose', () => {
  const point = (i) => ({ quote: `q${i}`, pattern: `p${i}`, meaning: `m${i}`, example: `e${i}` });
  const raw = 'Sure:\n```json\n' + JSON.stringify({
    translation: ' Xin chào ',
    points: [point(1), { pattern: 'no meaning' }, null, point(2), point(3), point(4), point(5)]
  }) + '\n```';
  const out = L.parse(raw);
  assert.equal(out.translation, 'Xin chào');
  assert.deepEqual(out.points.map((p) => p.pattern), ['p1', 'p2', 'p3', 'p4']);
  assert.equal(out.points[0].example, 'e1');
});

test('parse rejects non-JSON and an answer with nothing to show', () => {
  assert.throws(() => L.parse('I cannot help'), /not valid JSON/);
  assert.throws(() => L.parse('{"translation":"","points":[{"pattern":"x"}]}'), /nothing to learn/);
  assert.equal(L.parse('{"translation":"chỉ dịch"}').points.length, 0);
});

test('buildMessages truncates to maxTextChars and targets the configured language, Vietnamese by default', () => {
  const [system, user] = L.buildMessages('x'.repeat(50), { maxTextChars: 10 });
  assert.equal(user.content.length, 10);
  assert.match(system.content, /Vietnamese translation/);
  const ja = L.buildMessages('hi', { learnLanguage: 'Japanese' })[0].content;
  assert.match(ja, /Japanese translation/);
  assert.doesNotMatch(ja, /Vietnamese/);
});

test('learnLanguage config keeps listed languages and falls back to Vietnamese otherwise', () => {
  const W = globalThis.__wording;
  assert.equal(W.config.normalizeConfig({}).learnLanguage, 'Vietnamese');
  assert.equal(W.config.normalizeConfig({ learnLanguage: 'Korean' }).learnLanguage, 'Korean');
  assert.equal(W.config.normalizeConfig({ learnLanguage: 'Klingon' }).learnLanguage, 'Vietnamese');
});

test('controller: ready toggles off, error retries, loading ignores a second click', async () => {
  let paints = 0;
  let calls = 0;
  let release;
  const gate = new Promise((r) => { release = r; });
  const ctl = L.controller(async () => {
    calls++;
    if (calls === 1) throw new Error('boom');
    await gate;
    return { translation: 't', points: [] };
  }, () => { paints++; });

  await ctl.toggle('a');
  assert.equal(ctl.get().status, 'error');
  assert.equal(ctl.get().error, 'boom');

  const second = ctl.toggle('a');
  assert.equal(ctl.get().status, 'loading');
  await ctl.toggle('a');
  assert.equal(calls, 2);
  release();
  await second;
  assert.equal(ctl.get().status, 'ready');
  assert.equal(L.label(ctl.get()), 'Hide learn');

  await ctl.toggle('a');
  assert.equal(ctl.get(), null);
  assert.equal(L.label(ctl.get()), 'Learn');
  assert.ok(paints >= 5);
});

test('controller: an answer that arrives after reset is dropped', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  let paints = 0;
  const ctl = L.controller(async () => { await gate; return { translation: 'old', points: [] }; }, () => { paints++; });
  const pending = ctl.toggle('draft one');
  ctl.reset();
  const before = paints;
  release();
  await pending;
  assert.equal(ctl.get(), null);
  assert.equal(paints, before);
});
