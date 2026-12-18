import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ensureToken, buildUserscript, tokenFile } from './userscript.mjs';

const minDir = process.env.MIN_CONFIG_DIR || path.join(os.homedir(), '.config', 'Min');
const userscriptDir = path.join(minDir, 'userscripts');
const helperUrl = (process.env.REPLY_HELPER_URL || 'http://127.0.0.1:9322').replace(/\/+$/, '');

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
fs.writeFileSync(target, buildUserscript(token, helperUrl), { mode: 0o600 });
const changedSettings = enableMinUserscripts();
console.log('Installed Min userscript:', target);
console.log('Helper URL:', helperUrl, '| token file:', tokenFile);
console.log(changedSettings ? 'Enabled userscriptsEnabled in Min settings.json' : 'userscriptsEnabled already true');
