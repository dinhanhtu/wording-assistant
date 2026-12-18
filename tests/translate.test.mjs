import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
require(path.join(root, 'src/core/config.js'));
require(path.join(root, 'src/core/learn.js'));
require(path.join(root, 'src/core/translate.js'));
const W = globalThis.__wording;
const T = W.translate;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('config: Translate button is on and live translation is off unless chosen', () => {
  const d = W.config.normalizeConfig({});
  assert.equal(d.translateButton, true);
  assert.equal(d.autoTranslate, false);
  const c = W.config.normalizeConfig({ translateButton: false, autoTranslate: true });
  assert.equal(c.translateButton, false);
  assert.equal(c.autoTranslate, true);
});

test('prompt targets the configured language, falls back to English for it, and caps the text', () => {
  const m = T.buildMessages('x'.repeat(50), { learnLanguage: 'Japanese', maxTextChars: 10 });
  assert.match(m[0].content, /into Japanese/);
  assert.match(m[0].content, /already Japanese, translate it into natural English/);
  assert.equal(m[1].content, 'x'.repeat(10));
  assert.match(T.buildMessages('hi', {})[0].content, /into Vietnamese/);
});

test('run sends a translate request and trims the answer; an empty answer is an error', async () => {
  let seen;
  const out = await T.run('hello', { learnLanguage: 'French' }, async (req) => { seen = req; return '  Bonjour \n'; });
  assert.equal(out, 'Bonjour');
  assert.equal(seen.kind, 'translate');
  assert.equal(seen.text, 'hello');
  await assert.rejects(T.run('hello', {}, async () => '  '), /no translation/);
});

// translate.js registers its clear hook and builds its live box once per page, so both outlive a case.
const hooks = [];
const boxes = [];

function harness() {
  const states = [];
  const calls = [];
  globalThis.document = { createElement: () => ({ style: {}, addEventListener() {}, className: '', textContent: '' }) };
  W.selection = { reset() {} };
  W.overlay = {
    onClear: (fn) => hooks.push(fn),
    clear: () => hooks.forEach((fn) => fn()),
    mount: () => ({ appendChild: (el) => boxes.push(el) }),
    placeNear() {},
    clearSelection() {},
    getDebug: () => ({ rewriteVisible: true }),
    showRewrite(_field, _rect, st) { states.push(st); hooks.forEach((fn) => fn()); }
  };
  let n = 0;
  const h = { states, boxes, calls, delay: 0, clear: () => W.overlay.clear() };
  h.api = {
    getConfig: () => ({ learnLanguage: 'Vietnamese', shadowMode: 'open' }),
    translate: async (text) => { calls.push(text); await wait(h.delay); return 'T:' + text + (++n); },
    explain: async () => ({ translation: '', points: [] })
  };
  return h;
}

test('live: a burst of selections costs one request for the last text and shows its translation', async () => {
  const h = harness();
  const ctx = (text) => ({ text, rect: {}, field: null });
  T.live(h.api, ctx('first one'));
  T.live(h.api, ctx('second one'));
  await wait(700);
  assert.deepEqual(h.calls, ['second one']);
  assert.equal(h.boxes[0].textContent, 'T:second one1');
  assert.match(h.boxes[0].className, /ok/);
});

test('live: clearing the selection before or during the request never shows a late answer', async () => {
  const h = harness();
  const ctx = { text: 'late text', rect: {}, field: null };
  T.live(h.api, ctx);
  T.hideLive();
  await wait(700);
  assert.deepEqual(h.calls, []);

  h.delay = 400;
  T.live(h.api, ctx);
  await wait(300);
  h.clear();
  await wait(400);
  assert.equal(h.boxes[0].style.display, 'none');
  assert.doesNotMatch(h.boxes[0].textContent, /late text/);
});

test('button card: loading then the translation with Copy and Learn; a cleared selection drops it', async () => {
  const h = harness();
  const ctx = { text: 'card text', rect: {}, field: null };
  await T.open(h.api, ctx);
  assert.deepEqual(h.states.map((s) => s.status), ['loading', 'ready']);
  const ready = h.states[1];
  assert.equal(ready.title, 'Translation');
  assert.match(ready.result, /^T:card text/);
  assert.equal(typeof ready.onLearn, 'function');
  assert.equal(ready.onCopy.length, 1);

  const h2 = harness();
  const pending = T.open(h2.api, { text: 'dropped text', rect: {}, field: null });
  h2.clear();
  await pending;
  assert.deepEqual(h2.states.map((s) => s.status), ['loading']);
});
