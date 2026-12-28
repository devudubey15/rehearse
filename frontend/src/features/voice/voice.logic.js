// Voice and the quiet parts of the live interview (pure logic, no DOM): the signs for long answers and silence
// (INT-26, INT-27), breaks (INT-31), laptop sleep (INT-35), the voice list (VOICE-01, VOICE-02, PRIV-05)
// and the text pieces the interviewer speaks. The page side is in src/features/voice/voice.js.
import * as RC from '../../logic.js';

const {untimed: untimedS} = RC;

const QUIET_MS = 20000;        // INT-27: a light sign after this much silence, "Take your time." once (draft)
const LONG_MS = 120000;        // INT-26: a light sign when one answer runs this long (draft)
const SLEEP_MIN_MS = 20000;    // a clock jump bigger than this is a sleep (INT-35)
const RATE_MIN = 0.8, RATE_MAX = 1.3;   // INT-32

/** The signs on the answer area (o: ansMs on this answer, silentMs of silence since the question was spoken,
 *  hasText: something is typed or heard, said: "Take your time." was already said, code: a code answer):
 *  {long: "2 min on this answer"|null, quiet: bool, say: bool (say "Take your time." now)}. */
function answerSigns(o) {
  const ms = Number(o.ansMs) || 0, sil = o.silentMs === undefined ? ms : Number(o.silentMs) || 0;
  const long = ms >= LONG_MS ? Math.floor(ms / 60000) + ' min on this answer' : null;
  const quiet = sil >= QUIET_MS && !o.hasText && !o.code;
  return {long, quiet, say: quiet && !o.said};
}

/** How much time passed while the computer slept. dDate: change of Date.now() since the last tick, dPerf: change of
 *  performance.now() (it does not run during sleep on Linux), tickGap: ms since the last tick. 0 means no sleep. */
function sleptMs(dDate, dPerf, visible) {
  const gap = dDate - dPerf;
  if (gap >= SLEEP_MIN_MS) return gap;
  // The clock ran through the sleep: a long silence in the ticks of a visible page.
  if (visible && dPerf >= 90000) return dPerf;
  return 0;
}

/** The minute of an interview when the interviewer offers one break by itself (INT-31), or null (shorter interviews). */
function breakOfferMin(s) {
  if (untimedS(s)) return 90;
  const m = Number(s && s.mins) || 0;
  return m >= 90 ? Math.round(m / 2) : null;
}

/** In From my notes the interviewer offers a break every 45 minutes of interview time (INT-31). */
const BREAK_EVERY_MS = 45 * 60000;
/** Is a break offer due now? o: {settings, plan, state, activeMs, offered: already offered in this interview (it counts once, except in a points interview)}. */
function breakDue(o) {
  if (RC.isPoints(o.plan)) return o.activeMs - ((o.state && o.state.breakFromMs) || 0) >= BREAK_EVERY_MS;
  const due = breakOfferMin(o.settings);
  return !!due && !o.offered && RC.elapsedMin(o.activeMs) >= due;
}

/** "Break · 4 min" for the transcript. */
const breakLine = ms => 'Break · ' + Math.max(1, Math.round((Number(ms) || 0) / 60000)) + ' min';

/** The line spoken after a break or sleep: the fixed welcome plus the last question, no AI (INT-31, INT-35). */
const welcomeBackText = q => RC.LINES.welcomeBack + (q ? ' ' + q : '');

const clampRate = r => { const n = Number(r); return Number.isFinite(n) ? Math.min(RATE_MAX, Math.max(RATE_MIN, Math.round(n * 10) / 10)) : 1; };
const rateText = r => clampRate(r).toFixed(1) + '×';

const isIndian = v => /^en[-_]IN$/i.test(v.lang || '') || /india|\bIN\b|heera|ravi|neerja|prabhat|veena|rishi/i.test(v.name || '');

/** The voices to offer: English ones, Indian first (VOICE-01), then the others by language and name. */
/** A Hindi voice (hi-IN): it reads English with an Indian accent (VOICE-01, back on 2026-12-24 as in the old page). */
const isHindi = v => /^hi([-_]|$)/i.test(v.lang || '');
/**
 * A robotic voice of the computer's speech-dispatcher (espeak-ng on Linux; Chrome lists them only with
 * --enable-speech-dispatcher). Never listed: the user tried them and did not want them (VOICE-10, dropped on 2026-12-24).
 */
