// Prepare: weak-topic lists, the length estimate and "why Start is off" (SETUP-14, SETUP-16). Pure, no AI.
import * as RC from '../../logic.js';

const {str, num} = RC;

const WEAK_BELOW = 5;       // PROG-05: under 5 is weak
const WEAK_MAX = 5;         // at most 5 weak topics in the settings
const RATING_DECAY = 0.85;  // each newer interview counts 1/0.85 more than the one before (PROG-04)

const topicKey = (subject, topic) => (String(subject || '') + '\u0000' + String(topic || '')).toLowerCase();

/**
 * Rating 0–10 per tested topic from GET /api/progress (PROG-04): the average question score (0–5) times 2,
 * newer interviews weigh more. Weakest first. Merged topics are left out.
 * → [{id, subject, topic, rating, n, last, label: 'weak'|'okay'|'strong', little}]
 */
function topicRatings(progress) {
  const topics = new Map(((progress && progress.topics) || []).filter(t => !t.mergedInto).map(t => [t.id, t]));
  const entries = (progress && progress.entries) || [];
  const acc = new Map();
  entries.forEach((e, i) => {
    const w = Math.pow(RATING_DECAY, entries.length - 1 - i);
    for (const q of e.questions || []) {
      const t = topics.get(q.topic);
      if (!t || typeof q.score !== 'number') continue;
      const a = acc.get(t.id) || {id: t.id, subject: t.subject || q.subject || '', topic: t.name, sum: 0, w: 0, n: 0, last: 0};
      a.sum += w * q.score; a.w += w; a.n++; a.last = Math.max(a.last, e.at || 0);
      acc.set(t.id, a);
    }
  });
  return Array.from(acc.values()).map(a => {
    const rating = Math.round(a.sum / a.w * 20) / 10;
    return {id: a.id, subject: a.subject, topic: a.topic, rating, n: a.n, last: a.last, little: a.n < 3,
      label: rating < WEAK_BELOW ? 'weak' : rating >= 8 ? 'strong' : 'okay'};
  }).sort((a, b) => a.rating - b.rating || b.n - a.n);
}

/**
 * The two lists of the weak-topic window (SETUP-16): the weakest of the Subjects list first (rating under 5),
 * then the topics weak in the last few scorecards that are not already in the first list.
 * → {weakest: [{subject, topic, rating, n}], recent: [{subject, topic, score10, at}]}
 */
function weakCandidates(progress, {recentEntries = 5, limit = 12} = {}) {
  const weakest = topicRatings(progress).filter(t => t.label === 'weak').slice(0, limit);
  const have = new Set(weakest.map(t => topicKey(t.subject, t.topic)));
  const topics = new Map(((progress && progress.topics) || []).map(t => [t.id, t]));
  const recent = new Map();
  for (const e of ((progress && progress.entries) || []).slice(-recentEntries).reverse()) {   // newest first
    for (const q of e.questions || []) {
      const t = topics.get(q.topic);
      if (!t || t.mergedInto || typeof q.score !== 'number' || q.score >= 3) continue;
      const k = topicKey(t.subject, t.name);
      if (have.has(k) || recent.has(k)) continue;
      recent.set(k, {subject: t.subject || q.subject || '', topic: t.name, score10: q.score * 2, at: e.at});
    }
  }
  return {weakest, recent: Array.from(recent.values()).slice(0, limit)};
}

/** The line in the weak-topics box that says where the topics came from. `when` is a date text for a scorecard. */
function weakFromText(weak, when) {
  if (!weak || !weak.topics.length) return 'None';
  if (weak.from === 'scorecard') return when ? 'Weak topics of your interview of ' + when : 'Weak topics of one of your interviews';
  if (weak.from === 'home') return 'Weakest in your subjects';
  return 'Chosen here';
}

const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

/**
 * The text under Length (SETUP-14), or ''. ctx: {topics: topics in the ticked notes (sections ÷ 3), weak: number of weak topics}.
 */
