// Building the scorecard after the interview (AI-30, SCORE-06, SCORE-17): what the page needs around the
// pieces of features/reports/score.logic.js. "Since last time" from GET /api/progress (SCORE-15), the steps shown while the
// scorecard is built, and the inputs of each piece. Pure, no AI.
import * as RC from '../../logic.js';

const {str, isObj, round1, answerTurns, scorecardPieces} = RC;

/** True when the interview has something to score: at least one answer or skip (not only clarifying questions). */
const hasAnswers = turns => answerTurns((turns || []).filter(t => !t.fixed)).length > 0;

/**
 * GET /api/progress → the `past` of assembleScorecard / sinceLast: newest first, at most `max`,
 * {at, overall, english, fillersPerMin, topics: [{title, score}]}. A topic's score is its questions' average
 * (0–5) × 2, so it is on the 0–10 scale of the scorecard's topics. skipId: the scorecard being built (a retry).
 */
function pastFromProgress(progress, skipId, max) {
  const p = isObj(progress) ? progress : {};
  const names = {};
  for (const t of Array.isArray(p.topics) ? p.topics : []) if (isObj(t) && t.id) names[t.id] = str(t.name, 120);
  return (Array.isArray(p.entries) ? p.entries : []).filter(e => isObj(e) && e.scorecard !== skipId)
    .sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0)).slice(0, max || 10)
    .map(e => {
      const by = new Map();
      for (const q of Array.isArray(e.questions) ? e.questions : []) {
        if (!isObj(q) || !Number.isFinite(Number(q.score))) continue;
        const name = names[q.topic] || str(q.topic, 120);
        if (!name) continue;
        const k = name.toLowerCase();
        const x = by.get(k) || {title: name, sum: 0, n: 0};
        x.sum += Number(q.score); x.n++;
        by.set(k, x);
      }
      return {
        at: Number(e.at) || 0, overall: e.overall == null ? null : Number(e.overall), english: e.english == null ? null : Number(e.english),
        fillersPerMin: isObj(e.speaking) && e.speaking.fillersPerMin != null ? Number(e.speaking.fillersPerMin) : null,
        topics: [...by.values()].map(x => ({title: x.title, score: round1(x.sum / x.n * 2)})),
      };
    });
}

/** The pieces still to build for these turns, with a title each: [{key, topic, title, word: 'part' in From my notes}] ('final' last). */
function reportPieces(plan, turns) {
  const real = (turns || []).filter(t => !t.fixed);
  return scorecardPieces(plan, real).map(p => Object.assign({}, p, RC.isPoints(plan) ? {word: 'part'} : {}, {
    title: p.key === 'final' ? 'Score, verdict and Top 3' : p.topic < 0 ? 'Introduction' : (plan.topics[p.topic] && plan.topics[p.topic].title) || 'Topic ' + (p.topic + 1),
  }));
}

/**
 * The steps shown while the scorecard is built (board States, "Building the scorecard"):
 * [{state: 'done'|'doing'|'todo'|'failed', text, score?}]. The figures are always done (no AI).
 * Topics not started yet are folded into one line ("Topics 3 to 5"). From my notes has parts, often many, so the finished
 * ones but the last 3 are folded too ("Parts 1 to 9 of 14").
 * parts: the finished pieces by key.
 */
function reportSteps(pieces, parts, doing, failed) {
  parts = parts || {};
  const topics = pieces.filter(p => p.key !== 'final'), n = topics.length;
  const one = topics.some(p => p.word === 'part') ? 'Part' : 'Topic';
  const ready = one === 'Part' ? topics.findIndex(p => !parts[p.key]) : 0, fold = (ready < 0 ? n : ready) - 3;   // finished in a row, from the first
  const out = [{state: 'done', text: 'Your figures: talk time, pauses, filler words', note: 'no AI'}];
  let todoFrom = -1, todoTo = -1;
  const flush = () => {
    if (todoFrom < 0) return;
    out.push({state: 'todo', text: todoFrom === todoTo ? one + ' ' + (todoFrom + 1) + ' of ' + n + ' · ' + topics[todoFrom].title : one + 's ' + (todoFrom + 1) + ' to ' + (todoTo + 1)});
    todoFrom = todoTo = -1;
  };
  topics.forEach((p, i) => {
    if (fold > 1 && i < fold) { if (!i) out.push({state: 'done', text: 'Parts 1 to ' + fold + ' of ' + n}); return; }
    const label = one + ' ' + (i + 1) + ' of ' + n + ' · ' + p.title;
    const part = parts[p.key];
    if (part) { flush(); out.push({state: 'done', text: label, score: part.score}); return; }
    if (p.key === doing) { flush(); out.push({state: failed ? 'failed' : 'doing', text: (failed ? 'Not scored yet: ' : 'Scoring ') + label.charAt(0).toLowerCase() + label.slice(1)}); return; }
    if (todoFrom < 0) todoFrom = i;
    todoTo = i;
  });
  flush();
  const fin = doing === 'final';
  out.push({state: parts.final ? 'done' : fin ? (failed ? 'failed' : 'doing') : 'todo', text: fin && !parts.final ? (failed ? 'Not done yet: score, verdict and Top 3' : 'Putting it together: score, verdict and Top 3') : 'Score, verdict, Top 3 and "Since last time"'});
  return out;
}

/** The user's own questions at the end ("Do you have any questions for me?", SCORE-16). */
const ownQuestions = turns => (turns || []).filter(t => !t.fixed && t.who === 'me' && t.phase === 'questions' && t.via !== 'skip' && str(t.text, 10));

/** The interview's length for the scorecard: the timer's minutes (INT-34), at least 1. */
const reportMinutes = activeMs => Math.max(1, Math.round((Number(activeMs) || 0) / 60000));

/** The figures shown at once while the scorecard is built (SCORE-05, no AI): [{label, value, note}]. */
function reportFigures(st) {
  if (!isObj(st)) return [];
  const real = Math.max(0, (st.answers || 0) - (st.skipped || 0));
  const talk = Math.round((st.avgSecs || 0) * real / 60);
  const out = [
    {label: 'Answers', value: String(st.answers || 0), note: st.skipped ? st.skipped + ' skipped' : 'none skipped'},
    {label: 'Talk time', value: (talk < 1 && real ? '<1' : String(talk)) + ' min', note: 'about ' + (st.avgSecs || 0) + ' s and ' + (st.avgWords || 0) + ' words an answer'},
    {label: 'Filler words', value: String(st.fillersPerMin || 0) + ' / min', note: st.top && st.top.length ? 'most: ' + st.top.map(x => '"' + x[0] + '" ×' + x[1]).join(', ') : st.fillers ? st.fillers + ' in all' : 'none heard'},
  ];
  if (st.voicePct > 0) out.push({label: 'Spoken', value: st.voicePct + '%', note: [st.wpm ? st.wpm + ' words per min' : ''].filter(Boolean).join(', ') || 'of your answers'});
  else out.push({label: 'Spoken', value: 'Typed', note: 'every answer was typed'});
  // SCORE-05: pauses are only measured for spoken answers.
  if (st.pauseBeforeSecs != null) out.push({label: 'Pauses', value: st.pauseBeforeSecs + ' s', note: 'before you start answering' + (st.longPauses ? ', and ' + st.longPauses + ' long pause' + (st.longPauses === 1 ? '' : 's') + ' (2 s or more) inside answers' : ', no long pauses inside answers')});
  return out;
}

export {
  reportFigures, hasAnswers, pastFromProgress, reportPieces, reportSteps, ownQuestions, reportMinutes,
};
