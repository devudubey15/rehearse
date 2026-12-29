// The Chapters window (board NotesChapters; NOTE-15, NOTE-16, NOTE-18): a note's topic tree with ticks and coverage.
// Only titles are read (GET /api/notes/{id}/sections), so a 500-page book opens fast. Save sends only what changed.
import * as C from '../../logic.js';
import {setHtml, on, html, raw, cls} from '../../shared/util.js';
import {api} from '../../shared/api.js';
import {toast, openWindow} from '../../shared/ui.js';
import {NotesStore, notesChanged, skippedLine} from './notes.js';


export async function openChapters(noteId) {
  const note = NotesStore.notes.find(n => n.id === noteId);
  if (!note) return;
  const w = openWindow({title: note.name, sub: 'Reading the chapters…', body: html`<div class="stack"><span class="sk" style="width:60%"></span><span class="sk" style="width:40%"></span></div>`,
    foot: html`<span class="sub ch-note">For the plan the AI sees only the titles. A part's text goes to the AI only when that part starts.</span>
      <span class="sub bad-t" data-r="none" role="status" hidden>Tick at least one chapter.</span>
      <button type="button" class="btn ghost" data-act="all">Tick all</button><button type="button" class="btn ghost" data-close>Cancel</button><button type="button" class="btn" data-act="save" disabled>Save syllabus</button>`});
  let model, orig;
  try {
    const [secs, cov] = await Promise.all([
      api.get('/api/notes/' + encodeURIComponent(noteId) + '/sections'),
      api.get('/api/coverage', {query: {note: noteId}}).catch(() => ({sections: {}})),
    ]);
    model = C.chapterModel(secs.sections, cov.sections);
  } catch (e) {
    setHtml(w.body, html`<div class="banner bad" role="alert"><strong>The chapters could not be read</strong><span>${e.message || 'Try again.'}</span></div>`);
    return;
  }
  orig = new Map(model.rows.map(r => [r.id, r.use]));
  const open = new Set(model.rows.length <= 40 ? model.rows.filter(r => r.kids.length).map(r => r.id) : []);
  const subEl = w.el.querySelector('.win-head .help');

  const draw = () => {
    const st = C.chapterStats(model), rows = C.chapterVisible(model, open);
    const dirty = model.rows.filter(r => orig.get(r.id) !== r.use).length;
    if (subEl) subEl.textContent = C.chapterSub(note, model);
    setHtml(w.body, html`<div class="ch-stats">
  <div><strong>${st.chaptersOn} of ${st.chapters}</strong><div class="sub">chapters in the syllabus</div></div>
  <div><strong>${st.hasPages ? st.pages : st.chars >= 1000 ? Math.round(st.chars / 100) / 10 + 'k' : st.chars}</strong><div class="sub">${st.hasPages ? 'pages chosen' : 'characters chosen'}</div></div>
  <div style="min-width:220px"><strong>${st.covered} of ${st.sections}</strong><div class="sub ch-covbar">sections covered <span class="prog"><span style="width:${st.sections ? Math.round(st.covered / st.sections * 100) : 0}%"></span></span></div></div>
</div>
${note.skipped ? html`<div class="ch-skip">${skippedLine(note.skipped, 0).replace(/^Skipped:/, 'Skipped without AI:')}</div>` : ''}
<ul class="tree" aria-label="Chapters and sections">${rows.map(r => {
  const weak = C.sectionWeak(r), off = !r.use, kids = r.kids.length;
  return html`<li class="${cls('', {sub: r.level > 1})}" style="${r.level > 2 ? 'padding-left:' + (34 + (r.level - 2) * 22) + 'px' : ''}">
  ${kids ? html`<button type="button" class="chv" data-tw="${r.id}" aria-expanded="${open.has(r.id) ? 'true' : 'false'}" aria-label="${open.has(r.id) ? 'Hide' : 'Show'} the parts of ${r.title}">${open.has(r.id) ? '▾' : '›'}</button>` : r.level === 1 ? html`<span class="chv" aria-hidden="true"></span>` : ''}
  <input type="checkbox" data-tick="${r.id}" ${r.use ? raw('checked') : ''} ${C.chapterPartial(model, r.id) ? raw('data-partial') : ''} aria-label="${r.title}">
  <span class="tn"><span class="${cls('', {off})}">${r.title}</span>${r.pages ? html`<span class="pg">${C.pageLabel(r.pages)}</span>` : ''}</span>
  <span class="${cls('cov', {weak: weak && r.use})}">${C.chapterCover(model, r.id)}</span></li>`;
})}</ul>
${!model.rows.length ? html`<div class="sub dashed-box">This note has no sections.</div>` : ''}
`);
    w.el.querySelector('[data-act=save]').disabled = !(dirty && st.sections);
    w.el.querySelector('[data-r=none]').hidden = st.sections !== 0;
    w.body.querySelectorAll('input[data-partial]').forEach(i => { i.indeterminate = true; });
  };

  const set = (id, on) => { for (const [i, v] of Object.entries(C.chapterSetUse(model, id, on))) model.byId.get(i).use = v; };
  on(w.body, 'click', '[data-tw]', (e, el) => { const id = el.dataset.tw; open.has(id) ? open.delete(id) : open.add(id); draw(); });
  on(w.body, 'change', '[data-tick]', (e, el) => { set(el.dataset.tick, el.checked); draw(); });
  on(w.el, 'click', '[data-act=all]', () => { model.rows.forEach(r => { r.use = true; }); draw(); });
  on(w.el, 'click', '[data-act=save]', async (e, el) => {
    el.disabled = true;
    const changes = {};
    model.rows.forEach(r => { if (orig.get(r.id) !== r.use) changes[r.id] = r.use; });
    try {
      await api.patch('/api/notes/' + encodeURIComponent(noteId) + '/sections', {use: changes});
      NotesStore.chosen[noteId] = {n: C.chosenSections(model), at: note.updatedAt, all: model.rows.every(r => r.use)};
      NotesStore.sizes[noteId] = {at: note.updatedAt, chars: model.rows.filter(r => r.use && r.chars > 0).map(r => r.chars)};
      notesChanged();
      toast('Syllabus saved: ' + C.chosenSections(model) + ' sections chosen in ' + note.name + '.');
      w.close();
    } catch (err) { toast(err.message || 'Could not save the syllabus.'); el.disabled = false; }
  });
  draw();
}
