// Notes and the resume (docs/api/01-notes.md, 09-pdf.md; NOTE-01…NOTE-08, NOTE-20, NOTE-22).
// A small store (the lists, what is being read) that lives as long as the page, so a PDF keeps
// reading when the user moves to another screen, and panels that draw the Your notes and Resume boxes.
// Prepare mounts the panels; F6 places them, F20 adds folders and chapters.
import * as C from '../../logic.js';
import {setHtml, on, sleep, html, raw, cls} from '../../shared/util.js';
import {api, deleteWithUndo} from '../../shared/api.js';
import {toast, openWindow, confirmWindow} from '../../shared/ui.js';
import {openChapters} from './chapters.js';


export const MAX_PDF_MB = 256;
export const NOTE_ACCEPT = '.pdf,.md,.markdown,.txt';

export const NotesStore = {
  notes: [], resume: null, coverage: {}, loaded: false, failed: '',
  pending: [],             // things being read right now: {key, name, text, pct, resume}
  chosen: {},              // noteId → {n, at, all}: sections with text ticked in the syllabus, known after the Chapters window (NOTE-16)
  sizes: {},               // noteId → {at, chars: [per ticked section with text]}, for the estimate on Prepare (SETUP-14)
  subs: new Set(),
};
export const notesChanged = () => NotesStore.subs.forEach(fn => { try { fn(); } catch (e) { console.error(e); } });

/** Reads the notes list, the resume and what each note has had asked (cheap: small files only, PERF-03). */
export async function loadNotes() {
  try {
    const [list, resume] = await Promise.all([api.get('/api/notes'), api.find('/api/resume')]);
    NotesStore.notes = list.notes || [];
    NotesStore.resume = resume;
    NotesStore.failed = '';
    NotesStore.loaded = true;
    const cov = await Promise.all(NotesStore.notes.map(n => api.get('/api/coverage', {query: {note: n.id}}).catch(() => null)));
    NotesStore.coverage = {};
    NotesStore.notes.forEach((n, i) => { if (cov[i]) NotesStore.coverage[n.id] = Object.keys(cov[i].sections || {}).length; });
  } catch (e) {
    NotesStore.failed = e.message || 'Could not read your notes.';
  }
  notesChanged();
}

/** Sections of this note that the interview can ask from: the ticked ones when the Chapters window has told us, else all. */
export const chosenFor = n => { const c = NotesStore.chosen[n.id]; return c && c.at === n.updatedAt && !c.all ? c.n : n.sections || 0; };

/** The characters of each ticked section of a note; until loadSizes has read them, the sections count as equally long. */
export function sizesOf(n) {
  const z = NotesStore.sizes[n.id], count = chosenFor(n);
  return z && z.at === n.updatedAt && z.chars ? z.chars : Array(count).fill((n.characters || 0) / Math.max(1, n.sections || 0));
}
/** Reads the section lists (titles and sizes, no text) of the ticked notes that are not known yet, one time for each version of a note. */
export async function loadSizes() {
  const need = NotesStore.notes.filter(n => n.use && (NotesStore.sizes[n.id] || {}).at !== n.updatedAt);
  if (!need.length) return;
  need.forEach(n => { NotesStore.sizes[n.id] = {at: n.updatedAt, chars: null}; });
  await Promise.all(need.map(async n => {
    const mine = NotesStore.sizes[n.id], r = await api.get('/api/notes/' + encodeURIComponent(n.id) + '/sections').catch(() => null);
    if (r && NotesStore.sizes[n.id] === mine) mine.chars = r.sections.filter(x => x.use !== false && x.characters > 0).map(x => x.characters);
  }));
  notesChanged();
}

/* ---- Reading files ---- */

export const readText = file => file.text();

