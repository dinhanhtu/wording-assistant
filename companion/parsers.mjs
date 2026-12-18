const STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'have', 'will', 'are', 'was', 'were',
  'you', 'your', 'our', 'can', 'could', 'would', 'should', 'please', 'about', 'into', 'what',
  'when', 'where', 'which', 'how', 'why', 'not', 'but', 'all', 'any', 'there', 'here', 'they',
  'them', 'then', 'than', 'been', 'being', 'has', 'had', 'does', 'did', 'doing', 'just', 'also'
]);

export function redactSecrets(input) {
  let s = String(input || '');
  const patterns = [
    [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED PRIVATE KEY]'],
    [/\b(Bearer)\s+[A-Za-z0-9._~+/=-]{12,}/g, '$1 [REDACTED]'],
    [/\bsk-[A-Za-z0-9_-]{10,}\b/g, '[REDACTED_API_KEY]'],
    [/\bgh[pousr]_[A-Za-z0-9]{12,}\b/g, '[REDACTED_TOKEN]'],
    [/\bAKIA[0-9A-Z]{12,}\b/g, '[REDACTED_AWS_KEY]'],
    [/\bxox[abpr]-[A-Za-z0-9-]{10,}\b/g, '[REDACTED_SLACK_TOKEN]'],
    [/\b(api[_-]?key|secret|password|passwd|token)\s*[:=]\s*["']?[^\s"']{6,}/gi, '$1=[REDACTED]']
  ];
  for (const [re, rep] of patterns) s = s.replace(re, rep);
  return s;
}

// End offsets of each sentence; a terminator only counts before whitespace so "v1.2" and "e.g.x" stay whole.
function sentenceEnds(text) {
  const ends = [];
  const re = /[.!?。！？]["')\]]*(?=\s|$)|\n/g;
  let m;
  while ((m = re.exec(text))) ends.push(m.index + m[0].length);
  if (!ends.length || ends[ends.length - 1] < text.trimEnd().length) ends.push(text.length);
  return ends;
}

export function countSentences(text) {
  return text.trim() ? sentenceEnds(text).length : 0;
}

// Cuts at a sentence end so retrieved context never stops mid-sentence. Only a first sentence longer than
// maxChars (a code block, a URL list) is cut at a word, since returning nothing would drop the snippet.
export function clipSentences(text, maxChars, maxSentences = Infinity) {
  const s = String(text || '');
  let cut = 0;
  let n = 0;
  for (const end of sentenceEnds(s)) {
    if (end > maxChars || n >= maxSentences) break;
    cut = end;
    n++;
  }
  if (cut === 0 && maxSentences > 0) {
    const head = s.slice(0, maxChars);
    return s.length <= maxChars ? head.trim() : head.replace(/\s+\S*$/, '').trim();
  }
  return s.slice(0, cut).trim();
}

export function cleanupText(text, maxLen = 1400) {
  return clipSentences(redactSecrets(String(text || ''))
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .trim(), maxLen);
}

export function queryTokens(text) {
  const tokens = String(text || '').toLowerCase().match(/[a-z0-9][a-z0-9._-]{2,}/g) || [];
  const out = [];
  for (const t of tokens) {
    if (STOPWORDS.has(t) || out.includes(t)) continue;
    out.push(t);
  }
  return out.slice(0, 24);
}

export function matchesAny(text, tokens) {
  if (!tokens.length) return true;
  const lower = String(text || '').toLowerCase();
  return tokens.some((t) => lower.includes(t));
}

export function makeSnippet(project, sourceType, title, text, extra = {}) {
  return {
    sourceType,
    projectId: project ? project.id : '',
    projectName: project ? (project.name || project.id) : '',
    title: String(title || sourceType).slice(0, 180),
    text: cleanupText(text),
    score: extra.score ?? 0.68,
    path: extra.path || '',
    ref: extra.ref || '',
    id: ''
  };
}

export function parseRagOutput(text, project) {
  const src = String(text || '');
  if (!src.trim() || /^No results found/i.test(src.trim())) return [];
  const header = /^\s*(\d+)\.\s+(.+?)\s+\(score:\s*([0-9.]+)\)\s*$/gm;
  const hits = [];
  let m;
  while ((m = header.exec(src)) !== null) {
    hits.push({ num: Number(m[1]), title: m[2].trim(), score: Number(m[3]), start: m.index, bodyStart: header.lastIndex });
  }
  if (!hits.length) return [makeSnippet(project, 'rag', 'Documentation match', src, { score: 0.6 })];
  return hits.slice(0, 8).map((h, i) => {
    const end = i + 1 < hits.length ? hits[i + 1].start : src.length;
    const body = src.slice(h.bodyStart, end).replace(/^\n+/, '').trim();
    const path = h.title.replace(/:\d+(?:-\d+)?$/, '');
    return makeSnippet(project, 'rag', h.title, body || h.title, {
      score: h.score || 0.7,
      path,
      ref: h.title
    });
  });
}

export function parseBehaviorsOutput(text, project) {
  const src = String(text || '');
  if (!src.trim() || /^No behaviors found/i.test(src.trim())) return [];
  const header = /^\*\*([^*]+)\*\*\s*(.*)$/gm;
  const hits = [];
  let m;
  while ((m = header.exec(src)) !== null) {
    hits.push({ id: m[1].trim(), rest: m[2].trim(), start: m.index, bodyStart: header.lastIndex });
  }
  if (!hits.length) return [makeSnippet(project, 'behavior', 'Behavior note', src, { score: 0.66 })];
  return hits.slice(0, 6).map((h, i) => {
    const end = i + 1 < hits.length ? hits[i + 1].start : src.length;
    const body = src.slice(h.bodyStart, end).trim();
    return makeSnippet(project, 'behavior', `${h.id} ${h.rest}`.trim(), `${h.id}: ${h.rest}\n${body}`, {
      score: 0.72,
      ref: h.id
    });
  });
}

export function parseLearningsOutput(text, project) {
  const src = String(text || '');
  if (!src.trim() || /No learnings found/i.test(src.trim())) return [];
  const lines = src.split('\n').map((l) => l.trim()).filter((l) => /^-\s+/.test(l));
  if (!lines.length) return [makeSnippet(project, 'learning', 'Learning context', src, { score: 0.63 })];
  return lines.slice(0, 6).map((line) => {
    const titleMatch = line.match(/^-\s+(#\d+|\S+)/);
    return makeSnippet(project, 'learning', titleMatch ? `Learning ${titleMatch[1]}` : 'Learning', line, {
      score: 0.64
    });
  });
}

export function parseTasksOutput(text, project, tokens) {
  const src = String(text || '');
  const lines = src.split('\n').map((l) => l.trim()).filter(Boolean);
  const matches = [];
  for (const line of lines) {
    const m = line.match(/^\[([A-Z _-]+)\]\s*([A-Za-z0-9][A-Za-z0-9_.-]+):\s*(.*)$/);
    if (!m) continue;
    if (!matchesAny(m[2] + ' ' + m[3], tokens)) continue;
    matches.push({ status: m[1].trim(), id: m[2], text: m[3] });
  }
  return matches.slice(0, 5).map((t) => makeSnippet(project, 'task', t.id, `[${t.status}] ${t.id}: ${t.text}`, {
    score: 0.74,
    ref: t.id
  }));
}

export function parseFeaturesOutput(text, project, tokens) {
  const src = String(text || '');
  const rows = [];
  for (const line of src.split('\n')) {
    if (!/^\|/.test(line.trim())) continue;
    const cols = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cols.length < 3 || /^-+$/.test(cols[0]) || /^slug$/i.test(cols[0])) continue;
    const rowText = cols.join(' ');
    if (!matchesAny(rowText, tokens)) continue;
    rows.push({ slug: cols[0], rest: cols.slice(1).join(' · ') });
  }
  return rows.slice(0, 5).map((r) => makeSnippet(project, 'feature', r.slug, `${r.slug}: ${r.rest}`, {
    score: 0.62,
    ref: r.slug
  }));
}

export function parseArchitectureOutput(text, project, tokens) {
  const src = String(text || '');
  let data;
  try { data = JSON.parse(src); } catch { return src.trim() ? [makeSnippet(project, 'architecture', 'Architecture', src.slice(0, 1000), { score: 0.6 })] : []; }
  const nodes = Array.isArray(data && data.nodes) ? data.nodes : [];
  const picked = nodes
    .filter((n) => matchesAny([n.label, n.description, n.id, n.type].filter(Boolean).join(' '), tokens))
    .slice(0, 5);
  if (!picked.length) return [];
  return picked.map((n) => makeSnippet(
    project,
    'architecture',
    `${n.label || n.id} (${n.type || 'node'})`,
    `${n.label || n.id}: ${n.description || ''}`,
    { score: 0.66, ref: n.id || '' }
  ));
}

export function parseMemoryOutput(text, tokens) {
  const raw = String(text || '').trim();
  if (!raw) return [];
  let data;
  try { data = JSON.parse(raw); } catch { data = null; }
  let items = [];
  if (data && Array.isArray(data.semantic)) items = data.semantic;
  else if (Array.isArray(data)) items = data;
  else if (data && typeof data === 'object') items = [data];
  if (!items.length) {
    return raw.split('\n').map((l) => l.trim()).filter((l) => l.length > 12).slice(0, 5).map((line) =>
      makeSnippet(null, 'memory', 'ai-hub memory', line, { score: 0.6 })
    );
  }
  return items.slice(0, 6).map((item, i) => {
    const text = item.text || item.content || item.memory || '';
    if (!text) return null;
    const meta = item.metadata || {};
    const proj = meta.project || item.project || '';
    const type = item.type || meta.type || 'memory';
    const title = [proj, type].filter(Boolean).join(' · ') || 'ai-hub memory';
    const snip = makeSnippet(
      proj ? { id: proj, name: proj } : null,
      'memory',
      title,
      text,
      { score: 0.70, ref: item.id || '' }
    );
    if (item.timestamp) snip.ref = [snip.ref, String(item.timestamp).slice(0, 10)].filter(Boolean).join(' · ');
    if (Array.isArray(tokens) && tokens.length && !matchesAny(snip.title + ' ' + snip.text, tokens)) return null;
    return snip;
  }).filter(Boolean).slice(0, 5);
}
