# Rehearse: data design

This folder says **where the data lives and what is inside each file**. It is phase 3 of the plan in [../product/README.md](../product/README.md). Decided on 2026-12-20: there is no database server. All data lives as small JSON files in one folder ([../product/10-data.md](../product/10-data.md#where-the-data-lives)), so this design is only the layout of that folder.

- **Status:** Draft, written on 2026-12-21, together with the API design in [../api/](../api/README.md).
- **Input:** [../product/10-data.md](../product/10-data.md) (what the app must remember).

| File | What it covers |
| --- | --- |
| This file | The folder layout, and what lives outside the data folder |
| [01-items.md](01-items.md) | The JSON shape of every item, how ids are made, the data version |
| [02-write-rules.md](02-write-rules.md) | Safe writes, saving several files together, deletes and Undo, the single writer, failed saves, migration and backups |
| [03-legacy-store.md](03-legacy-store.md) | Historical: the old `/api/store` files and how they turned into the new items (removed on 2026-12-27) |

## The rules in short

- **One small JSON file per item:** a note, a section, a scorecard, a revision item, one turn of the ongoing interview… Never one big file, because the ongoing interview is saved on every turn (`INT-19`), and one big file would rewrite months of data every time.
- **Readable:** UTF-8 JSON text, easy to open in any editor.
- **Safe writes:** a temp file first, then a rename over the old file (`REL-01`).
- **A data version in every file:** `"v": 2` since 2026-12-23 (`REL-07`; version 1 before the English patterns change).
- **Backup = copy the `data/` folder** (`APP-12`). Keys are not in it (`SEC-05`).

## Layout

`$XDG_DATA_HOME` is `~/.local/share` when it is not set; `$XDG_CONFIG_HOME` is `~/.config`.

```
$XDG_DATA_HOME/rehearse/                      folder mode 700
├── data/                                     ALL user data. To back up, copy this folder.
│   ├── settings.json                         interview settings (SETUP-12)
│   ├── app-state.json                        first run done, mic notice shown, theme… (J1, PRIV-05, APP-15)
│   ├── english-checks.json                   the English pattern checks counted: none twice, and the sessions of the charts (DAILY-17)
│   ├── library/                              the notes library (NOTE-*)
│   │   └── <noteId>/
│   │       ├── note.json                     one note: name, type, source, use, possible mistakes…
│   │       └── sections/
│   │           ├── 0000.json                 one section each, in reading order
│   │           └── 0001.json …
│   ├── coverage/<noteId>.json                which sections had questions, by section title (NOTE-18)
│   ├── interview/                            the ongoing interview, at most one (INT-19)
│   │   ├── interview.json                    state: settings copy, plan, phase, diary, problem copies…
│   │   ├── turns/00000.json …                one turn each
│   │   ├── editor.json                       the code, query or design notes being typed
│   │   ├── parts/<key>.json                  finished scorecard pieces (AI-30)
│   │   └── recordings/<n>.webm               spoken answers' audio, Opus (SCORE-29, Release 2)
│   ├── scorecards/<scorecardId>/
│   │   ├── scorecard.json                    the whole scorecard
│   │   ├── summary.json                      the small line for the history list (PERF-03)
│   │   ├── fix.json                          how far Fix my mistakes got (DAILY-06)
│   │   └── recordings/<n>.webm               the interview's recordings, moved here with the scorecard (SCORE-29)
│   ├── progress/<scorecardId>.json           each question's topic and score, speaking figures (PROG-*)
│   ├── topics/<topicId>.json                 the subject and topic list (PROG-02, PROG-03)
│   ├── revision/<itemId>.json                one revision item with its tries (DAILY-10)
│   ├── english/<patternId>.json              one English pattern: every sample, the wrong count per check (DAILY-17)
│   ├── explain/<YYYY-MM-DD>.json             one day's explain practice (DAILY-18)
│   ├── my-answers/<answerId>.json            one prepared answer with its practice tries (DAILY-11)
│   ├── activity/<YYYY-MM-DD>.json            what was practised that day, for the calendar (DAILY-14)
│   ├── ai-usage/<account>.json               calls and tokens per day, pauses, the user's limits (AI-17, AI-32)
│   ├── study/                                the study timer (STUDY-*)
│   │   ├── setup.json                        the plan being edited and the sounds
│   │   ├── run.json                          the running timer, at most one
│   │   └── plans/<planId>.json               one saved plan (STUDY-08)
│   └── meta/ notes/ chunks/ reports/ rindex/ today's generic store, only until the one-time import
├── backups/                                  copies of data/ made before a migration, the last 3 (REL-07)
│   └── 2026-12-21_09-30-00-v1/
├── trash/<undoId>/                           deleted items kept 10 minutes for Undo (REL-06)
├── tmp/                                      uploaded PDFs and sandbox work folders, emptied at start
├── cache/pdfbox/                             PDFBox's list of the computer's fonts, made on the first PDF, not data
├── profile/                                  the app window's Chrome profile (APP-07), not data
├── claude-code/                              Claude Code's empty working folder, not data
├── speech/                                   the local voice and mic (VOICE-17, Release 2), not data: made by speech/setup.sh
│   ├── venv/                                 the helper's Python environment
│   └── models/                               Parakeet, Kokoro and Piper files (about 0.9 GB)
├── app/                                      the jar, the page and the problem bank, put here by install.sh (draft, APP-13)
├── server.json                               {"port": 41917, "pid": 12345} of the running server
├── server.lock                               locked while a server runs on this data
└── server.log                                errors only, no user data (PRIV-07)

$XDG_CONFIG_HOME/rehearse/                    folder mode 700
└── config.json                               AI and voice settings and keys, file mode 600 (SEC-05)
```

Why these names:

- `library/` and not `notes/`: `notes/` is the name today's generic store already uses for its own files.
  - Keeping the old names free lets `server.py` and the Java server work on the same folder during the move ([03-legacy-store.md](03-legacy-store.md)).
- A note is a folder, so the note and all its sections can be written and replaced together in one step ([02-write-rules.md](02-write-rules.md#saving-several-files-together)).
- A scorecard is a folder, so the small summary and the often-written Fix my mistakes progress sit next to the big scorecard without rewriting it.
- `progress/`, `activity/` and the scorecard summaries are small copies made by the server from the scorecards, so the Home screen, the history list and the calendar never read whole scorecards ([../product/10-data.md](../product/10-data.md#what-to-decide-in-phase-3)).
- `coverage/` is apart from `library/`, so replacing a note (`NOTE-20`) does not touch it;
  - it is keyed by section title, so coverage survives the replacement.
- `trash/`, `tmp/` and `backups/` are outside `data/`: a copy of `data/` holds only real data.

## How the phase 3 questions are answered

[../product/10-data.md](../product/10-data.md#what-to-decide-in-phase-3) listed what this phase must decide:

| Question | Answer |
| --- | --- |
| Where each item's file goes, its name, what is inside | The layout above and [01-items.md](01-items.md) |
| Where the version lives, how old data is converted (`REL-07`) | `"v"` in every file; migration on a copy, then swap ([02-write-rules.md](02-write-rules.md#migration-rel-07)) |
| How the backend knows which window writes (`REL-08`) | The `X-MI-Window` header and a writer kept in the server's memory ([02-write-rules.md](02-write-rules.md#one-writing-window-rel-08)) |
| How "saved together" (a note and its sections) is guaranteed | The note's folder is written in `tmp` form and renamed into place ([02-write-rules.md](02-write-rules.md#saving-several-files-together)) |
| How the scorecards list opens quickly (`PERF-03`) | One small `summary.json` per scorecard |
| How today's due revision items and the calendar are found quickly | Revision items are small files (a thousand at most) read in one go; the calendar reads one small file per day |
| How "a topic's score over time" can be read later | `progress/<scorecardId>.json` already has every question's topic, score and time |

## Outside the data folder

### `server.json`

**`server.json`** holds the running server's port and process id.

- The launcher reads it and asks `GET /health` to find a running server to reuse (`APP-02`).
- The server removes it when it stops, if it still holds its own pid.

### `server.lock`

**`server.lock`** is locked (an operating-system file lock) by the server for as long as it runs.

- A second server started on the same data cannot get the lock and stops at once, so two servers never write the same files.

### Launcher

**Launcher** (`java -jar rehearse.jar --launch`): reuses a running server, or starts one in the background and waits for `/health`;

- then opens Chrome with `--app=http://127.0.0.1:<port>/`, `--user-data-dir=<profile>` and `--class=Rehearse` (`APP-01`, `APP-07`).
- If a Rehearse window is already open, it first tries to bring it to the front (with `wmctrl` when it is installed);
- if that does not work, it opens a window, which then shows "Rehearse is already open in another window" (`REL-08`).

### Idle stop

**Idle stop:** the server stops after 15 minutes without requests, measured on a monotonic clock, so a clock change does not affect it (`APP-03`, `REL-05`).

- A running AI call or code run counts as activity.

### `server.log`

**`server.log`**: errors only, under 1 MB, without user data (`PRIV-07`, [../api/12-system.md](../api/12-system.md#the-log-priv-07)).

### `config.json`

**`config.json`** ([01-items.md](01-items.md#configjson)) holds the AI providers' base URLs, models and keys, the backup list, and the voice service's settings and key.

- It is not in the data folder, so a copy of the data never carries keys;
- after a restore the keys are entered again ([../product/10-data.md](../product/10-data.md#where-the-data-lives)).