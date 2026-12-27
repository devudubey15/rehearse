# Historical migration: moving the page to the new API

The page migration is complete: `frontend/` is the current page, and the old `frontend/` page and `server.py` have been removed. This document records the migration. The compatibility APIs, `/api/store` and `POST /api/legacy/import`, were removed on 2026-12-27.

Today's page talks to `server.py` through a generic store (`/api/store/{list}/{id}`) plus `/api/config`, `/api/models`, `/api/chat` and `/api/ping`. This file says how the page moves to the API in this folder without breaking daily practice (milestone 1 in [../product/11-roadmap.md](../product/11-roadmap.md#release-1-build-order-milestones)), and **exactly what must change in `frontend/index.html`**.

## What keeps working during the move

The Java server serves **both** APIs:

- Today's endpoints exactly as `server.py` does: `/api/ping`, `/api/config`, `/api/models`, `/api/chat`, and the generic store below. So today's page runs unchanged on the Java server, and the menu launcher can switch from `server.py` to the jar before the page changes.
- The new endpoints in this folder.
- Today's CSP (with cdnjs and Google Fonts), until the page change that drops pdf.js and the Google Fonts links ([README.md](README.md#page-routes-no-token)).

### The generic store (kept only for today's page)

`/api/store/{list}` and `/api/store/{list}/{id}`, where `list` is `meta`, `notes`, `chunks`, `reports` or `rindex`, and ids match `[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}`.

| Request | Reply |
| --- | --- |
| `GET /api/store/{list}` (`?field=value` filters; a non-string field is compared as its JSON text) | 200, an array of docs, each with its `id` |
| `GET /api/store/{list}/{id}` | 200, the doc with its `id`, or 204 when it is missing |
| `PUT /api/store/{list}/{id}` | 204 (the body must be a JSON object, at most 8 MB; an `id` field in it is dropped) |
| `DELETE /api/store/{list}/{id}` | 204, also when it was missing |

An unknown list is 404; a bad id is 400; a body that is not a JSON object is 400. The files stay where `server.py` keeps them, `data/<list>/<id>.json`, so `server.py` and the jar can replace each other during the move and see the same data. These requests need no `X-MI-Window` header, because today's page does not send one.

## The one-time import of old data

When the new page starts and `GET /api/status` says `legacyStore: true`, it calls:

### `POST /api/legacy/import`

The server:

1. copies the whole data folder to `backups/` first (`REL-07`);
2. converts the old lists into the new items ([../database/03-legacy-store.md](../database/03-legacy-store.md) has the field-by-field mapping): `notes` + `chunks` → notes and sections (a note marked `resume` becomes the resume), `reports` → scorecards with their summaries and Progress entries, `meta/settings` → settings, `meta/session` → the ongoing interview;
3. moves the new items into `data/` one by one, skipping any id that is already there;
4. only when every item is in place, removes the old list folders from `data/` (they stay in the backup).

