import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = require(require.resolve('playwright', {
  paths: [process.env.PLAYWRIGHT_MODULES || path.join(os.homedir(), '.npm-packages/lib/node_modules')]
}));
const CHROME = process.env.CHROME_PATH || '/run/current-system/sw/bin/chromium';

const FIXTURE = `<!doctype html>
<html><head><meta charset="utf-8"><title>reply fixture</title></head>
<body style="padding:40px;font:16px sans-serif">
  <p id="msg">Could you explain how search_project works in our MCP server?</p>
  <p><textarea id="ta" style="width:340px;height:90px;font:16px/1.4 sans-serif;padding:6px"></textarea></p>
  <p><input id="inp" type="text" style="width:340px;font:16px/1.4 sans-serif;padding:6px"></p>
</body></html>`;

// Distinct messages in one voice; the learner needs at least three of them.
const MY_TEXTS = [
  'hey, thanks for the update! will check it today',
  "hey, can't make it, let's move to friday?",
  'hey - that works for me, send the invite!'
];

let mockServer;
let helperServer;
let pageServer;
let mockUrl;
let helperUrl;
let pageUrl;
let modelRequests = [];
let contextRequests = [];
let completeRequests = [];

function readBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => resolve(body));
  });
}

const replyRequests = () => modelRequests.filter((r) => /Reply Assistant/.test(String(r.body.messages[0].content)));

function startServers() {
  return new Promise((resolve) => {
    mockServer = http.createServer(async (req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', 'authorization,content-type');
      res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
      if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
      const parsed = JSON.parse((await readBody(req)) || '{}');
      modelRequests.push({ auth: req.headers.authorization || '', model: parsed.model, body: parsed });
      const system = String((parsed.messages && parsed.messages[0] && parsed.messages[0].content) || '');
      let content = '{"issues":[]}';
      if (/Reply Assistant/.test(system)) {
        content = JSON.stringify({ reply: /\[S1\]/.test(system) ? 'Grounded draft using S1' : 'Plain draft' });
      } else if (/English coach/.test(system)) {
        content = JSON.stringify({
          translation: 'Ban dich xin chao',
          points: [{ quote: 'Could you explain', pattern: 'Could you + verb', meaning: 'Cach nho lich su.', example: 'Could you send me the file?' }]
        });
      } else if (/You are a translator/.test(system)) {
        content = 'Xin chao ban';
      } else if (/rewrites the selected sentence/.test(system)) {
        content = JSON.stringify({ rewrite: 'Rewritten text' });
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }));
    });
    helperServer = http.createServer(async (req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', 'content-type,x-reply-token');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
      const send = (obj) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
      if (req.url === '/projects') {
        send({ projects: [
          { id: 'em', name: 'em', path: '/work/em', indexed: true },
          { id: 'acme-app', name: 'acme-app', path: '/work/acme-app', indexed: true }
        ] });
        return;
      }
      if (req.url === '/complete' && req.method === 'POST') {
        completeRequests.push({ token: req.headers['x-reply-token'], body: JSON.parse(await readBody(req)) });
        send({ content: '{"issues":[]}' });
        return;
      }
      if (req.url === '/context' && req.method === 'POST') {
        const raw = await readBody(req);
        contextRequests.push(raw);
        send({
          snippets: [{
            id: 'S1', sourceType: 'rag', projectId: 'em', projectName: 'em',
            title: 'docs/mcp.md:1-3', text: 'search_project merges vector and keyword candidates.', score: 0.9
          }],
          errors: [], providers: ['em:rag'], projectIds: ['em']
        });
        return;
      }
      res.writeHead(404); res.end('not found');
    });
    pageServer = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(FIXTURE);
    });
    mockServer.listen(0, '127.0.0.1', () => {
      helperServer.listen(0, '127.0.0.1', () => {
        pageServer.listen(0, '127.0.0.1', () => {
          mockUrl = `http://127.0.0.1:${mockServer.address().port}`;
          helperUrl = `http://127.0.0.1:${helperServer.address().port}`;
          pageUrl = `http://127.0.0.1:${pageServer.address().port}/`;
          resolve();
        });
      });
    });
  });
}

function stopServers() {
  return Promise.all([mockServer, helperServer, pageServer].map((s) => new Promise((r) => s.close(r))));
}

async function selectPageText(page, selector) {
  await page.evaluate((sel) => {
    // A real mouse selection blurs the focused field first.
    if (document.activeElement) document.activeElement.blur();
    const range = document.createRange();
    range.selectNodeContents(document.querySelector(sel));
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  }, selector);
}

