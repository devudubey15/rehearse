// Tests for turning files into the body of POST /api/notes (src/js/core/40-notes.js, "Notes → the body").
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {buildCore} from '../build.mjs';

const ctx = {};
vm.createContext(ctx);
vm.runInContext(buildCore(), ctx);
const C = ctx.RehearseCore;
const J = v => JSON.parse(JSON.stringify(v));   // objects from the vm context → plain, for deepEqual

test('noteKind: only pdf, md and txt', () => {
  assert.equal(C.noteKind('a.PDF'), 'pdf');
  assert.equal(C.noteKind('notes.md'), 'md');
  assert.equal(C.noteKind('x.markdown'), 'md');
  assert.equal(C.noteKind('x.txt'), 'txt');
  assert.equal(C.noteKind('x.docx'), null);
  assert.equal(C.noteKind('noext'), null);
  assert.equal(C.stripExt('Java notes.md'), 'Java notes');
});

test('textSections: parent index from the title path, level at least 1', () => {
  const md = '# Collections\n' + 'List and set basics. '.repeat(60) + '\n## HashMap\n' + 'A HashMap stores pairs. '.repeat(60) + '\n## TreeMap\n' + 'Sorted by key. '.repeat(80);
  const s = C.textSections(md, 'Java');
  assert.ok(s.length >= 2);
  assert.ok(s.every(x => x.level >= 1 && x.pages === null));
  const hm = s.findIndex(x => x.title === 'Collections › HashMap');
  assert.ok(hm > 0);
  assert.equal(s[hm].parent, s.findIndex(x => x.title === 'Collections'));
  assert.equal(s[0].parent, null);
  assert.deepEqual(J(C.textSections('   \n  ', 'x')), []);
});

const page = (n, text, kind = 'content') => ({n, text, kind});

test('pdfSections with an outline: path titles, parents, page ranges, empty chapter heading kept', () => {
  const result = {
    pages: [page(1, 'Intro text'), page(2, 'HashMap text'), page(3, 'TreeMap text'), page(4, ''), page(5, 'Threads text')],
    outline: [{title: 'Collections', page: 2, level: 1}, {title: 'HashMap', page: 2, level: 2}, {title: 'TreeMap', page: 3, level: 2}, {title: 'Threads', page: 5, level: 1}],
  };
  const s = C.pdfSections(result, 'Core Java');
  assert.deepEqual(J(s.map(x => x.title)), ['Core Java · start', 'Collections', 'Collections › HashMap', 'Collections › TreeMap', 'Threads']);
  assert.equal(s[1].text, '');                     // the chapter heading shares page 2 with its first section
  assert.equal(s[2].text, 'HashMap text');
  assert.equal(s[3].text, 'TreeMap text');         // page 4 is empty
  assert.deepEqual(J(s[3].pages), [3, 4]);
  assert.equal(s[2].parent, 1);
  assert.equal(s[3].parent, 1);
  assert.equal(s[1].parent, null);
  assert.equal(s[2].level, 2);
});

test('pdfSections drops headings with no text below them and fixes the parent indexes', () => {
  const result = {pages: [page(1, ''), page(2, 'Body two'), page(3, 'Body three')], outline: [
    {title: 'Empty', page: 1, level: 1}, {title: 'Real', page: 2, level: 1}, {title: 'Sub', page: 3, level: 2}]};
  const s = C.pdfSections(result, 'B');
  assert.deepEqual(J(s.map(x => x.title)), ['Real', 'Real › Sub']);
  assert.equal(s[1].parent, 0);
});

test('pdfSections without an outline groups pages; a long section is split into parts', () => {
  const long = 'word '.repeat(5000);
  const flat = C.pdfSections({pages: [page(1, 'First page text'), page(2, 'Second page text')], outline: []}, 'Doc');
  assert.equal(flat.length, 1);
  assert.deepEqual(J(flat[0].pages), [1, 2]);
  assert.equal(flat[0].level, 1);
  const big = C.pdfSections({pages: [page(1, long)], outline: [{title: 'Chapter', page: 1, level: 1}]}, 'Doc');
  assert.ok(big.length > 1);
  assert.match(big[0].title, /\(1\/\d+\)$/);
  assert.ok(big.every(x => x.text.length <= 6000));
  assert.deepEqual(J(C.pdfSections({pages: [page(1, '', 'blank')], outline: []}, 'x')), []);
});

test('parseOcrPages reads "## Page N" blocks', () => {
  const m = C.parseOcrPages('## Page 3\nFirst\n\n## Page 4\nSecond line\nmore\n## Page 5\n', 3);
  assert.equal(m.get(3), 'First');
  assert.equal(m.get(4), 'Second line\nmore');
  assert.equal(m.has(5), false);
  assert.equal(C.parseOcrPages('just text', 7).get(7), 'just text');
});

test('looksLikeResume needs contact details and several resume headings, and a short file', () => {
  const r = 'Asha Rao\nasha@example.com\n\nSummary\nBackend developer.\n\nExperience\nAcme 2022-2025\n\nEducation\nBTech\n\nSkills\nJava';
  assert.equal(C.looksLikeResume(r, 2), true);
  assert.equal(C.looksLikeResume(r, 30), false);
  assert.equal(C.looksLikeResume('Chapter 1\nThe Java memory model.', 3), false);
  assert.equal(C.looksLikeResume('Experience\nEducation\nSkills', 1), false);   // no contact line
});

test('noteBody has the fields of POST /api/notes and clips long names', () => {
  const b = C.noteBody({name: 'n'.repeat(400), type: 'md', source: 'a.md', size: 5, sections: [{title: 't', level: 1, parent: null, pages: null, text: 'x'}]});
  assert.equal(b.name.length, 300);
  assert.equal(b.use, true);
  assert.equal(b.folder, null);
  assert.equal(b.pages, null);
  assert.equal(b.readByAI, false);
  assert.equal(b.sections.length, 1);
});
