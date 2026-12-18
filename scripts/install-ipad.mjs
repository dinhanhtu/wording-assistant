#!/usr/bin/env node
// Builds the userscript for the Safari "Userscripts" app on iPad/iPhone, pointed at the helper's tailnet URL:
//   node scripts/install-ipad.mjs            writes ~/.config/reply-assistant/ipad/wording-assistant.user.js
//   node scripts/install-ipad.mjs --send     also sends it with Taildrop to the first tailnet iOS device
// It also drops a copy in <repo>/ipad-share/, because the em-pi Explorer only serves files inside a pane's project
// folder (it never follows symlinks out), so the iPad can download it from there with no Taildrop.
// The helper must already be published with `tailscale serve --bg --https=9322 http://127.0.0.1:9322`.
// The file embeds the helper token, so every copy is 0600 and git-excluded; share it only over Taildrop or the Explorer.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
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

// The copy embeds the helper token, so keep it out of git without touching the user's tracked .gitignore.
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shareDir = path.join(repo, 'ipad-share');
fs.mkdirSync(shareDir, { recursive: true, mode: 0o700 });
fs.copyFileSync(target, path.join(shareDir, 'wording-assistant.user.js'));
fs.chmodSync(path.join(shareDir, 'wording-assistant.user.js'), 0o600);
const ex = spawnSync('git', ['-C', repo, 'rev-parse', '--git-path', 'info/exclude'], { encoding: 'utf8' });
if (ex.status === 0) {
  const excludeFile = path.resolve(repo, ex.stdout.trim());
  const cur = fs.existsSync(excludeFile) ? fs.readFileSync(excludeFile, 'utf8') : '';
  if (!/^ipad-share\/$/m.test(cur)) {
    fs.mkdirSync(path.dirname(excludeFile), { recursive: true });
    fs.appendFileSync(excludeFile, (cur && !cur.endsWith('\n') ? '\n' : '') + 'ipad-share/\n');
  }
}
console.log('Explorer copy:', path.join(shareDir, 'wording-assistant.user.js'));

if (process.argv.includes('--send')) {
  const ios = Object.values(status.Peer || {}).find((p) => p.OS === 'iOS');
  if (!ios) fail('no iOS device on the tailnet');
  const name = String(ios.DNSName || '').split('.')[0];
  const sent = spawnSync('tailscale', ['file', 'cp', target, name + ':'], { stdio: 'inherit' });
  if (sent.status !== 0) fail(`Taildrop to ${name} failed (is the iPad online with the Tailscale app open?)`);
  console.log('Sent to ' + name + '. On the iPad: Tailscale app > Files > Save to Files, into the Userscripts folder.');
}
