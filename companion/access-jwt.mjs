import crypto from 'node:crypto';

const JWKS_TTL_MS = 60 * 60 * 1000;
const REFETCH_MIN_MS = 30 * 1000;

function b64urlJson(part) {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
}

// Verifies the Cf-Access-Jwt-Assertion that Cloudflare Access adds after its login. Only the edge can sign it,
// so a valid one proves the caller passed the Access policy; `aud` pins it to this one Access application.
export function createAccessVerifier({ team, aud, fetchJwks, now = () => Date.now() }) {
  const issuer = `https://${team}`;
  const load = fetchJwks || (async () => {
    const res = await fetch(`${issuer}/cdn-cgi/access/certs`);
    if (!res.ok) throw new Error(`certs ${res.status}`);
    return res.json();
  });
  let keys = new Map();
  let loadedAt = 0;

  async function refresh() {
    const jwks = await load();
    keys = new Map((jwks.keys || []).map((k) => [k.kid, crypto.createPublicKey({ key: k, format: 'jwk' })]));
    loadedAt = now();
  }

  async function keyFor(kid) {
    const age = now() - loadedAt;
    if (age > JWKS_TTL_MS || (!keys.has(kid) && age > REFETCH_MIN_MS)) await refresh();
    return keys.get(kid);
  }

  return async function verify(jwt) {
    const parts = typeof jwt === 'string' ? jwt.split('.') : [];
    if (parts.length !== 3) return false;
    try {
      const header = b64urlJson(parts[0]);
      if (header.alg !== 'RS256') return false;
      const key = await keyFor(header.kid);
      if (!key) return false;
      const signed = Buffer.from(`${parts[0]}.${parts[1]}`);
      if (!crypto.verify('RSA-SHA256', signed, key, Buffer.from(parts[2], 'base64url'))) return false;
      const claims = b64urlJson(parts[1]);
      const auds = [].concat(claims.aud || []);
      const sec = Math.floor(now() / 1000);
      return claims.iss === issuer && auds.includes(aud) &&
        typeof claims.exp === 'number' && claims.exp > sec && !(claims.nbf > sec);
    } catch {
      return false;
    }
  };
}

export function accessVerifierFromEnv(env = process.env) {
  const team = (env.REPLY_ACCESS_TEAM || '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const aud = (env.REPLY_ACCESS_AUD || '').trim();
  return team && aud ? createAccessVerifier({ team, aud }) : null;
}
