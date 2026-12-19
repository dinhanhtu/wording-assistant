import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { resolveSelectedProjects } from './projects.mjs';
import { retrieveContext } from './context.mjs';

const require = createRequire(import.meta.url);
const coreDir = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'src', 'core');
require(path.join(coreDir, 'config.js'));
require(path.join(coreDir, 'reply-prompt.js'));
const R = globalThis.__wording;
const HOME = os.homedir();

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; }
}

function modelSettings(payload) {
  const fileCfg = readJson(path.join(HOME, '.config', 'reply-assistant', 'config.json'));
  const baseUrl = payload.baseUrl || fileCfg.baseUrl || process.env.REPLY_MODEL_BASE_URL || 'http://127.0.0.1:9001/v1';
  const model = payload.model || fileCfg.model || process.env.REPLY_MODEL || 'alibaba-token-plan/qwen3.6-flash';
  let apiKey = payload.apiKey || fileCfg.apiKey || process.env.REPLY_MODEL_TOKEN || '';
  if (!apiKey) {
    try { apiKey = fs.readFileSync(path.join(HOME, '.omp', 'auth-gateway.token'), 'utf8').trim(); } catch {}
  }
  return { baseUrl, model, apiKey };
}

async function callModel(cfg, messages, temperature = 0.25) {
  const headers = { 'Content-Type': 'application/json' };
  if (cfg.apiKey) headers.Authorization = 'Bearer ' + cfg.apiKey;
  const res = await fetch(R.config.chatUrl(cfg.baseUrl), {
    method: 'POST',
    headers,
    body: JSON.stringify({ model: cfg.model, messages, temperature })
  });
  const text = await res.text();
  if (!res.ok) throw new Error('Model request failed (' + res.status + '): ' + text.slice(0, 200));
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Model endpoint returned non-JSON HTTP body'); }
  const choice = data.choices && data.choices[0];
  const content = choice && choice.message ? choice.message.content : (choice && choice.text);
  if (typeof content !== 'string') throw new Error('Model response is missing message content');
  return content;
}

const MAX_COMPLETE_MESSAGES = 20;
const MAX_COMPLETE_CHARS = 60000;

// Wording checks and rewrites from a device that cannot reach the model itself (the phone). The caller sends the
// messages and may name a model; the endpoint and key stay the helper's, so a token holder cannot aim it elsewhere.
const MODEL_ID = /^[A-Za-z0-9._:/-]{1,100}$/;

export async function handleComplete(payload) {
  const messages = payload && payload.messages;
  const valid = Array.isArray(messages) && messages.length > 0 && messages.length <= MAX_COMPLETE_MESSAGES &&
    messages.every((m) => m && ['system', 'user', 'assistant'].includes(m.role) && typeof m.content === 'string');
  if (!valid) throw new Error('messages must be a short list of {role, content} strings');
  if (messages.reduce((n, m) => n + m.content.length, 0) > MAX_COMPLETE_CHARS) throw new Error('messages too long');
  const requested = payload.model;
  if (requested !== undefined && requested !== '' && !(typeof requested === 'string' && MODEL_ID.test(requested))) {
    throw new Error('model must be a plain model id');
  }
  const settings = modelSettings({});
  if (requested) settings.model = requested;
  const content = await callModel(settings, messages.map((m) => ({ role: m.role, content: m.content })), 0.2);
  return { content };
}

export async function handleGenerate(payload, allProjects, pool) {
  payload = payload || {};
  const selected = resolveSelectedProjects(
    allProjects,
    payload.projectIds,
    payload.autoProjects,
    [payload.text || '', (payload.page && payload.page.title) || '', (payload.page && payload.page.url) || ''].join(' ')
  );
  let snippets = payload.snippets;
  let contextErrors = [];
  let contextProjectIds = Array.isArray(payload.projectIds) ? payload.projectIds.slice() : [];
  if (!Array.isArray(snippets)) {
    const context = await retrieveContext(
      Object.assign({}, payload, { projectIds: selected.map((p) => p.id) }), allProjects, pool);
    snippets = context.snippets || [];
    contextProjectIds = context.projectIds || [];
    contextErrors = (context.errors || []).map((e) => (e.provider || 'context') + ': ' + (e.error || String(e)));
  }
  const warnings = contextErrors.length
    ? ['Some local context was unavailable (' + contextErrors.length + ' issue' + (contextErrors.length === 1 ? '' : 's') + ').']
    : [];
  const model = modelSettings(payload);
  const cfg = R.config.normalizeConfig({
    baseUrl: model.baseUrl,
    apiKey: model.apiKey,
    model: model.model,
    language: payload.language || 'auto',
    replyTone: payload.tone,
    replyLength: payload.length,
    groundedOnly: payload.groundedOnly,
    learnStyle: payload.learnStyle !== false
  });
  // The style summary is used for this one prompt and never stored or logged here.
  const messages = R.replyPrompt.buildReplyMessages({
    text: payload.text || '',
    page: payload.page || {},
    tone: cfg.replyTone,
    length: cfg.replyLength,
    groundedOnly: !!payload.groundedOnly,
    refine: payload.refine || '',
    previousDraft: payload.previousDraft || '',
    snippets: snippets || [],
    style: payload.style
  }, cfg);
  const raw = await callModel(cfg, messages);
  const parsed = R.replyPrompt.parseReply(raw);
  return {
    reply: parsed.reply,
    missing: parsed.missing,
    snippets: snippets || [],
    projectIds: contextProjectIds,
    warnings,
    contextErrors
  };
}
