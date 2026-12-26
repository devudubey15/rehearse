// Notes: splitting text and PDF pages into sections (done once, without AI), the OCR prompt for scanned
// pages, and the small views of the notes the AI gets: titles for the plan, one topic's text per turn
// (docs/product/03-notes.md, "How notes reach the AI").
import * as RC from '../../logic.js';

const {clip} = RC;

/** Markdown → [{title, level, text}] split on #, ## and ### (not inside code fences). Title is the heading path. */
function splitMarkdown(text, name) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let stack = [], buf = [], fence = false;
  const flush = () => {
    const t = buf.join('\n').trim();
    if (t) out.push({title: stack.filter(Boolean).join(' › ') || name, level: stack.filter(Boolean).length, text: t});
    buf = [];
  };
  for (const ln of lines) {
    if (/^\s*(```|~~~)/.test(ln)) fence = !fence;
    const m = !fence && /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(ln);
    if (m) { flush(); const lv = m[1].length; stack = stack.slice(0, lv - 1); stack[lv - 1] = m[2].replace(/[*_`]/g, '').trim(); }
    buf.push(ln);
  }
  flush();
  return out;
}

/** Splits text into parts of at most max chars, on blank lines where it can. */
function splitLong(text, max) {
  const parts = [];
  let cur = '';
  for (const p of String(text).split(/\n{2,}/)) {
    const pieces = p.length > max ? p.match(new RegExp('[\\s\\S]{1,' + max + '}', 'g')) : [p];
    for (const q of pieces) {
      if (cur && cur.length + q.length + 2 > max) { parts.push(cur); cur = ''; }
      cur = cur ? cur + '\n\n' + q : q;
    }
  }
  if (cur.trim()) parts.push(cur);
  return parts;
}

/** Splits big sections and joins small neighbours, so every section is min…max chars where possible. */
function pack(secs, min, max) {
  const out = [], res = [];
  for (const s of secs) {
    const parts = s.text.length > max ? splitLong(s.text, max) : [s.text];
    parts.forEach((t, i) => out.push({title: parts.length > 1 ? s.title + ' (' + (i + 1) + '/' + parts.length + ')' : s.title, level: s.level || 0, text: t}));
  }
  for (const s of out) {
    const last = res[res.length - 1];
    if (last && (last.text.length < min || s.text.length < min) && last.text.length + s.text.length + 2 <= max) {
      last.text += '\n\n' + s.text;
      if (last.title !== s.title) last.title = clip(last.title + ' · ' + s.title, 120);
    } else res.push({title: clip(s.title, 120), level: s.level || 0, text: s.text});
  }
  return res;
}

/** .md, .txt and pasted text → sections [{title, level, text}] of 800–6000 chars. */
const chunkText = (text, name) => pack(splitMarkdown(text, name), 800, 6000);

/** PDF page texts → sections [{title, text, pages: [first, last]}] of about max chars, titled with the page range. */
function chunkPages(pages, name, max) {
  max = max || 5000;
  const out = [];
  let cur = '', from = 0, to = 0;
  const push = () => {
    if (!cur) return;
    const head = (cur.split('\n').find(l => l.trim().length > 3) || '').trim();
    const title = clip(name + ' · p.' + from + (to > from ? '–' + to : '') + (head ? ' · ' + head : ''), 110);
    const parts = cur.length > max * 1.5 ? splitLong(cur, max) : [cur];
    parts.forEach((t, i) => out.push({title: parts.length > 1 ? title + ' (' + (i + 1) + '/' + parts.length + ')' : title, level: 0, text: t, pages: [from, to]}));
    cur = '';
  };
  pages.forEach((p, i) => {
    const t = String(p || '').trim();
    if (!t) return;
    if (cur && cur.length + t.length + 2 > max) push();
    if (!cur) from = i + 1;
    cur = cur ? cur + '\n\n' + t : t;
    to = i + 1;
  });
  push();
  return out;
}

/** True when the pages carry almost no text (a scanned PDF that needs OCR, NOTE-04). */
function looksScanned(pages) {
  if (!pages.length) return false;
  const chars = pages.reduce((s, p) => s + String(p || '').replace(/\s+/g, '').length, 0);
  return chars / pages.length < 40;
}

