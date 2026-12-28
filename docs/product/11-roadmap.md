# Roadmap

## Release 1: rebuilding on the new design

Everything today's app does (all P0 and P1) is rebuilt on the new API design, the new data design and the Java backend. Along with some new things:

- the interview type, and in From my notes an interview that runs until every point of the notes is covered (`SETUP-13`, `SETUP-14`, `NOTE-23`, `NOTE-24`, `INT-38`, `INT-39`, `SCORE-28`);
- backup AI, testing every AI, each provider's remaining limit, the free setup suggestion, and the daily interview within free limits (`AI-12` to `AI-26`, `AI-32` to `AI-34`);
- long interviews (up to 3 hours, or custom), breaks, and nothing stopping when the AI changes: the interview diary, prompts sized for each AI, the scorecard in pieces, and waiting by itself (`SETUP-05`, `INT-31`, `AI-28` to `AI-31`);
- behaviour like a real interview: questions in the interviewer's own way, no hints, clarifying questions, remembering what was said, only a sign on long answers and silence, the curveball, real HR topics (`INT-06`, `INT-24` to `INT-30`), and STAR and pressure checks (`SCORE-09`, `SCORE-10`);
- English feedback: mistakes (the 10 most useful first), patterns, tips, speaking flow, and an English version of the Hindi parts (`ENG-01` to `ENG-06`);
- scorecard: mistakes in the notes, "Since last time", a line on your questions, the important part at the top, and Recheck (`SCORE-14` to `SCORE-18`);
- interview screen: Say it simpler, voice control, and a timer that leaves out waiting for the AI (`INT-32` to `INT-34`);
- an Indian and natural voice for the interviewer (`VOICE-01` to `VOICE-05`);
- privacy: no internet for the font and PDFs, no user data in the log, clear information about voice and free AI, and removing contact details from the resume (`PRIV-05` to `PRIV-09`);
- app: showing the data folder, `install.sh` and System check (`APP-12` to `APP-14`);
- look: a light and a dark theme, and calm motion (`APP-15`, `APP-16`);
- notes: a separate Resume section (PDF only), and no lost coverage when a note is updated (`NOTE-08`, `NOTE-20`);
- big notes: folder import, topic tree, choosing chapters, coverage, and cost that does not grow with the size of the notes (`NOTE-13` to `NOTE-19`);
- progress on the Home screen: subject and topic list, ratings out of 10, weak and strong, what to work on, speaking figures and confidence (`PROG-01` to `PROG-10`);
- new rounds: Screening, Coding, System design and Managerial. Coding has a simple Java editor, our own problem bank, code that runs on the computer against test cases in a sandbox, and measured complexity (`SETUP-03`, `CODE-01` to `CODE-13`, `SD-01` to `SD-05`, `SCORE-11`, `SCORE-12`, `SEC-08`);
- hands-on tasks: only in a notes interview, small practical tasks on important topics, with their own timer (`HANDS-01` to `HANDS-05`, `SETUP-15`, `SCORE-19`);
- SQL queries: writing a query in Technical and Mixed rounds, tables on screen, and the query checked by running it on a small database in the sandbox (`SQL-01` to `SQL-07`, `SCORE-13`);
- trust: "Are you sure?" and Undo on delete, a data version and a copy on app updates, a single window, a message when a save fails, no broken interview when the laptop sleeps or the internet goes, and big or damaged PDFs (`REL-06` to `REL-10`, `INT-35`, `AI-35`, `NOTE-22`);
- daily practice: the Home screen (what needs work, and how far you have come), "Fix my mistakes" (Learn, Explain it again), the revision list and the revision session, explain practice and English patterns, My answers, "How do I say this in English?" and the calendar (`DAILY-01` to `DAILY-18`);
- the study session timer, brought in from the user's own timer app: a Study tab, the day's plan, bells, and study days on Home (`STUDY-01` to `STUDY-17`, added on 2026-12-26).

**Release 1 counts as done when:**

- every P0 and P1 requirement works;
- the end-to-end test (`frontend/tests/e2e/drive.mjs`) passes against the Java backend;
- the security checks (token, Host, Origin) pass;
- every problem bank problem's reference solution passes all its tests, and no statement is copied from another site (`CODE-11`, `CODE-12`);
- every SQL problem's reference query runs without error on all data, and the other way gives the same result too (`SQL-06`);
- the code sandbox checks pass: network off inside, home folder not visible, and all processes end at the time limit (`SEC-08`);
- the AI tests (`AI-22` to `AI-25`) have run at least on the free setup's providers, and the daily budget (`AI-34`) has been measured;
- the project has the MIT `LICENSE` file, along with the license notices of PDFBox, Jackson, the font and H2 (`THIRD-PARTY-NOTICES`);
- `install.sh` can install, update and uninstall the app on a clean Linux (`APP-13`);
- the menu launcher runs the Java backend, and `server.py` is removed from the project.

