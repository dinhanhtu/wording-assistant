import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { createAccessVerifier } from '../companion/access-jwt.mjs';
import { createReplyServer } from '../companion/reply-helper.mjs';

const TEAM = 'team.cloudflareaccess.com';
const AUD = 'aud-123';
const pair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwks = (kp, kid) => ({ keys: [Object.assign(kp.publicKey.export({ format: 'jwk' }), { kid })] });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

function sign(claims, { kp = pair, kid = 'k1', alg = 'RS256' } = {}) {
  const body = `${b64({ alg, kid })}.${b64(claims)}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(body), kp.privateKey).toString('base64url');
  return `${body}.${sig}`;
}
const good = () => ({ iss: `https://${TEAM}`, aud: [AUD], exp: Math.floor(Date.now() / 1000) + 600 });
const verifier = () => createAccessVerifier({ team: TEAM, aud: AUD, fetchJwks: async () => jwks(pair, 'k1') });

test('accepts a token signed by the Access key for this app', async () => {
  assert.equal(await verifier()(sign(good())), true);
});

test('rejects expired, wrong audience, wrong issuer and not-yet-valid tokens', async () => {
  const v = verifier();
  const sec = Math.floor(Date.now() / 1000);
  assert.equal(await v(sign({ ...good(), exp: sec - 1 })), false);
  assert.equal(await v(sign({ ...good(), aud: ['someone-elses-app'] })), false);
  assert.equal(await v(sign({ ...good(), iss: 'https://evil.cloudflareaccess.com' })), false);
  assert.equal(await v(sign({ ...good(), nbf: sec + 300 })), false);
});

test('rejects forged signatures, unknown keys, other algorithms and junk', async () => {
  const v = verifier();
  assert.equal(await v(sign(good(), { kp: other })), false);
  assert.equal(await v(sign(good(), { kid: 'unknown' })), false);
  assert.equal(await v(sign(good(), { alg: 'HS256' })), false);
  assert.equal(await v(`${b64({ alg: 'none' })}.${b64(good())}.`), false);
  assert.equal(await v(sign(good()).replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'))), false);
  assert.equal(await v(undefined), false);
  assert.equal(await v('a.b'), false);
});

test('reply-helper lets a verified Access login in without the token and still refuses others', async () => {
  process.env.REPLY_HELPER_TOKEN = 'tok';
  const server = createReplyServer(verifier());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const get = (headers) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/projects', headers: { 'x-forwarded-for': '1.2.3.4', ...headers } }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    }).on('error', reject);
  });
  try {
    assert.equal(await get({ 'cf-access-jwt-assertion': sign(good()) }), 200);
    assert.equal(await get({ 'cf-access-jwt-assertion': sign(good(), { kp: other }) }), 401);
    assert.equal(await get({}), 401);
    assert.equal(await get({ 'x-reply-token': 'tok' }), 200);
  } finally {
    server.close();
    await server.pool.closeAll();
    delete process.env.REPLY_HELPER_TOKEN;
  }
});
