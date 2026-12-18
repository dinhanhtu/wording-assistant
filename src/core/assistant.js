(function (root) {
  'use strict';
  var W = root.__wording;
  var overlay = W.overlay;
  var cfg = W.config.normalizeConfig();
  var transport = null;
  var started = false;
  var activeField = null;
  var states = new WeakMap();
  var learned = new WeakMap();
  var seq = 0;
  var rafPending = false;
  var listeners = [];

  function stateFor(field) {
    var st = states.get(field);
    if (!st) {
      st = {
        issues: [], checked: false, lastText: null, timer: null,
        seq: 0, controller: null, dismissed: new Set(),
        lastError: null, composing: false
      };
      states.set(field, st);
    }
    return st;
  }

  function on(el, type, fn, capture) {
    el.addEventListener(type, fn, !!capture);
    listeners.push([el, type, fn, !!capture]);
  }

  function isActive(field) { return !!field && field === activeField; }

  function cancelPending(st) {
    clearTimeout(st.timer);
    st.timer = null;
    if (st.controller) {
      try { st.controller.abort(); } catch (e) {}
      st.controller = null;
    }
    st.seq = ++seq;
  }

  function clearFieldView(field) {
    var st = states.get(field);
    if (st) { st.issues = []; st.checked = false; }
    if (isActive(field)) overlay.clear();
  }

  function schedule(field, delay) {
    if (!cfg.enabled || !field || W.fields.isDisabledField(field)) return;
    var st = stateFor(field);
    clearTimeout(st.timer);
    st.timer = setTimeout(function () {
      st.timer = null;
      runCheck(field);
    }, delay == null ? cfg.debounceMs : delay);
  }

  async function runCheck(field) {
    if (!cfg.enabled || !field || W.fields.isDisabledField(field)) return;
    var text = W.fields.getText(field);
    if (text.trim().length < cfg.minChars || !/\p{L}/u.test(text)) {
      clearFieldView(field);
      return;
    }
    var st = stateFor(field);
    if (st.lastText === text && st.checked) {
      if (isActive(field)) renderField(field);
      return;
    }
    cancelPending(st);
    st.seq = ++seq;
    var mySeq = st.seq;
    st.lastText = text;
    st.checked = false;
    st.lastError = null;
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    st.controller = controller;
    var sendText = text.slice(0, cfg.maxTextChars);
    try {
      var issues = await W.model.checkText(
        sendText, cfg, transport, controller ? controller.signal : undefined
      );
      if (mySeq !== st.seq) return;
      if (W.fields.getText(field) !== text) return;
      if (!cfg.enabled) return;
      st.issues = issues.filter(function (issue) {
        return !st.dismissed.has(W.prompt.issueSignature(issue));
      });
      st.checked = true;
      reportStatus(null);
      if (isActive(field)) renderField(field);
    } catch (err) {
      if (mySeq !== st.seq) return;
      if (err && err.name === 'AbortError') return;
      st.lastError = String((err && err.message) || err);
      st.checked = false;
      try { console.warn('[WordingAssistant]', st.lastError); } catch (e) {}
      reportStatus(st.lastError);
    }
  }

  // A failed check leaves no marks, so without this a phone that cannot reach its helper looks the same as clean text.
  function reportStatus(error) {
    if (typeof api.onCheckStatus === 'function') api.onCheckStatus(error);
  }

  function renderField(field) {
    var st = states.get(field);
    if (!cfg.enabled || !isActive(field) || !st || !st.issues || !st.issues.length) {
      if (isActive(field)) overlay.clear();
      return;
    }
    overlay.render(field, st.issues, {
      onApply: function (issue) {
        var ok = W.fields.applySuggestion(field, issue);
        if (!ok) return;
        W.style.observe(W.fields.getText(field), 'accepted', cfg);
        var after = stateFor(field);
        if (after.lastText === W.fields.getText(field)) {
          after.issues = [];
          after.checked = false;
          after.lastText = null;
          overlay.clear();
          schedule(field, cfg.debounceMs);
        }
      },
      onDismiss: function (issue) {
        st.dismissed.add(W.prompt.issueSignature(issue));
        st.issues = st.issues.filter(function (x) { return x !== issue; });
        renderField(field);
      }
    }, cfg.shadowMode);
  }

  function handleInput(field) {
    if (!cfg.enabled || !field) return;
    var st = stateFor(field);
    if (st.composing) return;
    cancelPending(st);
    st.issues = [];
    st.checked = false;
    st.lastText = null;
    st.dismissed = new Set();
    overlay.clear();
    schedule(field, cfg.debounceMs);
  }

  function reposition() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(function () {
      rafPending = false;
      if (!activeField || !cfg.enabled) return;
      var st = states.get(activeField);
      if (st && st.issues && st.issues.length) renderField(activeField);
    });
  }

  // Prose only: single-line inputs (search, email, url) are not writing samples.
  function learnFrom(field) {
    if (!cfg.enabled || !(field.tagName === 'TEXTAREA' || field.isContentEditable)) return;
    var text = W.fields.getText(field);
    if (learned.get(field) === text) return;
    learned.set(field, text);
    W.style.observe(text, 'typed', cfg);
  }

  function bind() {
    on(document, 'focusin', function (e) {
      var field = W.fields.resolveField(e.target);
      if (!field || W.fields.isDisabledField(field)) return;
      if (activeField !== field) {
        activeField = field;
        overlay.clear();
      }
      if (!cfg.enabled) return;
      var st = stateFor(field);
      if (st.lastText === W.fields.getText(field) && st.checked && st.issues.length) {
        renderField(field);
      } else {
        schedule(field, 150);
      }
    }, true);

    on(document, 'input', function (e) {
      if (e.isComposing) return;
      var field = W.fields.resolveField(e.target);
      if (field && field === activeField) handleInput(field);
    }, true);

    on(document, 'compositionstart', function (e) {
      var field = W.fields.resolveField(e.target);
      if (field && field === activeField) stateFor(field).composing = true;
    }, true);

    on(document, 'compositionend', function (e) {
      var field = W.fields.resolveField(e.target);
      if (!field || field !== activeField) return;
      stateFor(field).composing = false;
      handleInput(field);
    }, true);

    on(document, 'focusout', function (e) {
      var field = W.fields.resolveField(e.target);
      if (!field || field !== activeField) return;
      learnFrom(field);
      setTimeout(function () {
        var next = W.fields.resolveField(document.activeElement);
        if (!next) {
          activeField = null;
          overlay.clear();
        }
      }, 0);
    }, true);

    on(window, 'scroll', reposition, true);
    on(window, 'resize', reposition, true);

    on(document, 'keydown', function (e) {
      if (e.key === 'Escape') overlay.hide(true);
    }, true);

    on(document, 'pointerdown', function (e) {
      var host = document.getElementById('wording-assistant-host');
      if (host && e.target === host) return;
      if (activeField && (e.target === activeField ||
          (e.composedPath && e.composedPath().indexOf(activeField) !== -1))) return;
      overlay.hide(true);
      overlay.clearSelection();
    }, true);
  }

  function configure(next) {
    var prev = cfg;
    cfg = W.config.normalizeConfig(Object.assign({}, cfg, next || {}));
    if (!cfg.enabled) {
      overlay.clear();
      if (activeField) cancelPending(stateFor(activeField));
      return api;
    }
    if (activeField) {
      var st = stateFor(activeField);
      if (prev.model !== cfg.model || prev.baseUrl !== cfg.baseUrl ||
          prev.apiKey !== cfg.apiKey || prev.language !== cfg.language ||
          prev.tone !== cfg.tone) {
        st.lastText = null;
        st.checked = false;
      }
      schedule(activeField, 150);
    }
    return api;
  }

  var api = {
    version: '0.2.0',
    configure: configure,
    getConfig: function () { return Object.assign({}, cfg); },
    setTransport: function (fn) { transport = typeof fn === 'function' ? fn : null; },
    start: function (next) {
      if (next) configure(next);
      if (!started) {
        started = true;
        bind();
        if (W.selection && W.selection.attach) W.selection.attach(api);
      }
      if (activeField) schedule(activeField, 100);
      return api;
    },
    stop: function () {
      started = false;
      if (W.selection && W.selection.detach) W.selection.detach();
      listeners.forEach(function (l) { l[0].removeEventListener(l[1], l[2], l[3]); });
      listeners = [];
      overlay.clear();
      return api;
    },
    enable: function () { return configure({ enabled: true }); },
    disable: function () { return configure({ enabled: false }); },
    check: function (field) {
      var f = field || activeField;
      if (!f) return;
      var st = stateFor(f);
      st.dismissed = new Set();
      st.lastText = null;
      runCheck(f);
    },
    rewrite: function (text, signal, tone) {
      var c = cfg;
      if (tone && tone !== cfg.tone) {
        c = W.config.normalizeConfig(Object.assign({}, cfg, { tone: tone }));
      }
      return W.model.rewriteText(String(text || '').slice(0, c.maxTextChars), c, transport, signal);
    },
    translate: function (text, signal) {
      return W.translate.run(String(text || '').slice(0, cfg.maxTextChars), cfg, transport, signal);
    },
    explain: function (text, signal) {
      return W.learn.explain(String(text || '').slice(0, cfg.maxTextChars), cfg, transport, signal);
    },
    openSettings: function (onSave) {
      if (W.settings && W.settings.open) {
        W.settings.open(api.getConfig(), function (next) {
          api.configure(next);
          if (onSave) onSave(api.getConfig());
        });
      }
    },
    getState: function () {
      var st = activeField ? states.get(activeField) : null;
      return {
        started: started,
        activeTag: activeField ? activeField.tagName : null,
        issues: st && st.issues ? st.issues.slice() : [],
        checked: !!(st && st.checked),
        lastError: st ? st.lastError : null,
        text: activeField ? W.fields.getText(activeField) : '',
        overlay: overlay.getDebug()
      };
    },
    _internals: { W: W }
  };

  root.WordingAssistant = api;
})(globalThis);
