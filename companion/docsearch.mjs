import fs from 'node:fs/promises';
import path from 'node:path';
import { makeSnippet } from './parsers.mjs';

// The em RAG store is embedding-only (384-d), so a ticket id or an acronym like
// "VLM" in a long reply barely moves its ranking. This lexical pass reads the
// project's markdown directly and ranks by rare words, ticket ids first.
const MAX_FILES = 600;
const MAX_BYTES = 400 * 1024;
const WINDOW = 1300;
const SKIP = new Set(['node_modules', '.git', 'dist', 'target', 'build']);

async function listMarkdown(root) {
  const out = [];
  const walk = async (dir, depth) => {
    if (out.length >= MAX_FILES || depth > 5) return;
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (out.length >= MAX_FILES) return;
      if (SKIP.has(e.name) || e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) await walk(full, depth + 1);
      else if (/\.md$/i.test(e.name)) out.push(full);
    }
  };
  await walk(path.join(root, 'docs'), 0);
  try {
    for (const e of await fs.readdir(root, { withFileTypes: true })) {
      if (e.isFile() && /\.md$/i.test(e.name)) out.push(path.join(root, e.name));
    }
  } catch { /* project root unreadable: docs only */ }
  return out;
}

// "VLMs" in a reply must find "VLM" in a doc and "libraries" must find "library".
const reCache = new Map();
function termRe(term) {
  let re = reCache.get(term);
  if (!re) {
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    let core = `${esc(term)}s?`;
    if (/ies$/.test(term) || /[^aeiou]y$/.test(term)) core = `${esc(term.replace(/(?:ies|y)$/, ''))}(?:y|ies)`;
    else if (/[^s]s$/.test(term)) core = `${esc(term.slice(0, -1))}s?`;
    re = new RegExp(`(?<![a-z0-9])${core}(?![a-z0-9])`, 'g');
    reCache.set(term, re);
  }
  return re;
}

function countWord(lower, term) {
  return (lower.match(termRe(term)) || []).length;
}

// Densest WINDOW-char stretch of the file, cut on line boundaries.
function bestWindow(text, lower, terms) {
  const lines = text.split('\n');
  const lowerLines = lower.split('\n');
  const hits = lowerLines.map((l) => terms.reduce((n, t) => n + (countWord(l, t) > 0 ? 1 : 0), 0));
  let best = { score: -1, from: 0, to: 0 };
  for (let from = 0; from < lines.length; from++) {
    if (!hits[from]) continue; // open the quote on a relevant line, not mid-preamble
    let size = 0;
    let score = 0;
    let to = from;
    while (to < lines.length && size < WINDOW) {
      size += lines[to].length + 1;
      score += hits[to];
      to++;
    }
    if (score > best.score) best = { score, from, to };
  }
  return { text: lines.slice(best.from, best.to).join('\n'), from: best.from + 1, to: best.to };
}

export async function searchDocs(project, ids, tokens, limit = 2) {
  const idTerms = ids.map((i) => i.toLowerCase());
  const terms = Array.from(new Set([...idTerms, ...tokens]));
  if (!project || !project.path || !terms.length) return [];
  const files = await listMarkdown(project.path);
  const docs = [];
  for (const file of files) {
    let text;
    try {
      const stat = await fs.stat(file);
      if (stat.size > MAX_BYTES) continue;
      text = await fs.readFile(file, 'utf8');
    } catch { continue; }
    docs.push({ file, text, lower: text.toLowerCase() });
  }
  if (!docs.length) return [];
  // Words found in most files (a name, "link") say nothing about which file matters.
  const df = new Map(terms.map((t) => [t, docs.filter((d) => countWord(d.lower, t) > 0).length]));
  const useful = terms.filter((t) => idTerms.includes(t) ? df.get(t) > 0 : df.get(t) > 0 && df.get(t) <= docs.length * 0.4);
  if (!useful.length) return [];

  const ranked = [];
  for (const d of docs) {
    let score = 0;
    let distinct = 0;
    let hasId = false;
    for (const t of useful) {
      const n = countWord(d.lower, t);
      if (!n) continue;
      distinct++;
      const isId = idTerms.includes(t);
      hasId = hasId || isId;
      score += (isId ? 3 : 1) * Math.log(1 + docs.length / df.get(t)) * (1 + Math.log(n));
    }
    if (hasId || distinct >= 2) ranked.push({ d, score, hasId });
  }
  ranked.sort((a, b) => b.score - a.score);
  return ranked.slice(0, limit).map(({ d, hasId }) => {
    // The id picked the file; the other words pick the section worth quoting.
    const body = useful.filter((t) => !idTerms.includes(t));
    const win = bestWindow(d.text, d.lower, body.length ? body : useful);
    const rel = path.relative(project.path, d.file);
    const title = `${rel}:${win.from}-${win.to}`;
    return makeSnippet(project, 'rag', title, win.text, { score: hasId ? 0.82 : 0.72, path: rel, ref: title });
  });
}