function buildOcrPrompt(name, from, to) {
  return 'These images are pages ' + from + '–' + to + ' of the study notes "' + name + '", in order. Transcribe all readable text faithfully as Markdown: keep headings, lists, tables and code. Do not summarise, translate or add anything. Start each page with a line "## Page N" using its page number. If a page has no readable text, write only that line.';
}

/**
 * The titles the plan prompt gets (NOTE-17: titles only, never the text). sections: [{key, title}].
 * When the list is longer than cap chars, sections under the same first two title parts are grouped
 * into one line with a group key ("g1"); groups maps each group key to its section keys, so a plan
 * that picks a group still gets every section (SETUP-14: none is left out).
 */
function outlineFor(sections, cap) {
  cap = cap || 30000;
  const line = s => '[' + s.key + '] ' + clip(s.title, 140);
  const full = sections.map(line).join('\n');
  if (full.length <= cap) return {text: full, groups: {}, grouped: false};
  const order = [], by = {};
  for (const s of sections) {
    const head = String(s.title).split(' › ').slice(0, 2).join(' › ');
    if (!by[head]) { by[head] = []; order.push(head); }
    by[head].push(s.key);
  }
  const groups = {};
  const lines = order.map((head, i) => {
    const keys = by[head];
    if (keys.length === 1) return '[' + keys[0] + '] ' + clip(head, 140);
    groups['g' + (i + 1)] = keys;
    return '[g' + (i + 1) + '] ' + clip(head, 140) + ' (' + keys.length + ' sections)';
  });
  let text = lines.join('\n');
  if (text.length > cap) text = clip(text, cap);
  return {text, groups, grouped: true};
}

/** One topic's notes for a prompt: its sections as "## title\ntext", cut to cap chars. byKey: {key: {title, text}}. */
function excerptFor(keys, byKey, cap) {
  const t = (keys || []).map(k => byKey && byKey[k]).filter(Boolean).map(c => '## ' + c.title + '\n' + c.text).join('\n\n');
  return clip(t, cap == null ? 12000 : cap);
}

/** SETUP-14 estimate before the start, without AI: about 3 sections per topic, ~4 minutes per topic (draft). */
function untilDoneEstimate(sectionCount) {
  const topics = Math.max(1, Math.ceil((sectionCount || 0) / 3));
  return {topics, minutes: topics * 4, tooLong: topics * 4 > 240};
}

/* ---- Notes → the body of POST /api/notes (docs/api/01-notes.md, 09-pdf.md) ---- */

const NOTE_TYPES = {md: 'md', markdown: 'md', txt: 'txt', pdf: 'pdf'};
/** 'pdf', 'md' or 'txt' from a file name; null for anything else (NOTE-01: notes are only these three). */
function noteKind(fileName) {
  const m = /\.([A-Za-z0-9]+)$/.exec(String(fileName || ''));
  return m ? NOTE_TYPES[m[1].toLowerCase()] || null : null;
}
const stripExt = name => String(name || '').replace(/\.[A-Za-z0-9]+$/, '');

/** Sections from chunkText, with `parent` (index) found from the title path and level at least 1. */
function textSections(text, name) {
  const secs = chunkText(text, name).map(s => ({title: s.title, level: Math.max(1, s.level || 1), parent: null, pages: null, text: s.text}));
  const at = new Map();
  secs.forEach((s, i) => { if (!at.has(s.title)) at.set(s.title, i); });
  secs.forEach((s, i) => {
    const parts = s.title.split(' › ');
    if (parts.length > 1) { const p = at.get(parts.slice(0, -1).join(' › ')); if (p !== undefined && p < i) s.parent = p; }
  });
  return secs;
}

/**
 * The sections of a PDF from GET /api/pdf/{job}/result (+ OCR text added to result.pages).
 * With an outline (bookmarks or table of contents): one section per entry, titled with its path
 * ("Collections › HashMap"), holding the text of its pages; a chapter that only has sub-sections keeps an empty text.
 * Without one: page groups from chunkPages. Entries with no text and no text below them are dropped.
 */
