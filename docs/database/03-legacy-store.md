# Today's generic store, and how it becomes the new items

> **Historical.** `/api/store` and `POST /api/legacy/import` were removed from the Java server on 2026-12-27, after the user's data had been imported. This file records how the import worked.

Today's page saves everything through `/api/store/{list}/{id}` into five folders in `data/`. The Java server keeps serving them unchanged during the move ([../api/14-migration.md](../api/14-migration.md)), at the **same paths** as `server.py`, so the two servers can replace each other. When the page moves to the new API, `POST /api/legacy/import` turns them into the new items once.

These files have no `"v"`: they are data version 0.

## Today's lists

| Folder | One file per | Shape today |
| --- | --- | --- |
| `data/meta/settings.json` | the settings | `{role, exp, round, style, mins, company, lang, intro, practice, provider, speed, voiceOn, voice, rate}` |
| `data/meta/session.json` | the ongoing interview | `{at, settings, plan, phase, topic, follow, nudged, opening, qcount, turns, activeMs, topicStartMin, status, focus, cv, refs}`; no `id`: the store drops it (see the note below) |
| `data/notes/<noteId>.json` | a note | `{name, kind, size, pages?, chars, chunks, on, resume, at, ocr?}` |
| `data/chunks/<noteId>-<NNNN>.json` | a section | `{note, n, title, text}` |
| `data/reports/<id>.json` | a scorecard | `{overall, verdict, summary, strengths, improve, communication, topics, questions, next_steps, at, mins, settings, interviewer, stats, turns}` |
| `data/rindex/<id>.json` | a scorecard's list line | `{at, verdict, overall, role, round, mins}` |

A turn today is `{who, text, via, code, words?, secs?, phase?, meta: {score, verdict, missed, move}}`.

## Field by field

### `meta/settings` → `settings.json`

Copied as it is, plus `"type": "industry"` (today a notes interview is chosen by ticking notes; the user picks the type again in Prepare) and `"v": 1`. `provider` is kept until the page uses the backup list.

### `notes/<id>` → `library/<id>/note.json`

| Today | New |
| --- | --- |
| file name | `id` (the same) |
| `name` | `name`, and also `source` |
| `kind` (`pdf`, `md`, `txt`, `text`) | `type` (same values) |
| `size`, `pages` | `size`, `pages` (`null` when missing) |
| `ocr` | `readByAI` |
| `on` | `use` |
| `resume` | `isResume`. If several notes say `resume`, only the newest keeps it (`NOTE-08`: one resume). A resume that is not a PDF stays a normal note. |
| `at` | `addedAt` and `updatedAt` |
| `chars`, `chunks` | `characters`, `sections`: counted again from the sections |
| | `folder: null`, `skipped: null`, `issues: []` |

### `chunks/<noteId>-<NNNN>` → `library/<noteId>/sections/<NNNN>.json`

| Today | New |
| --- | --- |
| file name | `id` (the same) |
| `note` | `note` |
| `n` | `order` |
| `title`, `text` | `title`, `text` |
| | `level: 1`, `parent: null` (today's sections are flat), `use: true` |
| | `pages`: for a PDF note, read from today's title, which looks like `name · p.12–14 · first line`; else `null` |

A chunk whose note no longer exists is left out.

### `reports/<id>` → `scorecards/<id>/`

| Today | New |
| --- | --- |
| file name | `id` (the same) |
| `overall`, `verdict`, `summary`, `strengths`, `improve`, `communication`, `topics` | the same names under `evaluation` |
| `questions[]` `{q, gist, score, missed, better, revise}` | `evaluation.questions[]`, the same fields plus `n` (its index), `kind: "question"`, and `subject`, `topic`, `sections`, `star`, … as `null` |
| `next_steps` | `evaluation.nextSteps` |
| `at`, `settings`, `interviewer`, `stats` | the same |
| `mins` | `minutes` |
| `turns[]` `{who, text, via, code, meta}` | `turns[]` with `code` → `isCode`, `meta` → `judgement` |

`summary.json` is made from it as for a new scorecard. `rindex` files are not needed (a `rindex` file without its report is ignored).

**Progress:** today's questions carry no topic, so each imported scorecard's Progress entry is built from its `topics` instead: one entry per topic, `score` = the topic's 0–10 score ÷ 2, subject "Other", marked `"imported": true`. The user can move these topics to the right subject (`PROG-03`). (Draft decision; the alternative was to leave old scorecards out of Progress.)

### `meta/session` → `interview/`

| Today | New |
| --- | --- |
| (none) | `id`: a new id. Today's file has lost the interview's id, because the store drops the `id` field of every doc it saves. |
| `at` | `startedAt` |
| `status` (`planning`, `live`, `reporting`) | `status` |
| `settings`, `plan`, `focus` | the same |
| `phase`, `topic`, `follow`, `nudged`, `opening`, `qcount`, `activeMs`, `topicStartMin` | inside `state` |
| `cv` | `resumeNote` |
| `refs` | `sectionRefs` |
| `turns[i]` | `turns/<i>.json`, renamed as for scorecards, with `interview` set |

A session with `status` other than `planning`, `live` or `reporting`, or without a `plan`, is not imported.

**A bug in today's page, found while writing this:** because the store drops `id`, an interview that is resumed after the window was closed gets the id `session` when it is read back, so its scorecard is saved as `reports/session.json`, and the next resumed interview's scorecard overwrites it. The new API keeps the id inside the interview, so this cannot happen there; the import keeps a `reports/session.json` it finds as a normal scorecard.

## How the import runs

1. The server copies the whole `data/` folder to `backups/` first (`REL-07`).
2. It builds each new item in a hidden staging folder next to its place (`.new-<id>-<random>`, the same "folder written in one step" rule as every other write, [02-write-rules.md](02-write-rules.md)).
3. It renames each item into place, one by one. An item whose id already exists in `data/` is skipped, so running the import again after a crash finishes the job without adding anything twice.
4. Only when every item is in place does it delete the five old folders from `data/` (they are still in the backup).

Until step 4, today's page still sees all its data through `/api/store`.
