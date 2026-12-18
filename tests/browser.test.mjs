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
  paths: ['/home/travis/.npm-packages/lib/node_modules']
}));
const CHROME = '/run/current-system/sw/bin/chromium';

const FIXTURE = `<!doctype html>
<html><head><meta charset="utf-8"><title>wording fixture</title></head>
<body style="padding:40px;font:16px sans-serif">
  <p><textarea id="ta" style="width:340px;height:90px;font:16px/1.4 sans-serif;padding:6px"></textarea></p>
  <p><input id="inp" type="text" style="width:340px;font:16px/1.4 sans-serif;padding:6px"></p>
  <p><div id="ce" contenteditable="true" style="width:340px;min-height:44px;border:1px solid #888;padding:6px;font:16px/1.4 sans-serif"></div></p>
  <p><input id="pw" type="password" style="width:220px"></p>
  <script>
    window.__events = [];
    for (const id of ['ta', 'inp', 'ce', 'pw']) {
      const el = document.getElementById(id);
      el.addEventListener('input', function (e) {
        window.__events.push({ id: id, type: e.type, data: e.data || null });
      });
    }
  </script>
</body></html>`;

function issuesFor(text) {
  const out = [];
  const rules = [
    ['teh', 'the', 'Spelling mistake', 'spelling'],
    ['very good', 'excellent', 'More precise wording', 'wording'],
    ['pleese', 'please', 'Typo', 'spelling']
  ];
  for (const [orig, sugg, reason, severity] of rules) {
    let idx = text.indexOf(orig);
    while (idx !== -1) {
      out.push({ start: idx, end: idx + orig.length, original: orig, suggestion: sugg, reason, severity });
      idx = text.indexOf(orig, idx + orig.length);
    }
  }
  out.sort((a, b) => a.start - b.start);
  return out;
}

let mockServer;
let pageServer;
let mockUrl;
let pageUrl;
let requests = [];

function startServers() {
  return new Promise((resolve) => {
    mockServer = http.createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', 'authorization,content-type');
      res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
      if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
      if (req.method !== 'POST' || !req.url.endsWith('/chat/completions')) {
        res.writeHead(404); res.end('not found'); return;
      }
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        let parsed = {};
        try { parsed = JSON.parse(body); } catch (e) {}
        requests.push({ auth: req.headers.authorization || '', model: parsed.model, body: parsed });
        const msgs = parsed.messages || [];
        const user = msgs.length ? String(msgs[msgs.length - 1].content || '') : '';
        const system = msgs.length ? String(msgs[0].content || '') : '';
        const content = system.includes('rewrites the selected sentence')
          ? JSON.stringify({ rewrite: (system.includes('polished, professional tone') ? 'Professional: ' : 'Reworded: ') + user })
          : JSON.stringify({ issues: issuesFor(user) });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          choices: [{ message: { role: 'assistant', content: content } }]
        }));
      });
    });
    pageServer = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(FIXTURE);
    });
    mockServer.listen(0, '127.0.0.1', () => {
      pageServer.listen(0, '127.0.0.1', () => {
        mockUrl = `http://127.0.0.1:${mockServer.address().port}`;
        pageUrl = `http://127.0.0.1:${pageServer.address().port}/`;
        resolve();
      });
    });
  });
}

function stopServers() {
  return Promise.all([
    new Promise((r) => mockServer.close(r)),
    new Promise((r) => pageServer.close(r))
  ]);
}

async function waitIssues(page, minCount = 1) {
  await page.waitForFunction((n) => {
    try { return window.WordingAssistant.getState().issues.length >= n; } catch (e) { return false; }
  }, minCount, { timeout: 5000 });
}

async function clickFirstMarkAndApply(page, expectedSuggestion) {
  await page.locator('#wording-assistant-host .mark').first().click();
  const pop = page.locator('#wording-assistant-host .pop');
  await pop.waitFor({ state: 'visible', timeout: 3000 });
  assert.match(await pop.textContent(), new RegExp(expectedSuggestion));
  await page.locator('#wording-assistant-host .pop button[data-act="apply"]').click();
}

