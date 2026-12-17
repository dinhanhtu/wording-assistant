import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { discoverProjects, filterProjects, autoDetectProjects } from '../companion/projects.mjs';
import { createReplyServer } from '../companion/reply-helper.mjs';

test('discoverProjects finds projects with em/spec markers and honors config file', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'reply-projects-'));
  try {
    const dev = path.join(base, 'Develop');
    fs.mkdirSync(path.join(dev, 'with-em', '.em-sdd'), { recursive: true });
    fs.mkdirSync(path.join(dev, 'with-specs', 'specs'), { recursive: true });
    fs.mkdirSync(path.join(dev, 'plain-dir'), { recursive: true });
    const extra = path.join(base, 'extra-project');
    fs.mkdirSync(path.join(extra, '.em-sdd'), { recursive: true });
    const cfgFile = path.join(base, 'projects.json');
    fs.writeFileSync(cfgFile, JSON.stringify([{ path: extra }]));

    const projects = discoverProjects({ developDir: dev, configFile: cfgFile });
    const ids = projects.map((p) => p.id);
    assert.ok(ids.includes('with-em'));
    assert.ok(ids.includes('with-specs'));
    assert.ok(ids.includes('extra-project'));
    assert.ok(!ids.includes('plain-dir'));
    assert.equal(projects.find((p) => p.id === 'with-em').indexed, true);
    assert.equal(projects.find((p) => p.id === 'with-specs').indexed, false);

    const filtered = filterProjects(projects, ['with-em', 'missing']);
    assert.deepEqual(filtered.map((p) => p.id), ['with-em']);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('reply-helper requires X-Reply-Token for foreign page origins', async () => {
  process.env.REPLY_HELPER_TOKEN = 'test-token-123';
  const server = createReplyServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const noToken = await fetch(base + '/healthz', { headers: { Origin: 'https://mail.example' } });
    assert.equal(noToken.status, 401);
    assert.equal(noToken.headers.get('access-control-allow-origin'), null);

    const withToken = await fetch(base + '/healthz', {
      headers: { Origin: 'https://mail.example', 'X-Reply-Token': 'test-token-123' }
    });
    assert.equal(withToken.status, 200);
    assert.equal(withToken.headers.get('access-control-allow-origin'), 'https://mail.example');

    const preflight = await fetch(base + '/generate', {
      method: 'OPTIONS',
      headers: { Origin: 'https://mail.example', 'Access-Control-Request-Headers': 'content-type,x-reply-token' }
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://mail.example');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await server.pool.closeAll();
    delete process.env.REPLY_HELPER_TOKEN;
  }
});

test('autoDetectProjects matches whole project ids only', () => {
  const projects = [{ id: 'acme-app' }, { id: 'em' }, { id: 'Hyprland' }];
  assert.deepEqual(autoDetectProjects(projects, 'Please fix acme-app checkout').map((p) => p.id), ['acme-app']);
  assert.deepEqual(autoDetectProjects(projects, 'Check the Hyprland config').map((p) => p.id), ['Hyprland']);
  assert.deepEqual(autoDetectProjects(projects, 'Ask em about it').map((p) => p.id), ['em']);
  assert.deepEqual(autoDetectProjects(projects, 'them and elsewhere'), []);
});

test('reply-helper serves healthz, projects and CORS preflight', async () => {
  const server = createReplyServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const health = await (await fetch(base + '/healthz')).json();
    assert.equal(health.ok, true);
    assert.equal(health.name, 'reply-helper');
    assert.equal(health.mcp.projectHub, 'em mcp --root <project>');

    const projectsRes = await fetch(base + '/projects', { headers: { Origin: 'chrome-extension://abc' } });
    assert.equal(projectsRes.headers.get('access-control-allow-origin'), 'chrome-extension://abc');
    const projects = await projectsRes.json();
    assert.ok(Array.isArray(projects.projects));

    const preflight = await fetch(base + '/context', {
      method: 'OPTIONS',
      headers: { Origin: 'moz-extension://xyz' }
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'moz-extension://xyz');

    const denied = await fetch(base + '/healthz', { headers: { Origin: 'https://evil.example' } });
    assert.equal(denied.headers.get('access-control-allow-origin'), null);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await server.pool.closeAll();
  }
});

test('reply-helper /context retrieves live Project Hub MCP context when em project exists', async (t) => {
  const emProject = path.join(os.homedir(), 'Develop', 'em');
  if (!fs.existsSync(path.join(emProject, 'specs'))) {
    t.skip('em project not present');
    return;
  }
  process.env.REPLY_PROJECTS_FILE = path.join(os.tmpdir(), 'nonexistent-reply-projects.json');
  const server = createReplyServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const res = await fetch(base + '/context', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'How does search_project work in the MCP server?',
        page: { title: 'test', url: 'https://example.invalid' },
        projectIds: ['em'],
        sources: { rag: true, tasks: false, behaviors: true, learnings: false, features: false, architecture: false, memory: false },
        maxSnippets: 5,
        maxContextChars: 4000
      })
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(data.snippets.length >= 1, 'expected snippets from em project');
    assert.ok(data.snippets.every((s) => s.id && s.sourceType && s.text));
    assert.ok(data.providers.includes('em:rag'));
    assert.ok(data.snippets.some((s) => /search_project|MCP/i.test(s.text)));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await server.pool.closeAll();
    delete process.env.REPLY_PROJECTS_FILE;
  }
});

test('retrieveContext finds the doc a ticket id names and hides not-found errors', async () => {
  const { retrieveContext } = await import('../companion/context.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'reply-docs-'));
  try {
    fs.mkdirSync(path.join(root, 'docs', 'input'), { recursive: true });
    const filler = 'Cảm ơn anh, link và tài liệu\n'.repeat(3);
    fs.writeFileSync(path.join(root, 'docs', 'ARCH.md'),
      `# AI Module Architecture --- SIT-96\n\n${filler}\n## 4. Libraries and tech stack\n\nMediaPipe pose, Gemini VLM for rubric scoring.\n`);
    for (let i = 0; i < 5; i++) {
      fs.writeFileSync(path.join(root, 'docs', 'input', `n${i}.md`), `# Note ${i}\n\n${filler}\nunrelated planning text\n`);
    }
    const project = { id: 'demo', name: 'demo', path: root };
    const notFound = async () => { throw new Error("Task with ID 'SIT-96' not found."); };
    const pool = { project: () => ({ callTool: notFound }), aiHub: () => ({ callTool: notFound }) };
    const out = await retrieveContext({
      text: 'Cảm ơn anh đã gửi link. Em xem lại SIT-96 về libraries hay VLMs nhé',
      projectIds: ['demo'],
      sources: { rag: true, tasks: true }
    }, [project], pool);
    const hit = out.snippets.find((s) => s.path === path.join('docs', 'ARCH.md'));
    assert.ok(hit, 'ARCH.md surfaced by its ticket id');
    assert.match(hit.text, /Gemini VLM/);
    assert.equal(out.snippets.some((s) => /n\d\.md/.test(s.path)), false, 'common words alone do not match');
    assert.deepEqual(out.errors.filter((e) => /not found/i.test(e.error)), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
