# Rehearse: API design

This folder says **how the page and the local backend talk**: every endpoint, with its request, reply, errors and the requirements it serves. It is phase 2 of the plan in [../product/README.md](../product/README.md). What to build is in [../product/](../product/README.md); where the data lives on disk is in [../database/](../database/README.md).

- **Status:** Draft, written on 2026-12-21. Choices made without the user are marked "Draft decision" and listed in the night notes for review.
- **Rule from the product document:** every endpoint serves a requirement ID such as `NOTE-03`. The map from requirements to endpoints is in [13-requirements-map.md](13-requirements-map.md).

## Who does what

The interview engine stays in the page (decided 2026-12-19): the plan, the moves, judging, the scorecard prompts, building sections from text, the backup-AI chain and all prompts. So there are **no** "start interview" or "send answer" endpoints. The backend:

- stores data as small JSON files and enforces the data rules (a note's sections go with it, the revision steps, Undo, one writing window);
- keeps the API keys and passes prompts to the AI, streaming the reply back;
- does the work a page cannot do: reading PDFs (Apache PDFBox), running Java and SQL in the `bwrap` sandbox, getting audio from a voice service, checking the system, opening the data folder.

## Files

| File | What it covers |
| --- | --- |
| [01-notes.md](01-notes.md) | Notes, sections, the topic tree, folders, the resume, coverage, mistakes in the notes |
| [02-interview.md](02-interview.md) | The ongoing interview: state, turns, the diary, editor text, scorecard pieces |
| [03-scorecards.md](03-scorecards.md) | Scorecards, the history list, Fix my mistakes, Recheck |
| [04-daily-practice.md](04-daily-practice.md) | Revision items and sessions, English patterns and explain practice, My answers, today's focus, the calendar |
| [05-progress.md](05-progress.md) | Subjects and topics, ratings data, speaking figures |
| [06-settings-and-ai.md](06-settings-and-ai.md) | Interview settings, app state, AI providers, models, keys, the backup list, usage and limits |
| [07-chat.md](07-chat.md) | Streaming AI replies (today's contract, kept) |
| [08-voice.md](08-voice.md) | Text-to-speech services, and the mic's speech-to-text service |
| [09-pdf.md](09-pdf.md) | Reading PDFs with PDFBox: text per page, page images, parts, dropping front and back matter |
| [10-code-runs.md](10-code-runs.md) | Running Java in the sandbox, Submit, measuring complexity, the problem bank |
| [11-sql.md](11-sql.md) | Running SQL on H2 in the sandbox |
| [12-system.md](12-system.md) | Status, System check, the data folder, backups and migration, the single writer, Undo, save errors |
| [13-requirements-map.md](13-requirements-map.md) | Every requirement ID → its endpoints, and the requirements that need no backend |
| [14-migration.md](14-migration.md) | Historical record of moving the page from `/api/store` to this API |
| [15-study.md](15-study.md) | The study timer: its plan and sounds, the running timer, saved plans, study minutes on the calendar |

## Conventions

### Address

- Base URL: `http://127.0.0.1:<port>`, where the port is 41917 or the next free one up to 41926 (`APP-04`). The server listens on `127.0.0.1` only (`SEC-01`).
- All API paths start with `/api/`. Request and reply bodies are JSON (`Content-Type: application/json; charset=utf-8`) unless an endpoint says otherwise (PDF upload, audio, the chat stream).

### Page routes (no token)

| Request | Reply |
| --- | --- |
| `GET /` and `GET /index.html` | `frontend/index.html` with `<meta name="mi-token" content="…">` and `<link rel="icon" href="/icon.svg" type="image/svg+xml">` inserted right after `<head>`, plus the security headers below |
| `GET /health` | `{"app":"rehearse","ok":true}` (the launcher uses it to find a running server, `APP-02`) |
| `GET /icon.svg` | the app icon, `image/svg+xml` |
| `GET /fonts/<name>.woff2` | a font file from `frontend/fonts/`, `font/woff2` (`PRIV-06`). The name must match `[A-Za-z0-9._-]+\.woff2`; anything else is 404. |
| `GET /src/<path>.js`, `GET /src/<path>.css` | the page's ES modules and style sheets from `frontend/src/`, `text/javascript` or `text/css` with `Cache-Control: no-store`. Each folder name must match `[A-Za-z0-9_-]+` (so no `..` and no hidden names), and the file must really be inside `frontend/src/` (a link pointing outside is 404). Other file types are 404. |

Anything else outside `/api/` is 404 `not_found`.

**Headers on the page:** `Content-Security-Policy` (`SEC-04`), `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`.

**CSP in Release 1** (nothing from the internet, `PRIV-06`):

```
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self';
img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:;
object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
```

The page runs only its own script files (`script-src 'self'`, no inline scripts): `index.html` loads `/src/theme-early.js`, `/src/styles/index.css` and the module `/src/main.js`, which imports the rest. Styles still allow `'unsafe-inline'` for `style` attributes. Nothing is loaded from the internet.

### Security checks on every request

Done in this order, before any route runs (`SEC-02`, `SEC-03`, `APP-05`):

1. **Host:** must be `127.0.0.1:<port>` or `localhost:<port>`. Otherwise **421** `bad_host`. This stops DNS rebinding.
2. **Token** (only for `/api/*`): the header `X-MI-Token` must equal the token written into the page. The token is new every time the server starts. It is compared in constant time.
3. **Origin** (only for `/api/*`): if the request has an `Origin` header, it must be `http://127.0.0.1:<port>` or `http://localhost:<port>`.

A missing or wrong token, or a foreign Origin, gets **403** `bad_token` ("Reload the app window."). The page reloads itself on a 403 to get a fresh token, so **403 is never used for any other error**. (Our own page always sends its own Origin, so a foreign Origin only ever comes from another site, which has no token either.)

### Which window may write

Only one window writes data (`REL-08`). Every page load makes a random window id and sends it as the header **`X-MI-Window`** on every request. The window first claims the writer role with `POST /api/window` ([12-system.md](12-system.md#one-writing-window-rel-08)). A write (`POST`, `PUT`, `PATCH`, `DELETE` on a data endpoint) from any other window gets **409** `not_writer`. Reads always work. Endpoints that store nothing (chat, PDF reading, code runs, voice, models) do not need the writer role.

### Errors

Every error reply is JSON:

```json
{"code": "not_found", "message": "Not found.", "reason": "optional detail code", "retryAt": 1766300000000}
```

- `code`: a fixed word the page can act on (list below).
- `message`: an English sentence that can be shown to the user as it is. It never contains an API key, and the server never logs it (`PRIV-07`).
- `reason`: optional, a second word that narrows the code (such as `usage_limit`).
- Some codes add fields, listed with the endpoint (such as `retryAt`, epoch milliseconds, on `rate_limited`).

| Code | HTTP | Meaning |
| --- | --- | --- |
| `bad_host` | 421 | Wrong Host header |
| `bad_token` | 403 | Missing or wrong token, or a foreign Origin. Nothing else uses 403. |
| `bad_request` | 400 | The JSON, an id, a field or a query value is not valid |
| `not_found` | 404 | No such endpoint or item |
| `method_not_allowed` | 405 | The path exists, but not with this method |
| `conflict` | 409 | The item changed in a way that blocks this request (details in `message`) |
| `not_writer` | 409 | Another window is the writer (`REL-08`) |
| `data_too_new` | 409 | The data folder was written by a newer Rehearse; the server only reads (`REL-07`) |
| `undo_expired` | 410 | The Undo window has passed (`REL-06`) |
| `too_large` | 413 | The body is bigger than the endpoint allows |
| `save_failed` | 507 | The data could not be written (disk full, no permission). The page keeps the data and tries again (`REL-09`). |
| `server_error` | 500 | Anything unexpected. The server keeps running (`APP-10`, `REL-04`). |
| `sandbox_missing` | 503 | `bwrap` (or Java) is missing, so code cannot run (`CODE-10`, `SEC-08`) |
| AI codes | various | `rate_limited`, `prompt_too_large`, `refused`, `no_key`, `bad_key`, `signed_out`, `setup`, `empty_completion`, `upstream_error`, `cancelled`: see [07-chat.md](07-chat.md#errors) |
| PDF codes | 413, 422 | `too_many_pages`, `pdf_unreadable`, `pdf_locked`: see [09-pdf.md](09-pdf.md#errors) |

### Status codes

| Status | When |
| --- | --- |
| 200 | A reply with a JSON body |
| 201 | An item was created; the body is the new item (or its summary) |
| 202 | A background job was started (PDF reading); the body says where to follow it |
| 204 | Nothing to send: a write that has no reply body, or a single item that does not exist yet where "nothing yet" is normal (`GET /api/interview`, `GET /api/resume`, `GET /api/settings`). The page reads 204 as `null`. |
| 4xx, 5xx | An error, with the JSON shape above |

A missing item in a path such as `/api/notes/{id}` is 404 `not_found`, not 204.

### Ids

- Every id matches `[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}` (today's rule, `SEC-06`). Anything else in a path is 400 `bad_request`, before any file is touched.
- The server makes the ids of new items: the creation time in milliseconds in base 36, then 5 random base-36 characters, such as `mj9x2k4qa7f3e`. They sort by time.
- A section's id is its note's id, `-`, and its number in the note with at least 4 digits: `mj9x2k4qa7f3e-0007` (the same form as today).
- An interview's id is also its scorecard's id.

Details of every item's shape: [../database/01-items.md](../database/01-items.md).

### Times and days

- Moments are numbers: milliseconds since 1970 (UTC), as JavaScript's `Date.now()`. Fields are named `at`, `addedAt`, `updatedAt` and so on.
- Days are text `YYYY-MM-DD` in the computer's local time zone (`DAILY-14`: "the calendar day in the computer's local time").

### Data version

Every file the server writes carries `"v": <data version>` (`REL-07`). The server adds it; the page neither sends nor needs it, and replies may include it. Release 1 started at version 1; version 2 since 2026-12-23 (the English patterns). See [12-system.md](12-system.md#backups-and-migration-rel-07).

### Body size limits

`SEC-06`. A bigger body is 413 `too_large`.

| Endpoint | Limit |
| --- | --- |
| `POST /api/chat` (images included) | 40 MB |
| `POST /api/pdf` (the PDF file) | 256 MB (draft) |
| `POST /api/notes`, `PUT /api/notes/{id}`, `PUT /api/resume` (a note with all its sections) | 32 MB |
| `POST /api/scorecards` | 8 MB |
| `PUT /api/interview` | 4 MB |
| `POST /api/run/java`, `POST /api/run/sql` | 4 MB |
| everything else | 1 MB |

### Streaming

Only `POST /api/chat` streams (see [07-chat.md](07-chat.md)): `text/plain; charset=utf-8`, sent in pieces as the AI writes. An error after the first byte is the character `\u0000` followed by the error JSON. Long jobs that are not text (reading a PDF) are followed by polling a job endpoint instead of streaming, because a poll is simple for both sides and survives a reload of the page.

### Undo

A delete that the user can undo (`REL-06`) replies `200 {"undo": "<undoId>"}`. `POST /api/undo/{undoId}` puts everything back within 10 minutes (the page offers it for 10 seconds). See [12-system.md](12-system.md#undo-rel-06).
