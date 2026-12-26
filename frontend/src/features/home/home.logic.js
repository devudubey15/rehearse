// Home's pure parts (DAILY-01, DAILY-03, DAILY-14, DAILY-10, PROG-01, PROG-04, PROG-07): the score tiles, the month calendar,
// the streak week, the revision card, today's focus and Topics covered. No DOM, no network, `now` is passed in.
import * as RC from '../../logic.js';

const {str, round1} = RC;
const arr = v => (Array.isArray(v) ? v : []);   // a list from the server, or []
const nn = v => (Number.isFinite(+v) ? +v : 0);

const pad2 = n => String(n).padStart(2, '0');
const dayKeyOf = d => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
const keyOfAt = at => dayKeyOf(new Date(at));
const parseKey = k => { const [y, m, d] = String(k).split('-').map(Number); return new Date(y, m - 1, d); };
const dayStart = k => parseKey(k).getTime();
const shortDay = at => new Date(at).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'});
const fmtScore = v => Number.isFinite(+v) && v !== null ? String(round1(+v)) : '–';
const plur = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The greeting line on top of Home (APP-06). */
function greetingFor(hour) {
  return hour < 12 ? 'Good morning.' : hour < 17 ? 'Good afternoon.' : 'Good evening.';
}

/**
 * One top tile (PROG-01, PROG-07): the latest value, the change since the first interview, and a sparkline.
 * key: 'overall' (0–10) or 'english' (0–10). Entries are oldest first, as GET /api/progress sends them.
 * → {has, value, text, dir: 'up'|'down'|'same'|'', trend, points: [{scorecard, at, v}], first: {v, at}|null, n}
 */
function scoreTile(entries, key) {
  const pts = arr(entries).filter(e => e && typeof e[key] === 'number').map(e => ({scorecard: e.scorecard, at: e.at, v: e[key]}));
  if (!pts.length) return {has: false, value: null, text: '—', dir: '', trend: 'After your first interview', points: [], first: null, n: 0};
  const last = pts[pts.length - 1], first = pts[0];
  let dir = 'same', trend = 'Your first one';
  if (pts.length > 1) {
    const d = round1(last.v) - round1(first.v);
    dir = d > 0 ? 'up' : d < 0 ? 'down' : 'same';
    trend = (dir === 'up' ? '▲ from ' : dir === 'down' ? '▼ from ' : '= same as ') + fmtScore(first.v) + ' on ' + shortDay(first.at);
  }
  return {has: true, value: last.v, text: fmtScore(last.v), dir, trend, points: pts, first, n: pts.length};
}

/**
 * Sparkline geometry in a w×h box: x spreads evenly, y from 0–10 (clamped to the data range with a little room so a flat
 * line is still drawn). → {points: "x,y x,y …", dots: [{x, y}], last: {x, y}}
 */
function sparkline(values, w = 360, h = 76, padX = 8, padY = 10) {
  const vs = arr(values).map(Number).filter(Number.isFinite);
  if (!vs.length) return {points: '', dots: [], last: null};
  let lo = Math.min(...vs), hi = Math.max(...vs);
  if (hi - lo < 1) { const mid = (hi + lo) / 2; lo = mid - 0.5; hi = mid + 0.5; }
  const x = i => vs.length === 1 ? w / 2 : padX + (w - 2 * padX) * i / (vs.length - 1);
  const y = v => padY + (h - 2 * padY) * (1 - (v - lo) / (hi - lo));
  const dots = vs.map((v, i) => ({x: round1(x(i)), y: round1(y(v))}));
  return {points: dots.map(d => d.x + ',' + d.y).join(' '), dots, last: dots[dots.length - 1]};
}

/** The title of a month: "December 2026". */
const monthTitle = (year, month) => MONTHS[month] + ' ' + year;
/** The month before/after (month is 0–11). */
const shiftMonth = (year, month, by) => { const d = new Date(year, month + by, 1); return {year: d.getFullYear(), month: d.getMonth()}; };

/** The first and last day of a month as GET /api/calendar's from and to. */
function monthRange(year, month) {
  return {from: dayKeyOf(new Date(year, month, 1)), to: dayKeyOf(new Date(year, month + 1, 0))};
}

/** What counts as practised on a day (DAILY-14). */
const practised = d => !!d && (d.interviews > 0 || d.fix === true || d.revision > 0 || d.explain === true || nn(d.study) >= (RC.STUDY_DAY_MIN || 30));

