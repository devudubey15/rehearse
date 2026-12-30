// Settings (gear in the top bar): AI (F12), Voice, Appearance (APP-18), Data folder, System check (F13).
import {html, raw, cls, href} from '../../shared/util.js';
import {screen} from '../../shared/router.js';
import {AiSettings} from './ai-settings.js';
import {SettingsParts} from './settings-parts.js';
import {Appearance} from './appearance.js';

const PARTS = [
  {id: 'ai', label: 'AI', what: 'Your AIs in backup order, their keys and models, and the free setup.'},
  {id: 'voice', label: 'Voice', what: "The interviewer's voice, its speed, and a test of your mic."},
  {id: 'appearance', label: 'Appearance', what: 'Light or dark, and the theme: Colourful cards, Plain, Sky, Mint, Coral, Paper or Midnight.'},
  {id: 'data', label: 'Data folder', what: 'Where your data is kept on local system, with Open folder and Copy path.'},
  {id: 'system', label: 'System check', what: 'Which tools the app needs (Java, Google Chrome, bubblewrap) and whether they are ready.'},
];
function settingsFrame(part, body) {
    return html`<div class="wrap">
  <h1>Settings</h1>
  <div class="settings-grid">
    <nav class="snav" aria-label="Settings sections">
      ${PARTS.map(p => html`<a href="${href('settings', p.id)}" class="${cls({on: p === part})}" ${p === part ? raw('aria-current="page"') : ''}>${p.label}</a>`)}
    </nav>
    <section class="stack" style="gap:16px;min-width:0" aria-label="${part.label}">
      ${body}
    </section>
  </div>
</div>`;
}
const PART_IMPL = {voice: SettingsParts.voice, appearance: Appearance, data: SettingsParts.data, system: SettingsParts.system};

screen({
  path: '/settings/:part?', tab: 'settings',
  title: ctx => 'Settings · ' + (PARTS.find(p => p.id === ctx.params.part) || PARTS[0]).label,
  async render(ctx) {
    const part = PARTS.find(p => p.id === ctx.params.part);
    if (!part) return {redirect: '#/settings/ai'};
    if (part.id !== 'ai') {
      const impl = PART_IMPL[part.id];
      ctx.impl = impl;
      ctx.PS = await impl.load();
      return settingsFrame(part, html`<div data-part-root class="stack" style="gap:24px">${impl.html(ctx.PS)}</div>`);
    }
    ctx.AS = await AiSettings.load();
    if (AiSettings.needsFirstRun(ctx.AS) && !ctx.query.list) return {redirect: '#/setup/free'};
    return settingsFrame(part, html`<div data-ai-root>${AiSettings.listHtml(ctx.AS)}</div>`);
  },
  mount(el, ctx) {
    if (ctx.AS) ctx.off = AiSettings.mount(el, ctx.AS, 'list');
    else if (ctx.impl) ctx.off = ctx.impl.mount(el, ctx.PS);
  },
  unmount(el, ctx) { if (ctx.off) ctx.off(); },
});

// Free setup: the first-run view of Settings › AI (AI-33).
screen({
  path: '/setup/free', tab: 'settings', title: 'Settings · Free setup',
  async render(ctx) {
    ctx.AS = await AiSettings.load();
    return settingsFrame(PARTS[0], html`<div data-ai-root>${AiSettings.freeHtml(ctx.AS)}</div>`);
  },
  mount(el, ctx) { ctx.off = AiSettings.mount(el, ctx.AS, 'free'); },
  unmount(el, ctx) { if (ctx.off) ctx.off(); },
});
