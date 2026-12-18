// Builds the helper-backed userscript shared by install-min.mjs and install-ipad.mjs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// The helper keeps its original reply-assistant paths so an existing token keeps working.
export const configDir = path.join(os.homedir(), '.config', 'reply-assistant');
export const tokenFile = process.env.REPLY_HELPER_TOKEN_FILE || path.join(configDir, 'token');

export function ensureToken() {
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

export function buildUserscript(token, helperUrl) {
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
    '// @noframes',
    '// @run-at       document-idle',
    '// ==/UserScript==',
    ''
  ].join('\n');
  const injected = 'globalThis.__WORDING_CONFIG__ = ' + JSON.stringify({
    replyHelperMode: true,
    // These browsers have no model endpoint or key of their own; without this Translate and wording checks dial localhost:4000.
    completeViaHelper: true,
    replyHelperUrl: helperUrl,
    replyHelperToken: token,
    autoProjects: true,
    shadowMode: 'closed'
  }) + ';\n';
  return header + injected + core + '\n' + bootstrap;
}
