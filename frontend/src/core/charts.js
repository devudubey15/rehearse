// Home windows (PROG-03, PROG-04, PROG-05, PROG-07, PROG-08, PROG-09): the score chart, the speaking figures, the list of all
// interviews and the Subjects list. Pure: no DOM, no network.
import * as RC from '../logic.js';

const {round1, ROUND_LABEL, RATING_DECAY} = RC;
const arr = v => (Array.isArray(v) ? v : []);
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const fmt = v => (Math.round(v * 10) / 10).toFixed(1);
const fmt0 = v => String(Math.round(v * 10) / 10);
const shortDay = at => new Date(at).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'});
const STRONG = 8;   // PROG-05

/** "Technical · Industry interview · 30 min" (the second part says what the interview was based on). */
function interviewLine(e) {
  const round = ROUND_LABEL[e.round] || 'Interview';
  const base = e.type === 'notes' ? 'From my notes' : e.type === 'industry' ? 'Industry interview' : (e.round === 'hr' || e.round === 'managerial') ? 'Resume' : '';
  const mins = isNum(e.minutes) && e.minutes > 0 ? Math.round(e.minutes) + ' min' : '';
  if (e.type === 'notes') return {main: 'From my notes', sub: mins};
  return {main: round, sub: [base, mins].filter(Boolean).join(' · ')};
}

/** The tooltip box x and y so it stays inside the chart: above the dot, or below it near the top. */
function tipBox(x, y, w, h, bw = 196, bh = 58) {
  const bx = Math.max(0, Math.min(w - bw, x - bw / 2));
  const by = y - bh - 14 >= 0 ? y - bh - 14 : y + 16;
  return {x: round1(bx), y: round1(by), w: bw, h: bh};
}

/** Which of n labels to print on the x axis (about 10 at most, always the last). */
function labelIndexes(n, max = 10) {
  if (n <= max) return Array.from({length: n}, (_, i) => i);
  const step = Math.ceil(n / max), out = [];
  for (let i = 0; i < n; i += step) out.push(i);
  if (out[out.length - 1] !== n - 1) { if (n - 1 - out[out.length - 1] < step / 2) out.pop(); out.push(n - 1); }
  return out;
}

/**
 * The big chart of the Overall score and Speaking windows: one dot per interview (evenly spaced, oldest first), the full 0–10
 * scale and a dashed "Strong · 8" line. → {w, h, ticks, strongY, points, poly, xlabels, first, last, peak} or null with no data.
 * key: 'overall' | 'english'.
 */
function scoreChart(entries, key, {w = 900, h = 330} = {}) {
  const rows = arr(entries).filter(e => e && isNum(e[key]));
  if (!rows.length) return null;
  const left = 44, right = 816, top = 20, bottom = h - 40;
  const y = v => round1(bottom - (bottom - top) * Math.max(0, Math.min(10, v)) / 10);
  const n = rows.length, x0 = left + 14, x1 = right - 22;
  const x = i => round1(n === 1 ? (left + right) / 2 : x0 + (x1 - x0) * i / (n - 1));
  const points = rows.map((e, i) => {
    const line = interviewLine(e);
    return {i, x: x(i), y: y(e[key]), v: e[key], at: e.at, scorecard: e.scorecard, round: ROUND_LABEL[e.round] || '',
      day: shortDay(e.at), label: shortDay(e.at) + ', ' + line.main + ': ' + fmt(e[key]) + ' / 10. Open its scorecard.'};
  });
  for (const p of points) p.box = tipBox(p.x, p.y, w, h);
  return {
    w, h, left, right, top, bottom,
    ticks: [0, 2, 4, 6, 10].map(v => ({v, y: y(v)})), tickLabels: [0, 2, 4, 6, 8, 10].map(v => ({v, y: y(v)})),
    strongY: y(STRONG), points, poly: points.map(p => p.x + ',' + p.y).join(' '),
    xlabels: labelIndexes(n).map(i => ({x: points[i].x, text: points[i].day})),
    first: points[0], last: points[n - 1],
  };
}

