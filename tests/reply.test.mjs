import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  clipSentences, redactSecrets, parseRagOutput, parseBehaviorsOutput, parseTasksOutput, parseMemoryOutput
} from '../companion/parsers.mjs';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
require(path.join(root, 'src/core/config.js'));
require(path.join(root, 'src/core/style.js'));
require(path.join(root, 'src/core/reply-prompt.js'));
const W = globalThis.__wording;

test('clipSentences stops at a sentence end under the char and sentence caps', () => {
  const text = 'Deploy runs nightly. See v1.2 notes for e.g.the flags! Is it safe? Yes, it is.';
  assert.equal(clipSentences(text, 45), 'Deploy runs nightly.');
  assert.equal(clipSentences(text, 200, 2), 'Deploy runs nightly. See v1.2 notes for e.g.the flags!');
  assert.equal(clipSentences(text, 200), text);
  // One sentence longer than the budget is cut at a word rather than dropped.
  assert.equal(clipSentences('alpha beta gamma delta', 12), 'alpha beta');
});

test('reply config defaults, clamping and normalization', () => {
  const def = W.config.normalizeConfig();
  assert.equal(def.replyHelperUrl, 'http://127.0.0.1:9322');
  assert.equal(def.replyTone, 'professional');
  assert.equal(def.learnStyle, true);
  assert.equal(def.sources.rag, true);
  assert.equal(def.sources.architecture, false);
  assert.equal(def.sources.memory, false);

  const cfg = W.config.normalizeConfig({
    replyTone: 'bogus', replyLength: 'huge', maxSnippets: 99, maxContextChars: 50,
    projectIds: ['em', ' em ', 'acme-app', ''], replyHelperUrl: 'http://127.0.0.1:9322///',
    sources: { rag: false, memory: false }
  });
  assert.equal(cfg.replyTone, 'professional');
  assert.equal(cfg.replyLength, 'medium');
  assert.equal(cfg.maxSnippets, 20);
  assert.equal(cfg.maxContextChars, 1000);
  assert.equal(def.maxContextSentences, 60);
  assert.equal(W.config.normalizeConfig({ maxContextSentences: 9999 }).maxContextSentences, 200);
  assert.equal(W.config.normalizeConfig({ maxContextSentences: 1 }).maxContextSentences, 5);
  assert.deepEqual(cfg.projectIds, ['em', 'acme-app']);
  assert.equal(cfg.replyHelperUrl, 'http://127.0.0.1:9322');
  assert.equal(cfg.sources.rag, false);
  assert.equal(cfg.sources.tasks, true);
});

test('buildReplyMessages carries text, snippets, tone, grounded flag and schema', () => {
  const cfg = W.config.normalizeConfig({ language: 'English' });
  const msgs = W.replyPrompt.buildReplyMessages({
    text: 'Can you explain how search_project works?',
    page: { title: 'Mail', url: 'https://example.invalid/mail' },
    tone: 'friendly',
    length: 'short',
    groundedOnly: true,
    snippets: [{ id: 'S1', sourceType: 'rag', projectName: 'em', title: 'docs/mcp.md', text: 'search_project merges vector and keyword candidates.' }]
  }, cfg);
  assert.equal(msgs.length, 2);
  assert.match(msgs[0].content, /friendly/i);
  assert.match(msgs[0].content, /GROUNDED MODE/);
  assert.match(msgs[0].content, /English/);
  assert.match(msgs[0].content, /"reply"/);
  assert.match(msgs[1].content, /\[S1\]/);
  assert.match(msgs[1].content, /search_project merges/);
  assert.doesNotMatch(msgs[0].content, /own voice/);
});

test('buildReplyMessages includes previous draft and refinement instruction', () => {
  const msgs = W.replyPrompt.buildReplyMessages({
    text: 'status?', tone: 'professional', length: 'medium',
    refine: 'shorter', previousDraft: 'This is the previous long draft.'
  }, W.config.normalizeConfig());
  assert.match(msgs[0].content, /Make the previous draft shorter/);
  assert.match(msgs[0].content, /previous long draft/);
});

test('style block is added only when learnStyle is on and a style summary is given', () => {
  const style = { description: 'short sentences, no greeting', examples: ['ok will do', 'sounds good, ship it', 'b', 'extra fourth'], samples: 7 };
  const req = { text: 'Can you review this?', style };
  const on = W.replyPrompt.buildReplyMessages(req, W.config.normalizeConfig({ learnStyle: true }));
  assert.match(on[0].content, /own voice/);
  assert.match(on[0].content, /short sentences, no greeting/);
  assert.match(on[1].content, /ok will do/);
  assert.doesNotMatch(on[1].content, /extra fourth/);

  const off = W.replyPrompt.buildReplyMessages(req, W.config.normalizeConfig({ learnStyle: false }));
  assert.doesNotMatch(off[0].content, /own voice|short sentences/);
  assert.doesNotMatch(off[1].content, /ok will do/);

  const none = W.replyPrompt.buildReplyMessages({ text: 'hi there' }, W.config.normalizeConfig());
  assert.doesNotMatch(none[0].content, /own voice/);
});

test('parseReply handles JSON, fenced JSON, plain text and rejects empty', () => {
  const P = W.replyPrompt;
  assert.deepEqual(P.parseReply('{"reply":"Hello [S1]","missing":"owner"}'), { reply: 'Hello [S1]', missing: 'owner' });
  assert.equal(P.parseReply('```json\n{"reply":"Fenced reply"}\n```').reply, 'Fenced reply');
  assert.equal(P.parseReply('{"draft":"Draft value"}').reply, 'Draft value');
  assert.equal(P.parseReply('Plain reply text').reply, 'Plain reply text');
  assert.equal(P.parseReply({ reply: '  Object reply  ' }).reply, 'Object reply');
  assert.throws(() => P.parseReply(''), /empty reply/);
  assert.throws(() => P.parseReply('{}'), /empty reply/);
});

