// Hash router: one screen per route. A screen file calls
//   screen({path: '/reports/:id', tab: 'reports', title: 'Scorecard',
//           render(ctx) → html`` (or a Promise of it), mount(el, ctx), unmount()})
// ctx = {params, query, path}. render may return {redirect: '#/…'} to go elsewhere instead. render runs first; the old screen stays on show until the new one
// is ready, so the page is never blank (APP-16). mount wires events; unmount cleans up.
import * as C from '../logic.js';
import {$, setHtml, on, html} from './util.js';


export const routes = [];
export let current = null;   // {def, ctx, el}
export let navSeq = 0;
export const routeListeners = [];

export function screen(def) {
  if (!def.path || typeof def.render !== 'function') throw new Error('screen needs path and render');
  routes.push(def);
}

/** Called after every route change with (tab, path). The shell uses it to mark the tab. */
export function onRoute(fn) { routeListeners.push(fn); }

export function findRoute(parts) {
  for (const def of routes) {
    const params = C.matchRoute(def.path, parts);
    if (params) return {def, params};
  }
  return null;
}

/** Goes to a hash such as '#/reports/abc'. replace: true swaps the history entry. */
export function navigate(to, {replace = false} = {}) {
  if (!to.startsWith('#')) to = '#' + to;
  if (location.hash === to) { showRoute(); return; }
  if (replace) { history.replaceState(null, '', to); showRoute(); } else location.hash = to;
}

/** Shows the screen for the current hash. */
export async function showRoute() {
  const seq = ++navSeq;
  const r = C.parseHash(location.hash);
  if (!r.parts.length) { navigate('#/home', {replace: true}); return; }
  const found = findRoute(r.parts) || {def: routes.find(d => d.path === '*'), params: {}};
  const {def, params} = found;
  const ctx = {params, query: r.query, path: r.path};
  const view = $('#view');
  let content;
  try {
    content = await def.render(ctx);
  } catch (err) {
    console.error(err);
    content = html`<div class="wrap"><div class="banner bad" role="alert"><strong>This screen could not open.</strong>
      <span class="soft">${err && err.message ? err.message : 'Something went wrong.'}</span>
      <div><button type="button" class="btn sm" data-act="retry-route">Try again</button></div></div></div>`;
  }
  if (seq !== navSeq) return; // a newer navigation won
  if (content && content.redirect) { navigate(content.redirect, {replace: true}); return; }
  if (current && current.def.unmount) {
    try { current.def.unmount(current.el, current.ctx); } catch (e) { console.error(e); }
  }
  const el = document.createElement('div');
  el.className = 'enter';
  setHtml(el, content);
  view.replaceChildren(el);
  current = {def, ctx, el};
  document.title = (def.title ? (typeof def.title === 'function' ? def.title(ctx) : def.title) + ' · ' : '') + 'Rehearse';
  window.scrollTo(0, 0);
  for (const fn of routeListeners) fn(def.tab || null, r.path);
  if (def.mount) {
    try { await def.mount(el, ctx); } catch (e) { console.error(e); }
  }
}

/** Re-renders the current screen (after its data changed). */
export function refreshRoute() { return showRoute(); }

export function startRouter() {
  window.addEventListener('hashchange', showRoute);
  on(document, 'click', '[data-act="retry-route"]', () => showRoute());
  return showRoute();
}