test('core: marks input, shows tip, applies wording fixes on textarea/input/contenteditable', async () => {
  await startServers();
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    requests = [];
    await page.goto(pageUrl);
    await page.addScriptTag({ path: path.join(root, 'dist/wording.js') });
    await page.evaluate((baseUrl) => {
      window.WordingAssistant.start({
        baseUrl: baseUrl + '/v1',
        apiKey: 'sk-test',
        model: 'qwen3.6-flash',
        debounceMs: 60,
        minChars: 4,
        shadowMode: 'open',
        showSettingsButton: false
      });
    }, mockUrl);

    // textarea: inline marks, hover tip, apply, recheck
    await page.click('#ta');
    await page.keyboard.type('I has teh very good idea');
    await waitIssues(page, 2);
    const marks = page.locator('#wording-assistant-host .mark');
    assert.ok((await marks.count()) >= 2, 'expected underline marks');

    await marks.first().hover();
    const pop = page.locator('#wording-assistant-host .pop');
    await pop.waitFor({ state: 'visible', timeout: 2000 });
    assert.match(await pop.textContent(), /teh/);
    assert.match(await pop.textContent(), /the/);

    await clickFirstMarkAndApply(page, 'the');
    await page.waitForFunction(() => document.getElementById('ta').value === 'I has the very good idea');
    await page.waitForFunction(() => {
      const s = window.WordingAssistant.getState();
      return s.issues.length === 1 && s.issues[0].suggestion === 'excellent';
    }, null, { timeout: 5000 });
    await clickFirstMarkAndApply(page, 'excellent');
    await page.waitForFunction(() => document.getElementById('ta').value === 'I has the excellent idea');
    await page.waitForFunction(() => window.WordingAssistant.getState().issues.length === 0);

    assert.ok(requests.length >= 2);
    assert.equal(requests[0].model, 'qwen3.6-flash');
    assert.equal(requests[0].auth, 'Bearer sk-test');

    // single-line input
    const beforeInput = requests.length;
    await page.click('#inp');
    await page.keyboard.type('pleese help');
    await waitIssues(page, 1);
    await clickFirstMarkAndApply(page, 'please');
    await page.waitForFunction(() => document.getElementById('inp').value === 'please help');
    assert.ok(requests.length > beforeInput);

    // contenteditable
    await page.click('#ce');
    await page.keyboard.type('This is teh test');
    await waitIssues(page, 1);
    await clickFirstMarkAndApply(page, 'the');
    await page.waitForFunction(() => document.getElementById('ce').textContent === 'This is the test');
    const events = await page.evaluate(() => window.__events);
    assert.ok(events.some((e) => e.id === 'ce' && e.type === 'input'));

    // let the post-apply recheck settle, then prove password fields are ignored
    await page.waitForTimeout(250);
    const beforePw = requests.length;
    await page.click('#pw');
    await page.keyboard.type('secret123');
    await page.waitForTimeout(300);
    assert.equal(requests.length, beforePw);
    assert.ok(requests.every((r) => !JSON.stringify(r.body).includes('secret123')));
  } finally {
    await browser.close();
    await stopServers();
  }
});

test('webview/standalone: native bridge, settings badge and persistence', async () => {
  await startServers();
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.goto(pageUrl);
    await page.evaluate(() => {
      window.__WORDING_CONFIG__ = {
        model: 'qwen-gw-32b', baseUrl: 'http://ignored.local/v1',
        debounceMs: 60, minChars: 4, shadowMode: 'open', showSettingsButton: true
      };
      window.__nativeCalls = [];
      window.WordingNative = {
        complete: (payload) => {
          const obj = JSON.parse(payload);
          window.__nativeCalls.push(obj);
          const user = obj.messages[obj.messages.length - 1].content;
          const idx = user.indexOf('teh');
          const issues = idx === -1 ? [] : [{
            start: idx, end: idx + 3, original: 'teh', suggestion: 'the',
            reason: 'Spelling', severity: 'spelling'
          }];
          return JSON.stringify({ issues });
        }
      };
    });
    await page.addScriptTag({ path: path.join(root, 'dist/wording.webview.js') });
    assert.equal(await page.locator('#wording-badge-host').count(), 1);

    await page.click('#ta');
    await page.keyboard.type('check teh now');
    await waitIssues(page, 1);
    const calls = await page.evaluate(() => window.__nativeCalls);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].model, 'qwen-gw-32b');
    await clickFirstMarkAndApply(page, 'the');
    await page.waitForFunction(() => document.getElementById('ta').value === 'check the now');

    // settings badge opens panel, saves to localStorage and updates config
    await page.locator('#wording-badge-host .badge').click();
    const panel = page.locator('#wording-settings-host .card');
    await panel.waitFor({ state: 'visible', timeout: 2000 });
    const modelInput = page.locator('#wording-settings-host input[list="wording-models"]');
    await modelInput.fill('qwen3.6-flash');
    // The userscript has no options page, so the context limits must be editable here.
    const sentences = page.locator('#wording-settings-host input[min="5"][max="200"]');
    assert.equal(await sentences.inputValue(), '60');
    await sentences.fill('25');
    await page.locator('#wording-settings-host button.primary').click();
    await page.waitForFunction(() => window.WordingAssistant.getConfig().model === 'qwen3.6-flash');
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('wording:config')));
    assert.equal(stored.model, 'qwen3.6-flash');
    assert.equal(stored.maxContextSentences, 25);
  } finally {
    await browser.close();
    await stopServers();
  }
});