Order of work:

1. Product document (this): what to build.
2. API design: endpoints, requests, replies, errors.
3. Data design: the layout of the data folder, that is, which file goes where, under what name, and what is inside ([10-data.md](10-data.md)).
4. Build: the Java backend one step at a time, then connecting the frontend to the new API, then tests. In the order of the milestones below.

### Release 1 build order (milestones)

Decided on 2026-12-20. Nothing is removed from Release 1; only the order of building is set. As soon as each milestone is done, the app stays usable every day, so practice does not stop until all of Release 1 is done.

1. **New API and Java backend, with today's features:** notes, interview, scorecard, AI settings and launcher. `server.py` is removed. From here on, daily practice is possible.
2. **Free AI and reliability:** backup AI, free setup, remaining limit, losing the internet, laptop sleep, Undo and the save rules (`AI-12` to `AI-35`, `INT-35`, `REL-06` to `REL-10`).
3. **Daily practice and English:** the Home screen (revision and Explain better), Fix my mistakes, the revision list, explain practice and English patterns, English mistakes, Say it simpler, and the new scorecard order (`DAILY-01` to `DAILY-18`, `ENG-01` to `ENG-06`, `INT-33`, `SCORE-15` to `SCORE-18`, and how well you explained, `SCORE-20` to `SCORE-22`). The new screens come with the light and dark theme and the motion (`APP-15`, `APP-16`), so their colours are tokens from the first screen on.
4. **Like a real interview:** interview type, the notes interview until every point is covered, Screening, HR and Managerial, real-interview behaviour, the depth of HR and Managerial (STAR, red flags, competencies, My stories, probing a story), and the Indian voice (`SETUP-13`, `SETUP-14`, `INT-24` to `INT-32`, `INT-36`, `SCORE-09`, `SCORE-23`, `SCORE-24`, `DAILY-16`, `PROG-11`, `VOICE-01` to `VOICE-05`).
5. **Special rounds:** Coding, SQL, hands-on tasks and System design, with the sandbox and problem bank (`CODE-01` to `CODE-13`, `SQL-01` to `SQL-07`, `HANDS-01` to `HANDS-05`, `SD-01` to `SD-05`).
6. **Big notes and Progress:** folder import, topic tree, coverage, big PDFs, and progress on the Home screen (`NOTE-13` to `NOTE-22`, `PROG-01` to `PROG-10`).
7. **Release:** `install.sh`, System check, the rest of the privacy work, license notices, and all tests (`APP-13`, `APP-14`, `PRIV-05` to `PRIV-09`).

The study timer (`STUDY-01` to `STUDY-17`) was added on 2026-12-26, after milestones 1 to 3 were in daily use; it is built at once, because it needs nothing from the later milestones.

