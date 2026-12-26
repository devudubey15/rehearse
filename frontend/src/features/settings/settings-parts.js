// Settings › Voice, Data folder, System check (F13). Pure parts: features/settings/system.logic.js. Each part has
// html(S) and mount(el, S) → destroy(); S is the state the part keeps while the screen is open.
import * as C from '../../logic.js';
import {setHtml, on, sleep, html, raw, cls} from '../../shared/util.js';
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
      <div class="help">Used <strong>${fmt(u.chars)}</strong> of about ${fmt(u.free)} characters (₹${u.creditInr} free credit, one time) · about ${fmt(est.left)} left${est.interviews > 0 ? html` · about ${est.interviews} more 20-minute ${est.interviews === 1 ? 'interview' : 'interviews'}` : ''}</div>
      <div class="tiny muted">The app's own count: at 90% it switches to the browser voice by itself, so it never costs money. <a class="tiny muted" href="${c.keyUrl}" target="_blank" rel="noopener noreferrer" style="white-space:nowrap">See the exact balance on Sarvam AI</a></div>
      ${u.creditGone ? html`<div class="help vwarn" role="status">Sarvam AI says the credit is used up, so the browser voice speaks. Add credit on Sarvam AI and press Check, or save another account's key.</div>`
        : warn ? html`<div class="help vwarn" role="status">${C.TTS_WARN_TEXT}</div>` : ''}</div>`;
    }
    if (u.free == null) return html`<div class="small soft">This month: ${fmt(u.chars)} characters spoken · ${shortName(c.name)} does not say its free amount, so the app only counts.</div>`;
    const share = u.free ? Math.min(1, u.chars / u.free) : 1, warn = C.ttsWarn(u);
    return html`<div class="${cls('stack vuse', {warn})}" style="gap:6px"><div class="vbar" aria-hidden="true"><span style="width:${Math.round(share * 100)}%"></span><i style="left:90%"></i></div>
      <div class="help">${shortName(c.name)} this month: <strong>${fmt(u.chars)}</strong> of ${mWord(u.free)} free characters${type} (${Math.round(share * 100)}%). At ${mWord(u.stopAt)} it stops until next month and the browser voice speaks, so it never costs money.</div>
      ${warn ? html`<div class="help vwarn" role="status">${C.TTS_WARN_TEXT}</div>` : ''}</div>`;
  };

  const SVC_NOTE = {
    google: 'Google asks for a billing account (a card). Each month some characters are free; the app stops before they run out.',
    azure: 'Azure needs the key and the region of your Speech resource, such as centralindia.',
    sarvam: 'Sarvam AI gives ₹100 of credit once, at sign-up (₹3 per 1,000 characters). It has no way for apps to read the balance, so the app counts every character spoken with this key.',
    deepgram: 'Uses the same key as Deepgram in Your mic. English voices only (British, Australian, American, Filipino): no Indian accent and no Hindi, so Hindi lines go to the next voice. Deepgram does not say whether its $200 credit covers voices, so the app only counts the characters.',
  };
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
  const orderOf = S => (S.tts && Array.isArray(S.tts.order) && S.tts.order.length ? S.tts.order : ['browser', 'google', 'azure', 'sarvam']);
  /** A voice's own name from the service list, else its id ("Shubh", "Neural2-A · female"). */
  const voiceName = (S, c) => { const v = (S.svcVoices[c.id] || []).find(x => x.id === c.voice); return v ? [v.name, v.gender].filter(Boolean).join(' · ') : c.voice; };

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
    const dgU = id === 'deepgram' ? ((((S.stt && S.stt.services) || []).find(x => x.id === 'deepgram')) || {}).usage : null;
    const sub = below ? `Not used: it is below the browser voice. Move it up to use it.`
      : browser ? (list.length ? `${countText(vs)} · always free` : `${countText(vs)}, so it cannot speak. The questions still show on the screen.`)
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
    } else if (open) {
      const keyShown = c.hasKey && !S.replacing[id];
      const voices = S.svcVoices[id];
      const ck = S.checkRes[id];
      body = html`
        <span class="small soft">${SVC_NOTE[id] || ''}</span>
        ${stepNo('①', 'Key', html`
          ${c.needsRegion ? html`<input class="field" type="text" autocomplete="off" placeholder="Region, such as centralindia" aria-label="Region for ${c.name}" data-f="region" data-id="${id}" value="${S.draftRegion[id] != null ? S.draftRegion[id] : c.region}" ${off ? raw('disabled') : ''}>` : ''}
          ${keyShown ? html`<div class="row-c keyline"><div class="field keysaved">Key saved · never shown</div>
              <button type="button" class="btn sm" data-act="svc-check" data-id="${id}" ${off || S.checking[id] ? raw('disabled') : ''}>${S.checking[id] ? 'Checking…' : 'Check'}</button>
              <button type="button" class="btn ghost sm" data-act="svc-replace" data-id="${id}">Replace</button></div>`
            : html`<div class="row-c keyline"><input class="field" style="flex:1 1 160px;width:auto" type="password" autocomplete="off" aria-label="Key for ${c.name}" placeholder="Paste the key here" data-f="key" data-id="${id}" value="${S.draftKey[id] || ''}" ${off ? raw('disabled') : ''}>
              <button type="button" class="btn sm" data-act="svc-save" data-id="${id}" ${off || S.busy ? raw('disabled') : ''}>${S.busy ? 'Saving…' : 'Save key'}</button>${c.hasKey ? html`<button type="button" class="btn ghost sm" data-act="svc-cancel" data-id="${id}">Cancel</button>` : ''}</div>`}
          ${ck ? html`<div class="${cls('chk', {'chk-bad': ck.state !== 'ok', 'chk-ok': ck.state === 'ok'})}" role="status">${ck.state === 'ok' ? `✓ The key works: ${name} spoke a test line.` : ck.message || 'The check did not pass.'}</div>` : ''}
          ${S.svcErr[id] ? html`<div class="chk chk-bad" role="alert">${S.svcErr[id]}</div>` : ''}
          <a class="tiny muted" href="${c.keyUrl}" target="_blank" rel="noopener noreferrer">Where do I get a key?</a>`)}
        ${stepNo('②', 'Voice', !c.ready ? html`<span class="small soft">The voices load after the key.</span>`
          : voices == null ? html`<span class="small soft">Loading the voices…</span>`
          : !voices.length ? html`<span class="small soft">No voice came back. Check the key.</span>`
          : html`<select class="sel" data-f="svoice" data-id="${id}" aria-label="${name} voice" ${off ? raw('disabled') : ''}><button type="button" class="sel-btn"><selectedcontent></selectedcontent><span class="chev" aria-hidden="true">▾</span></button>
              ${voiceOptions(id, voices, c.voice)}</select>
            <span class="tiny muted">${voices.length} voice${voices.length === 1 ? '' : 's'} loaded from ${name}.</span>`)}
        ${stepNo('③', 'Hear it', html`<div><button type="button" class="btn ghost sm" data-act="hear-one" data-id="${id}" ${off || !c.ready ? raw('disabled') : ''}>${S.hearing === id ? 'Stop' : 'Hear this voice'}</button></div>`)}`;
    }
    return html`<div class="${cls('prow', {last: i === n - 1, open, below})}" data-row="${id}">
  <div class="row-c" style="gap:12px">
    <span class="num">${i + 1}</span>
    <strong style="font-size:17px">${name}</strong>
    <span class="stat ${state}"><span class="si" aria-hidden="true"></span>${status.replace('✓ ', '')}</span>
    <div class="row-end">
      <button type="button" class="mv" data-act="vup" data-id="${id}" aria-label="Move ${name} up" ${i === 0 || off ? raw('disabled') : ''}>↑</button>
      <button type="button" class="mv" data-act="vdown" data-id="${id}" aria-label="Move ${name} down" ${i === n - 1 || off ? raw('disabled') : ''}>↓</button>
      <button type="button" class="btn ghost sm" data-act="vtoggle" data-id="${id}" aria-expanded="${open ? 'true' : 'false'}">${open ? 'Close' : 'Open'}</button>
    </div>
  </div>
  ${dgU && c.hasKey ? html`${sub ? html`<div class="pad48 small soft">${sub}</div>` : ''}<div class="pad48">${dgCreditHtml(dgU, c.keyUrl)}</div>`
    : !browser && c.hasKey && !below ? html`<div class="pad48">${usageHtml(c)}</div>` : sub ? html`<div class="pad48 small soft">${sub}</div>` : ''}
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

  const voice = {
    async load() {
      const saved = C.normalizeSettings(await api.find('/api/settings'));
      const tts = await api.find('/api/tts/config').catch(() => null);
      const stt = await api.find('/api/stt/config').catch(() => null);
      return {s: saved, voices: Voice.voices, note: '', hearing: '', mic: 'idle', level: 0, heard: '', tts, privOpen: false,
        stt, sttOpen: !!(stt && stt.use === 'deepgram'), sttKey: '', sttBusy: false, sttChecking: false, sttRes: null, sttErr: '', sttReplacing: false,
        open: {}, checking: {}, checkRes: {}, svcErr: {}, svcVoices: {}, draftKey: {}, draftRegion: {}, replacing: {}, busy: false};
    },
    html(S) {
      const s = S.s, off = !s.voiceOn;
      const cur = Voice.current(s.voice);
      const canLocal = Voice.mic.canOnDevice;
      const micShow = S.mic !== 'idle';
      const ord = orderOf(S), bi = ord.indexOf('browser');
      const first = S.tts && S.tts.selected ? svcOf(S, S.tts.selected) : null;
      const hasBrowser = C.voiceList(S.voices).length > 0;
      const now = first ? `${shortName(first.name)} · ${voiceName(S, first)}` : hasBrowser ? `Browser voice · ${cur ? C.voiceLabel(cur) : 'Automatic'}` : 'Nothing can speak: no voice is ready. The questions show on the screen.';
      const dgUse = !!(S.stt && S.stt.use === 'deepgram'), dgNow = Voice.mic.service === 'deepgram';
      const onDevice = !dgUse && !!(s.micOnDevice && canLocal);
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
    ${S.tts ? html`<div class="vlist">
      <div class="row-c vlist-h"><strong>Your voices</strong><span class="tiny muted">The first ready voice speaks; if it fails, the next one does. Voices below the browser voice are not used.</span></div>
      ${ord.map((id, i) => rowHtml(S, id, i, ord.length, bi >= 0 && i > bi))}
    </div>` : ''}
  </div>
</section>
<section class="scard" aria-labelledby="mic-h">
  <div class="sc-h"><h3 id="mic-h">Your mic</h3><button type="button" class="btn ghost sm" data-act="mic">${S.mic === 'asking' || S.mic === 'listening' || S.mic === 'writing' ? 'Stop the test' : 'Test the mic'}</button></div>
  <div class="sc-b">
    ${micShow ? html`<div class="mic-box" role="status"><div class="bar" aria-hidden="true"><span style="width:${Math.round(S.level * 100)}%"></span></div>
      <div class="help" style="color:var(--ink)" data-mic-text>${C.MIC_TEXTS[S.mic] || ''}</div>
      <blockquote class="mic-heard" data-mic-heard ${S.heard ? '' : raw('hidden')}>${S.heard}</blockquote>
      ${S.mic === 'nowords-local' && S.s.micOnDevice ? html`<div><button type="button" class="btn sm" data-act="mic-online">Use online recognition</button></div>` : ''}</div>` : ''}
    ${S.stt ? html`<div class="stack" style="gap:6px"><span class="lbl" style="margin:0">Who turns your voice into text</span>
      <div class="seg" role="group" aria-label="Who turns your voice into text">
        <button type="button" aria-pressed="${!S.sttOpen ? 'true' : 'false'}" data-act="stt-use" data-use="chrome">Chrome (free)</button>
        <button type="button" aria-pressed="${S.sttOpen ? 'true' : 'false'}" data-act="stt-use" data-use="deepgram">Deepgram</button></div></div>` : ''}
    ${S.sttOpen ? sttHtml(S) : ''}
    ${Voice.mic.supported ? html`<div class="help">Answers are heard as Indian English (Hinglish works). "How do I say this in English?" listens in Hindi.</div>`
      : html`<div class="help">This browser cannot hear answers, so answers are typed. Mic answers need Google Chrome, or Deepgram.</div>`}
    ${canLocal && !dgUse ? html`<div class="stack" style="gap:6px"><div><button type="button" class="sw" role="switch" aria-checked="${s.micOnDevice ? 'true' : 'false'}" data-act="ondevice"><i aria-hidden="true"></i>Recognise speech on this computer</button></div></div>` : ''}
    ${dgUse && Voice.mic.supported ? html`<div class="help">${dgNow ? 'Now: Deepgram turns your voice into text.' : 'Now: Google\'s online service turns your voice into text, because Deepgram is not ready. Check its key above.'}</div>` : ''}
    ${!dgUse && Voice.mic.supported ? html`<div class="help">${onDevice && S.local && S.local !== 'available' && S.local !== 'unknown'
      ? 'Now: Google\'s online service turns your voice into text, because Chrome has not downloaded its speech pack for this computer yet. The switch starts working once it has.'
      : onDevice ? 'Now: this computer turns your voice into text. Nothing leaves it, but more words come out wrong.' : 'Now: Google\'s online service turns your voice into text. It gets more words right.'}</div>` : ''}
    <button type="button" class="vfold" aria-expanded="${S.privOpen ? 'true' : 'false'}" data-act="priv-open"><span>About privacy</span><span class="chv" aria-hidden="true">›</span></button>
    ${S.privOpen ? html`<ul class="vpriv help">
      <li>Typing keeps your answers on this computer.</li>
      <li>${dgNow ? 'When you answer by voice, the sound goes to Deepgram to become text. The app asks Deepgram not to use it for training.' : onDevice ? 'Your voice stays on this computer.' : 'When you answer by voice, the sound goes to Google to become text.'}</li>
      ${!first && cur && C.voiceIsOnline(cur) ? html`<li>The browser voice "${cur.name}" is online: the lines it speaks go to a speech service. Voices marked "this computer" keep them here.</li>` : ''}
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
          try { const g = C.normalizeSettings(await api.find('/api/settings')); g.voiceOn = S.s.voiceOn; g.voice = S.s.voice; g.rate = S.s.rate; g.micOnDevice = !!S.s.micOnDevice; await api.put('/api/settings', g); }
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
        paint();
      };
      const move = async (id, by) => {
        const o = orderOf(S).slice(), i = o.indexOf(id), j = i + by;
        if (i < 0 || j < 0 || j >= o.length) return;
        [o[i], o[j]] = [o[j], o[i]];
        try { await api.post('/api/tts/config', {order: o}); await reloadTts(); S.note = 'Order saved.'; }
        catch (e) { S.note = e.message || 'The order could not be saved.'; }
        paint();
      };
      offs.push(on(el, 'click', '[data-act="speaks"]', () => { S.s.voiceOn = !S.s.voiceOn; if (!S.s.voiceOn) Voice.cancel(); S.hearing = ''; save(); paint(); }));
      offs.push(on(el, 'click', '[data-act="ondevice"]', () => { S.s.micOnDevice = !S.s.micOnDevice; save(); paint(); }));
      offs.push(on(el, 'click', '[data-act="priv-open"]', () => { S.privOpen = !S.privOpen; paint(); }));
      offs.push(on(el, 'click', '[data-act="vtoggle"]', (e, t) => { const id = t.dataset.id; S.open[id] = !S.open[id]; paint(); if (S.open[id] && id !== 'browser') loadVoices(id); }));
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
      const dgHasKey = () => !!(((S.stt && S.stt.services) || []).find(x => x.id === 'deepgram') || {}).hasKey;
      const sttAsk = () => confirmWindow({title: 'Voice and privacy', text: C.MIC_NOTICE_DEEPGRAM, ok: 'Use Deepgram', cancel: 'Not now'});
      offs.push(on(el, 'click', '[data-act="stt-use"]', async (e, t) => {
        const use = t.dataset.use;
        S.sttErr = ''; S.sttRes = null;
        if (use === 'chrome') {
          S.sttOpen = false; paint();
          if (S.stt && S.stt.use === 'deepgram') { try { await api.post('/api/stt/config', {use: 'chrome'}); await reloadStt(); } catch (err) { toast('Could not save: ' + (err.message || 'try again.')); } }
          paint(); return;
        }
        S.sttOpen = true; paint();
        if (!dgHasKey() || (S.stt && S.stt.use === 'deepgram')) return;   // the key comes first; or it is already on
        if (!await sttAsk()) { S.sttOpen = false; paint(); return; }
        try { await api.post('/api/stt/config', {use: 'deepgram'}); await reloadStt(); } catch (err) { S.sttErr = err.message || 'Could not save.'; }
        paint();
      }));
      offs.push(on(el, 'input', '[data-f="sttkey"]', (e, t) => { S.sttKey = t.value; }));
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
        try { await api.del('/api/stt/config/deepgram/key'); await reloadStt(); S.sttOpen = false; S.sttRes = null; } catch (err) { S.sttErr = err.message || 'Could not remove.'; }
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
          S.note = 'Key saved. It stays on this computer. Checking it now…';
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
      // with the interview's own setting (online, or on this computer)
      async function testMic() {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { S.mic = 'none'; paint(); return; }
        S.mic = 'asking'; S.level = 0; S.heard = ''; paint();
        let stream, ctx, raf = 0, peak = 0, soundAt = 0, wordsAt = 0, fin = '';
        const t0 = performance.now(), rec = Voice.mic, canWrite = !!rec.supported, onDevice = !!(S.s.micOnDevice && rec.canOnDevice);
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
          const v = C.micTest({peak, ms: now - t0, sinceSound: soundAt ? now - soundAt : -1, words: S.heard, quietMs: wordsAt ? now - wordsAt : 0, canWrite, onDevice});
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
  <div class="help">Everything you make in Rehearse is saved on this computer, in one folder. Nothing goes to a cloud.</div>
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
    <div class="help">What this computer has, and what each thing is for.</div></div>
  <div class="row-c" style="gap:12px;flex-wrap:wrap"><span class="help" role="status">${S.checking ? 'Looking at this computer…' : 'Checked at ' + hhmm}</span>
    <button type="button" class="btn ghost" data-act="recheck" ${S.checking ? raw('disabled') : ''}>${S.checking ? 'Checking…' : 'Check again'}</button></div>
</section>
${v.banner ? html`<div class="sumbox bad" role="status"><span class="sum-i" aria-hidden="true">!</span><div><strong>${v.banner.a}</strong><div>${v.banner.b}</div></div></div>` : ''}
${v.allReady ? html`<div class="sumbox ok" role="status"><span class="sum-i" aria-hidden="true">✓</span><div><strong>Everything is ready.</strong><div>Every feature works on this computer.</div></div></div>` : ''}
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
