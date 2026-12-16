#!/usr/bin/env node
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const HOME = os.homedir();
const OMP_BIN = process.env.WORDING_OMP_BIN || path.join(HOME, '.bun/bin/omp');
const HELPER_HOST = process.env.WORDING_HELPER_HOST || '127.0.0.1';
const HELPER_PORT = Number(process.env.WORDING_HELPER_PORT || 9321);
const BROKER_PORT = Number(process.env.WORDING_BROKER_PORT || 9000);
const GATEWAY_PORT = Number(process.env.WORDING_GATEWAY_PORT || 9001);
const BROKER_URL = `http://127.0.0.1:${BROKER_PORT}`;
const GATEWAY_URL = `http://127.0.0.1:${GATEWAY_PORT}`;
const TOKEN_PATH = path.join(HOME, '.omp/auth-gateway.token');
const PROVIDERS = [
  { id: 'alibaba-token-plan', label: 'Alibaba (QwenCloud Token Plan)' },
  { id: 'anthropic', label: 'Claude (Anthropic)' },
  { id: 'google-ai-ultra', label: 'Gemini (Google AI Ultra)' }
];
const BASE_ENV = Object.assign({}, process.env, {
  PATH: [
    path.join(HOME, '.bun/bin'),
    '/run/current-system/sw/bin',
    '/usr/bin',
    '/bin',
    process.env.PATH || ''
  ].join(':')
});

let brokerProc = null;
let gatewayProc = null;
let shuttingDown = false;
const log = (...args) => console.log(new Date().toISOString(), ...args);

function cleanAnsi(s) {
  return String(s).replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\r/g, '');
}

function waitPort(port, timeoutMs = 8000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const sock = net.connect({ host: '127.0.0.1', port });
      sock.setTimeout(500);
      sock.once('connect', () => { sock.destroy(); resolve(); });
      const retry = () => {
        sock.destroy();
        if (Date.now() - started > timeoutMs) reject(new Error(`port ${port} not ready`));
        else setTimeout(attempt, 150);
      };
      sock.once('error', retry);
      sock.once('timeout', retry);
    };
    attempt();
  });
}

function forwardOutput(proc, name) {
  const onData = (chunk) => {
    const text = cleanAnsi(chunk.toString()).trim();
    if (text) log(`[${name}]`, text.split('\n').slice(-4).join(' | ').slice(0, 400));
  };
  proc.stdout.on('data', onData);
  proc.stderr.on('data', onData);
}

async function startBroker() {
  if (brokerProc && !brokerProc.killed) return;
  brokerProc = spawn(OMP_BIN, ['auth-broker', 'serve', `--bind=127.0.0.1:${BROKER_PORT}`], {
    env: BASE_ENV,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  forwardOutput(brokerProc, 'broker');
  brokerProc.on('exit', (code) => {
    log('[broker] exited', code);
    brokerProc = null;
    if (!shuttingDown) setTimeout(() => startAll(), 1200);
  });
}

async function startGateway() {
  if (gatewayProc && !gatewayProc.killed) return;
  gatewayProc = spawn(OMP_BIN, ['auth-gateway', 'serve', `--bind=127.0.0.1:${GATEWAY_PORT}`], {
    env: Object.assign({}, BASE_ENV, { OMP_AUTH_BROKER_URL: BROKER_URL }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  forwardOutput(gatewayProc, 'gateway');
  gatewayProc.on('exit', (code) => {
    log('[gateway] exited', code);
    gatewayProc = null;
    if (!shuttingDown) setTimeout(() => startAll(), 1200);
  });
}

async function startAll() {
  if (shuttingDown) return;
  try {
    if (!brokerProc) {
      await startBroker();
      await waitPort(BROKER_PORT, 8000);
    }
    if (!gatewayProc) {
      await startGateway();
      await waitPort(GATEWAY_PORT, 8000);
    }
  } catch (err) {
    log('startAll failed', String(err && err.message || err));
    if (!shuttingDown) setTimeout(() => startAll(), 1500);
  }
}

async function stopChild(proc) {
  if (!proc || proc.killed) return;
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try { proc.kill('SIGKILL'); } catch (e) {}
      resolve();
    }, 3000);
    proc.once('exit', () => { clearTimeout(timer); resolve(); });
    try { proc.kill('SIGTERM'); } catch (e) { clearTimeout(timer); resolve(); }
  });
}

async function restartServices() {
  await stopChild(gatewayProc);
  await stopChild(brokerProc);
  gatewayProc = null;
  brokerProc = null;
  await startAll();
}

function gatewayToken() {
  try {
    const token = fs.readFileSync(TOKEN_PATH, 'utf8').trim();
    if (token) return token;
  } catch (e) {}
  try {
    const res = spawnSync(OMP_BIN, ['auth-gateway', 'token'], {
      env: Object.assign({}, BASE_ENV, { OMP_AUTH_BROKER_URL: BROKER_URL }),
      encoding: 'utf8',
      timeout: 5000
    });
    if (res.status === 0) return String(res.stdout || '').trim();
  } catch (e) {}
  return '';
}

function providerStatus(provider) {
  try {
    const res = spawnSync(OMP_BIN, ['token', provider], {
      env: BASE_ENV,
      encoding: 'utf8',
      timeout: 6000
    });
    return res.status === 0 && String(res.stdout || '').trim().length > 0;
  } catch (e) {
    return false;
  }
}

let statusCache = { at: 0, providers: null };
function providersWithStatus(force) {
  if (!force && statusCache.providers && Date.now() - statusCache.at < 12000) {
    return statusCache.providers;
  }
  const list = PROVIDERS.map((p) => Object.assign({}, p, { loggedIn: providerStatus(p.id) }));
  statusCache = { at: Date.now(), providers: list };
  return list;
}

async function fetchGatewayModels() {
  const token = gatewayToken();
  const res = await fetch(`${GATEWAY_URL}/v1/models`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  });
  if (!res.ok) throw new Error(`gateway /v1/models returned ${res.status}`);
  return res.json();
}

