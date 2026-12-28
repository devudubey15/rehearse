# Notes, sections and the resume

Requirements: `NOTE-01` to `NOTE-22` ([../product/03-notes.md](../product/03-notes.md)), `SCORE-14`, `DAILY-07`, `PRIV-01`, `REL-01`, `REL-06`.

**How a note gets here.** The page reads `.md` and `.txt` files itself, and sends a PDF to [`POST /api/pdf`](09-pdf.md) for its text. Then the page builds the topic tree and the sections (building sections stays in the page, decided 2026-12-19) and saves the note with all its sections in **one** request. The server writes the note and its sections together or not at all (`REL-01`, "saved together" in [../product/10-data.md](../product/10-data.md#rules)).

**The resume** is a note with `isResume: true`. It never shows in the notes list; it has its own endpoints (`NOTE-08`).

## Endpoints

| Method and path | What it does | Requirements |
| --- | --- | --- |
| `GET /api/notes` | List the notes (not the resume) | `NOTE-06`, `NOTE-12`, `PERF-03` |
| `POST /api/notes` | Add a note with all its sections | `NOTE-01` to `NOTE-05`, `NOTE-13`, `NOTE-15` |
| `GET /api/notes/{id}` | One note, with its possible mistakes | `NOTE-06`, `SCORE-14` |
| `PUT /api/notes/{id}` | Replace a note's text and sections, keeping coverage and mistakes | `NOTE-20` |
| `PATCH /api/notes/{id}` | Change `use` (the checkbox) or `name` | `NOTE-06`, `NOTE-12` |
| `DELETE /api/notes/{id}` | Delete a note and its sections, with Undo | `NOTE-07`, `REL-06` |
| `GET /api/notes/{id}/sections` | The topic tree: titles only, or with text | `NOTE-15`, `NOTE-16`, `NOTE-17`, `INT-01` |
| `PATCH /api/notes/{id}/sections` | Tick or untick sections in the syllabus | `NOTE-16` |
| `GET /api/sections?ids=…` | A few sections by id, with text | `INT-04`, `AI-30`, `DAILY-07`, `SCORE-18` |
| `POST /api/notes/{id}/make-resume` | Move a note to the Resume section | `NOTE-08` |
| `GET /api/resume` | The resume, or 204 | `NOTE-08` |
| `PUT /api/resume` | Add or replace the resume (PDF only) | `NOTE-08` |
| `PATCH /api/resume` | Turn "use the resume" on or off | `NOTE-08` |
| `DELETE /api/resume` | Remove the resume, with Undo | `NOTE-08`, `REL-06` |
| `GET /api/resume/sections` | The resume's sections | `NOTE-08`, `DAILY-11` |
| `GET /api/coverage?note={id}` | What each section has had so far | `NOTE-18` |
| `PATCH /api/notes/{id}/issues/{issueId}` | Mark a possible mistake "Fixed" or "My notes are right" | `SCORE-14` |

Coverage and possible mistakes are **written** when a scorecard is saved ([03-scorecards.md](03-scorecards.md#post-apiscorecards)), so a finished interview updates them in the same request.

## The note summary

What the list and most replies return. Never the section texts.

```json
{
  "id": "mj9x2k4qa7f3e",
  "name": "Java notes.md",
  "type": "md",
  "source": "java-prep/core/Java notes.md",
  "folder": "java-prep",
  "size": 48213,
  "pages": null,
  "readByAI": false,
  "skipped": null,
  "characters": 46120,
  "sections": 38,
  "use": true,
  "isResume": false,
  "openIssues": 2,
  "addedAt": 1766300000000,
  "updatedAt": 1766300000000
}
```

| Field | Meaning |
| --- | --- |
| `type` | `pdf`, `md`, `txt` or `text` (pasted text) (`NOTE-01`, `NOTE-02`, `NOTE-06`) |
| `source` | The file name, or for a folder import the path inside the folder, so the same file is recognised when it comes again (`NOTE-13`, `NOTE-20`). Empty for pasted text. |
| `folder` | The imported folder's name, or `null` (`NOTE-13`) |
| `size`, `pages` | Bytes of the original file; pages of a PDF, else `null` |
| `readByAI` | A scanned PDF that the AI read (`NOTE-04`) |
| `skipped` | What reading dropped: `{"blankPages": [3, 4], "removed": [{"what": "index", "from": 480, "to": 500}], "failed": [{"from": 120, "to": 170}]}`, or `null` (`NOTE-22`, `REL-10`) |
| `characters`, `sections` | Worked out by the server from the sections |
| `use` | "Use in this interview" (`NOTE-06`) |
| `openIssues` | Possible mistakes not yet marked (`SCORE-14`) |

## `GET /api/notes`

Query: `folder=<name>` (optional) lists only the notes from that imported folder, used when the same folder is dropped again (`NOTE-20`).

Reply 200: `{"notes": [<note summary>, …]}`, oldest first (the order they were added). Fast even with a hundred notes: it reads only the small note files, never the sections (`PERF-03`).

## `POST /api/notes`

Adds a note and all its sections in one go.

```json
{
  "name": "Java notes.md",
  "type": "md",
  "source": "java-prep/core/Java notes.md",
  "folder": "java-prep",
  "size": 48213,
  "pages": null,
  "readByAI": false,
  "skipped": null,
  "use": true,
  "sections": [
    {"title": "Collections", "level": 1, "parent": null, "pages": null, "text": ""},
    {"title": "Collections › HashMap", "level": 2, "parent": 0, "pages": null, "text": "A HashMap stores…"}
  ]
}
```

- `sections` is in reading order. `parent` is the **index** of the parent section in this same array, or `null` for a top-level section; the server turns it into the parent's id (`NOTE-15`). `level` is 1 for a chapter, 2 for a section, 3 for a sub-section, and so on.
- A section may have empty `text` when it only holds sub-sections (a chapter heading in the tree).
- `pages` is `[first, last]` for a PDF section, used by "Open in notes · p. 12" (`DAILY-07`), else `null`.
- Limits: at most 20,000 sections and 32 MB per request; `name` up to 300 characters, `title` up to 300, `source` up to 1,000.
- New sections start with `use: true`.

Reply 201: the note summary.

Errors: 400 `bad_request` (a missing field, a `parent` that does not point to an earlier section, no sections at all), 413 `too_large`, 409 `not_writer`, 507 `save_failed`.

The server does **not** refuse a second note with the same `source`. The page asks "Replace the old note?" first and then uses `PUT` (`NOTE-20`); if the user says no, the file is skipped (Draft decision).

## `GET /api/notes/{id}`

Reply 200: the note summary plus its possible mistakes:

```json
{
  "...": "every field of the note summary",
  "issues": [
    {"id": "mjab1c2d3e4f5", "section": "Collections › HashMap", "notesSay": "HashMap is synchronized.",
     "correct": "HashMap is not synchronized; use ConcurrentHashMap for concurrent access.", "since": null,
     "sure": true, "scorecard": "mj9x2k4qa7f3e", "at": 1766300000000, "status": "open"}
  ]
}
```

`section` is the section's **title**, so the mistake stays tied to the right place after the note is replaced (`NOTE-20`). `sure: false` means "Your notes may be outdated here". `status` is `open`, `fixed` or `notes_right` (`SCORE-14`).

Errors: 404 `not_found`.

## `PUT /api/notes/{id}`

Replaces the text and sections of an existing note: "Replace the old note?" → Yes (`NOTE-20`). The body is the same as `POST /api/notes`.

- The note keeps its `id`, `addedAt`, `use` and its possible mistakes.
- The old sections are replaced as a whole. New sections get new ids.
- Coverage is kept for every section whose title is the same as before, because coverage is stored by title ([../database/01-items.md](../database/01-items.md#coverage)). The syllabus ticks are kept the same way.
- The old and new versions are swapped in one step: a crash leaves either the whole old note or the whole new one ([../database/02-write-rules.md](../database/02-write-rules.md)).

Reply 200: the note summary. Errors as for `POST`, plus 404 `not_found`.

## `PATCH /api/notes/{id}`

```json
{"use": false}
```

Allowed fields: `use` (boolean), `name` (text). Reply 200: the note summary. Errors: 400, 404, 409 `not_writer`, 507.

## `DELETE /api/notes/{id}`

Deletes the note, all its sections and its coverage (`NOTE-07`). Scorecards are complete on their own, so they are not touched.

Reply 200: `{"undo": "<undoId>"}`. `POST /api/undo/{undoId}` brings the note, its sections and coverage back (`REL-06`, [12-system.md](12-system.md#undo-rel-06)).

Errors: 404, 409 `not_writer`, 507.

## `GET /api/notes/{id}/sections`

The topic tree for one note (`NOTE-15`).

Query: `text=1` adds each section's `text`. Without it the reply has titles only, which is what the plan sends to the AI (`NOTE-17`). The page reads the text of the ticked sections itself to cut it into parts (`NOTE-23`), but sends the AI only one part at a time (`NOTE-24`); there is no endpoint for parts or points.

```json
{
  "note": "mj9x2k4qa7f3e",
  "sections": [
    {"id": "mj9x2k4qa7f3e-0000", "order": 0, "parent": null, "level": 1, "title": "Collections", "pages": null, "use": true, "characters": 0},
    {"id": "mj9x2k4qa7f3e-0001", "order": 1, "parent": "mj9x2k4qa7f3e-0000", "level": 2, "title": "Collections › HashMap", "pages": null, "use": true, "characters": 2210}
  ]
}
```

In reading order. Errors: 404.

## `PATCH /api/notes/{id}/sections`

Ticks or unticks parts of the syllabus (`NOTE-16`).

```json
{"use": {"mj9x2k4qa7f3e-0003": false, "mj9x2k4qa7f3e-0004": false}}
```

or `{"useAll": true}` to tick everything again. Unticking a chapter does not untick its children on the server: the page sends every id it changes, so the rule stays in one place (the page).

Reply 204. Errors: 400 (an id from another note), 404, 409 `not_writer`, 507.

## `GET /api/sections?ids=a,b,c`

Reads a few sections with their text, by id, from any notes: the current topic's sections on each turn (`INT-04`), a topic's sections for a scorecard piece (`AI-30`), "Open in notes" (`DAILY-07`), Recheck (`SCORE-18`).

- At most 50 ids per request.
- Reply 200: `{"sections": [{"id", "note", "noteName", "order", "parent", "level", "title", "pages", "use", "text"}, …]}` in the order asked. An id that no longer exists (the note was deleted or replaced) is simply left out, so the page can show "that section has been deleted" (`DAILY-07`).

Errors: 400 (a bad id or more than 50).

## The resume (`NOTE-08`)

### `GET /api/resume`

Reply 200: the resume's note summary (with `isResume: true`), or 204 when there is none.

### `PUT /api/resume`

Adds the resume, or replaces the old one. The body is the same as `POST /api/notes`, and `type` must be `pdf` ("Please add your resume as a PDF." is the page's message; the server answers 400 `bad_request` with the same sentence). The old resume, if any, is deleted in the same step. `use` defaults to `true`.

Reply 200: the new resume's summary. Errors: 400, 413, 409 `not_writer`, 507.

### `POST /api/notes/{id}/make-resume`

"This looks like a resume. Move it to the Resume section?" → Yes. The note leaves the notes list and becomes the resume; an older resume is deleted in the same step. The note must be a PDF.

Reply 200: the resume's summary. Errors: 400 (not a PDF), 404, 409 `not_writer`, 507.

### `PATCH /api/resume`

`{"use": false}`: the switch "use the resume in interviews" (default on). Reply 200: the summary. Errors: 404 (no resume), 409, 507.

### `DELETE /api/resume`

Reply 200 `{"undo": "<undoId>"}`. Errors: 404, 409, 507.

### `GET /api/resume/sections`

Same reply as `GET /api/notes/{id}/sections` for the resume, `text=1` included the same way. Contact details are removed **in the page** before anything goes to the AI (`PRIV-09`); the server keeps the text as it was read, so the user's own file is never changed. 404 when there is no resume.

## Coverage (`NOTE-18`)

### `GET /api/coverage?note={id}`

```json
{
  "note": "mj9x2k4qa7f3e",
  "sections": {
    "mj9x2k4qa7f3e-0001": {"asked": 3, "lastAt": 1766300000000, "lastScore": 2}
  }
}
```

Only sections that have had a question are listed. The page shows it in the Chapters window (`NOTE-18`). Since 2026-12-28 it does not change what an interview asks: From my notes goes through every ticked section in order (`SETUP-14`). Errors: 404.

Coverage is written by `POST /api/scorecards` (field `coverage`), never on its own.

## Possible mistakes in the notes (`SCORE-14`)

They are added by `POST /api/scorecards` (field `noteIssues`) and listed in `GET /api/notes/{id}`.

### `PATCH /api/notes/{id}/issues/{issueId}`

```json
{"status": "fixed"}
```

`status` is `fixed` or `notes_right` (the two buttons), or `open` to undo a click. The issue stays in the file with its status, so the list can show what was fixed; `openIssues` counts only `open` ones.

Reply 200: the issue. Errors: 400, 404, 409, 507.

## Folders (`NOTE-13`)

There is no folder endpoint. The page reads the dropped folder (all `.md`, `.txt` and `.pdf` files, sub-folders included), says what it skipped, and adds each file as a note with `folder` set to the folder's name and `source` set to the path inside it. Dropping the same folder again: `GET /api/notes?folder=<name>` finds the old notes, and each file with the same `source` is replaced with `PUT` (`NOTE-20`). Notes from the old folder that are no longer in it are kept, and the page says so (Draft decision).