/**
 * The month grid, Monday first. cal: GET /api/calendar's `days`; entries: GET /api/progress `entries` (to link a day's
 * newest scorecard); todayKey: "YYYY-MM-DD".
 * → {title, cells: [{n, cls, href?, tip, label}], figures: [{value, label}], hasToday}
 * cls: '' (a day without practice) | 'on' (interview) | 'fx' (practice without an interview) | 'td' (today) | 'fu' (future)
 */
function monthGrid({year, month, days, entries, todayKey}) {
  const first = new Date(year, month, 1), count = new Date(year, month + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const byDay = new Map();
  for (const e of arr(entries)) byDay.set(keyOfAt(e.at), e);   // oldest first, so the newest of a day wins
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push({n: '', cls: '', tip: '', label: ''});
  let practisedDays = 0, run = 0, longest = 0, shown = 0;
  for (let d = 1; d <= count; d++) {
    const key = year + '-' + pad2(month + 1) + '-' + pad2(d);
    const col = (lead + d - 1) % 7;
    const side = col <= 1 ? ' tipl' : col >= 5 ? ' tipr' : '';
    const day = days && days[key], future = key > todayKey, isToday = key === todayKey;
    const entry = byDay.get(key), date = shortDay(parseKey(key).getTime());
    let cls = '', tip = '', label = date, href = null;
    if (!future) shown++;
    if (practised(day) || entry) {
      practisedDays++; run++; longest = Math.max(longest, run);
      if (entry) {
        const sc = fmtScore(entry.overall);
        cls = 'on'; href = '#/reports/' + encodeURIComponent(entry.scorecard);
        const studied = day && nn(day.study) > 0 ? ' · ' + studiedText(day.study) : '';
        tip = (isToday ? 'Today' : date) + ' · ' + (RC.ROUND_LABEL[entry.round] || 'Interview') + ' · ' + sc + studied;
        label = (isToday ? 'Today, ' : '') + date + ': interview, ' + sc + (studied ? ', ' + studiedText(day.study) : '') + '. Open the scorecard.';
      } else {
        cls = 'fx';
        const bits = [];
        if (day.fix) bits.push('fixed mistakes'); if (day.revision > 0) bits.push('revision'); if (day.explain) bits.push('explain practice');
        if (nn(day.study) > 0) bits.push(studiedText(day.study));
        tip = (isToday ? 'Today' : date) + ' · ' + bits.join(', ');
        label = date + ': ' + bits.join(', ') + '.';
      }
    } else {
      run = 0;
      if (future) cls = 'fu';
      else if (isToday) tip = 'Today';
    }
    if (isToday) cls = 'td' + (entry ? ' on' : '');
    cells.push({n: d, cls: cls + side, href, tip, label, key});
  }
  const mins = arr(entries).filter(e => keyOfAt(e.at).startsWith(year + '-' + pad2(month + 1))).reduce((s, e) => s + nn(e.minutes), 0);
  const nIv = arr(entries).filter(e => keyOfAt(e.at).startsWith(year + '-' + pad2(month + 1))).length;
  const figures = [
    {value: practisedDays + ' of ' + shown, label: shown === 1 ? 'day practised' : 'days practised'},
    {value: plur(longest, 'day'), label: 'longest streak'},
    {value: String(nIv), label: nIv === 1 ? 'interview' : 'interviews'},
    {value: hoursText(mins), label: 'in interviews'},
  ];
  return {title: monthTitle(year, month), cells, figures, hasToday: todayKey.startsWith(year + '-' + pad2(month + 1))};
}

/** "3 h 40 m studied" (STUDY-15). */
function studiedText(min) {
  const m = Math.round(nn(min));
  return (m >= 60 ? Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' m' : '') : m + ' min') + ' studied';
}

/** "8 h 1 min", "35 min", "0 min". */
function hoursText(mins) {
  const m = Math.round(mins);
  return m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m + ' min';
}

/**
 * The seven days of this week for the Streak tile, Monday first. thisWeek: the practised days from GET /api/calendar.
 * → [{letter, key, cls: 'on'|'td'|'' , future}]
 */
function weekRow(thisWeek, todayKey) {
  const t = parseKey(todayKey), mon = new Date(t.getFullYear(), t.getMonth(), t.getDate() - ((t.getDay() + 6) % 7));
  const set = new Set(arr(thisWeek));
  return 'MTWTFSS'.split('').map((letter, i) => {
    const key = dayKeyOf(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i));
    const on = set.has(key);
    return {letter, key, on, today: key === todayKey, future: key > todayKey};
  });
}

