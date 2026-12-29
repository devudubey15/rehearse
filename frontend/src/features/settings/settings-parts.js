// Settings › Voice, Data folder, System check (F13). Pure parts: features/settings/system.logic.js. Each part has
// html(S) and mount(el, S) → destroy(); S is the state the part keeps while the screen is open.
import * as C from '../../logic.js';
import {$$, setHtml, on, sleep, html, raw, cls} from '../../shared/util.js';
import {api} from '../../shared/api.js';
import {toast, confirmWindow} from '../../shared/ui.js';
import {Voice} from '../voice/voice.js';


export const SettingsParts = (() => {
  const SAMPLE = 'Tell me about a project you are proud of.';
  const copyText = async (text, what) => {
    try { await navigator.clipboard.writeText(text); toast(what + ' copied.'); }
    catch (e) { toast('Could not copy. Select the text and copy it by hand.'); }
  };
  const rootOf = el => el.querySelector('[data-part-root]');
  const AUTO_CHECKED = new Set();   // voice services checked by themselves once per app start

  // ---------- Voice ----------
  const fmt = n => Number(n || 0).toLocaleString('en-IN');
  const TYPE_NAME = {standard: 'Standard', wavenet: 'WaveNet', neural2: 'Neural2', chirp: 'Chirp 3: HD', studio: 'Studio', polyglot: 'Polyglot', neural: 'Neural', all: ''};
  const shortName = n => String(n || '').replace(/ Cloud Text-to-Speech| Speech$/g, '').replace('Microsoft ', '');
  const millions = n => (n >= 1e6 ? (n / 1e6) + 'M' : fmt(n));
  const mWord = n => (n >= 1e5 ? (Math.round(n / 1e5) / 10) + ' million' : fmt(n));
  /** One service voice in the list: "Neural2-A · female · 1M free a month". */
  const ACCENT = {'en-GB': 'British', 'en-AU': 'Australian', 'en-PH': 'Filipino', 'en-US': 'American'};   // Deepgram's voices (VOICE-13)
  const svcVoiceLabel = v => [v.name, v.lang !== 'en-IN' ? ACCENT[v.lang] || v.lang : '', v.gender, TYPE_NAME[v.type] && v.name.indexOf(TYPE_NAME[v.type]) < 0 ? TYPE_NAME[v.type] : '', v.free ? millions(v.free) + ' free a month' : ''].filter(Boolean).join(' · ');
  /** Deepgram's voices grouped by accent (British first, as the backend sends them); other services: one plain list. */
  const voiceOptions = (id, voices, cur) => {
    const opt = v => html`<option value="${v.id}" ${v.id === cur ? raw('selected') : ''}>${svcVoiceLabel(v)}</option>`;
    if (id !== 'deepgram') return voices.map(opt);
    const groups = [];
    for (const v of voices) {
      const g = ACCENT[v.lang] || v.lang;
      let G = groups.find(x => x.g === g);
      if (!G) groups.push(G = {g, list: []});
      G.list.push(v);
    }
    return groups.map(G => html`<optgroup label="${G.g}">${G.list.map(opt)}</optgroup>`);
  };
  /** Deepgram's one credit, shown under Your mic and under its voice (VOICE-12, VOICE-13). */
  const dgCreditHtml = (u, keyUrl) => {
    const cr = C.sttCredit(u);
    return html`<div class="${cls('stack vuse', {warn: u.creditGone || cr.share >= 0.9})}" style="gap:6px"><div class="vbar" aria-hidden="true"><span style="width:${Math.max(cr.share > 0 ? 1 : 0, Math.round(cr.share * 100))}%"></span></div>
      <div class="help">Deepgram credit, shared by the mic and the voice: about <strong>$${cr.leftUsd}</strong> of $${u.creditUsd} left${cr.leftHours > 0 ? html` · about ${fmt(cr.leftHours)} hours of mic answers` : ''}</div>
      <div class="tiny muted">Used so far: ${cr.usedHours} ${cr.usedHours === 1 ? 'hour' : 'hours'} of mic${cr.voiceChars ? html` and ${fmt(cr.voiceChars)} characters of voice` : ''}. ${cr.exact ? 'From Deepgram\'s own balance at the last check of the mic.' : 'The app\'s estimate.'} <a class="tiny muted" href="${keyUrl}" target="_blank" rel="noopener noreferrer" style="white-space:nowrap">See the balance on Deepgram</a></div>
      ${u.creditGone ? html`<div class="help vwarn" role="status">Deepgram says the credit is used up, so Chrome hears your answers and the next voice speaks. Add credit on Deepgram and press Check.</div>` : ''}</div>`;
  };

  /** VOICE-07: this month's count of the service in use. */
  const usageHtml = c => {
    const u = c && c.usage;
    if (!u) return '';
    const type = TYPE_NAME[u.type] ? ' (' + TYPE_NAME[u.type] + ' voices)' : '';
    if (u.period === 'once') {
      // Sarvam AI: ₹100 of credit once, not a monthly free amount (VOICE-07)
      const share = Math.min(1, u.chars / u.free), warn = C.ttsWarn(u) || u.creditGone;
      const est = C.creditLeft(u);
      return html`<div class="${cls('stack vuse', {warn})}" style="gap:6px"><div class="vbar" aria-hidden="true"><span style="width:${Math.max(share > 0 ? 1 : 0, Math.round(share * 100))}%"></span><i style="left:90%"></i></div>
      <div class="help">Used <strong>${fmt(u.chars)}</strong> of about ${fmt(u.free)} characters (${u.creditInr ? '₹' + u.creditInr : '$' + u.creditUsd} free credit, one time) · about ${fmt(est.left)} left${est.interviews > 0 ? html` · about ${fmt(est.interviews)} more 20-minute ${est.interviews === 1 ? 'interview' : 'interviews'}` : ''}</div>
      <div class="tiny muted">The app's own count: at 90% it switches to the next voice by itself, so it never costs money. <a class="tiny muted" href="${c.keyUrl}" target="_blank" rel="noopener noreferrer" style="white-space:nowrap">See the exact balance on ${shortName(c.name)}</a></div>
      ${u.creditGone ? html`<div class="help vwarn" role="status">${shortName(c.name)} says the credit is used up, so the next voice speaks. Add credit on ${shortName(c.name)} and press Check, or save another account's key.</div>`
        : warn ? html`<div class="help vwarn" role="status">${C.TTS_WARN_TEXT}</div>` : ''}</div>`;
    }
    if (u.period === 'paid') {
      // VOICE-14: Smallest.ai has no free plan; it costs money from the first line and the app does not stop it
      const usd = Math.round((Number(u.chars) || 0) / 1000 * (u.usdPer1000 || 0) * 100) / 100;
      return html`<div class="stack" style="gap:6px"><div class="help">This month: <strong>${fmt(u.chars)}</strong> characters spoken · about <strong>$${usd.toFixed(2)}</strong> (about $${u.usdPer1000} per 1,000 characters).</div>
      <div class="tiny muted">Paid: every line costs money, and the app does not stop it. <a class="tiny muted" href="${c.keyUrl}" target="_blank" rel="noopener noreferrer" style="white-space:nowrap">See the spend on ${shortName(c.name)}</a></div>
      ${u.creditGone ? html`<div class="help vwarn" role="status">${shortName(c.name)} says the credit is used up, so the next voice speaks. Add credit and press Check.</div>` : ''}</div>`;
    }
    if (u.period === 'day' && u.perDay) {
      // VOICE-14: Gemini's free tier, 10 requests (lines) a day
      const n = Number(u.linesToday) || 0, share = Math.min(1, n / u.perDay);
      return html`<div class="${cls('stack vuse', {warn: n >= u.perDay})}" style="gap:6px"><div class="vbar" aria-hidden="true"><span style="width:${Math.max(n ? 1 : 0, Math.round(share * 100))}%"></span></div>
      <div class="help">Today: <strong>${n}</strong> of ${u.perDay} free lines (Google's limit, one request a line). Each line takes about 6 seconds, so ${shortName(c.name)} cannot voice a whole interview; keep it below a faster voice.</div></div>`;
    }
    if (u.period === 'prepaid') {
      // VOICE-14: Vartaloop is prepaid; the balance comes from Vartaloop itself
      const inr = Math.round((Number(u.chars) || 0) / 1000 * (u.inrPer1000 || 0) * 100) / 100, low = u.balanceChars != null && u.balanceChars < 2000;
      return html`<div class="${cls('stack vuse', {warn: low || u.creditGone})}" style="gap:6px"><div class="help">This month: <strong>${fmt(u.chars)}</strong> characters spoken · about <strong>₹${inr.toFixed(2)}</strong> (${u.inrPer1000 * 100} paise per 1,000 characters, plus GST).${u.balanceChars != null ? html` Balance: <strong>${fmt(u.balanceChars)}</strong> characters.` : ''}</div>
      <div class="tiny muted">Prepaid: it speaks only while the balance lasts, so it never bills you more.${u.balanceAt ? ' The balance is from Vartaloop, ' + new Date(u.balanceAt).toLocaleString('en-IN', {day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit'}) + '.' : ''} <a class="tiny muted" href="${c.keyUrl}" target="_blank" rel="noopener noreferrer" style="white-space:nowrap">Add credit on ${shortName(c.name)}</a></div>
      ${u.creditGone || low ? html`<div class="help vwarn" role="status">${u.creditGone ? shortName(c.name) + ' says the balance is used up, so the next voice speaks. Add credit and press Check.' : 'The balance is nearly used up. Add credit on ' + shortName(c.name) + ' and press Check.'}</div>` : ''}</div>`;
    }
    if (u.free == null) return html`<div class="small soft">This month: ${fmt(u.chars)} characters spoken · ${shortName(c.name)} does not say its free amount, so the app only counts.</div>`;
    const share = u.free ? Math.min(1, u.chars / u.free) : 1, warn = C.ttsWarn(u);
    return html`<div class="${cls('stack vuse', {warn})}" style="gap:6px"><div class="vbar" aria-hidden="true"><span style="width:${Math.round(share * 100)}%"></span><i style="left:90%"></i></div>
      <div class="help">${shortName(c.name)} this month: <strong>${fmt(u.chars)}</strong> of ${mWord(u.free)} free characters${type} (${Math.round(share * 100)}%). At ${mWord(u.stopAt)} it stops until ${u.resetAt ? new Date(u.resetAt).toLocaleDateString('en-IN', {day: 'numeric', month: 'short'}) : 'next month'} and the next voice speaks, so it never costs money.${u.exact ? ' The count comes from ' + shortName(c.name) + '.' : ''}</div>
      ${u.creditGone ? html`<div class="help vwarn" role="status">${shortName(c.name)} says this month's free characters are used up, so the next voice speaks until they come back. Press Check to try again.</div>`
        : warn ? html`<div class="help vwarn" role="status">${C.TTS_WARN_TEXT}</div>` : ''}</div>`;
  };

  const SVC_NOTE = {
    google: 'Google asks for a billing account (a card). Each month some characters are free; the app stops before they run out.',
    azure: 'Azure needs the key and the region of your Speech resource, such as centralindia.',
    sarvam: 'Sarvam AI gives ₹100 of credit once, at sign-up (₹3 per 1,000 characters). It has no way for apps to read the balance, so the app counts every character spoken with this key.',
    cartesia: 'Cartesia has Indian English and Hindi voices. Its free plan gives 20,000 characters a month (about 6 interviews); the app counts them and stops at 90%, so it never costs money.',
    elevenlabs: 'ElevenLabs speaks Hindi too. Its free plan gives about 10,000 characters a month (2 or 3 interviews), and only its default voices work with a free key, so an Indian accent may be missing. The app reads the exact count from ElevenLabs.',
    speechmatics: 'Speechmatics\' voices are still a preview: English only, with 4 voices (Sarah and Theo British, Megan and Jack American), no Indian accent and no Hindi, so Hindi lines go to the next voice. The speed cannot be changed. Its $100 sign-up credit is shared with its speech-to-text; the app counts every character and stops at 90%.',
    smallest: 'Smallest.ai has Indian voices that mix English and Hindi. It has no free plan: every line costs money (about $0.02 per 1,000 characters, about ₹6 an interview), and the app does not stop it.',
    gemini: 'Gemini 3.8 Flash TTS: free with a Gemini key, and it uses the Gemini key of Settings › AI unless you save another key here. 30 voices that speak English and Hindi; none is Indian, so the app asks for an Indian English accent. The free tier allows only 10 lines a day, and each line takes about 6 seconds, so it cannot voice a whole interview: keep it below a faster voice. On the free tier Google may use the text to improve its products.',
    gnani: 'Gnani is an Indian company: 34 Indian voices that speak Indian English and Hindi. ₹5,000 of credit once, at sign-up (₹18 per 10,000 characters, about 27 lakh characters); the app counts every character and stops at 90%. The speed is only slow, normal or fast.',
    vartaloop: 'Vartaloop is an Indian company with Hinglish and Indian English voices. Prepaid: 10 paise per 1,000 characters plus GST (about 30 paise an interview); the first 1,000 sign-ups get 10,000 characters free. The app reads the exact balance from Vartaloop.',
    deepgram: 'Uses the same key as Deepgram in Your mic. English voices only (British, Australian, American, Filipino): no Indian accent and no Hindi, so Hindi lines go to the next voice. Deepgram does not say whether its $200 credit covers voices, so the app only counts the characters.',
    local: 'Rehearse\'s own voice runs on local system: free, no limit and no key, and the lines never leave it. Four American English voices (Michael, Heart, Ryan, Lessac); Hindi lines go to the next voice. A long line takes a few seconds to make, so the app makes the next pieces while one is spoken.',
  };
  /** VOICE-15, VOICE-16: how to set up the voice and the mic on local system, once, in a terminal. */
  const setupHtml = (cmd, what) => html`<span class="small">Not set up yet. Run this once in a terminal: it asks first, then downloads about 1.2 GB (the voices, the mic and their Python packages) into the data folder.</span>
    <div class="pathrow"><div class="field mono" title="${cmd}">${cmd}</div>
      <button type="button" class="btn ghost sm" data-act="copy-cmd" data-text="${cmd}" aria-label="Copy the setup command">Copy</button>
      <button type="button" class="btn ghost sm" data-act="local-again" aria-label="Look again whether ${what} is set up">Look again</button></div>`;
  const stepNo = (n, title, body) => html`<div class="stp"><span class="stp-n" aria-hidden="true">${n}</span><div class="stack" style="gap:10px;min-width:0"><h4 class="stp-h">${title}</h4>${body}</div></div>`;
  /** "2 English and 1 Hindi voice in this browser" (Hindi voices read English with an Indian accent). */
  const countText = voices => {
    const n = C.voiceCounts(voices), parts = [];
    if (n.en) parts.push(n.en + ' English');
    if (n.hi) parts.push(n.hi + ' Hindi');
    return parts.length ? parts.join(' and ') + ' voice' + (n.en + n.hi === 1 ? '' : 's') + ' in this browser' : 'No English or Hindi voice in this browser';
  };
  /** Everything the browser gives, so a missing voice can be seen: "Chrome gives 19 voices: 3 English, 1 Hindi, 15 other languages." */
  const allCountText = voices => {
    const n = C.voiceCounts(voices);
    const own = n.all ? `This browser gives ${n.all} voice${n.all === 1 ? '' : 's'} in all: ${n.en} English, ${n.hi} Hindi, ${n.other} in other languages.` : 'This browser gives no voices of its own in this window.';
    return own;
  };
  const svcOf = (S, id) => ((S.tts && S.tts.services) || []).find(x => x.id === id) || null;
  const orderOf = S => (S.tts && Array.isArray(S.tts.order) && S.tts.order.length ? S.tts.order : ['local', 'browser', 'google', 'azure', 'sarvam', 'deepgram', 'cartesia', 'elevenlabs', 'smallest', 'speechmatics', 'gemini', 'gnani', 'vartaloop']);
  /** A voice's own name from the service list, else its id ("Shubh", "Neural2-A · female"). */
  const voiceName = (S, c) => { const v = (S.svcVoices[c.id] || []).find(x => x.id === c.voice); return v ? [v.name, v.gender].filter(Boolean).join(' · ') : c.voice; };

  /** "Add a voice service" (decided on 2026-12-26: like "Add an AI"): the services not in Your voices, as chips. */
  const ADD_VOICE_GROUPS = [
    ['On local system', id => id === 'local'],
    ['Free every day or month', id => ['google', 'azure', 'cartesia', 'elevenlabs', 'gemini'].includes(id)],
    ['Free credit, once', id => ['sarvam', 'deepgram', 'speechmatics', 'gnani'].includes(id)],
    ['Paid', id => ['smallest', 'vartaloop'].includes(id)],
    ['Other', id => !['local', 'google', 'azure', 'cartesia', 'elevenlabs', 'gemini', 'sarvam', 'deepgram', 'speechmatics', 'gnani', 'smallest', 'vartaloop'].includes(id)],
  ];
  const VOICE_DESC = {
    local: 'Rehearse\'s own voice, on local system: free, no limit, no key. English only. Needs a one-time setup.',
    google: 'Indian English and Hindi voices. Free characters every month; Google asks for a card.',
    azure: 'Indian English and Hindi voices. 500,000 free characters every month.',
    sarvam: 'Indian voices, Hindi too. ₹100 of credit once.',
    deepgram: 'English only, with a British, Australian, American or Filipino accent. Uses the mic\'s Deepgram key.',
    cartesia: 'Indian English and Hindi voices. 20,000 free characters every month.',
    elevenlabs: 'Very natural voices, Hindi too. About 10,000 free characters every month; free keys get only its default voices.',
    smallest: 'Indian voices that mix English and Hindi. No free plan: it costs money from the first line.',
    gemini: 'Google\'s Gemini voices, English and Hindi, with the Gemini key of Settings › AI. Free, but only 10 lines a day and about 6 seconds a line: too few and too slow for an interview.',
    gnani: 'An Indian company: Indian English and Hindi voices. ₹5,000 of credit once, at sign-up.',
    vartaloop: 'An Indian company: Hinglish voices. Prepaid, very cheap: about 30 paise an interview.',
    speechmatics: 'A preview with 4 English voices (British and American), no Hindi. $100 of credit once, at sign-up.',
  };
  /** AI-42: the tag that says when the free amount comes back ("Daily limit"), on rows; tagSmall is the chip's short word. */
  const tagHtml = every => { const t = C.limitTag(every); return t ? html`<span class="${cls('ltag', 'ltag-' + every)}" title="When the free amount comes back">${t.word}</span>` : ''; };
  const tagSmall = every => { const t = C.limitTag(every); return t ? html`<small class="ltag-s">${t.short}</small>` : ''; };
  /** "All your voices together" (VOICE-08): how many 20-minute interviews each voice in use still gives. */
  function togetherHtml(S, used, off) {
    const d = C.voicesTogether((S.tts && S.tts.services) || [], used);
    const max = Math.max(1, ...d.rows.map(r => r.left || 0));
    const val = r => (r.unlimited ? 'no limit' : r.left == null ? '—' : r.left === 0 ? 'none' : 'about ' + r.left);
    return html`<section class="${cls('pbox capbox', {'off-body': off})}" data-vcap aria-labelledby="vcap-h">
    <div class="pbox-head"><h3 id="vcap-h">All your voices together</h3><span class="tiny muted">20-minute interviews left, from each voice's free amount, credit or balance</span></div>
    <div class="cap-body">
      <div class="cap-hero">${d.unlimited ? html`<strong class="cap-n">No limit</strong> <span>the voice on local system never runs out</span>` : d.known ? html`<strong class="cap-n">${d.total > 0 ? 'About ' + d.total : 'None'}</strong> <span>interview${d.total === 1 ? '' : 's'} left with your voice services, then the browser voice</span>`
        : html`<strong class="cap-n cap-none">${d.rows.length ? 'Not known yet' : 'Only the browser voice'}</strong> <span>${d.rows.length ? 'no voice in use tells its free amount' : 'add a voice service below for a more natural voice'}</span>`}</div>
      <div class="cap-rows" role="list">${d.rows.map(r => html`<div class="cap-row" role="listitem" data-vcap-row="${r.id}">
        <span class="cap-name">${shortName(r.name)}</span>
        ${r.unlimited ? html`<span class="bar" aria-hidden="true"><span style="width:100%"></span></span>` : r.left != null ? html`<span class="bar" aria-hidden="true"><span style="width:${r.left ? Math.max(3, Math.round(r.left / max * 100)) : 0}%"></span></span>` : html`<span aria-hidden="true"></span>`}
        <span class="cap-v">${val(r)}</span>
        <span class="tiny muted cap-from">${r.from}</span></div>`)}
        <div class="cap-row" role="listitem" data-vcap-row="browser"><span class="cap-name">Browser voice</span><span aria-hidden="true"></span><span class="cap-v">no limit</span><span class="tiny muted cap-from">always free, always last</span></div></div>
    </div>
  </section>`;
  }
  function addVoiceHtml(S, unused) {
    const off = !S.s.voiceOn;
    return html`<section class="${cls('pbox vadd', {'off-body': off})}" data-vadd aria-labelledby="av-h">
    <div class="pbox-head"><h3 id="av-h">Add a voice service</h3><span class="tiny muted">Hover a name to see what it is. Drag a voice here to take it out of the list.</span></div>
    ${unused.length ? html`<div class="addgroups">${ADD_VOICE_GROUPS.map(([label, test]) => { const g = unused.filter(test).map(id => svcOf(S, id)).filter(Boolean); return g.length ? html`<div class="addg"><div class="addg-h">${label}</div><div class="addg-list">${g.map(c => html`<button type="button" class="addchip" draggable="${off ? 'false' : 'true'}" data-act="vadd" data-id="${c.id}" title="${VOICE_DESC[c.id] || c.name}" aria-label="Add ${shortName(c.name)} to Your voices" ${off ? raw('disabled') : ''}>${shortName(c.name)}${tagSmall(c.limitEvery)}${c.hasKey && c.needsKey !== false ? html`<small class="tiny muted">key saved</small>` : ''}<span aria-hidden="true">+</span></button>`)}</div></div>` : ''; })}</div>`
      : html`<div class="addgroups small soft">Every voice service is in your list.</div>`}
  </section>`;
  }

  /** ② Voice of a service row: its voices once it is ready. */
  function voiceStep(S, id, c, name, off) {
    const voices = S.svcVoices[id], ck = S.checkRes[id];
    return stepNo('②', 'Voice', !c.ready ? html`<span class="small soft">${c.needsKey === false ? 'The voices show once it is set up.' : 'The voices load after the key.'}</span>`
      : voices == null ? html`<span class="small soft">Loading the voices…</span>`
      : !voices.length ? html`<span class="small soft">${ck && ck.state !== 'ok' ? 'The voices load once the key works.' : 'No voice came back. Check the key.'}</span>`
      : html`<select class="sel" data-f="svoice" data-id="${id}" aria-label="${name} voice" ${off ? raw('disabled') : ''}><button type="button" class="sel-btn"><selectedcontent></selectedcontent><span class="chev" aria-hidden="true">▾</span></button>
          ${voiceOptions(id, voices, c.voice)}</select>
        <span class="tiny muted">${voices.length} voice${voices.length === 1 ? '' : 's'} loaded from ${name}.</span>`);
  }
  /** VOICE-15: the open row of the voice on local system: ① Set up instead of ① Key. */
  function localBody(S, id, c, name, off) {
    return html`
        <span class="small soft">${SVC_NOTE.local}</span>
        ${stepNo('①', 'Set up', c.ready ? html`<span class="small">✓ Set up on local system.</span>` : setupHtml(c.setupCommand || '', name))}
        ${voiceStep(S, id, c, name, off)}
        ${stepNo('③', 'Hear it', html`<div><button type="button" class="btn ghost sm" data-act="hear-one" data-id="${id}" ${off || !c.ready ? raw('disabled') : ''}>${S.hearing === id ? 'Stop' : 'Hear this voice'}</button></div>`)}
        <div class="det-foot"><span class="tiny muted"></span>
          <button type="button" class="btn ghost sm" style="margin-left:auto" data-act="vremove" data-id="${id}" ${off ? raw('disabled') : ''}>Remove from list</button></div>`;
  }

  /** One row of the voice list (VOICE-08, decided on 2026-12-24: set up like the AIs in Settings › AI). */
  function rowHtml(S, id, i, n, below) {
    const off = !S.s.voiceOn, open = !!S.open[id];
    const browser = id === 'browser';
    const c = browser ? null : svcOf(S, id);
    if (!browser && !c) return '';
    const vs = S.voices.filter(v => !C.isRoboticVoice(v));   // VOICE-10 (dropped): never the computer's robotic voices
    const list = C.voiceList(vs), cur = Voice.current(S.s.voice);
    const status = browser ? C.browserVoiceStatus(list.length) : S.checking[id] ? 'Checking…' : C.ttsStatus(c);
    const state = C.statusTone(status);
    const name = browser ? 'Browser voice' : shortName(c.name);
    const speaking = browser ? !(S.tts && S.tts.selected) : !!(S.tts && S.tts.selected === id);
    const dgU = id === 'deepgram' ? ((((S.stt && S.stt.services) || []).find(x => x.id === 'deepgram')) || {}).usage : null;
    const sub = browser ? (list.length ? `${countText(vs)} · always free` : `${countText(vs)}, so it cannot speak. The questions still show on the screen.`)
      : c.needsKey === false ? (c.ready ? 'Free, no limit · runs on local system, so the lines never leave it' : 'Not set up on local system: open it to see how.')
      : !c.hasKey ? 'Needs a key: open it to set it up.' : '';
    let body = '';
    if (open && browser) {
      body = html`
        ${stepNo('①', 'Voice', list.length ? html`<select class="sel" data-f="bvoice" aria-label="Browser voice" ${off ? raw('disabled') : ''}><button type="button" class="sel-btn"><selectedcontent></selectedcontent><span class="chev" aria-hidden="true">▾</span></button>
            <option value="" ${!S.s.voice ? raw('selected') : ''}>Automatic${cur ? ' · ' + C.voiceOption(cur) : ''}</option>
            ${list.map(v => html`<option value="${v.name}" ${v.name === S.s.voice ? raw('selected') : ''}>${C.voiceOption(v)}</option>`)}</select>`
          : html`<span class="small">No English or Hindi voice. Google Chrome usually brings its own online voices, and Linux adds the computer's voices through speech-dispatcher; without them the interviewer only writes.</span>`)}
          <span class="tiny muted" data-vcount>${allCountText(vs)}</span>
        ${stepNo('②', 'Hear it', html`<div><button type="button" class="btn ghost sm" data-act="hear-one" data-id="browser" ${off || !list.length ? raw('disabled') : ''}>${S.hearing === 'browser' ? 'Stop' : 'Hear this voice'}</button></div>`)}`;
    } else if (open && c.needsKey === false) {
      body = localBody(S, id, c, name, off);
    } else if (open) {
      const keyShown = c.hasKey && !S.replacing[id];
      const ck = S.checkRes[id];
      body = html`
        <span class="small soft">${SVC_NOTE[id] || ''}</span>
        ${stepNo('①', 'Key', html`
          ${c.needsRegion ? html`<input class="field" type="text" autocomplete="off" placeholder="Region, such as centralindia" aria-label="Region for ${c.name}" data-f="region" data-id="${id}" value="${S.draftRegion[id] != null ? S.draftRegion[id] : c.region}" ${off ? raw('disabled') : ''}>` : ''}
          ${keyShown ? html`<div class="row-c keyline"><div class="field keysaved">${c.fromAi ? 'Uses the Gemini key of Settings › AI' : 'Key saved · never shown'}</div>
              <button type="button" class="btn sm" data-act="svc-check" data-id="${id}" ${off || S.checking[id] ? raw('disabled') : ''}>${S.checking[id] ? 'Checking…' : 'Check'}</button>
              <button type="button" class="btn ghost sm" data-act="svc-replace" data-id="${id}">Replace</button></div>`
            : html`<div class="row-c keyline"><input class="field" style="flex:1 1 160px;width:auto" type="password" autocomplete="off" aria-label="Key for ${c.name}" placeholder="Paste the key here" data-f="key" data-id="${id}" value="${S.draftKey[id] || ''}" ${off ? raw('disabled') : ''}>
              <button type="button" class="btn sm" data-act="svc-save" data-id="${id}" ${off || S.busy ? raw('disabled') : ''}>${S.busy ? 'Saving…' : 'Save key'}</button>${c.hasKey ? html`<button type="button" class="btn ghost sm" data-act="svc-cancel" data-id="${id}">Cancel</button>` : ''}</div>`}
          ${ck ? html`<div class="${cls('chk', {'chk-bad': ck.state !== 'ok', 'chk-ok': ck.state === 'ok'})}" role="status">${ck.state === 'ok' ? `✓ The key works: ${name} spoke a test line.` : ck.message || 'The check did not pass.'}</div>` : ''}
          ${S.svcErr[id] ? html`<div class="chk chk-bad" role="alert">${S.svcErr[id]}</div>` : ''}
          <a class="tiny muted" href="${c.keyUrl}" target="_blank" rel="noopener noreferrer">Where do I get a key?</a>`)}
        ${voiceStep(S, id, c, name, off)}
        ${stepNo('③', 'Hear it', html`<div><button type="button" class="btn ghost sm" data-act="hear-one" data-id="${id}" ${off || !c.ready ? raw('disabled') : ''}>${S.hearing === id ? 'Stop' : 'Hear this voice'}</button></div>`)}
        <div class="det-foot"><span class="tiny muted">${c.hasKey ? 'The key stays saved, so you can add it back any time.' : ''}</span>
          <button type="button" class="btn ghost sm" style="margin-left:auto" data-act="vremove" data-id="${id}" ${off ? raw('disabled') : ''}>Remove from list</button></div>`;
    }
    return html`<div class="${cls('prow', {last: i === n - 1, open, below, drag: S.drag === id})}" data-row="${id}">
  <div class="row-c" style="gap:12px">
    <span class="grip" draggable="${off ? 'false' : 'true'}" data-vgrip="${id}" title="Drag to change the order, or onto Add a voice service to remove it" aria-hidden="true">⋮⋮</span><span class="num">${i + 1}</span>
    <strong style="font-size:17px">${name}</strong>
    ${speaking ? html`<span class="chip dark">Speaks now</span>` : ''}
    <span class="stat ${state}"><span class="si" aria-hidden="true"></span>${status.replace('✓ ', '')}</span>
    ${tagHtml(browser ? 'none' : c.limitEvery)}
    <div class="row-end">
      <button type="button" class="mv" data-act="vup" data-id="${id}" aria-label="Move ${name} up" ${i === 0 || off ? raw('disabled') : ''}>↑</button>
      <button type="button" class="mv" data-act="vdown" data-id="${id}" aria-label="Move ${name} down${!browser && i === n - 2 ? ' (below the browser voice it leaves the list)' : ''}" ${i === n - 1 || off ? raw('disabled') : ''}>↓</button>
      <button type="button" class="btn ghost sm" data-act="vtoggle" data-id="${id}" aria-expanded="${open ? 'true' : 'false'}">${open ? 'Close' : 'Open'}</button>
    </div>
  </div>
  ${!browser && c.limitedUntil && c.limitedUntil > Date.now() ? html`<div class="pad48 help vwarn" role="status">${name} said its limit is reached, so the next voice speaks until ${new Date(c.limitedUntil).toLocaleString('en-IN', {day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit'})}. Check tries it again.</div>` : ''}
  ${dgU && c.hasKey ? html`<div class="pad48">${dgCreditHtml(dgU, c.keyUrl)}</div>`
    : !browser && c.hasKey && c.needsKey !== false ? html`<div class="pad48">${usageHtml(c)}</div>` : sub ? html`<div class="pad48 small soft">${sub}</div>` : ''}
  ${open ? html`<div class="det2 vdet">${body}</div>` : ''}
</div>`;
  }

  /** VOICE-12: the Deepgram part of Your mic: status, credit, and ① Key with Check, like a voice service. */
  function sttHtml(S) {
    const d = ((S.stt && S.stt.services) || []).find(x => x.id === 'deepgram');
    if (!d) return '';
    const status = S.sttChecking ? 'Checking…' : C.ttsStatus(d), tone = C.statusTone(status);
    const u = d.usage || {}, cr = C.sttCredit(u), keyShown = d.hasKey && !S.sttReplacing, ck = S.sttRes;
    const credit = d.hasKey ? dgCreditHtml(u, d.keyUrl) : '';
    return html`<div class="vlist"><div class="prow last open" data-row="mic-deepgram">
  <div class="row-c" style="gap:12px">
    <strong style="font-size:17px">Deepgram</strong>
    <span class="stat ${tone}"><span class="si" aria-hidden="true"></span>${status.replace('✓ ', '')}</span>
  </div>
  ${credit}
  <div class="det2 vdet">
    <span class="small soft">Deepgram gives $200 of credit once, at sign-up, with no card: about 550 hours of answers. The words of each question go with your voice, so Deepgram spells them right. If Deepgram fails, Chrome hears the rest of the answer.</span>
    ${stepNo('①', 'Key', html`
      ${keyShown ? html`<div class="row-c keyline"><div class="field keysaved">Key saved · never shown</div>
          <button type="button" class="btn sm" data-act="stt-check" ${S.sttChecking ? raw('disabled') : ''}>${S.sttChecking ? 'Checking…' : 'Check'}</button>
          <button type="button" class="btn ghost sm" data-act="stt-replace">Replace</button>
          <button type="button" class="btn ghost sm" data-act="stt-remove">Remove</button></div>`
        : html`<div class="row-c keyline"><input class="field" style="flex:1 1 160px;width:auto" type="password" autocomplete="off" aria-label="Key for Deepgram" placeholder="Paste the key here" data-f="sttkey" value="${S.sttKey || ''}">
          <button type="button" class="btn sm" data-act="stt-save" ${S.sttBusy ? raw('disabled') : ''}>${S.sttBusy ? 'Saving…' : 'Save key'}</button>${d.hasKey ? html`<button type="button" class="btn ghost sm" data-act="stt-cancel">Cancel</button>` : ''}</div>`}
      ${ck ? html`<div class="${cls('chk', {'chk-bad': ck.state !== 'ok', 'chk-ok': ck.state === 'ok'})}" role="status">${ck.state === 'ok' ? '✓ The key works.' : ck.message || 'The check did not pass.'}</div>` : ''}
      ${S.sttErr ? html`<div class="chk chk-bad" role="alert">${S.sttErr}</div>` : ''}
      <a class="tiny muted" href="${d.keyUrl}" target="_blank" rel="noopener noreferrer">Where do I get a key?</a>`)}
  </div>
</div></div>`;
  }

  /** SCORE-29: Save my answers' recordings, with what is kept now. */
  function recordingsHtml(S) {
    const on = S.s.saveRecordings !== false, r = S.recs;
    const mb = r && r.bytes ? (r.bytes / 1048576 < 0.1 ? '0.1' : (Math.round(r.bytes / 104857.6) / 10).toLocaleString('en-IN')) : '0';
    const kept = r ? (r.count ? `Kept now: ${fmt(r.count)} recording${r.count === 1 ? '' : 's'}, ${mb} MB.` : 'No recordings kept yet.') : '';
    return html`<div class="stack" style="gap:6px" data-recs>
      <div><button type="button" class="sw" role="switch" aria-checked="${on ? 'true' : 'false'}" data-act="saverec"><i aria-hidden="true"></i>Save my answers' recordings</button></div>
      <span class="help">${on ? 'Each spoken answer of an interview is kept on local system (about 7 MB an hour), so you can play it on its scorecard. Deleting a scorecard deletes its recordings.'
        : 'Your spoken answers are not recorded. Recordings already kept stay until their scorecard is deleted.'} ${kept}</span></div>`;
  }

  /** VOICE-16: the mic on local system under Your mic: ready, or how to set it up. */
  function localMicHtml(S) {
    const m = ((S.stt && S.stt.services) || []).find(x => x.id === 'local');
    if (!m) return '';
    const ready = m.check === 'ok';
    return html`<div class="vlist"><div class="prow last open" data-row="mic-local">
  <div class="row-c" style="gap:12px">
    <strong style="font-size:17px">Rehearse mic</strong>
    <span class="stat ${ready ? 'ok' : 'todo'}"><span class="si" aria-hidden="true"></span>${ready ? 'Ready' : 'Not set up'}</span>
    ${tagHtml('none')}
  </div>
  <div class="det2 vdet">
    <div class="stack" style="gap:10px;min-width:0">
      <span class="small soft">Rehearse mic runs on local system: free, no limit and no key, and your voice never leaves it. It hears English only and writes each piece of the answer when you pause, so the words come a moment after you stop. If it fails, Chrome hears the rest of the answer.</span>
      ${ready ? html`<span class="small">✓ Set up on local system.</span>` : setupHtml(m.setupCommand || '', 'Rehearse mic')}
      ${S.sttErr ? html`<div class="chk chk-bad" role="alert">${S.sttErr}</div>` : ''}
    </div>
  </div>
</div></div>`;
  }

  const voice = {
    async load() {
      const saved = C.normalizeSettings(await api.find('/api/settings'));
      const tts = await api.find('/api/tts/config').catch(() => null);
      const stt = await api.find('/api/stt/config').catch(() => null);
      const recs = await api.find('/api/recordings').catch(() => null);
      return {s: saved, recs, voices: Voice.voices, note: '', hearing: '', mic: 'idle', level: 0, heard: '', tts, privOpen: false,
        stt, sttPick: (stt && stt.use) || 'chrome', sttKey: '', sttBusy: false, sttChecking: false, sttRes: null, sttErr: '', sttReplacing: false,
        open: {}, drag: null, dragAdd: null, checking: {}, checkRes: {}, svcErr: {}, svcVoices: {}, draftKey: {}, draftRegion: {}, replacing: {}, busy: false};
    },
    html(S) {
      const s = S.s, off = !s.voiceOn;
      const cur = Voice.current(s.voice);
      const canLocal = Voice.mic.canOnDevice;
      const micShow = S.mic !== 'idle';
      const ord0 = orderOf(S), bi0 = ord0.indexOf('browser');
      // Your voices: the services above the browser voice, then the browser voice; the rest wait in "Add a voice service"
      const used = (bi0 < 0 ? ord0 : ord0.slice(0, bi0)).filter(id => svcOf(S, id)), unused = bi0 < 0 ? [] : ord0.slice(bi0 + 1).filter(id => svcOf(S, id));
      const ord = used.concat('browser');
      const top = used.length ? svcOf(S, used[0]) : null, topStatus = top ? C.ttsStatus(top) : '';
      const first = S.tts && S.tts.selected ? svcOf(S, S.tts.selected) : null;
      const hasBrowser = C.voiceList(S.voices).length > 0;
      const now = first ? `${shortName(first.name)} · ${voiceName(S, first)}` : hasBrowser ? `Browser voice · ${cur ? C.voiceLabel(cur) : 'Automatic'}` : 'Nothing can speak: no voice is ready. The questions show on the screen.';
      const sttUse = (S.stt && S.stt.use) || 'chrome', micNow = Voice.mic.service;
      const dgUse = sttUse === 'deepgram', dgNow = micNow === 'deepgram', lmUse = sttUse === 'local', lmNow = micNow === 'local';
      const onDevice = sttUse === 'chrome' && !!(s.micOnDevice && canLocal);
      const pick = S.sttPick;
      return html`<section aria-labelledby="v-h" class="stack" style="gap:4px">
  <h2 id="v-h" style="margin:0;font-size:26px">Voice</h2>
  <div class="help">How the interviewer sounds, and how the app hears you.</div>
</section>
<section class="scard" aria-labelledby="iv-h">
  <div class="sc-h"><h3 id="iv-h">Interviewer's voice</h3>
    <button type="button" class="sw" role="switch" aria-checked="${s.voiceOn ? 'true' : 'false'}" data-act="speaks"><i aria-hidden="true"></i>Interviewer speaks</button></div>
  <div class="${cls('sc-b', {'off-body': off})}">
    <div class="g2">
      <div class="stack" style="gap:6px"><span class="lbl" style="margin:0">Speaking now</span>
        <div class="row-c" style="gap:10px;flex-wrap:wrap;min-height:44px"><strong data-now>${now}</strong></div></div>
      <div class="stack" style="gap:6px"><span class="lbl" style="margin:0">Pace · <span data-pace>${C.rateText(s.rate)}</span></span>
        <div class="row-c" style="gap:12px;min-height:44px"><span class="help">0.8</span>
          <input class="rng" type="range" min="0.8" max="1.3" step="0.1" value="${C.clampRate(s.rate)}" aria-label="Pace" data-f="rate" ${off ? raw('disabled') : ''}>
          <span class="help">1.3</span></div></div>
    </div>
    <div class="row-c" style="gap:12px;flex-wrap:wrap">
      <button type="button" class="btn ghost" data-act="hear" ${off || (!first && !hasBrowser) ? raw('disabled') : ''}>${S.hearing === 'all' ? 'Stop' : 'Hear the voice'}</button>
      <span class="help">"${SAMPLE}"</span>
    </div>
    ${S.note ? html`<div class="help saved-note" role="status">${S.note}</div>` : ''}
  </div>
</section>
${S.tts ? html`${top && topStatus === 'Not checked yet' ? html`<div class="help">${shortName(top.name)} is first in your voices and speaks. It is not checked yet: press Check once to be sure it works.</div>`
    : top && topStatus !== '✓ Ready' ? html`<div class="warnbox">${shortName(top.name)} is first in your voices, but it is not ready (${topStatus.replace('✓ ', '').toLowerCase()}). The next ready voice speaks until then.</div>` : ''}
${togetherHtml(S, used, off)}
<section class="${cls('pbox vlist', {'off-body': off})}" data-vlist aria-labelledby="yv-h">
  <div class="pbox-head"><h3 id="yv-h">Your voices</h3><span class="tiny muted">The first ready voice speaks; if it fails, the next one does. Voices below the browser voice never speak, so they go back to the list below. Drag rows or names, or use the arrows.</span></div>
  <div data-rows>${ord.map((id, i) => rowHtml(S, id, i, ord.length, false))}</div>
</section>
${addVoiceHtml(S, unused)}` : ''}
<section class="scard" aria-labelledby="mic-h">
  <div class="sc-h"><h3 id="mic-h">Your mic</h3><button type="button" class="btn ghost sm" data-act="mic">${S.mic === 'asking' || S.mic === 'listening' || S.mic === 'writing' ? 'Stop the test' : 'Test the mic'}</button></div>
  <div class="sc-b">
    ${micShow ? html`<div class="mic-box" role="status"><div class="bar" aria-hidden="true"><span style="width:${Math.round(S.level * 100)}%"></span></div>
      <div class="help" style="color:var(--ink)" data-mic-text>${C.MIC_TEXTS[S.mic] || ''}</div>
      <blockquote class="mic-heard" data-mic-heard ${S.heard ? '' : raw('hidden')}>${S.heard}</blockquote>
      ${S.mic === 'nowords-local' && S.s.micOnDevice ? html`<div><button type="button" class="btn sm" data-act="mic-online">Use online recognition</button></div>` : ''}</div>` : ''}
    ${S.stt ? html`<div class="stack" style="gap:6px"><span class="lbl" style="margin:0">Who turns your voice into text</span>
      <div class="seg" role="group" aria-label="Who turns your voice into text">
        <button type="button" aria-pressed="${pick === 'chrome' ? 'true' : 'false'}" data-act="stt-use" data-use="chrome">Chrome (free)</button>
        <button type="button" aria-pressed="${pick === 'local' ? 'true' : 'false'}" data-act="stt-use" data-use="local">On local system</button>
        <button type="button" aria-pressed="${pick === 'deepgram' ? 'true' : 'false'}" data-act="stt-use" data-use="deepgram">Deepgram</button></div></div>` : ''}
    ${pick === 'deepgram' ? sttHtml(S) : pick === 'local' ? localMicHtml(S) : ''}
    ${Voice.mic.supported ? html`<div class="help">Answers are heard as Indian English (Hinglish works). "How do I say this in English?" listens in Hindi.</div>`
      : html`<div class="help">This browser cannot hear answers, so answers are typed. Mic answers need Google Chrome, or Deepgram.</div>`}
    ${canLocal && sttUse === 'chrome' ? html`<div class="stack" style="gap:6px"><div><button type="button" class="sw" role="switch" aria-checked="${s.micOnDevice ? 'true' : 'false'}" data-act="ondevice"><i aria-hidden="true"></i>Recognise speech on local system</button></div></div>` : ''}
    ${dgUse && Voice.mic.supported ? html`<div class="help">${dgNow ? 'Now: Deepgram turns your voice into text.' : 'Now: Google\'s online service turns your voice into text, because Deepgram is not ready. Check its key above.'}</div>` : ''}
    ${lmUse && Voice.mic.supported ? html`<div class="help">${lmNow ? 'Now: the local system turns your voice into text (Rehearse mic). Nothing leaves it. It writes each piece when you pause; Hindi goes to Chrome.' : 'Now: Google\'s online service turns your voice into text, because the mic on local system is not set up.'}</div>` : ''}
    ${sttUse === 'chrome' && Voice.mic.supported ? html`<div class="help">${onDevice && S.local && S.local !== 'available' && S.local !== 'unknown'
      ? 'Now: Google\'s online service turns your voice into text, because Chrome has not downloaded its speech pack yet. The switch starts working once it has.'
      : onDevice ? 'Now: the local system turns your voice into text. Nothing leaves it, but more words come out wrong.' : 'Now: Google\'s online service turns your voice into text. It gets more words right.'}</div>` : ''}
    ${recordingsHtml(S)}
    <button type="button" class="vfold" aria-expanded="${S.privOpen ? 'true' : 'false'}" data-act="priv-open"><span>About privacy</span><span class="chv" aria-hidden="true">›</span></button>
    ${S.privOpen ? html`<ul class="vpriv help">
      <li>Typing keeps your answers on local system.</li>
      <li>${lmNow ? 'Your voice stays on local system: Rehearse mic turns it into text here.' : dgNow ? 'When you answer by voice, the sound goes to Deepgram to become text. The app asks Deepgram not to use it for training.' : onDevice ? 'Your voice stays on local system.' : 'When you answer by voice, the sound goes to Google to become text.'}</li>
      ${!first && cur && C.voiceIsOnline(cur) ? html`<li>The browser voice "${cur.name}" is online: the lines it speaks go to a speech service. Voices marked "local system" keep them here.</li>` : ''}
      ${s.saveRecordings ? html`<li>The recordings of your spoken answers stay on local system, in the data folder.</li>` : ''}
      ${first ? html`<li>The interviewer's lines go to ${shortName(first.name)} to make the sound; a few words of your answer may be in them.</li>` : ''}
    </ul>` : ''}
  </div>
</section>`;
    },
    mount(el, S) {
      let saveT = 0, micStop = null, gone = false;
      const paint = () => { if (!gone) setHtml(rootOf(el), voice.html(S)); };
      if (Voice.mic.canOnDevice) Voice.mic.localState().then(st => { S.local = st; paint(); });
      const save = () => {
        clearTimeout(saveT);
        saveT = setTimeout(async () => {
          try { const g = C.normalizeSettings(await api.find('/api/settings')); g.voiceOn = S.s.voiceOn; g.voice = S.s.voice; g.rate = S.s.rate; g.micOnDevice = !!S.s.micOnDevice; g.saveRecordings = S.s.saveRecordings !== false; await api.put('/api/settings', g); }
          catch (e) { toast('The voice setting could not be saved.'); }
        }, 300);
      };
      const offs = [];
      // Deepgram's one key is shown in both places (VOICE-13), so each reload reads both settings
      const reloadTts = async () => { S.tts = await api.get('/api/tts/config'); S.stt = await api.get('/api/stt/config').catch(() => S.stt); await Voice.loadService(); };
      const loadVoices = async id => {
        const c = svcOf(S, id);
        if (!c || !c.ready || S.svcVoices[id]) return;
        try {
          const r = await api.get('/api/tts/voices', {query: {service: id}});
          S.svcVoices[id] = r && r.voices ? r.voices : [];
          if (r && r.error) S.svcErr[id] = r.error;
        } catch (e) { S.svcVoices[id] = []; S.svcErr[id] = 'The voice list did not load.'; }
        paint();
      };
      const check = async id => {
        S.checking[id] = true; S.checkRes[id] = null; S.svcErr[id] = ''; paint();
        try { S.checkRes[id] = await api.post('/api/tts/check/' + encodeURIComponent(id), {}); }
        catch (e) { S.checkRes[id] = {state: 'failed', message: e.message || 'The check did not run.'}; }
        S.checking[id] = false;
        await reloadTts().catch(() => {});
        if (S.checkRes[id] && S.checkRes[id].state === 'ok') { S.svcVoices[id] = null; loadVoices(id); }
        else if (S.svcVoices[id] == null) S.svcVoices[id] = [];   // a failed check: the voices wait for a key that works
        paint();
      };
      /** VOICE-08: puts a row, a chip or the browser voice at row `at`; what ends up below the browser voice goes back to the chips. */
      const placeAt = async (id, at) => {
        const was = C.voiceRows(orderOf(S)).includes(id), r = C.placeVoice(orderOf(S), id, at);
        const nameOf = x => (x === 'browser' ? 'Browser voice' : shortName((svcOf(S, x) || {name: x}).name));
        try {
          await api.post('/api/tts/config', {order: r.order}); await reloadTts();
          r.out.forEach(x => { S.open[x] = false; });
          const added = !was && !r.out.includes(id);
          if (added) S.open[id] = !(svcOf(S, id) || {}).hasKey;
          S.note = (added ? `${nameOf(id)} added to Your voices.` : 'Order saved.')
            + (r.out.length && !(r.out.length === 1 && r.out[0] === id && !was) ? ` ${r.out.map(nameOf).join(', ')} ${r.out.length === 1 ? 'is' : 'are'} below the browser voice, so ${r.out.length === 1 ? 'it' : 'they'} went back to Add a voice service. ${r.out.length === 1 ? 'Its key stays' : 'Their keys stay'} saved.` : '');
          if (added && S.open[id]) loadVoices(id);
        } catch (e) { S.note = e.message || 'The order could not be saved.'; }
        paint();
      };
      const move = (id, by) => { const i = C.voiceRows(orderOf(S)).indexOf(id); if (i >= 0) placeAt(id, i + by); };
      // drag and drop: rows by their grip, chips into the list, rows onto Add a voice service
      const zone = (box, v) => box.classList.toggle('dz-over', v);
      const clearDrag = () => { S.drag = null; S.dragAdd = null; $$('.prow.over', el).forEach(r => r.classList.remove('over')); $$('.dz-over', el).forEach(b => zone(b, false)); };
      offs.push(on(el, 'dragstart', '[data-vgrip]', (e, g) => {
        S.drag = g.dataset.vgrip;
        try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', S.drag); } catch (x) { /* ignore */ }
        const row = g.closest('.prow');
        if (row) setTimeout(() => row.classList.add('drag'), 0);
      }));
      offs.push(on(el, 'dragstart', '.addchip[data-act="vadd"]', (e, c) => {
        S.dragAdd = c.dataset.id;
        try { e.dataTransfer.effectAllowed = 'copy'; e.dataTransfer.setData('text/plain', S.dragAdd); } catch (x) { /* ignore */ }
      }));
      offs.push(on(el, 'dragend', '[data-vgrip], .addchip[data-act="vadd"]', () => { clearDrag(); paint(); }));
      offs.push(on(el, 'dragover', '[data-vlist]', (e, box) => {
        if (!S.drag && !S.dragAdd) return;
        e.preventDefault();
        const row = e.target.closest('.prow');
        zone(box, !!S.dragAdd && !row);
        $$('.prow', el).forEach(r => r.classList.toggle('over', r === row && r.dataset.row !== S.drag));
      }));
      offs.push(on(el, 'dragleave', '[data-vlist]', (e, box) => { if (!box.contains(e.relatedTarget)) zone(box, false); }));
      offs.push(on(el, 'drop', '[data-vlist]', (e) => {
        e.preventDefault();
        const id = S.drag || S.dragAdd, row = e.target.closest('.prow');
        clearDrag();
        if (!id) return;
        const rows = C.voiceRows(orderOf(S));
        if (!row) { if (rows.includes(id)) { paint(); return; } placeAt(id, rows.indexOf('browser')); return; }   // a chip on the box: just above the browser voice
        if (row.dataset.row === id) { paint(); return; }
        placeAt(id, rows.indexOf(row.dataset.row));
      }));
      offs.push(on(el, 'dragover', '[data-vadd]', (e, box) => { if (!S.drag || S.drag === 'browser') return; e.preventDefault(); zone(box, true); }));
      offs.push(on(el, 'dragleave', '[data-vadd]', (e, box) => { if (!box.contains(e.relatedTarget)) zone(box, false); }));
      offs.push(on(el, 'drop', '[data-vadd]', (e) => {
        e.preventDefault();
        const id = S.drag;
        clearDrag();
        if (id && id !== 'browser') place(id, false); else paint();
      }));
      offs.push(on(el, 'click', '[data-act="speaks"]', () => { S.s.voiceOn = !S.s.voiceOn; if (!S.s.voiceOn) Voice.cancel(); S.hearing = ''; save(); paint(); }));
      offs.push(on(el, 'click', '[data-act="ondevice"]', () => { S.s.micOnDevice = !S.s.micOnDevice; save(); paint(); }));
      offs.push(on(el, 'click', '[data-act="saverec"]', () => { S.s.saveRecordings = S.s.saveRecordings === false; save(); paint(); }));
      offs.push(on(el, 'click', '[data-act="priv-open"]', () => { S.privOpen = !S.privOpen; paint(); }));
      offs.push(on(el, 'click', '[data-act="vtoggle"]', (e, t) => { const id = t.dataset.id; S.open[id] = !S.open[id]; paint(); if (S.open[id] && id !== 'browser') loadVoices(id); }));
      // add: just above the browser voice; remove: just below it (the key stays saved)
      const place = async (id, use) => {
        const o = orderOf(S).filter(x => x !== id), b = o.indexOf('browser');
        o.splice(use ? b : b + 1, 0, id);
        const name = shortName((svcOf(S, id) || {name: id}).name);
        try {
          await api.post('/api/tts/config', {order: o}); await reloadTts();
          if (use) S.open[id] = !(svcOf(S, id) || {}).hasKey;
          else S.open[id] = false;
          S.note = use ? `${name} added to Your voices.` : `${name} removed from Your voices. Its key stays saved.`;
        } catch (e) { S.note = e.message || 'The list could not be saved.'; }
        paint();
        if (use && S.open[id]) loadVoices(id);
      };
      offs.push(on(el, 'click', '[data-act="vadd"]', (e, t) => place(t.dataset.id, true)));
      offs.push(on(el, 'click', '[data-act="vremove"]', (e, t) => place(t.dataset.id, false)));
      offs.push(on(el, 'click', '[data-act="vup"]', (e, t) => move(t.dataset.id, -1)));
      offs.push(on(el, 'click', '[data-act="vdown"]', (e, t) => move(t.dataset.id, 1)));
      offs.push(on(el, 'change', '[data-f="bvoice"]', (e, t) => { S.s.voice = t.value; save(); S.note = 'Browser voice saved.'; paint(); }));
      offs.push(on(el, 'change', '[data-f="svoice"]', async (e, t) => {
        const id = t.dataset.id;
        try { await api.post('/api/tts/config', {service: id, voice: t.value}); await reloadTts(); S.note = `${shortName(svcOf(S, id).name)} voice saved. Press "Hear this voice" to try it.`; }
        catch (err) { S.svcErr[id] = err.message || 'Could not save.'; }
        paint();
      }));
      offs.push(on(el, 'input', '[data-f="rate"]', (e, t) => {
        S.s.rate = C.clampRate(t.value); save();
        const p = el.querySelector('[data-pace]'); if (p) p.textContent = C.rateText(S.s.rate);
      }));
      offs.push(on(el, 'input', '[data-f="key"]', (e, t) => { S.draftKey[t.dataset.id] = t.value; }));
      offs.push(on(el, 'input', '[data-f="region"]', (e, t) => { S.draftRegion[t.dataset.id] = t.value; }));
      offs.push(on(el, 'click', '[data-act="svc-replace"]', (e, t) => { S.replacing[t.dataset.id] = true; S.draftKey[t.dataset.id] = ''; paint(); }));
      offs.push(on(el, 'click', '[data-act="svc-cancel"]', (e, t) => { S.replacing[t.dataset.id] = false; S.draftKey[t.dataset.id] = ''; paint(); }));
      offs.push(on(el, 'click', '[data-act="svc-check"]', (e, t) => check(t.dataset.id)));

      // VOICE-12: the mic's speech service. Choosing Deepgram asks once about where the voice goes.
      const reloadStt = async () => { S.stt = await api.get('/api/stt/config'); S.tts = await api.get('/api/tts/config').catch(() => S.tts); await Voice.loadService(); };
      const sttCheck = async () => {
        S.sttChecking = true; S.sttRes = null; S.sttErr = ''; paint();
        try { S.sttRes = await api.post('/api/stt/check/deepgram', {}); }
        catch (e) { S.sttRes = {state: 'failed', message: e.message || 'The check did not run.'}; }
        S.sttChecking = false;
        await reloadStt().catch(() => {});
        paint();
      };
      const localMicReady = () => (((S.stt && S.stt.services) || []).find(x => x.id === 'local') || {}).check === 'ok';
      const dgHasKey = () => !!(((S.stt && S.stt.services) || []).find(x => x.id === 'deepgram') || {}).hasKey;
      const sttAsk = () => confirmWindow({title: 'Voice and privacy', text: C.MIC_NOTICE_DEEPGRAM, ok: 'Use Deepgram', cancel: 'Not now'});
      offs.push(on(el, 'click', '[data-act="stt-use"]', async (e, t) => {
        const use = t.dataset.use;
        S.sttErr = ''; S.sttRes = null;
        const was = (S.stt && S.stt.use) || 'chrome';
        S.sttPick = use; paint();
        if (use === was) return;
        if (use === 'chrome') {
          try { await api.post('/api/stt/config', {use: 'chrome'}); await reloadStt(); } catch (err) { toast('Could not save: ' + (err.message || 'try again.')); }
          paint(); return;
        }
        if (use === 'local') {
          // VOICE-16: chosen only once it is set up; until then the panel shows the command
          if (!localMicReady()) return;
          try { await api.post('/api/stt/config', {use: 'local'}); await reloadStt(); } catch (err) { S.sttErr = err.message || 'Could not save.'; }
          paint(); return;
        }
        if (!dgHasKey()) return;   // the key comes first
        if (!await sttAsk()) { S.sttPick = was; paint(); return; }
        try { await api.post('/api/stt/config', {use: 'deepgram'}); await reloadStt(); } catch (err) { S.sttErr = err.message || 'Could not save.'; }
        paint();
      }));
      offs.push(on(el, 'input', '[data-f="sttkey"]', (e, t) => { S.sttKey = t.value; }));
      // VOICE-17: the setup command of the voice and mic on local system, and a fresh look after running it
      offs.push(on(el, 'click', '[data-act="copy-cmd"]', (e, t) => copyText(t.dataset.text || '', 'The command')));
      offs.push(on(el, 'click', '[data-act="local-again"]', async () => {
        try { await reloadTts(); S.svcVoices.local = null; } catch (err) { /* below */ }
        const ready = localMicReady(), inMic = S.sttPick === 'local';
        if (ready && inMic && S.stt.use !== 'local') {
          try { await api.post('/api/stt/config', {use: 'local'}); await reloadStt(); } catch (err) { S.sttErr = err.message || 'Could not save.'; }
        }
        const msg = ready ? 'Rehearse voice and mic are set up on local system.' : 'Still not set up. Run the command, then look again.';
        if (inMic) S.sttErr = ready ? '' : msg; else S.note = msg;
        if (ready && S.open.local) loadVoices('local');
        paint();
      }));
      offs.push(on(el, 'click', '[data-act="stt-replace"]', () => { S.sttReplacing = true; S.sttKey = ''; paint(); }));
      offs.push(on(el, 'click', '[data-act="stt-cancel"]', () => { S.sttReplacing = false; S.sttKey = ''; paint(); }));
      offs.push(on(el, 'click', '[data-act="stt-check"]', () => sttCheck()));
      offs.push(on(el, 'click', '[data-act="stt-save"]', async () => {
        const key = (S.sttKey || '').trim();
        S.sttErr = ''; S.sttRes = null;
        if (!key) { S.sttErr = 'Paste the key first.'; paint(); return; }
        const turnOn = !(S.stt && S.stt.use === 'deepgram');
        if (turnOn && !await sttAsk()) return;
        S.sttBusy = true; paint();
        try { await api.post('/api/stt/config', {key, use: 'deepgram'}); await reloadStt(); S.sttKey = ''; S.sttReplacing = false; }
        catch (err) { S.sttErr = err.message || 'Could not save.'; S.sttBusy = false; paint(); return; }
        S.sttBusy = false;
        await sttCheck();
      }));
      offs.push(on(el, 'click', '[data-act="stt-remove"]', async () => {
        if (!await confirmWindow({title: 'Remove the Deepgram key?', text: 'The mic goes back to Chrome. You can add the key again later.', ok: 'Remove', cancel: 'Keep it', danger: true})) return;
        try { await api.del('/api/stt/config/deepgram/key'); await reloadStt(); S.sttPick = (S.stt && S.stt.use) || 'chrome'; S.sttRes = null; } catch (err) { S.sttErr = err.message || 'Could not remove.'; }
        paint();
      }));
      offs.push(on(el, 'click', '[data-act="svc-save"]', async (e, t) => {
        const id = t.dataset.id, c = svcOf(S, id); if (!c) return;
        const body = {service: id};
        const key = (S.draftKey[id] || '').trim();
        if (key) body.key = key;
        if (c.needsRegion) body.region = (S.draftRegion[id] != null ? S.draftRegion[id] : c.region || '').trim();
        S.svcErr[id] = '';
        if (!c.hasKey && !key) { S.svcErr[id] = 'Paste the key first.'; paint(); return; }
        if (c.needsRegion && !body.region) { S.svcErr[id] = 'Azure needs a region, such as centralindia.'; paint(); return; }
        S.busy = true; paint();
        try {
          await api.post('/api/tts/config', body);
          // a service set up from the list moves above the browser voice, so it is used
          const o = orderOf(S).slice();
          if (o.indexOf(id) > o.indexOf('browser')) { o.splice(o.indexOf(id), 1); o.splice(o.indexOf('browser'), 0, id); await api.post('/api/tts/config', {order: o}); }
          await reloadTts();
          S.draftKey[id] = ''; S.draftRegion[id] = null; S.replacing[id] = false; S.svcVoices[id] = null;
          S.note = 'Key saved. It stays on local system. Checking it now…';
        } catch (err) { S.svcErr[id] = err.message || 'Could not save.'; S.busy = false; paint(); return; }
        S.busy = false;
        await check(id);
        S.note = '';
        paint();
      }));
      const hear = (which, btnId) => {
        if (S.hearing) { Voice.cancel(); S.hearing = ''; paint(); return; }
        S.hearing = btnId; S.note = '';
        const ok = Voice.speak(SAMPLE, {rate: S.s.rate, voice: S.s.voice, quiet: true, service: which, onEnd: async () => {
          S.hearing = '';
          if (Voice.fellBack) S.note = Voice.fellWhy || 'The voice service did not answer, so this was the browser voice.';
          S.tts = await api.get('/api/tts/config').catch(() => S.tts);
          paint();
        }});
        if (!ok) { S.hearing = ''; S.note = 'Nothing can speak here.'; }
        paint();
      };
      offs.push(on(el, 'click', '[data-act="hear"]', () => hear(undefined, 'all')));
      offs.push(on(el, 'click', '[data-act="hear-one"]', (e, t) => hear(t.dataset.id, t.dataset.id)));
      offs.push(on(el, 'click', '[data-act="mic-online"]', () => { S.s.micOnDevice = false; save(); if (micStop) micStop(); testMic(); }));
      offs.push(on(el, 'click', '[data-act="mic"]', () => {
        if (micStop) { micStop(); return; }
        testMic();
      }));
      const unsub = Voice.subscribe(() => { const v = Voice.voices; if (v.length !== S.voices.length) { S.voices = v; if (!micStop) paint(); } });
      // the first service's voices, so "Speaking now" can name its voice
      if (S.tts && S.tts.selected) loadVoices(S.tts.selected);
      // AI-10 for voices: a key that was never checked is checked once, by itself
      (async () => {
        for (const c of ((S.tts && S.tts.services) || []).slice()) {
          if (gone || !c.ready || c.check !== 'not_checked' || AUTO_CHECKED.has(c.id)) continue;
          AUTO_CHECKED.add(c.id);
          await check(c.id);
        }
      })();

      // VOICE-09: the bar follows the voice the whole test, and the words the mic writes show under it,
      // with the interview's own setting (online, or on local system)
      async function testMic() {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { S.mic = 'none'; paint(); return; }
        S.mic = 'asking'; S.level = 0; S.heard = ''; paint();
        let stream, ctx, raf = 0, peak = 0, soundAt = 0, wordsAt = 0, fin = '';
        const t0 = performance.now(), rec = Voice.mic, canWrite = !!rec.supported, here = rec.service === 'local', onDevice = !here && !!(S.s.micOnDevice && rec.canOnDevice);
        let recOn = false;
        const stop = verdict => {
          cancelAnimationFrame(raf);
          if (recOn) { recOn = false; rec.stop(); }
          if (stream) stream.getTracks().forEach(t => t.stop());
          if (ctx) ctx.close().catch(() => {});
          micStop = null; S.level = 0;
          if (verdict) S.mic = verdict;
          if (el.isConnected) paint();
        };
        try { stream = await navigator.mediaDevices.getUserMedia({audio: true}); }
        catch (e) { micStop = null; S.mic = 'blocked'; paint(); return; }
        micStop = () => stop('idle');
        const AC = window.AudioContext || window.webkitAudioContext;
        ctx = new AC();
        const an = ctx.createAnalyser(); an.fftSize = 512;
        ctx.createMediaStreamSource(stream).connect(an);
        const buf = new Uint8Array(an.fftSize);
        if (canWrite) {
          recOn = rec.start({
            onHeard(f, interim) { fin = f; S.heard = (f + (interim ? ' ' + interim : '')).trim(); wordsAt = performance.now(); const q = el.querySelector('[data-mic-heard]'); if (q) { q.textContent = S.heard; q.hidden = !S.heard; } },
            onError(code) { recOn = false; if (!micStop) return; if (code === 'not-allowed' || code === 'service-not-allowed') stop('blocked'); else if (code === 'network') stop('nowords'); },
          }, {onDevice});
        }
        S.mic = 'listening'; paint();
        let last = 0, shown = '';
        const loop = () => {
          if (!micStop) return;
          an.getByteTimeDomainData(buf);
          let m = 0; for (const b of buf) m = Math.max(m, Math.abs(b - 128) / 128);
          peak = Math.max(peak, m);
          const now = performance.now();
          if (m >= 0.06 && !soundAt) soundAt = now;
          S.level = Math.max(Math.min(1, m * 3), S.level * 0.85);
          const v = C.micTest({peak, ms: now - t0, sinceSound: soundAt ? now - soundAt : -1, words: S.heard, quietMs: wordsAt ? now - wordsAt : 0, canWrite, onDevice, here});
          if (v !== 'listening' && v !== 'writing') { if (!S.heard) S.heard = fin; stop(v); return; }
          if (now - last > 50) {
            last = now;
            const b = el.querySelector('.mic-box .bar>span'); if (b) b.style.width = Math.round(S.level * 100) + '%';
            if (v !== shown) { shown = v; S.mic = v; const t = el.querySelector('[data-mic-text]'); if (t) t.textContent = C.MIC_TEXTS[v]; const sb = el.querySelector('[data-act="mic"]'); if (sb) sb.textContent = 'Stop the test'; }
          }
          raf = requestAnimationFrame(loop);
        };
        loop();
      }
      return () => { gone = true; clearTimeout(saveT); offs.forEach(f => f && f()); unsub(); if (micStop) micStop(); Voice.cancel(); };
    },
  };

  // ---------- Data folder ----------
  const data = {
    async load() {
      const [status, notes, cards, revision, answers] = await Promise.all([
        api.get('/api/status'),
        api.get('/api/notes').catch(() => null), api.get('/api/scorecards').catch(() => null),
        api.get('/api/revision').catch(() => null), api.get('/api/my-answers').catch(() => null),
      ]);
      const n = (r, k) => r && Array.isArray(r[k]) ? r[k].length : NaN;
      return {status, counts: {notes: n(notes, 'notes'), scorecards: n(cards, 'scorecards'), revision: n(revision, 'items'), answers: n(answers, 'answers')}, msg: ''};
    },
    html(S) {
      const dir = S.status.dataDir || '';
      const mig = S.status.migration || {};
      const tiles = C.dataTiles(S.counts);
      const apart = C.apartRows(dir);
      const home = C.homeOf(dir);
      const btns = (which, full, name) => html`<div class="krow-b"><button type="button" class="btn ghost sm" data-act="open" data-which="${which}" aria-label="Open the folder of ${name}">Open folder</button><button type="button" class="btn ghost sm" data-act="copy" data-text="${full}" aria-label="Copy the path of ${name}">Copy path</button></div>`;
      return html`<section aria-labelledby="d-h" class="stack" style="gap:4px">
  <h2 id="d-h" style="margin:0;font-size:26px">Data folder</h2>
  <div class="help">Everything you make in Rehearse is saved on local system, in one folder. Nothing goes to a cloud.</div>
</section>
<section class="scard" aria-labelledby="f-h">
  <div class="sc-h"><h3 id="f-h">Your data</h3></div>
  <div class="sc-b">
    <div class="pathrow"><div class="field mono" data-path title="${dir}">${dir || 'Unknown'}</div>
      <button type="button" class="btn" data-act="open" data-which="data">Open folder</button><button type="button" class="btn ghost" data-act="copy" data-text="${dir}">Copy path</button></div>
    ${tiles.length ? html`<div class="dstats">${tiles.map(t => html`<div class="dstat"><b>${t.n}</b><span>${t.label}</span></div>`)}</div>` : ''}
    <dl class="howto">
      <dt>Back up</dt><dd>Copy this folder to a pen drive, another disk or a cloud folder.</dd>
      <dt>Restore</dt><dd>Put the folder back, then enter your API keys again: they are kept apart (below).</dd>
    </dl>
  </div>
</section>
<section class="scard" aria-labelledby="b-h">
  <div class="sc-h"><h3 id="b-h">Copies made before updates</h3><span class="help">The last 3 are kept</span></div>
  ${mig.backup ? html`<div class="krow"><div class="krow-t"><strong>Before the update to data version ${mig.to}</strong><code class="pchip">${C.shortPath(mig.backup, home)}</code></div>${btns('backups', mig.backup, 'the copies')}</div>`
    : html`<div class="krow"><div class="krow-t"><span class="help">No copies yet. Rehearse makes one before it changes the format of your data, in the backups folder next to the data folder.</span></div></div>`}
</section>
<section class="scard" aria-labelledby="o-h">
  <div class="sc-h"><h3 id="o-h">Kept apart</h3><span class="help">Not in the data folder</span></div>
  ${apart.map(k => html`<div class="krow"><div class="krow-t"><strong>${k.name}</strong><span class="help">${k.note}</span><code class="pchip">${k.path}</code></div>${btns(k.which, k.full, k.name)}</div>`)}
</section>`;
    },
    mount(el, S) {
      const paint = () => setHtml(rootOf(el), data.html(S));
      const offs = [
        on(el, 'click', '[data-act="open"]', async (e, t) => {
          const which = t.dataset.which || 'data';
          try { await api.post('/api/data-folder/open', which === 'data' ? undefined : {which}); toast('Opened in your file manager.'); }
          catch (err) { toast(err.message || 'Could not open the file manager.'); }
        }),
        on(el, 'click', '[data-act="copy"]', (e, t) => copyText(t.dataset.text, 'Path')),
      ];
      return () => offs.forEach(f => f && f());
    },
  };

  // ---------- System check ----------
  const system = {
    async load() { return {items: (await api.get('/api/system')).items || [], checking: false, at: Date.now()}; },
    html(S) {
      const v = C.systemView(S.items);
      const hhmm = new Date(S.at).toTimeString().slice(0, 5);
      return html`<section aria-labelledby="s-h" class="row-c" style="justify-content:space-between;align-items:flex-end;gap:16px;flex-wrap:wrap">
  <div class="stack" style="gap:4px"><h2 id="s-h" style="margin:0;font-size:26px">System check</h2>
    <div class="help">What the local system has, and what each thing is for.</div></div>
  <div class="row-c" style="gap:12px;flex-wrap:wrap"><span class="help" role="status">${S.checking ? 'Looking at the local system…' : 'Checked at ' + hhmm}</span>
    <button type="button" class="btn ghost" data-act="recheck" ${S.checking ? raw('disabled') : ''}>${S.checking ? 'Checking…' : 'Check again'}</button></div>
</section>
${v.banner ? html`<div class="sumbox bad" role="status"><span class="sum-i" aria-hidden="true">!</span><div><strong>${v.banner.a}</strong><div>${v.banner.b}</div></div></div>` : ''}
${v.allReady ? html`<div class="sumbox ok" role="status"><span class="sum-i" aria-hidden="true">✓</span><div><strong>Everything is ready.</strong><div>Every feature works on local system.</div></div></div>` : ''}
<section class="scard" aria-label="Checks">
  ${v.rows.map(r => html`<div class="crow">
    <div class="crow-h"><strong class="crow-n">${r.name}</strong><span class="${cls('stat', r.tone)}"><span class="si" aria-hidden="true"></span>${r.label}</span>${r.optional ? html`<span class="opt-tag">Optional</span>` : ''}</div>
    <div class="help">${r.desc}${r.detail ? html` <span class="crow-d">· ${r.detail}</span>` : ''}</div>
    ${r.install && r.isCmd ? html`<div class="fixbox">
      <div class="fix-h">How to fix</div>
      <p class="fix-p">${r.hint}</p>
      <ol class="fix-steps">
        <li><span>Copy the command.</span><button type="button" class="btn sm" data-act="copy" data-text="${r.install}" aria-label="Copy the command for ${r.name}">Copy command</button></li>
        <li><span>Paste it into a terminal and press Enter.${r.sudo ? ' It asks for your computer password.' : ''}</span></li>
        <li><span>Come back here and press Check again.</span><button type="button" class="btn ghost sm" data-act="recheck" ${S.checking ? raw('disabled') : ''}>Check again</button></li>
      </ol>
      <details class="fix-more"><summary>See the command</summary><code class="mono cmdcode">${r.install}</code></details>
      ${r.techDetail ? html`<details class="fix-more"><summary>Error details</summary><div class="help mono">${r.techDetail}</div></details>` : ''}
    </div>` : r.install ? html`<div class="help crow-tip">${r.install}</div>` : r.techDetail ? html`<details class="fix-more"><summary>Error details</summary><div class="help mono">${r.techDetail}</div></details>` : ''}
  </div>`)}
</section>
<div class="help" style="color:var(--text-3)">Rehearse never installs anything itself. It only shows the command to run.</div>`;
    },
    mount(el, S) {
      const paint = () => setHtml(rootOf(el), system.html(S));
      const offs = [
        on(el, 'click', '[data-act="recheck"]', async () => {
          S.checking = true; paint();
          const [r] = await Promise.all([api.get('/api/system').catch(() => null), sleep(500)]);
          if (!el.isConnected) return;
          if (r) { S.items = r.items || []; S.at = Date.now(); }
          S.checking = false; paint();
        }),
        on(el, 'click', '[data-act="copy"]', (e, t) => copyText(t.dataset.text, 'Command')),
      ];
      return () => offs.forEach(f => f && f());
    },
  };

  return {voice, data, system};
})();