/** The three numbers above the big chart: now, change since the first interview, how far Strong is. */
function scoreStats(entries, key) {
  const rows = arr(entries).filter(e => e && isNum(e[key]));
  if (!rows.length) return null;
  const first = rows[0], last = rows[rows.length - 1];
  const d = round1(last[key]) - round1(first[key]);
  const togo = round1(STRONG - last[key]);
  return {
    now: fmt(last[key]), nowDay: shortDay(last.at), n: rows.length, since: shortDay(first.at),
    change: rows.length < 2 ? 'First interview' : d === 0 ? '= 0' : (d > 0 ? '▲ ' : '▼ ') + fmt0(Math.abs(d)),
    changeNote: rows.length < 2 ? 'Do another to see the change' : 'Since ' + shortDay(first.at) + ' · ' + rows.length + ' interviews',
    togo: togo <= 0 ? 'Strong' : fmt0(togo) + ' to go', togoNote: togo <= 0 ? 'You are at Strong (' + STRONG + ') or above' : 'To Strong (' + STRONG + ')',
  };
}

/** The list "All interviews", newest first, each with the change from the one before it (for key). */
function interviewRows(entries, key) {
  const rows = arr(entries).filter(e => e && isNum(e[key]));
  return rows.map((e, i) => {
    const prev = i > 0 ? rows[i - 1] : null;
    const d = prev ? round1(e[key]) - round1(prev[key]) : null;
    const line = interviewLine(e), sp = e.speaking || {};
    return {
      scorecard: e.scorecard, day: shortDay(e.at), main: line.main, sub: line.sub, score: fmt(e[key]),
      delta: d === null ? '' : d === 0 ? '= 0' : (d > 0 ? '▲ ' : '▼ ') + fmt0(Math.abs(d)), dir: d === null ? '' : d > 0 ? 'up' : d < 0 ? 'down' : 'same',
      fillers: isNum(sp.fillersPerMin) ? fmt(sp.fillersPerMin) : '–', pause: isNum(sp.pauseBeforeSecs) ? fmt(sp.pauseBeforeSecs) + ' s' : '–',
      wpm: isNum(sp.wpm) ? String(Math.round(sp.wpm)) : '–',
    };
  }).reverse();
}

/** One small chart: values over time (no axes), min–max scaled with some room. */
function miniChart(values, w = 290, h = 110) {
  const vs = values.filter(isNum);
  if (vs.length < 2) return null;
  let lo = Math.min(...vs), hi = Math.max(...vs);
  if (hi - lo < 1e-9) { lo -= 0.5; hi += 0.5; }
  const px = 14, py = 22, x = i => round1(px + (w - 2 * px) * i / (vs.length - 1)), y = v => round1(py + (h - 2 * py) * (1 - (v - lo) / (hi - lo)));
  const dots = vs.map((v, i) => ({x: x(i), y: y(v)}));
  return {w, h, poly: dots.map(d => d.x + ',' + d.y).join(' '), dots, last: dots[dots.length - 1]};
}

/**
 * The small charts of the Speaking window (PROG-07): filler words, pause before answering, speed, how you explain and
 * the words that were not clear (ENG-07, only once an interview has that figure).
 * Voice-only figures are left out of an interview that has none. → [{id, title, text, hint, chart, alt}]
 */
