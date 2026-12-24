// pickWorking (AI-38): Fast, Main and Best from the models a key check found working.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {buildCore} from '../build.mjs';

const ctx = {};
vm.createContext(ctx);
vm.runInContext(buildCore(), ctx);
const C = ctx.RehearseCore;

const gemini = [
  {model: 'gemini-3-flash-preview', ms: 1700}, {model: 'gemini-3.1-flash-lite', ms: 1100},
  {model: 'gemini-3.1-flash-lite-preview', ms: 1100}, {model: 'gemini-3.5-flash', ms: 22700}, {model: 'gemini-3.5-flash-lite', ms: 4700},
];

test('Gemini: light for Fast, newest full model for Main, Main again for Best without a Pro', () => {
  const r = C.pickWorking(gemini, {}, {});
  assert.equal(r.fast, 'gemini-3.1-flash-lite');
  assert.equal(r.main, 'gemini-3.5-flash');
  assert.equal(r.best, 'gemini-3.5-flash');
});

test('a working Pro becomes Best', () => {
  const r = C.pickWorking(gemini.concat({model: 'gemini-3.5-pro', ms: 3000}), {}, {});
  assert.equal(r.best, 'gemini-3.5-pro');
});

test('a slot whose model works is kept; a broken one is replaced', () => {
  const r = C.pickWorking(gemini, {fast: 'gemini-3.5-flash-lite', main: 'gemini-2.5-flash', best: ''}, {'gemini-3.5-flash-lite': true});
  assert.equal(r.fast, 'gemini-3.5-flash-lite');
  assert.equal(r.main, 'gemini-3.5-flash');
});

test('Groq-like names', () => {
  const r = C.pickWorking([{model: 'llama-3.1-8b-instant', ms: 300}, {model: 'llama-3.3-70b-versatile', ms: 900}, {model: 'openai/gpt-oss-120b', ms: 1200}, {model: 'qwen/qwen3-32b', ms: 800}], {}, {});
  assert.equal(r.fast, 'llama-3.1-8b-instant');
  assert.equal(r.main, 'qwen/qwen3-32b');
  assert.ok(['llama-3.3-70b-versatile', 'openai/gpt-oss-120b'].includes(r.best));
});

test('nothing working keeps the current models', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(C.pickWorking([], {fast: 'a', main: 'b', best: 'c'}, {}))), {fast: 'a', main: 'b', best: 'c'});
});

test('a working model in the wrong kind of slot is replaced', () => {
  const ok = [{model: 'm-small', ms: 300}, {model: 'm-large', ms: 900}];
  const works = {'m-small': true, 'm-large': true};
  const got = C.pickWorking(ok, {fast: 'm-large', main: 'm-large', best: 'm-large'}, works);
  assert.equal(JSON.stringify(got), JSON.stringify({fast: 'm-small', main: 'm-large', best: 'm-large'}));
});