function pdfSections(result, name) {
  const pages = (result && result.pages) || [];
  const total = pages.reduce((m, p) => Math.max(m, p.n || 0), 0);
  const byPage = new Map();
  for (const p of pages) if (p.text && String(p.text).trim()) byPage.set(p.n, String(p.text).trim());
  const textOf = (a, b) => { const t = []; for (let n = a; n <= b; n++) if (byPage.has(n)) t.push(byPage.get(n)); return t.join('\n\n'); };
  const outline = ((result && result.outline) || []).filter(o => o && o.title && o.page >= 1 && o.page <= Math.max(total, 1));
  if (!outline.length) {
    const arr = []; for (let n = 1; n <= total; n++) arr.push(byPage.get(n) || '');
    return chunkPages(arr, name).map(s => ({title: s.title, level: 1, parent: null, pages: s.pages, text: s.text}));
  }
  const out = [], stack = [];
  const add = (title, level, parent, pg, text) => {
    const parts = text.length > 6000 ? splitLong(text, 5000) : [text];
    const first = out.length;
    parts.forEach((t, i) => out.push({title: clip(parts.length > 1 ? title + ' (' + (i + 1) + '/' + parts.length + ')' : title, 300), level, parent, pages: pg, text: t}));
    return first;
  };
  const head = outline[0].page > 1 ? textOf(1, outline[0].page - 1) : '';
  if (head) add(clip(name + ' · start', 120), 1, null, [1, outline[0].page - 1], head);
  outline.forEach((o, i) => {
    const lvl = Math.max(1, o.level || 1);
    while (stack.length && stack[stack.length - 1].level >= lvl) stack.pop();
    const parent = stack.length ? stack[stack.length - 1].idx : null;
    const next = i + 1 < outline.length ? outline[i + 1].page : total + 1;
    const end = next > o.page ? next - 1 : o.page - 1;   // a heading sharing its page with the next one is just a heading
    const path = stack.map(x => x.title).concat(clip(o.title, 120)).join(' › ');
    const idx = add(path, stack.length + 1, parent, [o.page, Math.max(o.page, end)], end >= o.page ? textOf(o.page, end) : '');
    stack.push({level: lvl, idx, title: clip(o.title, 120)});
  });
  // keep sections with text, and the ancestors of those
  const keep = out.map(s => !!s.text.trim());
  for (let i = out.length - 1; i >= 0; i--) if (keep[i] && out[i].parent !== null) keep[out[i].parent] = true;
  const remap = new Map();
  let k = 0;
  out.forEach((s, i) => { if (keep[i]) remap.set(i, k++); });
  return out.filter((s, i) => keep[i]).map(s => Object.assign(s, {parent: s.parent === null ? null : remap.get(s.parent)}));
}

/** The AI's "## Page N" reply for scanned pages → Map page → text (OCR, NOTE-04). A reply without markers belongs to `first`. */
function parseOcrPages(text, first) {
  const out = new Map();
  const parts = String(text || '').split(/^##\s*Page\s+(\d+)\s*$/mi);
  if (parts.length === 1) { if (parts[0].trim()) out.set(first, parts[0].trim()); return out; }
  for (let i = 1; i < parts.length; i += 2) { const t = (parts[i + 1] || '').trim(); if (t) out.set(+parts[i], t); }
  return out;
}

/** NOTE-08: does this file look like a resume (a short document with an email or phone and resume headings)? */
function looksLikeResume(text, pageCount) {
  const t = String(text || '');
  if (pageCount && pageCount > 4) return false;
  const heads = ['experience', 'education', 'skills', 'projects', 'summary', 'objective', 'certifications', 'work history', 'achievements']
    .filter(h => new RegExp('^\\s*#*\\s*' + h + '\\b', 'mi').test(t)).length;
  const contact = /[\w.+-]+@[\w-]+\.[\w.]+/.test(t) || /(\+?\d[\d\s().-]{8,}\d)/.test(t);
  return heads >= 3 && contact;
}

/** The body for POST /api/notes (or PUT /api/notes/{id}, PUT /api/resume). */
function noteBody({name, type, source, folder, size, pages, readByAI, skipped, sections, use}) {
  return {name: clip(name, 300), type, source: clip(source || '', 1000), folder: folder || null, size: size || 0, pages: pages || null,
    readByAI: !!readByAI, skipped: skipped || null, use: use !== false, sections};
}

export {
  splitMarkdown, splitLong, pack, chunkText, chunkPages, looksScanned, buildOcrPrompt, outlineFor, excerptFor,
  untilDoneEstimate, noteKind, stripExt, textSections, pdfSections, parseOcrPages, looksLikeResume, noteBody,
};