async function waitCardText(page, text) {
  await page.waitForFunction((expected) => {
    const host = document.getElementById('wording-assistant-host');
    const card = host && host.shadowRoot && host.shadowRoot.querySelector('.reply');
    return card && card.style.display !== 'none' && card.textContent.includes(expected);
  }, text, { timeout: 8000 });
}

async function typeMyTexts(page) {
  for (const text of MY_TEXTS) {
    await page.click('#ta');
    await page.keyboard.press('Control+a');
    await page.keyboard.type(text);
    await page.click('#inp'); // focusout is what the learner listens for
  }
}

async function replyToMessage(page) {
  await selectPageText(page, '#msg');
  const btn = page.locator('#wording-assistant-host .replybtn');
  await btn.waitFor({ state: 'visible', timeout: 8000 });
  await btn.click();
  await waitCardText(page, 'Grounded draft using S1');
}

async function dismissCard(page) {
  await page.locator('#wording-assistant-host .reply button[data-act="dismiss"]').click();
}

test('standalone: Reply draws on project context and, once learned, on the user\'s own style', async () => {
  await startServers();
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    modelRequests = [];
    contextRequests = [];
    await page.goto(pageUrl);
    await page.addScriptTag({ path: path.join(root, 'dist/wording.js') });
    await page.evaluate(({ base, helper }) => {
      window.WordingAssistant.start({
        baseUrl: base + '/v1', apiKey: 'sk-test', model: 'qwen3.6-flash',
        replyHelperUrl: helper, replyHelperMode: false, projectIds: ['em'],
        shadowMode: 'open', debounceMs: 50, selectionAction: true, minChars: 4
      });
    }, { base: mockUrl, helper: helperUrl });

    // Before anything is learned the prompt carries no style.
    await replyToMessage(page);
    const first = replyRequests();
    assert.equal(first.length, 1);
    assert.match(String(first[0].body.messages[1].content), /search_project merges vector/);
    assert.doesNotMatch(String(first[0].body.messages[0].content), /own voice/);
    assert.match(await page.locator('#wording-assistant-host .reply').textContent(), /1 source/);
    assert.doesNotMatch(await page.locator('#wording-assistant-host .reply').textContent(), /your style/);
    await dismissCard(page);

    await typeMyTexts(page);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('wording:style') || 'null'));
    assert.ok(stored && stored.samples >= 3, 'style learned into localStorage');

    await replyToMessage(page);
    const second = replyRequests();
    const system = String(second[second.length - 1].body.messages[0].content);
    const user = String(second[second.length - 1].body.messages[1].content);
    assert.match(system, /own voice/);
    assert.match(user, /Examples of the user's own writing/);
    assert.match(await page.locator('#wording-assistant-host .reply').textContent(), /your style/);
    // Style stays in the page prompt; the helper only ever sees the selected message.
    assert.ok(contextRequests.every((raw) => !MY_TEXTS.some((t) => raw.includes(t.slice(0, 20)))));
    await dismissCard(page);

    // Learning off: nothing new is stored and the prompt drops the style.
    await page.evaluate(() => window.WordingAssistant.configure({ learnStyle: false }));
    await page.click('#ta');
    await page.keyboard.press('Control+a');
    await page.keyboard.type('a completely different message that must not be learned');
    await page.click('#inp');
    const after = await page.evaluate(() => JSON.parse(localStorage.getItem('wording:style')).samples);
    assert.equal(after, stored.samples);
    await replyToMessage(page);
    const third = replyRequests();
    assert.doesNotMatch(String(third[third.length - 1].body.messages[0].content), /own voice/);
  } finally {
    await browser.close();
    await stopServers();
  }
});

test('webview bundle: wording checks go through the helper with its token, not straight to a model', async () => {
  await startServers();
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    modelRequests = [];
    completeRequests = [];
    await page.goto(pageUrl);
    await page.evaluate(({ base, helper }) => {
      window.__WORDING_CONFIG__ = {
        enabled: true, completeViaHelper: true, replyHelperUrl: helper, replyHelperToken: 'phone-token',
        baseUrl: base + '/v1', shadowMode: 'open', debounceMs: 50, minChars: 4, showSettingsButton: false
      };
    }, { base: mockUrl, helper: helperUrl });
    await page.addScriptTag({ path: path.join(root, 'dist/wording.webview.js') });
    await page.click('#ta');
    await page.keyboard.type('this sentence is long enough to be checked');
    await page.waitForFunction(() => document.getElementById('ta').value.length > 0);
    for (let i = 0; i < 40 && completeRequests.length === 0; i++) await page.waitForTimeout(100);
    assert.ok(completeRequests.length >= 1, 'helper /complete was called');
    assert.equal(completeRequests[0].token, 'phone-token');
    assert.ok(Array.isArray(completeRequests[0].body.messages) && completeRequests[0].body.messages.length >= 2);
    assert.equal(modelRequests.length, 0, 'the page must not reach the model itself');
  } finally {
    await browser.close();
    await stopServers();
  }
});

