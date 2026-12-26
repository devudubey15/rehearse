// Shared helpers that every part of the app imports: escaping, DOM lookups, setHtml(), delegated events.
import * as C from '../logic.js';

export const {html, raw, cls, href} = C;
export const esc = C.escapeHtml;

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/** Puts Safe HTML into an element. Only html`` / raw() results are accepted, never plain strings. */
export function setHtml(el, safe) {
  if (!(safe instanceof C.Safe)) throw new TypeError('setHtml needs html`` (escaped) content');
  el.innerHTML = safe.s;
}

/** Delegated event: on(root, 'click', '[data-act="save"]', (e, el) => …). Returns a function that removes it. */
export function on(root, type, selector, fn, opts) {
  const h = e => {
    const el = e.target && e.target.closest ? e.target.closest(selector) : null;
    if (el && root.contains(el)) fn(e, el);
  };
  root.addEventListener(type, h, opts);
  return () => root.removeEventListener(type, h, opts);
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));

/** A random id for this page load (the window id, call ids): time in base 36 plus random characters. */
export function randomId(n = 10) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return Date.now().toString(36) + Array.from(a, b => (b % 36).toString(36)).join('');
}

export const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
