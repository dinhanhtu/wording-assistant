import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = (p) => fs.readFileSync(path.join(root, 'src', p), 'utf8');
const out = (p, content) => {
  const f = path.join(root, 'dist', p);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, content);
};

const VERSION = '0.1.0';
const coreFiles = ['config.js', 'prompt.js', 'model.js', 'fields.js', 'overlay.js', 'assistant.js', 'settings.js'];
const coreBundle = coreFiles.map((f) => src(`core/${f}`)).join('\n');
const bootstrap = src('standalone/bootstrap.js');

function crc32(buf) {
  let c;
  const table = crc32.table || (crc32.table = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })());
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function distSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)));
  const qx = x1 + t * dx;
  const qy = y1 + t * dy;
  return Math.hypot(px - qx, py - qy);
}

function makeIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const segs = [
    [0.27, 0.28, 0.40, 0.72], [0.40, 0.72, 0.50, 0.44],
    [0.50, 0.44, 0.60, 0.72], [0.60, 0.72, 0.73, 0.28]
  ];
  const r = size * 0.22;
  const half = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = Math.max(Math.abs(x + 0.5 - half) - (half - r), 0);
      const dy = Math.max(Math.abs(y + 0.5 - half) - (half - r), 0);
      const inside = dx * dx + dy * dy <= r * r;
      const i = (y * size + x) * 4;
      if (!inside) continue;
      let white = false;
      const nx = (x + 0.5) / size;
      const ny = (y + 0.5) / size;
      for (const s of segs) {
        if (distSeg(nx, ny, s[0], s[1], s[2], s[3]) < 0.055) { white = true; break; }
      }
      rgba[i] = white ? 255 : 0x2f;
      rgba[i + 1] = white ? 255 : 0x6f;
      rgba[i + 2] = white ? 255 : 0xed;
      rgba[i + 3] = 255;
    }
  }
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))
  ]);
}

function writeIcons(target) {
  for (const size of [16, 32, 48, 128]) {
    const f = path.join(root, 'dist', target, 'icons', `icon-${size}.png`);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, makeIcon(size));
  }
}

function buildExtension(target, manifestName) {
  const manifest = JSON.parse(src(`extension/${manifestName}`));
  out(`${target}/manifest.json`, JSON.stringify(manifest, null, 2) + '\n');
  out(`${target}/content.js`, coreBundle + '\n' + src('extension/content.js'));
  out(`${target}/background.js`, src('core/config.js') + '\n' + src('extension/background.js'));
  out(`${target}/config.js`, src('core/config.js'));
  out(`${target}/options.html`, src('extension/options.html'));
  out(`${target}/options.js`, src('extension/options.js'));
  out(`${target}/popup.html`, src('extension/popup.html'));
  out(`${target}/popup.js`, src('extension/popup.js'));
  writeIcons(target);
}

buildExtension('chromium', 'manifest.chromium.json');
buildExtension('firefox', 'manifest.firefox.json');

out('wording.core.js', coreBundle);
out('wording.js', coreBundle + '\n' + bootstrap);
out('wording.webview.js', coreBundle + '\n' + bootstrap);
out('wording.user.js', [
  '// ==UserScript==',
  '// @name         Wording Assistant',
  '// @namespace    https://local/wording',
  '// @version      ' + VERSION,
  '// @description  Inline wording suggestions with any OpenAI-compatible model',
  '// @match        *://*/*',
  '// @grant        none',
  '// @run-at       document-idle',
  '// ==/UserScript==',
  '',
  coreBundle,
  bootstrap
].join('\n'));

console.log('Built dist/chromium, dist/firefox, dist/wording.user.js, dist/wording.js, dist/wording.core.js');
