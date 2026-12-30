# Features: what is built and what is left

Every requirement of the [product document](product/README.md), grouped by feature, with its status today. The requirement texts live in `product/`; this file only says how far each one is.

Status marks: ✓ built · ◐ partly built · 🧪 built, needs a real-world test (real keys, the sandbox on this machine, measuring) · ☐ to do · ✗ dropped · ⏭ later (after Release 1) · → moved into Release 1.

State on 2026-12-27, checked against the code (on 2026-12-28 only the lines for From my notes were updated): a requirement whose ID is not named in the code was looked up by what it does.

## Where we are

- **Last finished (2026-12-27):** the backend split into controllers, services and repositories for every feature; `/api/store` and its import removed; Cut from the end in the study timer stops at the finish time.
- **Now (2026-12-28):** Release 2, at the user's word: the local engine, voice and mic first (`VOICE-15` to `VOICE-17`), then recordings (`SCORE-29`) and clear words (`ENG-07`); the reminder (`DAILY-19`) was dropped the same day.
- **Also waiting:** From my notes until every point is covered (`SETUP-14`, `INT-38`; built on 2026-12-28) passed its browser checks with a note of 3,300 words and a fake AI; it needs a try with a real AI.
- **Then (suggested):** real interviews on free AI with real keys (`AI-01`, `AI-36`, the AI tests `AI-22` to `AI-26`), then the coding, SQL and design parts of the scorecard screen (`SCORE-11` to `SCORE-13`) and "How do I say this in English?" (`DAILY-13`).
- **Paused at the user's word:** "Add your own service" for the voice (see `product/12-open-questions.md`).

## Summary

What the columns mean: **Total** is how many requirements the feature has; **Built** (✓) works in the app; **Partly** (◐) works but a part is missing; **Needs a real test** (🧪) is built but not yet tried for real (real keys, the sandbox on this machine, measuring); **To do** (☐) is not built; **Dropped** (✗) was decided against.

