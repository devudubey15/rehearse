// Tests for the pure helpers in src/js/core/ (escaping, routes). The engine's tests are in core-engine.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {buildCore} from '../build.mjs';

const ctx = {};
vm.createContext(ctx);
vm.runInContext(buildCore(), ctx);
const C = ctx.RehearseCore;

test('core loads in node and exports its helpers', () => {
  for (const k of ['html', 'raw', 'escapeHtml', 'cls', 'parseHash', 'matchRoute', 'href']) assert.equal(typeof C[k], 'function', k);
});

test('html`` escapes every value', () => {
  const evil = `<img src=x onerror="alert(1)">'&\``;
  const out = String(C.html`<p title="${evil}">${evil}</p>`);
  assert.equal(out, '<p title="&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&#39;&amp;&#96;">&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&#39;&amp;&#96;</p>');
  assert.doesNotMatch(out, /<img/);
});

test('html`` keeps nested html`` and raw(), joins arrays, drops null, undefined and false', () => {
  const items = ['a<b', 'c'];
  const out = String(C.html`<ul>${items.map(i => C.html`<li>${i}</li>`)}</ul>${null}${undefined}${false}${0}${C.raw('<hr>')}`);
  assert.equal(out, '<ul><li>a&lt;b</li><li>c</li></ul>0<hr>');
});

test('a plain string that looks like HTML is never trusted', () => {
  const s = '<b>x</b>';
  assert.equal(String(C.html`${s}`), '&lt;b&gt;x&lt;/b&gt;');
  assert.equal(String(C.html`${[s]}`), '&lt;b&gt;x&lt;/b&gt;');
});

test('cls joins class names', () => {
  assert.equal(C.cls('btn', {on: true, big: false}, null, 'x'), 'btn on x');
});

test('parseHash splits path, decodes parts and reads the query', () => {
  const r = C.parseHash('#/reports/mj9x2k4qa7f3e?from=home&q=a+b%26c');
  assert.deepEqual([...r.parts], ['reports', 'mj9x2k4qa7f3e']);
  assert.equal(r.path, '/reports/mj9x2k4qa7f3e');
  assert.equal(r.query.from, 'home');
  assert.equal(r.query.q, 'a b&c');
  assert.deepEqual([...C.parseHash('').parts], []);
  assert.deepEqual([...C.parseHash('#home').parts], ['home']);
  assert.deepEqual([...C.parseHash('#/a%20b/').parts], ['a b']);
  assert.deepEqual([...C.parseHash('#/bad%E0%A4').parts], ['bad%E0%A4']);
});

test('matchRoute matches fixed parts, params and an optional last param', () => {
  assert.deepEqual({...C.matchRoute('/home', ['home'])}, {});
  assert.equal(C.matchRoute('/home', ['prepare']), null);
  assert.deepEqual({...C.matchRoute('/reports/:id', ['reports', 'x1'])}, {id: 'x1'});
  assert.equal(C.matchRoute('/reports/:id', ['reports']), null);
  assert.equal(C.matchRoute('/reports', ['reports', 'x1']), null);
  assert.deepEqual({...C.matchRoute('/settings/:part?', ['settings'])}, {});
  assert.deepEqual({...C.matchRoute('/settings/:part?', ['settings', 'voice'])}, {part: 'voice'});
  assert.deepEqual({...C.matchRoute('/fix/:id/:step?', ['fix', 'a', 'learn'])}, {id: 'a', step: 'learn'});
});

test('href encodes each part', () => {
  assert.equal(C.href('reports', 'a b/c'), '#/reports/a%20b%2Fc');
  assert.equal(C.href('settings', null), '#/settings');
});
