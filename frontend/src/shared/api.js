// The API client on the page (docs/api/README.md, 14-migration.md). The logic is core's createApi;
// this file shows what it reports: the "open in another window" screen (REL-08), "Not saved" and its
// retries (REL-09), the Undo toast (REL-06), and reloads on an old token (SEC-02).
import * as C from '../logic.js';
import {$, setHtml, randomId, html} from './util.js';
import {ICON, toast, openWins} from './ui.js';
import {refreshRoute} from './router.js';


/** The page token the server writes into <head>; without it the page runs with no backend ("none" mode). */
export const TOKEN = (document.querySelector('meta[name="mi-token"]') || {}).content || '';
export const MODE = TOKEN ? 'local' : 'none';
/**
 * This window's id, sent as X-MI-Window on every request (16+ characters, REL-08). It is kept for the tab
 * in sessionStorage, so a reload (F5, or the reload after a 403) stays the writer instead of locking
 * itself out for 3 minutes behind its own old id. A new app window gets a new id.
 */
export const WINDOW_ID = (() => {
  const ok = v => typeof v === 'string' && /^[A-Za-z0-9_-][A-Za-z0-9._-]{15,127}$/.test(v);
  try {
    const v = sessionStorage.getItem('mi-window');
    if (ok(v)) return v;
    const n = randomId(12);
    sessionStorage.setItem('mi-window', n);
    return n;
  } catch (e) { return randomId(12); }
})();

/** Reloads to get a fresh token, at most once in 15 seconds (so a broken server cannot loop it). */
export function reloadOnce() {
  try {
    if (Date.now() - Number(sessionStorage.getItem('mi-reload') || 0) < 15000) return;
    sessionStorage.setItem('mi-reload', String(Date.now()));
  } catch (e) { return; }
  location.reload();
}

/* ---- Another window is the writer (REL-08) ---- */

export let elsewhereEl = null;

export function showElsewhere() {
  if (elsewhereEl) return;
  for (const w of openWins.slice()) w.close();
  elsewhereEl = document.createElement('div');
  elsewhereEl.className = 'elsewhere';
  elsewhereEl.setAttribute('role', 'alertdialog');
  elsewhereEl.setAttribute('aria-modal', 'true');
  elsewhereEl.setAttribute('aria-labelledby', 'elsewhere-t');
  setHtml(elsewhereEl, html`<div class="elsewhere-box">
  ${ICON.logo}
  <h1 id="elsewhere-t">Rehearse is already open in another window</h1>
  <p class="soft">Only one window saves your work, so the two never overwrite each other. Go back to the other window, or use this one instead.</p>
  <div class="row-c" style="gap:12px;flex-wrap:wrap"><button type="button" class="btn accent big" data-act="take-over">Use this window</button></div>
  <p class="help" data-msg role="status"></p>
</div>`);
  document.body.appendChild(elsewhereEl);
  document.documentElement.classList.add('win-open');
  const btn = elsewhereEl.querySelector('[data-act="take-over"]');
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    const msg = elsewhereEl.querySelector('[data-msg]');
    msg.textContent = '';
    try {
      await api.claim(true);   // always works; hides this screen through the writer hook
    } catch (e) {
      msg.textContent = e.message;
      btn.disabled = false;
    }
  });
  btn.focus({preventScroll: true});
}

export function hideElsewhere() {
  if (!elsewhereEl) return;
  elsewhereEl.remove();
  elsewhereEl = null;
  if (!openWins.length) document.documentElement.classList.remove('win-open');
  toast('This window saves your work now.');
  refreshRoute();
}

/* ---- A save failed (REL-09): "Not saved" in the top bar, a toast that counts down, Try now ---- */

export const saveState = {toast: null, timer: 0, tryNow: new Set()};

