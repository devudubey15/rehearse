// Shared helpers for every app file. The app files share one scope (see build.mjs).
const C = window.RehearseCore;
const {html, raw, cls, href} = C;
const esc = C.escapeHtml;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/** Puts Safe HTML into an element. Only html`` / raw() results are accepted, never plain strings. */
function setHtml(el, safe) {
  if (!(safe instanceof C.Safe)) throw new TypeError('setHtml needs html`` (escaped) content');
  el.innerHTML = safe.s;
}

/** Delegated event: on(root, 'click', '[data-act="save"]', (e, el) => …). Returns a function that removes it. */
function on(root, type, selector, fn, opts) {
  const h = e => {
    const el = e.target && e.target.closest ? e.target.closest(selector) : null;
    if (el && root.contains(el)) fn(e, el);
  };
  root.addEventListener(type, h, opts);
  return () => root.removeEventListener(type, h, opts);
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

/** A random id for this page load (the window id, call ids): time in base 36 plus random characters. */
function randomId(n = 10) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return Date.now().toString(36) + Array.from(a, b => (b % 36).toString(36)).join('');
}

const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
