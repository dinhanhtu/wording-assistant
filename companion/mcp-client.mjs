import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export class McpClient {
  constructor(name, command, args, env = {}, options = {}) {
    this.name = name;
    this.command = command;
    this.args = args;
    this.env = env;
    this.timeoutMs = options.timeoutMs || 12000;
    this.proc = null;
    this.buffer = '';
    this.nextId = 1;
    this.pending = new Map();
    this.initialized = null;
    this.stderr = '';
  }

  start() {
    if (this.initialized) return this.initialized;
    this.proc = spawn(this.command, this.args, {
      env: { ...process.env, ...this.env },
      stdio: ['pipe', 'pipe', 'pipe']
    });
    this.proc.stderr.on('data', (d) => {
      this.stderr = (this.stderr + d.toString()).slice(-2000);
    });
    this.proc.stdout.on('data', (d) => this._onData(d));
    this.proc.on('error', (err) => this._failAll(err));
    this.proc.on('exit', (code, signal) => {
      this._failAll(new Error(`${this.name} exited (${code ?? signal})`));
      this.proc = null;
      this.initialized = null;
    });
    this.initialized = this._request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'reply-helper', version: '0.1.0' }
    }, this.timeoutMs).then(() => {
      this._notify('notifications/initialized', {});
    }).catch((err) => {
      this.initialized = null;
      throw err;
    });
    return this.initialized;
  }

  _onData(chunk) {
    this.buffer += chunk.toString();
    let idx;
    while ((idx = this.buffer.indexOf('\n')) !== -1) {
      const line = this.buffer.slice(0, idx).trim();
      this.buffer = this.buffer.slice(idx + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const entry = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) entry.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else entry.resolve(msg.result);
      }
    }
  }

  _failAll(err) {
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      this.pending.delete(id);
      entry.reject(err);
    }
  }

  _write(payload) {
    if (!this.proc || !this.proc.stdin.writable) throw new Error(`${this.name} is not running`);
    this.proc.stdin.write(JSON.stringify(payload) + '\n');
  }

  _notify(method, params) {
    this._write({ jsonrpc: '2.0', method, params: params || {} });
  }

  _request(method, params, timeoutMs) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${this.name} ${method} timed out`));
      }, timeoutMs || this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this._write({ jsonrpc: '2.0', id, method, params: params || {} });
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  async callTool(name, args = {}, timeoutMs) {
    await this.start();
    const result = await this._request('tools/call', { name, arguments: args }, timeoutMs || this.timeoutMs);
    const text = (result.content || [])
      .filter((part) => part && part.type === 'text')
      .map((part) => part.text || '')
      .join('\n');
    if (result.isError) throw new Error(text.slice(0, 400) || `${name} failed`);
    return text;
  }

  async stop() {
    const proc = this.proc;
    this.proc = null;
    this.initialized = null;
    this._failAll(new Error(`${this.name} stopped`));
    if (!proc) return;
    await new Promise((resolve) => {
      const timer = setTimeout(() => { try { proc.kill('SIGKILL'); } catch {} resolve(); }, 1500);
      proc.once('exit', () => { clearTimeout(timer); resolve(); });
      try { proc.kill('SIGTERM'); } catch { clearTimeout(timer); resolve(); }
    });
  }
}

export class McpPool {
  constructor() {
    this.clients = new Map();
  }

  project(project, rootDir) {
    const key = `project:${project.id}`;
    if (!this.clients.has(key)) {
      const emBin = process.env.REPLY_EM_BIN ||
        (fs.existsSync(path.join(os.homedir(), '.cargo/bin/em')) ? path.join(os.homedir(), '.cargo/bin/em') : 'em');
      this.clients.set(key, new McpClient(
        `em-mcp:${project.id}`,
        emBin,
        ['mcp', '--root', project.path],
        { PROJECT_ROOT: project.path },
        { timeoutMs: 15000 }
      ));
    }
    return this.clients.get(key);
  }

  aiHub() {
    if (!this.clients.has('ai-hub')) {
      this.clients.set('ai-hub', new McpClient('ai-hub-mcp', 'ai-hub-server', ['--mcp'], {}, { timeoutMs: 12000 }));
    }
    return this.clients.get('ai-hub');
  }

  async closeAll() {
    const all = Array.from(this.clients.values());
    this.clients.clear();
    await Promise.all(all.map((c) => c.stop().catch(() => {})));
  }
}
