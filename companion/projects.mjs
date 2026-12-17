import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const HOME = os.homedir();

function hasProjectMarker(dir) {
  return fs.existsSync(path.join(dir, '.em-sdd')) ||
    fs.existsSync(path.join(dir, 'specs')) ||
    fs.existsSync(path.join(dir, 'docs', 'input'));
}

function projectEntry(dir, rootLabel) {
  const name = path.basename(dir);
  return {
    id: name,
    name,
    path: dir,
    indexed: fs.existsSync(path.join(dir, '.em-sdd')),
    root: rootLabel || path.dirname(dir)
  };
}

export function discoverProjects(options = {}) {
  const developDir = options.developDir || process.env.REPLY_DEVELOP_DIR || path.join(HOME, 'Develop');
  const configFile = options.configFile || process.env.REPLY_PROJECTS_FILE ||
    path.join(HOME, '.config', 'reply-assistant', 'projects.json');
  const byPath = new Map();
  const add = (dir, rootLabel) => {
    try {
      const real = fs.realpathSync(dir);
      if (!fs.statSync(real).isDirectory()) return;
      if (!hasProjectMarker(real)) return;
      if (!byPath.has(real)) byPath.set(real, projectEntry(real, rootLabel));
    } catch {}
  };

  if (fs.existsSync(configFile)) {
    try {
      const raw = JSON.parse(fs.readFileSync(configFile, 'utf8'));
      const list = Array.isArray(raw) ? raw : (raw.projects || []);
      for (const item of list) {
        const p = typeof item === 'string' ? item : item.path;
        if (p) add(p.startsWith('~') ? path.join(HOME, p.slice(1)) : path.resolve(p), 'config');
      }
    } catch {}
  }

  const emProjectsFile = path.join(HOME, '.config', 'em', 'projects');
  if (fs.existsSync(emProjectsFile)) {
    try {
      for (const line of fs.readFileSync(emProjectsFile, 'utf8').split('\n')) {
        const p = line.trim();
        if (p) add(p);
      }
    } catch {}
  }

  if (fs.existsSync(developDir)) {
    let names = [];
    try { names = fs.readdirSync(developDir); } catch {}
    for (const name of names.sort()) {
      if (name.startsWith('.')) continue;
      const dir = path.join(developDir, name);
      try {
        if (!fs.statSync(dir).isDirectory()) continue;
      } catch { continue; }
      add(dir);
    }
  }

  return Array.from(byPath.values()).sort((a, b) => a.name.localeCompare(b.name));
}

export function autoDetectProjects(projects, text) {
  const lower = String(text || '').toLowerCase();
  if (!lower) return [];
  const matches = [];
  for (const p of projects) {
    const id = String(p.id || '').toLowerCase();
    if (id.length < 2) continue;
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(lower)) matches.push(p);
  }
  return matches.slice(0, 2);
}

export function filterProjects(projects, ids) {
  if (!Array.isArray(ids) || !ids.length) return [];
  const wanted = new Set(ids.map((id) => String(id)));
  return projects.filter((p) => wanted.has(p.id));
}

export function resolveSelectedProjects(projects, projectIds, autoProjects, hay) {
  const selected = filterProjects(projects, projectIds || []);
  if (selected.length || autoProjects === false) return selected;
  return autoDetectProjects(projects, hay);
}
