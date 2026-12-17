#!/usr/bin/env node
// Prints the link (and a terminal QR code) that tells the em-pi Android app which Reply helper to use:
//   wording-helper://setup?url=https://<this-host>.ts.net:9322&token=<helper token>
// The helper must already be published with `tailscale serve --bg --https=9322 http://127.0.0.1:9322`.
// The token is the phone's only credential for the helper; the link is shown, never stored or sent anywhere.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const PORT = process.env.REPLY_HELPER_SERVE_PORT || '9322';
const tokenFile = process.env.REPLY_HELPER_TOKEN_FILE || path.join(os.homedir(), '.config', 'reply-assistant', 'token');

function fail(msg) {
  console.error('helper-link: ' + msg);
  process.exit(1);
}

let token = process.env.REPLY_HELPER_TOKEN || '';
if (!token) {
  try { token = fs.readFileSync(tokenFile, 'utf8').trim(); } catch { fail('no helper token at ' + tokenFile); }
}

let url = process.argv.find((a) => /^https:\/\//.test(a));
if (!url) {
  const ts = spawnSync('tailscale', ['status', '--json'], { encoding: 'utf8' });
  let dns = '';
  try { dns = JSON.parse(ts.stdout).Self.DNSName.replace(/\.$/, ''); } catch { /* reported below */ }
  if (!dns) fail('could not read this host\'s tailnet name; pass the https URL as an argument');
  url = `https://${dns}:${PORT}`;
}

const link = `wording-helper://setup?url=${encodeURIComponent(url)}&token=${encodeURIComponent(token)}`;
const qr = spawnSync('qrencode', ['-t', 'ansiutf8', link], { stdio: ['ignore', 'inherit', 'inherit'] });
if (qr.error || qr.status !== 0 || process.argv.includes('--link')) console.log(link);
console.log('Scan with the phone camera: it opens the em-pi app, which asks before saving ' + url);
