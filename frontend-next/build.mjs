#!/usr/bin/env node
// Joins src/ into index.html (the server serves one page). No dependencies.
//   node build.mjs                 build index.html (@font-face keeps url(/fonts/...), Release 1 CSP: font-src 'self')
//   node build.mjs --inline-fonts  put the fonts into the page as data: URLs
//   node build.mjs --check       build in memory and fail if index.html is out of date
// Fails on any http(s):// URL in a src/href/url()/@import/fetch, because the page loads nothing
// from the internet (PRIV-06).
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(ROOT, 'src');

// The jar sends the Release 1 CSP (font-src 'self'), so the page loads its fonts from /fonts/.
// --inline-fonts puts them into the page as data: URLs instead (for a server with another CSP).
const FONT_MODE_DEFAULT = 'files';

const read = f => fs.readFileSync(f, 'utf8');

/** Files of a folder with one of the extensions, sorted by name (not recursive). */
function filesIn(dir, ext) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith(ext) && fs.statSync(path.join(dir, f)).isFile()).sort().map(f => path.join(dir, f));
}

/** The CSS files in join order: src/css/*.css, then src/css/screens/*.css. */
export function cssFiles(src = SRC) {
  return [...filesIn(path.join(src, 'css'), '.css'), ...filesIn(path.join(src, 'css', 'screens'), '.css')];
}

/** The app script files in join order: src/js/app/*.js, then src/js/app/screens/*.js. */
export function appFiles(src = SRC) {
  return [...filesIn(path.join(src, 'js', 'app'), '.js'), ...filesIn(path.join(src, 'js', 'app', 'screens'), '.js')];
}

export function coreFiles(src = SRC) {
  return filesIn(path.join(src, 'js', 'core'), '.js');
}

const rel = f => path.relative(ROOT, f);

/**
 * The core script: every file runs in its own block inside one function, and adds its exports to RC.
 * In the page it becomes window.RehearseCore; in node, module.exports (tests load it with vm or require).
 */
export function buildCore(src = SRC) {
  const parts = coreFiles(src).map(f => `// ---- ${rel(f)}\n{\n${read(f)}\n}`);
  return `(function (root) {\n'use strict';\nconst RC = {};\n${parts.join('\n')}\nroot.RehearseCore = RC;\n` +
    `if (typeof module === 'object' && module && module.exports) module.exports = RC;\n})(typeof window !== 'undefined' ? window : globalThis);`;
}

/**
 * The app script: one function scope shared by the files in 00-…40- (they are the app's common parts),
 * each screen file in its own block so its names stay private. start() runs last.
 */
export function buildApp(src = SRC) {
  const files = appFiles(src);
  const parts = files.map(f => {
    const body = read(f);
    return f.includes(`${path.sep}screens${path.sep}`) ? `// ---- ${rel(f)}\n{\n${body}\n}` : `// ---- ${rel(f)}\n${body}`;
  });
  return `(function () {\n'use strict';\n${parts.join('\n')}\nstart();\n})();`;
}

/** Replaces url(/fonts/x.woff2) with a data: URL of that file. */
export function inlineFonts(css, root = ROOT) {
  return css.replace(/url\(\s*(['"]?)\/fonts\/([A-Za-z0-9._-]+\.woff2)\1\s*\)/g, (m, q, name) => {
    const file = path.join(root, 'fonts', name);
    if (!fs.existsSync(file)) throw new Error(`font file missing: fonts/${name}`);
    return `url(data:font/woff2;base64,${fs.readFileSync(file).toString('base64')})`;
  });
}

/** Every place where the text would load something from the internet. Returns [{line, text}]. */
export function findRemoteLoads(text) {
  const bad = [
    /\b(?:src|href|action|poster|data)\s*=\s*["'`]?\s*(?:https?:)?\/\//i,
    /url\(\s*["']?\s*(?:https?:)?\/\//i,
    /@import\s+(?:url\()?\s*["']?\s*(?:https?:)?\/\//i,
    /\b(?:fetch|EventSource|WebSocket|importScripts)\s*\(\s*["'`]\s*(?:https?:|wss?:)?\/\//i,
    /\bimport\s*\(\s*["'`]\s*(?:https?:)?\/\//i,
  ];
  const out = [];
  text.split('\n').forEach((line, i) => {
    if (bad.some(re => re.test(line))) out.push({line: i + 1, text: line.trim().slice(0, 160)});
  });
  return out;
}

/** Builds the whole page as a string. */
export function buildPage({fontMode = FONT_MODE_DEFAULT, src = SRC, root = ROOT} = {}) {
  const head = read(path.join(src, 'head.html')).trim();
  const body = read(path.join(src, 'body.html')).trim();
  let css = cssFiles(src).map(f => `/* ---- ${path.relative(root, f)} */\n${read(f).trim()}`).join('\n');
  // Check the sources before fonts are inlined (a data: URL is long but harmless).
  const problems = [];
  const check = (name, text) => findRemoteLoads(text).forEach(p => problems.push(`${name}:${p.line}: ${p.text}`));
  check('src/head.html', head);
  check('src/body.html', body);
  for (const f of [...cssFiles(src), ...coreFiles(src), ...appFiles(src)]) check(path.relative(root, f), read(f));
  if (problems.length) throw new Error('remote URLs are not allowed (PRIV-06):\n  ' + problems.join('\n  '));
  if (fontMode === 'inline') css = inlineFonts(css, root);
  const core = buildCore(src);
  const app = buildApp(src);
  for (const [name, js] of [['core', core], ['app', app]]) {
    if (/<\/script/i.test(js)) throw new Error(`the ${name} script contains "</script": write it as "<\\/script"`);
  }
  if (/<\/style/i.test(css)) throw new Error('the CSS contains "</style"');
  return `<!doctype html>
<html lang="en">
<head>
${head}
<style>
${css}
</style>
</head>
<body>
${body}
<script id="core">
${core}
</script>
<script id="app">
${app}
</script>
</body>
</html>
`;
}

function main(argv) {
  const fontMode = argv.includes('--inline-fonts') ? 'inline' : FONT_MODE_DEFAULT;
  const out = path.join(ROOT, 'index.html');
  const page = buildPage({fontMode});
  if (argv.includes('--check')) {
    const now = fs.existsSync(out) ? read(out) : '';
    if (now !== page) { console.error('index.html is out of date: run node frontend-next/build.mjs'); process.exit(1); }
    console.log('index.html is up to date');
    return;
  }
  const tmp = out + '.tmp';
  fs.writeFileSync(tmp, page);
  fs.renameSync(tmp, out);
  console.log(`built ${rel(out)} (${Math.round(page.length / 1024)} KB, fonts: ${fontMode})`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (e) { console.error('build failed: ' + e.message); process.exit(1); }
}
