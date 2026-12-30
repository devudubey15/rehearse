// Appearance themes (APP-17, APP-18): every theme names only known tokens, and its text meets WCAG AA (4.5:1) in light and dark.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {THEMES} from '../../src/shared/theme.logic.js';

const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../../src/styles/tokens.css'), 'utf8');
const block = sel => { const m = new RegExp(sel.replace(/[.()]/g, '\\$&') + '\\s*\\{([^}]*)\\}').exec(css); return m ? m[1] : null; };
const vars = b => Object.fromEntries([...b.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})/g)].map(m => [m[1], m[2]]));
const base = {light: vars(block(':root')), dark: vars(block(':root.th-dark'))};
const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const tokens = (id, mode) => {
  if (id === 'colourful') return base[mode];
  const b = block(mode === 'light' ? `:root.tm-${id}:not(.th-dark)` : `:root.th-dark.tm-${id}`);
  assert.ok(b, id + ' ' + mode + ' block');
  const own = vars(b);
  for (const k of Object.keys(own)) assert.ok(k in base[mode], `${id} ${mode}: --${k} is not a token`);
  return {...base[mode], ...own};
};
const TEXT = ['ink', 'text-1', 'text-2', 'text-3'];
const UNDER = ['surface', 'raised', 'fill-soft', 'fill-well', 'plane', 'focus-bg', 'tint-score', 'tint-rev', 'tint-explain', 'tint-streak', 'tint-topics'];
const PAIRS = [
  ...TEXT.flatMap(t => UNDER.map(u => [t, u])),
  ...['bad', 'good', 'text-4'].flatMap(t => ['surface', 'raised'].map(u => [t, u])),
  ['on-accent', 'accent'], ['cal-on-fg', 'cal-on'], ['tip-fg', 'tip-bg'], ['calm', 'calm-soft'],
];

test('the theme list matches the token file', () => {
  assert.deepEqual(THEMES.map(t => t.id), ['colourful', 'plain', 'sky', 'mint', 'coral', 'paper', 'midnight']);
  for (const t of THEMES.slice(1)) assert.ok(css.includes(`:root.tm-${t.id}:not(.th-dark)`) && css.includes(`:root.th-dark.tm-${t.id}`), t.id);
});

for (const t of THEMES) for (const mode of ['light', 'dark']) {
  test(`${t.name}, ${mode}: every text meets 4.5:1`, () => {
    const v = tokens(t.id, mode), low = [];
    for (const [f, b] of PAIRS) { const r = ratio(v[f], v[b]); if (r < 4.5) low.push(`${f} on ${b}: ${r.toFixed(2)}`); }
    assert.deepEqual(low, []);
  });
}

test('the early script knows the same theme ids (no flash of the default before the page loads)', () => {
  const early = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../../src/theme-early.js'), 'utf8');
  const ids = /\^\(([a-z|]+)\)\$/.exec(early)[1].split('|');
  assert.deepEqual(ids, THEMES.slice(1).map(t => t.id));
});
