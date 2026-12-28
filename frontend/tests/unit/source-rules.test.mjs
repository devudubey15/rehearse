// Rules every source file of the page keeps: the page shell, the module imports, nothing from the internet
// (PRIV-06), colours only as tokens (APP-15), and HTML only through setHtml. Run: npm test (in frontend/).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = path.join(ROOT, 'src');
const read = f => fs.readFileSync(f, 'utf8');
const rel = f => path.relative(ROOT, f);
const walk = dir => fs.readdirSync(dir, {withFileTypes: true}).flatMap(e => {
  const p = path.join(dir, e.name);
  return e.isDirectory() ? walk(p) : [p];
});
const files = walk(SRC);
const jsFiles = files.filter(f => f.endsWith('.js'));
const cssFiles = files.filter(f => f.endsWith('.css'));
const page = read(path.join(ROOT, 'index.html'));

/** Every place where the text would load something from the internet. Returns [{line, text}]. */
function findRemoteLoads(text) {
  const bad = [
    /\b(?:src|href|action|poster|data)\s*=\s*["'`]?\s*(?:https?:)?\/\//i,
    /url\(\s*["']?\s*(?:https?:)?\/\//i,
    /@import\s+(?:url\()?\s*["']?\s*(?:https?:)?\/\//i,
    /\b(?:fetch|EventSource|WebSocket|importScripts)\s*\(\s*["'`]\s*(?:https?:|wss?:)?\/\//i,
    /\bimport\s*\(\s*["'`]\s*(?:https?:)?\/\//i,
    /^\s*(?:import|export)\b[^'"]*\bfrom\s*["'](?:https?:)?\/\//i,
  ];
  const out = [];
  text.split('\n').forEach((line, i) => {
    if (bad.some(re => re.test(line))) out.push({line: i + 1, text: line.trim().slice(0, 160)});
  });
  return out;
}

/** The static imports of a module: [{names: [exported names], from: absolute path}]. */
function importsOf(file) {
  const out = [];
  for (const m of read(file).matchAll(/^import\s+(?:(\*\s+as\s+[\w$]+)|\{([^}]*)\})?\s*(?:from\s+)?['"]([^'"]+)['"];?$/gm)) {
    const names = m[2] ? m[2].split(',').map(s => s.trim().split(/\s+as\s+/)[0]).filter(Boolean) : [];
    out.push({names, star: !!m[1], from: path.resolve(path.dirname(file), m[3]), spec: m[3]});
  }
  return out;
}

/** The names a module exports (export function/const/let/class, export {…}, export * from …). */
function exportsOf(file, seen = new Set()) {
  if (seen.has(file)) return new Set();
  seen.add(file);
  const t = read(file), names = new Set();
  for (const m of t.matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([\w$]+)/gm)) names.add(m[1]);
  for (const m of t.matchAll(/^export\s+(?:const|let|var)\s+\{([^}]*)\}\s*=/gm)) {
    for (const p of m[1].split(',')) { const k = p.split(':').pop().trim(); if (k) names.add(k); }
  }
  for (const m of t.matchAll(/^export\s*\{([^}]*)\}/gm)) {
    for (const p of m[1].split(',')) { const k = p.trim().split(/\s+as\s+/).pop(); if (k) names.add(k); }
  }
  for (const m of t.matchAll(/^export\s*\*\s*from\s*['"]([^'"]+)['"]/gm)) {
    for (const n of exportsOf(path.resolve(path.dirname(file), m[1]), seen)) names.add(n);
  }
  return names;
}

test('index.html is the small page shell: head first, then its own script and style files only', () => {
  // The server inserts the token right after the first "<head>", so it must be the real one.
  assert.ok(page.startsWith('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">'));
  assert.match(page, /<script src="\/src\/theme-early\.js"><\/script>/);
  assert.match(page, /<link rel="stylesheet" href="\/src\/styles\/index\.css">/);
  assert.match(page, /<script type="module" src="\/src\/main\.js"><\/script>/);
  // The CSP is script-src 'self': a script written into the page would not run.
  for (const m of page.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) assert.equal(m[2].trim(), '', 'inline script: ' + m[1]);
  assert.ok(page.split('\n').length < 40, 'the page stays a shell; code goes in src/');
});

test('every import points at a file that exists and exports the names asked for', () => {
  for (const f of jsFiles) {
    for (const imp of importsOf(f)) {
      assert.ok(imp.spec.startsWith('./') || imp.spec.startsWith('../'), `${rel(f)}: import '${imp.spec}' must be a relative path`);
      assert.ok(imp.spec.endsWith('.js'), `${rel(f)}: import '${imp.spec}' needs its .js ending (the browser does not guess)`);
      assert.ok(fs.existsSync(imp.from), `${rel(f)}: '${imp.spec}' does not exist`);
      const has = exportsOf(imp.from);
      for (const n of imp.names) assert.ok(has.has(n), `${rel(f)}: '${n}' is not exported by ${imp.spec}`);
    }
  }
});

test('main.js reaches every script, and styles/index.css lists every style sheet once', () => {
  const seen = new Set();
  const reexports = f => [...read(f).matchAll(/^export\s*\*\s*from\s*['"]([^'"]+)['"]/gm)].map(m => path.resolve(path.dirname(f), m[1]));
  // an AudioWorklet module is loaded with audioWorklet.addModule(new URL('./x.worklet.js', import.meta.url))
  const worklets = f => [...read(f).matchAll(/new URL\(\s*['"](\.{1,2}\/[^'"]+\.worklet\.js)['"]\s*,\s*import\.meta\.url\s*\)/g)]
    .map(m => path.resolve(path.dirname(f), m[1]));
  const visit = f => {
    if (seen.has(f)) return;
    seen.add(f);
    importsOf(f).forEach(i => visit(i.from));
    reexports(f).forEach(visit);
    worklets(f).forEach(visit);
  };
  visit(path.join(SRC, 'main.js'));
  seen.add(path.join(SRC, 'theme-early.js'));
  for (const f of jsFiles) assert.ok(seen.has(f), `${rel(f)} is never loaded: import it from main.js or a module it loads`);
  const listed = [...read(path.join(SRC, 'styles', 'index.css')).matchAll(/@import url\("([^"]+)"\);/g)]
    .map(m => path.resolve(SRC, 'styles', m[1]));
  assert.equal(new Set(listed).size, listed.length, 'a style sheet is listed twice');
  for (const f of cssFiles.filter(x => !x.endsWith(path.join('styles', 'index.css')))) {
    assert.ok(listed.includes(f), `${rel(f)} is not in styles/index.css`);
  }
  for (const f of listed) assert.ok(fs.existsSync(f), `styles/index.css lists a missing file: ${rel(f)}`);
});

test('pure files (core/ and *.logic.js) import only other pure files and never touch the page', () => {
  const pure = f => f.startsWith(path.join(SRC, 'core') + path.sep) || f.endsWith('.logic.js') || f === path.join(SRC, 'logic.js');
  for (const f of jsFiles.filter(pure)) {
    for (const imp of importsOf(f)) assert.ok(pure(imp.from), `${rel(f)} imports ${imp.spec}, which is not pure`);
    const code = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\bdocument\.|\blocalStorage\b|\bnavigator\./, `${rel(f)} touches the page`);
  }
});

test('view files (*.view.js) only turn data into html``: no DOM, no network, no timers, no state', () => {
  const allowed = f => f === path.join(SRC, 'logic.js') || f.startsWith(path.join(SRC, 'core') + path.sep) || f.endsWith('.view.js') ||
    f.endsWith('.logic.js') || f === path.join(SRC, 'features', 'interview', 'interview-art.js');
  const helpers = {[path.join(SRC, 'shared', 'util.js')]: ['html', 'raw', 'cls', 'href', 'esc'], [path.join(SRC, 'shared', 'ui.js')]: ['ICON', 'longDate', 'placeholderHtml']};
  const views = jsFiles.filter(f => f.endsWith('.view.js'));
  assert.ok(views.length >= 5, 'the screens keep their templates in view files');
  for (const f of views) {
    for (const imp of importsOf(f)) {
      if (helpers[imp.from]) imp.names.forEach(n => assert.ok(helpers[imp.from].includes(n), `${rel(f)} imports ${n} from ${imp.spec}: a view uses only the html helpers`));
      else assert.ok(allowed(imp.from), `${rel(f)} imports ${imp.spec}: a view imports only pure files and other views`);
    }
    const code = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\b(document|window|localStorage|fetch|setTimeout|setInterval|requestAnimationFrame|navigator)\b|^let\s/m, `${rel(f)} does more than build html`);
  }
});

test('nothing is loaded from the internet (PRIV-06)', () => {
  assert.deepEqual(findRemoteLoads(page), []);
  for (const f of files.filter(x => /\.(js|css)$/.test(x))) assert.deepEqual(findRemoteLoads(read(f)), [], rel(f));
  for (const f of files) assert.doesNotMatch(read(f), /fonts\.googleapis|fonts\.gstatic|cdnjs|unpkg\.com|jsdelivr/, rel(f));
});

test('findRemoteLoads catches remote src, href, url(), @import, fetch and imports, and lets local ones pass', () => {
  for (const bad of [
    '<script src="https://x.org/a.js"></script>', "<link href='http://x.org/a.css'>", '<img src=//cdn.x/a.png>',
    'a{background:url(https://x.org/i.png)}', "@import url('https://x.org/f.css');", '@import "http://x/y.css";',
    "fetch('https://api.x.org/v1')", 'new WebSocket("wss://x.org")', 'import("https://x.org/m.js")',
    "import {a} from 'https://x.org/m.js';",
  ]) assert.equal(findRemoteLoads(bad).length, 1, bad);
  for (const ok of [
    '<script src="/a.js"></script>', '<a href="#/home">', 'url(/fonts/a.woff2)', "fetch('/api/ping')",
    'const note = "see https://example.org in the text";', '<img src="data:image/png;base64,AAAA">',
    "import {a} from '../shared/a.js';",
  ]) assert.equal(findRemoteLoads(ok).length, 0, ok);
});

test('fonts are /fonts/ files that exist (Release 1 CSP: font-src self)', () => {
  const css = read(path.join(SRC, 'styles', 'fonts.css'));
  assert.match(css, /url\(\/fonts\/hanken-grotesk-latin-wght-normal\.woff2\)/);
  for (const f of css.match(/\/fonts\/[A-Za-z0-9._-]+\.woff2/g)) assert.ok(fs.existsSync(path.join(ROOT, f)), f);
  assert.ok(fs.existsSync(path.join(ROOT, 'fonts', 'OFL.txt')));
});

test('every colour in the CSS outside the token file is a token (APP-15)', () => {
  for (const f of cssFiles) {
    if (f.endsWith(path.join('styles', 'tokens.css'))) continue;
    // The live-mic pulse is the accent with alpha (as on the board); hover tints on dark toasts are neutral grey.
    const text = read(f).replace(/rgba\(255,230,0,\.55\)|rgba\(127,127,127,\.25\)/g, '');
    assert.doesNotMatch(text, /#[0-9a-fA-F]{3,8}\b|\brgb\(|\bhsl\(/, rel(f));
  }
});

test('the light and dark token sets name the same colours', () => {
  const css = read(path.join(SRC, 'styles', 'tokens.css'));
  // The block of a selector, however the file is formatted (":root{" or ":root {").
  const block = sel => { const m = new RegExp(sel.replace(/[.]/g, '\\.') + '\\s*\\{([^}]*)\\}').exec(css); return m ? m[1] : ''; };
  const names = b => [...b.matchAll(/(--[a-z0-9-]+):\s*(#|\d+,)/g)].map(m => m[1]).sort();
  const light = names(block(':root')), dark = names(block(':root.th-dark'));
  assert.ok(light.length > 30);
  assert.deepEqual(dark, light);
});

test('text on the accent stays dark in both themes', () => {
  const css = read(path.join(SRC, 'styles', 'tokens.css'));
  assert.deepEqual([...css.matchAll(/--on-accent:\s*(#[0-9a-f]+)/g)].map(m => m[1]), ['#141413', '#141413']);
});

test('no app code writes HTML except through setHtml (every text is escaped)', () => {
  for (const f of jsFiles) {
    read(f).split('\n').forEach((line, i) => {
      if (/\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML|document\.write/.test(line) && !/^\s*el\.innerHTML = safe\.s;/.test(line)) {
        assert.fail(`${rel(f)}:${i + 1} writes HTML directly: use setHtml(el, html\`…\`)`);
      }
    });
  }
});

test('the app registers the main routes', () => {
  const all = jsFiles.map(read).join('\n');
  for (const r of ['/home', '/prepare', '/interview', '/reports', '/reports/:id', '/settings/:part?', '/study', '*']) {
    assert.ok(all.includes(`path: '${r}'`), r);
  }
});