export function showNotSaved({message, retryIn, tryNow}) {
  saveState.tryNow.add(tryNow);
  const pill = $('#savepill');
  if (pill) pill.hidden = false;
  let left = Math.round(retryIn / 1000);
  const line = () => `${message} Trying again in ${left} s.`;
  if (!saveState.toast) {
    saveState.toast = toast({
      text: line(), action: 'Try now', ms: 0,
      onAction: () => {
        const fns = Array.from(saveState.tryNow);
        saveState.tryNow.clear();
        fns.forEach(f => f());
      },
      onClose: () => { saveState.toast = null; clearInterval(saveState.timer); },
    });
    saveState.toast.el.setAttribute('role', 'alert');
  } else {
    saveState.toast.el.querySelector('span').textContent = line();
  }
  clearInterval(saveState.timer);
  saveState.timer = setInterval(() => {
    left = Math.max(0, left - 1);
    if (saveState.toast) saveState.toast.el.querySelector('span').textContent = left ? line() : `${message} Trying again…`;
  }, 1000);
}

export function hideNotSaved() {
  clearInterval(saveState.timer);
  saveState.tryNow.clear();
  const pill = $('#savepill');
  if (pill) pill.hidden = true;
  if (saveState.toast) { saveState.toast.close(); toast('Saved.'); }
}

/* ---- The client ---- */

export let readOnlyShown = false;

export const api = C.createApi({
  fetch: (url, init) => fetch(url, init),
  token: TOKEN,
  windowId: WINDOW_ID,
  hooks: {
    badToken: reloadOnce,
    notWriter: showElsewhere,
    writer: hideElsewhere,
    saving: showNotSaved,
    saved: hideNotSaved,
    readOnly: message => { if (!readOnlyShown) { readOnlyShown = true; toast({text: message, ms: 12000}); } },
  },
});

/**
 * Deletes with a 10-second Undo (REL-06): deleteWithUndo('/api/notes/' + id, {text: 'Note deleted.'}).
 * onUndone runs after a working Undo (default: the screen shows again). Returns the delete's reply.
 */
export async function deleteWithUndo(path, {text = 'Deleted.', onUndone = () => refreshRoute()} = {}) {
  const r = await api.del(path);
  if (r && r.undo) undoToast(text, r.undo, onUndone);
  else toast(text);
  return r;
}

/** The toast with "Undo · 10 s" counting down; Undo calls POST /api/undo/{undoId}. */
export function undoToast(text, undoId, onUndone) {
  let left = 10, timer = 0;
  const t = toast({
    text, action: `Undo · ${left} s`, ms: 10000,
    onAction: async () => {
      try {
        await api.undo(undoId);
        toast('Undone.');
        if (onUndone) onUndone();
      } catch (e) {
        toast(e.code === 'undo_expired' ? 'Too late to undo.' : e.message);
      }
    },
    onClose: () => clearInterval(timer),
  });
  const btn = t.el.querySelector('.tbtn');
  btn.setAttribute('aria-label', 'Undo');
  timer = setInterval(() => { left = Math.max(1, left - 1); btn.textContent = `Undo · ${left} s`; }, 1000);
  return t;
}

/**
 * At start (local mode): claim the writer role, then import the old /api/store data once if it is
 * waiting (14-migration.md). Keeps the server awake with a ping every minute (APP-03).
 */
export async function startSession() {
  if (MODE !== 'local') return;
  setInterval(() => { api.ping().catch(() => {}); }, 60000);
  let writer = false;
  try { writer = await api.claim(false); } catch (e) { console.error(e); return; }
  let status = null;
  try { status = await api.get('/api/status'); } catch (e) { console.error(e); return; }
  if (status && status.readOnly) toast({text: status.migration && status.migration.message ? status.migration.message : 'Rehearse can only read your data right now.', ms: 12000});
  if (writer && status && status.legacyStore) {
    try {
      const r = await api.post('/api/legacy/import', {});
      const n = r ? (r.notes || 0) + (r.scorecards || 0) : 0;
      toast(n ? 'Your notes and scorecards from the old app are here now.' : 'Your data from the old app is here now.');
    } catch (e) {
      if (e.code !== 'conflict') toast({text: e.message, ms: 12000});
    }
  }
}
