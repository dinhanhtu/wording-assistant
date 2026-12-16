(function (root) {
  'use strict';
  var W = root.__wording;

  function extractContent(data) {
    if (!data) return null;
    if (typeof data === 'string') return data;
    var choice = data.choices && data.choices[0];
    var content = choice && choice.message ? choice.message.content : undefined;
    if (content === undefined && choice && choice.text !== undefined) content = choice.text;
    if (content === undefined) content = data.content;
    if (Array.isArray(content)) {
      return content.map(function (part) {
        return typeof part === 'string' ? part : (part && part.text ? part.text : '');
      }).join('');
    }
    return content;
  }

  async function directFetch(request) {
    var cfg = request.config;
    var url = W.config.chatUrl(cfg.baseUrl);
    var headers = { 'Content-Type': 'application/json' };
    if (cfg.apiKey) headers.Authorization = 'Bearer ' + cfg.apiKey;
    var body = { model: cfg.model, messages: request.messages, temperature: 0.2 };
    var res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify(body),
        signal: request.signal
      });
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      throw new Error('Could not reach model endpoint ' + url + ': ' +
        (err && err.message ? err.message : err));
    }
    var text = await res.text();
    if (!res.ok) {
      throw new Error('Model request failed (' + res.status + '): ' + text.slice(0, 200));
    }
    var data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      throw new Error('Model endpoint returned non-JSON HTTP body');
    }
    var content = extractContent(data);
    if (typeof content !== 'string') throw new Error('Model response is missing message content');
    return content;
  }

  async function checkText(text, cfg, transport, signal) {
    var messages = W.prompt.buildMessages(text, cfg);
    var raw = transport
      ? await transport({ messages: messages, config: cfg, text: text, signal: signal, kind: 'check' })
      : await directFetch({ messages: messages, config: cfg, signal: signal });
    return W.prompt.parseIssues(raw, text, cfg.maxIssues);
  }

  async function rewriteText(text, cfg, transport, signal) {
    var messages = W.prompt.buildRewriteMessages(text, cfg);
    var raw = transport
      ? await transport({ messages: messages, config: cfg, text: text, signal: signal, kind: 'rewrite' })
      : await directFetch({ messages: messages, config: cfg, signal: signal });
    return W.prompt.parseRewrite(raw);
  }

  W.model = {
    checkText: checkText,
    rewriteText: rewriteText,
    directFetch: directFetch,
    extractContent: extractContent
  };
})(globalThis);
