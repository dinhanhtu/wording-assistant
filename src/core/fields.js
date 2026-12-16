(function (root) {
  'use strict';
  var W = root.__wording;
  var mirrorEl = null;

  function editableRoot(el) {
    if (!el || !el.isContentEditable) return null;
    var node = el;
    while (node.parentElement && node.parentElement.isContentEditable) node = node.parentElement;
    return node;
  }

  function resolveField(target) {
    if (!target || target.nodeType !== 1) return null;
    if (target.tagName === 'TEXTAREA') return target;
    if (target.tagName === 'INPUT') {
      var type = (target.getAttribute('type') || 'text').toLowerCase();
      if (type === '' || type === 'text' || type === 'search' ||
          type === 'email' || type === 'url') return target;
      return null;
    }
    return editableRoot(target);
  }

  function isDisabledField(field) {
    if (!field) return true;
    if (field.disabled || field.readOnly) return true;
    if (field.tagName === 'INPUT' &&
        (field.getAttribute('type') || '').toLowerCase() === 'password') return true;
    if (field.closest && field.closest('[data-wording-ignore]')) return true;
    return false;
  }

  function getText(field) {
    if (!field) return '';
    if (field.isContentEditable) return field.textContent || '';
    return field.value || '';
  }

  function rangeFromOffsets(field, start, end) {
    var doc = field.ownerDocument || document;
    var walker = doc.createTreeWalker(field, NodeFilter.SHOW_TEXT, null);
    var pos = 0, startNode = null, startOffset = 0, endNode = null, endOffset = 0;
    var node;
    while ((node = walker.nextNode())) {
      var len = node.nodeValue.length;
      if (!startNode && start <= pos + len) {
        startNode = node;
        startOffset = Math.min(len, Math.max(0, start - pos));
      }
      if (!endNode && end <= pos + len) {
        endNode = node;
        endOffset = Math.min(len, Math.max(0, end - pos));
      }
      if (startNode && endNode) break;
      pos += len;
    }
    if (!startNode || !endNode) return null;
    var range = doc.createRange();
    range.setStart(startNode, startOffset);
    range.setEnd(endNode, endOffset);
    return range;
  }

  function domRects(range) {
    var out = [];
    if (!range) return out;
    var list = range.getClientRects();
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (r.width > 0 && r.height > 0) {
        out.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
      }
    }
    return out;
  }

  function measureContentEditable(field, issues) {
    return issues.map(function (issue, index) {
      var range = rangeFromOffsets(field, issue.start, issue.end);
      return { issue: issue, index: index, rects: domRects(range) };
    });
  }

  function buildMirror(field) {
    var cs = getComputedStyle(field);
    var rect = field.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    var doc = field.ownerDocument;
    var parent = doc.body || doc.documentElement;
    if (!mirrorEl) mirrorEl = doc.createElement('div');
    var m = mirrorEl;
    if (m.parentNode !== parent) parent.appendChild(m);
    m.setAttribute('aria-hidden', 'true');
    var s = m.style;
    s.cssText = 'position:fixed;visibility:hidden;pointer-events:none;margin:0;' +
      'background:transparent;overflow:hidden;z-index:-1;';
    s.left = rect.left + 'px';
    s.top = rect.top + 'px';
    s.width = rect.width + 'px';
    s.height = rect.height + 'px';
    s.boxSizing = cs.boxSizing;
    s.paddingTop = cs.paddingTop;
    s.paddingRight = cs.paddingRight;
    s.paddingBottom = cs.paddingBottom;
    s.paddingLeft = cs.paddingLeft;
    s.borderTopWidth = cs.borderTopWidth;
    s.borderRightWidth = cs.borderRightWidth;
    s.borderBottomWidth = cs.borderBottomWidth;
    s.borderLeftWidth = cs.borderLeftWidth;
    s.borderTopStyle = cs.borderTopStyle;
    s.borderRightStyle = cs.borderRightStyle;
    s.borderBottomStyle = cs.borderBottomStyle;
    s.borderLeftStyle = cs.borderLeftStyle;
    s.borderTopColor = cs.borderTopColor;
    s.borderRightColor = cs.borderRightColor;
    s.borderBottomColor = cs.borderBottomColor;
    s.borderLeftColor = cs.borderLeftColor;
    s.fontFamily = cs.fontFamily;
    s.fontSize = cs.fontSize;
    s.fontWeight = cs.fontWeight;
    s.fontStyle = cs.fontStyle;
    s.lineHeight = cs.lineHeight;
    s.letterSpacing = cs.letterSpacing;
    s.wordSpacing = cs.wordSpacing;
    s.textTransform = cs.textTransform;
    s.textIndent = cs.textIndent;
    s.textAlign = cs.textAlign;
    s.direction = cs.direction;
    s.whiteSpace = field.tagName === 'INPUT' ? 'pre'
      : (cs.whiteSpace === 'nowrap' ? 'pre' : 'pre-wrap');
    s.overflowWrap = cs.overflowWrap;
    s.wordBreak = cs.wordBreak;
    return m;
  }

  function measureInput(field, issues, text) {
    var m = buildMirror(field);
    if (!m) {
      return issues.map(function (issue, index) { return { issue: issue, index: index, rects: [] }; });
    }
    var doc = field.ownerDocument;
    var frag = doc.createDocumentFragment();
    var spans = [];
    var pos = 0;
    issues.forEach(function (issue, i) {
      if (issue.start > pos) frag.appendChild(doc.createTextNode(text.slice(pos, issue.start)));
      var span = doc.createElement('span');
      span.textContent = text.slice(issue.start, issue.end) || '\u200b';
      frag.appendChild(span);
      spans.push(span);
      pos = issue.end;
    });
    if (pos < text.length) frag.appendChild(doc.createTextNode(text.slice(pos)));
    if (text.endsWith('\n')) frag.appendChild(doc.createTextNode('\u200b'));
    while (m.firstChild) m.removeChild(m.firstChild);
    m.appendChild(frag);
    m.scrollTop = field.scrollTop || 0;
    m.scrollLeft = field.scrollLeft || 0;
    var out = issues.map(function (issue, i) {
      var span = spans[i];
      var rects = [];
      if (span) {
        var list = span.getClientRects();
        for (var k = 0; k < list.length; k++) {
          var r = list[k];
          if (r.width > 0 && r.height > 0) {
            rects.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
          }
        }
      }
      return { issue: issue, index: i, rects: rects };
    });
    m.remove();
    return out;
  }

  function measureIssueRects(field, issues) {
    var text = getText(field);
    if (field.isContentEditable) return measureContentEditable(field, issues);
    return measureInput(field, issues, text);
  }

  function dispatchInput(field, suggestion) {
    var event;
    try {
      event = new InputEvent('input', {
        bubbles: true,
        inputType: 'insertReplacementText',
        data: suggestion
      });
    } catch (e) {
      event = new Event('input', { bubbles: true });
    }
    field.dispatchEvent(event);
  }

  function applySuggestion(field, issue) {
    if (!field || !issue) return false;
    var doc = field.ownerDocument || document;
    var sel = window.getSelection();
    if (field.isContentEditable) {
      var range = rangeFromOffsets(field, issue.start, issue.end);
      if (!range) return false;
      var before = field.textContent || '';
      var expected = before.slice(0, issue.start) + issue.suggestion + before.slice(issue.end);
      field.focus();
      var usedExec = false;
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(range);
        try { usedExec = doc.execCommand('insertText', false, issue.suggestion); } catch (e) { usedExec = false; }
      }
      if (!usedExec || (field.textContent || '') !== expected) {
        var r2 = rangeFromOffsets(field, issue.start, issue.end);
        if (!r2) return false;
        r2.deleteContents();
        var node = doc.createTextNode(issue.suggestion);
        r2.insertNode(node);
        try {
          var caret = doc.createRange();
          caret.setStartAfter(node);
          caret.collapse(true);
          sel.removeAllRanges();
          sel.addRange(caret);
        } catch (e) {}
      }
      dispatchInput(field, issue.suggestion);
      return true;
    }
    var value = field.value || '';
    var next = value.slice(0, issue.start) + issue.suggestion + value.slice(issue.end);
    field.focus();
    var usedExecInput = false;
    try {
      field.setSelectionRange(issue.start, issue.end);
      usedExecInput = doc.execCommand('insertText', false, issue.suggestion);
    } catch (e) { usedExecInput = false; }
    if (!usedExecInput || field.value !== next) {
      var proto = field.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      var desc = Object.getOwnPropertyDescriptor(proto, 'value');
      try {
        if (desc && desc.set) desc.set.call(field, next);
        else field.value = next;
      } catch (e) {
        field.value = next;
      }
      if (field.value !== next) field.value = next;
    }
    try {
      var pos = issue.start + issue.suggestion.length;
      field.setSelectionRange(pos, pos);
    } catch (e) {}
    dispatchInput(field, issue.suggestion);
    return true;
  }

  function unionRects(rects) {
    if (!rects.length) return null;
    var left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    rects.forEach(function (r) {
      left = Math.min(left, r.left);
      top = Math.min(top, r.top);
      right = Math.max(right, r.right);
      bottom = Math.max(bottom, r.bottom);
    });
    return { left: left, top: top, right: right, bottom: bottom, width: right - left, height: bottom - top };
  }

  function domOffset(field, node, offset) {
    var walked = 0;
    var found = -1;
    function visit(el) {
      if (found !== -1) return true;
      if (el === node && el.nodeType === 3) {
        found = walked + Math.min(offset, el.nodeValue.length);
        return true;
      }
      if (el.nodeType === 3) {
        walked += el.nodeValue.length;
        return false;
      }
      if (el.nodeType === 1) {
        for (var i = 0; i < el.childNodes.length; i++) {
          if (el === node && i === offset) {
            found = walked;
            return true;
          }
          if (visit(el.childNodes[i])) return true;
        }
        if (el === node && offset >= el.childNodes.length) {
          found = walked;
          return true;
        }
      }
      return false;
    }
    visit(field);
    return found;
  }

  function getFieldSelection(field) {
    if (!field) return null;
    if (!field.isContentEditable) {
      var start = field.selectionStart;
      var end = field.selectionEnd;
      if (start == null || end == null || end <= start) return null;
      var text = field.value.slice(start, end);
      if (!text) return null;
      var measured = measureInput(field, [{ start: start, end: end, original: text }], field.value);
      var rects = measured.length ? measured[0].rects : [];
      var rect = unionRects(rects) || field.getBoundingClientRect();
      return { start: start, end: end, text: text, rect: rect, rects: rects };
    }
    var sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
    var range = sel.getRangeAt(0);
    var common = range.commonAncestorContainer;
    if (common !== field && !field.contains(common)) return null;
    var s = domOffset(field, range.startContainer, range.startOffset);
    var e = domOffset(field, range.endContainer, range.endOffset);
    if (s < 0 || e <= s) return null;
    var selectedText = (field.textContent || '').slice(s, e);
    if (!selectedText) return null;
    var domRectsList = domRects(range);
    var b = range.getBoundingClientRect();
    var r = (b.width > 0 || b.height > 0) ? { left: b.left, top: b.top, right: b.right, bottom: b.bottom, width: b.width, height: b.height } : unionRects(domRectsList);
    if (!r) return null;
    return { start: s, end: e, text: selectedText, rect: r, rects: domRectsList };
  }

  W.fields = {
    resolveField: resolveField,
    isDisabledField: isDisabledField,
    getText: getText,
    measureIssueRects: measureIssueRects,
    applySuggestion: applySuggestion,
    getFieldSelection: getFieldSelection
  };
})(globalThis);