Reply 200 `{"notes": 4, "resume": true, "scorecards": 12, "settings": true, "interview": false}`. If anything fails, the old folders stay, the reply is 500 `server_error` with a message, and the page can go on with the old data through `/api/store`; calling the import again finishes the job without adding anything twice ([../database/03-legacy-store.md](../database/03-legacy-store.md#how-the-import-runs)). Errors: 409 `not_writer`, 409 `conflict` (nothing to import).

## What must change in `frontend/index.html`

The page is not changed tonight (backend only). These are the changes, in the order they appear in the page today.

### Every request

1. Make a window id at load (`newId()` plus random), send it as `X-MI-Window` in `HDR` next to `X-MI-Token`.
2. At start, call `POST /api/window`. On 409 `not_writer`, show "Rehearse is already open in another window" with "Use this window" (`POST /api/window {"takeOver": true}`), and write nothing until then (`REL-08`).
3. Any write that gets 409 `not_writer` shows the same message. Any write that gets 507 `save_failed` keeps the data, shows "Not saved", and sends the same request again after a few seconds (`REL-09`).
4. A 204 reply means `null`. A 404 on a single item means it is gone (today the store wrapper turns 404 into `null`).

### The `Store` module (today around "storage: the local server")

Replace the generic `Store` with small functions per resource. The in-memory mode for a page opened without the server can stay as it is.

| Today | New |
| --- | --- |
| `Store.get('meta', 'settings')` | `GET /api/settings` (204 → defaults) |
| `Store.put('meta', 'settings', S.set)` | `PUT /api/settings` |
| `Store.list('notes')` | `GET /api/notes` and `GET /api/resume` |
| `saveNote()`: one `PUT chunks/<id>-NNNN` per section, then `PUT notes/<id>` | One `POST /api/notes` with `sections: [{title, level, parent, pages, text}]`. Rename fields: `kind` → `type`, `on` → `use`, `ocr` → `readByAI`, `at` → `addedAt`; `chars` and `chunks` are counted by the server (`characters`, `sections`). |
| The "Resume" checkbox on a note (`resume: true`, only one) | The Resume section: `PUT /api/resume`, `PATCH /api/resume`, `DELETE /api/resume`, and `POST /api/notes/{id}/make-resume` for "Move it to the Resume section?" (`NOTE-08`) |
| `chunksOf(id)`: `Store.where('chunks', 'note', id)` | `GET /api/notes/{id}/sections?text=1` |
| `delNote()`: delete every chunk, then the note | `DELETE /api/notes/{id}`, then a 10-second Undo toast calling `POST /api/undo/{undoId}` (`REL-06`) |
| Toggling a note's checkbox: `Store.put('notes', …)` | `PATCH /api/notes/{id}` `{"use": …}` |
| `resumeSession()`: `Store.get('chunks', id)` per referenced section | One `GET /api/sections?ids=…` |
| `saveSession()`: `PUT meta/session` with the whole session | `PUT /api/interview` with the session **without** `turns` (rename `at` → `startedAt`, `refs` → `sectionRefs`, `cv` → `resumeNote`), plus `PUT /api/interview/turns/{n}` for each new or changed turn. Turn fields: `meta` → `judgement`, `code` → `isCode`, `secs` → `seconds`. The 240,000-character trimming of old turns is no longer needed. |
| `Store.get('meta', 'session')` at start | `GET /api/interview` (turns come back sorted) |
| `discardSession()`: `Store.del('meta', 'session')` | `DELETE /api/interview`, with Undo |
| `finish()`: `PUT reports/<id>`, `PUT rindex/<id>`, `DELETE meta/session` | One `POST /api/scorecards` `{"scorecard": {…}, "coverage": […], "noteIssues": […], "revision": […]}`. In the scorecard: the evaluation fields (`overall`, `verdict`, `summary`, `strengths`, `improve`, `communication`, `topics`, `questions`, `next_steps`) move under `evaluation`, `next_steps` → `nextSteps`, `mins` → `minutes`. The server removes the ongoing interview itself. |
| `Store.list('rindex')` | `GET /api/scorecards` (`mins` → `minutes`) |
| `openReport()`: `Store.get('reports', id)` | `GET /api/scorecards/{id}` |
| Deleting a scorecard: `Store.del('reports', …)`, `Store.del('rindex', …)` | `DELETE /api/scorecards/{id}`, with Undo |
| `storeNote()` text "saved on this computer" | Also show the data folder from `GET /api/status` in Settings, with "Open folder" (`APP-12`) |
| On start | If `GET /api/status` says `legacyStore: true`, call `POST /api/legacy/import` once and reload the lists |

### PDF reading (`PRIV-06`, `NOTE-22`)

Remove `loadPdf()`, `pageText()`, `pageJpeg()` and the cdnjs script loading. `addPdf()` becomes:

1. `POST /api/pdf` with the file as the body (`Content-Type: application/pdf`, `X-File-Name`).
2. Poll `GET /api/pdf/{job}` every 500 ms; show "Reading page {done} of {pages}".
3. `GET /api/pdf/{job}/result`. If `scanned`, ask as today (`NOTE-04`), then for each group of up to 4 pages `POST /api/pdf/{job}/images` and send the data URLs to `AI.run` as images (`toDataURL` is no longer needed for them).
4. Otherwise build sections from the `content` pages: `C.chunkPages(pages.map(p => p.text), name)` keeps working when non-content pages have empty text; later the outline builds the topic tree (`NOTE-15`).
5. Keep `skipped` on the note and show "Skipped: …".
6. `DELETE /api/pdf/{job}`.

### Font (`PRIV-06`)

Remove the two Google Fonts `preconnect` links and the stylesheet link; add `@font-face` rules for `/fonts/<file>.woff2` (the Hanken Grotesk files go in `frontend/fonts/` with their OFL license). After this change the server switches to the Release 1 CSP (no Google or cdnjs domains).

### AI settings

`GET /api/config` and `POST /api/config` keep their shape, so the AI settings dialog works as it is. Later changes (backup list, usage chip) use the new fields and endpoints in [06-settings-and-ai.md](06-settings-and-ai.md).

### Tests

- `tests/drive.mjs` answers `/api/chat` itself and needs no change for the store move. After the PDF change, the optional `[pdf]` argument exercises `POST /api/pdf`.
- `tests/core.test.mjs` tests the page's pure functions and is not affected.

## Order of the switch

1. **Now (Java steps through the launcher):** the jar serves today's API, including `/api/store`, at the same file paths. The launcher can switch to the jar (needs the user's yes).
2. **The page change:** the page moves to the new API in one change, not area by area, because notes saved through `/api/store` would not show in `/api/notes` and the other way round. On its first start it imports the old data.
3. **Clean-up:** remove `/api/store` and `POST /api/legacy/import` from the server, remove `server.py`, and switch to the Release 1 CSP. Milestone 1 is then done.