/** Uploads a PDF and waits for the server to read it, telling onProgress("Reading page 12 of 80"). */
export async function readPdf(file, onProgress) {
  if (file.size > MAX_PDF_MB * 1024 * 1024) throw new Error('This PDF is bigger than ' + MAX_PDF_MB + ' MB. Split it, or add only the chapters you need.');
  onProgress('Sending the PDF…', 0);
  const up = await api.post('/api/pdf', undefined, {rawBody: file, headers: {'Content-Type': 'application/pdf', 'X-File-Name': encodeURIComponent(file.name)}});
  const job = up.job;
  try {
    for (;;) {
      const st = await api.get('/api/pdf/' + encodeURIComponent(job));
      if (st.status === 'done') break;
      if (st.status === 'failed') throw new Error('Rehearse could not read this PDF.');
      if (st.status === 'cancelled') throw new Error('Reading was stopped.');
      onProgress(st.status === 'waiting' ? 'Waiting for another PDF to finish…' : 'Reading page ' + Math.min(st.done + 1, st.pages) + ' of ' + st.pages, st.pages ? st.done / st.pages : 0);
      await sleep(500);
    }
    return {job, result: await api.get('/api/pdf/' + encodeURIComponent(job) + '/result')};
  } catch (e) {
    api.del('/api/pdf/' + encodeURIComponent(job)).catch(() => {});
    throw e;
  }
}

/** The first ready AI that can read images (the main AI first), or null. */
export async function pickVisionAi() {
  const cfg = await api.get('/api/config');
  const ready = (cfg.providers || []).filter(p => p.ready && p.vision);
  const order = cfg.chain || [];
  ready.sort((a, b) => (order.indexOf(a.id) + 1 || 99) - (order.indexOf(b.id) + 1 || 99));
  return ready[0] ? ready[0].id : null;
}

/** Scanned pages (NOTE-04): the AI reads them 4 pages at a time. Adds the text to result.pages; returns how many pages failed. */
export async function ocrPages(job, result, name, onProgress) {
  const scanned = result.pages.filter(p => p.kind === 'scanned').map(p => p.n);
  const provider = await pickVisionAi();
  if (!provider) throw new Error('This PDF is scanned. Add an AI that can read images (Anthropic, OpenAI or Gemini) in Settings, then add it again.');
  let failed = 0;
  for (let i = 0; i < scanned.length; i += 4) {
    const batch = scanned.slice(i, i + 4);
    onProgress('The AI is reading pages ' + batch[0] + '–' + batch[batch.length - 1] + ' of ' + (scanned[scanned.length - 1]), i / scanned.length);
    try {
      const imgs = await api.post('/api/pdf/' + encodeURIComponent(job) + '/images', {pages: batch});
      if (!imgs.images.length) throw new Error('no images');
      const r = await api.chat({provider, tier: 'default', prompt: C.buildOcrPrompt(name, batch[0], batch[batch.length - 1]), images: imgs.images.map(x => x.dataUrl)});
      const got = C.parseOcrPages(r.text, batch[0]);
      for (const p of result.pages) if (got.has(p.n)) { p.text = got.get(p.n); p.kind = 'content'; }
      if (!got.size) failed += batch.length;
    } catch (e) {
      if (e.code === 'rate_limited' || e.code === 'no_key') throw e;
      failed += batch.length;
    }
  }
  return failed;
}

export const pageWord = n => n + (n === 1 ? ' page' : ' pages');

/**
 * A file or pasted text → the body for the notes API, or throws an Error with a plain message.
 * progress(text, 0…1) updates the "reading" row. askOcr() → Promise<boolean> asks before the AI reads scanned pages.
 */