test('standalone: the refinement chip that made the draft stays lit until another redraft', async () => {
  await startServers();
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.goto(pageUrl);
    await page.addScriptTag({ path: path.join(root, 'dist/wording.js') });
    await page.evaluate(({ base, helper }) => {
      window.WordingAssistant.start({
        baseUrl: base + '/v1', apiKey: 'sk-test', model: 'qwen3.6-flash',
        replyHelperUrl: helper, replyHelperMode: false, projectIds: ['em'],
        shadowMode: 'open', debounceMs: 50, selectionAction: true, minChars: 4
      });
    }, { base: mockUrl, helper: helperUrl });
    await replyToMessage(page);
    const card = page.locator('#wording-assistant-host .reply');
    const lit = () => card.locator('.refines button.active').allTextContents();
    assert.deepEqual(await lit(), []);

    await card.locator('button[data-refine="bullets"]').click();
    await page.waitForFunction(() => {
      const c = document.getElementById('wording-assistant-host').shadowRoot.querySelector('.reply');
      return c.querySelector('.refines button.active');
    }, null, { timeout: 8000 });
    assert.deepEqual(await lit(), ['Bullets']);
    const bg = (sel) => card.locator(sel).evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.equal(await bg('button[data-refine="bullets"]'), 'rgb(47, 111, 237)');
    assert.notEqual(await bg('button[data-refine="shorter"]'), 'rgb(47, 111, 237)');

    await card.locator('button[data-tone="friendly"]').click();
    await page.waitForFunction(() => {
      const c = document.getElementById('wording-assistant-host').shadowRoot.querySelector('.reply');
      return c.querySelector('.refines') && !c.querySelector('.refines button.active');
    }, null, { timeout: 8000 });
    assert.deepEqual(await lit(), []);
  } finally {
    await browser.close();
    await stopServers();
  }
});

test('standalone: Learn translates the shown text and teaches its grammar on both the Reply and rewrite cards', async () => {
  await startServers();
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.goto(pageUrl);
    await page.addScriptTag({ path: path.join(root, 'dist/wording.js') });
    await page.evaluate(({ base, helper }) => {
      window.WordingAssistant.start({
        baseUrl: base + '/v1', apiKey: 'sk-test', model: 'qwen3.6-flash',
        replyHelperUrl: helper, replyHelperMode: false, projectIds: ['em'],
        shadowMode: 'open', debounceMs: 50, selectionAction: true, minChars: 4
      });
    }, { base: mockUrl, helper: helperUrl });
    const coachRequests = () => modelRequests.filter((r) => /English coach/.test(String(r.body.messages[0].content)));
    modelRequests = [];

    await replyToMessage(page);
    const reply = page.locator('#wording-assistant-host .reply');
    await reply.locator('button[data-act="learn"]').click();
    await waitCardText(page, 'Could you + verb');
    assert.match(await reply.textContent(), /Ban dich xin chao/);
    assert.match(await reply.textContent(), /e\.g\. Could you send me the file\?/);
    assert.equal(coachRequests().length, 1);
    assert.equal(coachRequests()[0].body.messages[1].content, 'Grounded draft using S1');
    await reply.locator('button[data-act="learn"]').click();
    assert.doesNotMatch(await reply.textContent(), /Grammar to reuse/);
    await dismissCard(page);

    await selectPageText(page, '#msg');
    await page.locator('#wording-assistant-host .selbtn:not(.replybtn)').click();
    const rw = page.locator('#wording-assistant-host .rw');
    await rw.locator('button[data-act="copy"]').waitFor({ timeout: 8000 });
    await rw.locator('button[data-act="learn"]').click();
    await page.waitForFunction(() => {
      const c = document.getElementById('wording-assistant-host').shadowRoot.querySelector('.rw');
      return c.textContent.includes('Grammar to reuse');
    }, null, { timeout: 8000 });
    assert.equal(coachRequests().length, 2);
    assert.equal(coachRequests()[1].body.messages[1].content, 'Rewritten text');
  } finally {
    await browser.close();
    await stopServers();
  }
});

