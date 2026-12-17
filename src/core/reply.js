(function (root) {
  'use strict';
  var W = root.__wording;
  var WA = root.WordingAssistant;
  if (!WA) return;

  // Page-side Reply API. With a transport (extension) work happens in the
  // background; without one (userscript) it runs here through the same service.
  var transport = null;
  var styleProvider = null;
  var inflight = null;

  function ask(kind, payload) {
    return transport(kind, payload || {});
  }

  WA.setReplyTransport = function (fn) { transport = typeof fn === 'function' ? fn : null; };
  // Userscript hosts keep the profile in page storage and hand back its summary.
  WA.setStyleProvider = function (fn) { styleProvider = typeof fn === 'function' ? fn : null; };

  WA.generateReply = async function (payload, signal) {
    var cfg = WA.getConfig();
    if (inflight) inflight.abort();
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    inflight = ctl;
    try {
      if (transport) return W.replyService.normalize(await ask('generate', payload));
      var style = styleProvider ? styleProvider() : null;
      return await W.replyService.generate(payload, cfg, style, signal || (ctl && ctl.signal));
    } finally {
      if (inflight === ctl) inflight = null;
    }
  };

  WA.fetchProjects = async function () {
    if (transport) return (await ask('projects')) || [];
    return W.replyService.projects(WA.getConfig());
  };

  WA.replyHealth = async function () {
    if (transport) return ask('health');
    return W.replyService.health(WA.getConfig());
  };

  WA.setProjects = async function (projectIds) {
    var ids = Array.isArray(projectIds) ? projectIds.slice() : [];
    if (transport) await ask('setProjects', { projectIds: ids });
    WA.configure({ projectIds: ids });
    if (typeof WA.onProjectsChange === 'function') WA.onProjectsChange(ids);
  };
})(globalThis);