export async function noteFromFile(file, progress) {
  const kind = C.noteKind(file.name);
  const name = file.name;
  if (kind !== 'pdf') {
    progress('Reading ' + name + '…', 0.5);
    const text = await readText(file);
    const sections = C.textSections(text, C.stripExt(name));
    if (!sections.length) throw new Error(name + ' has no text to learn from.');
    return {body: C.noteBody({name, type: kind, source: name, size: file.size, sections}), sample: text.slice(0, 4000), pages: null};
  }
  const {job, result} = await readPdf(file, progress);
  try {
    let readByAI = false, ocrFailed = 0;
    const scanned = result.pages.filter(p => p.kind === 'scanned').length;
    if (scanned) {
      const ok = await confirmWindow({
        title: scanned === result.pages.length || result.scanned ? 'This PDF is scanned' : pageWord(scanned) + ' of this PDF are scanned',
        text: 'The ' + (scanned === 1 ? 'page has' : pageWord(scanned) + ' have') + ' no selectable text. The AI can read the page images and turn them into notes. That takes about ' + Math.ceil(scanned / 4) + (scanned <= 4 ? ' request.' : ' requests.'),
        ok: 'Read with AI', cancel: scanned === result.pages.length ? 'Skip this file' : 'Leave them out',
      });
      if (ok) { ocrFailed = await ocrPages(job, result, C.stripExt(name), progress); readByAI = true; }
      else if (!result.pages.some(p => p.kind === 'content')) throw new Error('Skipped: ' + name + ' is scanned and has no text.');
    }
    const sections = C.pdfSections(result, C.stripExt(name));
    if (!sections.length) throw new Error(name + ' has no text to learn from.');
    const skipped = result.skipped && (result.skipped.blankPages?.length || result.skipped.removed?.length || result.skipped.failed?.length) ? result.skipped : null;
    return {
      body: C.noteBody({name, type: 'pdf', source: name, size: file.size, pages: result.info?.pages || result.pages.length, readByAI, skipped, sections}),
      sample: sections.slice(0, 4).map(s => s.text).join('\n'), pages: result.info?.pages || result.pages.length,
      skippedText: skippedLine(result.skipped, ocrFailed),
    };
  } finally {
    api.del('/api/pdf/' + encodeURIComponent(job)).catch(() => {});
  }
}

/** "Skipped: 12 blank pages, index (pages 480–500)" (NOTE-22). */
export function skippedLine(sk, ocrFailed) {
  if (!sk && !ocrFailed) return '';
  const bits = [];
  if (sk && sk.blankPages && sk.blankPages.length) bits.push(sk.blankPages.length + ' blank ' + (sk.blankPages.length === 1 ? 'page' : 'pages'));
  for (const r of (sk && sk.removed) || []) bits.push(r.what + ' (' + (r.from === r.to ? 'page ' + r.from : 'pages ' + r.from + '–' + r.to) + ')');
  for (const r of (sk && sk.failed) || []) if (r.from) bits.push('pages ' + r.from + '–' + r.to + ' could not be read');
  if (ocrFailed) bits.push(pageWord(ocrFailed) + ' the AI could not read');
  return bits.length ? 'Skipped: ' + bits.join(', ') + '.' : '';
}

/* ---- Adding, replacing, deleting ---- */

export let pendingSeq = 0;
export async function withPending(name, resume, fn) {
  const item = {key: ++pendingSeq, name, text: 'Starting…', pct: 0, resume};
  NotesStore.pending.push(item);
  notesChanged();
  try {
    return await fn((text, pct) => { item.text = text; item.pct = pct; notesChanged(); });
  } finally {
    NotesStore.pending = NotesStore.pending.filter(x => x !== item);
    notesChanged();
  }
}