test('chromium extension: load unpacked, background transport, options page', async () => {
  await startServers();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wording-ext-'));
  const extPath = path.join(root, 'dist/chromium');
  const context = await chromium.launchPersistentContext(userDataDir, {
    executablePath: CHROME,
    headless: true,
    args: [
      `--disable-extensions-except=${extPath}`,
      `--load-extension=${extPath}`,
      '--no-sandbox'
    ]
  });
  try {
    let sw = context.serviceWorkers()[0];
    if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 10000 });
    const extId = new URL(sw.url()).host;
    const extPage = await context.newPage();
    await extPage.goto(`chrome-extension://${extId}/options.html`);
    await extPage.waitForSelector('#model');
    await extPage.evaluate(async (baseUrl) => {
      await chrome.storage.local.set({
        wordingConfig: {
          enabled: true,
          baseUrl: baseUrl + '/v1',
          apiKey: 'sk-ext',
          model: 'qwen-gw-32b',
          debounceMs: 60,
          minChars: 4,
          shadowMode: 'open',
          showSettingsButton: false
        }
      });
    }, mockUrl);
    await extPage.reload();
    await extPage.waitForFunction(() => document.getElementById('baseUrl').value.includes('127.0.0.1'));
    await extPage.fill('#model', 'qwen3.6-flash');
    await extPage.click('#save');
    await extPage.waitForFunction(() => document.getElementById('status').textContent === 'Saved');

    requests = [];
    const page = await context.newPage();
    await page.goto(pageUrl);
    await page.waitForSelector('#ta');
    await page.click('#ta');
    await page.keyboard.type('I has teh idea');
    await page.waitForFunction(() => {
      const host = document.getElementById('wording-assistant-host');
      return host && host.shadowRoot && host.shadowRoot.querySelectorAll('.mark').length > 0;
    }, null, { timeout: 8000 });
    await clickFirstMarkAndApply(page, 'the');
    await page.waitForFunction(() => document.getElementById('ta').value === 'I has the idea');
    assert.ok(requests.length >= 1);
    assert.equal(requests[0].auth, 'Bearer sk-ext');
    assert.equal(requests[0].model, 'qwen3.6-flash');

    // options page reflects saved config
    await extPage.reload();
    await extPage.waitForFunction(() => document.getElementById('model').value === 'qwen3.6-flash');

    // manifest shape sanity
    const firefox = JSON.parse(fs.readFileSync(path.join(root, 'dist/firefox/manifest.json'), 'utf8'));
    assert.equal(firefox.manifest_version, 2);
    assert.ok(firefox.permissions.includes('<all_urls>'));
    assert.deepEqual(firefox.background.scripts, ['background.js']);
    assert.equal(firefox.content_scripts[0].all_frames, true);
  } finally {
    await context.close();
    await stopServers();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});


