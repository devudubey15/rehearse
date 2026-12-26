// Big notes (NOTE-13, NOTE-15, NOTE-16, NOTE-18, NOTE-20): sorting a dropped folder into notes and skipped files,
// matching it against the old import, and the Chapters window's tree (rows, ticks, numbers). No DOM, no network.
const list = v => (Array.isArray(v) ? v : []);
const plur = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const lastPart = t => String(t || '').split(' › ').pop();

/**
 * Files of a dropped folder ([{path, size}], path like "prep/core/a.md") → {name, notes, skipped}.
 * Notes are .md, .txt and PDF; Word files and everything else are skipped with a reason (NOTE-13). Hidden files and folders are left out.
 */
function classifyFolder(files) {
  const notes = [], skipped = [];
  let name = '';
  for (const f of list(files)) {
    const path = String(f.path || f.name || '');
    const parts = path.split('/').filter(Boolean);
    if (!name && parts.length > 1) name = parts[0];
    if (parts.some(p => p.startsWith('.'))) continue;
    const m = /\.([A-Za-z0-9]+)$/.exec(path);
    const ext = m ? m[1].toLowerCase() : '';
    const kind = ext === 'pdf' ? 'pdf' : ext === 'md' || ext === 'markdown' ? 'md' : ext === 'txt' ? 'txt' : null;
    if (kind) notes.push({path, kind, size: f.size || 0, ref: f.ref});
    else skipped.push({path: parts[parts.length - 1] || path, why: ext === 'docx' || ext === 'doc' ? 'Word files are not read; save it as PDF' : 'not a note'});
  }
  notes.sort((a, b) => a.path.localeCompare(b.path));
  return {name: name || 'Folder', notes, skipped};
}

/**
 * The folder against the notes already saved from a folder of the same name (NOTE-20):
 * each file with the same `source` replaces its old note; old notes that are not in the folder any more are kept.
 */
function folderPlan(notes, oldNotes) {
  const bySource = new Map();
  for (const o of list(oldNotes)) if (o && o.source) bySource.set(o.source, o);
  const items = list(notes).map(n => ({file: n, old: bySource.get(n.path) || null}));
  const inFolder = new Set(items.map(i => i.file.path));
  return {items, replacing: items.filter(i => i.old).length, adding: items.filter(i => !i.old).length,
    kept: list(oldNotes).filter(o => o && !inFolder.has(o.source))};
}

/** "9 of 13 files" and "about 1 min left" for the folder progress window. */
function folderProgress(done, total, startedAt, now) {
  const left = total - done;
  let eta = '';
  if (done > 0 && left > 0) {
    const sec = Math.round(((now - startedAt) / done) * left / 1000);
    eta = sec < 45 ? 'less than a minute left' : 'about ' + Math.max(1, Math.round(sec / 60)) + ' min left';
  }
  return {text: done + ' of ' + plur(total, 'file'), eta, pct: total ? done / total : 0};
}

/* ---- The Chapters window ---- */

/** GET /api/notes/{id}/sections (+ coverage sections map) → rows with kids, own ticks and coverage. */
function chapterModel(sections, cov) {
  const covMap = cov || {};
  const rows = list(sections).map(s => ({
    id: s.id, level: s.level || 1, parent: s.parent || null, full: s.title, title: lastPart(s.title), pages: s.pages || null,
    use: s.use !== false, chars: s.characters || 0, cov: covMap[s.id] || null, kids: [],
  }));
  const byId = new Map(rows.map(r => [r.id, r]));
  for (const r of rows) { const p = r.parent && byId.get(r.parent); if (p) p.kids.push(r.id); else r.parent = null; }
  return {rows, byId};
}

const descendants = (model, id) => {
  const out = [], walk = i => { const r = model.byId.get(i); if (r) for (const k of r.kids) { out.push(k); walk(k); } };
  walk(id);
  return out;
};
const ancestors = (model, id) => {
  const out = [];
  for (let r = model.byId.get(id); r && r.parent; r = model.byId.get(r.parent)) out.push(r.parent);
  return out;
};

