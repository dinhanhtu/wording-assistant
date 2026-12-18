#!/usr/bin/env node
// Builds the userscript for the Safari "Userscripts" app on iPad/iPhone, pointed at the helper's tailnet URL:
//   node scripts/install-ipad.mjs            writes ~/.config/reply-assistant/ipad/wording-assistant.user.js
//   node scripts/install-ipad.mjs --send     also sends it with Taildrop to the first tailnet iOS device
// The helper must already be published with `tailscale serve --bg --https=9322 http://127.0.0.1:9322`.
// The file embeds the helper token, so it is written 0600 outside the repo and only travels over Taildrop.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ensureToken, buildUserscript, configDir } from './userscript.mjs';

const PORT = process.env.REPLY_HELPER_SERVE_PORT || '9322';

function fail(msg) {
  console.error('install-ipad: ' + msg);
  process.exit(1);
}

function tailscaleStatus() {
  const ts = spawnSync('tailscale', ['status', '--json'], { encoding: 'utf8' });
  try { return JSON.parse(ts.stdout); } catch { return fail('could not read `tailscale status --json`'); }
}

const status = tailscaleStatus();
let helperUrl = process.argv.find((a) => /^https:\/\//.test(a));
if (!helperUrl) {
  const dns = String((status.Self && status.Self.DNSName) || '').replace(/\.$/, '');
  if (!dns) fail('could not read this host\'s tailnet name; pass the https URL as an argument');
  helperUrl = `https://${dns}:${PORT}`;
}

const outDir = path.join(configDir, 'ipad');
fs.mkdirSync(outDir, { recursive: true, mode: 0o700 });
const target = path.join(outDir, 'wording-assistant.user.js');
fs.writeFileSync(target, buildUserscript(ensureToken(), helperUrl.replace(/\/+$/, '')), { mode: 0o600 });
console.log('Wrote', target, '| helper', helperUrl);

if (process.argv.includes('--send')) {
  const ios = Object.values(status.Peer || {}).find((p) => p.OS === 'iOS');
  if (!ios) fail('no iOS device on the tailnet');
  const name = String(ios.DNSName || '').split('.')[0];
  const sent = spawnSync('tailscale', ['file', 'cp', target, name + ':'], { stdio: 'inherit' });
  if (sent.status !== 0) fail(`Taildrop to ${name} failed (is the iPad online with the Tailscale app open?)`);
  console.log('Sent to ' + name + '. On the iPad: Tailscale app > Files > Save to Files, into the Userscripts folder.');
}
