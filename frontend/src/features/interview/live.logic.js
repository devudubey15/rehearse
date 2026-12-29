// The live interview screen's pure parts: the clock (INT-34), progress (INT-16), turns as saved
// (docs/database/01-items.md), the End text, the waiting lines (AI-31) and the resume clean-up (PRIV-09).
import * as RC from '../../logic.js';

const {str, words, clip, isObj, untimed} = RC;

/** "4:05", or "1:04:05" from an hour on. */
function mmss(ms) {
  const t = Math.max(0, Math.floor((Number(ms) || 0) / 1000)), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60;
  const ss = String(s).padStart(2, '0');
  return h ? h + ':' + String(m).padStart(2, '0') + ':' + ss : m + ':' + ss;
}

/** The interview clock: "12:40 / 20:00", only the time passed when untimed (SETUP-14). label is for screen readers. */
function clockText(activeMs, s, paused) {
  const total = untimed(s) ? null : (Number(s.mins) || 20) * 60000;
  if (total && RC.isCodingRound && RC.isCodingRound(s)) {   // INT-34, CODE-09: in Coding the time left
    const left = mmss(Math.max(0, total - activeMs));
    return {text: 'Time left ' + left + (paused ? ' · paused' : ''), label: 'Time left: ' + left + (paused ? ', paused' : '')};
  }
  const text = mmss(activeMs) + (total ? ' / ' + mmss(total) : '') + (paused ? ' · paused' : '');
  const label = 'Time: ' + mmss(activeMs) + (total ? ' of ' + mmss(total) : '') + (paused ? ', paused' : '');
  return {text, label};
}

/** Minutes used, as the engine counts them (whole minutes). */
const elapsedMin = activeMs => Math.floor((Number(activeMs) || 0) / 60000);

/** Progress (INT-16): {label, topic, dots: ['done'|'now'|''], index}. From my notes counts points, without a dot per part (INT-39). */
function stageOf(plan, state) {
  const topics = plan && Array.isArray(plan.topics) ? plan.topics : [];
  const st = state || {}, n = topics.length;
  const after = st.phase === 'questions' || st.phase === 'done';
  const idx = after ? n : Math.max(-1, Math.min(n - 1, Number(st.topic)));
  if (RC.isPoints(plan)) {
    const p = RC.pointsProgress(plan, st);
    return {label: 'Covered ' + p.done + ' of ' + p.total + ' points', topic: after ? 'Your questions' : idx < 0 ? '' : topics[idx].title, dots: [], index: idx};
  }
  const dots = topics.map((t, i) => i < idx ? 'done' : i === idx ? 'now' : '');
  if (after) return {label: 'Wrapping up', topic: 'Your questions', dots, index: n};
  // No topic count here: the plan can still change while the introduction runs, so "3 topics planned" could become "of 4".
  if (st.phase === 'opening' || idx < 0) return {label: 'Introduction', topic: '', dots, index: -1};
  return {label: 'Topic ' + (idx + 1) + ' of ' + n, topic: topics[idx].title, dots, index: idx};
}

/** Where a task or a query belongs, for the bar above the editor: "Topic 2 of 5: Joins", or the points (INT-39). */
function placeText(plan, state, index) {
  const title = plan.topics[index].title;
  return RC.isPoints(plan) ? stageOf(plan, state).label + ' · ' + title : 'Topic ' + (index + 1) + ' of ' + plan.topics.length + ': ' + title;
}

const END_NOTE = '. The scorecard uses what you answered so far. Without a scorecard, nothing is counted, but today still counts as practised.';
/** The text of the End interview window: how far the interview came (board Interview). */
function endText(plan, state) {
  if (RC.isPoints(plan)) {
    const p = RC.pointsProgress(plan, state), open = p.total - p.done;
    return 'You have covered ' + p.done + ' of ' + p.total + ' points' + (open ? ', and ' + open + ' ' + (open === 1 ? 'is' : 'are') + ' left' : '') + END_NOTE;
  }
  const n = plan && plan.topics ? plan.topics.length : 0, st = state || {};
  const done = st.phase === 'questions' || st.phase === 'done' ? n : Math.max(0, Math.min(n, Number(st.topic) || 0));
  const left = n - done;
  return 'You have done ' + done + ' of ' + n + ' topics' + (left ? ', and ' + left + ' ' + (left === 1 ? 'is' : 'are') + ' left' : '') + END_NOTE;
}

