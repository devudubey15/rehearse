# Rehearse frontend guide

`frontend/` is the page of the Rehearse app. The Java server serves it with its API. The page is plain JavaScript in **ES modules** (the browser's own `import`/`export`) and plain CSS: no framework, no npm packages and no build step. What you edit in `src/` is exactly what the browser runs.

## Start here

The code is grouped **by feature**. Each feature folder holds everything for one part of the app:

- `<name>.screen.js`: a screen (its route, what it draws, its clicks);
- `<name>.js`: a part with the DOM that other files use (for example `study-timer.js`, the timer that runs on every screen);
- `<name>.logic.js`: pure logic, no DOM and no network (tested in node);
- `<name>.css`: the feature's styles.

Parts every feature uses live in `src/shared/` (API client, router, windows and toasts, the top bar) and `src/core/` (escaping, routes, text helpers, charts). Every file starts with a comment that says what it is for, then its `import` lines say what it needs.

During an interview, the page makes a plan, asks questions one turn at a time, saves each turn, and builds the scorecard when the interview ends. The Java server stores data and passes prompts to the AI; the page's interview engine decides what to ask and how to judge the answers.

If you are new to this folder, read these sections in order:

1. **Run and test**: start the page and run its unit tests.
2. **Project files**: find the folder of a screen, feature or test.
3. **Routes**: which URL opens each screen.
4. **The live interview** and **The interview engine**: follow an interview from start to scorecard.
5. **Talking to the server**: how the page sends requests and saves data.
6. **Test tools**: browser checks with scratch data and fake AI.

| If you want to… | Read |
| --- | --- |
| Run the page or its unit tests | [Run and test](#run-and-test) |
| Add a screen or find its URL | [Add a screen](#add-a-screen), [Routes](#routes) |
| Understand a server request or save | [Talking to the server](#talking-to-the-server) |
| Follow the interview from start to scorecard | [The live interview](#the-live-interview), [The interview engine](#the-interview-engine-core) |
| Change one feature | its folder under `src/features/`, and [Feature implementation reference](#feature-implementation-reference) |
| Run browser checks without real data or AI | [Test tools](#test-tools) |

## Contents

- [Run and test](#run-and-test)
- [Project files](#project-files)
- [Test tools](#test-tools)
- [The live interview](#the-live-interview)
- [Prepare and settings](#prepare-and-settings)
- [Conventions](#conventions)
- [Talking to the server](#talking-to-the-server)
- [The interview engine](#the-interview-engine-core)
- [Add a screen](#add-a-screen)
- [Routes](#routes)
- [All checks at once](#all-checks-at-once-f25)
- [Fonts](#fonts)
- [Test handle](#test-handle)
- [Feature implementation reference](#feature-implementation-reference)

## Run and test

```sh
cd frontend
npm test                 # node --test tests/unit/*.test.mjs: the pure logic and the source rules
npm run test:e2e OUT     # every browser flow, each on a fresh scratch server (about 15 minutes)
```

`npm` only runs these two scripts: `package.json` has no dependencies. Node 22 is enough without npm: `node --test tests/unit/*.test.mjs`.

To see the page on the jar, start the night test server:

```sh
~/rehearse-front-night/serve.sh start [--fresh]
```

It serves this folder at `http://127.0.0.1:42017/` on scratch data (never the user's real data). Stop it with `serve.sh stop`. After a change in `src/`, reload the window: the server sends every file fresh (`Cache-Control: no-store`), so there is nothing to rebuild.

## Project files

```text
frontend/
├── index.html           The page shell (about 20 lines): loads theme-early.js, styles/index.css and main.js
├── package.json         npm scripts only (test, test:e2e); no dependencies
├── icon.svg             App icon
├── fonts/               Hanken Grotesk (woff2) and its OFL license
├── src/
│   ├── main.js          Entry point: imports every part, then start()
│   ├── logic.js         All pure functions in one namespace (imported as C)
│   ├── theme-early.js   Sets the theme before the first paint
│   ├── shared/          API client, router, top bar, windows, toasts, theme, helpers
│   ├── core/            Pure helpers: html``, routes, text, charts, the API client's logic
│   ├── styles/          Tokens, base, components, top bar, motion; index.css lists every sheet
│   └── features/        One folder per feature
│       ├── home/        home.screen.js  home.logic.js  home-windows.js  home.css …
│       ├── interview/   interview.screen.js  live.js  plan.logic.js  turn.logic.js …
│       ├── study/       study.screen.js  study-timer.js  study.logic.js  study.css
│       └── …            ai, answers, coding, explain, fix, handson, notes, prepare,
│                        reports, revision, settings, sql, voice
└── tests/
    ├── unit/            node:test tests (npm test)
    └── e2e/             browser flows against the jar, seed.mjs, shot.mjs, drive.mjs
```

| What you want to change | Start here |
| --- | --- |
| A screen: what it shows or what its buttons do | `src/features/<name>/<name>.screen.js` |
| How a screen looks | `src/features/<name>/<name>.css` (shared parts: `src/styles/`) |
| Rules, prompts, scoring, anything without the DOM | `src/features/<name>/*.logic.js` or `src/core/` |
| API requests, routing, windows, toasts, the top bar | `src/shared/` |
| The page shell | `index.html` (the server adds the token right after `<head>`) |
| Tests | `tests/unit/` (node) and `tests/e2e/` (browser) |

How the files load: `index.html` loads `src/main.js` as a module. `main.js` imports the shared parts, each feature and each screen (a screen registers its route when it loads; the not-found route last), then calls `start()`. A module's `import` lines load what it needs first. Pure files import only other pure files, and the unit tests import them straight from `src/logic.js`. `tests/unit/source-rules.test.mjs` checks this: every import exists and exports the names asked for, every file is reachable from `main.js`, every style sheet is in `styles/index.css`, and pure files never touch the page.

<details>
<summary>Show the detailed file-by-file reference</summary>

#### `src/`: The entry point and the namespace of pure functions

| File | What it does |
| --- | --- |
| `logic.js` | Every pure function of the app (no DOM, no network calls of their own), in one namespace. |
| `main.js` | The app's entry point (index.html loads it as a module). The imports run in this order: the shared |
| `theme-early.js` | Sets the theme before the first paint, so a dark page never flashes white (APP-15). A classic script in <head>, |

#### `src/shared/`: Shared app parts: every feature imports these

| File | What it does |
| --- | --- |
| `api.js` | the client on the page: TOKEN,<br>MODE ('local'/'none'), WINDOW_ID,<br>api, deleteWithUndo(), undoToast(),<br>startSession() (window claim, ping, read-only notice),<br>the other-window screen, "Not saved" |
| `not-found.screen.js` | Routes for screens that later items build. Each item moves its route into its own screen file |
| `router.js` | screen(), navigate(), onRoute(), refreshRoute(), startRouter() |
| `shell.js` | top bar, aiChipHtml()/setAiChip(), markTab(), start(); window.Rehearse handle for tests |
| `theme.js` | Theme: first time follows the computer; the button spreads the new theme in a circle;<br>`look()` and `setLook(id)` keep the Appearance theme (APP-18, class `tm-<id>` on `<html>`) |
| `theme.logic.js` | THEMES (the Appearance picker's list and preview swatches), themeOf, themeClass |
| `ui.js` | ICON, toast(), openWindow(),<br>confirmWindow(), Escape/outside-click closing,<br>placeholderHtml(), longDate() |
| `util.js` | html/raw/cls/href/esc, $ $$, setHtml(), on() delegation, sleep, randomId |

#### `src/core/`: Shared pure helpers (no DOM)

| File | What it does |
| --- | --- |
| `api.js` | createApi() (the client's logic, fetch injected), ApiError, needsWriter() |
| `charts.js` | Home windows (F15): scoreChart/scoreStats/interviewRows (Overall score and Speaking),<br>speakingFigures + miniChart,<br>confidenceLine, subjectsModel (Subjects) |
| `html.js` | ``` html`` ``` (escapes every value), raw(), escapeHtml(), cls() |
| `route.js` | parseHash(), matchRoute(), href() |
| `text.js` | str/arr/num/clip/words, estimateTokens, countFillers/countHedges, parseJSONLoose, cleanSay |

#### `src/styles/`: Shared styles, loaded in the order of styles/index.css

| File | What it does |
| --- | --- |
| `base.css` | page, type, links, focus, .wrap (the 1240px content column), .kicker, .lead |
| `components.css` | .btn (.ghost .text .sm .big .accent .danger),<br>.icon, .tab, .opt, .card, .tile/.tl,<br>.chip, .field/.sel/.lbl/.help,<br>.sw switch, .bar, .st ticks,<br>.ring spinner, .sk skeleton,<br>.banner, .tip, .dd/.pop dropdown (every `<select class="sel">` starts with `<button class="sel-btn"><selectedcontent></selectedcontent><span class="chev">▾</span></button>`, so its closed box and open list look like .dd/.pop),<br>windows (.win-layer .win .win-head .win-body .win-foot),<br>toasts, .empty |
| `fonts.css` | @font-face for /fonts/*.woff2 |
| `index.css` | Every style sheet of the app, in cascade order: the shared styles first, then one sheet per feature. |
| `motion.css` | keyframes and motion rules (APP-16); all off under prefers-reduced-motion |
| `shell.css` | top bar, AI left today chip, theme button, gear |
| `tokens.css` | colour tokens, light (:root) and dark (:root.th-dark), type, space, radius, shadow |

#### `features/ai/`: AI calls and the backup list

| File | What it does |
| --- | --- |
| `ai.js` | AI: load() (/api/config + /api/ai/usage),<br>run({job, speed, prompt\|parts, images, signal, accept, onText, onRestart, calls}),<br>order(), main(), nameOf(). Every AI job goes through AI.run (never api.chat directly) |
| `chain.logic.js` | the backup list (AI-12…AI-21, AI-31): TIERS/tierFor,<br>aiOrder (ready providers in chain order, pausedUntil),<br>createAiRunner({chat}) → run(job) (next provider on failure, one short retry, accept() for the format, onRestart drops unfinished text; all fail → Error code 'all_failed' with waitUntil/offline/needsSetup),<br>failureKind |

#### `features/answers/`: My answers and My stories

| File | What it does |
| --- | --- |
| `answers.css` | My answers and My stories (everything under .ma) |
| `answers.logic.js` | My answers and My stories (DAILY-11, DAILY-12, DAILY-16, PROG-11): the list of questions every interview has, the |
| `answers.screen.js` | My answers and My stories (DAILY-11, DAILY-12, DAILY-16, PROG-11; boards MyAnswers, MyStories): #/answers and #/stories. |

#### `features/coding/`: The coding round

| File | What it does |
| --- | --- |
| `coding.css` | The coding round (board Coding): a bar on top, the problem and the interviewer at left, the editor and the |
| `coding.js` | The coding round's screen parts (F21): the problem (CODE-01), the simple Java editor (CODE-04), Run and Submit |
| `coding.logic.js` | The coding round (CODE-01 … CODE-13), pure logic: picking problems from the bank, the run requests, the |

#### `features/explain/`: Explain practice

| File | What it does |
| --- | --- |
| `explain.logic.js` | Explain practice (DAILY-18, DAILY-03): picking the 3 prompts without AI, the check of one try (prompt and reply), |
| `explain.screen.js` | Explain practice (DAILY-18, DAILY-03; board ExplainPractice): #/explain. Today's 3 prompts are picked without AI, the |

#### `features/fix/`: Fix my mistakes

| File | What it does |
| --- | --- |
| `fix.css` | Fix my mistakes (boards FixLearn, FixExplain): Learn the right answers and Explain it again. Everything is scoped under .fix. |
| `fix.logic.js` | Fix my mistakes (DAILY-06, DAILY-07, DAILY-09): the Learn cards and the Explain it again answers made from a saved |
| `fix.screen.js` | Fix my mistakes (DAILY-06, DAILY-07, DAILY-09; boards FixLearn and FixExplain): two screens opened from the |

#### `features/handson/`: Hands-on tasks and the System design round

| File | What it does |
| --- | --- |
| `handson.logic.js` | Hands-on tasks (HANDS-01 … HANDS-05, SCORE-19) and the System design round (SD-01 … SD-05, SCORE-12), pure logic: |
| `task.js` | The hands-on task and the System design round on screen (F23): they use the coding panes (features/coding/coding.js), the same |

#### `features/home/`: Home and its windows

| File | What it does |
| --- | --- |
| `home-windows.css` | Home windows (F15): Overall score, Speaking and Subjects. All under .win-layer so nothing leaks into screens. |
| `home-windows.js` | HomeWindows.score\|speaking\|subjects(S, {onChange}): the three Home windows (chart SVG built with ``` html`` ```, rename/move/merge with Undo) |
| `home.css` | Home (F14): everything under .home |
| `home.logic.js` | Home (F14): greetingFor, scoreTile,<br>sparkline, monthGrid/monthRange/shiftMonth,<br>weekRow/weekLine/streakLine,<br>dueRows, revisionPath, todaysFocus,<br>lastPractice, topicsCovered,<br>isEmptyHome |
| `home.screen.js` | Home (APP-06, DAILY-01): Overall score and Speaking tiles, Revision, Streak with the month calendar, Explain better and |

#### `features/interview/`: The live interview

| File | What it does |
| --- | --- |
| `interview-art.js` | interviewerArt(name, pose): the board's interviewer drawing (pose '', think, talk, listen) |
| `interview.css` | Interview (board Interview). Under 1000px wide everything stacks and the page scrolls; from 1000px the |
| `interview.screen.js` | Interview (board Interview, states from board States): the interviewer and the question at left, the answer |
| `live.js` | Live: the ongoing interview (see "The live interview") |
| `live.logic.js` | the live screen's pure parts: mmss,<br>clockText, elapsedMin, stageOf (INT-16, INT-39),<br>placeText (the bar above the editor),<br>endText, userTurn/aiTurn (saved shape),<br>viaLabel, practiceFeedback (INT-17),<br>waitLines (AI-31 card text),<br>scrubContacts (PRIV-09), aiUsed (AI-19) |
| `plan.logic.js` | settings (DEFAULT_SETTINGS, normalizeSettings, resolveStyle),<br>topicCount/maxFollow/…, buildPlanPrompt,<br>normalizePlan, buildTopicPrompt/normalizeTopicFill/fillTopic (questions at topic start) |
| `points.logic.js` | From my notes until every point is covered (`plan.by: 'points'`): splitParts (the text into parts),<br>buildPointsPlanPrompt/normalizePointsPlan, buildPointsPrompt/normalizePoints/fillPoints (a part's points),<br>pointsDirective, pointsPromptLines, applyPointsReply (moves and covered points), pointsProgress (INT-39),<br>pointsOfChars (the points of a section from its size, for the estimate) |
| `system-design.css` | The System design round (board SystemDesign): the design notes box in place of the editor. |
| `turn.logic.js` | MOVES, newState, directive (allowed moves),<br>applyMove, pickMove, addDiary,<br>promptBudget, buildTurnPrompt (fits the model, says what it dropped),<br>parseTurn/liveSay, normalizeJudgement,<br>applyTurnReply |

#### `features/notes/`: Notes, the resume and big notes (chapters)

| File | What it does |
| --- | --- |
| `chapters.js` | The Chapters window (board NotesChapters; NOTE-15, NOTE-16, NOTE-18): a note's topic tree with ticks and coverage. |
| `chapters.logic.js` | Big notes (NOTE-13, NOTE-15, NOTE-16, NOTE-18, NOTE-20): sorting a dropped folder into notes and skipped files, |
| `notes.css` | Notes and Resume on Prepare (board Prepare). |
| `notes.js` | NotesStore + the Your notes and Resume panels (mountNotesPanel/mountResumePanel),<br>PDF reading, OCR, add/replace/delete |
| `notes.logic.js` | chunkText/chunkPages (sections, done once without AI),<br>looksScanned, buildOcrPrompt,<br>noteKind/textSections/pdfSections/ parseOcrPages/looksLikeResume/noteBody (a file → the POST /api/notes body),<br>outlineFor (titles only for the plan, NOTE-17),<br>excerptFor (one topic's text) |

#### `features/prepare/`: Prepare: the interview setup

| File | What it does |
| --- | --- |
| `prepare.css` | Prepare: the two cards, the settings column, the weak-topics box and window (board Prepare). |
| `prepare.screen.js` | Prepare (SETUP-13): two cards, From my notes and Industry interview, each with only its own settings; saved with |
| `setup.logic.js` | Prepare: topicRatings (0–10 per topic from /api/progress, PROG-04),<br>weakCandidates (the two lists of the weak-topics window),<br>weakFromText, lengthEstimate,<br>startReason ("why Start is off"),<br>startLabels |

#### `features/reports/`: Reports and the scorecard

| File | What it does |
| --- | --- |
| `report.logic.js` | around the scorecard pieces: hasAnswers,<br>reportPieces (with titles),<br>reportSteps (the "Building" checklist),<br>reportFigures (the figures shown at once),<br>pastFromProgress (GET /api/progress → "Since last time"),<br>ownQuestions, reportMinutes |
| `reports.css` | Reports and the scorecard (board Scorecard). Everything is scoped under .scr so it never touches other screens. |
| `reports.screen.js` | Reports (board Scorecard, HIST-01..05, SCORE-07, SCORE-14, SCORE-15, SCORE-17, SCORE-18, SCORE-25): the list of past |
| `score.logic.js` | fixed lists (HABITS, COMPETENCIES, RED_FLAGS, ENGLISH_PATTERNS),<br>answerStats, scorecardPieces/pieceTurns,<br>buildPiecePrompt/normalizePiece,<br>buildFinalPrompt/normalizeFinal,<br>countHabits/countPatterns/mergeCorrections,<br>sinceLast, pickRevision, coverageOf,<br>assembleScorecard (→ the POST /api/scorecards body),<br>scorecardMarkdown |
| `scorecard.logic.js` | the scorecard screen's pure parts: labels,<br>listRow (past list), sinceChips,<br>areasOf, revisionPicks/revisionBody,<br>weakTopicsOf, answerText, buildRecheckPrompt/normalizeRecheck |
| `clarity.logic.js` | Words that were not clear (ENG-07): `clarityOf` compares each spoken answer's sent text, the mic's own text (`heard`) and the second listen's words (no AI); `clarityView`, `clarityLine`, `clarityTurns`; draft rules at the top |

#### `features/revision/`: Revision list and session

| File | What it does |
| --- | --- |
| `revision.css` | Revision: the list, the session and the results (everything under .rv) |
| `revision.logic.js` | Revision (DAILY-10, DAILY-15): the revision list rows, the session's parts, the one AI check of a part (prompt and |
| `revision.screen.js` | Revision (DAILY-10, DAILY-15; boards RevisionList, RevisionSession, RevisionResults): |

#### `features/settings/`: Settings: AI, Voice, Data folder, System check

| File | What it does |
| --- | --- |
| `ai-settings.js` | AiSettings: Settings › AI list and the Free setup (load, `mount(el, S, 'list'\|'free')`);<br>keys are only sent, never kept |
| `ai-settings.logic.js` | AI settings (F12): effectiveChain/moveInChain (Ollama last),<br>statusOf, usageInfo, interviewsLeft (the top-bar chip; INTERVIEW_COST is a draft),<br>pickModels (default models),<br>parseCount, trainingNote |
| `settings-parts.js` | SettingsParts: Settings › Voice, Data folder, System check (load, html, mount) |
| `appearance.js` | Appearance: Settings › Appearance, light or dark and the theme cards (load, html, mount) |
| `settings.css` | Settings frame: a side list of parts and the part on the right (board Settings). |
| `settings.screen.js` | Settings (gear in the top bar): AI (F12), Voice, Data folder, System check (F13). |
| `system.logic.js` | Settings (F13): micVerdict/MIC_TEXTS,<br>voiceOption, dataTiles, shortPath,<br>apartRows, systemView (rows, banner) |

#### `features/sql/`: The SQL round

| File | What it does |
| --- | --- |
| `sql.css` | The SQL query problem (board SqlRound): the same screen as Coding, with the tables at left and the result tables |
| `sql.js` | The SQL query problem's screen parts (F22): the problem with its tables (SQL-02), Run and Submit results as tables |
| `sql.logic.js` | The SQL round (SQL-01 … SQL-07, SCORE-13), pure logic: which topics get a query problem, picking problems from the |

#### `features/study/`: The study timer

| File | What it does |
| --- | --- |
| `study-timer.js` | The study timer's runtime (STUDY-02, STUDY-13, STUDY-14, STUDY-16): it runs on every screen, so the chip in the |
| `study.css` | The Study tab (STUDY-01): the timer on the left, the plan on the right. Study wears the yellow accent, |
| `study.logic.js` | The study timer (STUDY-01 to STUDY-17): the plan, the blocks it makes, the running timer and its moves, |
| `study.screen.js` | The Study tab (STUDY-01 to STUDY-14): #/study. The timer on the left, the plan on the right. The timer itself |

#### `features/voice/`: Voice and the mic

| File | What it does |
| --- | --- |
| `voice.js` | Voice: browser speech (interviewer voice) and the mic (Chrome recognition, en-IN; online by default, `start(h, {onDevice})` from the Settings switch `micOnDevice`; `onHeard(fin, interim, unsurePieces)`) |
| `voice.logic.js` | Voice and the quiet parts of the live interview (pure logic, no DOM): the signs for long answers and silence |
| `pcm.worklet.js` | The mic on local system (VOICE-16): an AudioWorklet that turns the mic into 16 kHz mono 16-bit PCM parts of 250 ms; loaded by `voice.js` with `audioWorklet.addModule`, so it imports nothing |
| `answer-recorder.js` | Listen to your answer (SCORE-29): `AnswerRecorder` records the mic with `MediaRecorder` (Opus, 16 kbps) only while the mic is on during an answer (`on()`, `off()` pause it), `take()` gives `{ms, blob}` for the spoken answer, `drop()` throws it away |

#### `tests/unit/`: node:test tests of the pure logic and the source rules (`npm test`)

| File | What it does |
| --- | --- |
| `aiset-pick.test.mjs` | pickWorking (AI-38): Fast, Main and Best from the models a key check found working. |
| `aiset.test.mjs` | AI settings logic |
| `answers.test.mjs` | Tests for My answers and My stories (features/answers/answers.logic.js): the lists, the competency grid, the prompts and replies. |
| `api.test.mjs` | the API client with a fake fetch (headers, 204/404, 403, writer role, 507 retries, Undo, chat) |
| `chapters.test.mjs` | Tests for features/notes/chapters.logic.js: folder sorting, the folder against the old import, the Chapters tree. |
| `charts.test.mjs` | Home windows' pure parts (core/charts.js): score chart, stats, interview rows, speaking figures, confidence, Subjects. |
| `coding.test.mjs` | Tests for the coding round (features/coding/coding.logic.js): picking problems, run requests, run summaries, the editor keys, |
| `core-base.test.mjs` | ``` html`` ``` escaping, routes |
| `core-engine.test.mjs` | the engine: notes, settings,<br>plan, moves, turn prompt (diary, budget),<br>reply parsing, scorecard pieces |
| `explain.test.mjs` | Tests for explain practice (features/explain/explain.logic.js): picking the prompts, the check prompt and reply, resume, summary, patterns window groups. |
| `fix.test.mjs` | Tests for Fix my mistakes (features/fix/fix.logic.js): cards, steps, saved body, check prompt and reply, notes marking. |
| `handson.test.mjs` | Tests for hands-on tasks and the System design round (features/handson/handson.logic.js). |
| `home.test.mjs` | Home's pure parts (features/home/home.logic.js): tiles, calendar, streak week, revision path, today's focus, topics covered. |
| `live.test.mjs` | the backup list runner and the live helpers (clock, progress, turns, waiting text, PRIV-09) |
| `notes.test.mjs` | note bodies: text and PDF sections, OCR parsing, resume check |
| `points.test.mjs` | From my notes by points: cutting the text, the plan, the points, moves, whole interviews with a good and a bad fake AI, a crash between two saves, break offers |
| `report.test.mjs` | building the scorecard: pieces,<br>steps, figures, Since last time from Progress,<br>the transcript without fixed lines |
| `revision.test.mjs` | Tests for revision (features/revision/revision.logic.js): counts, filters, rows, tries, session items, check prompt and reply, outcomes. |
| `scview.test.mjs` | the scorecard screen's pure parts |
| `clarity.test.mjs` | Tests for features/reports/clarity.logic.js: differs, typed, unsure, the words left out, "hash map" = "HashMap", rewrites, counts and the cut, the view |
| `setup.test.mjs` | ratings, weak lists, estimate, Start rules |
| `source-rules.test.mjs` | Rules every source file of the page keeps: the page shell, the module imports, nothing from the internet |
| `sql.test.mjs` | Tests for the SQL round (features/sql/sql.logic.js): which topics get a problem, picking, run requests, run summaries, the |
| `study.test.mjs` | Tests for the study timer's rules (features/study/study.logic.js): the hourly rule, blocks from a plan, the fit check, |
| `sysset.test.mjs` | Settings voice/data/system logic |
| `themes.test.mjs` | Every Appearance theme names only known tokens and meets 4.5:1 in light and dark |
| `tools.test.mjs` | seed.mjs and shot.mjs parse; seed.mjs refuses a folder outside the night scratch |
| `voice.test.mjs` | Tests for features/voice/voice.logic.js: signs, sleep, breaks, voices, speech chunks. |
| `pcm-worklet.test.mjs` | Tests for features/voice/pcm.worklet.js (run in a `vm` with the audio thread's globals): 48 and 44.1 kHz to 16 kHz in parts of 4,000 samples, flush. |

#### `tests/e2e/`: browser flows against the jar on scratch data, and their tools (see Test tools)

| File | What it does |
| --- | --- |
| `ai-settings-flow.mjs` | browser flow of Settings › AI and Free setup (runs serve.sh --fresh itself; fake model-list server; 54 checks) |
| `all-flows.sh` | #!/bin/bash |
| `answers-flow.mjs` | Browser flow for F19: My answers (#/answers) and My stories (#/stories), no real AI (/api/chat is stubbed). |
| `chapters-flow.mjs` | Browser flow for F20: folder import and the Chapters window, no real AI (/api/chat is blocked). |
| `coding-flow.mjs` | Drives the coding round (F21) in headless Chrome against the night test server and the real sandbox: the problem |
| `drive.mjs` | The Milestone 1 check (F11): the whole app on the jar, end to end, with no real AI. |
| `explain-flow.mjs` | Browser flow for F18: Explain practice (#/explain), the English patterns window on Home, no real AI (/api/chat is stubbed). |
| `fix-flow.mjs` | Browser flow for F10: opens the screens through the DevTools protocol, stubs /api/chat (no real AI). |
| `handson-flow.mjs` | Drives a hands-on task (From my notes) and a low-level System design round (F23) in headless Chrome against the night |
| `home-flow.mjs` | Browser flow for F14: opens the screens through the DevTools protocol, stubs /api/chat (no real AI). |
| `home-windows-flow.mjs` | Browser flow for F15: opens the screens through the DevTools protocol, stubs /api/chat (no real AI). |
| `interview-flow.mjs` | browser flow of the live interview with a fake AI in the page (not a node:test test; see Test tools) |
| `mic-fallback-flow.mjs` | the real mic code with Chrome's recogniser faked: on-device without the speech pack goes online at once (fresh server; 11 checks) |
| `notes-flow.mjs` | browser flow of notes and resume against the test server (not a node:test test; see Test tools) |
| `notes-long-flow.mjs` | browser flow of a whole From my notes interview on 3,000+ words (`fixtures/long-notes*`) with a fake AI (not a node:test test; see Test tools) |
| `prepare-flow.mjs` | browser flow of the Prepare setup against the test server (not a node:test test; run after a fresh seed) |
| `report-flow.mjs` | browser flow of building and saving the scorecard (fake AI; not a node:test test; see Test tools) |
| `reports-flow.mjs` | browser flow of Reports and the scorecard (fresh seed; fake AI in the page; not a node:test test) |
| `revision-flow.mjs` | Browser flow for F17: the revision list, the session and the results, through the DevTools protocol. |
| `seed.mjs` | Fills the scratch test server with realistic sample data through the API (no AI, no real data). |
| `settings-parts-flow.mjs` | browser flow of Settings › Voice, Data, System (seed; fake mic; 24 checks) |
| `shot.mjs` | Headless Chrome screenshots of routes, in light and dark, at one or more sizes. |
| `sql-flow.mjs` | Drives an SQL query problem (F22) in a Technical round in headless Chrome against the night test server: the plan gets an |
| `study-flow.mjs` | the Study tab: plan, Start, the chip on other screens, blocks moving on, nap, pause, quiet during an interview and the missed bells, saved plans with Undo, Reset, study time on Home (fresh server; the page's clock is shifted; 51 checks) |
| `voice-flow.mjs` | browser flow of voice, mic,<br>Repeat, Say it simpler, breaks,<br>sleep, offline and the signs (fake speech, mic and AI) |
| `mic-service-flow.mjs` | Browser flow of the mic's speech service (VOICE-12): Settings › Voice › Your mic with Deepgram, audio through the backend to a fake Deepgram, the fall-back to Chrome |
| `voice-service-flow.mjs` | Browser flow of the voice service (F24, VOICE-03, VOICE-07, VOICE-08): Settings › Voice with the Browser voice \| Google voice |
| `local-speech-flow.mjs` | Browser flow of the voice and mic on local system (VOICE-15 to VOICE-17) with the real speech helper: `node local-speech-flow.mjs <out> <speech-dir>` (a folder set up by `speech/setup.sh`, linked into the scratch data; skipped without one). The fake mic plays a WAV the local voice made; 24 checks |
| `recordings-flow.mjs` | Browser flow of the recordings (SCORE-29): `node recordings-flow.mjs <out>` (its own fresh seeded server, Chrome's fake mic): the recorder pauses and resumes, the upload, the move with the scorecard, ▶ Play and Stop, the Settings switch and size, delete and Undo; 19 checks |
| `clarity-flow.mjs` | Browser flow of Words that were not clear (ENG-07) with the real speech helper: `node clarity-flow.mjs <out> <speech-dir>` (skipped without one). The fake mic plays an answer the local voice made; the second listen, the saved words, ▶ Your voice, ▶ Rehearse voice, no second listen on a second open, the Speaking window; 17 checks |

</details>

## Test tools (`tests/`)

| File | What it does |
| --- | --- |
| `seed.mjs, shot.mjs` | test tools, not tests (see "Test tools") |

</details>

## Test tools

These are browser tools, separate from the `node:test` unit tests above. `seed.mjs` and `shot.mjs` need the night test server (`~/rehearse-front-night/serve.sh start --fresh`, `http://127.0.0.1:42017/`); the server uses scratch data.

```sh
node frontend/tests/e2e/seed.mjs                      # sample data through the API, no AI
node frontend/tests/e2e/shot.mjs --out DIR --routes home,reports,settings/ai --themes light,dark --sizes 1280x800,1024x700
```

- **seed.mjs** fills a fresh scratch server (run it once per `--fresh`): settings and app state, 4 notes with sections plus a resume, 4 empty topics, 8 scorecards over the last 20 days (technical, HR, managerial and one From my notes; the newest was 40 minutes ago, so it is "today's" scorecard), revision items in every state (due today, step 1, step 2, learned, a bad try, waiting for the AI check), 5 My answers and 3 stories (one with missing parts), English patterns (2 with 5+ samples, so patterns; `word_order` "2 of 5" only in today's scorecard; `article_missing` 1 of 5 from Explain it again; `filler_basically` hidden), English per answer on every scorecard but the oldest, which keeps the shape before 2026-12-23, two explain-practice days, and a month of calendar days. All text is made up. The API cannot make days in the past, so the calendar files and revision due dates are written straight into the scratch data folder (`--data-dir`, refused outside `~/rehearse-front-night/scratch`). It takes over the writer role, so a page opened later shows "Use this window" until it is taken (shot.mjs clicks it). Items from `POST /api/revision` (`SCORE-25`) are not seeded; `reports-flow.mjs` adds one in its own run.
- **shot.mjs** loads each route in headless Chrome (scratch profile), per theme and size, saves `<route>-<theme>-<width>.png`, and prints script errors, CSP/log errors and anything wider than the screen (exit 1 on any). `--wait '<selector>'` waits for something other than the screen's `.enter`; `--full` captures the whole page height; `--motion` keeps animations (default: reduced motion, so shots are stable). `--open '<selector>'` clicks one element first (to shoot an open dropdown).

- **drive.mjs** `node frontend/tests/e2e/drive.mjs <out-dir> [--keep]` is the Milestone 1 check, end to end, and needs **no** seed: it runs `serve.sh start --fresh` itself, puts old `/api/store` files into the scratch data folder (first start → `POST /api/legacy/import` once, the old note, settings and scorecard come over, a reload does not import again), sets up a small fake OpenAI-compatible server on 127.0.0.1 as the jar's `custom` provider (the only one in the backup list; any `/api/chat` for another provider is blocked and fails the run), then Prepare → Start → a whole typed interview with a reload → End → the scorecard saved and shown, AI usage counted, and the window takeover with a second tab. It stops the server at the end unless `--keep`. 47 checks.
- **interview-flow.mjs** `node frontend/tests/e2e/interview-flow.mjs <out-dir>` (fresh seed): a whole interview with a fake AI in the page (`api.chat` replaced; `/api/config` and `/api/models` stubbed): planning, streaming, timer stops while waiting, Enter, practice feedback, Skip, Stop, backup AI, reload in the middle (draft kept), every AI limited (waits ~14 s by itself), Try again, End, the unfinished-interview choice, a From my notes interview (parts, points, "Covered N of M points"), Discard, the empty screen. Screenshots in `<out-dir>`.
- **voice-flow.mjs** `node frontend/tests/e2e/voice-flow.mjs <out-dir>` (fresh seed): fake speech and a fake mic are put on `Rehearse.Voice` (so no sound, no microphone), then: online recognition by default, an unsure piece underlined in the answer box and not after it is edited, the pauses saved on the voice turn, the greeting is spoken, Repeat without AI, voice on/off and speed saved, the mic notice once and words in the box, Say it simpler, the silence and long-answer signs, a break (also across a reload), laptop sleep (by moving `Date.now`), the break offer, offline and coming back. ~40 s.
- **No real AI in tests.** The scratch server finds the Claude Code CLI, so `/api/config` there says `claude-code` is ready. Any browser script that can reach an AI call (Start, an open interview) must stub `/api/config` and block `/api/chat` with the DevTools Fetch domain, as `interview-flow.mjs`, `prepare-flow.mjs` and `shot.mjs` do. Check with `GET /api/ai/usage` (requests stay 0).
- **report-flow.mjs** `node frontend/tests/e2e/report-flow.mjs <out-dir>` (fresh seed): End → "Building your scorecard" (figures at once), a piece failing on every AI → Try again builds only that piece, the final call failing → a reload goes on with only the final call, the saved scorecard and what POST changed (list, revision ≤ 3 `addedBy: auto`, Progress, coverage, a possible mistake in the notes, the ongoing interview gone), the "ready" toast on another screen, and an interview ended before any answer. Its fake AI is put in with `Page.addScriptToEvaluateOnNewDocument` (a setter on `window.Rehearse`) and keeps its settings and call log in `sessionStorage`, so it survives reloads. ~25 s.
- **prepare-flow.mjs** `node frontend/tests/e2e/prepare-flow.mjs <out-dir>`: both cards, saving, the weak-topics window, Start. It changes the settings, so run it on a fresh `serve.sh start --fresh` + seed.
- **notes-flow.mjs** `node frontend/tests/e2e/notes-flow.mjs <fixtures-dir> <out-dir>` drives adding .md/.txt/PDF notes, Replace, scanned PDF (AI stubbed), the resume move, Undo, paste and the resume box. Fixtures (made with reportlab): a PDF with bookmarks, one without, a scanned one, a resume, `.md`, `.txt`, `.docx`; see `~/rehearse-front-night/scratch/f5/`.
- **notes-long-flow.mjs** `node frontend/tests/e2e/notes-long-flow.mjs <out-dir>` (fresh server, no seed): uploads `fixtures/long-notes.md` and `long-notes-web.txt` (3,300 words) on Prepare and answers until the goodbye, with a fake AI that also tries to wrap up early and judges some answers wrong. Checks that every point of every part is asked or covered before the wrap-up, the turn prompt stays small, the scorecard and coverage are saved, and that after End early the next interview starts at the first part again.

## The live interview

`Live` (`src/features/interview/live.js`) owns the ongoing interview; `features/interview/interview.screen.js` only shows `Live.L` and calls Live. `Live.subscribe(fn)` gets `'phase'`, `'stream'`, `'start'`, `'plan'`, `'drop'`.

- **Phases** (`Live.L.phase`): `loading` (resuming), `planning`, `wait` (AI thinking), `stream`, `answer`, `failed` (`L.fail = {kind: 'wait'|'long'|'error'|'setup', err, retry, name}`), `done` (the interviewer said goodbye), `reporting` (ended; the scorecard is next).
- **Start**: Prepare opens `#/interview?start=1`. The screen asks first if an interview is unfinished (Continue / Discard and start the new one), else `Live.begin()` (reads `GET /api/settings`, resolves Auto style, `PUT /api/interview` status `planning`, then the plan, then `live`). The address drops `?start=1`, so a reload continues.
- **Resume** (INT-19): `#/interview` with `GET /api/interview` → `Live.resume(doc)`. Last turn from the user → the AI is asked again; else it is the user's turn. The typed draft is kept per tab (sessionStorage `rehearse-draft-<id>`). In a points interview `pointsBack()` first repairs a state that is one turn behind the saved turns (`C.catchUpPoints`: a crash between the two saves), so no covered point is lost.
- **Saving**: every write goes through one queue in order, never blocking the interview: the user turn, the judgement (the same turn again), the AI turn, then the state. The state also carries `aiCalls` (`{provider: {model, calls}}`, for the scorecard's `ai`, `C.aiUsed`) and `settings.styleChosen` (the style before Auto was resolved). While the clock runs the state is saved every 30 s (`Live.heartbeat`).
- **Timer** (INT-34): `Live.activeMs()` counts only in `answer` and `stream` and while the screen is open (`Live.setVisible`); `state.activeMs` is saved with it. `Live.answerMs()` is the time on the current answer (turn `seconds`).
- **From my notes**: sections get keys `c1…` (`sectionRefs`), the plan sees titles only; before an AI turn where moving on is allowed and likely (first turn, intro phase, or after one follow-up) the next topic's questions are made from its sections (`buildTopicPrompt`), and a current topic still not ready is filled too. Each turn gets the current topic's text (`GET /api/sections?ids=`).
- **Voice, breaks, sleep, offline (F8)**: pure parts in `features/voice/voice.logic.js` (signs, sleep, break offer, voice list, speech chunks), the page side in `features/voice/voice.js` (`Voice.speak`, `Voice.mic`; tests replace them on `Rehearse.Voice`).
  - **Fixed lines** ("Take your time.", "Welcome back…", break marks, the break offer) are saved as turns with **`fixed`** set (`quiet`, `welcome`, `break`, `offer`) and `move: 'repeat'`. They never go to the AI (`eng()` in features/interview/live.js filters them), `C.pieceTurns` skips them, and **F9 must keep skipping them** (`answerTurns` already only reads `who: 'me'`). Say it simpler is a normal AI turn (`move: 'rephrase'`).
  - **Phase `break`**: `Live.takeBreak()` / `Live.endBreak()`; state `onBreak` is saved, a reload returns to the break screen. Sleep (`Live.tick()`, once a second from the screen): a jump of `Date.now` against `performance.now` over 20 s = sleep, treated like a break; an unfinished AI call is started again.
  - **Offline**: `failed()` makes kind `offline` when every AI failed with a network error and `navigator.onLine` is false; the `online` event retries by itself.
  - **Voice on/off and speed** (`Live.setVoice`) change the interview copy of the settings and `PUT /api/settings` (`voiceOn`, `rate`).
  - The mic stops while the interviewer speaks and starts again after; the first press shows the voice notice (`micNoticeShown` in app state).
- **The scorecard (F9)**: `Live.finish()` (End, or "See your scorecard" after the goodbye) sets status `reporting` and `state.endedAt` (the scorecard's `at`), then `Live.report()`:
  1. no answer at all → `L.rep = {empty: true}` (the screen offers Discard; no AI call);
  2. `L.rep = {pieces, doing, fail, stats}`; `stats` (no AI) show at once;
  3. each piece not in `L.parts` (`opening`, `topic-<i>`): `buildPiecePrompt` (From my notes: the topic's sections as `excerpt`) → `AI.run({job: 'report'})` with `normalizePiece` as `accept` → `PUT /api/interview/parts/{key}` and the state (with `aiCalls`) at once;
  4. `final` the same way (`accept` needs an `overall`);
  5. `GET /api/progress` → `C.pastFromProgress` → `C.assembleScorecard` → wait for every queued save → `POST /api/scorecards` (no save is queued after it, `L.posting`) → `Live.drop()` → emit `'saved'` (`Live.lastSaved` is the id).
  A failure sets `L.rep.fail` (`failInfo`: same kinds as the turn: `wait` retries by itself, `offline` on `online`, `setup`, `error`); `Live.retry()` calls `report()` again, which skips finished pieces. A reload with status `reporting` resumes into `report()`.
- **The screen while it builds**: `ivReportHtml` (`.ivr`, board States "Building the scorecard") replaces the interview layout when the phase is `reporting` (the screen calls `refreshRoute()` on that phase). `'report'` events repaint only `[data-r=build]`. On `'saved'` it opens `#/reports/<id>`; on another screen a toast "Your scorecard is ready. · Open it" (bottom of `features/interview/interview.screen.js`). F10 builds `#/reports/<id>`.

## Prepare and settings

`features/prepare/prepare.screen.js` reads `GET /api/settings` (normalized by `C.normalizeSettings`), saves with `PUT /api/settings` 300 ms after each change, and flushes on leaving. Settings fields are in `features/interview/plan.logic.js`; **`weak` is `{from: 'scorecard'|'home'|'chosen', ref, topics: [{subject, topic}]}` (at most 5), as in `docs/api/06-settings-and-ai.md`**; use `C.weakNames(settings)` for the plan prompt. "Practise weak topics" (F10) should `PUT /api/settings` with `type: 'notes', ask: 'weak', weak: {from: 'scorecard', ref: <id>, topics}` and then `navigate('#/prepare')`. Start saves and opens `#/interview?start=1`; F7 reads `ctx.query.start` and builds the interview from the saved settings. Scores of a question are 0–5; ratings on Home are 0–10 (`C.topicRatings`).

From my notes has no length list (`SETUP-14`): the estimate adds up `C.pointsOfChars` over the ticked sections. `loadSizes()` in `features/notes/notes.js` reads the section lists (sizes, no text) once per version of a note; until then the sections count as equally long.

## Conventions

- **Escaping.** Build HTML only with ``html`...` `` and put it in the page only with `setHtml(el, html`…`)`. Every `${value}` is escaped; nested `html```, arrays of them and `raw()` are not. `raw()` is only for our own fixed markup (icons). A test fails on any `innerHTML =`, `outerHTML`, `insertAdjacentHTML` outside `setHtml`.
- **Colours** only through tokens in `styles/tokens.css` (a test fails on hex/rgb/hsl colours anywhere else). A new token needs a light and a dark value (another test). Text on `--accent` is `--on-accent`. Check WCAG AA contrast for new pairs.
- **Motion** only moves, grows, fades or uncovers; no colour fading per element, no layout change while moving. `.view>.enter` settles a new screen in. Everything stops under `prefers-reduced-motion`.
- **UI text** in English; code comments in English and short.
- **No internet:** no `http(s)://` in any `src`, `href`, `url()`, `@import`, `fetch` (`tests/unit/source-rules.test.mjs` fails). Links to provider sites come from the API at run time.
- Ids from the API go into hashes through `href('reports', id)` (encoded).

## Talking to the server

Only through `api` (in `shared/api.js`), never `fetch` directly:

- `api.get(path, {query})`, `api.put(path, body)`, `api.post(path, body)`, `api.patch(path, body)`, `api.del(path)`. A reply is the JSON, **204 → `null`**. An error throws `ApiError` `{code, message, reason?, retryAt?, status}`; **`err.gone`** is true for 404 `not_found`. `api.find(path)` reads 204 and 404 as `null`.
- Every request sends `X-MI-Token` and `X-MI-Window`. The window id is kept per tab in `sessionStorage`, so a reload stays the writer.
- **Writer role (REL-08):** `start()` claims it (`POST /api/window`) before the router starts. While another window is the writer, data writes **wait** (nothing is sent) and the "Rehearse is already open in another window" screen covers the page; "Use this window" takes over and the waiting writes go out. Writes that store nothing (chat, PDF, runs, `POST /api/tts`, the window claim) never wait.
- **507 save_failed (REL-09):** the client keeps the request and sends it again after 3 s, 10 s, then every 30 s; the page shows "Not saved" in the top bar and a toast with "Try now". Screens just `await` the write; it resolves when it is saved.
- **403** reloads the page (at most once in 15 s). **409 data_too_new** shows a toast once.
- **Delete with Undo (REL-06):** `await deleteWithUndo('/api/notes/' + id, {text: 'Note deleted.', onUndone})` shows the 10-second "Undo · 9 s" toast; Undo calls `POST /api/undo/{undoId}` and then `onUndone` (default: `refreshRoute()`).
- **Chat:** `await api.chat({provider, tier, prompt | parts, images, signal, onText})` → `{text, provider, model, id}`. `onText({text})` gets the text so far. Errors are `ApiError` with the AI codes of `docs/api/07-chat.md` (`rate_limited` has `retryAt`; `err.text` is the unfinished text after a `\u0000` tail). Aborting `signal` sends `DELETE /api/chat/{id}` and throws `cancelled`.

## The interview engine (core)

All pure functions are in `src/logic.js`, imported as `C` (`import * as C from '../../logic.js'`; the page also puts them on `window.RehearseCore` for the browser tests). Screens own the network and the timer; the engine never calls the API. Data shapes follow `docs/database/01-items.md` ("Ongoing interview", "Scorecard"); turn fields are `n` (0-based, as `PUT /api/interview/turns/{n}`), `who`, `text`, `via` (`voice`/`typed`/`skip`), `isCode`, `seconds`, `words`, `phase`, `topic`, `judgement`.

1. **Plan** (once): `C.normalizeSettings(saved)`, style through `C.resolveStyle(style, appState.autoStyle)`. Industry: `buildPlanPrompt({s, resume})`. Reply → `C.normalizePlan(C.parseJSONLoose(text), opts)`. From my notes (since 2026-12-28, `INT-38`): `settings.untilDone` is set to true; each chosen section gets a short key (`c1`, `c2`…, kept as `sectionRefs` key → section id) and its text is loaded; `outline = C.outlineFor([{key, title}])`, `buildPointsPlanPrompt({s, outline})` (titles only). Reply → `C.normalizePointsPlan(json, {s, sections: [{key, title, note, text}], groups: outline.groups})`: the page cuts the text into parts, the AI only names their topics. Then `C.pointsState()` joins the state.
2. **Part start** (From my notes, NOTE-24): `C.partsToFill(plan, state, d.allowed)` names the parts whose points are needed before this turn; for each, `buildPointsPrompt({plan, index, excerpt: C.partExcerpt(part, byKey)})` → `normalizePoints` → `plan = C.fillPoints(plan, i, points)`, then make the directive again. `C.directive`, `C.buildTurnPrompt` and `C.applyTurnReply` below hand a points plan to `points.logic.js` by themselves. **Only for an interview started before 2026-12-28** (no `plan.by`): when a topic with `ready: false` starts, `buildTopicPrompt({s, plan, index, excerpt: C.excerptFor(topic.sections, byKey)})` → `normalizeTopicFill` → `plan = C.fillTopic(plan, i, fill)`. Do this before the turn that opens the topic (the state after `next_topic` tells which).
3. **Each turn**: `d = C.directive({settings, plan, state, turns}, elapsedMin, request?)` (`request: 'rephrase'` for Say it simpler), `C.buildTurnPrompt({s, plan, state, turns, diary, excerpt, resume, elapsedMin, directive: d, budget: C.promptBudget('turn', modelInfo)})` → `{prompt, tokens, dropped, over}` (log `dropped`; `over` means even the smallest form is too big). Stream with `C.liveSay(text)`; at the end `r = C.applyTurnReply({settings, plan, state, turns, diary}, text, d, elapsedMin)` → `{state, diary, judgement, turn, move}` (null = empty reply, show Try again). Put `judgement` on the last user turn (save that turn again), push `turn`. Repeat (INT-12), "Take your time" and "Welcome back" are fixed lines in `C.LINES`, no AI.
4. **Scorecard** (AI-30): `stats = C.answerStats(turns, englishHelp)` shows at once. For each `p` of `C.scorecardPieces(plan, turns)` except `final`: `buildPiecePrompt({s, plan, topic: p.topic, turns: C.pieceTurns(turns, p.topic), excerpt})` → `C.normalizePiece(json, {s, plan, topic, turns})` → `PUT /api/interview/parts/{p.key}`. Then `buildFinalPrompt({s, plan, pieces, stats, habits: C.countHabits(qs), corrections: C.mergeCorrections(qs), userTurns})` → `C.normalizeFinal`. Then `body = C.assembleScorecard({id, at, minutes, settings, interviewer, ai, plan, pieces, final, stats, turns, sectionRefs, sectionInfo, past, now})` and `POST /api/scorecards` with it (`{scorecard, coverage, noteIssues, revision, englishPatterns}`). `past` is `C.pastFromProgress(GET /api/progress, id)`: the last scorecards as `{at, overall, english, fillersPerMin, topics}` (a past topic's score is its questions' average × 2) for "Since last time". The saved transcript leaves out fixed lines. `Live.report()` in features/interview/live.js does all of this (see "The live interview").

## Add a screen

1. `src/features/<name>/<name>.screen.js`:
   ```js
   screen({
     path: '/reports/:id', tab: 'reports', title: 'Scorecard',
     async render(ctx) { const sc = await …; return html`<div class="wrap">…</div>`; },   // or {redirect: '#/…'}
     mount(el, ctx) { /* events: on(el, 'click', '[data-act="x"]', …) */ },
     unmount(el, ctx) { /* timers, listeners on window */ },
   });
   ```
   `tab` marks the top bar tab (`home`, `prepare`, `interview`, `reports`, `study`, or `settings` for the gear). The old screen stays until `render` resolves, so a screen is never blank; show a skeleton inside the screen for slow parts.
   Import what it uses at the top (`import {screen} from '../../shared/router.js';`, `import * as C from '../../logic.js';` …).
2. Add `import './features/<name>/<name>.screen.js';` to `src/main.js`, before the not-found screen. Remove its entry from `shared/not-found.screen.js` if it was a placeholder there.
3. Its CSS in `src/features/<name>/<name>.css`, using tokens and the shared components, and one `@import` line for it in `src/styles/index.css`.
4. Its pure parts in `src/features/<name>/<name>.logic.js`, with `export * from './features/<name>/<name>.logic.js';` in `src/logic.js`.
5. Run `npm test`, take screenshots in light and dark at 1280×800 and 1024×700.

## Routes

| Hash | Screen | Item |
| --- | --- | --- |
| `#/home` | Home | F14, F15 |
| `#/prepare` | Prepare: notes and setup | F5, F6 |
| `#/interview` | The live interview | F7, F8, F21–F23 |
| `#/reports`, `#/reports/<id>` | Reports list, one scorecard | F10 |
| `#/settings/ai`, `/voice`, `/data`, `/system` | Settings | F12, F13, F24 |
| `#/setup/free` | Free setup | F12 |
| `#/fix/<id>/<step>` | Fix my mistakes (`learn`, `explain`) | F16 |
| `#/revision`, `#/revision/session` | Revision list and session | F17 |
| `#/explain` | Explain practice (and the English patterns window from Home) | F18 |
| `#/answers`, `#/stories` | My answers, My stories | F19 |
| `#/study` | Study: the study timer and its plan (`STUDY-*`, 2026-12-26) | — |

Unknown hashes show "This page does not exist"; an empty hash goes to `#/home`.

## All checks at once (F25)

```sh
(cd frontend && npm test)
(cd backend && mvn -q -o package)                        # the jar, all JUnit tests
node frontend/tests/e2e/drive.mjs OUT/drive             # Milestone 1 end to end (own fresh server)
frontend/tests/e2e/all-flows.sh OUT/flows               # every *-flow.mjs, each on a fresh server (+ seed where needed), ~15 min
~/rehearse-front-night/serve.sh start --fresh && node frontend/tests/e2e/seed.mjs
node frontend/tests/e2e/shot.mjs --out OUT/shots --routes home,prepare,interview,reports,settings/ai,settings/voice,settings/data,settings/system,setup/free,revision,revision/session,explain,answers,stories --themes light,dark --sizes 1280x800,1024x700
```

`all-flows.sh` stops the server at the end. Look at the screenshots next to the boards; shot.mjs exits 1 on a script error, a CSP or console error, or sideways scroll. A class name is global: grep `src/**/*.css` before adding one (F25 found `.est` defined by both Prepare and Free setup, which made the Free setup text dark on dark).

## Fonts

`src/styles/fonts.css` points at `/fonts/*.woff2`. The font's notice is in `../THIRD-PARTY-NOTICES` (OFL 1.1, `fonts/OFL.txt`). The jar sends the Release 1 CSP (`font-src 'self'`, no `data:`), so the page loads the two files from `/fonts/`.

## Test handle

`window.Rehearse = {navigate, toast, openWindow, confirmWindow, setAiChip, api, deleteWithUndo, windowId, Live, AI}` lets test scripts drive the page through the DevTools protocol.

## Feature implementation reference

The sections below are for developers changing a specific feature. Each section points to the screen, core logic, styles, API calls, and browser check involved.

### Reports and the scorecard (F10)

**Screen**

- `features/reports/reports.screen.js`: `#/reports` (newest) and `#/reports/<id>`: past list at the left, one scorecard at the right (everything scoped under `.scr`, `features/reports/reports.css`).
- State `ctx.S`, one `paint()` redraws the right side.

**Layout**

- Top: Since last time, verdict, Top 3, Score by area, then (today only) the Mistakes strip (links `#/fix/<id>/learn|explain`, F16) and New topics for revision list (`POST /api/revision`);
- closed sections below.

**Actions**

- Recheck: `AI.run({job:'report', speed:'best'})` then `POST …/questions/{n}/recheck`.
- Practise weak topics writes settings and opens Prepare.
- Delete uses `deleteWithUndo`.

**Not yet there**

- Sections for coding/SQL/design (F21–F23) are not there yet.

**By question (SCORE-26, E4, 2026-12-23):** each question row shows What you said, How correct (score and missed), How you explained it (`explain.note`, checks, fix), Your English in this answer (`questions[].english`, absent on older scorecards) and A better way to say it.

- "How you explain" is `C.explainGroups(sc)` (one line per problem naming its questions, the habit's tip and phrase);
- "English mistakes" is `C.englishView(sc, patterns)` (the corrections grouped by pattern into "Your patterns" (`level: pattern` from `GET /api/english/patterns?status=all`), "New this time" (`C.samplesText`: "2 of 5 samples"), "Other corrections"; hidden patterns left out; every sample names its question or says "Question not recorded").
- The closed lines are `C.questionsLine`, `C.explainLine`, `C.englishLine`.
- `sectionHtml(…, {intro, next})` adds each section's first line and its "What to do next" line.
- "All your patterns" opens `HomeWindows.patterns`.
- The scorecard prompts ask for `explain.note` and tie English to its answer;
- `assembleScorecard` keeps `questions[].english`, gives `corrections[].questions` and sends `englishPatterns` samples with `why` and `question`;
- Explain it again sends `samples` and `question` (`C.patternsBody`).
- `reports-flow.mjs` checks all of this, plus an old-shape scorecard.

### AI settings (F12)

**Screens**

- `#/settings/ai` (list) and `#/setup/free` (first-run Free setup) share the Settings frame in `features/settings/settings.screen.js`;
- both mount `AiSettings` (`features/settings/ai-settings.js`), which repaints `[data-ai-root]` after every action.

**Backup list**

- The list is `C.effectiveChain(config)`: the saved chain, or (nothing saved) every ready provider;
- the first change saves the whole list with `PUT /api/ai/chain`.
- Ollama is always last.

**Keys and top bar**

- Saving a key → `POST /api/config`, then the model list is read and empty model slots are filled (`C.pickModels`).
- The top-bar chip is `refreshAiChip()` (features/ai/ai.js): on start, on each route (30 s cache) and 4 s after an AI call.

**First run**

- First run (`needsFirstRun`): no ready AI, empty chain, `firstRunDone` false → `#/setup/free`.

**Testing**

- Providers with a fixed internet address cannot be tested without internet: test keys with `custom`/`ollama` (editable base) and a fake server, as `ai-settings-flow.mjs` does.

### Settings: Voice, Data, System (F13)

**Screen**

- `features/settings/settings.screen.js` maps `#/settings/voice|data|system` to `SettingsParts.<part>` (and `#/settings/appearance` to `Appearance`, `features/settings/appearance.js`) (`features/settings/settings-parts.js`): `await load()` → state `S`, `html(S)` paints into `[data-part-root]`, `mount(el, S)` returns a destroy function.

**Voice**

- Voice saves `voiceOn`, `voice`, `rate` and `micOnDevice` (the switch is shown only when `Voice.mic.canOnDevice`) with `PUT /api/settings` 300 ms after a change (merged into the saved settings);
- "Hear the voice" uses `Voice.speak`;
- the mic test reads the level with Web Audio (`C.micVerdict`).
- The "Voice service" half is F24.

**Data**

- Data reads `GET /api/status` (`dataDir`, `migration.backup`) and the counts from the list endpoints;
- Open folder is `POST /api/data-folder/open`.

**System check**

- System check is `GET /api/system` shown through `C.systemView`.

**Testing**

- In browser tests use `innerText`, not `textContent` (the inline script text matches too).

### Home (F14)

**Files**

- `features/home/home.screen.js` (`#/home`, everything under `.home`, `features/home/home.css`, core `features/home/home.logic.js`).

**Data**

- `render` reads `GET /api/progress`, `/api/revision/summary`, `/api/revision?view=due`,\
  `/api/explain?days=14`, `/api/english/patterns?status=all` and one `/api/calendar` for the last 400 days (the streak, this month and every month the user can browse back to, with no further request);
- the state `ctx.S` is painted by pure functions of `S`.

**Screen behaviour**

- Empty Home (`C.isEmptyHome`, no scorecard) swaps the heading, adds "Three steps to start" and the empty cards.
- The (i) box under the revision counts and the month arrows repaint only their own block.
- Hooks for later items: `HOOKS` at the top of `home.js` (`open-score`, `open-speaking`, `open-subjects` for F15; `open-patterns` for F18).

**Browser check**

- Browser check: `tests/home-flow.mjs <out> seeded|empty`.

### Home windows (F15)

**Files**

- `features/home/home-windows.js` (`HomeWindows`) opens the windows behind Home's tiles;
- Home's `HOOKS` call it with its state `S` (`S.progress`).
- Pure parts are in core `core/charts.js` (tests `tests/charts.test.mjs`);
- CSS `features/home/home-windows.css`, every rule under `.win-layer`.

**Score chart**

- The score chart is one SVG: dots are evenly spaced by interview (oldest first), y is the full 0–10 scale, a dashed Strong line at 8, each dot an `<a href="#/reports/<id>">` with a tooltip `<g class="tt">` shown on hover and focus;
- a click on a link inside a window closes the window.

**Subjects**

- Subjects: `subjectsModel(progress)` (ratings 0–10 with the Prepare decay, weakest subject first and open, trend ▲ ▼ =);
- the pencil, drag-to-subject and drag-to-topic call `PATCH /api/topics/{id}` and `POST /api/topics/{id}/merge`, re-read `/api/progress`, and show a status line with Undo (not for merge).
- Closing after a change calls `refreshRoute()` so the Topics covered tile updates.

**Browser check**

- Browser check: `tests/home-windows-flow.mjs <out> [width height]` (needs a fresh seed each run).

### Fix my mistakes (F16)

**Files**

- `features/fix/fix.screen.js`: `#/fix/<id>/learn` and `#/fix/<id>/explain` (no step: opens the first step not done).
- Core `features/fix/fix.logic.js` (tests `tests/fix.test.mjs`): `learnCards(sc)` from `evaluation.learn`,\
  `explainItems(sc)` (the answers with `explain.better`; their English corrections are the merged corrections found in the answer text),\
  `fixSteps`/`fixBody` (the PUT body, both steps kept), `buildExplainCheckPrompt`/`normalizeExplainCheck` (one small AI call per try; the Length check is measured by the app),\
  `patternsBody` (POST /api/english/checks, key `q<n>-t<try>`),\
  `markNote`/`pickSection` (Open in notes: sections from `GET /api/sections`, the best fitting sentence is marked).

**Saving and AI**

- Learn saves `{cards, seen, position}` on each move;
- Explain saves `{answers, results:[{question, scores, skipped?, patterns?}], position}`.
- Try details are kept in memory only: a reopened answer shows its saved scores and offers "Explain it again" (starts over from the interview score).
- AI job is `check`.

**Browser check**

- Browser check: `tests/fix-flow.mjs <out>` (needs a FRESH seed; stubs /api/chat and /api/config; 19 checks).
- The seed has one Learn card and one Explain answer, so multi-card moves are only unit-tested.

### Revision (F17)

**Files**

- `features/revision/revision.screen.js` holds three screens: `#/revision` (list), `#/revision/session` and `#/revision/results`;
- CSS `features/revision/revision.css` (everything under `.rv`), core `features/revision/revision.logic.js` (tests `tests/revision.test.mjs`).

**List**

- The list reads `GET /api/revision?view=all` (tries included);
- the filters and rows are `C.revFilter`/`C.revRow` (`tryLines` replays the step rules for the "Every try" lines).

**Session and checking**

- The session reads `view=due`, leaves out items with an unchecked try (`C.sessionItems`),\
  reads the question aloud with `Voice` (settings `voiceOn`, `rate`),\
  and saves each answer when Next is pressed (`POST /api/revision/{id}/attempts` with `result: null`; a saved answer is read-only).
- A part is 10 questions (`C.REV_PART`): `finishPart()` builds one prompt (`C.buildRevisionCheckPrompt`),\
  runs `AI.run({job:'check'})`, posts `C.normalizeRevisionCheck`'s results to `POST /api/revision/results`,\
  and keeps each answer's `C.revOutcome` (before → after) in `Done.outs` for the results screen.
- If no AI answers, the answers stay saved and the end card offers "Check them now";
- answers of earlier sessions that still wait (AI-31) are checked from the banner or the empty screen (`checkEntries`).

**Browser check**

- Browser check: `tests/revision-flow.mjs <out> [w h] [fail]` (fresh seed; `THEME=dark`; stubs /api/chat and /api/config).

### Explain practice and English patterns (F18)

**Files**

- `features/explain/explain.screen.js` (`#/explain`, reuses the `.fix` / `fx-` styles of Fix my mistakes), core `features/explain/explain.logic.js` (tests `tests/explain.test.mjs`, 9).

**Daily practice**

- `render` reads progress, the patterns, today's day (`GET /api/explain/{date}`);
- with no day yet it picks 3 prompts without AI (`C.pickPrompts`: a poorly explained answer from the newest 3 scorecards, one of My answers / stories, a recent topic; starters before the first interview) and starts the day with `PUT /api/explain/{date}` `{focus, prompts}`.
- Each try is one `AI.run({job:'check'})` with `C.buildPracticePrompt` / `C.normalizePracticeCheck`, saved with `POST …/tries` (the server counts the English patterns).
- No AI free → the try is saved with `check: null` and shown as waiting;
- "Check them now" fills it with `POST …/tries/{prompt}/{n}/check`.
- Resume after a reload: `C.resumeAt(day)` (next prompt, or the result of a prompt with only its first try).
- "Stop for now" → status `stopped`, all prompts done → `done`.
- Skipping is not stored (a skipped prompt is just one without tries; after a reload the day continues after the highest prompt with tries).

**English patterns window**

- The English patterns window is `HomeWindows.patterns({onChange})` (features/home/home-windows.js, CSS in `home-windows.css`, groups from `C.patternGroups`): Home's `open-patterns` hook and the "See your English patterns" button on the summary open it;
- "Not a mistake" is `PUT /api/english/patterns/{id} {hidden}` with a 10-second Undo line.
- Today's focus also shows small in the interview (`[data-r=focus]` in `ivLayoutHtml`, read once from progress + patterns, no AI).

**Browser check**

- Browser check: `tests/explain-flow.mjs <out> [w h]` (fresh seed each run; `THEME=dark`; stubs /api/chat and /api/config).

**Cleanup**

- The mic code is now copied in `fix.js`, `revision.js` and `explain.js`: a shared helper is a good cleanup.

### My answers and My stories (F19)

**Files**

- `features/answers/answers.screen.js` registers `#/answers` and `#/stories` (one loop, `ctx.S.mode`), core `features/answers/answers.logic.js` (tests `tests/answers.test.mjs`), CSS `answers.css` (all under `.ma`).

**Data and saving**

- `render` reads `GET /api/my-answers` and then every item in full (the list leaves out `practice`),\
  the settings (company, experience), the resume projects (`C.resumeProjects`: headings under a "Projects" heading) and,\
  for stories, `GET /api/progress` for the competency grid (`C.competencyRows`).
- The list is built by `C.answerItems` (fixed questions + resume projects + saved extras; `rec` is the saved item or null) and `C.storyItems` (the 8 kinds + other saved stories);
- a record is only created on the first save (the words box on blur, or Write).
- Saves go through one queue in `save()`.

**AI calls**

- AI calls: `C.buildAnswerPrompt` → `{answer, keyPoints}`;
- `C.buildStoryPrompt` → first `{questions}` (≤ 3, shown as step 2) then `{parts, keyPoints, competencies}`;
- `C.buildTryPrompt` → `{keyPointsHit, partsHit}`, saved with `POST /api/my-answers/{id}/practice` (`C.tryBody`: seconds, hits, fillers counted in the page).
- All through `AI.run({job: 'answer'})`;
- the resume goes through `C.scrubContacts` first (PRIV-09).

**Story rule**

- A story is Ready only with an Action and a Result.

**Browser check**

- Browser check: `tests/answers-flow.mjs <out> [w h]` (fresh seed each run; `THEME=dark`; stubs /api/chat and /api/config).

### Big notes (F20)

**Core logic**

- Core `features/notes/chapters.logic.js` (tests `tests/chapters.test.mjs`): `classifyFolder` (dropped files → notes and skipped with reasons),\
  `folderPlan` (same `source` → `PUT`, others `POST`, missing old ones kept),\
  `folderProgress`, and the Chapters tree: `chapterModel(sections, coverageSections)`,\
  `chapterSetUse` (chapter ↔ parts rule), `chapterVisible`, `chapterStats`,\
  `chapterCover`.

**Page**

- Page: `addFolder(list)` in `features/notes/notes.js` (list = `[{path, file}]` from `webkitdirectory` or `walkEntries` of a dropped directory; one progress window; per file `withPending` → `noteFromFile` → `source` = path, `folder` = folder name) and `openChapters(noteId)` in `features/notes/chapters.js` (titles only from `GET /api/notes/{id}/sections`, coverage from `/api/coverage`, `PATCH …/sections` with only the changed ticks).
- `NotesStore.chosen[noteId]` remembers the ticked count once the window was used;
- `chosenFor(n)` feeds Prepare's estimate.

**Class names**

- Class names: the tree uses `.chv` for its arrow (`.tw` belongs to home-windows.css).

**Browser check**

- Browser check: `tests/chapters-flow.mjs <out> <fixtures> [w h]` (fresh seed; fixtures dir holds `prep/` with a.md, sub/b.txt, books/java-book.pdf, HR.docx, pic.png, .hidden.md).

### Coding round (F21)

Core `features/coding/coding.logic.js` (tests `tests/coding.test.mjs`, 9): `pickProblems` (experience, recent ones left out, easier first),\
`attachProblems` (every problem gets its coding topic), `runBody` / `compactRun` / `runSummary` / `submitLine` (the short form of a run: for hidden tests only counts and the first failure, CODE-05),\
`codingPrompt` + `codingDirective` (what the interviewer is told, CODE-07),\
`editorKey` (Tab, Enter, Shift+Tab), `codingEntry` / `codingNoteAsk` (the scorecard's coding entry, SCORE-11).

- `clockText` shows "Time left" in a Coding round (CODE-09).

**Live** (features/interview/live.js, section "the coding round"): `chooseProblems` runs in `plan()` for `C.isCodingRound(s)` (bank list, last 4 coding scorecards' problems left out, `GET /api/problems/{id}` for each; fewer problems than asked is fine, the bank is small),\
`plan.problems` = copies without tests, `iv.coding = {problem, startedAt, lastRun, items}`.

- API for the screen: `Live.codingNow()` → `{index, topic, problem}`, `Live.codingItem()`, `Live.setCode(text)` (saved 3 s later with `PUT /api/interview/editor`, at once on Run, topic change and End), `Live.runCode('run'|'submit')`.
- Submit adds a user turn (`isCode`, `C.submitLine`) so the interviewer asks about it.
- `codeSwitch()` runs when the topic changes (old problem keeps its code and time, `endedMs`), `codeClose()` at End;
- `codingTimeUp()` (from `tick`) makes the interviewer wrap up when the time is up.

**Screen**: `features/coding/coding.js` (`cdProblemHtml`, `cdResultsHtml`, `cdEditorHtml`, `mountCodingPane(el)`), the layout switch is `ivLayoutHtml` (class `iv-cd`), CSS `features/coding/coding.css`.

- The editor is a textarea with a line-number gutter (no library);
- Escape then Tab leaves it.
- No silence/long-answer signs while a problem is on screen.
- Without a sandbox (`GET /api/run/status`) Run and Submit are off and a banner says what to install (CODE-10).

**Scorecard**: the piece prompt of a coding topic also asks for `codingNote` (approach, stated complexity, edge cases, quality, explained);

- `Live.codingEntries` builds `evaluation.coding` and `problems` (copies without tests).
- `assembleScorecard` now leaves `englishPatterns` out when no answer was explained (the API refuses `answers: 0`).

**Browser check** `tests/coding-flow.mjs <out>` (fresh server, no seed, 70 checks, ~40 s).

- **The night session's bwrap cannot start (no network namespace), so this test answers `/api/run/*` and `/api/problems` itself** (a fake bank of two problems, a fake runner);
- the real runs are covered by the backend tests.
- Try Run and Submit for real in the user's own app.

### SQL round (F22)

Core `features/sql/sql.logic.js` (tests `tests/sql.test.mjs`, 14): `sqlWanted` (From my notes, Industry Technical and Mixed),\
`sqlTopicIndexes` (plan topics with `kind: "sql"`, or a title that clearly says SQL),\
`pickSqlProblems`, `attachSql` (a topic gets `sql: "q1"`, `plan.sqlProblems` = copies without data sets; an SQL topic without a problem becomes `talk`),\
`sqlRunBody` / `compactSqlRun` / `tableDiff` / `sqlSummary` / `sqlSubmitLine` (the short form of a run: sample tables kept, hidden sets keep only status and what they cover, SQL-04),\
`sqlPrompt` + `sqlDirective` (what the interviewer is told, SQL-07; the `problem` move is not offered in the last 5 minutes, SQL-01),\
`sqlNoteAsk` / `normalizeSqlNote` / `sqlEntry` (the scorecard's SQL account, SCORE-13).

- The plan prompt (features/interview/plan.logic.js) asks the AI to mark SQL topics `kind: "sql"`;
- the piece prompt takes `sqlAsk` and returns `sqlNote`.
- An SQL topic's questions stay ordinary `question`s (revisable).

**Live** (features/interview/live.js, section "SQL query problems"): `sqlChoose` runs in `plan()` for rounds where `C.sqlWanted(s)` (bank by experience, "junior" in From my notes, last 4 scorecards' problems left out).

- `Live.sqlNow()` is set from the moment the `problem` move was applied until the topic changes or the interview ends (`sqlSync` after every reply, `sqlClose`),\
  `Live.setQuery`, `Live.runSql('run'|'submit')` (`POST /api/run/sql`; Submit adds a user turn with `isCode` so the interviewer asks about it),\
  `Live.sqlItem()`.
- `iv.sql = {items}`;
- the query is saved in the editor file's `query` (`editorBody()` sends `code` and `query`).
- The coding panes share `L.running`, `L.runErr`, `L.runStatus` (`sql` flag).

**Screen**: `features/sql/sql.js` (`sqProblemHtml` with the tables docked under the statement, `sqResultsHtml` with Your result / Expected tables and the hidden-data chips, `sqBarHtml`).

- The interview layout always contains the coding panes (hidden by `sql.css` unless `.iv-cd`);
- `features/interview/interview.screen.js` `syncPane()` switches `.iv-cd` / `.iv-sql` and mounts or destroys the pane when Live emits `sql`.
- `features/coding/coding.js` branches on `Live.sqlNow()`.
- The scorecard has an "SQL query" section (`sqlBody` in reports.js).

**Browser check** `tests/sql-flow.mjs <out>` (fresh server, no seed, ~65 checks).

- **bwrap cannot start in the night session, so `/api/run/*` is answered by the test** (docs/api/11-sql.md shape);
- the real runs are covered by the backend tests.
- Try Run and Submit for real in the user's own app.

### Hands-on tasks and System design (F23)

Core `features/handson/handson.logic.js` (tests `tests/handson.test.mjs`, 11): `handsOnWanted` / `handsMaxMinutes` (only From my notes with the setting on; a task takes at most a third of a fixed-length interview, 5 to 20 minutes),\
`buildHandsPrompt` + `normalizeTask` (the AI's task: statement, starter, tests, reference solution; the first two tests are samples, the rest hidden),\
`handsRefBody` + `applyRefCheck` (the reference solution runs in the sandbox with `mode: "reference"`; tests it fails are dropped; fewer than 2 left, a text task or no sandbox means `runnable: false`, HANDS-04),\
`taskClock`, `handsPrompt` + `handsDirective` (what the interviewer is told, HANDS-05),\
`handsNoteAsk` / `handsEntry` (the scorecard's hands-on entry, SCORE-19).

- Design: `isLld` (under 3 years), `isDesignRound`, `LLD_STEPS`,\
  `normalizeDesign` + `designPlanLine` (the plan gives each design topic `design: {statement, facts, change, concurrency, deepDive}` so the story stays the same, SD-02),\
  `designPrompt` + `designDirective` (SD-04, SD-05), `nextDesignState` (the reply's JSON line may carry `step` 1–5 and `change: true`; saved in `state.designStep` / `designChange`),\
  `designNoteAsk` / `designEntry` (SCORE-12).
- `features/interview/turn.logic.js` leaves the `problem` move out of design topics and lets them run up to 14 follow-ups;
- `features/reports/score.logic.js` takes `handsAsk` / `designAsk` and `handsOn` / `design`.

**Live** (features/interview/live.js, sections "hands-on tasks" and "the System design round"): `handsMake(d)` runs in `turn()` when the `problem` move first becomes possible for a `handsOn` topic: one `plan`-job AI call, then the reference check;

- if the AI fails the topic gives up its task (`topic.handsOn = false`, the directive is made again).
- The task lives in `iv.handsOn.tasks[topic index]` with its item in `iv.handsOn.items`.
- **`codingNow()` also returns the task on screen (`hands: true`)**, so Run, Submit, `setCode`, saving, `codeSwitch` and the results all work as in the coding round;
- `itemOf` and `itemsFor` pick the right store.
- `Live.handsNow()`, `Live.handsClock()` (the task's own clock, shown in the bar and updated each second),\
  `handsTimeUp()` (from `tick`: at the end of the task's minutes the code is submitted as it is when it can run, and the interviewer is told to stop politely).
- Design: `Live.designNow()`, `Live.setDesignNotes()`;
- one notes box for the whole round (`L.designNotes`, saved as `editor.designNotes`, a new problem adds a `--- title ---` line);
- `designCtx` / `designPromptData` feed the directive and the prompt.

**Screen**: `features/handson/task.js` (`hoProblemHtml`, `hoBarHtml`, `sdProblemHtml`, `sdBarHtml`), branches in `features/coding/coding.js`, `ivLayoutHtml` and `syncPane` in `features/interview/interview.screen.js` (classes `iv-hands`, `iv-sd`), CSS `features/interview/system-design.css`.

- The design round always has the notes box (the editor with no gutter, no Run/Submit);
- the steps of low-level design show as small circles with the current step's name.

**Scorecard**: `reports.js` has a System design section (`designBody`) and the fuller Hands-on section.

- The scorecard's `problems` also gets a copy of each task without tests and solution.

**Browser check** `tests/handson-flow.mjs <out>` (fresh server + seed, ~75 checks, ~90 s; the fake AI and `/api/run/java` are answered by the test because bwrap cannot start in the night session).

### The voice service (F24)

Backend: `service/VoiceService` (the order, fallback and limits), `service/VoiceSettings` (`"tts"` in `config.json`), one `TtsProvider` class per service in `provider/voice/` (its voice list, audio and free amount), and `controller/VoiceController` (4 routes, no writer role needed).

- Services: `google`, `azure`, `sarvam`.
- Tests send requests to a fake service: set `REHEARSE_TTS_BASE_{ID}` (such as `REHEARSE_TTS_BASE_SARVAM`) to its address (only used by tests; the real addresses are fixed).

Page: `Voice` (features/voice/voice.js) has `loadService()` (called at start and after Settings saves), `service`, `fellBack`.

- `Voice.speak(text, {rate, voice, quiet, onEnd})` uses the service when one is chosen (line by line, next piece fetched while one plays) and the browser voice when it fails or for a minute after a failure (VOICE-03);
- a toast tells once, `quiet: true` skips it (Settings uses its own note).
- The service block of Settings › Voice is `serviceHtml` in features/settings/settings-parts.js.

`/api/tts*` never needs the writer role (core core/api.js `NO_STORE`).

- Browser check: `tests/voice-service-flow.mjs <out>` (starts its own fresh server with the fake service, 21 checks).

### The mic's speech service: Deepgram (VOICE-12, 2026-12-26)

Backend: `service/MicService` with `provider/mic/DeepgramStt` ( settings under `"stt"` in `config.json`, the key check and the credit left, one live WebSocket to Deepgram per answer, KeepAlive every 4 s, a stream with no audio for 30 s ends), `controller/MicController` (8 routes under `/api/stt`; no writer role needed, so `core/api.js` `NO_STORE` lists them). Tests point it at a fake with `REHEARSE_STT_BASE_DEEPGRAM`.

Page: `Voice.mic` (features/voice/voice.js) keeps its shape: `start(h, {onDevice, keyterms, lang})`, `stop()`, plus `service` ('local', 'deepgram' or 'chrome') and `loadService()` (called with `Voice.loadService()` and at each interview start, which also gives Deepgram its two tries again).

- With Deepgram ready, `start` records with `MediaRecorder` (webm/opus, 250 ms parts, sent in order to `POST /api/stt/streams/{id}/audio`) and reads `GET /api/stt/streams/{id}/words` line by line; `C.sttLine` turns a line into `onHeard(fin, interim, unsure)`, unsure words next to each other being one piece (`STT_UNSURE_BELOW`, draft 0.7).
- Any failure (open, a part, an error line, the words ending while the mic is on) moves the answer to Chrome's recognition with one toast; after two failures Chrome hears until `loadService()` runs again.
- The interview sends `C.micKeyterms` (topic, subject, section titles, the question's technical words); the other screens send none.
- Settings › Voice › Your mic: "Chrome (free) | Deepgram", then `sttHtml` (status, credit from `C.sttCredit`, ① Key with Check, Replace, Remove). Choosing Deepgram asks once about privacy (`C.MIC_NOTICE_DEEPGRAM`); the interview then skips Google's notice.
- Your voices (VOICE-08, changed on 2026-12-26 to look like Settings › AI): only the services above the browser voice are rows, then the browser voice (no arrows); the rest are chips in "Add a voice service" (`addVoiceHtml`, `data-vadd`, `data-act=vadd`), grouped by `ADD_VOICE_GROUPS` ("Free every month", "Free credit, once", "Paid"). Cartesia, ElevenLabs and Smallest.ai (VOICE-14) need nothing special in the page beyond `SVC_NOTE`, `VOICE_DESC` and the `period: 'paid'` line in `usageHtml`. Adding and "Remove from list" (`data-act=vremove`) only change `order` around `browser` (`place` in `mount`), so the backend did not change and keys stay saved.
- Limit tags (AI-42): `C.limitTag(limitEvery)` gives the row word ("Daily limit", class `ltag`) and the chip word ("daily", `small.ltag-s`); both pages read `limitEvery` from the backend. Settings › Voice is boxes like Settings › AI: `scard` Interviewer's voice, then `togetherHtml` (`[data-vcap]`, rows from `C.voicesTogether`, `[data-vcap-row=browser]` last), then `pbox vlist` Your voices and `pbox vadd` Add a voice service; the not-ready warnbox sits above them.
- Service voices (`features/voice/voice.js` `speakService`): up to `AHEAD` (3) pieces of a line are asked for while one plays, at least `SPACING` (1.1 s) apart; a row whose service reported a limit has `limitedUntil` and shows "Limit reached" (`C.ttsStatus`).
- Drag and drop (VOICE-08, AI-12): Settings › Voice rows have `[data-vgrip]`, the list is `[data-vlist]`, the chips box `[data-vadd]`; `C.placeVoice(order, id, at)` gives the new order and the voices that fell below the browser voice. Settings › AI uses `[data-ailist]` and `[data-aiadd]`; a dropped row only opens the usual remove confirm. A box that takes a drop gets `dz-over`.
- Deepgram's voice (VOICE-13): a fourth row in Your voices (`deepgram`, after the browser voice until moved up). The backend reads its key from the mic's settings, so saving the key in either place shows it in both (`reloadTts` and `reloadStt` read both). The mic's row is `data-row="mic-deepgram"`, so it never clashes with the voice row. `ACCENT` turns `en-GB` into "British" in the voice list, and `voiceOptions` groups Deepgram's voices by accent with `<optgroup>`. `dgCreditHtml` is the one Deepgram credit bar (`C.sttCredit`: mic seconds plus voice characters), shown under Your mic and in the Deepgram voice row, also below the browser voice.
- Browser check: `tests/e2e/mic-service-flow.mjs <out>` (its own fresh server, a fake Deepgram in Node for the mic, the check and the voice, Chrome's fake microphone, 26 checks).

### Voice and mic on local system (VOICE-15, VOICE-16, 2026-12-28)

- The backend lists `local` first under both `GET /api/tts/config` and `GET /api/stt/config`, with `needsKey: false`, `check` `ok` or `not_set_up`, and `setupCommand` while it is not set up. The first time it is found ready, the backend puts the voice first and chooses the mic once (`speech.placed`).
- Your voices: `localBody` gives ① Set up (done, or `setupHtml`: the command with Copy and Look again), ② Voice (`voiceStep`, shared with the key services) and ③ Hear it. `C.ttsStatus` says "Not set up"; `C.voicesTogether` marks it `unlimited`, so the box says "No limit". Its chip sits in the "On local system" group.
- Your mic: "Chrome (free) | On local system | Deepgram" (`S.sttPick`); `localMicHtml` is `data-row="mic-local"`. "On local system" is saved only once it is ready; until then the panel shows the command, and Look again (`data-act=local-again`) saves it once the setup is there.
- `Voice.mic`: with `use: "local"` ready, `start` loads `pcm.worklet.js` in an `AudioContext`, sends its PCM parts with `Content-Type: audio/L16; rate=16000`, and on Stop flushes the worklet, then ends the stream. The words come as final lines only, one per piece after a pause (no guesses). `serviceFor(lang)` is `chrome` for a Hindi answer, because the mic on local system hears English only. Failures fall back to Chrome with "Rehearse mic is not working, so the mic uses Chrome now." The interview shows Google's mic notice only when Chrome hears.
- Settings' mic test waits up to 15 s for the laptop's words (`micTest` `here`), because it loads the model the first time and writes at a pause.

### Listen to your answer (SCORE-29, 2026-12-28)

- `features/voice/answer-recorder.js`: the interview screen's `paintMic` calls `AnswerRecorder.on()` while the mic is on in the answer phase and Save my answers' recordings (`saveRecordings`, default on) is on, `off()` otherwise; it has its own `getUserMedia`, so it records whichever mic writes (Chrome, the laptop or Deepgram). A new answer, a phase change and leaving the screen `drop()` it.
- `Live.send` gets `recording: AnswerRecorder.take()` for a spoken answer, marks the turn `recorded: true, recordedMs`, and queues `PUT /api/interview/recordings/<n>?interview=<id>` (raw `audio/webm`); the scorecard POST waits for that queue. A failed upload is quiet: the answer keeps no Play.
- `score.logic.js` keeps `n` and `recordedMs` on the scorecard's answers; `scorecard.logic.js` `answerRecording(sc, q, recs)` gives `{n, len}` when the answer was spoken and its recording is in `GET /api/scorecards/<id>/recordings`.
- The scorecard's question shows `.qa-rec` under "Your answer": ▶ Play / ■ Stop (`data-act=play`), the length and "Your voice, kept on this computer". Play fetches the audio with the token and plays it from a `blob:` URL (CSP `media-src blob:`).
- Settings › Voice › Your mic: the switch `data-act=saverec` and "Kept now: N recordings, X MB." from `GET /api/recordings`.

### Words that were not clear (ENG-07, 2026-12-28)

- The interview screen keeps `micAll`, everything the mic wrote for the answer; `Live.send` saves it as the turn's `heard` when the sent text differs, and `assembleScorecard` keeps it.
- `reports.screen.js` `listenAgain`: the first time a scorecard with recordings opens while `GET /api/stt/config` shows `local` with `check: "ok"`, it asks `POST /api/speech/listen` for each recorded answer, one at a time ("Listening to your answers again on local system… 1 of 3"), then `C.clarityOf` and `PUT /api/scorecards/<id>/clarity`. It goes on if the screen is left; `setup` stops it quietly, so the section stays hidden.
- `clarity.logic.js` (drafts): a word counts when the user typed over the mic's word (`typed`), when the second listen heard another word in that place (`differs`), or heard it with confidence under 0.5 (`unsure`). Changed places longer than 3 words are rewrites and do not count; names (Title case inside a sentence, unless the interviewer said the word), numbers, fillers and short common words are left out; "hash map" = "HashMap". The same word in several places is one item with `times`; at most 10, the most frequent first.
- The scorecard's section **Words that were not clear** (its own section after English mistakes, because these are not mistakes): the word, why, its words around it, ▶ Your voice (`data-act=clip`: the recording decoded with `decodeAudioData`, played from 0.3 s before to 0.3 s after the word) and ▶ Rehearse voice (`data-act=sayword`: `Voice.speak(word, {service: 'local'})`).
- Home › Speaking: `C.speakingFigures` adds "Words that were not clear" (`speaking.unclearWords`) once any interview has it.

### Unsure mic pieces and pauses (E3, 2026-12-23)

**Unsure pieces**

- `features/voice/voice.logic.js`: `micResults` also returns `unsure` (final pieces under `UNSURE_BELOW` = 0.8, a draft; confidence 0 means "not given").
- The interview screen keeps those pieces for the answer;
- `unsureSegments(value, pieces)` finds them in order, so an edited piece loses its underline and typed text never has one.
- They are drawn by `.ans-mirror` (a layer behind the transparent textarea in `.ans-wrap`, same font and padding, scroll kept in sync) and are not stored.

**Pauses**

- `pauseMeter()` measures a spoken answer on the answer clock (`Live.answerMs()`, no breaks or waiting for the AI; reset while the interviewer speaks): `pauseBefore`,\
  `pauseInside` (sum of gaps of 2 s or more, `LONG_PAUSE_MS`) and `longPauses`,\
  saved on the turn by `userTurn({pauses})`;
- `answerStats` adds `longPauses`;
- `reportFigures` shows a "Pauses" row;
- the Speaking window has "Long pauses inside an answer".