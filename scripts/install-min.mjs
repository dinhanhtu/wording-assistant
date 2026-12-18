import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOME = os.homedir();
// The helper keeps its original reply-assistant paths so an existing token keeps working.
const configDir = path.join(HOME, '.config', 'reply-assistant');
const tokenFile = process.env.REPLY_HELPER_TOKEN_FILE || path.join(configDir, 'token');
const minDir = process.env.MIN_CONFIG_DIR || path.join(HOME, '.config', 'Min');
const userscriptDir = path.join(minDir, 'userscripts');
const helperUrl = (process.env.REPLY_HELPER_URL || 'http://127.0.0.1:9322').replace(/\/+$/, '');

function ensureToken() {
  fs.mkdirSync(path.dirname(tokenFile), { recursive: true, mode: 0o700 });
  try {
    const existing = fs.readFileSync(tokenFile, 'utf8').trim();
    if (existing) {
      try { fs.chmodSync(tokenFile, 0o600); } catch {}
      return existing;
    }
  } catch {}
  const token = crypto.randomBytes(24).toString('hex');
  fs.writeFileSync(tokenFile, token + '\n', { mode: 0o600 });
  return token;
}

function buildUserscript(token) {
  const core = fs.readFileSync(path.join(root, 'dist', 'wording.core.js'), 'utf8');
  const bootstrap = fs.readFileSync(path.join(root, 'src', 'standalone', 'bootstrap.js'), 'utf8');
  const header = [
    '// ==UserScript==',
    '// @name         Wording Assistant',
    '// @namespace    https://local/wording',
    '// @version      ' + JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version,
    '// @description  Inline wording suggestions and context-aware replies in your own voice',
    '// @match        *://*/*',
    '// @grant        none',
    '// @run-at       document-idle',
    '// ==/UserScript==',
    ''
  ].join('\n');
  const injected = 'globalThis.__WORDING_CONFIG__ = ' + JSON.stringify({
    replyHelperMode: true,
    // Min has no model endpoint or key of its own; without this Translate and wording checks dial localhost:4000.
    completeViaHelper: true,
    replyHelperUrl: helperUrl,
    replyHelperToken: token,
    autoProjects: true,
    shadowMode: 'closed'
  }) + ';\n';
  return header + injected + core + '\n' + bootstrap;
}

function enableMinUserscripts() {
  const settingsFile = path.join(minDir, 'settings.json');
  let data = {};
  try { data = JSON.parse(fs.readFileSync(settingsFile, 'utf8')); } catch {}
  if (data.userscriptsEnabled === true) return false;
  data.userscriptsEnabled = true;
  fs.mkdirSync(minDir, { recursive: true });
  fs.writeFileSync(settingsFile, JSON.stringify(data));
  return true;
}

const token = ensureToken();
fs.mkdirSync(userscriptDir, { recursive: true });
const target = path.join(userscriptDir, 'wording-assistant.user.js');
// 0600: the file embeds the helper token.
fs.writeFileSync(target, buildUserscript(token), { mode: 0o600 });
const changedSettings = enableMinUserscripts();
console.log('Installed Min userscript:', target);
console.log('Helper URL:', helperUrl, '| token file:', tokenFile);
console.log(changedSettings ? 'Enabled userscriptsEnabled in Min settings.json' : 'userscriptsEnabled already true');
