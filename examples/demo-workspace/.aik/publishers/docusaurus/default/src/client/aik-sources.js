// Client module of the default aik template: a hover and focus preview for the source markers in a page.
//
// aik turns each footnote into a numbered row of the page's "Sources" section and each marker in the text into a link to its row
// (href "#aik-src-<n>"; the row holds <a id="aik-src-<n>">). This module shows that row in a small popover when a marker is hovered or
// focused, and hides it again on leave, blur or Escape. The marker stays an ordinary link: without this module, or without a mouse,
// it still jumps to its row. No dependencies; plain DOM.
'use strict';

var PREFIX = '#aik-src-';
var POPOVER_ID = 'aik-source-preview';

/** The text of the row an anchor belongs to: source, locator and quote, without the "Quoted text" toggle label. */
function previewParts(doc, id) {
  var anchor = doc.getElementById(id);
  var row = anchor && anchor.closest ? anchor.closest('li') : null;
  if (!row) return null;
  var quote = row.querySelector('.aik-source-quote code');
  var clone = row.cloneNode(true);
  var detail = clone.querySelector('.aik-source-quote');
  if (detail) detail.remove();
  var what = (clone.textContent || '').replace(/\s+/g, ' ').replace(/[\s\u00b7]+$/, '').trim();
  return { what: what, quote: quote ? quote.textContent : '' };
}

function markerOf(node) {
  var el = node && node.closest ? node.closest('a[href^="' + PREFIX + '"]') : null;
  return el;
}

var SENTINEL = '__aikSourcePreview';
var instance = null;

/**
 * Starts the preview on a document. Safe to call twice (hot reload, a second import): the previous instance is disposed first, so
 * each event reaches one handler. Returns { show, hide, dispose }.
 */
function init(doc, win) {
  if (doc[SENTINEL]) doc[SENTINEL].dispose();
  var current = null;

  function popover() {
    var el = doc.getElementById(POPOVER_ID);
    if (el) return el;
    el = doc.createElement('div');
    el.id = POPOVER_ID;
    el.setAttribute('role', 'tooltip');
    el.className = 'aik-source-preview';
    el.setAttribute('hidden', '');
    doc.body.appendChild(el);
    return el;
  }

  function position(el, marker) {
    if (!win || typeof marker.getBoundingClientRect !== 'function') return;
    var box = marker.getBoundingClientRect();
    var scrollX = win.pageXOffset || 0;
    var scrollY = win.pageYOffset || 0;
    var width = Math.min(420, (win.innerWidth || 420) - 16);
    var left = Math.max(8, Math.min(box.left + scrollX, scrollX + (win.innerWidth || 0) - width - 8));
    el.style.width = width + 'px';
    el.style.left = left + 'px';
    el.style.top = box.bottom + scrollY + 6 + 'px';
  }

  function hide() {
    if (current) current.removeAttribute('aria-describedby');
    current = null;
    var el = doc.getElementById(POPOVER_ID);
    if (el) el.setAttribute('hidden', '');
  }

  function show(marker) {
    var id = (marker.getAttribute('href') || '').slice(1);
    var parts = previewParts(doc, id);
    if (!parts) { hide(); return; }
    if (current && current !== marker) current.removeAttribute('aria-describedby');
    var el = popover();
    el.textContent = '';
    var what = doc.createElement('div');
    what.className = 'aik-source-preview-what';
    what.textContent = parts.what;
    el.appendChild(what);
    if (parts.quote) {
      var quote = doc.createElement('code');
      quote.className = 'aik-source-preview-quote';
      quote.textContent = parts.quote;
      el.appendChild(quote);
    }
    el.removeAttribute('hidden');
    position(el, marker);
    marker.setAttribute('aria-describedby', POPOVER_ID);
    current = marker;
  }

  // the marker the popover belongs to can be removed by a navigation while it is open
  function dropIfDetached() { if (current && !current.isConnected) hide(); }

  var handlers = {
    mouseover: function (e) { dropIfDetached(); var m = markerOf(e.target); if (m && m !== current) show(m); },
    mouseout: function (e) { var m = markerOf(e.target); if (m && m === current && !(e.relatedTarget && m.contains(e.relatedTarget))) hide(); },
    focusin: function (e) { dropIfDetached(); var m = markerOf(e.target); if (m) show(m); },
    focusout: function (e) { if (markerOf(e.target)) hide(); },
    keydown: function (e) { if (e.key === 'Escape' && current) hide(); },
    scroll: function () { dropIfDetached(); },
  };
  Object.keys(handlers).forEach(function (type) { doc.addEventListener(type, handlers[type], type === 'scroll'); });

  function dispose() {
    Object.keys(handlers).forEach(function (type) { doc.removeEventListener(type, handlers[type], type === 'scroll'); });
    hide();
    var el = doc.getElementById(POPOVER_ID);
    if (el && el.parentNode) el.parentNode.removeChild(el);
    if (doc[SENTINEL] === api) delete doc[SENTINEL];
    if (instance === api) instance = null;
  }

  var api = { show: show, hide: hide, dispose: dispose };
  doc[SENTINEL] = api;
  instance = api;
  return api;
}

/** Docusaurus calls this after every client-side navigation: a preview never outlives the page it was opened on. */
function onRouteDidUpdate() { if (instance) instance.hide(); }

if (typeof document !== 'undefined') init(document, typeof window !== 'undefined' ? window : null);
if (typeof module !== 'undefined' && module.exports) module.exports = { init: init, previewParts: previewParts, onRouteDidUpdate: onRouteDidUpdate };