/** A user turn as PUT /api/interview/turns/{n} saves it (INT-15). via: typed, voice or skip. */
function userTurn(o) {
  const skip = o.via === 'skip';
  const text = skip ? RC.LINES.skip : String(o.text || '').trim();
  return {n: o.n, who: 'me', text, via: skip ? 'skip' : o.via === 'voice' ? 'voice' : 'typed', isCode: !skip && !!o.isCode,
    seconds: Math.max(0, Math.round(Number(o.seconds) || 0)), words: skip ? 0 : words(text), at: o.at || Date.now(),
    phase: (o.state && o.state.phase) || 'opening', topic: o.state && Number.isFinite(o.state.topic) ? o.state.topic : -1,
    // SCORE-05: only a spoken answer has pauses (from pauseMeter().result())
    ...(!skip && o.via === 'voice' && o.pauses ? {...(Number.isFinite(o.pauses.pauseBefore) ? {pauseBefore: o.pauses.pauseBefore} : {}), pauseInside: Number(o.pauses.pauseInside) || 0, longPauses: Number(o.pauses.longPauses) || 0} : {})};
}

/** The interviewer turn from applyTurnReply, numbered and timed for saving. */
const aiTurn = (n, turn, at) => Object.assign({n, who: 'ai', at: at || Date.now()}, turn);

/** The transcript label of a user line (INT-15). */
const viaLabel = t => t.via === 'skip' ? 'skipped' : t.via === 'voice' ? 'spoken' : 'typed';

/** Practice mode feedback after an answer (INT-17), or null when there is nothing to show. */
function practiceFeedback(j) {
  if (!isObj(j) || j.score === null || j.score === undefined) return null;
  return {title: 'Practice feedback · ' + j.score + ' / 5', missed: j.missed ? 'Missed: ' + j.missed : 'Nothing important missed.',
    english: j.english ? '"' + j.english.said + '" → "' + j.english.better + '"' : 'No mistakes.', explain: j.fix || ''};
}

/** "3 min", "48 min", "1 h 20 min" (at least 1 min). */
function waitWords(ms) {
  const m = Math.max(1, Math.ceil((Number(ms) || 0) / 60000));
  return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '');
}

/** "6:42 PM" in the computer's time zone. */
const clockAt = t => new Date(t).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'});

/**
 * What the waiting card says (AI-31, AI-21, board States). kind from failureKind; name: the provider that opens first.
 * Returns {title, text, bad}.
 */
function waitLines(kind, err, name, nowMs) {
  const until = err && err.waitUntil;
  if (kind === 'offline') return {title: 'You are offline.', text: 'The interview will continue when the internet is back. The timer is stopped, and your answers are saved.', bad: false};
  if (kind === 'wait') return {title: 'Every AI is busy. ' + name + ' opens in ' + waitWords(until - nowMs) + '.', text: 'The app tries again by itself at ' + clockAt(until) + '. The timer is stopped.', bad: false};
  if (kind === 'long') return {title: 'The AI will not be free for a while.', text: name + ' opens at ' + clockAt(until) + ', in ' + waitWords(until - nowMs) + '. Your answers are saved.', bad: true};
  if (kind === 'setup') return {title: 'No AI is ready.', text: 'Set up an AI in Settings, then come back. Your answers are saved.', bad: true};
  const last = err && err.errors && err.errors.length ? err.errors[err.errors.length - 1] : null;
  const many = err && err.errors && err.errors.length > 1;
  return {title: many ? 'Every AI in your list failed.' : 'The AI did not answer.', text: (last && last.message ? clip(last.message, 240) + ' ' : '') + 'Your answers are saved.', bad: true};
}

/**
 * The resume without contact details, before it goes to the AI (PRIV-09): email, phone, date of birth and
 * address lines, and profile links. The saved resume is never changed.
 */
function scrubContacts(text) {
  return String(text || '').split('\n').map(line => {
    if (/^\s*(address|addr\.?|residence|permanent address|current address|date of birth|d\.?o\.?b\.?|born)\s*[:\-–]/i.test(line)) return '';
    return line
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
      .replace(/(?:\+?\d{1,3}[\s-]?)?(?:\(?\d{2,5}\)?[\s-]?)?\d{3,5}[\s-]?\d{4,6}\b/g, m => m.replace(/\D/g, '').length >= 10 ? '[phone]' : m)
      .replace(/\b(?:https?:\/\/)?(?:www\.)?(?:linkedin\.com|github\.com|twitter\.com|x\.com)\/[^\s|,;)]*/gi, '[profile link]')
      .replace(/\b\d{1,2}[\/.-]\d{1,2}[\/.-](?:19|20)\d{2}\b/g, '[date]');
  }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** The AIs used, for the scorecard (AI-19): {provider: {model, calls}} → [{provider, model, calls}]. */
const aiUsed = calls => Object.entries(isObj(calls) ? calls : {}).map(([key, v]) => ({provider: str(v && v.provider, 128) || key, model: str(v && v.model, 120) || null, calls: Number(v && v.calls) || 0}));

export {
  mmss, clockText, elapsedMin, stageOf, placeText, endText, userTurn, aiTurn, viaLabel, practiceFeedback, waitWords,
  clockAt, waitLines, scrubContacts, aiUsed,
};
