// Tests for Words that were not clear (ENG-07, features/reports/clarity.logic.js): the comparison of what was sent,
// what the mic wrote and what the second listen heard.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../src/logic.js';

/** The second listen's words, one per text word, 0.5 s each; c: confidence of the word at that index. */
const heard = (text, c = {}) => text.split(' ').map((w, i) => Object.assign({w, start: i * 0.5, end: i * 0.5 + 0.4}, c[i] !== undefined ? {c: c[i]} : {}));
const me = (n, text, extra = {}) => Object.assign({who: 'me', n, via: 'voice', text}, extra);
const sc = (...turns) => ({turns: [{who: 'ai', text: 'Tell me how a HashMap works in Java.'}, ...turns]});

test('a word the second listen heard as another word differs, with its time', () => {
  const s = sc(me(1, 'A HashMap keeps entries in buckets by hash code'));
  const r = C.clarityOf(s, new Map([[1, heard('a hashmap keeps entries in packets, by hash code')]]), new Map([[1, 0]]));
  assert.deepEqual(r, {words: [{w: 'buckets', q: 0, n: 1, start: 2.5, end: 2.9, why: 'differs', times: 1, heard: 'packets'}], count: 1});
});

test('a word the user fixed by typing is "typed", heard as the mic wrote it', () => {
  const s = sc(me(2, 'Java uses hashing to find the bucket', {heard: 'Java uses washing to find the bucket'}));
  const r = C.clarityOf(s, new Map([[2, heard('java uses washing to find the bucket')]]), new Map([[2, 3]]));
  assert.equal(r.count, 1);
  assert.deepEqual(r.words[0], {w: 'hashing', q: 3, n: 2, start: 1, end: 1.4, why: 'typed', times: 1, heard: 'washing'});
});

test('a word heard the same but with low confidence is unsure', () => {
  const s = sc(me(1, 'Collisions go into a linked list'));
  const r = C.clarityOf(s, new Map([[1, heard('collisions go into a linked list', {0: 0.3, 4: 0.9})]]), new Map());
  assert.deepEqual(r.words.map(w => [w.w, w.why, w.heard]), [['Collisions', 'unsure', undefined]]);
});

test('names, numbers, fillers and small words are left out; words the interviewer said stay', () => {
  const s = sc(me(1, 'So I told Rahul that Java has 16 buckets'));
  const r = C.clarityOf(s, new Map([[1, heard('so i told rahul that java has 16 buckets', {0: 0.1, 1: 0.1, 3: 0.1, 5: 0.1, 7: 0.1})]]), new Map());
  assert.deepEqual(r.words.map(w => w.w), ['Java'], 'Rahul is a name, 16 a number, So a filler, I a small word');
});

test('"hash map" and "hashmap" are the same; a rewrite of many words is not one unclear word', () => {
  const s = sc(me(1, 'A HashMap is fast because lookups take constant time on average'));
  const r = C.clarityOf(s, new Map([[1, heard('a hash map is fast because it is quick and very nice for most of the work')]]), new Map());
  assert.equal(r.count, 0);
});

test('the same word in several answers is one item with its count, most frequent first, at most 10', () => {
  const words = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima'.split(' ');
  // each word apart, so each is its own changed place ("then" is a small word, the same in both)
  const t1 = me(1, words.join(' then ') + ' then buckets'), t2 = me(3, 'more buckets here'), t3 = me(5, 'buckets again');
  const listens = new Map([[1, heard(words.map(w => w + 'x').join(' then ') + ' then packets')], [3, heard('more packets here')], [5, heard('packets again')]]);
  const r = C.clarityOf(sc(t1, t2, t3), listens, new Map([[1, 0], [3, 1], [5, 2]]));
  assert.equal(r.count, 13);
  assert.equal(r.words.length, C.CLARITY_MAX);
  assert.deepEqual([r.words[0].w, r.words[0].times, r.words[0].n], ['buckets', 3, 1]);
  assert.equal(r.words[1].w, 'alpha', 'then in the order they came');
});

test('only spoken, numbered answers with a recording are listened to; typed answers are left out', () => {
  const s = sc(me(1, 'spoken'), Object.assign(me(3, 'typed'), {via: 'typed'}), me(5, 'no recording'), {who: 'me', via: 'voice', text: 'old'});
  assert.deepEqual(C.clarityTurns(s, new Set([1, 3])).map(t => t.n), [1]);
  const r = C.clarityOf(s, new Map([[3, heard('tipped')]]), new Map());
  assert.equal(r.count, 0, 'the typed answer is never compared');
});

test('the view: its sentence, why, and the section line', () => {
  const s = sc(me(4, 'First we compute the hash of the key and then we pick the bucket from the table'));
  s.evaluation = {english: {clarity: {words: [{w: 'bucket', heard: 'packet', q: 1, n: 4, start: 6, end: 6.4, why: 'differs', times: 2}], count: 1}}};
  const v = C.clarityView(s);
  assert.equal(v.words[0].line, '… key and then we pick the bucket from the table');
  assert.equal(v.words[0].note, 'The second listen heard “packet”');
  assert.equal(C.clarityLineOf(v), '1 word');
  assert.equal(C.clarityLineOf({count: 0, words: []}), 'All clear');
  assert.equal(C.clarityView({evaluation: {english: {}}}), null, 'no second listen yet');
});
