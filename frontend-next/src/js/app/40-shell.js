// The shell: the top bar (app name, AI left today chip, tabs, theme button, Settings gear) and start().

const TABS = [
  {id: 'home', label: 'Home', to: '#/home'},
  {id: 'prepare', label: 'Prepare', to: '#/prepare'},
  {id: 'interview', label: 'Interview', to: '#/interview'},
  {id: 'reports', label: 'Reports', to: '#/reports'},
];

/**
 * The AI left today chip (AI-32): a ring with the number of interviews left, then "of N interviews
 * left today". usage = {left, total, rows: [{name, role, text, share}]} or null while unknown.
 * F12 feeds it from GET /api/ai/usage; until then it shows the unknown state.
 */
function aiChipHtml(usage) {
  const R = 13.25, LEN = 2 * Math.PI * R;
  const count = usage && usage.mode === 'count' && Number.isFinite(usage.left) && usage.total > 0;
  const mode = usage && usage.mode;
  const arc = count ? (LEN * Math.max(0, Math.min(1, usage.left / usage.total))).toFixed(2) : (mode === 'free' ? LEN.toFixed(2) : 0);
  const ringText = count ? usage.left : (mode === 'free' ? '✓' : (mode === 'out' ? '0' : '–'));
  const ring = html`<svg class="ac-ring" width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
<circle class="ac-track" cx="15" cy="15" r="${R}" fill="none" stroke-width="3.5"/>
${Number(arc) > 0 ? html`<circle class="ac-fill" cx="15" cy="15" r="${R}" fill="none" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="${arc} ${LEN.toFixed(2)}" style="--arc:${arc}" transform="rotate(-90 15 15)"/>` : ''}
<text x="15" y="15.5" text-anchor="middle" dominant-baseline="central">${ringText}</text></svg>`;
  const label = count ? `of ${usage.total} interviews left today` : (mode === 'free' ? 'AI ready' : (mode === 'out' ? 'AI limit reached' : (mode === 'none' ? 'Set up an AI' : 'AI left today')));
  const head = count ? `AI left today: ${usage.left} of ${usage.total} interviews` : (mode === 'free' ? 'AI ready, no daily limit known' : (mode === 'out' ? 'Every AI has reached its limit' : (mode === 'none' ? 'No AI is ready yet' : 'AI left today')));
  const aria = head + '. Show every AI.';
  const sub = count ? 'In backup order: when one runs out, the next takes over.'
    : (mode === 'free' ? 'These AIs have no limit the app can count. Add your limit in AI settings to see interviews left.'
    : (mode === 'out' ? 'The first one that opens again takes over by itself.'
    : (mode === 'none' ? 'Set up an AI in AI settings. The free setup takes about 5 minutes.' : 'How much each AI has left today, and when it refills, shows here once your AI settings are ready.')));
  const rows = usage && usage.rows ? usage.rows : [];
  return html`<summary aria-label="${aria}">${ring}<span class="ac-label">${label}</span><span class="chev" aria-hidden="true">▾</span></summary>
<div class="pop ac-pop">
  <div class="stack" style="gap:4px"><strong style="font-size:16px">${head}</strong>
  <span class="ac-sub">${sub}</span></div>
  ${rows.map(r => html`<div class="ac-row"><div class="row-c" style="gap:8px"><strong>${r.name}</strong>${r.role ? html`<span class="${cls('chip', {dark: r.role === 'Main'})}">${r.role}</span>` : ''}</div>
    ${r.share != null ? html`<span class="bar"><span style="width:${Math.round(r.share * 100)}%"></span></span>` : ''}
    <div class="tiny soft">${r.text}</div></div>`)}
  <a href="#/settings/ai" style="font-size:14px;font-weight:600;align-self:flex-start">AI settings</a>
</div>`;
}

function topBarHtml() {
  return html`<div class="brandrow">
  <a class="brand" href="#/home" aria-label="Rehearse, Home">${ICON.logo}<span>Rehearse</span></a>
  <details class="aichip" id="aichip">${aiChipHtml(null)}</details>
  <span class="savepill" id="savepill" hidden><span class="dot" aria-hidden="true"></span>Not saved</span>
</div>
<nav class="mainnav" aria-label="Main">
  ${TABS.map(t => html`<a class="tab" href="${t.to}" data-tab="${t.id}">${t.label}</a>`)}
  <button type="button" class="themebtn" id="themebtn" aria-label="Dark theme" aria-pressed="false">${ICON.moon}${ICON.sun}<span class="tip" aria-hidden="true">Dark theme</span></button>
  <a class="gear" href="#/settings/ai" data-tab="settings" aria-label="Settings">${ICON.gear}<span class="tip" aria-hidden="true">Settings</span></a>
</nav>`;
}

/** Updates the AI left today chip in place (keeps it open if it is open). */
function setAiChip(usage) {
  const d = $('#aichip');
  if (!d) return;
  const open = d.open;
  setHtml(d, aiChipHtml(usage));
  d.open = open;
  // its bars draw in when it is first opened, not again on every update (APP-16)
  if (open) d.classList.add('settled');
  else if (!d.dataset.watch) { d.dataset.watch = '1'; d.addEventListener('toggle', () => { if (d.open) setTimeout(() => d.classList.add('settled'), 1200); else d.classList.remove('settled'); }); }
}

function markTab(tab) {
  for (const a of $$('#top [data-tab]')) {
    const onTab = a.dataset.tab === tab;
    a.classList.toggle('on', onTab);
    if (onTab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}

async function start() {
  Theme.init();
  const top = $('#top');
  setHtml(top, topBarHtml());
  Theme.apply(Theme.isDark());
  $('#themebtn').addEventListener('click', () => Theme.toggle());
  // A link inside the chip's popover closes it.
  on(top, 'click', '.ac-pop a', () => { $('#aichip').open = false; });
  onRoute(tab => markTab(tab));
  // A small handle for the test tools (tests/*.mjs drive the page through it). Same-origin only.
  window.Rehearse = {Notes: {addFolder, openChapters, store: NotesStore}, navigate, toast, openWindow, confirmWindow, setAiChip, api, deleteWithUndo, windowId: WINDOW_ID, Live, AI, Voice, AiSettings};
  // Claim the writer role (and import old data) before the first screen reads anything.
  try { await startSession(); } catch (e) { console.error(e); }
  startRouter();
  Voice.loadService();
  refreshAiChip(true);
  // The chip is read again when a screen opens (at most every 30 s).
  onRoute(() => refreshAiChip(false));
}
