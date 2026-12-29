// Fills the scratch test server with realistic sample data through the API (no AI, no real data).
//   ~/rehearse-front-night/serve.sh start --fresh && node frontend/tests/e2e/seed.mjs
// Options: --url http://127.0.0.1:42017/   --token <t> (default: read from the page)   --data-dir <scratch data folder>
// The API has no way to make days in the past, so the calendar and due dates are set by editing the scratch
// data folder directly (only with --data-dir, default: the night server's folder). Refuses any other folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const arg = (name, def) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : def; };
const URL_ = arg('url', 'http://127.0.0.1:42017/').replace(/\/?$/, '/');
const SCRATCH = path.join(os.homedir(), 'rehearse-front-night/scratch');
const DATA = arg('data-dir', path.join(SCRATCH, 'server/data/rehearse/data'));
if (!path.resolve(DATA).startsWith(SCRATCH + path.sep)) { console.error('seed: --data-dir must be inside ' + SCRATCH); process.exit(2); }

const DAY = 86400000;
const now = Date.now();
const dayOf = ms => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const today = dayOf(now);
const daysAgo = n => dayOf(now - n * DAY);

let TOKEN = arg('token', '');
if (!TOKEN) TOKEN = (await (await fetch(URL_)).text()).match(/name="mi-token" content="([^"]*)"/)?.[1] || '';
if (!TOKEN) { console.error('seed: no token (is the server running?)'); process.exit(1); }
const WIN = 'seed-' + Math.random().toString(36).slice(2, 14).padEnd(12, '0');