function speakingFigures(entries) {
  const defs = [
    {id: 'fillers', title: 'Filler words', unit: ' per min', pick: e => e.speaking && e.speaking.fillersPerMin, better: 'lower', dp: 1},
    {id: 'pause', title: 'Pause before answering', unit: ' s', pick: e => e.speaking && e.speaking.pauseBeforeSecs, better: 'lower', dp: 1},
    {id: 'pauseIn', title: 'Long pauses inside an answer', unit: ' s', pick: e => e.speaking && e.speaking.pauseInsideSecs, better: 'lower', dp: 1},
    {id: 'wpm', title: 'Speed', unit: ' words per min', pick: e => e.speaking && e.speaking.wpm, better: '', dp: 0},
    {id: 'explain', title: 'How you explain', unit: ' out of 10', pick: e => e.communication, better: 'higher', dp: 1},
    // ENG-07: only with the voice and mic on local system and saved recordings, so it is left out until it has a figure
    {id: 'unclear', title: 'Words that were not clear', unit: ' words', pick: e => e.speaking && e.speaking.unclearWords, better: 'lower', dp: 0, only: true},
  ];
  return defs.filter(d => !d.only || arr(entries).some(e => isNum(d.pick(e)))).map(d => {
    const pts = arr(entries).map(e => ({at: e.at, v: d.pick(e)})).filter(p => isNum(p.v));
    const f = v => (d.dp ? fmt0(v) : String(Math.round(v)));
    const hint = d.better === 'lower' ? ' · lower is better' : d.better === 'higher' ? ' · higher is better' : '';
    if (!pts.length) return {id: d.id, title: d.title, text: d.id === 'fillers' || d.id === 'pause' || d.id === 'pauseIn' ? 'No figures yet. Answer by voice to see this.' : 'No figures yet.', hint: '', chart: null, alt: ''};
    const a = pts[0], b = pts[pts.length - 1];
    const text = pts.length > 1 ? f(a.v) + ' → ' + f(b.v) + d.unit : f(b.v) + d.unit;
    return {id: d.id, title: d.title, text, hint, chart: miniChart(pts.map(p => p.v)), from: shortDay(a.at), to: shortDay(b.at),
      alt: d.title + ', from ' + f(a.v) + ' on ' + shortDay(a.at) + ' to ' + f(b.v) + ' on ' + shortDay(b.at) + '.'};
  });
}

/**
 * Confidence estimate (PROG-08, draft): from filler words, the pause before answering and hedging words. Three small checks,
 * each worth 0, ½ or 1; Low under 0.34 of the points possible, High from 0.67. → 'Low' | 'Medium' | 'High' | ''
 */
function confidenceLevel(sp) {
  if (!sp) return '';
  let got = 0, of = 0;
  if (isNum(sp.fillersPerMin)) { of++; got += sp.fillersPerMin <= 6 ? 1 : sp.fillersPerMin <= 10 ? 0.5 : 0; }
  if (isNum(sp.pauseBeforeSecs)) { of++; got += sp.pauseBeforeSecs <= 3 ? 1 : sp.pauseBeforeSecs <= 5 ? 0.5 : 0; }
  if (isNum(sp.hedges)) { of++; got += sp.hedges <= 3 ? 1 : sp.hedges <= 6 ? 0.5 : 0; }
  if (!of) return '';
  const r = got / of;
  return r >= 0.67 ? 'High' : r >= 0.34 ? 'Medium' : 'Low';
}

/** "Confidence (estimate): Medium, up from Low on 1 Dec." → {level, text} or null. */
function confidenceLine(entries) {
  const rows = arr(entries).map(e => ({at: e.at, c: confidenceLevel(e.speaking)})).filter(r => r.c);
  if (!rows.length) return null;
  const rank = {Low: 0, Medium: 1, High: 2}, a = rows[0], b = rows[rows.length - 1];
  let tail = '.';
  if (rows.length > 1 && rank[b.c] !== rank[a.c]) tail = ', ' + (rank[b.c] > rank[a.c] ? 'up' : 'down') + ' from ' + a.c + ' on ' + shortDay(a.at) + '.';
  else if (rows.length > 1) tail = ', the same as on ' + shortDay(a.at) + '.';
  return {level: b.c, tail};
}

/* ---------- Subjects ---------- */

const statusOf = r => (r < 5 ? 'weak' : r >= 8 ? 'strong' : 'okay');
const STATUS_TEXT = {weak: 'Weak', okay: 'Okay', strong: 'Strong', none: 'Not tested'};

