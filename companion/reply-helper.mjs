#!/usr/bin/env node
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { discoverProjects, resolveSelectedProjects } from './projects.mjs';
import { McpPool } from './mcp-client.mjs';
import { retrieveContext } from './context.mjs';
import { handleComplete, handleGenerate } from './generate.mjs';
import { proxyOAuth } from './oauth-proxy.mjs';
import { accessVerifierFromEnv } from './access-jwt.mjs';

const HOST = process.env.REPLY_HELPER_HOST || '127.0.0.1';
const PORT = Number(process.env.REPLY_HELPER_PORT || 9322);
const OAUTH_HELPER_URL = (process.env.REPLY_OAUTH_HELPER_URL || 'http://127.0.0.1:9321').replace(/\/+$/, '');
const EXTRA_ORIGINS = (process.env.REPLY_HELPER_ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
const TOKEN_FILE = process.env.REPLY_HELPER_TOKEN_FILE || path.join(os.homedir(), '.config', 'reply-assistant', 'token');
// Optional: a Cloudflare Access login (REPLY_ACCESS_TEAM + REPLY_ACCESS_AUD) is accepted in place of the token.
const verifyAccess = accessVerifierFromEnv();

function loadToken() {
  if (process.env.REPLY_HELPER_TOKEN) return process.env.REPLY_HELPER_TOKEN.trim();
  try { return fs.readFileSync(TOKEN_FILE, 'utf8').trim(); } catch { return ''; }
}

function originAllowed(origin) {
  if (!origin) return true;
  if (/^(chrome-extension|moz-extension):\/\//.test(origin)) return true;
  if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return true;
  return EXTRA_ORIGINS.includes(origin);
}

function setCors(res, origin) {
  if (origin && (res._authViaToken || originAllowed(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Headers', 'content-type, authorization, x-reply-token');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
}

function sendJson(res, status, obj, origin) {
  setCors(res, origin);
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 1024 * 1024) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function createReplyServer(verifyAccessJwt = verifyAccess) {
  const pool = new McpPool();
  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin || '';
    // Tailscale serve (or any reverse proxy) hands tailnet peers to us from loopback; a request that carries
    // forwarding headers is not local even without an Origin, so it needs the token like any foreign page.
    const proxied = !!(req.headers['x-forwarded-for'] || req.headers['tailscale-user-login']);
    const trusted = !proxied && originAllowed(origin);
    const token = loadToken();
    if (req.method === 'OPTIONS') {
      const wantsToken = /x-reply-token/i.test(req.headers['access-control-request-headers'] || '');
      if (!trusted && !(token && wantsToken)) {
        res.writeHead(403);
        res.end();
        return;
      }
      if (!trusted) res._authViaToken = true;
      setCors(res, origin);
      res.writeHead(204);
      res.end();
      return;
    }
    if (!trusted) {
      const tokenOk = !!token && req.headers['x-reply-token'] === token;
      const accessOk = !tokenOk && !!verifyAccessJwt && await verifyAccessJwt(req.headers['cf-access-jwt-assertion']);
      if (!tokenOk && !accessOk) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized: missing or invalid X-Reply-Token' }));
        return;
      }
      res._authViaToken = true;
    }
    if (req.method === 'GET' && req.url === '/healthz') {
      const projects = discoverProjects();
      sendJson(res, 200, {
        ok: true,
        name: 'reply-helper',
        version: '0.1.0',
        helperUrl: `http://${HOST}:${PORT}`,
        oauthHelperUrl: OAUTH_HELPER_URL,
        projects: projects.length,
        tokenAuth: !!token,
        mcp: { projectHub: 'em mcp --root <project>', aiHub: 'ai-hub-server --mcp' }
      }, origin);
      return;
    }
    if (req.method === 'GET' && req.url.startsWith('/projects')) {
      sendJson(res, 200, { projects: discoverProjects() }, origin);
      return;
    }
    if (req.method === 'POST' && req.url === '/complete') {
      try {
        sendJson(res, 200, await handleComplete(JSON.parse((await readBody(req)) || '{}')), origin);
      } catch (err) {
        sendJson(res, 400, { error: String((err && err.message) || err) }, origin);
      }
      return;
    }
    if (req.method === 'POST' && (req.url === '/context' || req.url === '/generate')) {
      try {
        const body = JSON.parse((await readBody(req)) || '{}');
        const all = discoverProjects();
        if (req.url === '/generate') {
          const result = await handleGenerate(body, all, pool);
          sendJson(res, 200, result, origin);
          return;
        }
        const hay = [body.text || '', (body.page && body.page.title) || '', (body.page && body.page.url) || ''].join(' ');
        const selected = resolveSelectedProjects(all, body.projectIds, body.autoProjects, hay);
        const result = await retrieveContext(Object.assign({}, body, { projectIds: selected.map((p) => p.id) }), all, pool);
        sendJson(res, 200, {
          snippets: result.snippets,
          errors: result.errors,
          providers: result.providers,
          projectIds: result.projectIds,
          projects: selected.map((p) => ({ id: p.id, name: p.name, path: p.path, indexed: p.indexed }))
        }, origin);
      } catch (err) {
        sendJson(res, 500, { error: String((err && err.message) || err) }, origin);
      }
      return;
    }
    if (req.method === 'GET' && req.url === '/config') {
      await proxyOAuth(req, res, OAUTH_HELPER_URL, '', (r) => setCors(r, origin));
      return;
    }
    if (req.url.startsWith('/providers') || req.url.startsWith('/models') ||
        req.url === '/login' || req.url.startsWith('/login/')) {
      let rawBody = '';
      try { rawBody = await readBody(req); } catch (err) {
        sendJson(res, 400, { error: String(err.message || err) }, origin);
        return;
      }
      await proxyOAuth(req, res, OAUTH_HELPER_URL, rawBody, (r) => setCors(r, origin));
      return;
    }
    sendJson(res, 404, { error: 'not found' }, origin);
  });
  server.pool = pool;
  return server;
}

async function main() {
  const server = createReplyServer();
  server.listen(PORT, HOST, () => {
    console.log(`reply-helper listening on http://${HOST}:${PORT}`);
    console.log(`MCP: em mcp (project hub), ai-hub-server --mcp; OAuth helper: ${OAUTH_HELPER_URL}`);
  });
  const shutdown = async () => {
    console.log('reply-helper shutting down');
    server.close();
    await server.pool.closeAll();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('reply-helper failed:', err);
    process.exit(1);
  });
}