async function call(method, p, body, okStatuses = []) {
  const res = await fetch(URL_ + 'api' + p, {
    method, headers: {'X-MI-Token': TOKEN, 'X-MI-Window': WIN, 'Content-Type': 'application/json'},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok && !okStatuses.includes(res.status)) throw new Error(`${method} ${p} -> ${res.status} ${text.slice(0, 300)}`);
  return json;
}
await call('POST', '/window', {takeOver: true});

// ---------- files in the scratch folder (calendar days, due dates) ----------
const fileOf = rel => path.join(DATA, rel);
const readJson = rel => JSON.parse(fs.readFileSync(fileOf(rel), 'utf8'));
const writeJson = (rel, o) => { fs.mkdirSync(path.dirname(fileOf(rel)), {recursive: true}); fs.writeFileSync(fileOf(rel), JSON.stringify(o)); };
function setActivity(day, patch) {
  let a = {v: 2, day, interviews: [], fix: [], revision: 0, explain: false};
  try { a = {...a, ...readJson(`activity/${day}.json`)}; } catch (e) { /* new day */ }
  writeJson(`activity/${day}.json`, {...a, ...patch});
}
function setDue(id, day) { const it = readJson(`revision/${id}.json`); it.due = day; writeJson(`revision/${id}.json`, it); }

// ---------- settings ----------
await call('PUT', '/settings', {
  type: 'industry', role: 'Java Developer', exp: 'fresher', round: 'technical', style: 'auto', mins: 20, untilDone: false, handsOn: true,
  company: '', lang: 'en', intro: true, practice: false, speed: 'fast', voiceOn: true, voice: '', rate: 1.0, micOnDevice: false, ask: 'notes', weak: null,
});
await call('PATCH', '/app-state', {firstRunDone: true, micNoticeShown: true, lastType: 'industry', autoStyle: 'friendly'});

// ---------- notes ----------
const sec = (title, level, parent, text) => ({title, level, parent, pages: null, text});
const NOTES = [
  {name: 'Java core notes.md', type: 'md', folder: null, sections: [
    sec('Collections', 1, null, ''),
    sec('Collections › HashMap', 2, 0, 'A HashMap stores key-value pairs in an array of buckets. The bucket is chosen from the hash of the key. Two keys with the same bucket form a linked list, and a long list becomes a tree. HashMap is not synchronized and allows one null key.'),
    sec('Collections › ArrayList vs LinkedList', 2, 0, 'ArrayList is backed by an array: fast random access, slow insert in the middle. LinkedList has nodes: fast insert at a known node, slow access by index.'),
    sec('OOP', 1, null, ''),
    sec('OOP › Polymorphism', 2, 3, 'Compile-time polymorphism is method overloading. Run-time polymorphism is method overriding: the JVM picks the method from the real object type at run time.'),
    sec('OOP › Abstract class vs interface', 2, 3, 'An interface lists what a class can do. An abstract class can also keep state and partly written methods. A class can implement many interfaces but extend one class.'),
    sec('Multithreading', 1, null, ''),
    sec('Multithreading › synchronized and volatile', 2, 6, 'synchronized gives one thread at a time on a lock. volatile makes a variable visible to all threads but does not make i++ atomic.'),
  ]},
  {name: 'SQL revision.md', type: 'md', folder: null, sections: [
    sec('Joins', 1, null, 'INNER JOIN keeps matching rows. LEFT JOIN keeps every left row and fills NULL when nothing matches.'),
    sec('Indexes', 1, null, 'An index is usually a B+ tree. It makes reads on the indexed column fast, but every insert and update must also change the index, so writes get slower.'),
    sec('Group by and having', 1, null, 'WHERE filters rows before grouping; HAVING filters groups after the aggregate is computed.'),
    sec('Transactions', 1, null, 'A transaction is all-or-nothing (atomic). Isolation levels trade speed for protection from dirty, non-repeatable and phantom reads.'),
  ]},
  {name: 'DSA quick sheet.txt', type: 'txt', folder: null, sections: [
    sec('Arrays and hashing', 1, null, 'Use a hash map to find a pair with a given sum in one pass: store each number seen, look for target minus current.'),
    sec('Two pointers', 1, null, 'On a sorted array, move a left and a right pointer towards each other; it gives O(n) for pair problems.'),
    sec('Binary search', 1, null, 'Halve the range each step. Watch the loop condition and the mid calculation: left + (right - left) / 2.'),
  ]},
  {name: 'System design basics.md', type: 'md', folder: 'design', sections: [
    sec('Caching', 1, null, 'A cache keeps hot data close. Decide what to evict (LRU), when to expire (TTL), and what happens when the cache and the database disagree.'),
    sec('Load balancing', 1, null, 'A load balancer spreads requests over servers: round robin, least connections, or by hash of the user for sticky sessions.'),
    sec('Message queues', 1, null, 'A queue lets a slow job run later. The producer does not wait; consumers can be added when the queue grows.'),
  ]},
];
const noteIds = [], sectionIds = {};
for (const n of NOTES) {
  const body = {name: n.name, type: n.type, source: (n.folder ? n.folder + '/' : '') + n.name, folder: n.folder, size: JSON.stringify(n.sections).length, pages: null, readByAI: false, skipped: null, use: true, sections: n.sections};
  const s = await call('POST', '/notes', body);
  noteIds.push(s.id);
  const list = await call('GET', `/notes/${s.id}/sections`);
  sectionIds[s.id] = (list.sections || list).map(x => ({id: x.id, title: x.title}));
}
// the resume: a PDF with a few sections
await call('PUT', '/resume', {
  name: 'Resume.pdf', type: 'pdf', source: 'Resume.pdf', folder: null, size: 90210, pages: 1, readByAI: false, skipped: null, use: true,
  sections: [
    {title: 'Summary', level: 1, parent: null, pages: [1, 1], text: 'Final-year computer science student. Built a chat app in React and Node. Interested in backend work.'},
    {title: 'Projects › Campus chat app', level: 2, parent: 0, pages: [1, 1], text: 'Real-time chat for 400 students with Node.js, WebSocket and MongoDB. I wrote the login and the message storage.'},
    {title: 'Projects › Library manager', level: 2, parent: 0, pages: [1, 1], text: 'Java Swing app with SQLite for a school library. Added search and fine calculation.'},
    {title: 'Skills', level: 1, parent: null, pages: [1, 1], text: 'Java, SQL, JavaScript, Git. Basic Spring Boot.'},
  ],
});
const secId = (noteIdx, title) => sectionIds[noteIds[noteIdx]].find(x => x.title === title)?.id;

// ---------- topics (also shown as "not tested") ----------
await call('POST', '/topics', {topics: [
  {name: 'Garbage collection', subject: 'Java', sections: []}, {name: 'Streams', subject: 'Java', sections: []},
  {name: 'Window functions', subject: 'SQL', sections: []}, {name: 'Rate limiting', subject: 'System design', sections: []},
]});

// ---------- scorecards ----------
// [subject, topic, question, keyPoints, section title (note index, title) | null]
const Q = {
  hashmap: ['Java', 'HashMap', 'How does a HashMap work inside, and what happens when two keys land in the same bucket?', ['array of buckets', 'hash and equals', 'linked list becomes a tree'], [0, 'Collections › HashMap']],
  list: ['Java', 'Collections', 'When would you pick a LinkedList over an ArrayList?', ['access by index is slow', 'cheap insert at a known node'], [0, 'Collections › ArrayList vs LinkedList']],
  poly: ['Java', 'Polymorphism', 'Can you explain polymorphism with an example?', ['overloading is compile time', 'overriding is run time', 'dispatch by real object type'], [0, 'OOP › Polymorphism']],
  abstract: ['Java', 'Abstract class vs interface', 'What is the difference between an abstract class and an interface?', ['state', 'multiple inheritance of type'], [0, 'OOP › Abstract class vs interface']],
  volatile: ['Java', 'Multithreading', 'What does volatile do, and is i++ safe on a volatile int?', ['visibility', 'not atomic'], [0, 'Multithreading › synchronized and volatile']],
  index: ['SQL', 'Indexing', 'What is an index, and why can too many indexes hurt?', ['B+ tree', 'writes get slower'], [1, 'Indexes']],
  join: ['SQL', 'Joins', 'What is the difference between INNER JOIN and LEFT JOIN?', ['unmatched left rows', 'NULLs'], [1, 'Joins']],
  having: ['SQL', 'Group by', 'Why do we need HAVING when we already have WHERE?', ['after grouping', 'filters on aggregates'], [1, 'Group by and having']],
  tx: ['SQL', 'Transactions', 'What does ACID mean? Explain it with a bank transfer.', ['atomic', 'isolation'], [1, 'Transactions']],
  twosum: ['DSA', 'Arrays and hashing', 'How would you find two numbers in an array that add up to a target?', ['hash map', 'one pass', 'O(n)'], [2, 'Arrays and hashing']],
  bsearch: ['DSA', 'Binary search', 'What can go wrong when you write binary search?', ['mid overflow', 'loop condition'], [2, 'Binary search']],
  cache: ['System design', 'Caching', 'How would you add a cache in front of a slow database?', ['eviction', 'expiry', 'stale data'], [3, 'Caching']],
  queue: ['System design', 'Message queues', 'Why would you put a queue between two services?', ['do not wait', 'scale consumers'], [3, 'Message queues']],
  project: ['Projects', 'Campus chat app', 'Tell me about the chat app on your resume. What was your part?', ['400 students', 'login and storage'], null],
  intro: ['HR', 'Introduction', 'Tell me about yourself.', ['education', 'project', 'goal'], null],
  why: ['HR', 'Motivation', 'Why do you want to work in backend development?', ['what you enjoy', 'what you did'], null],
  weak: ['HR', 'Self-awareness', 'What is your biggest weakness?', ['real weakness', 'what you do about it'], null],
  deadline: ['HR', 'Handling pressure', 'Tell me about a time you worked to a tight deadline.', ['situation', 'action', 'result with a number'], null],
  conflict: ['HR', 'Teamwork', 'Tell me about a disagreement with a teammate and how it ended.', ['situation', 'your part', 'learning'], null],
  decision: ['Managerial', 'Decisions', 'Describe a decision you made with little information. What trade-offs did you see?', ['reasons', 'trade-offs', 'result'], null],
};
const CHECKS = (a, o, e, l, c, q = true) => ({answerFirst: a, order: o, example: e, length: l, close: c, onQuestion: q});
const BETTER = {parts: [
  {label: 'Answer', text: 'It keeps entries in an array of buckets, and the bucket comes from the key\'s hash.'},
  {label: 'Reason', text: 'So a lookup jumps to one bucket instead of scanning everything.'},
  {label: 'Example', text: 'Two keys in one bucket are kept in a list, and a long list turns into a tree.'},
  {label: 'Close', text: 'That is why lookups stay close to O(1).'},
], changes: ['Moved the answer to the first line', 'Added one example']};

// round: technical (T), hr (H), managerial (M), notes (N); daysAgo; minutes; overall; english; [question key, score]
const PLAN = [
  {d: 20, round: 'technical', type: 'industry', mins: 18, overall: 4.1, eng: 4.2, comm: 4, q: [['intro', 4], ['poly', 4], ['hashmap', 3], ['index', 3], ['twosum', 5], ['volatile', 2], ['join', 5], ['cache', 3]]},
  {d: 17, round: 'hr', type: 'industry', mins: 15, overall: 4.8, eng: 4.6, comm: 5, q: [['intro', 5], ['why', 6], ['weak', 3], ['deadline', 3], ['conflict', 5], ['project', 6]]},
  {d: 14, round: 'technical', type: 'industry', mins: 22, overall: 5.3, eng: 4.9, comm: 5, q: [['hashmap', 5], ['abstract', 6], ['list', 5], ['having', 5], ['bsearch', 4], ['tx', 6], ['queue', 4], ['index', 5]]},
  {d: 11, round: 'technical', type: 'notes', mins: 20, overall: 5.9, eng: 5.2, comm: 5, q: [['hashmap', 6], ['poly', 7], ['volatile', 4], ['join', 7], ['index', 6], ['having', 7], ['cache', 5]]},
  {d: 8, round: 'managerial', type: 'industry', mins: 24, overall: 5.5, eng: 5.4, comm: 6, q: [['intro', 6], ['decision', 5], ['conflict', 6], ['deadline', 5], ['project', 7], ['why', 6]]},
  {d: 5, round: 'technical', type: 'industry', mins: 21, overall: 6.4, eng: 5.7, comm: 6, q: [['poly', 7], ['hashmap', 6], ['volatile', 5], ['index', 7], ['twosum', 8], ['tx', 7], ['cache', 6], ['abstract', 7]]},
  {d: 2, round: 'hr', type: 'industry', mins: 16, overall: 6.7, eng: 6.0, comm: 7, q: [['intro', 8], ['why', 7], ['weak', 6], ['deadline', 7], ['conflict', 7], ['project', 7]]},
  {d: 0, round: 'technical', type: 'industry', mins: 22, overall: 7.0, eng: 6.2, comm: 7, q: [['hashmap', 7], ['poly', 8], ['volatile', 6], ['index', 4], ['join', 8], ['twosum', 8], ['queue', 6], ['list', 7]]},
];
const VERDICT = s => s >= 7.5 ? 'Strong hire' : s >= 6.5 ? 'Hire' : s >= 5.5 ? 'Lean hire' : s >= 4.5 ? 'Lean no hire' : 'No hire';
const FILLERS = ['basically', 'you know', 'like', 'actually'];
const scorecardIds = [];
const PATTERN_INFO = {
  past_tense_projects: ['Past tense for projects', 'A finished project is told in the past tense: built, used, led.'],
  have_continuous: ['Using "am having"', 'Use "I have", not "I am having", for owning or experience.'],
  word_order: ['Hindi word order', 'English puts the verb before the object: "I use Redis", not "I Redis use".'],
};
/** The englishPatterns of POST /api/scorecards from the answers' English (every sample with its question, as the page sends it). */
const PATS = questions => {
  const by = {};
  for (const q of questions) for (const c of q.english || []) {
    if (!PATTERN_INFO[c.pattern]) continue;
    const p = by[c.pattern] = by[c.pattern] || {id: c.pattern, label: PATTERN_INFO[c.pattern][0], rule: PATTERN_INFO[c.pattern][1], hits: 0, samples: []};
    p.hits++; p.samples.push({said: c.said, better: c.better, why: c.why, question: q.n});
  }
  return Object.values(by);
};

for (let i = 0; i < PLAN.length; i++) {
  const P = PLAN[i];
  const at = P.d === 0 ? now - 40 * 60000 : now - P.d * DAY - 4 * 3600000;
  const id = at.toString(36) + 'sd' + i.toString(36) + 'xx';
  scorecardIds.push(id);
  // English per answer (SCORE-26; the oldest scorecard keeps the shape before 2026-12-23: no english per answer, no questions on corrections).
  // past_tense_projects comes up in every interview (a pattern), have_continuous in the first five, word_order only today (2 of 5).
  const engOf = (key, n) => {
    if (i === 0) return undefined;
    const out = [];
    if (n === 0) out.push({said: 'I am building a chat app last year', better: 'I built a chat app last year', why: 'The project is finished, so use the past tense.', pattern: 'past_tense_projects'});
    if (n === 1 && i < 6) out.push({said: 'I am having 2 projects in my resume', better: 'I have 2 projects in my resume', why: '"Have" for owning is not used with -ing.', pattern: 'have_continuous'});
    if (i === 7 && (n === 2 || n === 4)) out.push({said: n === 2 ? 'I Redis for cache used' : 'We the index on email added', better: n === 2 ? 'I used Redis for the cache' : 'We added the index on email', why: 'In English the verb comes before the object.', pattern: 'word_order'});
    if (n === 3) out.push({said: 'I done this in my college', better: 'I did this in my college', why: 'Use the past simple for a finished action.', pattern: ''});
    return out;
  };
  const questions = P.q.map(([key, score], n) => {
    const [subject, topic, text, keyPoints, sec_] = Q[key];
    const sectionRef = sec_ ? secId(sec_[0], sec_[1]) : null;
    const weakQ = score <= 4;
    const story = ['deadline', 'conflict', 'decision'].includes(key);
    return {
      n, q: text, gist: `Answered about ${topic.toLowerCase()}${weakQ ? ' but missed the key idea' : ' with a clear example'}.`, score: Math.round(score / 2),   // the plan's scores are out of 10; a question's score is 0–5 (SCORE-03)
      missed: weakQ ? keyPoints.slice(-1) : [], better: weakQ ? keyPoints.join('; ') + '.' : '', revise: sec_ ? sec_[1] : topic,
      subject, topic, kind: 'question', sections: sectionRef ? [sectionRef] : [], missedPart: weakQ ? keyPoints[keyPoints.length - 1] : '',
      star: story ? {situation: true, task: score > 3, action: score > 4, result: score > 5, learning: score > 6, shortSetup: score > 4, resultNumber: score > 6, ownPart: score > 5 ? 'clear' : 'only_we'} : null,
      curveball: false, notesIssue: null, keyPointsUsed: null, rechecked: null,
      explain: score === 0 ? null : {
        score: Math.max(1, Math.min(5, Math.round(score / 2))),
        checks: CHECKS(score > 4, true, score > 5, score !== 3, score > 6),
        seconds: 40 + n * 7, fix: score > 5 ? 'Good. Keep the answer first and end with one line.' : 'Start with the answer in one sentence, then explain how it works.',
        better: weakQ ? BETTER : null,
        ...(i ? {note: score > 4 ? 'Clear: the answer came first, then an example.' : 'The main point came at the end, after the background.'} : {}),
      },
      ...(i ? {english: engOf(key, n)} : {}),
    };
  });
  const low = questions.filter(q => q.score <= 2);
  const hrLike = P.round === 'hr' || P.round === 'managerial';
  const habit = i % 3 === 0 ? 'answer_first' : i % 3 === 1 ? 'example' : 'answer_first';
  const evaluation = {
    overall: P.overall, verdict: VERDICT(P.overall),
    summary: `A ${P.round} round of ${P.mins} minutes. ${P.overall >= 6 ? 'Mostly clear answers with a few gaps.' : 'Several basics were missing, and answers started late.'}`,
    strengths: ['Calm voice and steady pace', 'Gave an example in most answers'],
    improve: ['Say the answer in the first sentence', 'Name the trade-off when you pick an approach'],
    top3: ['Start every answer with the answer itself', 'Revise ' + (low[0] ? low[0].topic : 'HashMap internals'), 'Add one number to every story'],
    nextSteps: ['Do a revision session tomorrow', 'Explain one topic aloud for 90 seconds'],
    communication: {score: P.comm, notes: 'Answers were understandable but often started with background.', habit,
      habits: [{id: habit, count: Math.max(2, 7 - i), of: P.q.length, examples: ['So basically, in Java, there is this thing called…'], tip: 'Say the answer first, then the reason.', phrase: habit === 'answer_first' ? 'The short answer is…' : 'For example, in my chat app…'}]},
    topics: [...new Set(questions.map(q => q.topic))].map(t => { const qs = questions.filter(q => q.topic === t); return {title: t, subject: qs[0].subject, score: Math.round(qs.reduce((a, q) => a + q.score, 0) / qs.length * 20) / 10, note: ''}; }),
    questions,
    redFlags: hrLike && i === 1 ? [{question: 2, kind: 'cliche', said: 'My biggest weakness is that I work too hard', instead: 'Name a real weakness and what you are doing about it.'}] : [],
    competencies: hrLike ? [{id: 'pressure', state: P.overall > 6 ? 'shown' : 'weak', question: 3}, {id: 'teamwork', state: 'shown', question: 4}, {id: 'ownership', state: 'not_asked', question: null}] : [],
    managerial: P.round === 'managerial' ? {reasons: 'Decisions came with reasons but few trade-offs.', numbers: 'Only one number was used.'} : null,
    learn: low.slice(0, 3).map(q => ({kind: 'question', question: q.n, point: null, yourExample: null, exampleWrong: null, explanation: q.better, example: 'For example, ' + q.topic + ' in my project…', model: q.better})),
    pressure: null,
    english: {
      score: P.eng,
      corrections: i === 0
        ? [{said: 'I am having 2 projects', better: 'I have 2 projects', why: '"have" for owning is not used in the continuous form.', kind: 'grammar', count: 2}, {said: 'I done this in my college', better: 'I did this in my college', why: 'Use the past simple for a finished action.', kind: 'grammar', count: 1}]
        : questions.flatMap(q => q.english.map(c => ({...c, kind: 'grammar', count: 1, questions: [q.n], pattern: c.pattern || null}))),
      hindi: i % 2 ? [{said: 'Mujhe lagta hai yeh thread safe nahi hai', english: 'I think this is not thread safe.'}] : [], hindiCount: i % 2 ? 1 : 0,
      patterns: i === 0 ? [{name: 'Past tense for projects', count: 2, examples: [{said: 'I am building a chat app', better: 'I built a chat app'}], tip: 'A finished project is told in the past tense.'}]
        : PATS(questions).map(p => ({name: p.label, id: p.id, count: p.hits, examples: p.samples.slice(0, 3).map(x => ({said: x.said, better: x.better})), tip: p.rule})),
      phrases: ['Let me think about that for a second.'], flow: {wpm: 98 + i * 4, fillers: FILLERS[i % 4] + ' came up often', halting: 'A few long pauses before answers', repeats: 'Some repeated words', sentences: 'Sentences are short and clear'},
    },
    coding: [], handsOn: [], sql: [], design: null,
    yourQuestions: 'You asked one question about the team, which shows interest.',
  };
  const sinceLast = i === 0 ? null : `Since last time: overall ${PLAN[i - 1].overall} → ${P.overall}, filler words ${14 - i} → ${13 - i}`;
  const settings = {type: P.type, role: P.type === 'notes' ? null : 'Java Developer', exp: P.type === 'notes' ? null : 'fresher', round: P.type === 'notes' ? null : P.round, style: 'friendly', mins: P.mins, untilDone: false, handsOn: false, company: '', lang: 'en', intro: true, practice: false, speed: 'fast', voiceOn: true, voice: '', rate: 1.0, ask: 'notes', weak: null};
  const scorecard = {
    id, at, minutes: P.mins, settings, interviewer: {name: 'Neha Sharma', title: 'Senior Software Engineer'},
    ai: [{provider: 'gemini', model: 'gemini-flash', calls: 20 + i}], evaluation, sinceLast,
    stats: {answers: P.q.length, skipped: 0, avgWords: 40 + i * 3, avgSecs: 30 + i, fillers: 14 - i, fillersPerMin: +(1.2 - i * 0.08).toFixed(2), top: [[FILLERS[i % 4], 5]], voicePct: 60 + i * 5, wpm: 98 + i * 4, pauseBeforeSecs: +(3.6 - i * 0.2).toFixed(1), pauseInsideSecs: +(2.6 - i * 0.25).toFixed(1), longPauses: Math.max(0, 5 - i), hedges: 5 - Math.floor(i / 2), englishHelp: 2},
    focus: {points: ['Answer first', 'Past tense for projects'], habit, howItWent: 'Better than last time on the second half.'},
    problems: [],
    turns: questions.flatMap(q => [{who: 'ai', text: q.q}, {who: 'me', text: `So basically ${q.topic.toLowerCase()} is something we use in projects, and I think the main idea is ${q.missed[0] || 'the key point'}.`, via: i % 4 === 0 ? 'text' : 'voice', isCode: false, judgement: {score: q.score, verdict: q.score > 3 ? 'good' : 'partial', missed: q.missed.join(', '), move: 'next_topic'}}]),
  };
  const weakest = [...questions].filter(q => q.score <= 3).sort((a, b) => a.score - b.score).slice(0, 3);
  const body = {
    scorecard,
    coverage: questions.filter(q => q.sections.length).map(q => ({section: q.sections[0], score: q.score})),
    noteIssues: i === 3 ? [{note: noteIds[0], section: 'Collections › HashMap', notesSay: 'HashMap is synchronized.', correct: 'HashMap is not synchronized; Hashtable and ConcurrentHashMap are.', since: null, sure: true}] : [],
    revision: weakest.map(q => ({kind: 'question', question: q.n, text: q.q, keyPoints: Q[P.q[q.n][0]][3], subject: q.subject, topic: q.topic, ...(['deadline', 'conflict', 'decision'].includes(P.q[q.n][0]) ? {story: true} : {})})),
    englishPatterns: i === 0
      ? {answers: P.q.length, patterns: [   // the shape before 2026-12-23 (examples), still read by the server
        {id: 'past_tense_projects', label: 'Past tense for projects', rule: 'A finished project is told in the past tense: built, used, led.', hits: 2, examples: [{said: 'I am building a chat app', better: 'I built a chat app'}]},
        {id: 'filler_basically', label: 'Saying "basically"', rule: 'Pause instead of saying "basically".', hits: 1, examples: [{said: 'So basically index is…', better: 'An index is…'}]}]}
      : {answers: P.q.length, patterns: [...PATS(questions),
        {id: 'filler_basically', label: 'Saying "basically"', rule: 'Pause instead of saying "basically".', hits: i % 2 ? 3 : 1, samples: [{said: 'So basically index is…', better: 'An index is…', why: 'Pause instead of saying "basically".', question: 1}]}]},
  };
  await call('POST', '/scorecards', body);
  // The server keeps one item per question (the same words from an older interview are not added again). The flows need
  // each seeded interview's own items, so the skipped ones are written as files, like data saved before that rule.
  for (const r of body.revision) {
    const id = scorecard.id + '-q' + r.question;
    if (fs.existsSync(fileOf(`revision/${id}.json`))) continue;
    writeJson(`revision/${id}.json`, {v: 2, id, kind: 'question', question: r.text, keyPoints: r.keyPoints || [], subject: r.subject || '',
      topic: r.topic || '', story: !!r.story, from: scorecard.id, fromQuestion: r.question, addedAt: Date.now(), addedBy: 'auto',
      due: dayOf(now + 86400000), step: 0, status: 'pending', removedBy: null, attempts: []});
  }
  process.stdout.write(`scorecard ${i + 1}/8 `);
}
console.log('');

// ---------- English patterns: past_tense_projects and have_continuous have 5+ samples (patterns), word_order 2 of 5 (today only),
// article_missing 1 of 5 (Explain it again), filler_basically is hidden ----------
await call('PUT', '/english/patterns/filler_basically', {hidden: true});

// ---------- revision items in every state ----------
let items = (await call('GET', '/revision?view=all')).items;
const byId = id => items.find(x => x.id === id);
const last = scorecardIds[7], older = scorecardIds[5], oldest = scorecardIds[0];
const mine = sid => items.filter(x => x.id.startsWith(sid + '-q')).map(x => x.id);
const [a1, a2, a3] = mine(last);                 // today's items: due tomorrow (pending, step 0)
const [b1, b2, b3] = mine(scorecardIds[2]);
const [d1] = mine(older);
const [c1, c2, c3] = mine(oldest);
const attempt = async (id, score, answer) => { setDue(id, today); await call('POST', `/revision/${id}/attempts`, {where: 'session', answer, result: score === null ? null : {score, missing: score >= 4 ? '' : 'did not mention the key point'}}); };
if (b1) { setDue(b1, today); }                                                         // due today, step 0
if (b2) { await attempt(b2, 4, 'It keeps entries in buckets chosen by the hash of the key.'); setDue(b2, today); } // step 1, due today
if (b3) { await attempt(b3, 4, 'An index is a tree that makes reads fast.'); await attempt(b3, 5, 'It is a B+ tree; writes get slower.'); setDue(b3, daysAgo(-3)); } // step 2, due later
if (c1) { for (const s of [4, 5, 5]) await attempt(c1, s, 'A good answer, with the key points and one example.'); } // learned
if (c2) { await attempt(c2, 2, 'I am not sure about this one.'); setDue(c2, today); } // a bad try: back to step 0
if (c3) { await attempt(c3, null, 'Waiting for the AI to check this answer.'); }          // waiting for the AI check
if (d1) setDue(d1, today);                                                           // due today (the newest-but-two scorecard)
if (a1) setDue(a1, daysAgo(-1));
void a2; void a3;

await call('PUT', `/scorecards/${scorecardIds[5]}/fix`, {stepsDone: 1, steps: 2, at: now - 5 * DAY, learn: {cards: 3, seen: [0, 1, 2], position: 2}, explainAgain: {answers: 3, results: [{question: 3, scores: [2, 4]}], position: 1}});

// ---------- My answers and 3 stories ----------
const MY = [
  {question: 'Tell me about yourself', kind: 'intro', project: null, draft: 'Main final year CSE student hoon, chat app banaya, backend pasand hai', answer: 'I am a final-year computer science student. I built a real-time chat app for my campus with Node.js, and I enjoy backend work.', keyPoints: ['final-year CSE', 'chat app in React and Node', 'likes backend work'], practice: [{seconds: 74, keyPointsHit: [0, 1], fillers: 3}, {seconds: 66, keyPointsHit: [0, 1, 2], fillers: 1}]},
  {question: 'Tell me about your campus chat app', kind: 'project', project: 'Campus chat app', draft: '400 students use it, maine login aur message storage likha', answer: 'I built a real-time chat for 400 students with Node.js, WebSocket and MongoDB. I wrote the login and the message storage.', keyPoints: ['400 students', 'Node.js WebSocket MongoDB', 'login and storage were mine'], practice: [{seconds: 80, keyPointsHit: [0, 2], fillers: 4}]},
  {question: 'Why do you want to change from the library project to backend jobs?', kind: 'why_change', project: null, draft: 'Mujhe data aur servers pasand hain', answer: 'I like working with data and servers, and my chat app showed me that I enjoy making systems reliable.', keyPoints: ['likes data and servers', 'chat app experience'], practice: []},
  {question: 'What is your biggest weakness?', kind: 'weaknesses', project: null, draft: 'Main bolne mein hesitate karta hoon', answer: 'I used to hesitate to speak in English. I now explain one topic aloud every day, and it is getting easier.', keyPoints: ['real weakness', 'daily practice', 'improving'], practice: []},
  {question: 'What are your salary expectations?', kind: 'salary', project: null, draft: '', answer: '', keyPoints: [], practice: []},
];
for (const m of MY) {
  const {practice, ...body} = m;
  const a = await call('POST', '/my-answers', {...body, storyKind: null, competencies: [], parts: null, followUps: []});
  for (const p of practice) await call('POST', `/my-answers/${a.id}/practice`, p);
}
const STORIES = [
  {question: 'Tell me about a time you worked to a tight deadline.', storyKind: 'deadline', competencies: ['pressure', 'ownership'], project: 'Campus chat app',
    draft: 'Demo se 2 din pehle login toot gaya tha, token bug mila',
    parts: {situation: 'Two days before our final-year demo, the login stopped working.', task: 'I owned the login part, so I had to fix it.', action: 'I traced the requests, found that the token expired after one minute, fixed it and added a test.', result: 'The demo went out on time, and login errors went from 30 a day to zero.', learning: 'Now I add a test for every bug I fix.'},
    keyPoints: ['login broke 2 days before the demo', 'found the token bug', 'demo on time, errors 30 to 0'], practice: [{seconds: 96, keyPointsHit: [0, 1], partsHit: ['situation', 'action', 'result'], fillers: 4}]},
  {question: 'Tell me about a disagreement with a teammate.', storyKind: 'conflict', competencies: ['teamwork', 'conflict'], project: null,
    draft: 'Teammate MongoDB chahta tha, main SQLite',
    parts: {situation: 'In the library project my teammate wanted MongoDB and I wanted SQLite.', task: 'We had two days to decide.', action: 'I listed what the app needed, we compared both on a small test, and SQLite was enough.', result: 'We shipped on time and stayed friends.', learning: 'A small test ends an opinion fight faster than talking.'},
    keyPoints: ['MongoDB vs SQLite', 'compared on a test', 'chose SQLite'], practice: []},
  {question: 'Tell me about a time you failed.', storyKind: 'failure', competencies: ['failure', 'learning'], project: null,
    draft: 'Hackathon mein demo crash hua',
    parts: {situation: 'Our hackathon demo crashed in front of the judges.', task: null, action: 'I stayed calm and showed the recorded run.', result: null, learning: 'I now test the demo on the venue network.'},
    keyPoints: ['demo crashed', 'showed the recording'], practice: []},
];
for (const s of STORIES) {
  const {practice, ...body} = s;
  const a = await call('POST', '/my-answers', {...body, kind: 'story', answer: Object.values(s.parts).filter(Boolean).join(' '), followUps: []});
  for (const p of practice) await call('POST', `/my-answers/${a.id}/practice`, p);
}

// ---------- explain practice days ----------
const PT = {pattern: 'past_tense_projects', label: 'Past tense for projects', rule: 'A finished project is told in the past tense: built, used, led.', said: 'I am building a chat app', better: 'I built a chat app'};
const CHECK = (score, fix, extra = {}) => ({score, checks: CHECKS(score > 2, true, score > 3, true, score > 4), fix, corrections: score < 4 ? [{pattern: 'filler_basically', label: 'Saying "basically"', rule: 'Pause instead.', said: 'So basically index is…', better: 'An index is…'}, ...(extra.recent ? [PT] : [])] : [], hindi: [], focus: {answer_first: score > 2}, better: 'An index makes reads fast. It is a B+ tree, so a search takes few steps.', fact: null, ...extra});
for (const [back, scores] of [[3, [[2, 4], [3, 4], [4, null]]], [1, [[2, 3], [3, 5], [3, null]]]]) {
  const date = daysAgo(back);
  await call('PUT', `/explain/${date}`, {focus: {habit: 'answer_first', patterns: ['past_tense_projects']}, prompts: [
    {from: {kind: 'answer', ref: scorecardIds[5], question: 3}, text: Q.index[2], seconds: [30, 90]},
    {from: {kind: 'my_answer', ref: 'x'}, text: 'Tell me about yourself', seconds: [90, 120]},
    {from: {kind: 'topic', ref: 'Java › HashMap'}, text: 'Explain how a HashMap works, as to a junior.', seconds: [30, 90]},
  ]});
  for (let p = 0; p < 3; p++) for (let n = 0; n < 2; n++) {
    const sc = scores[p][n]; if (sc === null) continue;
    await call('POST', `/explain/${date}/tries`, {prompt: p, n, answer: 'So basically ' + (n ? 'the answer is first and then the reason.' : 'index is something like a tree.'), seconds: 60 + p * 8, voice: true, check: CHECK(sc, n ? 'Good: the answer came first.' : 'Start with the answer: an index makes reads fast.', {recent: back === 1})});
  }
  await call('PUT', `/explain/${date}`, {status: 'done'});
}

// an English check from Explain it again (after the explain days, so the pattern stays active)
await call('POST', '/english/checks', {where: 'explain_again', ref: scorecardIds[6], key: 'hit-1', answers: 1, question: 2, patterns: [
  {id: 'article_missing', label: 'Missing "a" or "the"', rule: 'Singular nouns usually need an article: "a project", "the database".', hits: 1, samples: [{said: 'I used database for storage', better: 'I used a database for storage', why: 'One database: say "a database".'}]},
]});

// ---------- calendar: one file per practised day (past days cannot be made through the API) ----------
const interviewDays = PLAN.map((P, i) => [daysAgo(P.d), scorecardIds[i]]);
for (const [day, id] of interviewDays) setActivity(day, {interviews: [id], fix: day === daysAgo(5) ? [id] : []});
for (const back of [19, 16, 13, 10, 9, 7, 6, 4, 3, 1]) setActivity(daysAgo(back), {revision: 6 + (back % 4), explain: back % 3 === 0});
setActivity(today, {});

console.log(`seeded: ${noteIds.length} notes + resume, ${scorecardIds.length} scorecards, revision, ${MY.length} answers, ${STORIES.length} stories, patterns, explain days`);