/** Adds one note file. Same file as an old note: asks "Replace the old note?" (NOTE-20). */
export async function addNoteFile(file) {
  if (!C.noteKind(file.name)) { toast('Only .pdf, .md and .txt files can be notes: ' + file.name); return; }
  const old = NotesStore.notes.find(n => n.source && n.source === file.name);
  if (old && !await confirmWindow({
    title: 'Replace the old note?', ok: 'Replace',
    text: file.name + ' is already in your notes. Replacing it puts the new text in its place and keeps the coverage of sections with the same title.',
  })) return;
  try {
    const made = await withPending(file.name, false, async progress => {
      const r = await noteFromFile(file, progress);
      progress('Saving…', 1);
      r.saved = old ? await api.put('/api/notes/' + encodeURIComponent(old.id), r.body) : await api.post('/api/notes', r.body);
      return r;
    });
    await loadNotes();
    toast(file.name + (old ? ' replaced: coverage kept for sections with the same title.' : ' added: ' + made.saved.sections + (made.saved.sections === 1 ? ' section.' : ' sections.')) + (made.skippedText ? ' ' + made.skippedText : ''));
    if (!old && made.body.type === 'pdf' && C.looksLikeResume(made.sample, made.pages)) offerResume(made.saved);
  } catch (e) {
    toast({text: noteError(e, file.name), ms: 8000});
  }
}

export const noteError = (e, name) => e && e.code === 'too_large' ? name + ' is too big to save in one go. Split it, or add only the chapters you need.' : (e && e.message) || ('Could not add ' + name + '.');

/** NOTE-08: a PDF among the notes looks like a resume. */
export async function offerResume(note) {
  if (!await confirmWindow({
    title: 'This looks like a resume', ok: 'Move to Resume', cancel: 'Keep it in my notes',
    text: note.name + ' looks like a resume. Move it to the Resume section, so the interviewer uses it for you and it is not asked about as study notes?',
  })) return;
  try {
    await api.post('/api/notes/' + encodeURIComponent(note.id) + '/make-resume', {});
    await loadNotes();
    toast('Moved to Resume.');
  } catch (e) { toast(e.message); }
}

/** Adds or replaces the resume: one PDF (NOTE-08). */
export async function setResumeFile(file) {
  if (C.noteKind(file.name) !== 'pdf') { toast('Please add your resume as a PDF.'); return; }
  const had = !!NotesStore.resume;
  try {
    await withPending(file.name, true, async progress => {
      const r = await noteFromFile(file, progress);
      progress('Saving…', 1);
      await api.put('/api/resume', r.body);
    });
    await loadNotes();
    toast(had ? 'Resume replaced.' : 'Resume added.');
  } catch (e) {
    toast({text: noteError(e, file.name), ms: 8000});
  }
}

/* ---- Folders (NOTE-13, NOTE-20) ---- */

