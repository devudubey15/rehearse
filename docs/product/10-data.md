# Data: what the app must remember

This file is the input to the data design (phase 3). It says only **what** must be remembered and **how** the app uses it. **Where:** all data in one folder, as files (decided 2026-12-20, see [Where the data lives](#where-the-data-lives) below). Which file holds what, and how, will be decided in phase 3.

## Entities

```
Note 1 ──── N Section ──── Coverage (1 per section)
                ▲
                │ referred to in the plan
Ongoing interview (0 or 1) ──── Turn (N), Code run (N, coding round, hands-on task and SQL query)
        │ when it ends
        ▼
Scorecard (N) ──── Turn (N, copy)
        │ weak questions, English mistakes, and each question's score
        ▼
Revision item (N)   English pattern (N)   Topic score (N) ──── Topic ──── Subject   My answer (N)

Explain practice (1 per day) ──── English pattern (counts)

Interview settings (1)      AI settings (1 per provider)      App state (1)
```

### Note

A file or pasted text.

| Field | Meaning |
| --- | --- |
| id | Identifier |
| name | The file name or a name the user gave |
| source | Where it came from: the file name, and in a folder import the path inside the folder (`NOTE-13`), so the same file is recognised when it comes again (`NOTE-20`) |
| type | PDF, Markdown, Text, Pasted text |
| size, pages | The file's size, the PDF's pages |
| readByAI | It was a scanned PDF, and the AI read it |
| skipped | What was removed or left out while reading: blank pages, parts like the index, and pages that could not be read (`NOTE-22`, `REL-10`) |
| characters, sections | Total text length, number of sections |
| use | Whether to use it in this interview (checkbox) |
| issues | Possible mistakes found in the notes: which section, what the notes say, the correct point, from which scorecard, and what the user did (Fixed or My notes are right) (`SCORE-14`) |
| isResume | Whether this is the Resume section's note (only one, `NOTE-08`). The resume does not show in the notes list. |
| addedAt | When it was added |

### Section

A piece of a note, which is sent to the AI.

| Field | Meaning |
| --- | --- |
| id | Identifier |
| note | Which note it belongs to |
| order | Its number within the note |
| parent, level | Which section is above it in the topic tree, and how deep it is (chapter, section, sub-section) (`NOTE-15`) |
| title | Heading, bookmark, or page in a PDF |
| pages | For a PDF, the pages the section came from, shown in "Open in notes" (`DAILY-07`) |
| text | The actual text |
| use | Whether it is ticked in the syllabus (`NOTE-16`) |

### Subject and topic list

The fixed list for Progress (`PROG-02`, `PROG-03`): subject (Java, SQL, a project…) → topic. The user can change it.

| Field | Meaning |
| --- | --- |
| id, name | Identifier and name |
| subject | Which subject it is in |
| sections | Which note sections belong to this topic (if it came from notes) |
| mergedInto | If two topics were merged, which one it went into |

### Topic score

Each question's score, with its topic, so ratings and charts can be built quickly (`PROG-04`, `PROG-09`).

| Field | Meaning |
| --- | --- |
| topic | Which topic |
| scorecard | From which interview |
| at | When |
| score | 0–5 |

Speaking figures (English score, fillers, pauses, speed, confidence) are in each scorecard (`SCORE-05`, `ENG-04`, `PROG-07`, `PROG-08`).

### Coverage

What has happened so far on each section (`NOTE-18`).

| Field | Meaning |
| --- | --- |
| section | Which section. Also tied to the section's title, so coverage is not lost when the note is updated (`NOTE-20`). |
| asked | How many times it had a question |
| lastAt, lastScore | When last, and what score |

### Interview settings

Only one copy. The fields are the settings in [04-interview-setup.md](04-interview-setup.md), including the interview type. The interviewer style can be "Auto", which changes by itself (`DAILY-04`).

### AI settings

One copy per provider: base URL, three models (fast, main, best), and the API key. A provider can have several accounts, each with its own key, models and limit counts (`AI-36`); the user's own AIs (`AI-37`) are kept with their name and address. Along with:

- **Backup list:** the order of providers (`AI-12`).
- **Limit information:** which provider's limit has run out and when it opens again (`AI-17`), how many calls and tokens were used today, and the limit the user entered (`AI-32`). These counts are not secret, so they stay in the data folder. Keys stay apart (below).
- **Voice service:** which service and voice were chosen, and its key (`VOICE-03`). This key is secret like the other keys.

- **The key is secret.** It must be kept apart from the other data, in a place only the user can read (`SEC-05`).

### App state

Only one copy: the app's small memories. Whether the first-time setup is done (J1: next time the app opens on the Home screen), and whether the mic privacy message has been shown (`PRIV-05`).

### Ongoing interview

At most one, which is running now or stopped in the middle.

| Field | Meaning |
| --- | --- |
| id, startedAt | Identifier and when it started |
| settings | A copy of the settings at the start |
| plan | The interviewer (name, title), topics: each topic's questions, key points and sections. In Coding and System design, problems instead of topics. In From my notes, the parts of the text and the points of each part that has started (`NOTE-23`, `NOTE-24`). Which topics have a hands-on task (`HANDS-01`). |
| points done | From my notes: which points are covered or missed, and which one is being asked now (`INT-38`), so the same interview goes on after a crash (`INT-19`) |
| coding | In the coding round: a copy of the problem (from the bank or the AI's), sample and hidden tests, reference solution, current code, and Run results (`CODE-01` to `CODE-05`) |
| handsOn | In a hands-on task: a copy of the task, tests, reference solution, how much time was given and when it started, current code, and Run results (`HANDS-01` to `HANDS-05`) |
| sql | In an SQL query question: a copy of the problem (tables, sample and hidden data, reference query), current query, and Run results (`SQL-01` to `SQL-06`) |
| designNotes | In the System design round, the text of the notes box (`SD-03`) |
| resumeNote | Which note was the resume |
| turns | The whole conversation so far (below) |
| diary | The interview diary: a one-line note per turn (`AI-28`) |
| scorecardParts | While the scorecard is being built, the topic-wise pieces already finished (`AI-30`) |
| state | Phase, current topic, how many follow-ups on this topic, whether the curveball happened, how many questions from the user, how much time has passed, whether a break is on |
| status | Running, or the scorecard is being built |

### Turn

One line of the conversation.

| Field | Meaning |
| --- | --- |
| who | Interviewer or user |
| text | What was said |
| via | Spoken, typed or skipped (for the user only) |
| isCode | Written as code |
| seconds | How long the answer took |
| judgement | The interviewer's silent judgement: score 0–5, verdict, what was missed, and which move was chosen |

### Code run

One run of code in the coding round or a hands-on task, or of an SQL query (`CODE-05`, `HANDS-04`, `SQL-04`).

| Field | Meaning |
| --- | --- |
| at | When |
| kind | Run (only sample tests or sample data), Submit (all tests, or hidden data too), or checking the reference (`CODE-03`, `SQL-06`) |
| code, language | Which code or query ran (Java or SQL) |
| results | Each test's pass or fail, output and time; or a compile or runtime error; or which limit was broken. On Submit, the complexity measurement too (`CODE-13`). In SQL, the result table for each data set and whether it matched the expected one, or the database's error. |

### Problem bank

This is not user data. The problem bank comes with the app, in the project's files, like `icon.svg` (`CODE-11`). The SQL problems are in it too (`SQL-06`). The ongoing interview and the scorecard keep a copy of the problem, so an old scorecard does not change when the bank changes.

### Scorecard

The full account of a finished interview. It is complete on its own: even if notes are deleted, an old scorecard still shows correctly.

| Field | Meaning |
| --- | --- |
| id, date, minutes | Identifier, when it happened, how long it lasted |
| settings, interviewer | A copy of the settings, the interviewer's name and title |
| ai | Which AIs and models were used (`AI-19`) |
| evaluation | Overall, verdict, summary, strengths, improve, next steps, communication, topics, questions, STAR checks, answering under pressure, mistakes in the notes, English review, coding account, hands-on account, SQL account, system design account, the line on your questions, and scores changed by Recheck (`SCORE-18`) ([06-scorecard-and-history.md](06-scorecard-and-history.md)) |
| sinceLast | A copy of the "Since last time" line as it was when built, so an old scorecard shows the same later too (`SCORE-15`) |
| stats | The figures measured by the app (`SCORE-05`), and how many times English help was used (`DAILY-13`) |
| focus | Today's focus points, and how it went on them (`DAILY-03`) |
| fix | The "Fix my mistakes" account: Learn cards (explanation, example, model answer, and in a notes interview the note section the better answer came from and the part the user missed), Explain it again tries with their checks, and how far it got (`DAILY-06` to `DAILY-09`) |
| turns | A copy of the transcript |

### Revision item

One item of the revision list (`DAILY-10`).

| Field | Meaning |
| --- | --- |
| id, kind | Identifier; a question (a story told poorly counts as a question) |
| text | The question and its key points |
| subject, topic | Which topic it belongs to |
| from | Which scorecard it came from |
| due, step | When it comes next, and whether it is now on the 1, 3 or 7 day step (shown as ticks) |
| attempts | Each try: when, the answer, and the result, or "waiting for the AI check" (`DAILY-15`) |
| status | Pending, Learned, or removed by the user |

### My answer

A prepared answer to a question every interview has (`DAILY-11`, `DAILY-12`).

| Field | Meaning |
| --- | --- |
| id, question | Identifier and the question (intro, which project…) |
| draft | The user's own words, in Hinglish or English |
| answer, keyPoints | The simple English answer and its 3–5 key points |
| practice | Each try: when, how long, which key points came up, filler words |
| updatedAt | Last change |

### English pattern

A repeated English mistake, kept by name (`DAILY-17`).

| Field | Meaning |
| --- | --- |
| id, name | Identifier and the name from the app's fixed list ("past tense for projects") |
| rule | The one-line rule |
| examples | Every sample: the user's own sentence, said → better → why, where and when, the latest first. With 5 samples the mistake becomes a pattern (`DAILY-17`) |
| seen | Each explained answer it was checked in: when, where (interview, Explain it again, explain practice), and whether it came up |
| status | Active, or hidden by the user ("Not a mistake"); there is no Learned (changed on 2026-12-23) |

### Explain practice

One day's explain practice (`DAILY-18`).

| Field | Meaning |
| --- | --- |
| date | The day |
| focus | Today's focus points at the start (`DAILY-03`) |
| prompts | The 3 prompts: where each came from (a past answer, My answers, a topic), the text, the right length |
| tries | For each prompt, up to 2 tries: the answer, how long, and the check (explanation score and ticks, the fix, the English corrections with their patterns, the better-told version), or "waiting for the AI check" |
| status | Not started, in progress, stopped for now, or done |

### Study plan and timer

The study timer (`STUDY-01` to `STUDY-17`, added on 2026-12-26).

| Field | Meaning |
| --- | --- |
| plan | The plan being edited: its kind (Full day or Single session), the sessions with their study blocks and stretch breaks, the breaks between sessions (countdown or wait for me), start and finish times |
| sounds | For each of the 8 moments: on or off and its tone; one volume (`STUDY-13`) |
| saved plans | Each with a name and a copy of a plan (`STUDY-08`) |
| run | The running timer: the blocks being run, which block, when it started or was paused, the time spent in each, a nap or other break, the last skip (for Previous), bells that were silent during an interview (`STUDY-14`) |
| study minutes | Per day, how many minutes of study the timer ran (`STUDY-15`) |

The calendar is not saved separately. It is built from the dates of scorecards, improvement work, revision tries, explain practice and study minutes (`DAILY-14`, `STUDY-15`).

## How the app uses the data

| Job | How often | Requirement |
| --- | --- | --- |
| List of all notes | As soon as the app opens | `NOTE-06` |
| Saving a note and all its sections, together | When a note is added | `NOTE-01` to `NOTE-05` |
| Deleting a note and its sections | Sometimes | `NOTE-07` |
| Changing a note's "use" | Sometimes | `NOTE-06` |
| Ticking chapters in the topic tree | Sometimes | `NOTE-16` |
| Adding, changing or removing the resume | Sometimes | `NOTE-08` |
| Replacing a note with new text, keeping coverage | When notes are fixed | `NOTE-20` |
| Reading all sections of the chosen notes | At the interview start | `INT-01` |
| Reading a few specific sections by id | On every turn | `INT-04`, `NOTE-23` |
| Reading and writing settings | As soon as a setting changes | `SETUP-12` |
| Writing the ongoing interview | **After every turn** (the most written data) | `INT-19` |
| Writing the study timer | At every block change, pause, skip or break, never every second | `STUDY-16` |
| Reading and deleting the ongoing interview | When the app opens, and when the interview ends | `INT-19` |
| Saving the scorecard | At the end of the interview | `SCORE-01` |
| Each topic's last score from past scorecards, and English and filler words | When the scorecard is built | `SCORE-15` |
| Adding a note's possible mistakes, and writing the user's decision | When the scorecard is built, and on the Notes screen | `SCORE-14` |
| List of scorecards, newest on top, summary only (with interview type) | On the Reports screen | `HIST-01`, `HIST-05` |
| Reading a whole scorecard, deleting it | Sometimes | `HIST-02`, `HIST-03` |
| Changing one question's score (Recheck), along with the topic score and revision item | Sometimes | `SCORE-18` |
| Each topic's rating, label and trend; speaking figures over time | When the Home screen opens | `PROG-04` to `PROG-09` |
| Reading and writing AI settings | In Settings | `AI-03` to `AI-05` |
| Adding to a provider's count for today | After every AI call | `AI-32` |
| Saving Coding, hands-on or SQL code | While writing code, every few seconds | `CODE-04`, `HANDS-04`, `SQL-03` |
| Running code (Run, Submit, checking the reference) | Many times in the coding round, hands-on tasks and SQL queries | `CODE-03`, `CODE-05`, `HANDS-04`, `SQL-04` |
| Today's due revision items | When the Home screen opens, daily | `DAILY-01`, `DAILY-10` |
| Writing a revision item's result | Each revision session answer and its AI check | `DAILY-10`, `DAILY-15` |
| Writing explain practice and the English patterns | Each try in explain practice and Explain it again, and each scorecard | `DAILY-09`, `DAILY-17`, `DAILY-18` |
| Writing the improvement account in the scorecard | After each step of Fix my mistakes | `DAILY-06` to `DAILY-09` |
| Reading and writing My answers and My stories | While making and practising them | `DAILY-11`, `DAILY-12`, `DAILY-16` |
| Each day's practice for the calendar | When the Home screen opens | `DAILY-14` |

## Rules

- **Only one resume:** a new resume takes the old one's place (`NOTE-08`).
- **Note update:** when a note is replaced, sections with the same title keep their coverage and score (`NOTE-20`).
- **Saved together:** a note and its sections are saved together or not at all (`REL-01`). No data is lost between saving the scorecard and removing the ongoing interview.
- **Version:** every file carries a data version number, so old data can be converted to the new format on an app update (`REL-07`).
- **Delete:** when a scorecard is deleted, its scores leave Progress, but its revision items stay (`REL-06`).
- **Recheck:** a question's new score changes in the scorecard, the topic score and the revision list together (`SCORE-18`).
- **The scorecard is complete on its own:** it does not refer to notes or settings; it keeps a copy of them.
- **Size:** if a scorecard or the ongoing interview grows very big, the text of old turns can be shortened. Scores and "what was missed" are never removed.

## How much data there will be (estimate)

| Item | Count |
| --- | --- |
| Notes | ten to fifty, or up to a hundred in one folder |
| Sections | ten to a few hundred per note. Thousands in one big book. |
| Scorecards | a few hundred over months |
| Revision items | a few hundred to a thousand over months |
| English patterns | at most about 20 (the fixed list) |
| Explain practice | one a day, a few KB each |
| My answers and My stories | twenty to thirty |
| One scorecard | a few KB up to ~250 KB. Up to ~500 KB for a 3-hour interview. |

There is one user and one computer, and only one window writes data at a time (`REL-08`).

## Where the data lives

Decided on 2026-12-20: the whole app's data lives in one folder from the start, as files. No separate database server.

```
~/.local/share/rehearse/
├── app/           ← the app's own files: jar, page, problem bank. install.sh puts them here, and an update changes only this (`APP-13`, draft)
├── data/          ← all your data: notes, scorecards, revision list, My answers, settings…
├── backups/       ← copies of the data before an app update, the last 3 (`REL-07`)
├── profile/       ← the app window's Chrome profile (not data, no backup needed)
├── claude-code/   ← Claude Code's empty working folder (not data)
└── server.json, server.log   ← the log holds only errors, not your data (`PRIV-07`)

~/.config/rehearse/config.json   ← AI settings and API keys, apart and safe (mode 600)
```

- **One folder, many small files:** each item has its own file: a note, a scorecard, a revision item… Not everything in one big file, because the running interview is saved on every turn (`INT-19`). With one big file, months of data would have to be rewritten on every turn: that would be slow, and one mistake could ruin everything.
- **Readable:** the files are JSON text. If needed, you can open them in any text editor.
- **Safe writing:** first write to a temp file, then put it in place of the old file (rename). If a crash happens in the middle, the old file stays intact (`REL-01`).
- **Backup:** copy the `data/` folder: to a pen drive, another disk or a cloud folder. To restore, put the folder back. That is why Release 1 has no separate export and import feature (`P2-05` later). A Google Drive backup also comes later (`P2-20`).
- **API keys are not in the backup:** they live in a separate file (`SEC-05`), so copying the data folder somewhere does not take the keys with it. After a restore, the keys must be entered again.
- **The app's own files are not data:** the problem bank, font and icon come with the project, and after install they live in `app/`, not in the data folder. The small database for SQL queries (`SQL-05`) is also only for running queries. The app's data does not live in it.
- Settings show the data folder's path and an "Open folder" button (`APP-12`).

## What to decide in phase 3

- The layout of the data folder: where each item's file goes, under what name, and what is inside.
- Where the version number lives, and how old data is converted to the new format (`REL-07`).
- How the backend knows which window is writing data right now (`REL-08`).
- How "saved together" (a note and its sections) will be guaranteed.
- How the list of scorecards will open quickly (`PERF-03`): keep a separate summary, or work it out by a query?
- How today's due revision items and the calendar can be found quickly, without reading every scorecard.
- If a feature like "a topic's score over time" comes later ([11-roadmap.md](11-roadmap.md)), how the data will be read.

No migration is needed. On 2026-12-19, and again on 2026-12-20, this computer had no saved data (`~/.local/share/rehearse/` does not exist), so the new design can start fresh.
