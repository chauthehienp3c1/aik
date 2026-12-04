// Client module of the default aik template: step cards for numbered procedures.
//
// aik puts <div class="aik-steps-marker"> just before each numbered procedure (after its flow diagram). This module gives the list that
// follows the marker the class "aik-steps" and a checkbox per step. Ticks are kept in this browser only (localStorage, per page and list),
// never sent anywhere. Without this module the list reads as an ordinary numbered list. No dependencies; plain DOM.
'use strict';

var KEY = 'aik-steps:';

function storage() {
  try { return window.localStorage; } catch (e) { return null; }
}

function enhance() {
  var store = storage();
  var markers = document.querySelectorAll('.aik-steps-marker');
  for (var m = 0; m < markers.length; m += 1) {
    var list = markers[m].nextElementSibling;
    if (!list || list.tagName !== 'OL' || list.classList.contains('aik-steps')) continue;
    list.classList.add('aik-steps');
    var id = KEY + window.location.pathname + '#' + m;
    var saved = {};
    try { saved = JSON.parse((store && store.getItem(id)) || '{}') || {}; } catch (e) { saved = {}; }
    var items = list.children;
    for (var i = 0; i < items.length; i += 1) {
      (function (li, n) {
        var box = document.createElement('input');
        box.type = 'checkbox';
        box.className = 'aik-step-check';
        box.setAttribute('aria-label', 'Step ' + (n + 1) + ' done');
        box.checked = !!saved[n];
        if (box.checked) li.classList.add('aik-step-done');
        box.addEventListener('change', function () {
          saved[n] = box.checked;
          li.classList.toggle('aik-step-done', box.checked);
          if (store) { try { store.setItem(id, JSON.stringify(saved)); } catch (e) { /* storage full or blocked: ticks just are not kept */ } }
        });
        li.insertBefore(box, li.firstChild);
      })(items[i], i);
    }
  }
}

/** Docusaurus calls this after every navigation, the first page load included. */
function onRouteDidUpdate() {
  if (typeof document !== 'undefined') window.setTimeout(enhance, 0);
}

if (typeof module !== 'undefined' && module.exports) module.exports = { enhance: enhance, onRouteDidUpdate: onRouteDidUpdate };
