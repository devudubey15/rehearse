// Light and dark theme (APP-15). The first time it follows the computer; a click on the moon/sun
// button switches the whole page, and the new theme spreads from the button in a circle.
// The choice is kept in localStorage 'rehearse-theme' (the early script in <head> reads it too).
import {$, reduceMotion} from './util.js';
import {THEMES, themeOf, themeClass} from './theme.logic.js';


export const Theme = (() => {
  const KEY = 'rehearse-theme';
  const LOOK = 'rehearse-look';   // the Appearance theme (APP-18), kept like the light/dark choice
  const root = document.documentElement;
  const scheme = matchMedia('(prefers-color-scheme: dark)');
  const saved = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
  const save = v => { try { localStorage.setItem(KEY, v); } catch (e) { /* private mode */ } };
  const wanted = () => { const s = saved(); return s ? s === 'dark' : scheme.matches; };
  const isDark = () => root.classList.contains('th-dark');

  function apply(dark) {
    root.classList.toggle('th-dark', dark);
    const b = $('#themebtn');
    if (b) {
      b.setAttribute('aria-pressed', String(dark));
      const tip = b.querySelector('.tip');
      if (tip) tip.textContent = dark ? 'Light theme' : 'Dark theme';
    }
  }

  // Changes that do not come from a click here happen at once, with no colour fading.
  function quiet(dark) {
    root.classList.add('th-switching');
    apply(dark);
    void root.offsetWidth; // settle the new colours now, while transitions are off
    root.classList.remove('th-switching');
  }

  // The radius follows sorted distances from the button to points over the window, so the circle
  // covers the window at an even pace instead of a slow start and a rush.
  function circle(btn, page) {
    const r = btn.getBoundingClientRect(), p = page.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2, d = [], steps = [];
    for (let i = 0; i <= 24; i++) for (let j = 0; j <= 16; j++) d.push(Math.hypot(innerWidth * i / 24 - x, innerHeight * j / 16 - y));
    d.sort((a, b) => a - b);
    const at = ' at ' + (x - p.left) + 'px ' + (y - p.top) + 'px)';
    for (let k = 0; k <= 16; k++) {
      const share = (1 - Math.cos(Math.PI * k / 16)) / 2;
      steps.push({clipPath: 'circle(' + (k === 0 ? 0 : d[Math.round(share * (d.length - 1))]) + 'px' + at, offset: k / 16});
    }
    return steps;
  }

  function toggle() {
    const dark = !isDark();
    save(dark ? 'dark' : 'light');
    const btn = $('#themebtn'), page = $('#page');
    if (!document.startViewTransition || reduceMotion() || !btn || !page) { quiet(dark); return Promise.resolve(); }
    let steps;
    root.classList.add('th-switching');
    const t = document.startViewTransition(() => { steps = circle(btn, page); apply(dark); });
    t.ready.then(() => {
      root.animate(steps, {duration: 450, easing: 'linear', pseudoElement: '::view-transition-new(th-page)'});
    }, () => {});
    const done = () => root.classList.remove('th-switching');
    t.finished.then(done, done);
    return t.updateCallbackDone.catch(() => {});   // resolves once the new theme is in place
  }

  const savedLook = () => { try { return themeOf(localStorage.getItem(LOOK)); } catch (e) { return themeOf(null); } };
  function paintLook(id) {
    for (const t of THEMES) root.classList.remove('tm-' + t.id);
    const c = themeClass(id);
    if (c) root.classList.add(c);
  }
  /** Changes the Appearance theme at once (no circle: the whole page changes together). */
  function setLook(id) {
    try { localStorage.setItem(LOOK, themeOf(id)); } catch (e) { /* private mode */ }
    root.classList.add('th-switching');
    paintLook(id);
    void root.offsetWidth;
    root.classList.remove('th-switching');
  }

  function init() {
    paintLook(savedLook());
    quiet(wanted());
    root.classList.remove('th-early'); // the page now paints its own background
    // Another open window switched the theme: follow it after its circle has finished.
    addEventListener('storage', e => {
      if (e.key === KEY) setTimeout(() => quiet(wanted()), 600);
      if (e.key === LOOK) setLook(savedLook());
    });
    scheme.addEventListener('change', () => { if (!saved()) quiet(scheme.matches); });
  }

  return {init, toggle, isDark, apply, look: savedLook, setLook};
})();