| Feature | Total | Built ✓ | Partly ◐ | Needs a real test 🧪 | To do ☐ | Dropped ✗ |
| --- | --: | --: | --: | --: | --: | --: |
| [Notes and the resume](#notes-and-the-resume) (`NOTE-`) | 23 | 19 | 2 | 1 | 1 | 0 |
| [Interview setup (Prepare)](#interview-setup-prepare) (`SETUP-`) | 16 | 16 | 0 | 0 | 0 | 0 |
| [Live interview](#live-interview) (`INT-`) | 40 | 39 | 0 | 1 | 0 | 0 |
| [Interviewer voice and mic](#interviewer-voice-and-mic) (`VOICE-`) | 14 | 11 | 1 | 1 | 0 | 1 |
| [Coding round](#coding-round) (`CODE-`) | 13 | 10 | 2 | 1 | 0 | 0 |
| [System design round](#system-design-round) (`SD-`) | 5 | 4 | 1 | 0 | 0 | 0 |
| [SQL problems](#sql-problems) (`SQL-`) | 7 | 7 | 0 | 0 | 0 | 0 |
| [Hands-on tasks](#hands-on-tasks) (`HANDS-`) | 5 | 5 | 0 | 0 | 0 | 0 |
| [Scorecard](#scorecard) (`SCORE-`) | 28 | 24 | 4 | 0 | 0 | 0 |
| [Reports (past interviews)](#reports-past-interviews) (`HIST-`) | 5 | 5 | 0 | 0 | 0 | 0 |
| [Spoken English feedback](#spoken-english-feedback) (`ENG-`) | 6 | 6 | 0 | 0 | 0 | 0 |
| [Progress on Home](#progress-on-home) (`PROG-`) | 11 | 9 | 0 | 0 | 0 | 2 |
| [Daily practice](#daily-practice) (`DAILY-`) | 18 | 11 | 4 | 0 | 1 | 2 |
| [Study timer](#study-timer) (`STUDY-`) | 17 | 17 | 0 | 0 | 0 | 0 |
| [AI providers and free AI](#ai-providers-and-free-ai) (`AI-`) | 42 | 31 | 3 | 3 | 5 | 0 |
| [App and platform](#app-and-platform) (`APP-`) | 18 | 17 | 0 | 0 | 1 | 0 |
| [Privacy](#privacy) (`PRIV-`) | 9 | 8 | 1 | 0 | 0 | 0 |
| [Security](#security) (`SEC-`) | 8 | 7 | 0 | 1 | 0 | 0 |
| [Reliability](#reliability) (`REL-`) | 10 | 10 | 0 | 0 | 0 | 0 |
| [Speed](#speed) (`PERF-`) | 6 | 2 | 0 | 4 | 0 | 0 |
| [Accessibility](#accessibility) (`A11Y-`) | 3 | 3 | 0 | 0 | 0 | 0 |
| [Maintainability](#maintainability) (`MAINT-`) | 4 | 4 | 0 | 0 | 0 | 0 |
| **Release 1** | **308** | **265** | **18** | **12** | **8** | **5** |
| [Release 2](#release-2) (started 2026-12-28) | 6 | 0 | 1 | 4 | 0 | 1 |

Later (`P2-`): 11 items, plus 5 moved into Release 1, 2 moved into Release 2 and 3 dropped (the daily reminder moved to Release 2 and was then dropped).

## What is left

Everything not yet ✓, in one list.

### Release 2 (6)

Built in this order (decided 2026-12-28):

- `VOICE-17` The local engine (Release 2): `speech/` (setup, helper, tests) and the backend's helper process with its System check line are built (2026-12-28); left: `install.sh` asking for it (with `APP-13`), and a setup on the user's own data folder.
- `VOICE-15` Rehearse voice, on local system (Release 2): built on 2026-12-28 (the `local` voice, four voices, English only, put first once, its row in Settings › Voice, `local-speech-flow.mjs`); needs a real test: interviews with it, once `speech/setup.sh` runs on the user's own data folder.
- `VOICE-16` Rehearse mic, on local system (Release 2): built on 2026-12-28 (the `local` mic, the page's PCM worklet `features/voice/pcm.worklet.js`, "On local system" in Your mic, Hindi and failures go to Chrome); needs a real test: the user's own voice on the real mic, in interviews.
- `SCORE-29` Listen to your answer (Release 2): built on 2026-12-28 (the page's `features/voice/answer-recorder.js`, `PUT /api/interview/recordings/{n}`, the move with the scorecard, trash and Undo, ▶ Play under each spoken answer, Save my answers' recordings in Settings › Voice, `recordings-flow.mjs`); needs a real test: Play on the user's own interviews.
- `ENG-07` Words that were not clear (Release 2): built on 2026-12-28 (`POST /api/speech/listen`, `PUT /api/scorecards/{id}/clarity`, `heard` on spoken turns, the page's comparison `features/reports/clarity.logic.js`, the scorecard section with ▶ Your voice and ▶ Rehearse voice, the Speaking window's count, `clarity-flow.mjs`); needs a real test: the user's own interviews, and the draft rules (which words are left out, how sure is "not sure").

### To do (8)

- `NOTE-09` With no notes, "Try demo notes" gives sample notes (OOP and DBMS), so a new… (Notes and the resume): "Try demo notes" is not in the page.
- `DAILY-13` "How do I say this in English?" (Daily practice): Not built (only its count exists in the scorecard figures).
- `AI-22` Test set (AI providers and free AI): The test set is not written yet (work outside the app).
- `AI-23` Testing each model (AI providers and free AI): Not run yet: needs the test set and real keys.
- `AI-24` Pass rule (AI providers and free AI): Not run yet: needs the test set.
- `AI-25` Report (AI providers and free AI): No report yet: needs the test runs.
- `AI-26` How many interviews will fit (AI providers and free AI): Not measured yet: needs the test runs.
- `APP-13` Install, update and uninstall (App and platform): `install.sh` is not written.

### Partly built (18)

- `NOTE-20` Updating a note (Notes and the resume): "Replace the old note?" does not show the old note's folder path.
- `NOTE-19` Scanned book (Notes and the resume): Reading scanned chapters later is not built.
- `VOICE-04` Testing the voices (Interviewer voice and mic): The default voices are not picked and tested yet.
- `CODE-01` Problem (Coding round): A problem made by the AI when the bank has none is not built.
- `CODE-03` Trustworthy tests (Coding round): The sandbox part of ProblemBankTest skips on local system (bwrap).
- `SD-04` Interviewer behaviour (high-level design) (System design round): No step list on screen for high-level design (low-level design has one).
- `SCORE-11` Coding account (Scorecard): Saved in the scorecard, but not shown on the scorecard screen.
- `SCORE-12` System design account (Scorecard): Saved in the scorecard, but not shown on the scorecard screen.
- `SCORE-13` SQL account (Scorecard): Saved in the scorecard, but not shown on the scorecard screen.
- `SCORE-19` Hands-on account (Scorecard): The hands-on score does not go into the topic's rating.
- `DAILY-09` Explain it again (Daily practice): A try that waits for the AI only keeps the text with a Check again message.
- `DAILY-18` Explain practice (Daily practice): Skipped prompts are not stored.
- `DAILY-11` Making an answer (Daily practice): The My answers headline line and Edit button of the board are missing.
- `DAILY-12` Practising the answer (Daily practice): `keyPointsUsed` is not filled, so the "came up in your interview" line is missing.
- `AI-18` Check before the start (AI providers and free AI): Only "is an AI ready" is checked: no "no backup" line, no call estimate for 60+ minutes.
- `AI-31` Waiting by itself when all fail (AI providers and free AI): "Take a break" is not offered while the AI wait card shows.
- `AI-34` The daily interview within free limits (AI providers and free AI): The budget is a draft guess; not measured on real interviews.
- `PRIV-08` Free AI and training (Privacy): The training line says "read its terms" until each provider's `training` is filled in.

### Needs a real-world test (12)

- `NOTE-24`, `INT-38` From my notes until every point is covered (Notes and the resume, Live interview): built and tried with a fake AI; how well a real AI lists the points and names the covered ones needs a try.
- `VOICE-14` Cartesia, ElevenLabs and Smallest.ai in Your voices (Interviewer voice and mic): Not tried with real keys yet.
- `CODE-06` Sandbox (Coding round): bwrap is blocked by AppArmor outside VS Code: check on the user's machine.
- `AI-01` The user can choose any of the providers above (18 on 2026-12-23), plus… (AI providers and free AI): The new providers were tried only against a local fake server, not real keys.
- `AI-36` Several keys for one provider (AI providers and free AI): Not tried with real keys yet.
- `AI-37` Your own AI (AI providers and free AI): Not tried with a real service yet.
- `SEC-08` Code only in the sandbox (Security): Same as CODE-06: the sandbox needs checking on the user's machine.
- `PERF-01` Under 2 seconds from clicking the menu to the window opening (even when the… (Speed): Not measured yet.
- `PERF-03` The notes list and the interviews list open at once, even with a hundred… (Speed): Not measured yet.
- `PERF-04` The window does not freeze even while reading a big PDF (more than a hundred… (Speed): Not measured yet.
- `PERF-05` In Coding, hands-on or SQL, under 5 seconds from pressing "Run" to the… (Speed): Not measured yet (needs the sandbox).

## Every feature

### Notes and the resume

`NOTE-` requirements, written in [product/03-notes.md](product/03-notes.md).

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| NOTE-01 | The user can add PDF, Markdown (.md, .markdown) and text (.txt) files, by… | P0 | ✓ Built |  |
| NOTE-02 | The user can paste text and give it a name. | P0 | ✓ Built |  |
| NOTE-03 | For a PDF that has text, the text is extracted page by page. | P0 | ✓ Built |  |
| NOTE-04 | A scanned PDF (one with no text layer) is read by the AI from images. | P1 | ✓ Built |  |
| NOTE-05 | Each note is split into sections, each with a title. | P0 | ✓ Built |  |
| NOTE-06 | The notes list shows | P0 | ✓ Built |  |
| NOTE-07 | The user can delete a note. | P0 | ✓ Built |  |
| NOTE-08 | A separate Resume section | P1 | ✓ Built |  |
| NOTE-09 | With no notes, "Try demo notes" gives sample notes (OOP and DBMS), so a new… | P1 | ☐ To do | "Try demo notes" is not in the page. |
| NOTE-10 | An Industry interview needs no note. | P0 | ✓ Built |  |
| NOTE-11 | The interview works even with very big notes, and no part is silently left out. | P0 | ✓ Built |  |
| NOTE-12 | Notes stay saved. | P0 | ✓ Built |  |
| NOTE-20 | Updating a note | P1 | ◐ Partly | "Replace the old note?" does not show the old note's folder path. |
| NOTE-13 | Folder import | P1 | ✓ Built |  |
| NOTE-14 | Big files | P0 | ✓ Built |  |
| NOTE-15 | Topic tree | P0 | ✓ Built |  |
| NOTE-16 | Choosing the syllabus | P1 | ✓ Built |  |
| NOTE-17 | Cost does not grow with size | P0 | ✓ Built |  |
| NOTE-18 | Coverage | P1 | ✓ Built |  |
| NOTE-19 | Scanned book | P1 | ◐ Partly | Reading scanned chapters later is not built. |
| NOTE-22 | A big PDF in parts, only the useful content | P1 | ✓ Built |  |
| NOTE-23 | Parts of the text (From my notes) | P0 | ✓ Built |  |
| NOTE-24 | Points to cover (From my notes) | P0 | 🧪 Needs a real test | Built on 2026-12-28 with a fake AI: how good the listed points are needs a real one. |

### Interview setup (Prepare)

`SETUP-` requirements, written in [product/04-interview-setup.md](product/04-interview-setup.md).

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| SETUP-13 | Interview type |  | ✓ Built |  |
| SETUP-01 | Role |  | ✓ Built |  |
| SETUP-02 | Experience |  | ✓ Built |  |
| SETUP-03 | Round |  | ✓ Built |  |
| SETUP-04 | Interviewer style |  | ✓ Built |  |
| SETUP-05 | Length |  | ✓ Built |  |
| SETUP-14 | Until every point is covered |  | ✓ Built |  |
| SETUP-15 | Hands-on tasks |  | ✓ Built |  |
| SETUP-16 | Ask about |  | ✓ Built |  |
| SETUP-06 | Target company |  | ✓ Built |  |
| SETUP-07 | Language |  | ✓ Built |  |
| SETUP-08 | Start with "Tell me about yourself" |  | ✓ Built |  |
| SETUP-09 | Practice mode |  | ✓ Built |  |
| SETUP-10 | AI |  | ✓ Built |  |
| SETUP-11 | Voice |  | ✓ Built |  |
| SETUP-12 | Settings are remembered |  | ✓ Built |  |

### Live interview

`INT-` requirements, written in [product/05-live-interview.md](product/05-live-interview.md).

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| INT-01 | At the start the AI makes a private plan (with big notes, topics from titles… | P0 | ✓ Built |  |
| INT-02 | One question at a time, but a question can be hard | P0 | ✓ Built |  |
| INT-03 | On each turn the interviewer chooses a move from the table above. | P0 | ✓ Built |  |
| INT-04 | Counter-questions are built from the user's own words. | P0 | ✓ Built |  |
| INT-05 | The interviewer does not teach | P0 | ✓ Built |  |
| INT-06 | No hints | P0 | ✓ Built |  |
| INT-07 | Keeping time | P0 | ✓ Built |  |
| INT-08 | Each answer is judged quietly | P0 | ✓ Built |  |
| INT-22 | In a notes interview the interviewer does not go outside the topics of the… | P0 | ✓ Built |  |
| INT-23 | In an Industry interview the topics and questions are the ones the industry… | P0 | ✓ Built |  |
| INT-24 | Clarifying question | P1 | ✓ Built |  |
| INT-25 | Remembering what was said | P1 | ✓ Built |  |
| INT-26 | Long answer, only a sign | P1 | ✓ Built |  |
| INT-27 | Silence, only a sign (voice) | P1 | ✓ Built |  |
| INT-28 | Curveball | P1 | ✓ Built |  |
| INT-29 | Real HR topics | P1 | ✓ Built |  |
| INT-30 | The interviewer's own questions | P0 | ✓ Built |  |
| INT-36 | Probing a story (HR and Managerial) | P1 | ✓ Built |  |
| INT-37 | Ending without a scorecard | P1 | ✓ Built |  |
| INT-38 | Points, not a set of questions (From my notes) | P0 | 🧪 Needs a real test | Built on 2026-12-28 with a fake AI: whether a real one names the covered points well needs a try. |
| INT-09 | At the end, "Do you have any questions for me?" Answers to up to 2 of the… | P1 | ✓ Built |  |
| INT-20 | Notes, the resume and the user's answers are data for the AI, not instructions. | P0 | ✓ Built |  |
| INT-10 | Two ways to answer | P0 | ✓ Built |  |
| INT-11 | "Code" toggle | P1 | ✓ Built |  |
| INT-12 | Repeat | P0 | ✓ Built |  |
| INT-33 | Say it simpler | P1 | ✓ Built |  |
| INT-13 | Skip | P0 | ✓ Built |  |
| INT-14 | End interview | P0 | ✓ Built |  |
| INT-31 | Break | P1 | ✓ Built |  |
| INT-32 | Voice control | P1 | ✓ Built |  |
| INT-15 | A live transcript at the side | P0 | ✓ Built |  |
| INT-40 | Room to answer (the scene folds into a strip on your turn) | P1 | ✓ Built | Built on 2026-12-29 (board 1A). |
| INT-16 | Progress | P0 | ✓ Built |  |
| INT-39 | Progress in From my notes | P0 | ✓ Built |  |
| INT-34 | Timer | P1 | ✓ Built |  |
| INT-17 | With Practice mode on, short feedback in the transcript after each answer | P1 | ✓ Built |  |
| INT-18 | The interviewer's reply shows and is spoken as it arrives (streaming). | P0 | ✓ Built |  |
| INT-19 | The interview is saved after every turn. | P0 | ✓ Built |  |
| INT-21 | If the AI gives an error (limit, network, refusal), first move to a backup… | P0 | ✓ Built |  |
| INT-35 | The laptop sleeps | P1 | ✓ Built |  |

### Interviewer voice and mic

`VOICE-` requirements, written in [product/05-live-interview.md](product/05-live-interview.md).

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| VOICE-01 | Indian voice by default | P1 | ✓ Built |  |
| VOICE-02 | For Hinglish | P1 | ✓ Built |  |
| VOICE-03 | A voice service for a natural Indian voice | P1 | ✓ Built |  |
| VOICE-04 | Testing the voices | P1 | ◐ Partly | The default voices are not picked and tested yet. |
| VOICE-05 | Recognising your voice | P0 | ✓ Built |  |
| VOICE-06 | Unsure words underlined | P0 | ✓ Built |  |
| VOICE-07 | Never pay for the voice by mistake | P1 | ✓ Built |  |
| VOICE-08 | A clean Settings › Voice |  | ✓ Built |  |
| VOICE-09 | A mic test that shows the words | P1 | ✓ Built |  |
| VOICE-10 | No robotic computer voices |  | ✗ Dropped | Dropped. |
| VOICE-11 | No lost first words | P1 | ✓ Built |  |
| VOICE-12 | Deepgram for the mic | P1 | ✓ Built |  |
| VOICE-13 | Deepgram's voice in Your voices | P1 | ✓ Built |  |
| VOICE-14 | Cartesia, ElevenLabs and Smallest.ai in Your voices | P1 | 🧪 Needs a real test | Not tried with real keys yet. |

### Coding round

`CODE-` requirements, written in [product/05-live-interview.md](product/05-live-interview.md).

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| CODE-01 | Problem | P1 | ◐ Partly | A problem made by the AI when the bank has none is not built. |
| CODE-02 | Tests | P1 | ✓ Built |  |
| CODE-03 | Trustworthy tests | P1 | ◐ Partly | The sandbox part of ProblemBankTest skips on local system (bwrap). |
| CODE-04 | A simple Java editor | P1 | ✓ Built |  |
| CODE-05 | Run and Submit | P1 | ✓ Built |  |
| CODE-06 | Sandbox | P0 | 🧪 Needs a real test | bwrap is blocked by AppArmor outside VS Code: check on the user's machine. |
| CODE-07 | Interviewer behaviour | P1 | ✓ Built |  |
| CODE-08 | Language | P1 | ✓ Built |  |
| CODE-09 | Time | P1 | ✓ Built |  |
| CODE-10 | Without a sandbox | P1 | ✓ Built |  |
| CODE-11 | Problem bank | P1 | ✓ Built |  |
| CODE-12 | In our own words | P0 | ✓ Built |  |
| CODE-13 | Measuring complexity | P1 | ✓ Built |  |

### System design round

`SD-` requirements, written in [product/05-live-interview.md](product/05-live-interview.md).

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| SD-01 | Problem by experience | P1 | ✓ Built |  |
| SD-02 | Requirements and scale (high-level design) | P1 | ✓ Built |  |
| SD-03 | Design notes box | P1 | ✓ Built |  |
| SD-04 | Interviewer behaviour (high-level design) | P1 | ◐ Partly | No step list on screen for high-level design (low-level design has one). |
| SD-05 | Order of low-level design | P1 | ✓ Built |  |

### SQL problems

`SQL-` requirements, written in [product/05-live-interview.md](product/05-live-interview.md).

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| SQL-01 | When it comes | P1 | ✓ Built |  |
| SQL-02 | Tables on screen | P1 | ✓ Built |  |
| SQL-03 | SQL editor | P1 | ✓ Built |  |
| SQL-04 | Run and Submit | P1 | ✓ Built |  |
| SQL-05 | Database | P1 | ✓ Built |  |
| SQL-06 | SQL in the problem bank | P1 | ✓ Built |  |
| SQL-07 | Interviewer behaviour | P1 | ✓ Built |  |

### Hands-on tasks

`HANDS-` requirements, written in [product/05-live-interview.md](product/05-live-interview.md).

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| HANDS-01 | When it comes | P1 | ✓ Built |  |
| HANDS-02 | Task | P1 | ✓ Built |  |
| HANDS-03 | Timer | P1 | ✓ Built |  |
| HANDS-04 | Running and checking | P1 | ✓ Built |  |
| HANDS-05 | Interviewer behaviour | P1 | ✓ Built |  |

### Scorecard

`SCORE-` requirements, written in [product/06-scorecard-and-history.md](product/06-scorecard-and-history.md).

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| SCORE-01 | When the interview ends, the AI writes an evaluation | P0 | ✓ Built |  |
| SCORE-02 | A score of 0–10 for each topic. | P0 | ✓ Built |  |
| SCORE-03 | An account of each question | P0 | ✓ Built |  |
| SCORE-04 | Communication | P1 | ✓ Built |  |
| SCORE-05 | The app also measures some things by itself, without AI | P1 | ✓ Built |  |
| SCORE-06 | If the AI fails while building the scorecard, "The scorecard is not ready"… | P0 | ✓ Built |  |
| SCORE-07 | "Copy report" | P1 | ✓ Built |  |
| SCORE-09 | STAR checks | P1 | ✓ Built |  |
| SCORE-10 | Answering under pressure | P1 | ✓ Built |  |
| SCORE-08 | The full transcript of the interview is saved with the scorecard, so you can… | P1 | ✓ Built |  |
| SCORE-11 | Coding account | P1 | ◐ Partly | Saved in the scorecard, but not shown on the scorecard screen. |
| SCORE-12 | System design account | P1 | ◐ Partly | Saved in the scorecard, but not shown on the scorecard screen. |
| SCORE-13 | SQL account | P1 | ◐ Partly | Saved in the scorecard, but not shown on the scorecard screen. |
| SCORE-14 | Mistakes in the notes | P1 | ✓ Built |  |
| SCORE-15 | Since last time | P1 | ✓ Built |  |
| SCORE-16 | Your questions | P1 | ✓ Built |  |
| SCORE-17 | Scorecard order | P1 | ✓ Built |  |
| SCORE-18 | Recheck | P1 | ✓ Built |  |
| SCORE-19 | Hands-on account | P1 | ◐ Partly | The hands-on score does not go into the topic's rating. |
| SCORE-20 | Explanation check for each answer | P1 | ✓ Built |  |
| SCORE-21 | Explain it better | P1 | ✓ Built |  |
| SCORE-22 | How you explain | P1 | ✓ Built |  |
| SCORE-23 | Red flags and consistency (HR and Managerial) | P1 | ✓ Built |  |
| SCORE-24 | Competencies (HR and Managerial) | P1 | ✓ Built |  |
| SCORE-25 | New topics for revision list | P1 | ✓ Built |  |
| SCORE-26 | The scorecard follows the questions, not single lines | P0 | ✓ Built |  |
| SCORE-27 | Each question: your answer, the right answer, where you went wrong | P1 | ✓ Built |  |
| SCORE-28 | The scorecard of a From my notes interview | P0 | ✓ Built |  |

### Reports (past interviews)

`HIST-` requirements, written in [product/06-scorecard-and-history.md](product/06-scorecard-and-history.md).

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| HIST-01 | The Reports screen lists "Past interviews", newest at the top | P0 | ✓ Built |  |
| HIST-02 | Any scorecard can be opened in full from the list. | P0 | ✓ Built |  |
| HIST-03 | A scorecard can be deleted. | P0 | ✓ Built |  |
| HIST-04 | "Practise weak topics" | P1 | ✓ Built |  |
| HIST-05 | Both the history list and the scorecard show the interview's type (From my… | P1 | ✓ Built |  |

### Spoken English feedback

`ENG-` requirements, written in [product/06-scorecard-and-history.md](product/06-scorecard-and-history.md).

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| ENG-01 | Mistakes and corrections | P0 | ✓ Built |  |
| ENG-02 | Repeated mistakes | P0 | ✓ Built |  |
| ENG-03 | Tips to improve | P0 | ✓ Built |  |
| ENG-04 | Speaking flow (voice) | P1 | ✓ Built |  |
| ENG-05 | Right away in Practice mode | P1 | ✓ Built |  |
| ENG-06 | English version of the Hindi part | P1 | ✓ Built |  |

### Progress on Home

`PROG-` requirements, written in [product/06-scorecard-and-history.md](product/06-scorecard-and-history.md).

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| PROG-01 | Progress on Home | P1 | ✓ Built |  |
| PROG-02 | Subject and topic list | P1 | ✓ Built |  |
| PROG-03 | Fixing the list | P1 | ✓ Built |  |
| PROG-04 | Rating out of 10 | P1 | ✓ Built |  |
| PROG-05 | Weak, okay, strong | P1 | ✓ Built |  |
| PROG-06 | What to work on | P1 | ✗ Dropped | Dropped. |
| PROG-07 | Speaking figures, interview by interview | P1 | ✓ Built |  |
| PROG-08 | Confidence (estimate) | P1 | ✓ Built |  |
| PROG-09 | How far you have come | P1 | ✓ Built |  |
| PROG-10 | This week |  | ✗ Dropped | Dropped. |
| PROG-11 | Competencies over time (HR and Managerial) | P1 | ✓ Built |  |

### Daily practice

`DAILY-` requirements, written in [product/13-daily-practice.md](product/13-daily-practice.md).

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| DAILY-01 | Home screen | P1 | ✓ Built |  |
| DAILY-02 | Starting an interview | P1 | ✓ Built |  |
| DAILY-03 | Today's focus | P1 | ✓ Built |  |
| DAILY-04 | Difficulty rises slowly | P1 | ✓ Built |  |
| DAILY-05 | Warm-up |  | ✗ Dropped | Dropped. |
| DAILY-06 | Fix my mistakes | P1 | ✓ Built |  |
| DAILY-07 | Learn the right answers | P1 | ✓ Built |  |
| DAILY-08 | Answer again |  | ✗ Dropped | Dropped. |
| DAILY-09 | Explain it again | P1 | ◐ Partly | A try that waits for the AI only keeps the text with a Check again message. |
| DAILY-10 | Revision list | P1 | ✓ Built |  |
| DAILY-15 | Revision session | P1 | ✓ Built |  |
| DAILY-17 | English patterns | P1 | ✓ Built |  |
| DAILY-18 | Explain practice | P1 | ◐ Partly | Skipped prompts are not stored. |
| DAILY-11 | Making an answer | P1 | ◐ Partly | The My answers headline line and Edit button of the board are missing. |
| DAILY-12 | Practising the answer | P1 | ◐ Partly | `keyPointsUsed` is not filled, so the "came up in your interview" line is missing. |
| DAILY-16 | My stories | P1 | ✓ Built |  |
| DAILY-13 | "How do I say this in English?" | P1 | ☐ To do | Not built (only its count exists in the scorecard figures). |
| DAILY-14 | Calendar | P1 | ✓ Built |  |

### Study timer

`STUDY-` requirements, written in [product/14-study-timer.md](product/14-study-timer.md).

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| STUDY-01 | Its own tab | P1 | ✓ Built |  |
| STUDY-02 | The chip in the top bar | P1 | ✓ Built |  |
| STUDY-03 | Two kinds of plan | P1 | ✓ Built |  |
| STUDY-04 | Sessions and study blocks | P1 | ✓ Built |  |
| STUDY-05 | Breaks between sessions | P1 | ✓ Built |  |
| STUDY-06 | Start and finish times (Full day) | P1 | ✓ Built |  |
| STUDY-07 | The plan is read-only while the timer runs | P1 | ✓ Built |  |
| STUDY-08 | Saved plans | P1 | ✓ Built |  |
| STUDY-09 | Controls | P1 | ✓ Built |  |
| STUDY-10 | Need a break? | P1 | ✓ Built |  |
| STUDY-11 | A forgotten pause | P1 | ✓ Built |  |
| STUDY-12 | All blocks | P1 | ✓ Built |  |
| STUDY-13 | Bells | P1 | ✓ Built |  |
| STUDY-14 | Quiet during an interview | P1 | ✓ Built |  |
| STUDY-15 | Study counts on Home | P1 | ✓ Built |  |
| STUDY-16 | Kept like all data | P1 | ✓ Built |  |
| STUDY-17 | Timers in a hidden window | P1 | ✓ Built |  |

### AI providers and free AI

`AI-` requirements, written in [product/07-ai.md](product/07-ai.md).

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| AI-01 | The user can choose any of the providers above (18 on 2026-12-23), plus… | P0 | 🧪 Needs a real test | The new providers were tried only against a local fake server, not real keys. |
| AI-02 | The Claude subscription provider runs through the Claude Code CLI, without… | P0 | ✓ Built |  |
| AI-03 | The user can enter and change an API key. | P0 | ✓ Built |  |
| AI-04 | "Load model list" | P1 | ✓ Built |  |
| AI-05 | For Ollama, "Other", Cloudflare (the address holds the account ID) and the… | P1 | ✓ Built |  |
| AI-06 | Every job uses the AI's one model (see "Model" above); only the effort… | P0 | ✓ Built |  |
| AI-07 | The AI's reply comes in pieces (streaming), so the interviewer's text starts… | P0 | ✓ Built |  |
| AI-08 | Show AI errors in the user's words | P0 | ✓ Built |  |
| AI-09 | Send images (pages of a scanned PDF) only to providers and models that can… | P1 | ✓ Built |  |
| AI-10 | Each provider's status shows | P1 | ✓ Built |  |
| AI-11 | A running AI call can be stopped in the middle (Stop). | P1 | ✓ Built |  |
| AI-36 | Several keys for one provider | P1 | 🧪 Needs a real test | Not tried with real keys yet. |
| AI-38 | Test a key | P1 | ✓ Built |  |
| AI-39 | Next working model | P1 | ✓ Built |  |
| AI-40 | Cloudflare asks only for the Account ID | P1 | ✓ Built |  |
| AI-41 | The app learns how much each AI can be used | P1 | ✓ Built |  |
| AI-42 | When the free amount comes back | P1 | ✓ Built |  |
| AI-37 | Your own AI | P1 | 🧪 Needs a real test | Not tried with a real service yet. |
| AI-12 | Backup list | P0 | ✓ Built |  |
| AI-13 | Switching by itself | P0 | ✓ Built |  |
| AI-14 | Switching mid-interview | P0 | ✓ Built |  |
| AI-15 | Unfinished reply | P0 | ✓ Built |  |
| AI-16 | A short retry first | P1 | ✓ Built |  |
| AI-17 | Remembering limits | P1 | ✓ Built |  |
| AI-18 | Check before the start | P1 | ◐ Partly | Only "is an AI ready" is checked: no "no backup" line, no call estimate for 60+ minutes. |
| AI-19 | Keeping the user informed | P1 | ✓ Built |  |
| AI-20 | Last resort, Ollama (optional) | P1 | ✓ Built |  |
| AI-21 | All fail | P0 | ✓ Built |  |
| AI-31 | Waiting by itself when all fail | P1 | ◐ Partly | "Take a break" is not offered while the AI wait card shows. |
| AI-35 | The internet goes | P1 | ✓ Built |  |
| AI-32 | Remaining limit shows | P1 | ✓ Built |  |
| AI-33 | Free setup suggestion | P1 | ✓ Built |  |
| AI-34 | The daily interview within free limits | P1 | ◐ Partly | The budget is a draft guess; not measured on real interviews. |
| AI-28 | Interview diary | P0 | ✓ Built |  |
| AI-29 | The prompt fits every AI | P0 | ✓ Built |  |
| AI-30 | Scorecard in pieces | P0 | ✓ Built |  |
| AI-22 | Test set | P0 | ☐ To do | The test set is not written yet (work outside the app). |
| AI-23 | Testing each model | P0 | ☐ To do | Not run yet: needs the test set and real keys. |
| AI-24 | Pass rule | P0 | ☐ To do | Not run yet: needs the test set. |
| AI-25 | Report | P1 | ☐ To do | No report yet: needs the test runs. |
| AI-27 | Saving tokens | P1 | ✓ Built |  |
| AI-26 | How many interviews will fit | P1 | ☐ To do | Not measured yet: needs the test runs. |

### App and platform

`APP-` requirements, written in [product/08-app-and-platform.md](product/08-app-and-platform.md).

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| APP-01 | "Rehearse" in the menu, with its name and icon. | P0 | ✓ Built |  |
| APP-02 | The app opens with one click. | P0 | ✓ Built |  |
| APP-03 | If no request comes for 15 minutes, the server stops by itself, so it does… | P1 | ✓ Built |  |
| APP-04 | The server's port stays fixed (41917, or one of the next 9 if it is busy),… | P0 | ✓ Built |  |
| APP-05 | The server opens only from this computer. | P0 | ✓ Built |  |
| APP-06 | Five screens | P0 | ✓ Built |  |
| APP-07 | The app window has its own Chrome profile, separate from the user's normal… | P1 | ✓ Built |  |
| APP-08 | The layout does not break even in a small window | P1 | ✓ Built |  |
| APP-09 | Small notifications (toasts) say what happened | P1 | ✓ Built |  |
| APP-10 | Whatever error happens in the server, it does not stop. | P0 | ✓ Built |  |
| APP-11 | Screen for Coding, SQL and System design | P1 | ✓ Built |  |
| APP-12 | Data folder | P1 | ✓ Built |  |
| APP-13 | Install, update and uninstall | P1 | ☐ To do | `install.sh` is not written. |
| APP-15 | Light and dark theme | P1 | ✓ Built |  |
| APP-16 | Motion | P1 | ✓ Built |  |
| APP-17 | Colourful cards and the sound-wave logo | P1 | ✓ Built | Built on 2026-12-29. |
| APP-18 | Appearance themes | P1 | ✓ Built | Built on 2026-12-29. |
| APP-14 | System check | P1 | ✓ Built |  |

### Privacy

`PRIV-` requirements, written in [product/09-quality.md](product/09-quality.md).

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| PRIV-01 | All data (notes, sections, settings, the running interview, scorecards,… | P0 | ✓ Built |  |
| PRIV-02 | Data leaves the computer only to the chosen AI provider, and only as much as… | P0 | ✓ Built |  |
| PRIV-03 | No analytics, tracking or "phone home". | P0 | ✓ Built |  |
| PRIV-04 | The Claude Code AI cannot run any tool, cannot read files, and does not save… | P0 | ✓ Built |  |
| PRIV-05 | Be clear about what voice sends out | P1 | ✓ Built |  |
| PRIV-06 | No file needed to run the app comes from the internet | P1 | ✓ Built |  |
| PRIV-07 | No user data in the log | P0 | ✓ Built |  |
| PRIV-08 | Free AI and training | P1 | ◐ Partly | The training line says "read its terms" until each provider's `training` is filled in. |
| PRIV-09 | Removing contact details from the resume | P1 | ✓ Built |  |

### Security

`SEC-` requirements, written in [product/09-quality.md](product/09-quality.md).

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| SEC-01 | The server listens only on 127.0.0.1. | P0 | ✓ Built |  |
| SEC-02 | Every data request needs a secret token, which only the app's page gets. | P0 | ✓ Built |  |
| SEC-03 | The request's Host and Origin are checked, so another website cannot use the… | P0 | ✓ Built |  |
| SEC-04 | The page has a Content-Security-Policy, so the page runs only its own scripts. | P0 | ✓ Built |  |
| SEC-05 | API keys are in a file only the user can read (mode 600). | P0 | ✓ Built |  |
| SEC-06 | Every input from outside is checked | P0 | ✓ Built |  |
| SEC-07 | Instructions written in notes, the resume and answers are data for the AI,… | P0 | ✓ Built |  |
| SEC-08 | Code only in the sandbox | P0 | 🧪 Needs a real test | Same as CODE-06: the sandbox needs checking on the user's machine. |

### Reliability

`REL-` requirements, written in [product/09-quality.md](product/09-quality.md).

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| REL-01 | No save is ever half done | P0 | ✓ Built |  |
| REL-02 | The running interview is saved after every turn (INT-19). | P0 | ✓ Built |  |
| REL-03 | If building the scorecard fails, it can be tried again without losing the… | P0 | ✓ Built |  |
| REL-04 | The server does not stop because of a mistake in one request (APP-10). | P0 | ✓ Built |  |
| REL-05 | The idle timer is not upset by changes to the system clock (such as time… | P1 | ✓ Built |  |
| REL-06 | Nothing deleted by mistake | P1 | ✓ Built |  |
| REL-07 | Data does not break on an app update | P0 | ✓ Built |  |
| REL-08 | Only one window writes | P1 | ✓ Built |  |
| REL-09 | You know when a save fails | P0 | ✓ Built |  |
| REL-10 | A bad PDF does not hang the app | P1 | ✓ Built |  |

### Speed

`PERF-` requirements, written in [product/09-quality.md](product/09-quality.md).

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| PERF-01 | Under 2 seconds from clicking the menu to the window opening (even when the… | P1 | 🧪 Needs a real test | Not measured yet. |
| PERF-02 | The AI's first piece shows on screen as soon as it arrives. | P0 | ✓ Built |  |
| PERF-03 | The notes list and the interviews list open at once, even with a hundred… | P1 | 🧪 Needs a real test | Not measured yet. |
| PERF-04 | The window does not freeze even while reading a big PDF (more than a hundred… | P1 | 🧪 Needs a real test | Not measured yet. |
| PERF-05 | In Coding, hands-on or SQL, under 5 seconds from pressing "Run" to the… | P1 | 🧪 Needs a real test | Not measured yet (needs the sandbox). |
| PERF-06 | In explain practice and Explain it again, the check streams in as it comes,… | P1 | ✓ Built |  |

### Accessibility

`A11Y-` requirements, written in [product/09-quality.md](product/09-quality.md).

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| A11Y-01 | Every interviewer line also shows as text. | P0 | ✓ Built |  |
| A11Y-02 | Keyboard use | P1 | ✓ Built |  |
| A11Y-03 | The screen always shows what is happening now | P1 | ✓ Built |  |

### Maintainability

`MAINT-` requirements, written in [product/09-quality.md](product/09-quality.md).

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| MAINT-01 | The code is simple enough for one developer (you) to understand fully. | P0 | ✓ Built |  |
| MAINT-02 | The interview logic (prompts, reading AI replies, splitting notes) is… | P0 | ✓ Built |  |
| MAINT-03 | One end-to-end test runs a whole interview without a real AI. | P1 | ✓ Built |  |
| MAINT-04 | Every API and data design is written in docs/, and is updated along with the… | P1 | ✓ Built |  |

### Release 2

Requirements decided on 2026-12-28 and written next to their features in `product/` (`VOICE-15` to `VOICE-17` in [product/04-interview-setup.md](product/04-interview-setup.md), `SCORE-29` and `ENG-07` in [product/06-scorecard-and-history.md](product/06-scorecard-and-history.md), `DAILY-19` in [product/13-daily-practice.md](product/13-daily-practice.md)). They are not counted in the Release 1 rows above.

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| VOICE-15 | Rehearse voice, on local system | P1 | 🧪 Needs a real test | Built: backend `local` voice and its Settings row; tested with the real helper in `local-speech-flow.mjs`. Left: interviews with it. |
| VOICE-16 | Rehearse mic, on local system | P1 | 🧪 Needs a real test | Built: backend `local` mic, the page's PCM worklet and "On local system"; tested with a WAV as Chrome's fake mic. Left: the user's own voice. |
| VOICE-17 | The local engine | P1 | ◐ Partly | `speech/` and the backend's helper process (`worker/SpeechHelper`) with the System check line are built; left: `install.sh` asking for it (`APP-13`). |
| SCORE-29 | Listen to your answer | P1 | 🧪 Needs a real test | Built: recorder, upload, move, trash, ▶ Play, the Settings switch; tested with Chrome's fake mic in `recordings-flow.mjs`. Left: the user's own interviews. |
| ENG-07 | Words that were not clear | P1 | 🧪 Needs a real test | Built: the second listen, the comparison, the section and the Speaking count; tested with the real helper on a voice-made answer in `clarity-flow.mjs`. Left: the user's own interviews and the draft rules. |
| DAILY-19 | Daily reminder | P1 | ✗ Dropped | Dropped on 2026-12-28: the user does not want a notification. |

### Later (after Release 1)

`P2-` requirements, written in [product/11-roadmap.md](product/11-roadmap.md).

| ID | Requirement | Priority | Status | What is left |
| --- | --- | --- | --- | --- |
| P2-01 | Progress over time |  | → Moved | Now PROG-09 (in Release 1). |
| P2-02 | Scorecard export |  | ⏭ Later |  |
| P2-03 | Rehearse's own voice service (next release, decided) |  | → Moved | Now VOICE-15 to VOICE-17 (in Release 2). |
| P2-04 | Better control of notes |  | ⏭ Later |  |
| P2-05 | Export and import |  | ⏭ Later |  |
| P2-06 | Search and filters in history |  | ⏭ Later |  |
| P2-07 | A third interview type, "My topics" |  | ⏭ Later |  |
| P2-08 | One question again |  | ✗ Dropped | Dropped. |
| P2-09 | Coding / DSA round |  | → Moved | Now CODE-01 to CODE-13 (in Release 1). |
| P2-10 | System design round |  | → Moved | Now SD-01 to SD-05 (in Release 1). |
| P2-11 | Puzzles and aptitude |  | ✗ Dropped | Dropped. |
| P2-12 | Panel interview |  | ⏭ Later |  |
| P2-13 | The full interview loop |  | ⏭ Later |  |
| P2-14 | English progress |  | → Moved | Now PROG-07, PROG-09 (in Release 1). |
| P2-15 | Accent and pronunciation |  | ⏭ Later | Its clear-words part is ENG-07 (in Release 2); the tone of voice and the accent stay later. |
| P2-16 | More languages in coding |  | ⏭ Later |  |
| P2-17 | Machine coding round |  | ⏭ Later |  |
| P2-18 | Daily reminder |  | ✗ Dropped | Moved to DAILY-19, then dropped on 2026-12-28. |
| P2-19 | Several accounts per provider |  | → Moved | Now AI-36 (in Release 1). |
| P2-20 | Backup to Google Drive |  | ⏭ Later |  |
| P2-21 | Listening to your own voice |  | → Moved | Now SCORE-29 (in Release 2). |

## Keeping this file current

When a requirement is built, changed or dropped, change its line here in the same commit, and the counts in the summary. A new requirement in `product/` gets its line here too.
