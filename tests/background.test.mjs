import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function listen(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
  });
}

// Runs dist/firefox/background.js against a fake browser API and returns its message handler.
function loadBackground(stored) {
  const handlers = [];
  const api = {
    runtime: { onMessage: { addListener: (f) => handlers.push(f) }, onInstalled: { addListener() {} } },
    storage: { local: { get: async (k) => ({ [k]: stored[k] }), set: async () => {} } }
  };
  globalThis.browser = api;
  globalThis.chrome = api;
  const core = fs.readFileSync(path.join(root, 'dist/wording.core.js'), 'utf8');
  (0, eval)(core);
  (0, eval)(fs.readFileSync(path.join(root, 'src/extension/background.js'), 'utf8'));
  return (msg) => new Promise((resolve) => handlers[0](msg, {}, resolve));
}

test('OAuth gateway mode fetches the gateway key from the helper when the saved config has none', async () => {
  let seenAuth = null;
  const gateway = await listen((req, res) => {
    seenAuth = req.headers.authorization;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }));
  });
  const helper = await listen((req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ gatewayUrl: gateway.url + '/v1', gatewayToken: 'gw-token' }));
  });
  try {
    const call = loadBackground({
      wordingConfig: { authMode: 'ompGateway', helperUrl: helper.url, apiKey: '', baseUrl: '' }
    });
    const out = await call({ type: 'wording:complete', messages: [{ role: 'user', content: 'hi' }] });
    assert.deepEqual(out, { ok: true, data: 'OK' });
    assert.equal(seenAuth, 'Bearer gw-token');
  } finally {
    gateway.server.close();
    helper.server.close();
  }
});

test('a key saved by Connect is used as is, without asking the helper', async () => {
  let seenAuth = null;
  const gateway = await listen((req, res) => {
    seenAuth = req.headers.authorization;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }));
  });
  try {
    // Nothing listens on the helper URL: a request to it would reject the call.
    const call = loadBackground({
      wordingConfig: { authMode: 'ompGateway', helperUrl: 'http://127.0.0.1:1', apiKey: 'saved', baseUrl: gateway.url + '/v1' }
    });
    const out = await call({ type: 'wording:complete', messages: [{ role: 'user', content: 'hi' }] });
    assert.equal(out.ok, true);
    assert.equal(seenAuth, 'Bearer saved');
  } finally {
    gateway.server.close();
  }
});
