// UI pieces every screen uses: icons, toasts, windows, confirm, dropdown closing.
import {$, $$, setHtml, randomId, reduceMotion, html, raw, cls} from './util.js';


export const ICON = {
  logo: raw('<svg class="logo" width="30" height="30" viewBox="0 0 128 128" aria-hidden="true"><rect width="128" height="128" rx="28" fill="#1a1a19"/><rect class="lb" x="19" y="50" width="14" height="28" rx="7" fill="#ffe600"/><rect class="lb" x="38" y="35" width="14" height="58" rx="7" fill="#ffe600"/><rect class="lb" x="57" y="22" width="14" height="84" rx="7" fill="#ffe600"/><rect class="lb" x="76" y="38" width="14" height="52" rx="7" fill="#ffe600"/><rect class="lb" x="95" y="51" width="14" height="26" rx="7" fill="#ffe600"/></svg>'),
  moon: raw('<svg class="th-moon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>'),
  sun: raw('<svg class="th-sun" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'),
  gear: raw('<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>'),
  close: raw('<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'),
};

/* ---- Toasts ---- */

/**
 * Shows a toast at the bottom. toast('Saved') or toast({text, action: 'Undo', onAction, ms}).
 * Returns {close}. The action closes the toast; ms 0 keeps it until closed.
 */
export function toast(opts) {
  if (typeof opts === 'string') opts = {text: opts};
  const {text, action, onAction, ms = action ? 10000 : 4000, onClose} = opts;
  const box = $('#toasts');
  // Never a stack: a new toast replaces the plain ones; Undo toasts stay, at most two (the oldest ends as if timed out)
  for (const old of [...box.children]) if (old.classList.contains('plain')) old.remove();
  const undos = [...box.children];
  while (undos.length >= 2) { const o = undos.shift(); if (o.closeToast) o.closeToast(); else o.remove(); }
  const el = document.createElement('div');
  el.className = action ? 'toast' : 'toast plain';
  setHtml(el, html`<span>${text}</span>${action ? html`<button type="button" class="tbtn">${action}</button>` : ''}`);
  let timer = 0, closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    el.remove();
    if (onClose) onClose();
  };
  el.closeToast = close;
  if (action) el.querySelector('.tbtn').addEventListener('click', () => { close(); if (onAction) onAction(); });
  box.appendChild(el);
  if (ms) timer = setTimeout(close, ms);
  return {close, el};
}

/* ---- Windows (dialogs) ---- */

export const openWins = [];

/**
 * Opens a window over the page: openWindow({title, sub, body, foot, size: 'small', onClose}).
 * body and foot are Safe HTML (html``). Escape, the close button and the scrim close it.
 * Returns {el, body, close}.
 */
export function openWindow({title, sub, body, foot, size, onClose, label}) {
  const layer = document.createElement('div');
  layer.className = 'win-layer';
  const id = 'w' + randomId(4);
  setHtml(layer, html`<div class="scrim" data-close></div>
<div class="${cls('win', size)}" role="dialog" aria-modal="true" aria-labelledby="${id}">
  <div class="win-head"><div class="stack" style="gap:4px"><h2 id="${id}">${title}</h2>${sub ? html`<span class="help">${sub}</span>` : ''}</div>
    <button type="button" class="icon" data-close aria-label="${label || 'Close'}">${ICON.close}</button></div>
  <div class="win-body">${body || ''}</div>
  ${foot ? html`<div class="win-foot">${foot}</div>` : ''}
</div>`);
  const back = document.activeElement;
  let closed = false;
  const w = {el: layer, body: layer.querySelector('.win-body'), close};
  function close(result) {
    if (closed) return;
    closed = true;
    const i = openWins.indexOf(w);
    if (i >= 0) openWins.splice(i, 1);
    if (!openWins.length) document.documentElement.classList.remove('win-open');
    const done = () => layer.remove();
    if (reduceMotion()) done();
    else { layer.classList.add('closing'); setTimeout(done, 160); }
    if (back && back.focus) back.focus({preventScroll: true});
    if (onClose) onClose(result);
  }
  layer.addEventListener('click', e => { if (e.target.closest('[data-close]')) close(); });
  $('#windows').appendChild(layer);
  openWins.push(w);
  document.documentElement.classList.add('win-open');
  const first = layer.querySelector('.win-body [autofocus], .win-body input, .win-body textarea, .win-body select, .win-foot .btn, .win-head [data-close]');
  if (first) first.focus({preventScroll: true});
  return w;
}

/** Asks before something happens: await confirmWindow({title, text, ok: 'Delete'}) → true or false ('alt' when a second button `alt` is given and pressed). */
export function confirmWindow({title, text, ok = 'OK', cancel = 'Cancel', danger = false, alt = ''}) {
  return new Promise(resolve => {
    let answer = false;
    const w = openWindow({
      title, size: alt ? 'mid' : 'small',
      body: html`<p class="soft">${text}</p>`,
      foot: html`<button type="button" class="btn ghost" data-close>${cancel}</button>${alt ? html`<button type="button" class="btn ghost" data-alt>${alt}</button>` : ''}<button type="button" class="${cls('btn', {danger})}" data-ok>${ok}</button>`,
      onClose: () => resolve(answer),
    });
    w.el.querySelector('[data-ok]').addEventListener('click', () => { answer = true; w.close(); });
    const altBtn = w.el.querySelector('[data-alt]');
    if (altBtn) altBtn.addEventListener('click', () => { answer = 'alt'; w.close(); });
    w.el.querySelector('[data-ok]').focus({preventScroll: true});
  });
}

/* Escape closes the top window, else any open dropdown; a click outside an open dropdown closes it. */
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (openWins.length) { e.preventDefault(); openWins[openWins.length - 1].close(); return; }
  const open = $$('details.dd[open], details.aichip[open]');
  if (open.length) {
    open.forEach(d => { d.open = false; });
    const s = open[0].querySelector('summary');
    if (s) s.focus({preventScroll: true});
  }
});
document.addEventListener('click', e => {
  for (const d of $$('details.dd[open], details.aichip[open]')) if (!d.contains(e.target)) d.open = false;
});

/* ---- Placeholder screens (removed screen by screen as the items are built) ---- */

/** A screen that is not built yet: its title and what will be on it. */
export function placeholderHtml({kicker, title, lead, what}) {
  return html`<div class="wrap">
  <div>${kicker ? html`<div class="kicker">${kicker}</div>` : ''}<h1 style="margin-top:4px">${title}</h1></div>
  ${lead ? html`<p class="lead">${lead}</p>` : ''}
  <div class="empty"><strong>Not built yet</strong><span>${what}</span></div>
</div>`;
}

/** "Tuesday, 22 December" in English, for the date line on top of a screen. */
export function longDate(d = new Date()) {
  const wd = d.toLocaleDateString('en-GB', {weekday: 'long'});
  const dm = d.toLocaleDateString('en-GB', {day: 'numeric', month: 'long'});
  return wd + ', ' + dm;
}