/** Everything under a dropped directory entry: [{path, file}] (path starts with the folder name). */
export async function walkEntries(entries) {
  const out = [];
  const readAll = dir => new Promise(res => {
    const rd = dir.createReader(), got = [];
    const next = () => rd.readEntries(b => { if (!b.length) res(got); else { got.push(...b); next(); } }, () => res(got));
    next();
  });
  const walk = async e => {
    if (e.isFile) { const f = await new Promise(res => e.file(res, () => res(null))); if (f) out.push({path: e.fullPath.replace(/^\//, ''), file: f}); }
    else if (e.isDirectory) for (const c of await readAll(e)) await walk(c);
  };
  for (const e of entries) await walk(e);
  return out;
}

/** Adds every note in a folder: [{path, file}] with paths like "prep/core/a.md". Shows a progress window. */
export async function addFolder(list) {
  const cls = C.classifyFolder(list.map(x => ({path: x.path, size: x.file.size, ref: x.file})));
  if (!cls.notes.length) { toast('No notes in ' + cls.name + '. Notes are .md, .txt and PDF files.'); return; }
  let oldNotes = [];
  try { oldNotes = (await api.get('/api/notes', {query: {folder: cls.name}})).notes || []; } catch (e) { toast(e.message); return; }
  const plan = C.folderPlan(cls.notes, oldNotes);
  if (plan.replacing && !await confirmWindow({
    title: 'Replace the old notes?', ok: 'Replace',
    text: 'You added "' + cls.name + '" again: ' + plural(plan.replacing, 'file') + ' match notes you already have' + (plan.adding ? ', and ' + plural(plan.adding, 'file') + ' are new' : '') + '. The new text takes the old one\'s place. Sections with the same title keep their coverage and scores, and the mistakes found in your notes stay.'
      + (plan.kept.length ? ' ' + plural(plan.kept.length, 'old note') + ' are no longer in the folder and stay as they are.' : ''),
  })) return;
  const run = {total: plan.items.length, done: 0, now: '', nowText: '', pct: 0, started: Date.now(), stopped: false, finished: false, added: 0, replaced: 0, failed: [], resumeLike: null, folder: cls.name};
  const skipped = cls.skipped;
  const w = openWindow({title: 'Adding "' + cls.name + '"', sub: 'folder', size: 'small', body: '', onClose: () => { run.stopped = true; }});
  const draw = () => {
    const p = C.folderProgress(run.done, run.total, run.started, Date.now());
    const bad = skipped.map(s => s.path + ' · ' + s.why).concat(run.failed);
    setHtml(w.body, html`<div class="stack" style="gap:6px"><div class="fp-row"><strong>${p.text}</strong><span class="sub">${run.finished ? (run.stopped ? 'stopped' : 'done') : p.eta}</span></div>
  <span class="prog"><span style="width:${Math.round(p.pct * 100)}%"></span></span></div>
  ${run.finished ? html`<div role="status">${run.added ? plural(run.added, 'note') + ' added. ' : ''}${run.replaced ? plural(run.replaced, 'note') + ' replaced. ' : ''}${run.stopped ? 'Stopped before the end. ' : ''}${plan.kept.length ? plural(plan.kept.length, 'older note') + ' no longer in the folder kept.' : ''}</div>`
    : html`<span class="sub" role="status">Now: ${run.now}${run.nowText ? ' · ' + run.nowText : ''}</span>`}
  ${bad.length ? html`<div class="stack" style="gap:6px"><strong style="font-size:14px">Skipped ${plural(bad.length, 'file')}</strong><ul class="skipped">${bad.map(b => html`<li>${b}</li>`)}</ul></div>` : ''}
  <span class="sub">Notes are .md, .txt and PDF, including sub-folders.</span>
  <div class="acts"><button type="button" class="btn ${run.finished ? '' : 'ghost'}" data-act="fstop">${run.finished ? 'Close' : 'Stop'}</button></div>`);
  };
  on(w.body, 'click', '[data-act=fstop]', () => { if (run.finished) w.close(); else { run.stopped = true; draw(); } });
  draw();
  for (const it of plan.items) {
    if (run.stopped) break;
    const base = it.file.path.split('/').pop();
    run.now = base; run.nowText = '';
    draw();
    const file = list.find(x => x.path === it.file.path).file;
    try {
      const made = await withPending(base, false, async progress => {
        const r = await noteFromFile(file, (t, pct) => { if (run.stopped) throw new Error('Stopped.'); progress(t, pct); run.nowText = t; draw(); });
        r.body.source = it.file.path; r.body.folder = cls.name;
        progress('Saving…', 1);
        r.saved = it.old ? await api.put('/api/notes/' + encodeURIComponent(it.old.id), r.body) : await api.post('/api/notes', r.body);
        return r;
      });
      if (it.old) run.replaced++; else run.added++;
      if (!it.old && !run.resumeLike && made.body.type === 'pdf' && C.looksLikeResume(made.sample, made.pages)) run.resumeLike = made.saved;
    } catch (e) {
      if (!run.stopped) run.failed.push(base + ' · ' + noteError(e, base));
    }
    run.done++;
  }
  run.finished = true;
  draw();
  await loadNotes();
  if (run.resumeLike && !run.stopped) offerResume(run.resumeLike);
}

/** Pasted text becomes a note like any other (type "text"). */
export async function addPastedText(title, text) {
  const name = title.trim() || 'Pasted note';
  const sections = C.textSections(text, name);
  if (!sections.length) { toast('There is no text to save.'); return false; }
  try {
    const saved = await api.post('/api/notes', C.noteBody({name, type: 'text', source: '', size: text.length, sections}));
    await loadNotes();
    toast(name + ' added: ' + saved.sections + (saved.sections === 1 ? ' section.' : ' sections.'));
    return true;
  } catch (e) { toast(noteError(e, name)); return false; }
}

export async function setNoteUse(id, use) {
  const n = NotesStore.notes.find(x => x.id === id);
  if (n) n.use = use;
  try { await api.patch('/api/notes/' + encodeURIComponent(id), {use}); } catch (e) { toast(e.message); await loadNotes(); }
}

export async function deleteNote(id) {
  const n = NotesStore.notes.find(x => x.id === id);
  if (!n || !await confirmWindow({title: 'Delete ' + n.name + '?', ok: 'Delete', danger: true, text: 'Its sections and coverage are deleted too. Your scorecards stay.'})) return;
  try {
    await deleteWithUndo('/api/notes/' + encodeURIComponent(id), {text: n.name + ' deleted.', onUndone: loadNotes});
    await loadNotes();
  } catch (e) { toast(e.message); }
}

export async function setResumeUse(use) {
  if (NotesStore.resume) NotesStore.resume.use = use;
  notesChanged();
  try { await api.patch('/api/resume', {use}); } catch (e) { toast(e.message); await loadNotes(); }
}

export async function removeResume() {
  try {
    await deleteWithUndo('/api/resume', {text: 'Resume removed.', onUndone: loadNotes});
    await loadNotes();
  } catch (e) { toast(e.message); }
}

export function openPasteWindow() {
  const w = openWindow({
    title: 'Paste text as a note', sub: 'It is saved like any other note. Headings like # Topic become its topics.', size: 'small',
    body: html`<input class="field" data-f="title" aria-label="Title" placeholder="Title, for example: OS short notes" maxlength="300">
      <textarea class="area" data-f="text" aria-label="Text" placeholder="Paste your notes here."></textarea>`,
    foot: html`<button type="button" class="btn ghost sm" data-close>Cancel</button><button type="button" class="btn sm" data-save disabled>Save note</button>`,
  });
  const text = w.el.querySelector('[data-f=text]'), title = w.el.querySelector('[data-f=title]'), save = w.el.querySelector('[data-save]');
  text.addEventListener('input', () => { save.disabled = !text.value.trim(); });
  save.addEventListener('click', async () => {
    save.disabled = true;
    if (await addPastedText(title.value, text.value)) w.close(); else save.disabled = false;
  });
  title.focus();
}

/* ---- The panels ---- */

export const KIND_LABEL = {pdf: 'PDF', md: 'Markdown', txt: 'Text file', text: 'Pasted text'};
export const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
export const kChars = n => n >= 1000 ? Math.round(n / 100) / 10 + 'k' : String(n);

export function noteRowHtml(n) {
  const asked = NotesStore.coverage[n.id] || 0;
  const meta = [n.pages ? plural(n.pages, 'page') : '', kChars(n.characters) + ' characters', plural(n.sections, 'section') + (chosenFor(n) < n.sections ? ' (' + chosenFor(n) + ' chosen)' : ''), n.readByAI ? 'read from scans' : ''].filter(Boolean).join(' · ');
  return html`<div class="${cls('note', {on: n.use})}" data-id="${n.id}">
  <div class="nhead">
    <input type="checkbox" ${n.use ? raw('checked') : ''} data-act="use" aria-label="Use ${n.name}">
    <div class="nmeta"><strong>${n.name} <span class="k">· ${KIND_LABEL[n.type] || 'Notes'}</span></strong>
      <small>${meta}${asked ? html` · <span class="cov"><span class="bar"><span style="width:${Math.min(100, Math.round(asked / Math.max(1, n.sections) * 100))}%"></span></span> ${asked} of ${plural(n.sections, 'section')} asked</span>` : ''}${n.openIssues ? html` · <span class="bad-t">${plural(n.openIssues, 'possible mistake')}</span>` : ''}</small></div>
    ${n.sections > 1 ? html`<button type="button" class="btn ghost sm" data-act="chapters" aria-label="Chapters of ${n.name}">Chapters</button>` : ''}
    <button type="button" class="btn ghost sm" data-act="delete" aria-label="Delete ${n.name}">Delete</button>
  </div>
  ${n.skipped ? html`<div class="note-skip">${skippedLine(n.skipped, 0)}</div>` : ''}
</div>`;
}

export const readingHtml = p => html`<div class="note"><div class="nhead"><div class="nmeta"><strong>${p.name}</strong></div></div>
  <div class="reading" role="status"><span class="bar"><span style="width:${Math.max(4, Math.round(p.pct * 100))}%"></span></span>${p.text}</div></div>`;

/** The "Your notes" box: drop zone, list, Paste text. Returns {destroy}. */
export function mountNotesPanel(root) {
  const draw = () => {
    const S = NotesStore, rows = S.pending.filter(p => !p.resume);
    setHtml(root, html`<section class="notes-sec" aria-labelledby="nt">
  <div class="boxh"><div class="stack" style="gap:4px"><h2 id="nt">Your notes</h2><span class="sub">Tick the notes the interview asks from.</span></div>
    <div class="row-c"><button type="button" class="btn ghost" data-act="folder">Add folder</button><button type="button" class="btn ghost" data-act="paste">Paste text</button></div></div>
  <button type="button" class="drop" data-act="choose"><strong>Drop notes or a folder here</strong><span>or click to choose · .pdf .md .txt</span></button>
  <input type="file" data-notes-input multiple accept="${NOTE_ACCEPT}" hidden>
  <input type="file" data-folder-input webkitdirectory multiple hidden>
  ${S.failed ? html`<div class="banner bad" role="alert"><strong>Your notes could not be read</strong><span>${S.failed}</span><div><button type="button" class="btn ghost sm" data-act="retry">Try again</button></div></div>` : ''}
  ${!S.loaded && !S.failed ? html`<div class="stack"><span class="sk" style="width:60%"></span><span class="sk" style="width:40%"></span></div>` : ''}
  ${S.notes.map(noteRowHtml)}${rows.map(readingHtml)}
  ${S.loaded && !S.notes.length && !rows.length ? html`<div class="sub dashed-box">No notes yet. Drop a file or paste text: a notes interview needs at least one.</div>` : ''}
  <div class="sub">Notes and scorecards are saved on this computer.</div>
</section>`);
  };
  const addFiles = async files => { for (const f of files) await addNoteFile(f); };   // one after another
  const offs = [
    on(root, 'click', '[data-act=choose]', () => root.querySelector('[data-notes-input]').click()),
    on(root, 'click', '[data-act=paste]', openPasteWindow),
    on(root, 'click', '[data-act=folder]', () => root.querySelector('[data-folder-input]').click()),
    on(root, 'click', '[data-act=chapters]', (e, el) => openChapters(el.closest('.note').dataset.id)),
    on(root, 'change', '[data-folder-input]', (e, el) => { const fs = Array.from(el.files).map(f => ({path: f.webkitRelativePath || f.name, file: f})); el.value = ''; if (fs.length) addFolder(fs); }),
    on(root, 'click', '[data-act=retry]', loadNotes),
    on(root, 'click', '[data-act=delete]', (e, el) => deleteNote(el.closest('.note').dataset.id)),
    on(root, 'change', '[data-act=use]', (e, el) => setNoteUse(el.closest('.note').dataset.id, el.checked)),
    on(root, 'change', '[data-notes-input]', (e, el) => { const fs = Array.from(el.files); el.value = ''; addFiles(fs); }),
  ];
  dropTarget(root, '.drop', addFiles, addFolder);
  const sub = () => { if (document.body.contains(root)) draw(); };
  NotesStore.subs.add(sub);
  draw();
  if (!NotesStore.loaded) loadNotes();
  return {destroy() { NotesStore.subs.delete(sub); offs.forEach(f => f()); }};
}

/** Files dropped on an element matching `sel` inside root. A dropped folder goes to onFolder([{path, file}]) when given. */
export function dropTarget(root, sel, onFiles, onFolder) {
  const over = (e, el, yes) => { e.preventDefault(); el.classList.toggle('over', yes); };
  on(root, 'dragover', sel, (e, el) => over(e, el, true));
  on(root, 'dragleave', sel, (e, el) => over(e, el, false));
  on(root, 'drop', sel, (e, el) => {
    over(e, el, false);
    // entries must be taken now: the drop's data is gone after the first await
    const entries = onFolder ? Array.from(e.dataTransfer.items || []).map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean) : [];
    if (entries.some(x => x.isDirectory)) { walkEntries(entries).then(list => { if (list.length) onFolder(list); }); return; }
    const fs = Array.from(e.dataTransfer.files || []); if (fs.length) onFiles(fs);
  });
}

/** The "Resume" box: one PDF, Replace, Remove, and the "use in interviews" switch (NOTE-08). Returns {destroy}. */
export function mountResumePanel(root) {
  const draw = () => {
    const S = NotesStore, r = S.resume, busy = S.pending.find(p => p.resume);
    setHtml(root, html`<section class="box" aria-labelledby="rs">
  <div class="boxh"><h2 id="rs">Resume</h2>
    ${r ? html`<button type="button" class="sw" role="switch" aria-checked="${r.use ? 'true' : 'false'}" data-act="use"><i aria-hidden="true"></i>Use in interviews</button>` : ''}</div>
  <input type="file" data-resume-input accept=".pdf" hidden>
  ${busy ? html`<div class="reading flat" role="status"><span class="bar"><span style="width:${Math.max(4, Math.round(busy.pct * 100))}%"></span></span>${busy.name}: ${busy.text}</div>` : ''}
  ${r && !busy ? html`<div class="row-c" style="gap:14px"><div class="pdf">PDF</div>
      <div style="flex:1 1 180px;min-width:0"><div style="font-weight:600;font-size:16px;overflow-wrap:anywhere">${r.name}</div><div class="sub">${[r.pages ? plural(r.pages, 'page') : '', plural(r.sections, 'section')].filter(Boolean).join(' · ')}</div></div>
      <button type="button" class="btn ghost" data-act="replace">Replace</button><button type="button" class="btn ghost" data-act="remove">Remove</button></div>
    <div class="sub">${r.use ? 'Phone, email, address and date of birth are removed before it goes to the AI.' : 'Off: the interviewer does not see your resume and asks about you in general.'}</div>` : ''}
  ${!r && !busy ? html`<button type="button" class="drop" data-act="replace"><strong>Add your resume</strong><span>PDF only · one resume</span></button>
    <div class="sub">Without a resume, the interviewer asks about you in general, and HR and Managerial rounds cannot start.</div>` : ''}
</section>`);
  };
  const offs = [
    on(root, 'click', '[data-act=replace]', () => root.querySelector('[data-resume-input]').click()),
    on(root, 'click', '[data-act=remove]', removeResume),
    on(root, 'click', '[data-act=use]', () => setResumeUse(!NotesStore.resume.use)),
    on(root, 'change', '[data-resume-input]', (e, el) => { const f = el.files[0]; el.value = ''; if (f) setResumeFile(f); }),
  ];
  dropTarget(root, '.drop', fs => setResumeFile(fs[0]));
  const sub = () => { if (document.body.contains(root)) draw(); };
  NotesStore.subs.add(sub);
  draw();
  if (!NotesStore.loaded) loadNotes();
  return {destroy() { NotesStore.subs.delete(sub); offs.forEach(f => f()); }};
}