const isRobotic = v => !!v && !!v.localService && (/espeak|speech.?dispatcher/i.test((v.name || '') + ' ' + (v.voiceURI || '')) || /^(espeak(-ng)?\s+)?(English|Hindi)( \([^)]*\))?(\+[\w-]+)?$/.test(v.name || ''));
/** The browser voices the interviewer can use: Indian English first, then Hindi, then other English; never robotic ones. */
function voiceList(voices) {
  const rank = v => (isIndian(v) && !isHindi(v) ? 0 : isHindi(v) ? 1 : 2);
  const usable = (voices || []).filter(v => (/^en([-_]|$)/i.test(v.lang || '') || isHindi(v)) && !isRobotic(v));
  return usable.slice().sort((a, b) => (rank(a) - rank(b)) || String(a.lang).localeCompare(String(b.lang)) || String(a.name).localeCompare(String(b.name)));
}
/** How many voices the browser gives, by language (Settings › Voice shows it, so a missing voice can be seen). */
function voiceCounts(voices) {
  const all = (voices || []).filter(v => !isRobotic(v));
  const en = all.filter(v => /^en([-_]|$)/i.test(v.lang || '')).length, hi = all.filter(isHindi).length;
  return {all: all.length, en, hi, other: all.length - en - hi};
}

/** The voice to use: the saved one, else the first Indian English voice, else any English one, else null. */
function pickVoice(voices, savedName) {
  const list = voiceList(voices);
  // voiceList puts Indian English first, then Hindi (an Indian accent), then other English
  return list.find(v => savedName && v.name === savedName) || list[0] || null;
}

/** The label in a voice list: "Heera · Indian · (online)" (PRIV-05). */
function voiceLabel(v) {
  return v.name + (isHindi(v) ? ' · Hindi voice, Indian accent' : isIndian(v) ? ' · Indian' : '') + (v.localService ? '' : ' (online)');
}

/** True when this voice sends the lines to an online service (PRIV-05). */
const voiceIsOnline = v => !!v && !v.localService;