test('standalone: Translate button shows a translation card, and live mode shows it above the selection without a click', async () => {
  await startServers();
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  const startPage = async (extra) => {
    const page = await browser.newPage();
    await page.goto(pageUrl);
    await page.addScriptTag({ path: path.join(root, 'dist/wording.js') });
    await page.evaluate(({ base, extra }) => {
      window.WordingAssistant.start(Object.assign({
        baseUrl: base + '/v1', apiKey: 'sk-test', model: 'qwen3.6-flash',
        replyEnabled: false, shadowMode: 'open', debounceMs: 50, selectionAction: true, minChars: 4
      }, extra));
    }, { base: mockUrl, extra });
    return page;
  };
  const translatorRequests = () => modelRequests.filter((r) => /You are a translator/.test(String(r.body.messages[0].content)));
  try {
    modelRequests = [];
    const page = await startPage({});
    await selectPageText(page, '#msg');
    const host = page.locator('#wording-assistant-host');
    await host.locator('.translatebtn').click();
    const rw = host.locator('.rw');
    await rw.locator('button[data-act="copy"]').waitFor({ timeout: 8000 });
    assert.match(await rw.textContent(), /Translation/);
    assert.match(await rw.textContent(), /Xin chao ban/);
    assert.equal(await rw.locator('button[data-act="apply"]').count(), 0);
    assert.equal(translatorRequests().length, 1);
    assert.equal(await host.locator('.live').count(), 0);

    modelRequests = [];
    const off = await startPage({ translateButton: false });
    await selectPageText(off, '#msg');
    await off.locator('#wording-assistant-host .selbtn:not(.replybtn):not(.translatebtn)').waitFor({ timeout: 8000 });
    assert.equal(await off.locator('#wording-assistant-host .translatebtn').isVisible(), false);

    const auto = await startPage({ autoTranslate: true });
    await selectPageText(auto, '#msg');
    const liveBox = auto.locator('#wording-assistant-host .live.ok');
    await liveBox.waitFor({ timeout: 8000 });
    assert.equal((await liveBox.textContent()).trim(), 'Xin chao ban');
    await auto.mouse.click(5, 5);
    await auto.waitForFunction(() => getComputedStyle(document.getElementById('wording-assistant-host').shadowRoot.querySelector('.live')).display === 'none');
  } finally {
    await browser.close();
    await stopServers();
  }
});

test('chromium extension: style stays in storage.local, feeds Reply, and Clear removes it', async () => {
  await startServers();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wording-reply-ext-'));
  const extPath = path.join(root, 'dist/chromium');
  const context = await chromium.launchPersistentContext(userDataDir, {
    executablePath: CHROME,
    headless: true,
    args: [`--disable-extensions-except=${extPath}`, `--load-extension=${extPath}`, '--no-sandbox']
  });
  try {
    let sw = context.serviceWorkers()[0];
    if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 10000 });
    const extId = new URL(sw.url()).host;
    const options = await context.newPage();
    await options.goto(`chrome-extension://${extId}/options.html`);
    await options.waitForSelector('#model');
    await options.evaluate(async ({ base, helper }) => {
      await chrome.storage.local.set({
        wordingConfig: {
          enabled: true, baseUrl: base + '/v1', apiKey: 'sk-ext', model: 'qwen3.6-flash',
          replyHelperUrl: helper, replyHelperMode: false, projectIds: ['em'], shadowMode: 'open', debounceMs: 50, selectionAction: true, minChars: 4
        }
      });
    }, { base: mockUrl, helper: helperUrl });
    await options.reload();
    await options.waitForFunction(() => document.getElementById('replyHelperUrl').value !== '');
    await options.click('#loadProjects');
    await options.waitForFunction(() => document.querySelectorAll('#projectBoxes input[type=checkbox]').length === 2);
    assert.equal(await options.locator('#projectBoxes input[value="em"]').isChecked(), true);
    assert.equal(await options.locator('#projectBoxes input[value="acme-app"]').isChecked(), false);

    modelRequests = [];
    contextRequests = [];
    const page = await context.newPage();
    await page.goto(pageUrl);
    await page.waitForSelector('#msg');
    await typeMyTexts(page);
    await options.waitForFunction(async () => {
      const r = await chrome.storage.local.get('wordingStyle');
      return r.wordingStyle && r.wordingStyle.samples >= 3;
    }, null, { timeout: 8000 });
    const synced = await options.evaluate(async () => {
      const keys = await chrome.storage.sync.get(null);
      return Object.keys(keys);
    });
    assert.ok(!synced.includes('wordingStyle'), 'style must never go to storage.sync');

    await replyToMessage(page);
    const sent = replyRequests();
    assert.equal(contextRequests.length, 1);
    assert.match(String(sent[sent.length - 1].body.messages[0].content), /own voice/);

    await options.reload();
    await options.waitForFunction(() => /learned/.test(document.getElementById('styleStatus').textContent));
    await options.click('#clearStyle');
    await options.waitForFunction(() => /Nothing learned/.test(document.getElementById('styleStatus').textContent));
    const left = await options.evaluate(async () => (await chrome.storage.local.get('wordingStyle')).wordingStyle || null);
    assert.equal(left, null);
  } finally {
    await context.close();
    await stopServers();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});
