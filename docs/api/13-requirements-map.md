# Requirements → endpoints

Every Release 1 requirement in [../product/](../product/README.md) is listed here: with the endpoints that serve it, under [Requirements that need no backend](#requirements-that-need-no-backend) (the page, the launcher, `install.sh` or a test script does it all), or in both when the page holds the rules and the backend only stores the result. P2 ideas are not in Release 1 and are not listed, except where the design already leaves room for them (end of this file).

"Page" means the app page in `frontend/` (`index.html` and its modules in `src/`); all endpoints are under `/api/` unless written otherwise.

## Notes (`NOTE-*`)

| ID | Endpoints |
| --- | --- |
| NOTE-01 | `POST /pdf`, `POST /notes` |
| NOTE-02 | `POST /notes` (`type: "text"`) |
| NOTE-03 | `POST /pdf`, `GET /pdf/{job}`, `GET /pdf/{job}/result` |
| NOTE-04 | `GET /pdf/{job}/result` (`scanned`), `POST /pdf/{job}/images`, `POST /chat` (images) |
| NOTE-05 | `POST /notes` (sections built in the page) |
| NOTE-06 | `GET /notes`, `PATCH /notes/{id}` |
| NOTE-07 | `DELETE /notes/{id}`, `POST /undo/{undoId}` |
| NOTE-08 | `GET`, `PUT`, `PATCH`, `DELETE /resume`, `GET /resume/sections`, `POST /notes/{id}/make-resume` |
| NOTE-09 | `POST /notes` (the demo notes are in the page) |
| NOTE-10 | `GET /notes` (the check itself is in the page) |
| NOTE-11 | `GET /notes/{id}/sections`, `GET /sections` |
| NOTE-12 | `GET /notes`, `PATCH /notes/{id}` |
| NOTE-13 | `POST /notes` (`folder`, `source`), `GET /notes?folder=` |
| NOTE-14 | `POST /pdf` (1,000 pages, parts), `POST /notes` (32 MB, 20,000 sections) |
| NOTE-15 | `POST /notes` (`level`, `parent`), `GET /notes/{id}/sections`, `GET /pdf/{job}/result` (`outline`) |
| NOTE-16 | `PATCH /notes/{id}/sections` |
| NOTE-17 | `GET /notes/{id}/sections` (titles only), `GET /sections` (one topic's sections) |
| NOTE-18 | `GET /coverage`, `POST /scorecards` (`coverage`) |
| NOTE-19 | `POST /pdf/{job}/images` (only the chosen pages) |
| NOTE-20 | `PUT /notes/{id}`, `GET /notes?folder=` |
| NOTE-22 | `POST /pdf`, `GET /pdf/{job}`, `GET /pdf/{job}/result` (`kind`, `skipped`), `DELETE /pdf/{job}` |
| NOTE-23 | `GET /sections` (the parts are cut in the page), `PUT /interview` (`plan`) |
| NOTE-24 | `POST /chat`, `PUT /interview` (`plan`) |

## Interview setup and voice (`SETUP-*`, `VOICE-*`)

| ID | Endpoints |
| --- | --- |
| SETUP-01 to SETUP-09, SETUP-13 to SETUP-16 | `GET`, `PUT /settings` |
| SETUP-10 | `GET`, `PUT /settings` (`speed`), `GET /config` (`chain`) |
| SETUP-11 | `GET`, `PUT /settings` (`voiceOn`, `voice`, `rate`), `POST /tts` |
| SETUP-12 | `GET`, `PUT /settings`, `GET`, `PATCH /app-state` (`lastType`) |
| VOICE-03 | `GET`, `POST /tts/config`, `GET /tts/voices`, `POST /tts` |
| VOICE-04 | `GET /tts/voices`, `POST /tts` (and the browser voices in the page) |
| VOICE-06 | The page only: the underline lives in the answer box; turns keep no unsure pieces (`PUT /interview/turns/{n}` stores the text as sent) |
| VOICE-07 | `GET /tts/config` (`usage`), `GET /tts/voices` (`type`, `free`), `POST /tts` (`rate_limited`, reason `free_limit`) |
| VOICE-08 | `GET`/`POST /tts/config` (`order`, `check`), `GET /tts/voices`, `POST /tts/check/{service}`, `POST /tts` (order and fall back) |
| VOICE-09 | — (the page only: Chrome speech recognition) |
| VOICE-10 | — (dropped: the page leaves robotic voices out) |
| VOICE-11 | — (the page only) |
| VOICE-12 | `GET`, `POST /stt/config`, `DELETE /stt/config/deepgram/key`, `POST /stt/check/deepgram`, `POST /stt/streams`, `POST /stt/streams/{id}/audio`, `GET /stt/streams/{id}/words`, `DELETE /stt/streams/{id}` |
| VOICE-13 | `GET`, `POST /tts/config` (`deepgram`, the mic's key), `GET /tts/voices?service=deepgram`, `POST /tts`, `POST /tts/check/deepgram` |
| VOICE-14 | `GET`, `POST /tts/config`, `GET /tts/voices`, `POST /tts`, `POST /tts/check/{service}` (`cartesia`, `elevenlabs`, `smallest`, `speechmatics`, `gemini`, `gnani`, `vartaloop`) |
| VOICE-15 | `GET`, `POST /tts/config` (`local`), `GET /tts/voices?service=local`, `POST /tts` |
| VOICE-16 | `GET`, `POST /stt/config` (`use: "local"`), `POST /stt/streams`, `POST /stt/streams/{id}/audio`, `GET /stt/streams/{id}/words`, `DELETE /stt/streams/{id}` |
| VOICE-17 | `GET /system` (`speech`); the helper (`speech/helper.py`, `speech/setup.sh`) is not an endpoint |

## Live interview (`INT-*`)

| ID | Endpoints |
| --- | --- |
| INT-01 | `POST /chat`, `GET /notes/{id}/sections`, `GET /resume/sections`, `PUT /interview` |
| INT-02, INT-03, INT-05, INT-06, INT-07, INT-09, INT-17, INT-22 to INT-30, INT-33, INT-36 | `POST /chat` (the rules are in the page's prompts) |
| INT-04 | `POST /chat`, `GET /sections` |
| INT-08 | `PUT /interview/turns/{n}` (`judgement`) |
| INT-10, INT-11, INT-15, INT-16 | `PUT /interview/turns/{n}` (`via`, `isCode`) |
| INT-14 | `DELETE /chat/{id}`, `POST /scorecards` |
| INT-18 | `POST /chat` (streaming), `POST /tts` |
| INT-37 | `DELETE /interview?practised=1` (marks the day, no scorecard), `GET /calendar` |
| INT-38 | `POST /chat`, `PUT /interview` (`plan`, `state.points`), `PUT /interview/turns/{n}` (`point`, `judgement.covers`) |
| INT-39 | `PUT /interview` (worked out in the page from `plan` and `state.points`) |
| INT-19 | `GET`, `PUT`, `DELETE /interview`, `PUT /interview/turns/{n}`, `PUT /interview/editor`, `PUT /interview/parts/{key}` |
| INT-20 | `POST /chat` (notes are set apart as data in the page's prompts) |
| INT-21 | `POST /chat` (error codes), `PUT /interview` |
| INT-31, INT-34, INT-35 | `PUT /interview` (`status: "paused"`, `activeMs`) |
| INT-32 | `PUT /settings` |

## Special rounds (`CODE-*`, `SD-*`, `SQL-*`, `HANDS-*`)

| ID | Endpoints |
| --- | --- |
| CODE-01 | `GET /problems`, `GET /problems/{id}`, `PUT /interview` (the problem copy) |
| CODE-02 | `POST /run/java` (hidden tests) |
| CODE-03 | `POST /run/java` (`mode: "reference"`) |
| CODE-04 | `PUT /interview/editor` |
| CODE-05 | `POST /run/java` |
| CODE-06 | `POST /run/java` (the sandbox) |
| CODE-07 | `POST /chat` (code and last Run in the page's prompt) |
| CODE-09 | `PUT /interview` (the problem's time, kept by the page) |
| CODE-10 | `GET /run/status`, `GET /system` |
| CODE-11 | `GET /problems`, `GET /problems/{id}` |
| CODE-13 | `POST /run/java` (`scale`) |
| SD-01, SD-02, SD-04, SD-05 | `POST /chat` (prompts in the page), `PUT /interview` (`plan`) |
| SD-03 | `PUT /interview/editor` (`designNotes`) |
| SQL-01 | `GET /problems?kind=sql` |
| SQL-02 | `GET /problems/{id}` (tables and sample rows) |
| SQL-03 | `PUT /interview/editor` (`query`) |
| SQL-04 | `POST /run/sql` |
| SQL-05 | `POST /run/sql`, `GET /run/status` (`sql`) |
| SQL-06 | `GET /problems`, `POST /run/sql` (`mode: "reference"`) |
| SQL-07 | `POST /chat` |
| HANDS-01 | `POST /chat` (plan), `PUT /settings` (`handsOn`) |
| HANDS-02 | `POST /chat`, `GET /sections`, `PUT /interview` (`handsOn`), `PUT /interview/editor` |
| HANDS-03 | `PUT /interview` (task time and start, kept by the page) |
| HANDS-04 | `POST /run/java` (`run`, `submit`, `reference`) |
| HANDS-05 | `POST /chat` |

## Scorecard and history (`SCORE-*`, `HIST-*`, `ENG-*`)

| ID | Endpoints |
| --- | --- |
| SCORE-01 to SCORE-04, SCORE-09 to SCORE-13, SCORE-16, SCORE-19 | `POST /chat`, `PUT /interview/parts/{key}`, `POST /scorecards`, `GET /scorecards/{id}` |
| SCORE-05 | `PUT /interview/turns/{n}` (`pauseBefore`, `pauseInside`, `longPauses` on spoken answers), `POST /scorecards` (`stats`, counted in the page), `GET /progress` (`speaking.pauseBeforeSecs`, `pauseInsideSecs`) |
| SCORE-06 | `PUT /interview` (`status: "reporting"`), `PUT /interview/parts/{key}`, `POST /scorecards` (507 on a failed save) |
| SCORE-08 | `POST /scorecards` (`turns`), `GET /scorecards/{id}` |
| SCORE-14 | `POST /scorecards` (`noteIssues`), `GET /notes/{id}` (`issues`), `PATCH /notes/{id}/issues/{issueId}`, `GET /sections` |
| SCORE-15 | `GET /progress`, `POST /scorecards` (`sinceLast`) |
| SCORE-17 | `PUT /interview/parts/{key}`, `GET /interview` (`parts`) |
| SCORE-18 | `POST /chat`, `POST /scorecards/{id}/questions/{n}/recheck` |
| SCORE-20, SCORE-21, SCORE-23 | `POST /chat`, `PUT /interview/parts/{key}`, `POST /scorecards` (`questions[].explain`, `redFlags`), `GET /scorecards/{id}` |
| SCORE-22 | `POST /scorecards` (`communication.habits`), `GET /progress` (`habits`) |
| SCORE-24 | `POST /chat`, `POST /scorecards` (`competencies`), `GET /progress` (`competencies`) |
| SCORE-25 | `GET /scorecards/{id}`, `GET /revision`, `POST /revision` |
| SCORE-26 | `POST /chat`, `PUT /interview/parts/{key}`, `POST /scorecards` (`questions[].english`, `questions[].explain.note`, `english.corrections[].questions`), `GET /scorecards/{id}`; the summing up by question is in the page |
| SCORE-27 | `PUT /scorecards/{id}` (the page keeps `wrong` in each question; the server checks only the form) |
| SCORE-28 | `PUT /interview/parts/{key}` (one piece per part), `POST /scorecards` (`evaluation.topics` joined by topic in the page) |
| SCORE-29 | `PUT /interview/recordings/{n}`, `PUT /interview/turns/{n}` (`recorded`), `POST /scorecards` (moves them), `GET /scorecards/{id}/recordings`, `GET /scorecards/{id}/recordings/{n}`, `GET /recordings`, `DELETE /scorecards/{id}`, `DELETE /interview` |
| HIST-01, HIST-05 | `GET /scorecards` |
| HIST-02 | `GET /scorecards/{id}` |
| HIST-03 | `DELETE /scorecards/{id}`, `POST /undo/{undoId}` |
| HIST-04 | `GET /scorecards/{id}`, `PUT /settings` (`ask`, `weak`), `POST /chat` |
| ENG-01, ENG-03 to ENG-06 | `POST /chat`, `POST /scorecards` (`evaluation.english`, `revision`) |
| ENG-02 | `POST /chat`, `POST /scorecards` (`evaluation.english.patterns`, `englishPatterns` with every sample), `GET /english/patterns` (`level`, `sampleCount`: "Your patterns" and "New this time") |
| ENG-07 | `PUT /interview/turns/{n}` (`heard`), `POST /speech/listen`, `GET /scorecards/{id}/recordings/{n}`, `PUT /scorecards/{id}/clarity`, `POST /tts` (`local`) |

## Progress (`PROG-*`)

| ID | Endpoints |
| --- | --- |
| PROG-01, PROG-04 to PROG-09 | `GET /progress` (ratings, labels, trends and charts computed in the page) |
| PROG-02 | `GET /topics`, `POST /topics`, `POST /scorecards` (topics named in it) |
| PROG-03 | `PATCH /topics/{id}`, `POST /topics/{id}/merge` |
| PROG-11 | `GET /progress` (`competencies`), `GET /my-answers?kind=story` |

## Daily practice (`DAILY-*`)

| ID | Endpoints |
| --- | --- |
| DAILY-01 | `GET /revision/summary`, `GET /revision?view=due`, `GET /progress`, `GET /calendar` |
| DAILY-02 | `PUT /settings` (`ask`, `weak`) |
| DAILY-03 | `GET /english/patterns?level=pattern` (`chart`), `GET /progress` (`habit`, `habits`) |
| DAILY-05 | Dropped (the warm-up, 2026-12-21) |
| DAILY-04 | `GET /progress`, `PATCH /app-state` (`autoStyle`) |
| DAILY-06 | `PUT /scorecards/{id}/fix`, `GET /scorecards` (`fix`) |
| DAILY-07 | `POST /chat` (with the scorecard), `GET /sections` ("Open in notes") |
| DAILY-09 | `PUT /scorecards/{id}/fix`, `POST /english/checks` (`where: "explain_again"`) |
| DAILY-10 | `POST /scorecards` (`revision`, `story`), `POST /revision`, `GET /revision`, `GET /revision/{id}`, `POST /revision/{id}/attempts`, `DELETE /revision/{id}` |
| DAILY-11 | `GET`, `POST /my-answers`, `GET`, `PUT`, `DELETE /my-answers/{id}`, `GET /resume/sections`, `POST /chat` |
| DAILY-12 | `POST /my-answers/{id}/practice`, `POST /chat` |
| DAILY-13 | `POST /chat`, `POST /scorecards` (`stats.englishHelp`, `revision`) |
| DAILY-14 | `GET /calendar` (with `study`, `STUDY-15`) |
| DAILY-15 | `GET /revision?view=due`, `POST /revision/{id}/attempts`, `POST /revision/results` (`parts` for a story), `GET /revision?view=waiting`, `POST /chat` |
| DAILY-17 | `POST /scorecards` (`englishPatterns`), `POST /english/checks`, `POST /explain/{date}/tries` (`check.corrections`), `GET /english/patterns` (`level`, `chart`, `sessions`), `GET /english/patterns/{id}` (every sample), `PUT /english/patterns/{id}` |
| DAILY-18 | `GET /explain`, `GET /explain/{date}`, `PUT /explain/{date}`, `POST /explain/{date}/tries`, `POST /explain/{date}/tries/{prompt}/{n}/check`, `GET /calendar` |
| DAILY-19 | Dropped on 2026-12-28: no endpoints |
| DAILY-16 | `GET`, `POST /my-answers` (`kind: "story"`), `GET`, `PUT`, `DELETE /my-answers/{id}`, `POST /my-answers/{id}/practice` (`partsHit`), `POST /chat` |

## Study timer (`STUDY-*`)

| ID | Endpoints |
| --- | --- |
| STUDY-01 | `GET /study` |
| STUDY-02 | `GET /study` (the chip is the page's) |
| STUDY-03 to STUDY-06 | `PUT /study/setup` (the plan's rules and the fit check are the page's) |
| STUDY-07 | `GET /study` (`run`) |
| STUDY-08 | `POST /study/plans`, `GET /study/plans/{id}`, `DELETE /study/plans/{id}`, `POST /undo/{undoId}` |
| STUDY-09 to STUDY-12 | `PUT /study/run`, `DELETE /study/run` (the timer runs in the page) |
| STUDY-13 | `PUT /study/setup` (`sounds`; the tones are made in the page) |
| STUDY-14 | `PUT /study/run` (`missed`) |
| STUDY-15 | `PUT /study/days/{date}`, `GET /calendar` (`study`), `GET /study` (`studyToday`) |
| STUDY-16 | `GET /study`, `PUT /study/run` |
| STUDY-17 | The launcher's Chrome flags (no endpoint) |

## AI (`AI-*`)

| ID | Endpoints |
| --- | --- |
| AI-01 | `GET /config`, `POST /chat` |
| AI-02 | `POST /chat` (`claude-code`) |
| AI-03 | `GET`, `POST /config` (`hasKey`, never the key), `DELETE /config/{provider}/key`, `DELETE /config/{provider}` |
| AI-04 | `GET /models` |
| AI-05 | `POST /config` (`base`) |
| AI-06 | `POST /chat` (`tier`) |
| AI-07 | `POST /chat` (streaming) |
| AI-08 | `POST /chat` (error codes and messages) |
| AI-09 | `GET /config` (`vision`), `GET /models` (`info.vision`), `POST /chat` (`setup` error) |
| AI-10 | `GET /config` (`ready`, `notReady`, `help`) |
| AI-11 | `DELETE /chat/{id}` |
| AI-12 | `PUT /ai/chain`, `GET /config` (`chain`), `DELETE /config/{provider}` |
| AI-13 to AI-16, AI-21 | `POST /chat` (error codes; the chain runs in the page) |
| AI-17 | `GET /ai/usage` (`pausedUntil`), `POST /chat` (`retryAt`) |
| AI-18 | `GET /config`, `GET /ai/usage` |
| AI-19 | `POST /chat` (`X-Rehearse-Provider`, `X-Rehearse-Model`), `POST /scorecards` (`ai`) |
| AI-20 | `POST /chat` (`ollama`, `num_ctx`), `PUT /ai/chain` (Ollama last) |
| AI-26 | `GET /ai/usage` |
| AI-27 | `POST /chat` (`parts` with `stable`) |
| AI-28 | `PUT /interview` (`diary`) |
| AI-29 | `GET /models` (`info.context`) |
| AI-30 | `PUT /interview/parts/{key}`, `GET /sections` |
| AI-31 | `GET /ai/usage`, `POST /chat` (`retryAt`), `GET /revision?view=waiting` |
| AI-32 | `GET /ai/usage`, `PUT /ai/limits/{provider}` |
| AI-33 | `GET /config` (`free`, `freeNote`, `keyUrl`, `freeSetup`), `PUT /ai/chain` |
| AI-34 | `GET /ai/usage` (tokens) |
| AI-35 | `POST /chat` (`upstream_error` with reason `network`) |
| AI-36 | `POST /config/{account}/accounts`, and every config, chain, usage and limit endpoint keyed by account |
| AI-37 | `POST /config/providers`, `DELETE /config/{provider}` |
| AI-38 | `POST /ai/test/{account}`, `GET /config` (`checked`, `limitsUrl`), `GET /models` (`info.free`) |
| AI-39 | `POST /chat` (the next working model of the same account, `X-Rehearse-Model`) |
| AI-41 | `GET /ai/usage` (`limit.source: "learned"` with `limit.samples`; samples kept in `ai-usage/<account>.json`), shown in AI settings and the top bar's ring |
| AI-42 | `GET /api/config` (`limitEvery` per provider), `GET /api/tts/config` (`limitEvery` per voice service) |
| AI-40 | `POST /config` (Cloudflare's `base` must be the Workers AI address with a 32-character account ID, else 400), `GET /config` (`notReady: "no_base"` until then) |

## App, privacy, security, reliability

| ID | Endpoints |
| --- | --- |
| APP-02 | `GET /health` (page route) |
| APP-03 | `GET /ping` |
| APP-04, APP-05 | every request (port, Host, token, Origin) |
| APP-10 | every request (`server_error`, the log) |
| APP-12 | `GET /status` (`dataDir`), `POST /data-folder/open` |
| APP-14 | `GET /system`, `GET /run/status` |
| APP-15 | `GET`, `PATCH /app-state` (`theme`) |
| PRIV-01 | every data endpoint (the data folder) |
| PRIV-02 | `POST /chat`, `POST /tts` |
| PRIV-04 | `POST /chat` (`claude-code` with no tools and no history) |
| PRIV-05 | `GET`, `PATCH /app-state` (`micNoticeShown`), `GET`, `PUT /settings` (`micOnDevice`) |
| PRIV-06 | `GET /fonts/*` (page route), the CSP, `POST /pdf` |
| PRIV-07 | the log rules ([12-system.md](12-system.md#the-log-priv-07)) |
| PRIV-08 | `GET /config` (`training`) |
| SEC-01 to SEC-04 | every request ([README.md](README.md#security-checks-on-every-request)) |
| SEC-05 | `GET`, `POST /config`, `GET`, `POST /tts/config` (keys never returned) |
| SEC-06 | every request (id rule, size limits) |
| SEC-08 | `POST /run/java`, `POST /run/sql`, `GET /run/status` |
| REL-01, REL-02 | every write (temp file, then rename), `PUT /interview` |
| REL-03 | `PUT /interview/parts/{key}`, `POST /scorecards` |
| REL-04 | every request |
| REL-06 | every `DELETE` that returns `undo`, `POST /undo/{undoId}` |
| REL-07 | `GET /status` (`migration`, `readOnly`), the start-up check |
| REL-08 | `POST /window`, the `X-MI-Window` header, `GET /ping` |
| REL-09 | every write (507 `save_failed`) |
| REL-10 | `POST /pdf`, `GET /pdf/{job}` (parts), `GET /pdf/{job}/result` (`failed`) |
| PERF-02 | `POST /chat` |
| PERF-03 | `GET /notes`, `GET /scorecards` (small summary files) |
| PERF-04 | `POST /pdf` (background job) |
| PERF-05 | `POST /run/java`, `POST /run/sql` |
| MAINT-04 | this folder |

## Requirements that need no backend

These are done entirely by the page, the launcher, `install.sh`, or a test script. The backend has no endpoint for them (the launcher is part of the jar, but it is not an endpoint).

| ID | Where it lives |
| --- | --- |
| SETUP-02 to SETUP-09 (their rules), VOICE-01, VOICE-02, VOICE-05 | The page: setup choices, browser voices, speech recognition in en-IN and hi-IN. The settings are only stored through `PUT /settings`. |
| INT-12, INT-13, INT-26, INT-27 | The page: Repeat without AI, Skip, the long-answer and silence signs, "Take your time" |
| SCORE-07 | The page: "Copy report" |
| DAILY-08 | Dropped (2026-12-20) |
| PROG-10 | Dropped (2026-12-20) |
| ENG-05 | The page's Practice mode prompt (`POST /chat` only) |
| APP-01, APP-07 | The launcher and `install.sh`: menu entry, icon, `--class=Rehearse`, its own Chrome profile |
| APP-06, APP-08, APP-09, APP-11, APP-16, APP-17, APP-18 | The page: screens, layout, toasts, the Coding screen, motion, card colours and the logo, themes |
| APP-13 | `install.sh` |
| PRIV-03 | Nothing to build: the backend makes no call except to the chosen AI and voice service |
| PRIV-09 | The page removes contact details from the resume text before building a prompt |
| SEC-07 | The page's prompts (with `INT-20`) |
| REL-05 | The server's idle timer uses a monotonic clock (no endpoint) |
| PERF-01 | The launcher (start the server, open the window) |
| PERF-06 | The page: the explain checks stream through `POST /chat`, so their first line shows quickly |
| A11Y-01 to A11Y-03 | The page |
| AI-22 to AI-25 | The AI test set and its script, run by hand (uses `POST /chat` like the page) |
| CODE-08, CODE-12 | Rules for the problem bank's content (Java only; our own words) |
| MAINT-01 to MAINT-03 | How the code is written and tested |

## Room left for later ideas

- `P2-05` (export and import), `P2-20` (Drive backup): the data folder is plain files, and keys are apart, so both can copy the folder.
- `P2-03` (our own voice service): now `VOICE-15` to `VOICE-17` (Release 2, 2026-12-28), the id `local` in [08-voice.md](08-voice.md).
- `P2-16` (more languages): `POST /run/<language>` next to `POST /run/java`.