/** "6 of 7 days this week" counts up to today ("3 of 3 days so far this week" would be noise). */
function weekLine(week) {
  const passed = week.filter(d => !d.future).length;
  return week.filter(d => d.on).length + ' of ' + passed + (passed === 7 ? ' days' : ' days so far') + ' this week';
}

/** The streak tile's headline. */
function streakLine(n) {
  return n > 0 ? {value: String(n), unit: n === 1 ? ' day in a row' : ' days in a row', note: ''} : {value: '0', unit: ' days', note: 'Practise today to start one'};
}

/**
 * The three counts and "Due today" rows of the revision card (DAILY-01, DAILY-10).
 * items: GET /api/revision?view=due → items. Shows at most `limit`. → {rows, more}
 */
function dueRows(items, limit = 4) {
  const list = arr(items);
  return {
    rows: list.slice(0, limit).map(it => ({id: it.id, subject: str(it.subject, 40) || 'General', question: str(it.question, 300), step: Math.max(0, Math.min(3, nn(it.step) | 0))})),
    more: Math.max(0, list.length - limit),
  };
}

/** A day of the revision path as text: "Today", "Tomorrow" or "13 Dec". */
function pathDate(at, todayKey) {
  const k = typeof at === 'string' ? at : keyOfAt(at);
  if (k === todayKey) return 'Today';
  return shortDay(typeof at === 'string' ? parseKey(at).getTime() : at);
}

/**
 * One item's way through the five steps, for the little "what does due today mean" window (DAILY-10).
 * → [{top, sub, state: 'done'|'now'|'later', date}] for Added, Try 1, Try 2, Try 3, Learned ✓
 */
function revisionPath(item, todayKey) {
  const good = arr(item && item.attempts).filter(a => a && a.counts && a.result && a.result.score >= 4);
  const step = item ? Math.max(0, Math.min(3, item.step | 0)) : 0;
  const learned = item && item.status === 'learned';
  const names = [['Added', 'after an interview'], ['Try 1', '1 day later'], ['Try 2', '3 days later'], ['Try 3', '7 days later'], ['Learned ✓', 'stays in the list']];
  return names.map(([top, sub], i) => {
    let state = 'later', date = '';
    if (i === 0) { state = 'done'; date = item && item.addedAt ? pathDate(item.addedAt, todayKey) : ''; }
    else if (i <= 3) {
      if (i <= step || learned) { state = 'done'; date = good[i - 1] ? pathDate(good[i - 1].at, todayKey) + ' ✓' : ''; }
      else if (i === step + 1) { state = 'now'; date = item && item.due ? pathDate(item.due, todayKey) : ''; }
    } else if (learned) { state = 'now'; date = good[2] ? pathDate(good[2].at, todayKey) : ''; }
    return {top, sub, state, date};
  });
}

/** The three explanations behind the (i) buttons of the revision card. */
const REVISION_INFO = {
  due: {title: 'due today', lead: 'Questions you got wrong before, whose next try is today. Answer them in the revision session, below.'},
  pend: {title: 'pending', lead: 'Still being learned, but their next try is on a later day. Nothing to do today: each one comes back on its own date.'},
  learn: {title: 'learned', lead: 'Answered well 3 times in a row, after 1, 3 and 7 days. They do not come back, but they stay in the revision list under Learned.'},
};

/**
 * Today's focus (DAILY-03): one interview habit and the 2 English patterns (5 or more samples) that came up most lately. No AI.
 * entries: GET /api/progress entries; patterns: GET /api/english/patterns patterns.
 * → {habit: {id, label, line}, patterns: [{id, label, lately, clean, rule}], starter}
 */
