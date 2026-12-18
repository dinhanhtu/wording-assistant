import {
  cleanupText, clipSentences, countSentences, makeSnippet, queryTokens,
  parseRagOutput, parseBehaviorsOutput, parseLearningsOutput,
  parseTasksOutput, parseFeaturesOutput, parseArchitectureOutput, parseMemoryOutput
} from './parsers.mjs';
import { searchDocs } from './docsearch.mjs';

const TASK_ID_RE = /\b[A-Z][A-Z0-9]{1,12}(?:-[A-Z0-9]{1,12}){1,3}\b/g;

function selectedSources(sources) {
  const s = sources && typeof sources === 'object' ? sources : {};
  return {
    rag: s.rag !== false,
    tasks: s.tasks !== false,
    behaviors: s.behaviors !== false,
    learnings: s.learnings !== false,
    features: s.features !== false,
    architecture: s.architecture === true,
    memory: s.memory === true
  };
}

function taskDetailsSnippet(project, id, text) {
  const body = String(text || '').trim();
  if (!body) return null;
  return makeSnippet(project, 'task', id, body, { score: 0.78, ref: id });
}

export async function retrieveContext(input, allProjects, pool) {
  const sources = selectedSources(input.sources);
  const projectIds = Array.isArray(input.projectIds) ? input.projectIds.slice(0, 5) : [];
  const projects = allProjects.filter((p) => projectIds.includes(p.id));
  const text = String(input.text || '').slice(0, 4000);
  const page = input.page || {};
  const queryText = [text, page.title || ''].filter(Boolean).join(' ').slice(0, 700).trim();
  const tokens = queryTokens(queryText);
  const keyword = tokens.slice(0, 12).join(' ').slice(0, 240);
  const maxSnippets = Math.min(20, Math.max(1, Number(input.maxSnippets) || 8));
  const maxChars = Math.min(20000, Math.max(1000, Number(input.maxContextChars) || 6000));
  const maxSentences = Math.min(200, Math.max(5, Number(input.maxContextSentences) || 60));
  const jobs = [];

  // "Task SIT-96 not found" just means this project does not track that id; the
  // user needs nothing from an error banner for it.
  const addJob = (provider, parseFn, run) => {
    jobs.push({
      provider,
      run: async () => {
        try { return parseFn(await run()); } catch (err) {
          if (/\bnot found\b/i.test(String((err && err.message) || err))) return [];
          throw err;
        }
      }
    });
  };
  const ids = Array.from(new Set((text.match(TASK_ID_RE) || []))).slice(0, 3);

  for (const project of projects) {
    const client = pool.project(project);
    if (sources.rag) {
      addJob(`${project.id}:rag`, (t) => parseRagOutput(t, project), () =>
        client.callTool('search_project', { query: queryText || 'project overview', limit: 4 }, 15000));
      addJob(`${project.id}:docs`, (list) => list, () => searchDocs(project, ids, tokens));
    }
    if (sources.behaviors) {
      addJob(`${project.id}:behaviors`, (t) => parseBehaviorsOutput(t, project), () =>
        client.callTool('query_behaviors', { keyword, limit: 5 }, 12000));
    }
    if (sources.learnings) {
      addJob(`${project.id}:learnings`, (t) => parseLearningsOutput(t, project), () =>
        client.callTool('query_learnings', { limit: 8 }, 12000));
    }
    if (sources.tasks) {
      if (ids.length) {
        for (const id of ids) {
          addJob(`${project.id}:task:${id}`, (t) => {
            const snip = taskDetailsSnippet(project, id, t);
            return snip ? [snip] : [];
          }, () => client.callTool('get_task_details', { id }, 10000));
        }
      } else {
        addJob(`${project.id}:tasks`, (t) => parseTasksOutput(t, project, tokens), () =>
          client.callTool('list_tasks', {}, 15000));
      }
    }
    if (sources.features) {
      addJob(`${project.id}:features`, (t) => parseFeaturesOutput(t, project, tokens), () =>
        client.callTool('list_features', {}, 12000));
    }
    if (sources.architecture) {
      addJob(`${project.id}:architecture`, (t) => parseArchitectureOutput(t, project, tokens), () =>
        client.callTool('get_architecture', {}, 12000));
    }
  }

  if (sources.memory) {
    addJob('ai-hub:memory', (t) => parseMemoryOutput(t, tokens), () =>
      pool.aiHub().callTool('memory_search', { query: queryText || 'recent project context', limit: 5 }, 12000));
  }

  const errors = [];
  const providers = [];
  const collected = [];
  const settled = await Promise.allSettled(jobs.map(async (job) => {
    const value = await job.run();
    return { provider: job.provider, value };
  }));
  settled.forEach((result, i) => {
    if (result.status === 'fulfilled') {
      const { provider, value } = result.value;
      const list = Array.isArray(value) ? value : [];
      if (list.length) providers.push(provider);
      for (const snip of list) collected.push(snip);
    } else {
      const err = result.reason;
      errors.push({ provider: jobs[i].provider, error: String((err && err.message) || err).slice(0, 240) });
    }
  });

  const seen = new Set();
  const deduped = [];
  for (const snip of collected) {
    if (!snip || !snip.text) continue;
    const cleaned = cleanupText(snip.text, 1400);
    if (cleaned.length < 8) continue;
    const key = cleaned.toLowerCase().replace(/\s+/g, ' ').slice(0, 140);
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(Object.assign({}, snip, { text: cleaned }));
  }
  deduped.sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0));

  const snippets = [];
  let usedChars = 0;
  let usedSentences = 0;
  for (const snip of deduped) {
    if (snippets.length >= maxSnippets) break;
    const remaining = maxChars - usedChars;
    if (remaining < 120 || usedSentences >= maxSentences) break;
    const body = clipSentences(snip.text, remaining, maxSentences - usedSentences);
    if (!body) continue;
    snippets.push(Object.assign({}, snip, { text: body, id: `S${snippets.length + 1}` }));
    usedChars += body.length;
    usedSentences += countSentences(body);
  }

  return {
    snippets,
    errors,
    providers: Array.from(new Set(providers)),
    projectIds: projects.map((p) => p.id)
  };
}