/**
 * The Subjects list (PROG-02, PROG-04, PROG-05) from GET /api/progress: subjects with a rating, and each subject's topics,
 * tested ones weakest first, then the ones not tested yet. Ratings are 0–10 (a question's 0–5 score × 2), newer interviews weigh
 * more. A topic's trend compares its latest interview with the rating before it.
 * → [{name, rating, hasRating, pct, tested, total, label, topics: [{id, name, subject, rating, pct, n, little, status, label, arrow, trend}]}]
 */
function subjectsModel(progress) {
  const topics = arr(progress && progress.topics).filter(t => t && !t.mergedInto);
  const entries = arr(progress && progress.entries);
  const byId = new Map(topics.map(t => [t.id, t]));
  const acc = new Map(), subAcc = new Map();
  const add = (map, key, w, score, i) => {
    const a = map.get(key) || {sum: 0, w: 0, n: 0, per: new Map()};
    a.sum += w * score; a.w += w; a.n++;
    const p = a.per.get(i) || {sum: 0, n: 0}; p.sum += score; p.n++; a.per.set(i, p);
    map.set(key, a);
  };
  entries.forEach((e, i) => {
    const w = Math.pow(RATING_DECAY, entries.length - 1 - i);
    for (const q of arr(e.questions)) {
      const t = byId.get(q.topic);
      if (!t || !isNum(q.score)) continue;
      add(acc, t.id, w, q.score, i);
      add(subAcc, t.subject || 'Other', w, q.score, i);
    }
  });
  const bySub = new Map();
  for (const t of topics) {
    const name = t.subject || 'Other';
    if (!bySub.has(name)) bySub.set(name, []);
    const a = acc.get(t.id);
    const rating = a ? Math.round(a.sum / a.w * 20) / 10 : null;
    let trend = '';
    if (a && a.per.size > 1) {
      const idx = Array.from(a.per.keys()).sort((x, y) => x - y), lastI = idx[idx.length - 1];
      let sum = 0, w = 0;
      for (const i of idx.slice(0, -1)) { const p = a.per.get(i), ww = Math.pow(RATING_DECAY, entries.length - 1 - i); sum += ww * p.sum / p.n; w += ww; }
      const was = sum / w * 2, lp = a.per.get(lastI), now = lp.sum / lp.n * 2;
      trend = now - was >= 0.5 ? 'up' : now - was <= -0.5 ? 'down' : 'same';
    }
    const status = a ? statusOf(rating) : 'none';
    bySub.get(name).push({id: t.id, name: t.name, subject: name, rating, pct: rating === null ? 0 : Math.round(rating * 10), n: a ? a.n : 0, little: !!a && a.n < 3,
      status, label: STATUS_TEXT[status], arrow: trend === 'up' ? '▲' : trend === 'down' ? '▼' : trend === 'same' ? '=' : '', trend});
  }
  const subjects = [];
  for (const [name, list] of bySub) {
    list.sort((a, b) => (a.rating === null) - (b.rating === null) || (a.rating ?? 0) - (b.rating ?? 0) || a.name.localeCompare(b.name));
    const sa = subAcc.get(name), rating = sa ? Math.round(sa.sum / sa.w * 20) / 10 : null;
    const tested = list.filter(t => t.rating !== null).length;
    subjects.push({name, rating, hasRating: rating !== null, pct: rating === null ? 0 : Math.round(rating * 10), rText: rating === null ? '–' : fmt(rating),
      tested, total: list.length, label: tested + ' of ' + list.length + ' tested', topics: list});
  }
  // The weakest subject first, subjects not tested at the end (PROG-05).
  subjects.sort((a, b) => (a.rating === null) - (b.rating === null) || (a.rating ?? 0) - (b.rating ?? 0) || a.name.localeCompare(b.name));
  return subjects;
}

export {
  STRONG, interviewLine, tipBox, labelIndexes, scoreChart, scoreStats, interviewRows, miniChart,
  speakingFigures, confidenceLevel, confidenceLine, subjectsModel, STATUS_TEXT,
};