test('selection: selecting a sentence shows Wording, rewrites and replaces in textarea/contenteditable', async () => {
  await startServers();
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    requests = [];
    await page.goto(pageUrl);
    await page.addScriptTag({ path: path.join(root, 'dist/wording.js') });
    await page.evaluate((baseUrl) => {
      window.WordingAssistant.start({
        baseUrl: baseUrl + '/v1',
        apiKey: 'sk-test',
        model: 'qwen3.6-flash',
        debounceMs: 600,
        minChars: 4,
        shadowMode: 'open',
        showSettingsButton: false,
        selectionAction: true
      });
    }, mockUrl);

    // textarea selection -> Wording button -> Replace
    await page.click('#ta');
    await page.keyboard.type('This is teh bad sentence');
    await page.keyboard.press('Control+a');
    const selBtn = page.locator('#wording-assistant-host .selbtn:not(.replybtn)');
    await selBtn.waitFor({ state: 'visible', timeout: 3000 });
    const selected = await page.evaluate(() => {
      const el = document.getElementById('ta');
      return { start: el.selectionStart, end: el.selectionEnd };
    });
    assert.equal(selected.start, 0);
    assert.equal(selected.end, 24);
    await selBtn.click();
    const rw = page.locator('#wording-assistant-host .rw');
    await rw.waitFor({ state: 'visible', timeout: 3000 });
    await page.waitForFunction(() => {
      const card = document.getElementById('wording-assistant-host').shadowRoot.querySelector('.rw');
      return card && card.textContent.includes('Reworded: This is teh bad sentence');
    }, null, { timeout: 3000 });
    const toneBtns = page.locator('#wording-assistant-host .rw .tones button');
    assert.equal(await toneBtns.count(), 5);
    assert.deepEqual(
      await toneBtns.allTextContents(),
      ['Professional', 'Simple', 'Casual', 'Formal', 'Meeting']
    );
    await page.locator('#wording-assistant-host .rw .tones button[data-tone="professional"]').click();
    await page.waitForFunction(() => {
      const card = document.getElementById('wording-assistant-host').shadowRoot.querySelector('.rw');
      return card && card.textContent.includes('Professional: This is teh bad sentence');
    }, null, { timeout: 3000 });
    assert.ok((await page.locator('#wording-assistant-host .rw .tones button[data-tone="professional"]').getAttribute('class') || '').includes('active'));
    await page.locator('#wording-assistant-host .rw button[data-act="apply"]').click();
    await page.waitForFunction(() => document.getElementById('ta').value === 'Professional: This is teh bad sentence');
    assert.equal(await page.locator('#wording-assistant-host .rw').isVisible(), false);

    // contenteditable selection -> Wording -> Replace
    await page.click('#ce');
    await page.keyboard.type('Please fix teh sentence');
    await page.keyboard.press('Control+a');
    await selBtn.waitFor({ state: 'visible', timeout: 3000 });
    await selBtn.click();
    await page.waitForFunction(() => {
      const card = document.getElementById('wording-assistant-host').shadowRoot.querySelector('.rw');
      return card && card.textContent.includes('Reworded: Please fix teh sentence');
    }, null, { timeout: 3000 });
    await page.locator('#wording-assistant-host .rw button[data-act="apply"]').click();
    await page.waitForFunction(() => document.getElementById('ce').textContent === 'Reworded: Please fix teh sentence');
  } finally {
    await browser.close();
    await stopServers();
  }
});


