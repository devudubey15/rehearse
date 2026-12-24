// Tests for core/90-chapters.js: folder sorting, the folder against the old import, the Chapters tree.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {buildCore} from '../build.mjs';

const ctx = {};
vm.createContext(ctx);
vm.runInContext(buildCore(), ctx);
const C = ctx.RehearseCore;
const J = v => JSON.parse(JSON.stringify(v));

test('classifyFolder: notes, skipped with reasons, hidden files left out', () => {
  const r = J(C.classifyFolder([
    {path: 'prep/b/Spring.pdf', size: 5}, {path: 'prep/a.md', size: 1}, {path: 'prep/c.TXT', size: 1},
    {path: 'prep/HR.docx', size: 1}, {path: 'prep/build.gradle', size: 1}, {path: 'prep/.git/x.md', size: 1}, {path: 'prep/.hidden.md', size: 1},
  ]));
  assert.equal(r.name, 'prep');
  assert.deepEqual(r.notes.map(n => n.path), ['prep/a.md', 'prep/b/Spring.pdf', 'prep/c.TXT']);
  assert.deepEqual(r.notes.map(n => n.kind), ['md', 'pdf', 'txt']);
  assert.deepEqual(r.skipped, [
    {path: 'HR.docx', why: 'Word files are not read; save it as PDF'},
    {path: 'build.gradle', why: 'not a note'},
  ]);
});

test('folderPlan: same source replaces, new files are added, missing ones are kept', () => {
  const notes = [{path: 'prep/a.md'}, {path: 'prep/b.md'}];
  const old = [{id: '1', source: 'prep/a.md'}, {id: '2', source: 'prep/gone.md'}];
  const p = J(C.folderPlan(notes, old));
  assert.equal(p.replacing, 1);
  assert.equal(p.adding, 1);
  assert.equal(p.items[0].old.id, '1');
  assert.equal(p.items[1].old, null);
  assert.deepEqual(p.kept.map(o => o.id), ['2']);
});

test('folderProgress: counts and the time left', () => {
  assert.equal(C.folderProgress(0, 13, 0, 1000).eta, '');
  const p = C.folderProgress(9, 13, 0, 90000);
  assert.equal(p.text, '9 of 13 files');
  assert.equal(p.eta, 'less than a minute left');
  assert.equal(C.folderProgress(1, 13, 0, 60000).eta, 'about 12 min left');
});

const secs = [
  {id: 'n-0', parent: null, level: 1, title: 'Joins', pages: [53, 60], use: true, characters: 100},
  {id: 'n-1', parent: 'n-0', level: 2, title: 'Joins › Inner join', pages: [61, 70], use: true, characters: 500},
  {id: 'n-2', parent: 'n-0', level: 2, title: 'Joins › Self join', pages: [71, 80], use: true, characters: 500},
  {id: 'n-3', parent: null, level: 1, title: 'Triggers', pages: [90, 99], use: false, characters: 900},
];
const cov = {'n-1': {asked: 2, lastScore: 2}, 'n-0': {asked: 1, lastScore: 4}};

test('chapterModel: titles, kids, rows in order', () => {
  const m = C.chapterModel(secs, cov);
  assert.equal(m.rows.length, 4);
  assert.equal(m.rows[1].title, 'Inner join');
  assert.deepEqual(J(m.rows[0].kids), ['n-1', 'n-2']);
});

test('chapterSetUse: a chapter takes its parts with it; a part brings its chapter', () => {
  const m = C.chapterModel(secs, cov);
  assert.deepEqual(J(C.chapterSetUse(m, 'n-0', false)), {'n-0': false, 'n-1': false, 'n-2': false});
  assert.deepEqual(J(C.chapterSetUse(m, 'n-3', true)), {'n-3': true});
  const m2 = C.chapterModel(secs.map(s => ({...s, use: false})), {});
  assert.deepEqual(J(C.chapterSetUse(m2, 'n-2', true)), {'n-2': true, 'n-0': true});
});

test('chapterPartial and visibleRows', () => {
  const m = C.chapterModel(secs, cov);
  assert.equal(C.chapterPartial(m, 'n-0'), false);
  m.byId.get('n-2').use = false;
  assert.equal(C.chapterPartial(m, 'n-0'), true);
  assert.deepEqual(J(C.chapterVisible(m, new Set()).map(r => r.id)), ['n-0', 'n-3']);
  assert.deepEqual(J(C.chapterVisible(m, new Set(['n-0'])).map(r => r.id)), ['n-0', 'n-1', 'n-2', 'n-3']);
});

test('chapterStats: chapters, pages, covered', () => {
  const m = C.chapterModel(secs, cov);
  const s = J(C.chapterStats(m));
  assert.equal(s.chapters, 2);
  assert.equal(s.chaptersOn, 1);
  assert.equal(s.pages, 8 + 10 + 10);
  assert.equal(s.sections, 3);
  assert.equal(s.covered, 2);
  assert.equal(C.chosenSections(m), 3);
});

test('chapterCover: the words at the right of a row', () => {
  const m = C.chapterModel(secs, cov);
  assert.equal(C.chapterCover(m, 'n-0'), '2 of 3 covered');
  assert.equal(C.chapterCover(m, 'n-1'), 'covered · 2/5 · weak');
  assert.equal(C.chapterCover(m, 'n-2'), 'not asked yet');
  assert.equal(C.chapterCover(m, 'n-3'), 'not in syllabus');
});

test('pageLabel', () => {
  assert.equal(C.pageLabel([7, 30]), 'p. 7–30');
  assert.equal(C.pageLabel([7, 7]), 'p. 7');
  assert.equal(C.pageLabel(null), '');
});
