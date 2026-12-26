// The shell: the top bar (app name, AI left today chip, the study timer chip, tabs, theme button, Settings gear) and start().
import {$, $$, setHtml, on} from './util.js';
import {WINDOW_ID, api, deleteWithUndo, startSession} from './api.js';
import {toast, openWindow, confirmWindow} from './ui.js';
import {onRoute, navigate, startRouter} from './router.js';
import {Theme} from './theme.js';
import {NotesStore, addFolder} from '../features/notes/notes.js';
import {openChapters} from '../features/notes/chapters.js';
import {AiSettings} from '../features/settings/ai-settings.js';
import {Study} from '../features/study/study-timer.js';
import {AI, refreshAiChip} from '../features/ai/ai.js';
import {Live} from '../features/interview/live.js';
import {Voice} from '../features/voice/voice.js';
import {aiChipHtml, topBarHtml} from './shell.view.js';

/** Updates the AI left today chip in place (keeps it open if it is open). */
export function setAiChip(usage) {
  const d = $('#aichip');
  if (!d) return;
  const open = d.open;
  setHtml(d, aiChipHtml(usage));
  d.open = open;
  // its bars draw in when it is first opened, not again on every update (APP-16)
  if (open) d.classList.add('settled');
  else if (!d.dataset.watch) { d.dataset.watch = '1'; d.addEventListener('toggle', () => { if (d.open) setTimeout(() => d.classList.add('settled'), 1200); else d.classList.remove('settled'); }); }
}

export function markTab(tab) {
  for (const a of $$('#top [data-tab]')) {
    const onTab = a.dataset.tab === tab;
    a.classList.toggle('on', onTab);
    if (onTab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}

export async function start() {
  Theme.init();
  const top = $('#top');
  setHtml(top, topBarHtml());
  Theme.apply(Theme.isDark());
  $('#themebtn').addEventListener('click', () => Theme.toggle());
  // A link inside the chip's popover closes it.
  on(top, 'click', '.ac-pop a', () => { $('#aichip').open = false; });
  onRoute(tab => markTab(tab));
  // A small handle for the test tools (tests/*.mjs drive the page through it). Same-origin only.
  window.Rehearse = {Notes: {addFolder, openChapters, store: NotesStore}, navigate, toast, openWindow, confirmWindow, setAiChip, api, deleteWithUndo, windowId: WINDOW_ID, Live, AI, Voice, AiSettings, Study};
  // Claim the writer role (and import old data) before the first screen reads anything.
  try { await startSession(); } catch (e) { console.error(e); }
  startRouter();
  Study.load().catch(e => console.warn('study timer not loaded', e));
  Voice.loadService();
  refreshAiChip(true);
  // The chip is read again when a screen opens (at most every 30 s).
  onRoute(() => refreshAiChip(false));
}