function lengthEstimate(s, ctx) {
  const mins = s.untilDone ? null : Math.round(num(s.mins, 10, 240) || 20);
  const ask = s.ask, nT = ctx.topics || 0, nW = ctx.weak || 0;
  if (s.type !== 'notes') {
    if (s.round === 'coding') return 'One problem, sized to the length: ' + (mins <= 30 ? 'easy' : mins <= 60 ? 'medium' : 'medium or hard');
    return '';
  }
  if (ask === 'notes') return s.untilDone ? 'About ' + Math.max(10, nT * 4) + ' minutes (' + plural(nT, 'topic') + ')' : '';
  if (!nW) return '';
  if (ask === 'weak') return s.untilDone ? 'About ' + (nW * 6 + 5) + ' minutes (' + plural(nW, 'weak topic') + ')' : 'All ' + mins + ' minutes on ' + plural(nW, 'weak topic');
  return s.untilDone ? 'About ' + (nW * 6 + 5 + nT * 4) + ' minutes (' + plural(nW, 'weak topic') + ' first, then ' + plural(nT, 'topic') + ' from notes)'
    : 'Weak topics first, then your notes, in ' + mins + ' minutes';
}

/**
 * Why Start is off, or '' (docs/product/04-interview-setup.md). ctx: {sections: sections of the ticked notes, reading: notes still being read,
 * hasResume, useResume, weak: number of weak topics}.
 */
function startReason(s, ctx) {
  if (s.type === 'notes') {
    const needWeak = s.ask !== 'notes', needNotes = s.ask !== 'weak';
    if (needWeak && !ctx.weak) return 'Choose at least one weak topic.';
    if (needNotes && !ctx.sections) return 'Tick at least one note on the left.';
    if (needNotes && ctx.reading) return 'Wait until your notes are read.';
    if (needNotes && s.untilDone && ctx.sections > 240 * 3 / 4) return 'That is more than 240 minutes. Tick fewer notes.';
    return '';
  }
  if (!str(s.role, 80)) return 'Write the role you are preparing for.';
  if ((s.round === 'hr' || s.round === 'managerial') && !(ctx.hasResume && ctx.useResume)) return 'HR and Managerial rounds need your resume.';
  return '';
}

/** The Start button's text and the line beside it. */
function startLabels(s, ctx) {
  const lenText = s.untilDone && s.type === 'notes' ? 'until all topics are done' : s.mins + ' min';
  if (s.type !== 'notes') {
    const ROUND = {screening: 'Screening', technical: 'Technical', coding: 'Coding', design: 'System design', hr: 'HR', managerial: 'Managerial', mixed: 'Mixed'};
    const EXP = {fresher: 'Fresher', junior: '1–3 years', mid: '3–5 years', senior: '5+ years'};
    return {text: 'Start ' + ROUND[s.round] + ' interview',
      note: [s.role, EXP[s.exp], lenText, ctx.hasResume && ctx.useResume ? 'with your resume' : 'no resume'].join(' · ')};
  }
  const fromNotes = plural(ctx.notes, 'note') + ' · ' + plural(ctx.topics, 'topic');
  if (s.ask === 'notes') return {text: 'Start notes interview', note: 'From ' + fromNotes + ' · ' + lenText};
  if (!ctx.weak) return {text: 'Start interview', note: lenText};
  if (s.ask === 'weak') return {text: 'Start interview · ' + plural(ctx.weak, 'weak topic'), note: plural(ctx.weak, 'weak topic') + ' · ' + lenText};
  return {text: 'Start interview · ' + plural(ctx.weak, 'weak topic') + ' + notes', note: plural(ctx.weak, 'weak topic') + ', then ' + plural(ctx.topics, 'topic') + ' from notes · ' + lenText};
}

export {
  WEAK_BELOW, WEAK_MAX, RATING_DECAY, topicRatings, weakCandidates, weakFromText, lengthEstimate, startReason,
  startLabels,
};
