import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

// A throwaway HOME keeps the developer's real ~/.config/reply-assistant/config.json out of the model choice.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'complete-home-'));
process.env.HOME = home;
process.env.REPLY_HELPER_TOKEN = 'tok-complete';
process.env.REPLY_MODEL_TOKEN = 'model-key';

test('/complete is token-gated behind a proxy; it takes a model id but cannot redirect the call', async (t) => {
  const seen = [];
  const model = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.push({ auth: req.headers.authorization, body: JSON.parse(body) });
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: 'pong' } }] }));
    });
  });
  await new Promise((r) => model.listen(0, '127.0.0.1', r));
  process.env.REPLY_MODEL_BASE_URL = `http://127.0.0.1:${model.address().port}/v1`;
  const { createReplyServer } = await import('../companion/reply-helper.mjs');
  const helper = createReplyServer();
  await new Promise((r) => helper.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${helper.address().port}`;
  t.after(async () => {
    await new Promise((r) => helper.close(r));
    await new Promise((r) => model.close(r));
    fs.rmSync(home, { recursive: true, force: true });
  });
  const post = (headers, body) => fetch(base + '/complete', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body)
  });
  const ask = { messages: [{ role: 'user', content: 'ping' }] };

  // What `tailscale serve` forwards: no Origin, but forwarding headers.
  const proxied = await post({ 'X-Forwarded-For': '100.74.53.61' }, ask);
  assert.equal(proxied.status, 401);
  assert.equal(seen.length, 0);

  const ok = await post({ 'X-Forwarded-For': '100.74.53.61', 'X-Reply-Token': 'tok-complete' },
    { ...ask, baseUrl: 'http://evil.example/v1', apiKey: 'stolen', model: 'anthropic/claude-sonnet' });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { content: 'pong' });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].auth, 'Bearer model-key');
  assert.equal(seen[0].body.model, 'anthropic/claude-sonnet');
  assert.deepEqual(seen[0].body.messages, ask.messages);

  const oddModel = await post({ 'X-Reply-Token': 'tok-complete' }, { ...ask, model: 'x"\nHost: evil' });
  assert.equal(oddModel.status, 400);
  assert.equal(seen.length, 1);

  const bad = await post({ 'X-Reply-Token': 'tok-complete' }, { messages: [{ role: 'tool', content: 'x' }] });
  assert.equal(bad.status, 400);
  const tooLong = await post({ 'X-Reply-Token': 'tok-complete' }, { messages: [{ role: 'user', content: 'x'.repeat(60001) }] });
  assert.equal(tooLong.status, 400);
  assert.equal(seen.length, 1);

  // A direct local caller (the desktop extension) still needs no token.
  assert.equal((await fetch(base + '/healthz')).status, 200);
});
