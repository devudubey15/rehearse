// Settings › AI (board Settings) and Free setup (board FreeSetup): the backup list, keys, models, limits,
// remove key / remove from list, Add more AIs. Pure parts are in features/settings/ai-settings.logic.js. Keys never come back
// from the server (AI-03): the page only sends them, and clears its copy once saved.
import * as C from '../../logic.js';
import {$, $$, setHtml, on, html, raw, cls} from '../../shared/util.js';
import {api} from '../../shared/api.js';
import {toast} from '../../shared/ui.js';
import {navigate} from '../../shared/router.js';
import {AI, refreshAiChip} from '../ai/ai.js';


export const AiSettings = (() => {
  const OLLAMA_SITE = 'https://ollama.com';   // a link to click, never loaded by the page
  const OLLAMA_BASE_HINT = 'Ollama must be running on local system.';

  async function load() {
    await AI.load(true);
    const state = await api.get('/api/app-state').catch(() => ({}));
    const S = {
      config: AI.config, usage: AI.usage, app: state || {}, open: {}, draft: {}, replacing: {}, confirmKey: {}, confirmRemove: {},
      loading: {}, models: {}, msg: '', drag: null, dragAdd: null, over: null, err: {}, busy: {}, freeOpen: null, checking: {},
      typed: {}, info: {}, check: {}, picked: {}, about: {}, confirmAccount: null, own: {name: '', base: '', open: false, err: '', busy: false},
    };
    return S;
  }

  const provs = S => (S.config && S.config.providers) || [];
  const AUTO_CHECKED = new Set();   // checked by itself once per app start
  const byId = (S, id) => C.provById(S.config, id);
  const usageOf = (S, id) => C.usageById(S.usage, id);
  const chainOf = S => C.effectiveChain(S.config);

  // ---------- server calls ----------
  async function reload(S) {
    await AI.load(true);
    S.config = AI.config; S.usage = AI.usage;
    refreshAiChip(false);
  }
  async function saveChain(S, order) {
    const r = await api.put('/api/ai/chain', {order});
    S.config.chain = (r && r.chain) || order;
    return S.config.chain;
  }
  async function saveProvider(S, id, patch) {
    const p = byId(S, id);
    const body = {provider: id, models: Object.assign({}, p.models, patch.models || {})};
    if (p.editableBase) body.base = patch.base != null ? patch.base : p.base;
    if (patch.key) body.key = patch.key;
    await api.post('/api/config', body);
  }
  /** Reads the model list and fills the empty slots (AI-04). Returns {ok, count} or {error}. */
  async function loadModels(S, id) {
    const r = await api.get('/api/models?provider=' + encodeURIComponent(id));
    if (!r || r.error || !Array.isArray(r.models) || !r.models.length) return {error: (r && r.error) || 'No models were found.'};
    S.models[id] = r.models;
    S.info[id] = r.info || {};
    const p = byId(S, id);
    const m = C.pickModels(p.id, r.models, p.models).main;
    if (m && !sameOne(p.models, m)) await saveProvider(S, id, {models: one(m)});
    return {ok: true, count: r.models.length};
  }

  // ---------- small helpers ----------
  /** Each AI has one model (AI-06): it is saved in all three slots. */
  const one = m => ({fast: m, main: m, best: m});
  const sameOne = (models, m) => models.fast === m && models.main === m && models.best === m;
  const say = (S, m) => {
    S.msg = m;
    clearTimeout(S.msgTimer);
    S.msgTimer = setTimeout(() => { S.msg = ''; S.repaint && S.repaint(); }, 5000);
  };
  /** A note right under one AI's model box, where the user is looking ("Model saved"), for 5 seconds. */
  const sayAt = (S, id, m) => {
    S.near = {id, text: m};
    clearTimeout(S.nearTimer);
    S.nearTimer = setTimeout(() => { S.near = null; S.repaint && S.repaint(); }, 5000);
  };
  const errText = e => (e && e.message) || 'Something went wrong. Try again.';
  const hostOf = u => String(u || '').replace(/^https?:\/\//, '').replace(/\/$/, '');

  // ---------- the AI part: short rows; an opened row has three steps (Key, Models, Daily limit) ----------
  const fmtCount = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const ACCOUNT_NOTE = 'Some providers do not allow several free accounts and may block them. Use accounts made only for AI, not your main email.';
  const baseNote = p => (p.id === 'ollama' ? OLLAMA_BASE_HINT
    : p.userAdded ? 'The service\'s address for the OpenAI chat API, usually ending in /v1.'
    : 'The address of your own server, such as LM Studio.');
  const removeText = p => (p.userAdded && !p.extra ? `Remove ${p.name}? It is deleted with its keys and settings.`
    : p.extra ? `Remove ${p.name}? This key line is deleted.` : `Remove ${p.name}? Its saved key and settings go too.`);

  // ---------- Check key (AI-38): tries the chat models once each, then picks Fast, Main and Best ----------
  const SKIP = /embed|tts|image|imagen|veo|audio|aqa|guard|whisper|moderation|realtime|transcribe|live|robotics|computer-use|antigravity|deep-research|learnlm/i;
  const MAX_CHECK = 20;
  /** free: the provider says so; works / not free: a check found it. */
  function markOf(S, p, id, model) {
    const i = (S.info[id] || {})[model] || {}, c = (p.checked || {})[model];
    if (c && c.ok) return ' · works';
    if (c && c.code === 'not_free') return ' · not free';
    if (i.free) return ' · free';
    return '';
  }
  const markRank = (S, p, id, m) => { const k = markOf(S, p, id, m); return k === ' · works' ? 0 : k === ' · free' ? 1 : k === '' ? 2 : 3; };
  const KIND_WORD = {light: 'quick', full: 'works well', big: 'best'};
  const reportsFree = (S, id) => Object.values(S.info[id] || {}).some(i => i && i.free);
  const speed = ms => (!Number.isFinite(ms) ? '' : (ms / 1000).toFixed(1) + ' s' + (ms < 10000 ? '' : ' · slow'));
  const GROUPS = [
    ['needs_plan', 'The account needs a plan or a payment method'],
    ['not_free', 'Not on your free plan'],
    ['no_access', 'Not open to your key (often: paid only)'],
    ['limited', 'At their limit right now (often: not free)'],
    ['not_chat', 'Not chat models'],
    ['not_found', 'No longer available'],
    ['not_ready', 'Not set up yet'],
    ['error', 'Other problems'],
  ];
  /** The results to show: this page's check, else the saved results. */
  function resultsOf(S, p, id) {
    const t = S.check[id];
    if (t && (t.running || t.results.length || t.error)) return t;
    const saved = Object.entries(p.checked || {}).map(([model, c]) => ({model, ok: !!c.ok, code: c.code, ms: c.ms, message: c.message}));
    return saved.length ? {results: saved, running: false, saved: true} : null;
  }
  function checkHtml(S, p, id) {
    const t = resultsOf(S, p, id);
    if (!t) return html`<span class="tiny muted">${p.needsKey || p.id === 'custom' ? 'Check key' : 'Check'} tries each chat model once (up to ${MAX_CHECK} requests), then picks a working model for you.</span>`;
    if (t.running) {
      const share = t.total ? t.done / t.total : 0;
      return html`<div class="chk stack" style="gap:8px" data-test-box="${id}" role="status" aria-live="polite">
  <strong>Checking models… ${t.done} of ${t.total}</strong>
  <div class="bar"><span style="width:${Math.round(share * 100)}%"></span></div>
  <span class="tiny muted">Each model gets one tiny question. This takes about a minute.</span></div>`;
    }
    const ok = t.results.filter(r => r.ok), bad = t.results.filter(r => !r.ok);
    const keyBad = t.results.length && t.results.every(r => r.code === 'bad_key');
    // 402 (AI-38): the account needs a subscription, a payment method or credit; the provider's own words say which
    const planBad = !ok.length && t.results.length && t.results.every(r => r.code === 'needs_plan');
    const said = planBad ? String((t.results.find(r => r.message) || {}).message || '').trim() : '';
    const plan = p.free === 'no' ? 'on your plan' : 'on your free plan';
    const head = keyBad ? '✗ The key was not accepted. Replace it with a new key.'
      : planBad ? `✗ Your key is fine, but ${p.name} needs something on your account first.`
      : ok.length ? `✓ Your key works. ${ok.length} model${ok.length === 1 ? ' works' : 's work'} ${plan}.`
      : '✗ No model answered. See why below.';
    const picked = S.picked[id];
    return html`<div class="chk stack" style="gap:10px" data-test-box="${id}" role="status" aria-live="polite">
  <strong class="${keyBad || !ok.length ? 'chk-bad' : 'chk-ok'}">${head}</strong>
  ${ok.length ? html`<ul class="chk-list">${ok.slice().sort((a, b) => (a.ms || 1e9) - (b.ms || 1e9)).map(r => html`<li><span class="mono">${r.model}</span><span class="tiny muted">${speed(r.ms)} · ${KIND_WORD[C.modelKind(r.model)]}</span></li>`)}</ul>` : ''}
  ${picked ? html`<div class="small">Set for you: <strong>${picked}</strong>. You can change it in step 2.</div>` : ''}
  ${planBad ? html`<div class="small">${p.name} says: <q>${said || 'The account needs a plan or a payment method.'}</q></div>
  <span class="tiny muted">Set it up on ${p.name}'s website (a free plan to turn on, or a card to add), then press Check key again. Or remove ${p.name} from the list.</span>` : ''}
  ${bad.length && !keyBad && !planBad ? html`<details class="chk-why"><summary>${bad.length} model${bad.length === 1 ? ' does' : 's do'} not work ${plan}</summary>
    ${GROUPS.map(([code, label]) => { const g = bad.filter(r => (GROUPS.some(x => x[0] === r.code) ? r.code : 'error') === code); return g.length ? html`<div class="chk-g"><div class="tiny muted">${label}</div><div class="small mono">${g.map(r => r.model).join(', ')}</div></div>` : ''; })}
  </details>` : ''}
  ${t.error ? html`<span class="small" role="alert" style="color:var(--bad)">${t.error}</span>` : ''}
  ${t.saved ? html`<span class="tiny muted">From the last check. Press Check key to try again.</span>` : ''}
</div>`;
  }

  const stepNo = (n, title, body) => html`<div class="stp"><span class="stp-n" aria-hidden="true">${n}</span><div class="stack" style="gap:10px;min-width:0"><h4 class="stp-h">${title}</h4>${body}</div></div>`;

  function rowHtml(S, id, i, n) {
    const p = byId(S, id);
    if (!p) return '';
    const u = usageOf(S, id), now = Date.now();
    const status = S.check[id] && S.check[id].running ? 'Checking…' : C.statusOf(p, u, now), info = C.usageInfo(p, u, now);
    const open = !!S.open[id];
    const replacing = !!S.replacing[id];
    const needsKey = p.needsKey || p.id === 'custom';
    const showSaved = needsKey && p.hasKey && !replacing && !S.confirmKey[id];
    const showInput = needsKey && (!p.hasKey || replacing) && !S.confirmKey[id];
    const hasModels = p.id !== 'claude-code';
    const list = S.models[id] || [];
    const typed = !!S.typed[id];
    const running = !!(S.check[id] && S.check[id].running);
    const GROUP_NAME = {light: 'Quick', full: 'Works well', big: p.free === 'no' ? 'Best' : 'Best on your free plan'};
    const okList = Object.keys(p.checked || {}).filter(m => p.checked[m] && p.checked[m].ok);
    const sel = () => {
      const cur = p.models.main || '';
      if (typed) return html`<input class="field mono" data-model-text="main" data-id="${id}" aria-label="Model name" spellcheck="false" autocomplete="off" placeholder="Model name" value="${cur}">`;
      // after a check: only the working models, in three groups (AI-06, AI-38)
      const opt = (o, extra) => html`<option value="${o}" ${o === cur ? raw('selected') : ''}>${o}${extra}</option>`;
      const group = (label, items, extra) => (items.length ? html`<optgroup label="${label}"><legend>${label}</legend>${items.map(o => opt(o, extra(o)))}</optgroup>` : '');
      let body;
      if (okList.length) {
        const ms = m => (p.checked[m].ms || 1e9);
        const of = k => okList.filter(m => C.modelKind(m) === k).sort((a, b) => ms(a) - ms(b));
        const lost = cur && !okList.includes(cur) ? [cur] : [];
        body = [group(GROUP_NAME.light, of('light'), o => speed(p.checked[o].ms) ? ' · ' + speed(p.checked[o].ms) : ''), group(GROUP_NAME.full, of('full'), o => speed(p.checked[o].ms) ? ' · ' + speed(p.checked[o].ms) : ''),
          group(GROUP_NAME.big, of('big'), o => speed(p.checked[o].ms) ? ' · ' + speed(p.checked[o].ms) : ''), group(p.checked[cur] ? 'Did not work' : 'Not checked', lost, () => '')];
      } else {
        const opts = list.slice();
        if (cur && !opts.includes(cur)) opts.unshift(cur);
        const of = k => opts.filter(m => C.modelKind(m) === k).sort((a, b) => markRank(S, p, id, a) - markRank(S, p, id, b));
        body = opts.length ? ['light', 'full', 'big'].map(k => group(GROUP_NAME[k].replace(' on your free plan', ''), of(k), o => markOf(S, p, id, o))) : [html`<option value="">Not loaded</option>`];
      }
      return html`<select class="sel" data-model="main" data-id="${id}" aria-label="Model"><button type="button" class="sel-btn"><selectedcontent></selectedcontent><span class="chev" aria-hidden="true">▾</span></button>${body}</select>`;
    };
    const limitsOn = id !== 'ollama' && id !== 'claude-code';
    const lim = (u && u.limit) || {};
    const good = C.goodToKnow(p);
    const canRemove = n >= 2;
    const works = Object.values(p.checked || {}).filter(c => c && c.ok).length;
    const state = C.statusTone(status);
    const checkBtn = html`<button type="button" class="btn sm" data-act="check-key" data-id="${id}" ${running || (needsKey && !p.hasKey && !p.userAdded && id !== 'custom') ? raw('disabled') : ''}>${running ? 'Checking…' : (needsKey ? 'Check key' : 'Check')}</button>`;

    // step 1: address (when it can be changed) and key, with Check key and its result
    const step1 = html`
      ${p.editableBase && C.isCloudflare(p) ? html`<div class="stack" style="gap:6px"><label class="tiny muted" for="url-${id}">Account ID</label>
        <input id="url-${id}" class="field mono" data-cfid="${id}" value="${C.cfIdOfBase(p.base)}" placeholder="32 letters and numbers, such as 0123456789abcdef0123456789abcdef" autocomplete="off" spellcheck="false">
        <span class="tiny muted">In the Cloudflare dashboard: AI › Workers AI › Use REST API › Account ID. The app builds the address from it.</span>
        ${S.cfErr && S.cfErr[id] ? html`<span class="small" style="color:var(--bad)" role="alert">${S.cfErr[id]}</span>` : ''}</div>`
      : p.editableBase ? html`<div class="stack" style="gap:6px"><label class="tiny muted" for="url-${id}">${id === 'ollama' ? 'Ollama address' : 'Server address'}</label>
        <input id="url-${id}" class="field mono" data-base="${id}" value="${p.base || ''}" placeholder="${p.baseHint || 'http://localhost:1234/v1'}">
        <span class="tiny muted">${baseNote(p)}</span></div>` : ''}
      ${needsKey ? html`<div class="stack" style="gap:6px">
        ${p.editableBase ? html`<span class="tiny muted">API key</span>` : ''}
        ${showSaved ? html`<div class="row-c keyline"><div class="field keysaved">Key saved · never shown</div>${checkBtn}<button type="button" class="btn ghost sm" data-act="replace-key" data-id="${id}">Replace</button><button type="button" class="btn ghost sm" data-act="ask-remove-key" data-id="${id}">Remove</button></div>` : ''}
        ${S.confirmKey[id] ? html`<div class="row-c small" style="gap:8px"><span>Remove the saved key?</span><button type="button" class="btn sm" data-act="remove-key" data-id="${id}">Yes, remove</button><button type="button" class="btn ghost sm" data-act="cancel-key" data-id="${id}">Keep it</button></div>` : ''}
        ${showInput ? html`<div class="row-c keyline"><input class="field" style="flex:1 1 160px;width:auto" type="password" autocomplete="off" spellcheck="false" data-key-input="${id}" aria-label="API key for ${p.name}" placeholder="Paste the key here" value="${S.draft[id] || ''}">
          <button type="button" class="btn sm" data-act="save-key" data-id="${id}" ${C.keyLooksOk(S.draft[id]) && !S.busy[id] ? '' : raw('disabled')}>${S.busy[id] ? 'Saving…' : 'Save key'}</button>
          ${p.hasKey && replacing ? html`<button type="button" class="btn ghost sm" data-act="cancel-key" data-id="${id}">Cancel</button>` : ''}</div>` : ''}
        ${S.err[id] ? html`<span class="small" role="alert" style="color:var(--bad)">${S.err[id]}</span>` : ''}
        ${p.keyUrl && !showSaved ? html`<span class="small soft">Get a key: <a href="${p.keyUrl}" target="_blank" rel="noopener">${hostOf(p.keyUrl)}</a></span>` : ''}
        ${p.userAdded && !p.hasKey ? html`<div class="row-c" style="gap:8px">${checkBtn}<span class="tiny muted">No key needed? Check it without one.</span></div>` : ''}
      </div>` : html`<div class="row-c" style="gap:8px">${checkBtn}${id === 'claude-code' ? html`<span class="small soft">Nothing to enter: it uses Claude Code on local system.</span>` : ''}</div>`}
      ${checkHtml(S, p, id)}`;

    const step2 = html`
      <div class="model1">${sel()}</div>
      <div class="row-c" style="gap:6px;flex-wrap:wrap">
        <button type="button" class="linkbtn" data-act="load-models" data-id="${id}" ${S.loading[id] || (needsKey && !p.hasKey && !p.userAdded && id !== 'custom') ? raw('disabled') : ''}>${S.loading[id] ? 'Loading…' : (list.length ? 'Reload the model list' : 'Load the model list')}</button>
        <span class="muted" aria-hidden="true">·</span>
        <button type="button" class="linkbtn" data-act="type-models" data-id="${id}">${typed ? 'Pick from the list' : 'Type the names'}</button>
      </div>
      ${S.near && S.near.id === id ? html`<span class="small saved-note" role="status">✓ ${S.near.text}</span>` : ''}
      ${S.err['m' + id] ? html`<span class="small" role="alert" style="color:var(--bad)">${S.err['m' + id]}</span>` : ''}
      ${okList.length && !typed ? html`<span class="tiny muted">Every job uses this model. Only the models that worked in the last check are listed${okList.length > 1 ? `. If this model reaches its limit, another working model of ${p.name} takes over by itself` : ''}.</span>` : html`<span class="tiny muted">Every job uses this model.</span>`}
      ${okList.length && !typed && !okList.some(m => C.modelKind(m) === 'big') ? html`<span class="tiny muted">No bigger model (Pro, large…) works ${p.free === 'no' ? 'with this key' : 'on your free plan'}.</span>` : ''}
      ${list.length && reportsFree(S, id) ? html`<span class="tiny muted">${p.name} says ${list.filter(m => ((S.info[id] || {})[m] || {}).free).length} of ${list.length} models are free: they are marked "free" and listed first.</span>` : ''}`;

    // AI-32 (decided on 2026-12-24): the limit comes from the AI itself, or its published free limit; never typed
    const step3 = html`<span class="small">${C.limitText(p, u)}</span>
      ${p.limitsUrl ? html`<a class="tiny muted" href="${p.limitsUrl}" target="_blank" rel="noopener">${p.name}'s limits page</a>` : ''}`;

    let num = 0;
    const nxt = () => ['①', '②', '③'][num++];
    return html`<div class="${cls('prow', {last: i === n - 1, over: S.over === id && S.drag && S.drag !== id, drag: S.drag === id, open})}" data-row="${id}">
  <div class="row-c" style="gap:12px">
    <span class="grip" draggable="true" data-id="${id}" title="Drag to change the order" aria-hidden="true">⋮⋮</span><span class="num">${i + 1}</span>
    <strong style="font-size:17px">${p.name}</strong>
    ${i === 0 ? html`<span class="chip dark">Main</span>` : ''}
    <span class="stat ${state}"><span class="si" aria-hidden="true"></span>${status.replace('✓ ', '')}</span>
    ${limitTagHtml(p.limitEvery)}
    <div class="row-end">
      <button type="button" class="mv" data-act="up" data-id="${id}" aria-label="Move ${p.name} up" ${i === 0 || id === 'ollama' ? raw('disabled') : ''}>↑</button>
      <button type="button" class="mv" data-act="down" data-id="${id}" aria-label="Move ${p.name} down" ${i === n - 1 || chainOf(S)[i + 1] === 'ollama' ? raw('disabled') : ''}>↓</button>
      <button type="button" class="btn ghost sm" data-act="toggle" data-id="${id}" aria-expanded="${open ? 'true' : 'false'}">${open ? 'Close' : 'Open'}</button>
    </div>
  </div>
  ${info.share != null ? html`<div class="pad76 stack" style="gap:6px"><div class="bar"><span style="width:${Math.round(info.share * 100)}%"></span></div>
    <div class="small soft">${works ? works + ' models work · ' : ''}${info.label}<strong style="color:var(--ink)">${info.strong}</strong>${info.rest}</div></div>`
    : html`<div class="pad76 small soft">${works ? works + ' model' + (works === 1 ? ' works' : 's work') + ' · ' : ''}${info.line}</div>`}
  ${open ? html`<div class="det2">
    ${stepNo(nxt(), C.isCloudflare(p) ? 'Account ID and API key' : needsKey ? 'API key' : (p.editableBase ? 'Address' : 'Check'), step1)}
    ${hasModels ? stepNo(nxt(), 'Model', step2) : ''}
    ${limitsOn ? stepNo(nxt(), 'Daily limit', step3) : ''}
    ${S.confirmAccount === id ? html`<div class="det-foot"><div class="note-hl" style="flex:1 1 100%">${ACCOUNT_NOTE}</div><button type="button" class="btn sm" data-act="add-account" data-id="${id}">Add the key line</button><button type="button" class="btn ghost sm" data-act="cancel-account" data-id="${id}">Cancel</button></div>`
      : S.confirmRemove[id] ? html`<div class="det-foot"><span class="small">${removeText(p)}</span><button type="button" class="btn sm" data-act="do-remove" data-id="${id}">Yes, remove</button><button type="button" class="btn ghost sm" data-act="cancel-remove" data-id="${id}">Keep it</button></div>`
      : html`<div class="det-foot">
        ${p.canAddAccount ? html`<button type="button" class="linkbtn" data-act="ask-account" data-id="${id}" title="For a second account: it gets its own line in the list, and takes over when this one's limit runs out.">Add another key</button><span class="muted" aria-hidden="true">·</span>` : ''}
        <button type="button" class="linkbtn" data-act="about" data-id="${id}" aria-expanded="${S.about[id] ? 'true' : 'false'}">About this AI ${S.about[id] ? '▴' : '▾'}</button>
        <span style="margin-left:auto" class="row-c">${!canRemove ? html`<span class="tiny muted">Keep at least one AI in the list.</span>` : ''}<button type="button" class="btn ghost sm" data-act="ask-remove" data-id="${id}" ${canRemove ? '' : raw('disabled')}>Remove from list</button></span>
      </div>`}
    ${S.about[id] ? html`<div class="about stack" style="gap:8px">
      ${good.note ? html`<div class="note-hl">${good.note}</div>` : ''}
      ${good.extra.map(t => html`<div class="small soft">${t}</div>`)}
      ${p.help ? html`<div class="small muted">${p.help}</div>` : ''}
      ${p.keyUrl && showSaved ? html`<span class="small soft">Get a key: <a href="${p.keyUrl}" target="_blank" rel="noopener">${hostOf(p.keyUrl)}</a></span>` : ''}
    </div>` : ''}
  </div>` : ''}
</div>`;
  }

  /** AI-42: when the free amount comes back: "Daily limit" on rows, "daily" on the Add chips. */
  const limitTagHtml = every => { const t = C.limitTag(every); return t ? html`<span class="${cls('ltag', 'ltag-' + every)}" title="When the free amount comes back">${t.word}</span>` : ''; };
  const limitTagSmall = every => { const t = C.limitTag(every); return t ? html`<small class="ltag-s">${t.short}</small>` : ''; };

  // ---------- Add an AI: groups ----------
  const ADD_GROUPS = [
    ['Free, no card', p => (p.free === 'yes' || p.free === 'some') && p.id !== 'ollama'],
    ['Free trial', p => p.free === 'trial'],
    ['Paid', p => (p.free === 'no' || p.free === 'depends') && p.id !== 'claude-code' && !p.userAdded],
    ['On local system', p => p.id === 'ollama' || p.id === 'claude-code'],
    ['Added by you', p => !!p.userAdded],
  ];
  /** AI-41: how many 20-minute interviews all the AIs together give in a day, and each AI's share. */
  function capHtml(S) {
    const d = C.dailyTotal(S.config, S.usage);
    if (!d.rows.length) return '';
    const max = Math.max(1e-9, ...d.rows.map(r => r.perDay || 0));
    const known = d.rows.some(r => r.perDay != null);
    const val = r => (r.perDay == null ? '—' : r.perDay < 1 ? 'under 1' : 'about ' + Math.round(r.perDay));
    return html`<div class="pbox capbox" data-cap>
    <div class="pbox-head"><h3>All your AIs together</h3><span class="tiny muted">20-minute interviews a day, from each AI's daily limit</span></div>
    <div class="cap-body">
      <div class="cap-hero">${d.total > 0 ? html`<strong class="cap-n">About ${d.total}</strong> <span>interview${d.total === 1 ? '' : 's'} a day</span>`
        : known ? html`<strong class="cap-n">Under 1</strong> <span>interview a day</span>`
        : html`<strong class="cap-n cap-none">Not known yet</strong> <span>no AI's daily limit is known so far</span>`}</div>
      <div class="cap-rows" role="list">${d.rows.map(r => html`<div class="cap-row" role="listitem" data-cap-row="${r.id}">
        <span class="cap-name">${r.name}</span>
        ${r.perDay != null ? html`<span class="bar" aria-hidden="true"><span style="width:${Math.max(3, Math.round(r.perDay / max * 100))}%"></span></span>` : html`<span aria-hidden="true"></span>`}
        <span class="cap-v">${val(r)}</span>
        <span class="tiny muted cap-from">${r.from}</span></div>`)}</div>
      ${d.unknown ? html`<p class="tiny muted" style="margin:0">For an AI whose limit is not known yet, the app learns it on the days its limit runs out (the average of the last 7 days). It never sends extra requests to find it.</p>` : ''}
    </div>
  </div>`;
  }
  function listHtml(S) {
    const ids = chainOf(S);
    const n = ids.length;
    const avail = provs(S).filter(p => !ids.includes(C.aiKey(p)) && !p.extra && p.id !== 'custom');
    const first = n ? byId(S, ids[0]) : null;
    const firstStatus = first ? C.statusOf(first, usageOf(S, ids[0]), Date.now()) : '';
    return html`<section aria-labelledby="ai-h" class="stack" style="gap:16px">
  <div class="stack" style="gap:4px"><h2 id="ai-h" style="margin:0;font-size:26px">AI</h2>
    <div class="soft">The first AI in the list runs everything. If it fails or its limit runs out, the next one takes over by itself.</div></div>
  <div class="msgline" role="status" aria-live="polite">${S.msg}</div>
  ${first && firstStatus === 'Not checked yet' ? html`<div class="help">${first.name} is first in the list and runs everything. It is not checked yet: press Check once to be sure it works.</div>`
    : first && firstStatus !== '✓ Ready' ? html`<div class="warnbox">${first.name} is first in the list, but it is not ready (${firstStatus.replace('✓ ', '').toLowerCase()}). The next ready AI runs everything until then.</div>` : ''}
  ${!n ? html`<div class="warnbox">No AI is in your list yet. Add one below, or use the Free setup.</div>` : ''}
  ${capHtml(S)}
  <div class="pbox" data-ailist>
    <div class="pbox-head"><h3>Your AIs</h3><span class="tiny muted">Drag the rows or use the arrows to change the order. Drag a name from below to add it.</span></div>
    <div data-rows>${ids.map((id, i) => rowHtml(S, id, i, n))}</div>
  </div>
</section>
<section aria-labelledby="add-h" class="pbox" data-aiadd>
  <div class="pbox-head"><h3 id="add-h">Add an AI</h3><span class="tiny muted">Hover a name to see what it is. Drag an AI here to remove it.</span></div>
  <div class="addgroups">
  ${ADD_GROUPS.map(([label, test]) => { const g = avail.filter(test); return g.length ? html`<div class="addg"><div class="addg-h">${label}</div><div class="addg-list">${g.map(p => html`<button type="button" class="addchip" draggable="true" data-act="add" data-id="${C.aiKey(p)}" title="${C.providerDesc(p)}" aria-label="Add ${p.name} to the list">${p.name}${limitTagSmall(p.limitEvery)}<span aria-hidden="true">+</span></button>`)}</div></div>` : ''; })}
  ${ownHtml(S)}
  </div>
</section>
<div class="row-b small soft"><span>Keys stay on local system, in a file only you can read. They never come back to this screen.</span><a class="btn ghost" href="#/setup/free">Open Free setup</a></div>`;
  }

  /** "Your own AI" (AI-37): a name and an address of any OpenAI-compatible service. */
  function ownHtml(S) {
    const o = S.own;
    if (!o.open) return html`<div class="addg"><div class="addg-h">Your own AI</div><div class="addg-list"><button type="button" class="addchip" data-act="own-open" title="Any service that speaks the OpenAI chat API: you give its name and address">Add your own<span aria-hidden="true">+</span></button></div></div>`;
    const ok = o.name.trim() && /^https?:\/\/\S+/.test(o.base.trim()) && !o.busy;
    return html`<div class="addg" data-own><div class="addg-h">Your own AI</div>
  <div class="row-c" style="flex-wrap:wrap;align-items:flex-end;gap:12px">
  <label class="tiny muted stack" style="gap:4px;flex:1 1 160px">Name<input class="field" data-own-field="name" maxlength="40" autocomplete="off" placeholder="Such as Together" value="${o.name}"></label>
  <label class="tiny muted stack" style="gap:4px;flex:2 1 260px">Address<input class="field mono" data-own-field="base" autocomplete="off" spellcheck="false" placeholder="https://api.example.com/v1" value="${o.base}"></label>
  <button type="button" class="btn sm" data-act="own-add" ${ok ? '' : raw('disabled')}>${o.busy ? 'Adding…' : 'Add to list'}</button>
  <button type="button" class="btn ghost sm" data-act="own-cancel">Cancel</button></div>
  <span class="tiny muted">The address is the one the service gives for the OpenAI chat API, usually ending in /v1. Then enter its key, if it needs one, and check it.</span>
  ${o.err ? html`<span class="small" role="alert" style="color:var(--bad)">${o.err}</span>` : ''}
</div>`;
  }

  // ---------- Free setup ----------
  function freeOrder(S) {
    const fs = (S.config && S.config.freeSetup) || {};
    const ids = [fs.main].concat(fs.backups || []).filter(id => id && byId(S, id));
    return ids;
  }
  function stepHtml(S, id, i) {
    const p = byId(S, id);
    const done = p.ready && !S.replacing[id];
    const optional = i >= 2;
    const cur = S.freeOpen || (freeOrder(S).find(x => !byId(S, x).ready) || '');
    const isCur = cur === id;
    const isOllama = id === 'ollama';
    const role = i === 0 ? 'Main' : 'Backup ' + i;
    const roleLabel = id === 'ollama' ? 'Last resort' : role;
    const numCls = done ? 'num done' : (isCur ? 'num' : 'num off');
    return html`<li class="${cls('step', {cur: isCur && !done})}" data-step="${id}">
  <div class="row-c" style="gap:12px;flex-wrap:nowrap;align-items:flex-start">
    <span class="${numCls}" aria-hidden="true">${done ? '✓' : i + 1}</span>
    <span class="row-c" style="gap:8px 12px;flex:1;min-width:0"><strong style="font-size:18px">${p.name}</strong><span class="${cls('chip', {dark: i === 0})}">${roleLabel}</span>
    ${optional ? html`<span class="chip line">Optional</span>` : ''}</span>
    <span style="margin-left:auto;flex:none" class="row-c">
      ${done ? html`<span class="chip">✓ ${isOllama ? 'Found' : 'Key works'}</span>`
        : (S.checking[id] ? html`<span class="chip line">Checking…</span>`
        : (S.err[id] ? html`<span class="chip line">${isOllama ? 'Not installed' : 'Not accepted'}</span>`
        : (isCur ? html`<span class="chip line">${isOllama ? 'Waiting for Ollama' : 'Waiting for the key'}</span>`
        : html`<button type="button" class="btn ghost sm" data-act="free-open" data-id="${id}">Set up</button>`)))}
    </span>
  </div>
  <div class="soft">${C.freeDesc(p)}</div>
  ${done && !isOllama ? html`<div class="row-c" style="gap:8px"><div class="field keysaved">Key saved · never shown</div><button type="button" class="btn ghost" data-act="replace-key" data-id="${id}">Change</button></div>` : ''}
  ${done && !isOllama ? html`<div class="note-hl">${C.trainingNote(p)}</div>` : ''}
  ${!done && isCur && !isOllama ? html`<ol class="how">
      <li>Open <a href="${p.keyUrl}" target="_blank" rel="noopener">${hostOf(p.keyUrl)}</a> and sign in.</li>
      <li>Create an API key and copy it.</li>
      <li>Paste it here and press Check.</li></ol>
    <div class="row-c" style="gap:8px"><input class="field" style="flex:1 1 200px;width:auto" type="password" autocomplete="off" spellcheck="false" data-key-input="${id}" aria-label="${p.name} key" placeholder="${'Paste your ' + p.name + ' key'}" value="${S.draft[id] || ''}">
      <button type="button" class="btn" data-act="free-check" data-id="${id}" ${C.keyLooksOk(S.draft[id]) && !S.checking[id] ? '' : raw('disabled')}>Check</button></div>
    ${S.err[id] ? html`<span class="small" role="alert" style="color:var(--bad)">${S.err[id]}</span>` : ''}
    <div class="softbox">${C.trainingNote(p)}</div>` : ''}
  ${!done && isCur && isOllama ? html`<div class="row-b small soft"><span>Install it from <a href="${OLLAMA_SITE}" target="_blank" rel="noopener">ollama.com</a>, then press Check again.</span>
      <button type="button" class="btn ghost" data-act="free-check" data-id="${id}" ${S.checking[id] ? raw('disabled') : ''}>Check again</button></div>
    ${S.err[id] ? html`<span class="small" role="alert" style="color:var(--bad)">${S.err[id]}</span>` : ''}` : ''}
</li>`;
  }

  function freeHtml(S) {
    const order = freeOrder(S);
    if (!order.length) return html`<div class="empty"><strong>No free setup is suggested</strong><span>Add an AI in AI settings.</span></div>`;
    const inChain = chainOf(S).filter(id => !order.includes(id));
    const full = C.ollamaLast(order.concat(inChain));
    const firstReady = full.find(id => byId(S, id) && byId(S, id).ready);
    return html`<section aria-labelledby="fs-h" class="freehero">
  <div class="stack" style="gap:8px;flex:1 1 420px">
    <div class="pill-w">First time</div>
    <h2 id="fs-h" style="margin:0;font-size:32px">Free setup</h2>
    <div style="font-size:16px;line-height:1.5;color:var(--text-1)">Rehearse needs one AI to run. These are free. Set up the first two in about 5 minutes: with a backup, the interview never stops when one limit runs out.</div>
  </div>
  <div class="fs-est"><div class="tiny muted">With the first two set up</div><div style="font-size:20px;font-weight:700">A few interviews a day</div><div class="tiny muted">The exact number shows in the top bar once your keys are in</div></div>
</section>
<div class="row-c" style="gap:28px;align-items:flex-start">
  <ol aria-label="Steps" class="steps">${order.map((id, i) => stepHtml(S, id, i))}</ol>
  <aside aria-labelledby="bl-h" class="free-aside">
    <div class="pbox" style="padding:20px;gap:12px;display:flex;flex-direction:column">
      <h3 id="bl-h" style="margin:0;font-size:18px">Your backup list</h3>
      <ol class="mini">${full.map((id, i) => {
        const p = byId(S, id);
        const ready = p.ready;
        return html`<li><span><strong>${i + 1}</strong> · ${p.name}</span>${ready ? html`<span class="${cls('chip', {dark: id === firstReady})}">${(id === firstReady ? 'Main · ' : '') + (p.check === 'ok' ? 'ready' : 'not checked yet')}</span>` : html`<span class="small muted">${i < 2 ? (p.id === 'ollama' ? 'not found' : 'needs a key') : 'optional'}</span>`}</li>`;
      })}</ol>
      <div class="tiny muted" style="line-height:1.45">The order follows today's free limits. You can change it later in Settings.</div>
      <button type="button" class="btn" data-act="free-save" ${firstReady ? '' : raw('disabled')}>Save this order</button>
      <a class="btn ghost" href="#/settings/ai" data-act="free-skip">Skip, I'll choose myself</a>
    </div>
    <div class="small soft" style="line-height:1.5;padding:0 4px">Keys stay on local system, in a file only you can read. They never come back to this screen.</div>
  </aside>
</div>`;
  }

  // ---------- events ----------
  function mount(el, S, mode) {
    const offs = [];
    const paint = () => {
      const root = $('[data-ai-root]', el);
      if (!root) return;
      const y = window.scrollY;
      setHtml(root, mode === 'free' ? freeHtml(S) : listHtml(S));
      window.scrollTo(0, y);
      // the bars draw in once (APP-16); a repaint must not replay it on every row
      if (!root.classList.contains('settled')) setTimeout(() => root.classList.add('settled'), 1200);
    };
    S.repaint = paint;
    const done = (S2, f) => async (...a) => { try { await f(...a); } catch (e) { console.error(e); say(S, errText(e)); } paint(); };

    async function afterKey(id, free) {
      // Save the key, read the model list, fill empty model slots (AI-04). A key that does not work is taken out again.
      const key = (S.draft[id] || '').trim();
      S.busy[id] = true; S.checking[id] = true; S.err[id] = ''; paint();
      try {
        await saveProvider(S, id, {key});
        S.draft[id] = '';
        await reload(S);
        const r = await loadModels(S, id);
        if (r.error) {
          if (free) { await api.del('/api/config/' + encodeURIComponent(id) + '/key').catch(() => {}); S.err[id] = r.error; }
          else S.err['m' + id] = r.error;
        } else S.err[id] = '';
        S.replacing[id] = false;
        await reload(S);
        if (!r.error) say(S, `Key saved for ${byId(S, id).name}. It stays on local system.` + (free ? '' : ' Checking its models now…'));
        if (!r.error && !free) { S.busy[id] = false; S.checking[id] = false; S.open[id] = true; await acts['check-key'](id); say(S, `Key saved for ${byId(S, id).name}. Its check is below.`); }
      } catch (e) { S.err[id] = errText(e); } finally { S.busy[id] = false; S.checking[id] = false; }
      paint();
    }

    const acts = {
      toggle: id => { S.open[id] = !S.open[id]; },
      up: async id => { const o = chainOf(S), to = o.indexOf(id) - 1; const n = C.moveInChain(o, id, to); await saveChain(S, n); say(S, `${byId(S, id).name} is now number ${n.indexOf(id) + 1}.`); await reload(S); },
      down: async id => { const o = chainOf(S), to = o.indexOf(id) + 1; const n = C.moveInChain(o, id, to); await saveChain(S, n); say(S, `${byId(S, id).name} is now number ${n.indexOf(id) + 1}.`); await reload(S); },
      add: async id => {
        await saveChain(S, chainOf(S).concat(id)); await reload(S);
        const p = byId(S, id); S.open[id] = true;
        say(S, `${p.name} is at the end of the list.` + (p.needsKey || id === 'custom' ? ' Enter its key to use it.' : (p.editableBase ? ' Check its address.' : '')));
      },
      'replace-key': id => { S.replacing[id] = true; S.draft[id] = ''; if (mode === 'free') S.freeOpen = id; },
      'ask-remove-key': id => { S.confirmKey[id] = true; },
      'cancel-key': id => { S.confirmKey[id] = false; S.replacing[id] = false; S.draft[id] = ''; },
      'remove-key': async id => { S.confirmKey[id] = false; await api.del('/api/config/' + encodeURIComponent(id) + '/key'); await reload(S); say(S, `Key removed from ${byId(S, id).name}.`); },
      'save-key': id => afterKey(id, false),
      'free-check': async id => {
        if (id === 'ollama') {
          S.checking[id] = true; S.err[id] = ''; paint();
          try {
            const r = await loadModels(S, id);
            if (r.error) S.err[id] = 'Ollama was not found, or has no model yet. Install it, run it, then press Check again.';
            await reload(S);
          } finally { S.checking[id] = false; }
        } else await afterKey(id, true);
      },
      'free-open': id => { S.freeOpen = id; },
      'free-save': async () => {
        const order = freeOrder(S), inChain = chainOf(S).filter(id => !order.includes(id));
        await saveChain(S, C.ollamaLast(order.concat(inChain)));
        await api.patch('/api/app-state', {firstRunDone: true});
        await reload(S);
        toast('Your backup list is saved. You can change it in Settings.');
        navigate('#/settings/ai');
      },
      'free-skip': async () => { await api.patch('/api/app-state', {firstRunDone: true}).catch(() => {}); navigate('#/settings/ai'); },
      'load-models': async id => {
        S.loading[id] = true; S.err['m' + id] = ''; paint();
        try {
          const r = await loadModels(S, id);
          if (r.error) { S.err['m' + id] = r.error + ' You can type the model names instead.'; S.typed[id] = true; } else { S.typed[id] = false; say(S, `Model list loaded for ${byId(S, id).name}.`); }
          await reload(S);
        } finally { S.loading[id] = false; }
      },
      'type-models': id => { S.typed[id] = !S.typed[id]; },
      about: id => { S.about[id] = !S.about[id]; },
      'check-key': async id => {
        const t = S.check[id] = {running: true, results: [], error: '', done: 0, total: 0};
        S.picked[id] = null; paint();
        if (!(S.models[id] || []).length) {
          const r = await loadModels(S, id).catch(e => ({error: errText(e)}));
          if (r.error) { t.running = false; t.error = r.error + ' Type the model names in step 2, then check again.'; S.typed[id] = true; await reload(S); return; }
        }
        const p0 = byId(S, id), info = S.info[id] || {};
        let list = (S.models[id] || []).filter(m => !SKIP.test(m));
        if (reportsFree(S, id)) list = list.filter(m => (info[m] || {}).free);
        const mine = [p0.models.main].filter(m => m && list.includes(m));
        list = [...new Set(mine.concat(list))].slice(0, MAX_CHECK);
        if (!list.length) list = [p0.models.main].filter(Boolean);
        t.total = list.length; paint();
        for (const m of list) {
          try {
            const r = await api.post('/api/ai/test/' + encodeURIComponent(id), {models: [m], worked: t.results.some(x => x.ok)});
            const one = r && r.results && r.results[0];
            if (one) t.results.push(one);
            if (one && (one.code === 'bad_key' || one.code === 'needs_plan')) break;
          } catch (e) { t.error = errText(e); break; }
          t.done++; paint();
        }
        t.running = false;
        const ok = t.results.filter(r => r.ok);
        if (ok.length) {
          const works = Object.fromEntries(ok.map(r => [r.model, true]));
          const p = byId(S, id), pick = works[p.models.main] ? p.models.main : C.pickWorking(ok, {}, works).main;
          if (!sameOne(p.models, pick)) await saveProvider(S, id, {models: one(pick)});
          S.picked[id] = pick;
        }
        await reload(S);
      },
      'ask-account': async id => {
        if (S.app.accountNoteShown) return acts['add-account'](id);
        S.confirmAccount = id;
      },
      'cancel-account': () => { S.confirmAccount = null; },
      'add-account': async id => {
        S.confirmAccount = null;
        if (!(S.config.chain || []).length) await saveChain(S, chainOf(S));
        const r = await api.post('/api/config/' + encodeURIComponent(id) + '/accounts', {});
        if (!S.app.accountNoteShown) {
          S.app.accountNoteShown = true;
          api.patch('/api/app-state', {accountNoteShown: true}).catch(() => {});
        }
        await reload(S);
        const p = byId(S, r.account);
        S.open[r.account] = true;
        say(S, `${p ? p.name : 'The new key line'} is in the list. Enter its key to use it.`);
      },
      'own-open': () => { S.own.open = true; S.own.err = ''; },
      'own-cancel': () => { S.own = {name: '', base: '', open: false, err: '', busy: false}; },
      'own-add': async () => {
        S.own.busy = true; S.own.err = ''; paint();
        try {
          if (!(S.config.chain || []).length) await saveChain(S, chainOf(S));
          const r = await api.post('/api/config/providers', {name: S.own.name.trim(), base: S.own.base.trim()});
          S.own = {name: '', base: '', open: false, err: '', busy: false};
          await reload(S);
          S.open[r.account] = true; S.typed[r.account] = false;
          say(S, `${byId(S, r.account).name} is in the list. Enter its key, if it needs one, and its models.`);
        } catch (e) { S.own.err = errText(e); S.own.busy = false; }
      },
      'ask-remove': id => { if (chainOf(S).length >= 2) S.confirmRemove[id] = true; },
      'cancel-remove': id => { S.confirmRemove[id] = false; },
      'do-remove': async id => {
        if (chainOf(S).length < 2) return;
        const gone = byId(S, id), name = gone.name, deleted = gone.extra || gone.userAdded;
        if (!(S.config.chain || []).length) await saveChain(S, chainOf(S));
        const r = await api.del('/api/config/' + encodeURIComponent(id));
        S.config.chain = (r && r.chain) || chainOf(S).filter(x => x !== id);
        S.confirmRemove[id] = false; S.open[id] = false;
        await reload(S);
        say(S, deleted ? `${name} is deleted.` : `${name} is out of the list. You can add it again below.`);
      },
    };
    offs.push(on(el, 'click', '[data-act]', (e, b) => {
      const act = b.dataset.act, id = b.dataset.id;
      if (!acts[act] || b.disabled) return;
      e.preventDefault();
      const r = acts[act](id);
      Promise.resolve(r).catch(err => { console.error(err); say(S, errText(err)); }).then(paint);
      if (!(r && r.then)) paint();
    }));
    // typing a key does not repaint (it would lose the cursor); only the Save button follows
    offs.push(on(el, 'input', '[data-key-input]', (e, inp) => {
      const id = inp.dataset.keyInput;
      S.draft[id] = inp.value;
      const b = $(`[data-act=save-key][data-id="${id}"], [data-act=free-check][data-id="${id}"]`, el);
      if (b) b.disabled = !C.keyLooksOk(inp.value) || !!S.busy[id];
    }));
    offs.push(on(el, 'keydown', '[data-key-input]', (e, inp) => {
      if (e.key !== 'Enter') return;
      const b = $(`[data-act=save-key][data-id="${inp.dataset.keyInput}"], [data-act=free-check][data-id="${inp.dataset.keyInput}"]`, el);
      if (b && !b.disabled) b.click();
    }));
    offs.push(on(el, 'input', '[data-own-field]', (e, inp) => {
      S.own[inp.dataset.ownField] = inp.value;
      const b = $('[data-act=own-add]', el);
      if (b) b.disabled = !(S.own.name.trim() && /^https?:\/\/\S+/.test(S.own.base.trim())) || S.own.busy;
    }));
    offs.push(on(el, 'keydown', '[data-own-field]', e => {
      if (e.key !== 'Enter') return;
      const b = $('[data-act=own-add]', el);
      if (b && !b.disabled) b.click();
    }));
    offs.push(on(el, 'change', '[data-model-text]', done(S, async (e, inp) => {
      const id = inp.dataset.id, v = inp.value.trim();
      await saveProvider(S, id, {models: one(v)});
      await reload(S);
      sayAt(S, id, v ? `Model saved: ${v}.` : 'Model cleared.');
    })));
    offs.push(on(el, 'change', '[data-model]', done(S, async (e, sel) => {
      const id = sel.dataset.id;
      if (!sel.value) return;
      await saveProvider(S, id, {models: one(sel.value)});
      await reload(S);
      sayAt(S, id, `Model saved: ${sel.value}. Every job uses it from now on.`);
    })));
    // AI-40: Cloudflare asks only for the Account ID; a pasted Cloudflare link works too
    offs.push(on(el, 'change', '[data-cfid]', done(S, async (e, inp) => {
      const id = inp.dataset.cfid, r = C.cfAccountId(inp.value);
      S.cfErr = S.cfErr || {};
      if (r.error) { S.cfErr[id] = r.error; S.repaint && S.repaint(); return; }
      delete S.cfErr[id];
      await saveProvider(S, id, {base: C.cfBase(r.id)});
      await reload(S);
      say(S, 'Account ID saved.');
    })));
    offs.push(on(el, 'change', '[data-base]', done(S, async (e, inp) => {
      const id = inp.dataset.base, v = inp.value.trim();
      if (!/^https?:\/\//.test(v)) { say(S, 'The address must start with http:// or https://'); return; }
      await saveProvider(S, id, {base: v});
      await reload(S);
      say(S, 'Address saved.');
    })));
    offs.push(on(el, 'change', '[data-limit]', done(S, async (e, inp) => {
      const id = inp.dataset.id, root = inp.closest('.det2');
      const val = k => C.parseCount($(`[data-limit=${k}]`, root).value);
      await api.put('/api/ai/limits/' + encodeURIComponent(id), {requestsPerDay: val('requests'), tokensPerDay: val('tokens')});
      await reload(S);
      say(S, 'Limit saved.');
    })));
    // drag the grip onto another row
    offs.push(on(el, 'dragstart', '.grip', (e, g) => {
      S.drag = g.dataset.id;
      try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', S.drag); } catch (x) { /* ignore */ }
      const row = g.closest('.prow');
      if (row) setTimeout(() => row.classList.add('drag'), 0);
    }));
    offs.push(on(el, 'dragend', '.grip', () => { S.drag = null; S.over = null; paint(); }));
    // AI-12 (2026-12-26): a chip of Add an AI dragged into the list joins it where it is dropped
    offs.push(on(el, 'dragstart', '.addchip[data-act="add"]', (e, c) => {
      S.dragAdd = c.dataset.id;
      try { e.dataTransfer.effectAllowed = 'copy'; e.dataTransfer.setData('text/plain', S.dragAdd); } catch (x) { /* ignore */ }
    }));
    offs.push(on(el, 'dragend', '.addchip[data-act="add"]', () => { S.dragAdd = null; S.over = null; paint(); }));
    const zone = (box, on2) => box.classList.toggle('dz-over', on2);
    offs.push(on(el, 'dragover', '[data-ailist]', (e, box) => {
      if (!S.drag && !S.dragAdd) return;
      e.preventDefault();
      const row = e.target.closest('.prow');
      const at = row ? row.dataset.row : null;
      zone(box, !!S.dragAdd && !row);
      if (S.over !== at) { S.over = at; $$('.prow', el).forEach(r => r.classList.toggle('over', r === row && r.dataset.row !== S.drag)); }
    }));
    offs.push(on(el, 'dragleave', '[data-ailist]', (e, box) => { if (!box.contains(e.relatedTarget)) zone(box, false); }));
    offs.push(on(el, 'drop', '[data-ailist]', done(S, async (e, box) => {
      e.preventDefault();
      zone(box, false);
      const row = e.target.closest('.prow'), to = row ? row.dataset.row : null;
      const from = S.drag, add = S.dragAdd;
      S.drag = null; S.dragAdd = null; S.over = null;
      if (add) {
        const o = chainOf(S).filter(x => x !== add);
        o.splice(to ? o.indexOf(to) : o.length, 0, add);
        const n = C.ollamaLast(o);
        await saveChain(S, n); await reload(S);
        const p = byId(S, add); S.open[add] = true;
        say(S, `${p.name} is number ${n.indexOf(add) + 1} in the list.` + (p.needsKey ? ' Enter its key to use it.' : (p.editableBase ? ' Check its address.' : '')));
        return;
      }
      if (!from || !to || from === to) { paint(); return; }
      const o = chainOf(S), n = C.moveInChain(o, from, o.indexOf(to));
      await saveChain(S, n);
      say(S, `${byId(S, from).name} is now number ${n.indexOf(from) + 1}.`);
      await reload(S);
    })));
    // a row dragged onto Add an AI: the usual "Remove from list" confirm, in its row
    offs.push(on(el, 'dragover', '[data-aiadd]', (e, box) => { if (!S.drag) return; e.preventDefault(); zone(box, true); }));
    offs.push(on(el, 'dragleave', '[data-aiadd]', (e, box) => { if (!box.contains(e.relatedTarget)) zone(box, false); }));
    offs.push(on(el, 'drop', '[data-aiadd]', (e, box) => {
      e.preventDefault();
      zone(box, false);
      const id = S.drag;
      S.drag = null; S.over = null;
      if (!id) return;
      if (chainOf(S).length < 2) { say(S, 'Keep at least one AI in the list.'); paint(); return; }
      S.open[id] = true; S.confirmRemove[id] = true;
      say(S, `Remove ${byId(S, id).name}? Confirm in its row.`);
      paint();
      const r = $(`[data-row="${id}"]`, el);
      if (r) r.scrollIntoView({block: 'center', behavior: 'smooth'});
    }));
    // AI-10 (decided on 2026-12-24): an AI with a key that was never checked is checked once, by itself, when
    // AI settings open, so "Ready" only shows for AIs that answered
    let gone = false;
    (async () => {
      if (mode === 'free') return;
      for (const p of provs(S).slice()) {
        const id = p.account || p.id;
        if (gone || !p.ready || p.check !== 'not_checked' || p.id === 'claude-code' || AUTO_CHECKED.has(id)) continue;
        AUTO_CHECKED.add(id);
        try { await acts['check-key'](id); } catch (e) { console.error(e); }
        if (!gone) paint();
      }
    })();
    return () => { gone = true; offs.forEach(f => f()); clearTimeout(S.msgTimer); clearTimeout(S.nearTimer); S.repaint = null; };
  }

  /** First start with nothing ready and no choice made yet: go to the Free setup (AI-33, J1). */
  function needsFirstRun(S) {
    return !S.app.firstRunDone && !(S.config.chain || []).length && !provs(S).some(p => p.ready);
  }

  return {load, mount, listHtml, freeHtml, needsFirstRun};
})();