If one milestone needs something from another (for example, Prepare's weak-topic window needs the topic ratings, `PROG-04`), that part is built first.

## Later ideas (P2)

Tell me if any of these should come into Release 1.

**Order (decided 2026-12-20):**

- **Release 2, on voice:** our own voice service (`P2-03`), listening to your own recording (`P2-21`), and checking the accent (`P2-15`). Along with a small daily reminder (`P2-18`).
- **After that, one at a time:** machine coding (`P2-17`), interview loop (`P2-13`), panel (`P2-12`), Drive backup (`P2-20`), and then the other small ideas: search (`P2-06`), export (`P2-02`, `P2-05`), notes control (`P2-04`), My topics (`P2-07`) and more languages for coding (`P2-16`).

Size is a rough estimate: S (a day or two), M (about a week), L (more than that).

| ID | Idea | Why | Size |
| --- | --- | --- | --- |
| P2-01 | **Progress over time:** now in Release 1, on the Home screen (`PROG-09`). | — | — |
| P2-02 | **Scorecard export:** saving it as a Markdown or PDF file. Today there is only "Copy report". | Sending it to a mentor, or printing it. | S |
| P2-03 | **Rehearse's own voice service (next release, decided):** free and open source. Built on open-source voice models, running on your computer. A natural Indian English and Hinglish voice, and speech-to-text on the computer for the mic too. No company account, key or bill. Instead of, or as another option alongside, Release 1's voice service (`VOICE-03`). | Ends the voice privacy exception (G5, [09-quality.md](09-quality.md#privacy)), an Indian voice without the internet, and no cost. | L |
| P2-04 | **Better control of notes:** renaming a note, and seeing its sections. (The separate Resume section is now in Release 1, `NOTE-08`.) | Handling notes properly. | S |
| P2-05 | **Export and import:** export all data to one file in one click, and import it on another computer. In Release 1, copying the data folder is enough for a backup (`APP-12`). | A backup in one click. | S |
| P2-06 | **Search and filters in history:** by role, round, date or score. | After a hundred interviews the list gets long. | S |
| P2-07 | **A third interview type, "My topics":** without notes, write the topics yourself ("Java collections, multithreading"). | Sometimes there are no notes, but you know the topic. | S |
| P2-08 | **One question again:** was in Release 1 as "Answer again" in "Fix my mistakes" (`DAILY-08`), dropped on 2026-12-20: weak questions come back in the revision session the next day (`DAILY-15`). | — | — |
| P2-09 | **Coding / DSA round:** now in Release 1, and the code even runs (`CODE-01` to `CODE-10`). | — | — |
| P2-10 | **System design round:** now in Release 1 (`SD-01` to `SD-05`). | — | — |
| P2-11 | **Puzzles and aptitude:** dropped (2026-12-19), not needed for now. If such questions come up in real interviews, we will add them back. | — | — |
| P2-12 | **Panel interview:** two interviewers, such as a Tech lead and HR, ask questions in turn, with different names and different voices. One AI call per turn. (It was in Release 1 for a while on 2026-12-19, then came back here.) | Many companies interview in panels. | M |
| P2-13 | **The full interview loop:** Screening, Coding, Technical or System design, Managerial, HR, and a final decision at the end. Each round has its own scorecard, and you can pause between rounds. A weak round will end the loop, like a real company (this is decided). (It was in Release 1 for a while on 2026-12-19, then came back here.) | A whole day like a real hiring process. | L |
| P2-14 | **English progress:** now in Release 1, on the Home screen (`PROG-07`, `PROG-09`). | — | — |
| P2-15 | **Accent and pronunciation:** checking accent and pronunciation from a voice recording. | Text alone cannot catch this. It can be built with our own voice service (`P2-03`). | L |
| P2-16 | **More languages in coding:** Python, C++, JavaScript, Go. Each problem will need starter code and a reference solution in that language. | Not everyone interviews in Java. | M |
| P2-17 | **Machine coding round:** a small low-level design problem (such as a parking lot or splitwise) in complete, running Java code in 60–90 minutes. The code has a clean structure (classes, interfaces, patterns), and a `main` or tests for a demo. It will be built on the same editor and sandbox (`CODE-04`, `SEC-08`), but will need several files, not one. The scorecard has the LLD checks (`SCORE-12`) plus whether the code ran. | Many product companies in India take LLD this way, unlike the talk-only design round of `SD-05`. | M |
| P2-18 | **Daily reminder:** a notification on the computer at a set time ("Time for today's revision"), even when the app is closed. | Helps build a daily habit (`DAILY-14`). | S |
| P2-19 | **Several accounts per provider:** several accounts in one provider, each with its own name (such as "Gemini 2") and its own key. Each account is a separate line in the backup list, and when one's limit runs out the app uses the next account. Each account's remaining limit shows separately (`AI-32`). When adding a second account, a note shows once: "Some providers do not allow several free accounts and may block them. Use accounts made only for AI, not your main email." The Claude subscription has only one account. Decision: 2026-12-20, to be built later. **Moved to Release 1 as `AI-36` on 2026-12-23.** | The interview does not stop when one account's limit runs out quickly. | M |
| P2-20 | **Backup to Google Drive:** if you want, the app keeps a copy of the data folder in your Google Drive (such as once a day), and brings it back from there on a new computer. Off by default. Turning it on says clearly that your data will then also be on Google Drive. API keys never go there. | Data is not lost even if the laptop breaks or is replaced. | M |
| P2-21 | **Listening to your own voice:** during the interview, the mic recording is saved on the computer, and the scorecard has a "play" button with each answer. A 20-minute interview's recording is about 2–3 MB. Nothing leaves the computer. | Listening to your own voice helps a lot in improving English. Checking the accent (`P2-15`) also needs a recording, so both will be built together. | M |