/** Cuts a line into pieces of whole sentences, at most `max` characters, because Chrome stops long utterances. */
function speechChunks(text, max = 180) {
  const sentences = String(text || '').replace(/\s+/g, ' ').trim().match(/[^.!?…]+[.!?…]*\s*/g) || [];
  const out = [];
  let cur = '';
  for (const s of sentences) {
    if (cur && (cur + s).length > max) { out.push(cur.trim()); cur = ''; }
    if (s.length > max) {
      for (const w of s.split(' ')) { if (cur && (cur + ' ' + w).length > max) { out.push(cur.trim()); cur = ''; } cur += (cur ? ' ' : '') + w; }
    } else cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** The answer box while the mic listens: what was typed before + what was heard (final text, then the interim guess). */
function micJoin(base, heard) {
  const b = String(base || ''), h = String(heard || '').trim();
  if (!h) return b;
  return b && !/\s$/.test(b) ? b + ' ' + h : b + h;
}

/** Draft limits (VOICE-06, SCORE-05), set after testing on real answers. */
const UNSURE_BELOW = 0.8;      // a spoken piece Chrome is less sure of than this is underlined
const LONG_PAUSE_MS = 2000;    // a pause inside an answer counts from this long

/**
 * The new text of one speech recognition event: {fin, interim, unsure}. results is SpeechRecognitionResultList-like
 * ([{isFinal, 0: {transcript, confidence}}]), from is ev.resultIndex. Pieces do not always start with a space
 * ("hashCode" + "It uses…"), so they are joined with one. unsure: the final pieces Chrome was not sure of (VOICE-06);
 * a confidence of 0 or none means "not given", so that piece is not marked.
 */
function micResults(results, from) {
  let fin = '', interim = '';
  const unsure = [];
  for (let i = from || 0; i < results.length; i++) {
    const alt = results[i][0], t = alt.transcript;
    if (results[i].isFinal) {
      fin = micJoin(fin, t);
      const c = Number(alt.confidence);
      if (Number.isFinite(c) && c > 0 && c < UNSURE_BELOW && String(t).trim()) unsure.push(String(t).trim());
    } else interim = micJoin(interim, t);
  }
  return {fin: fin.trim(), interim: interim.trim(), unsure};
}

/**
 * Where the unsure pieces are in the answer box now (VOICE-06): [{start, end}]. The pieces are searched in order, so
 * a piece the user edited (no longer found as it was) has no underline, and typed text never gets one.
 */
function unsureRanges(value, pieces) {
  const v = String(value || ''), out = [];
  let from = 0;
  for (const p of pieces || []) {
    const i = p ? v.indexOf(p, from) : -1;
    if (i < 0) continue;
    out.push({start: i, end: i + p.length});
    from = i + p.length;
  }
  return out;
}

/** The answer text cut into [{text, unsure}] for the layer behind the box. */
function unsureSegments(value, pieces) {
  const v = String(value || ''), out = [];
  let at = 0;
  for (const r of unsureRanges(v, pieces)) {
    if (r.start > at) out.push({text: v.slice(at, r.start), unsure: false});
    out.push({text: v.slice(r.start, r.end), unsure: true});
    at = r.end;
  }
  if (at < v.length) out.push({text: v.slice(at), unsure: false});
  return out;
}

/**
 * Measures the pauses of one spoken answer (SCORE-05). Times are on the answer clock (ms), which does not run during
 * breaks, waiting for the AI or while the interviewer speaks. Call begin(now) whenever the answer is waiting and the
 * interviewer is not speaking (the quiet start moves forward with it), heard(now) for every piece of speech Chrome sends,
 * and micOff() when the mic stops (a gap with the mic off is not a pause).
 * result() → {pauseBefore (null when unknown), pauseInside, longPauses} in seconds, or null when nothing was heard.
 */
function pauseMeter(longMs = LONG_PAUSE_MS) {
  let base = 0, before = null, last = null, inside = 0, long = 0;
  return {
    begin(now) { if (before === null) base = Number(now) || 0; },
    /** typedFirst: the answer already had typed text, so the time before speaking says nothing about a pause. */
    heard(now, typedFirst) {
      now = Number(now) || 0;
      if (before === null) before = typedFirst ? -1 : Math.max(0, now - base);
      else if (last !== null && now - last >= longMs) { inside += now - last; long++; }
      last = now;
    },
    micOff() { last = null; },
    reset() { base = 0; before = null; last = null; inside = 0; long = 0; },
    result() {
      if (before === null) return null;
      return {pauseBefore: before < 0 ? null : Math.round(before / 100) / 10, pauseInside: Math.round(inside / 100) / 10, longPauses: long};
    },
  };
}

/* ---- the mic's speech service (VOICE-12): Deepgram through the backend ---- */
const STT_UNSURE_BELOW = 0.7;   // draft: a word Deepgram is less sure of than this is underlined
const STT_INTERVIEW_S = 20 * 60;   // one 20-minute interview, for "about N more interviews"

/**
 * One line of GET /api/stt/streams/{id}/words as the mic's onHeard wants it: {fin, interim, unsure, error}.
 * Unsure words next to each other make one piece; pieces under 3 letters are left out, so a short word is never
 * found inside another word (unsureRanges searches the answer box text).
 */
function sttLine(o) {
  const none = {fin: '', interim: '', unsure: [], error: null};
  if (!o || typeof o !== 'object') return none;
  if (o.error) return Object.assign({}, none, {error: {code: String(o.error.code || 'upstream_error'), message: String(o.error.message || '')}});
  const text = String(o.text || '').replace(/\s+/g, ' ').trim();
  if (!o.final) return Object.assign({}, none, {interim: text});
  const unsure = [];
  let run = [];
  const flush = () => {
    const p = run.join(' ').trim();
    if (p.replace(/[^\p{L}\p{N}]/gu, '').length >= 3) unsure.push(p);
    run = [];
  };
  for (const w of Array.isArray(o.words) ? o.words : []) {
    const c = Number(w && w.c);
    if (Number.isFinite(c) && c < STT_UNSURE_BELOW && w.w) run.push(String(w.w)); else flush();
  }
  flush();
  return Object.assign({}, none, {fin: text, unsure});
}

/**
 * The key terms sent with an answer (VOICE-12), so Deepgram spells them right: the topic, its subject and section
 * titles, and the technical words of the question (CamelCase, capitals, digits, C++ or Node.js, and capitalised words
 * inside a sentence). Never note text. At most 50, each at most 60 characters.
 * @param {{topic?: string, subject?: string, titles?: Array<string | undefined>, question?: string}} [o]
 */
function micKeyterms({topic, subject, titles, question} = {}) {
  const out = [], seen = new Set();
  const add = t => {
    t = String(t || '').replace(/\s+/g, ' ').trim();
    if (!t || t.length > 60 || out.length >= 50) return;
    const k = t.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k); out.push(t);
  };
  add(topic); add(subject);
  for (const t of titles || []) add(t);
  const q = String(question || '');
  for (const m of q.matchAll(/[A-Za-z][A-Za-z0-9]*(?:[.+#][A-Za-z0-9+#]*)*/g)) {
    const w = m[0].replace(/\.$/, ''), before = q.slice(0, m.index).trimEnd();
    const inside = before && !/[.?!:"“(]$/.test(before);
    if (/[a-z][A-Z]|[A-Z]{2,}|\d|[+#]|\.[A-Za-z]/.test(w) || (inside && /^[A-Z][a-z]+$/.test(w))) add(w);
  }
  return out;
}

/**
 * Deepgram's one credit, shared by the mic (VOICE-12) and the voice (VOICE-13): dollars used and left, and the mic
 * hours and 20-minute interviews that are left at the mic's rate. The exact balance when the mic's check could read it.
 */
function sttCredit(u) {
  const per = Number(u && u.usdPerMinute) || 0, credit = Number(u && u.creditUsd) || 0;
  const micS = Math.max(0, Number(u && u.seconds) || 0), voiceChars = Math.max(0, Number(u && u.voiceChars) || 0);
  const usedUsd = micS / 60 * per + voiceChars / 1000 * (Number(u && u.voiceUsdPer1000) || 0);
  const exact = !!u && u.balanceUsd != null && per > 0;
  const leftUsd = u && u.creditGone ? 0 : exact ? Math.max(0, Number(u.balanceUsd)) : Math.max(0, credit - usedUsd);
  const leftS = per > 0 ? leftUsd / per * 60 : 0;
  return {usedHours: Math.round(micS / 360) / 10, voiceChars, usedUsd: Math.round(usedUsd * 100) / 100, leftUsd: Math.round(leftUsd * 100) / 100,
    leftHours: Math.round(leftS / 3600), interviews: Math.floor(leftS / STT_INTERVIEW_S), share: credit ? Math.min(1, Math.max(0, 1 - leftUsd / credit)) : 0, exact};
}

const MIC_NOTICE_DEEPGRAM = 'With Deepgram, your voice goes to Deepgram to become text, not to Google. The app asks Deepgram not to use it for training. Typing keeps everything on your computer.';

const MIC_NOTICE = 'Voice uses Google\'s speech service. Typing keeps everything on your computer.';
const OFFLINE_NOTE = 'You are offline, so the mic and online voices cannot work. Type your answers until the internet is back.';

export {
  QUIET_MS, LONG_MS, SLEEP_MIN_MS, RATE_MIN, RATE_MAX, answerSigns, sleptMs, breakOfferMin, breakDue, breakLine,
  welcomeBackText, clampRate, rateText, isIndian as isIndianVoice, isHindi as isHindiVoice,
  isRobotic as isRoboticVoice, voiceCounts, voiceList, pickVoice, voiceLabel, voiceIsOnline, speechChunks,
  micJoin, micResults, UNSURE_BELOW, LONG_PAUSE_MS, unsureRanges, unsureSegments, pauseMeter, MIC_NOTICE,
  OFFLINE_NOTE, STT_UNSURE_BELOW, sttLine, micKeyterms, sttCredit, MIC_NOTICE_DEEPGRAM,
};