// ── Login session management ────────────────────────────────────────────────
let loginSession = null;
let loginSeq = 0;

function stopLogin(session) {
  if (!session) return;
  clearTimeout(session.timer);
  if (session.proc && !session.proc.killed) {
    try { session.proc.kill('SIGTERM'); } catch (e) {}
  }
}

function startLogin(provider) {
  if (!PROVIDERS.some((p) => p.id === provider)) {
    throw new Error('Unknown provider: ' + provider);
  }
  if (loginSession) stopLogin(loginSession);
  const session = {
    id: 'login-' + (++loginSeq),
    provider: provider,
    running: true,
    done: false,
    status: 'running',
    url: '',
    prompt: '',
    instructions: '',
    error: '',
    output: [],
    proc: null,
    timer: null
  };
  const proc = spawn(OMP_BIN, ['auth-broker', 'login', provider], {
    env: BASE_ENV,
    stdio: ['pipe', 'pipe', 'pipe']
  });
  session.proc = proc;
  let buf = '';
  session.clearBuf = () => { buf = ''; };
  const handleLines = (text) => {
    buf += text;
    const lines = buf.split(/\r?\n/);
    buf = lines.pop();
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      session.output.push(line);
      if (session.output.length > 80) session.output.shift();
      const urlMatch = line.match(/https?:\/\/[^\s]+/);
      if (urlMatch) session.url = urlMatch[0];
      else if (/^(Subscribe|Copy|Paste|Optional|Open |Select )/i.test(line) && line.length > 12) {
        if (!session.instructions) session.instructions = line;
      }
    }
    const partial = buf.trim();
    if (partial) {
      const urlMatch = partial.match(/https?:\/\/[^\s]+/);
      if (urlMatch && /^https?:\/\//.test(partial)) session.url = urlMatch[0];
      else if (partial.length > 3) session.prompt = partial;
    }
  };
  proc.stdout.on('data', (chunk) => handleLines(cleanAnsi(chunk.toString())));
  proc.stderr.on('data', (chunk) => {
    const text = cleanAnsi(chunk.toString()).trim();
    if (text) {
      session.output.push(text);
      if (session.output.length > 80) session.output.shift();
    }
  });
  proc.on('error', (err) => {
    session.running = false;
    session.done = true;
    session.status = 'error';
    session.error = String(err && err.message || err);
  });
  proc.on('exit', async (code, signal) => {
    clearTimeout(session.timer);
    session.running = false;
    session.done = true;
    session.prompt = '';
    if (session.status === 'cancelled') {
      session.error = '';
    } else if (code === 0) {
      session.status = 'done';
      statusCache = { at: 0, providers: null };
      try { await restartServices(); } catch (e) {}
    } else {
      session.status = 'error';
      session.error = session.output.slice(-4).join(' | ') ||
        ('login exited with code ' + code + (signal ? ' (' + signal + ')' : ''));
    }
  });
  session.timer = setTimeout(() => {
    if (!session.done) {
      session.status = 'error';
      session.error = 'login timed out';
      stopLogin(session);
      session.running = false;
      session.done = true;
    }
  }, 10 * 60 * 1000);
  loginSession = session;
  return session;
}

