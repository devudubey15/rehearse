// Settings › Appearance (APP-18): light or dark, and the theme. Both are kept in this window's storage, like the
// moon/sun button, and change every screen at once.
import {setHtml, on, html} from '../../shared/util.js';
import {Theme} from '../../shared/theme.js';
import {THEMES} from '../../shared/theme.logic.js';

/** A small fixed picture of a theme: a top bar, a score card, the revision plane and the Explain card. */
function preview(t, dark) {
  const c = dark ? t.dark : t.light;
  const bar = (w, col) => html`<i style="${'width:' + w + ';background:' + col}"></i>`;
  return html`<span class="ap-prev" aria-hidden="true" style="${'background:' + c.page + ';border-color:' + c.line}">
    <span class="ap-top" style="${'border-color:' + c.line}"><b style="${'background:' + c.accent}"></b>${bar('34%', c.ink)}</span>
    <span class="ap-row">
      <span class="ap-box" style="${'background:' + c.card + ';border-color:' + c.line}">${bar('50%', c.soft)}${bar('80%', c.ink)}</span>
      <span class="ap-box" style="${'background:' + c.explain + ';border-color:' + c.line}">${bar('40%', c.soft)}<b style="${'background:' + c.accent}"></b></span>
    </span>
    <span class="ap-plane" style="${'background:' + c.plane}">${bar('60%', c.ink)}${bar('42%', c.soft)}</span>
  </span>`;
}

export const Appearance = {
  async load() { return {}; },
  html() {
    const dark = Theme.isDark(), look = Theme.look();
    return html`<section aria-labelledby="ap-h" class="stack" style="gap:4px">
  <h2 id="ap-h" style="margin:0;font-size:26px">Appearance</h2>
  <div class="help">How Rehearse looks. A theme changes only the colours: every screen keeps its layout, and every text stays easy to read.</div>
</section>
<section class="scard" aria-labelledby="apm-h">
  <div class="sc-h"><h3 id="apm-h">Light or dark</h3><span class="help">Also the moon and sun button in the top bar</span></div>
  <div class="sc-b"><div class="seg" role="group" aria-label="Light or dark">
    <button type="button" aria-pressed="${dark ? 'false' : 'true'}" data-act="mode" data-dark="0">Light</button>
    <button type="button" aria-pressed="${dark ? 'true' : 'false'}" data-act="mode" data-dark="1">Dark</button></div></div>
</section>
<section class="scard" aria-labelledby="apt-h">
  <div class="sc-h"><h3 id="apt-h">Theme</h3><span class="help">Each theme has a light and a dark version</span></div>
  <div class="sc-b"><div class="ap-grid" role="radiogroup" aria-labelledby="apt-h">
    ${THEMES.map(t => html`<button type="button" class="ap-card" role="radio" aria-checked="${t.id === look ? 'true' : 'false'}" data-look="${t.id}">
      ${preview(t, dark)}
      <span class="ap-t"><strong>${t.name}</strong><small>${t.id === 'colourful' ? 'Default' : t.kind}</small></span>
      <span class="help">${t.what}</span></button>`)}
  </div></div>
</section>`;
  },
  mount(el) {
    const root = el.querySelector('[data-part-root]');
    const paint = () => setHtml(root, Appearance.html());
    const offs = [
      on(el, 'click', '[data-act="mode"]', (e, b) => { if ((b.dataset.dark === '1') !== Theme.isDark()) Theme.toggle().then(paint); }),
      on(el, 'click', '[data-look]', (e, b) => { Theme.setLook(b.dataset.look); paint(); root.querySelector('[data-look="' + b.dataset.look + '"]')?.focus(); }),
      // the top-bar button switches light and dark here too
      on(document, 'click', '#themebtn', () => setTimeout(paint, 500)),
    ];
    return () => offs.forEach(f => f && f());
  },
};
