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

const VERSION = '0.2.0';
// Reply modules load before selection.js (it opens the Reply flow); reply.js extends
// the assistant so it must come after assistant.js.
const coreFiles = [
  'config.js', 'prompt.js', 'model.js', 'learn.js', 'translate.js', 'style.js', 'reply-prompt.js', 'reply-service.js',
  'fields.js', 'overlay.js', 'reply-card.js', 'reply-flow.js', 'selection.js',
  'assistant.js', 'reply.js', 'settings.js'
];
// The background worker makes the model and helper calls, so it carries the same
// modules the page would run itself, minus anything that touches the DOM.
const backgroundFiles = ['config.js', 'model.js', 'style.js', 'reply-prompt.js', 'reply-service.js'];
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
  out(`${target}/background.js`,
    backgroundFiles.map((f) => src(`core/${f}`)).join('\n') + '\n' + src('extension/background.js'));
  out(`${target}/config.js`, src('core/config.js'));
  out(`${target}/options.html`, src('extension/options.html'));
  out(`${target}/options.js`, src('extension/options-reply.js') + '\n' + src('extension/options.js'));
  out(`${target}/popup.html`, src('extension/popup.html'));
  out(`${target}/popup.js`, src('extension/popup.js'));
  writeIcons(target);
}


function writeZip(outFile, dir) {
  const entries = [];
  const walk = (cur, rel) => {
    for (const name of fs.readdirSync(cur).sort()) {
      const full = path.join(cur, name);
      const r = rel ? rel + '/' + name : name;
      if (fs.statSync(full).isDirectory()) walk(full, r);
      else entries.push({ name: r, data: fs.readFileSync(full) });
    }
  };
  walk(dir, '');
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const comp = zlib.deflateRawSync(e.data);
    const crc = crc32(e.data);
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(e.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);
    chunks.push(local, comp);
    const cd = Buffer.alloc(46 + nameBuf.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 8);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt16LE(0, 12);
    cd.writeUInt16LE(0, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(comp.length, 20);
    cd.writeUInt32LE(e.data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(offset, 42);
    nameBuf.copy(cd, 46);
    central.push(cd);
    offset += local.length + comp.length;
  }
  const centralBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  const target = path.join(root, outFile);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, Buffer.concat([...chunks, centralBuf, eocd]));
}

buildExtension('chromium', 'manifest.chromium.json');
buildExtension('firefox', 'manifest.firefox.json');
buildExtension('firefox-amo', 'manifest.firefox-amo.json');
writeZip('dist/wording-firefox.xpi', path.join(root, 'dist/firefox'));
writeZip('dist/wording-assistant-amo.zip', path.join(root, 'dist/firefox-amo'));
writeZip('dist/wording-assistant-chromium.zip', path.join(root, 'dist/chromium'));

out('wording.core.js', coreBundle);
out('wording.js', coreBundle + '\n' + bootstrap);
out('wording.webview.js', coreBundle + '\n' + bootstrap);
out('wording.user.js', [
  '// ==UserScript==',
  '// @name         Wording Assistant',
  '// @namespace    https://local/wording',
  '// @version      ' + VERSION,
  '// @description  Inline wording suggestions and context-aware replies in your own voice',
  '// @match        *://*/*',
  '// @grant        none',
  '// @run-at       document-idle',
  '// ==/UserScript==',
  '',
  coreBundle,
  bootstrap
].join('\n'));

console.log('Built dist/chromium, dist/firefox, dist/firefox-amo, XPIs, dist/wording.user.js, dist/wording.js, dist/wording.core.js');