const SAMPLES = [
  'hey, thanks for the update! will check it today',
  "hey, can't make it, let's move to friday?",
  'hey - that works for me, send the invite!',
  'hey, looks good! merging now'
];

function learned(texts) {
  return texts.reduce((p, t) => W.style.update(p, t, 'typed', 1), W.style.empty());
}

test('style needs enough samples before it produces a summary', () => {
  const cfg = W.config.normalizeConfig();
  assert.equal(W.style.summary(learned(SAMPLES.slice(0, 2)), cfg), null);
  const s = W.style.summary(learned(SAMPLES), cfg);
  assert.equal(s.samples, 4);
  assert.match(s.description, /hey/i);
  assert.ok(s.examples.length >= 1 && s.examples.length <= 3);
});

test('style summary is withheld when learnStyle is off', () => {
  const profile = learned(SAMPLES);
  assert.equal(W.style.summary(profile, W.config.normalizeConfig({ learnStyle: false })), null);
});

test('style redacts emails, links, tokens and numbers before storing examples', () => {
  const raw = 'mail me at jane.doe@corp.example or https://corp.example/x?k=1 key abcdefghijklmnopqrstuvwxyz0123456789 call +65 9123 4567';
  const out = W.style.redact(raw);
  assert.doesNotMatch(out, /corp\.example|abcdefghijklmnop|9123/);
  const profile = W.style.update(W.style.empty(), raw, 'typed', 1);
  assert.doesNotMatch(JSON.stringify(profile), /corp\.example|9123/);
});

test('style observe is gated by sink, learnStyle and eligibility, and sends redacted text', () => {
  const seen = [];
  const cfg = W.config.normalizeConfig();
  W.style.setSink(null);
  assert.equal(W.style.observe('this is a long enough sentence', 'typed', cfg), false);
  W.style.setSink((text, source) => seen.push([text, source]));
  try {
    assert.equal(W.style.observe('too short', 'typed', cfg), false);
    assert.equal(W.style.observe('this is a long enough sentence', 'typed', { learnStyle: false }), false);
    assert.equal(W.style.observe('write to bob@corp.example about the plan', 'accepted', cfg), true);
    assert.deepEqual(seen, [['write to [email] about the plan', 'accepted']]);
  } finally {
    W.style.setSink(null);
  }
});

test('redactSecrets removes credential patterns', () => {
  const out = redactSecrets('Authorization: Bearer abcdef1234567890 sk-1234567890abcdef api_key=supersecret');
  assert.ok(!out.includes('abcdef1234567890'));
  assert.ok(!out.includes('sk-1234567890abcdef'));
  assert.ok(!out.includes('supersecret'));
  assert.match(out, /REDACTED/);
});

test('parseRagOutput extracts numbered chunks with score and path', () => {
  const text = [
    '1. docs/input/mcp-server-api-expansion.md:6-8 (score: 0.773)',
    '   ## Goal',
    '   Add new MCP tools to the project-hub server.',
    '',
    '2. docs/input/migrate-to-rust.md:56-59 (score: 0.764)',
    '   ## Phase 3',
    '   Implement MCP stdio transport.'
  ].join('\n');
  const out = parseRagOutput(text, { id: 'em', name: 'em' });
  assert.equal(out.length, 2);
  assert.equal(out[0].sourceType, 'rag');
  assert.equal(out[0].projectId, 'em');
  assert.equal(out[0].path, 'docs/input/mcp-server-api-expansion.md');
  assert.equal(out[0].score, 0.773);
  assert.match(out[0].text, /Add new MCP tools/);
  assert.equal(parseRagOutput('No results found.', { id: 'em' }).length, 0);
});

test('parseBehaviorsOutput and parseTasksOutput filter and structure results', () => {
  const behaviors = parseBehaviorsOutput([
    'Found 1 behavior(s):',
    '',
    '**API-010** [api] | feature:009-task',
    '  Rule: update_task MUST expose implementer_type.',
    '  Priority: P2'
  ].join('\n'), { id: 'em', name: 'em' });
  assert.equal(behaviors.length, 1);
  assert.equal(behaviors[0].sourceType, 'behavior');
  assert.match(behaviors[0].title, /API-010/);
  assert.match(behaviors[0].text, /implementer_type/);

  const tasks = parseTasksOutput([
    '1245/1397 tasks done',
    '[DONE] AIW-MPS-BE-009: Create MCP projects table in core/registry.js',
    '[TODO] AIW-MPS-FE-010: Add MCP search UI panel'
  ].join('\n'), { id: 'em', name: 'em' }, ['mcp', 'search']);
  assert.equal(tasks.length, 2);
  assert.equal(tasks[0].title, 'AIW-MPS-BE-009');
  assert.equal(tasks[1].title, 'AIW-MPS-FE-010');
});

test('parseMemoryOutput handles semantic JSON and recent array', () => {
  const semantic = parseMemoryOutput(JSON.stringify({
    semantic: [{ id: 'm1', text: 'UAT backend URL is example', type: 'architecture', metadata: { project: 'acme-app' } }]
  }));
  assert.equal(semantic.length, 1);
  assert.equal(semantic[0].sourceType, 'memory');
  assert.equal(semantic[0].projectId, 'acme-app');
  assert.match(semantic[0].title, /acme-app/);

  const recent = parseMemoryOutput(JSON.stringify([
    { timestamp: '2026-12-14T12:00:09Z', project: 'em', type: 'gotcha', content: 'em skill sync gotcha text' }
  ]));
  assert.equal(recent.length, 1);
  assert.match(recent[0].text, /em skill sync gotcha/);
});