function publicSession(session) {
  if (!session) return null;
  return {
    id: session.id,
    provider: session.provider,
    running: session.running,
    done: session.done,
    status: session.status,
    url: session.url,
    prompt: session.prompt,
    instructions: session.instructions,
    error: session.error
  };
}

function json(res, status, body, req) {
  const origin = (req && req.headers.origin) || '';
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Vary', 'Origin');
  if (/^(chrome-extension|moz-extension):\/\//.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'content-type');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  }
  res.writeHead(status);
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 100000) req.destroy();
    });
    req.on('end', () => {
      try { resolve(data ? JSON.parse(data) : {}); } catch (e) { resolve({}); }
    });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${HELPER_HOST}:${HELPER_PORT}`);
  const pathname = url.pathname;
  try {
    if (req.method === 'OPTIONS') {
      const origin = req.headers.origin || '';
      res.setHeader('Vary', 'Origin');
      if (/^(chrome-extension|moz-extension):\/\//.test(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Headers', 'content-type');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      }
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === 'GET' && pathname === '/healthz') {
      return json(res, 200, { ok: true, gatewayUrl: GATEWAY_URL + '/v1', helperUrl: `http://${HELPER_HOST}:${HELPER_PORT}` }, req);
    }
    if (req.method === 'GET' && pathname === '/config') {
      const providers = providersWithStatus(true);
      return json(res, 200, {
        gatewayUrl: GATEWAY_URL + '/v1',
        gatewayToken: gatewayToken(),
        helperUrl: `http://${HELPER_HOST}:${HELPER_PORT}`,
        providers: providers
      }, req);
    }
    if (req.method === 'GET' && pathname === '/providers') {
      return json(res, 200, { providers: providersWithStatus(!!url.searchParams.get('refresh')) }, req);
    }
    if (req.method === 'GET' && pathname === '/models') {
      try {
        const models = await fetchGatewayModels();
        return json(res, 200, models, req);
      } catch (err) {
        return json(res, 502, { error: String(err && err.message || err) }, req);
      }
    }
    if (req.method === 'POST' && pathname === '/login') {
      const body = await readBody(req);
      const provider = String(body.provider || '');
      try {
        const session = startLogin(provider);
        return json(res, 200, publicSession(session), req);
      } catch (err) {
        return json(res, 400, { error: String(err && err.message || err) }, req);
      }
    }
    const loginMatch = pathname.match(/^\/login\/([^/]+)(\/input|\/cancel)?$/);
    if (loginMatch) {
      const session = loginSession && loginSession.id === loginMatch[1] ? loginSession : null;
      if (!session) return json(res, 404, { error: 'Unknown login session' }, req);
      if (req.method === 'POST' && loginMatch[2] === '/input') {
        const body = await readBody(req);
        if (session.running && session.proc && session.proc.stdin.writable) {
          session.prompt = '';
          session.proc.stdin.write(String(body.text == null ? '' : body.text) + '\n');
          bufReset(session);
        }
        return json(res, 200, publicSession(session), req);
      }
      if (req.method === 'POST' && loginMatch[2] === '/cancel') {
        session.status = 'cancelled';
        stopLogin(session);
        session.running = false;
        session.done = true;
        return json(res, 200, publicSession(session), req);
      }
      if (req.method === 'GET' && !loginMatch[2]) {
        return json(res, 200, publicSession(session), req);
      }
    }
    return json(res, 404, { error: 'No route: ' + req.method + ' ' + pathname }, req);
  } catch (err) {
    return json(res, 500, { error: String(err && err.message || err) }, req);
  }
});

function bufReset(session) {
  // prompt text sits in the stdout partial-line buffer; clear it after input
  // so the same prompt is not reported again until the next prompt arrives.
  if (session.clearBuf) session.clearBuf();
}

server.listen(HELPER_PORT, HELPER_HOST, () => {
  log('wording oauth helper listening', `http://${HELPER_HOST}:${HELPER_PORT}`);
  startAll().catch((err) => log('startup error', String(err)));
});

async function shutdown() {
  shuttingDown = true;
  if (loginSession) stopLogin(loginSession);
  await Promise.all([stopChild(gatewayProc), stopChild(brokerProc)]);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