function todaysFocus(entries, patterns) {
  const recent = arr(entries).slice(-3);
  const sum = new Map();
  for (const e of recent) for (const h of arr(e.habits)) if (h && RC.HABITS[h.id]) sum.set(h.id, (sum.get(h.id) || 0) + (h.count | 0));
  const top = Array.from(sum.entries()).sort((a, b) => b[1] - a[1])[0];
  const starter = !top;
  const id = top ? top[0] : RC.STARTER_HABIT;
  let line = 'Habit · ' + (starter ? 'a good habit to start with' : 'missed most often in your last ' + plur(recent.length, 'interview'));
  if (top) {
    const e = recent.slice().reverse().find(x => arr(x.habits).some(h => h.id === id));
    const h = e && arr(e.habits).find(h => h.id === id);
    if (h && h.of) line = 'Habit · missed in ' + h.count + ' of ' + plur(h.of, 'answer') + ' last time';
  }
  // Only real patterns (5 or more samples), never the New ones (DAILY-03, DAILY-17); by their wrong count in the last 3 sessions.
  const active = arr(patterns).filter(p => p && p.status === 'active' && p.level === 'pattern').map(p => {
    const hits = arr(p.chart).slice(-3).reduce((s, x) => s + (x | 0), 0);
    return {id: p.id, label: str(p.label, 80) || p.id, rule: str(p.rule, 200), hits, lastHitAt: p.lastHitAt || 0};
  }).sort((a, b) => b.hits - a.hits || b.lastHitAt - a.lastHitAt).slice(0, 2);
  return {
    habit: {id, label: RC.HABITS[id].label, line},
    patterns: active.map(p => ({id: p.id, label: p.label, rule: p.rule,
      lately: p.hits > 0 ? 'Came up ' + plur(p.hits, 'time') + ' lately' : 'Not seen in the last checks'})),
    starter,
  };
}

/** "Yesterday: 2.7 → 4.0 out of 5 after the fix." from GET /api/explain days (newest first), or null. */
function lastPractice(days, todayKey) {
  const d = arr(days).find(x => x && x.status === 'done' && arr(x.scores).some(s => typeof s[0] === 'number'));
  if (!d) return null;
  const firsts = d.scores.map(s => s[0]).filter(v => typeof v === 'number');
  const seconds = d.scores.map(s => s[1]).filter(v => typeof v === 'number');
  const avg = a => a.reduce((s, v) => s + v, 0) / a.length;
  const yesterday = dayKeyOf(new Date(parseKey(todayKey).getTime() - 86400000));
  const when = d.date === todayKey ? 'Today' : d.date === yesterday ? 'Yesterday' : shortDay(parseKey(d.date).getTime());
  const a = avg(firsts).toFixed(1), b = seconds.length ? avg(seconds).toFixed(1) : null;
  return {date: d.date, when, first: a, second: b, last: b || a};
}

/**
 * Topics covered (PROG-04, PROG-05): topics with at least one question, per subject.
 * progress: GET /api/progress. → {tested, total, interviews, since, subjects: [{name, tested, total, short, title}]}
 */
function topicsCovered(progress) {
  const topics = arr(progress && progress.topics).filter(t => t && !t.mergedInto);
  const entries = arr(progress && progress.entries);
  const askedIds = new Set();
  for (const e of entries) for (const q of arr(e.questions)) if (q.topic && typeof q.score === 'number') askedIds.add(q.topic);
  const by = new Map();
  for (const t of topics) {
    const name = str(t.subject, 60) || 'Other';
    const g = by.get(name) || {name, tested: 0, total: 0};
    g.total++; if (askedIds.has(t.id)) g.tested++;
    by.set(name, g);
  }
  const subjects = Array.from(by.values()).filter(g => g.tested > 0 || g.total > 0).sort((a, b) => b.tested - a.tested || a.name.localeCompare(b.name))
    .map(g => ({...g, short: g.name.length > 14 ? g.name.slice(0, 13).trimEnd() + '…' : g.name,
      title: g.name + ': ' + plur(g.tested, 'topic') + ' tested' + (g.total > g.tested ? ', ' + (g.total - g.tested) + ' not tested' : '')}));
  const tested = subjects.reduce((s, g) => s + g.tested, 0);
  return {tested, total: subjects.reduce((s, g) => s + g.total, 0), interviews: entries.length, since: entries.length ? shortDay(entries[0].at) : '', subjects};
}

/** Is this the empty Home (no scorecard yet, PROG-01)? */
const isEmptyHome = progress => !arr(progress && progress.entries).length;

/** The phrases the empty Explain better card shows before the first scorecard (DAILY-03). */
const STARTER_PHRASES = ['“Let me think about that for a second.”', '“In simple terms, …”', '“The short answer is …”'];

export {
  greetingFor, scoreTile, sparkline, monthTitle, shiftMonth, monthRange, monthGrid, hoursText, weekRow,
  weekLine, streakLine, dueRows, practised as practisedDay, dayStart, revisionPath, REVISION_INFO, todaysFocus,
  lastPractice, topicsCovered, isEmptyHome, STARTER_PHRASES, dayKeyOf, keyOfAt, fmtScore,
};