test('extension options: OAuth gateway connect, provider login flow, model picker and save', async () => {
  await startServers();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wording-oauth-'));
  const helperState = { promptSent: '', loginStarted: '', loginDone: false };
  let helperUrl = '';
  const helperServer = http.createServer((req, res) => {
    const origin = req.headers.origin || '*';
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'content-type');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const send = (obj) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(obj));
      };
      if (req.url === '/config') {
        send({
          gatewayUrl: mockUrl + '/v1',
          gatewayToken: 'gw-token-test',
          helperUrl,
          providers: [
            { id: 'alibaba-token-plan', label: 'Alibaba', loggedIn: false },
            { id: 'anthropic', label: 'Claude', loggedIn: true },
            { id: 'google-ai-ultra', label: 'Gemini', loggedIn: false }
          ]
        });
        return;
      }
      if (req.url.startsWith('/providers')) {
        send({ providers: [
          { id: 'alibaba-token-plan', label: 'Alibaba', loggedIn: helperState.loginDone },
          { id: 'anthropic', label: 'Claude', loggedIn: true },
          { id: 'google-ai-ultra', label: 'Gemini', loggedIn: false }
        ] });
        return;
      }
      if (req.url === '/models') {
        send({ object: 'list', data: [
          { id: 'alibaba-token-plan/qwen3.6-flash' },
          { id: 'anthropic/claude-sonnet-5-5' }
        ] });
        return;
      }
      if (req.url === '/login' && req.method === 'POST') {
        helperState.loginStarted = JSON.parse(body || '{}').provider;
        send({
          id: 'login-1', provider: helperState.loginStarted, running: true, done: false,
          status: 'running', url: 'https://login.example/auth', prompt: 'Paste QwenCloud API key:',
          instructions: 'Use the QwenCloud console'
        });
        return;
      }
      if (req.url === '/login/login-1/input' && req.method === 'POST') {
        helperState.promptSent = JSON.parse(body || '{}').text;
        helperState.loginDone = true;
        send({ id: 'login-1', provider: 'alibaba-token-plan', running: false, done: true, status: 'done', url: '', prompt: '', instructions: '', error: '' });
        return;
      }
      if (req.url === '/login/login-1') {
        if (helperState.loginDone) {
          send({ id: 'login-1', provider: 'alibaba-token-plan', running: false, done: true, status: 'done', url: '', prompt: '', instructions: '', error: '' });
        } else {
          send({ id: 'login-1', provider: 'alibaba-token-plan', running: true, done: false, status: 'running', url: 'https://login.example/auth', prompt: 'Paste QwenCloud API key:', instructions: '' });
        }
        return;
      }
      res.writeHead(404); res.end('not found');
    });
  });
  await new Promise((r) => helperServer.listen(0, '127.0.0.1', r));
  helperUrl = 'http://127.0.0.1:' + helperServer.address().port;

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
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extId}/options.html`);
    await page.waitForSelector('#model');
    await page.selectOption('#authMode', 'ompGateway');
    await page.fill('#helperUrl', helperUrl);
    await page.click('#connectOauth');
    await page.waitForFunction(() => document.getElementById('oauthStatus').textContent.includes('Connected'));
    assert.equal(await page.inputValue('#baseUrl'), mockUrl + '/v1');
    assert.equal(await page.inputValue('#apiKey'), 'gw-token-test');
    await page.waitForFunction(() => document.querySelectorAll('#modelSelect option').length === 2);
    assert.match(await page.locator('#modelSelect').textContent(), /alibaba-token-plan\/qwen3\.6-flash/);

    // provider login button -> URL/prompt -> send prompt -> complete
    await page.locator('#providerRows button', { hasText: 'Alibaba' }).click();
    await page.waitForSelector('#loginProgress a');
    assert.equal(await page.locator('#loginProgress a').getAttribute('href'), 'https://login.example/auth');
    await page.waitForSelector('#promptBox', { state: 'visible' });
    assert.match(await page.locator('#promptLabel').textContent(), /Paste QwenCloud API key/);
    await page.fill('#promptInput', 'sk-test-key');
    await page.click('#promptSend');
    await page.waitForFunction(() => document.getElementById('loginProgress').textContent.includes('Login complete'));
    assert.equal(helperState.loginStarted, 'alibaba-token-plan');
    assert.equal(helperState.promptSent, 'sk-test-key');
    await page.waitForFunction(() => document.getElementById('providerRows').textContent.includes('logged in'));

    await page.selectOption('#modelSelect', 'anthropic/claude-sonnet-5-5');
    assert.equal(await page.inputValue('#model'), 'anthropic/claude-sonnet-5-5');
    await page.click('#save');
    await page.waitForFunction(() => document.getElementById('status').textContent === 'Saved');
    const stored = await page.evaluate(async () => (await chrome.storage.local.get('wordingConfig')).wordingConfig);
    assert.equal(stored.authMode, 'ompGateway');
    assert.equal(stored.baseUrl, mockUrl + '/v1');
    assert.equal(stored.apiKey, 'gw-token-test');
    assert.equal(stored.model, 'anthropic/claude-sonnet-5-5');
  } finally {
    await context.close();
    await new Promise((r) => helperServer.close(r));
    await stopServers();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});