/** Ticking a chapter ticks everything in it; unticking unticks everything in it; ticking a part also ticks the chapters above it. Returns {id: bool} of what changes. */
function setUse(model, id, on) {
  const ids = [id].concat(descendants(model, id));
  if (on) ids.push(...ancestors(model, id));
  const changes = {};
  for (const i of ids) { const r = model.byId.get(i); if (r && r.use !== on) changes[i] = on; }
  return changes;
}

/** A chapter ticked while some part inside it is not. */
const isPartial = (model, id) => { const r = model.byId.get(id); return !!r && r.use && descendants(model, id).some(i => !model.byId.get(i).use); };

/** Rows to draw now: every row whose chapters above it are all open. */
function visibleRows(model, open) {
  const out = [];
  for (const r of model.rows) {
    let ok = true;
    for (const a of ancestors(model, r.id)) if (!open.has(a)) { ok = false; break; }
    if (ok) out.push(r);
  }
  return out;
}

const pageLabel = p => (p && p[0] ? 'p. ' + (p[1] > p[0] ? p[0] + '–' + p[1] : p[0]) : '');

/** The three numbers on top: chapters in the syllabus, pages (or characters) chosen, sections covered. */
function chapterStats(model) {
  const top = model.rows.filter(r => !r.parent);
  const used = model.rows.filter(r => r.use);
  const pages = used.reduce((a, r) => a + (r.pages ? Math.max(0, r.pages[1] - r.pages[0] + 1) : 0), 0);
  const withText = used.filter(r => r.chars > 0);
  return {chapters: top.length, chaptersOn: top.filter(r => r.use).length, pages, chars: used.reduce((a, r) => a + r.chars, 0),
    sections: withText.length, covered: withText.filter(r => r.cov).length, hasPages: model.rows.some(r => r.pages)};
}

const WEAK_AT = 2;   // a section whose last question scored 2 of 5 or less is weak
const isWeak = r => !!(r.cov && typeof r.cov.lastScore === 'number' && r.cov.lastScore <= WEAK_AT);

/** The text at the right of a row: "not in syllabus", "not asked yet", "covered · 4/5", "2 of 5 covered". */
function coverText(model, id) {
  const r = model.byId.get(id);
  if (!r.use) return 'not in syllabus';
  if (r.kids.length) {
    const all = [r].concat(descendants(model, id).map(i => model.byId.get(i))).filter(x => x.use && x.chars > 0);
    if (!all.length) return 'no text';
    const done = all.filter(x => x.cov).length;
    return done ? done + ' of ' + all.length + ' covered' : 'not asked yet';
  }
  if (!r.chars) return 'no text';
  if (!r.cov) return 'not asked yet';
  const s = typeof r.cov.lastScore === 'number' ? ' · ' + r.cov.lastScore + '/5' : '';
  return 'covered' + s + (isWeak(r) ? ' · weak' : '');
}

/** The sentence under the title: "480 pages · 14 chapters, from the PDF's bookmarks". */
function chapterSub(note, model) {
  const top = model.rows.filter(r => !r.parent).length;
  const from = note.type === 'pdf' ? (model.rows.some(r => r.pages && r.level > 1) || top > 1 ? ", from the PDF's bookmarks or contents" : ', grouped by pages') : note.type === 'text' ? '' : ', from the headings';
  return [note.pages ? plur(note.pages, 'page') : '', plur(top, 'chapter') + from].filter(Boolean).join(' · ');
}

/** Sections ticked that have text, for the Prepare estimate. */
const chosenSections = model => model.rows.filter(r => r.use && r.chars > 0).length;

export {
  classifyFolder, folderPlan, folderProgress, chapterModel, setUse as chapterSetUse,
  isPartial as chapterPartial, visibleRows as chapterVisible, chapterStats, coverText as chapterCover,
  chapterSub, chosenSections, pageLabel, isWeak as sectionWeak,
};
