// Checks of the build, the page structure and the escaping rule. Run: node --test frontend-next/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {ROOT, buildPage, findRemoteLoads, inlineFonts, appFiles, coreFiles} from '../build.mjs';

const page = buildPage();

test('index.html is up to date with src/ (run node frontend-next/build.mjs)', () => {
  assert.equal(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), page);
});

test('the page has the core and app scripts, and both parse', () => {
  const core = /<script id="core">([\s\S]*?)<\/script>/.exec(page);
  const app = /<script id="app">([\s\S]*?)<\/script>/.exec(page);
  assert.ok(core && app);
  assert.doesNotThrow(() => new vm.Script(core[1]));
  assert.doesNotThrow(() => new vm.Script(app[1]));
  assert.ok(page.indexOf('<script id="core">') < page.indexOf('<script id="app">'));
});

test('the page head starts with <head> so the server can insert the token right after it', () => {
  // The server inserts after the first "<head>", so it must be the real one.
  assert.ok(page.startsWith('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">'));
});

test('nothing is loaded from the internet (PRIV-06)', () => {
  assert.deepEqual(findRemoteLoads(page.replace(/url\(data:[^)]*\)/g, 'url(x)')), []);
  assert.doesNotMatch(page, /fonts\.googleapis|fonts\.gstatic|cdnjs/);
});

test('findRemoteLoads catches remote src, href, url(), @import and fetch, and lets local ones pass', () => {
  for (const bad of [
    '<script src="https://x.org/a.js"></script>', "<link href='http://x.org/a.css'>", '<img src=//cdn.x/a.png>',
    'a{background:url(https://x.org/i.png)}', "@import url('https://x.org/f.css');", '@import "http://x/y.css";',
    "fetch('https://api.x.org/v1')", 'new WebSocket("wss://x.org")', 'import("https://x.org/m.js")',
  ]) assert.equal(findRemoteLoads(bad).length, 1, bad);
  for (const ok of [
    '<script src="/a.js"></script>', '<a href="#/home">', 'url(/fonts/a.woff2)', "fetch('/api/ping')",
    'const note = "see https://example.org in the text";', '<img src="data:image/png;base64,AAAA">',
  ]) assert.equal(findRemoteLoads(ok).length, 0, ok);
});

test('the build fails on a remote URL in the sources', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-build-'));
  const src = path.join(tmp, 'src');
  fs.cpSync(path.join(ROOT, 'src'), src, {recursive: true});
  fs.writeFileSync(path.join(src, 'css', '99-bad.css'), 'body{background:url(https://x.org/a.png)}');
  assert.throws(() => buildPage({src, root: tmp}), /remote URLs are not allowed[\s\S]*99-bad\.css:1/);
  fs.rmSync(tmp, {recursive: true, force: true});
});

test('fonts are /fonts/ files (Release 1 CSP), or inlined as data: URLs with --inline-fonts', () => {
  assert.match(page, /url\(\/fonts\/hanken-grotesk-latin-wght-normal\.woff2\)/);
  assert.doesNotMatch(page, /url\(data:font/);
  for (const f of page.match(/\/fonts\/[A-Za-z0-9._-]+\.woff2/g)) assert.ok(fs.existsSync(path.join(ROOT, f)), f);
  const inline = buildPage({fontMode: 'inline'});
  assert.match(inline, /@font-face\{[^}]*src:url\(data:font\/woff2;base64,d09GMg/);
  assert.throws(() => inlineFonts('a{src:url(/fonts/missing.woff2)}'), /font file missing/);
  assert.ok(fs.existsSync(path.join(ROOT, 'fonts', 'OFL.txt')));
});

test('every colour in the CSS outside the token file is a token (APP-15)', () => {
  const dir = path.join(ROOT, 'src', 'css');
  const files = [...fs.readdirSync(dir).filter(f => f.endsWith('.css')).map(f => path.join(dir, f)),
    ...fs.readdirSync(path.join(dir, 'screens')).filter(f => f.endsWith('.css')).map(f => path.join(dir, 'screens', f))];
  for (const f of files) {
    if (f.endsWith('00-tokens.css')) continue;
    // The live-mic pulse is the accent with alpha (as on the board); hover tints on dark toasts are neutral grey.
    const text = fs.readFileSync(f, 'utf8').replace(/rgba\(255,230,0,\.55\)|rgba\(127,127,127,\.25\)/g, '');
    assert.doesNotMatch(text, /#[0-9a-fA-F]{3,8}\b|\brgb\(|\bhsl\(/, path.relative(ROOT, f));
  }
});

test('the light and dark token sets name the same colours', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src', 'css', '00-tokens.css'), 'utf8');
  const block = sel => css.slice(css.indexOf(sel + '{')).split('}')[0];
  const names = b => [...b.matchAll(/(--[a-z0-9-]+):\s*(#|\d+,)/g)].map(m => m[1]).sort();
  const light = names(block(':root')), dark = names(block(':root.th-dark'));
  assert.ok(light.length > 30);
  assert.deepEqual(dark, light);
});

test('text on the accent stays dark in both themes', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src', 'css', '00-tokens.css'), 'utf8');
  const all = [...css.matchAll(/--on-accent:(#[0-9a-f]+)/g)].map(m => m[1]);
  assert.deepEqual(all, ['#141413', '#141413']);
});

test('no app code writes HTML except through setHtml (every text is escaped)', () => {
  for (const f of [...appFiles(), ...coreFiles()]) {
    const lines = fs.readFileSync(f, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (/\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML|document\.write/.test(line) && !/^\s*el\.innerHTML = safe\.s;/.test(line)) {
        assert.fail(`${path.relative(ROOT, f)}:${i + 1} writes HTML directly: use setHtml(el, html\`…\`)`);
      }
    });
  }
});

test('the app registers the main routes', () => {
  const app = /<script id="app">([\s\S]*?)<\/script>/.exec(page)[1];
  for (const r of ['/home', '/prepare', '/interview', '/reports', '/reports/:id', '/settings/:part?', '*']) {
    assert.ok(app.includes(`path: '${r}'`), r);
  }
});
