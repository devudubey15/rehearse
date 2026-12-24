# Reading PDFs

Requirements: `NOTE-01`, `NOTE-03`, `NOTE-04`, `NOTE-08`, `NOTE-14`, `NOTE-15`, `NOTE-19`, `NOTE-22`, `REL-10`, `PERF-04`, `PRIV-06` ([../product/03-notes.md](../product/03-notes.md)).

Decided 2026-12-19: pdf.js leaves the page, and the Java backend reads PDFs with Apache PDFBox. The backend gives the text of each page, the outline (bookmarks or the table of contents), page images for scanned pages, and what it removed. Building sections and the prompt for having the AI read scanned pages stay in the page.

## How it works

1. The page uploads the file: `POST /api/pdf`. The server saves it to a temporary file and answers at once with a job id (202).
2. The server reads the PDF **in the background, in parts of 50 pages** (draft), in a separate Java process, so a broken or huge PDF can never hang or crash the server (`REL-10`, `REL-04`). Each part has a time limit of 60 seconds (draft). A part that breaks the limit, or a page that cannot be read, is left out and reported; the other pages are kept.
3. The page asks for progress with `GET /api/pdf/{job}` every half second, and shows "Reading page 12 of 80" (`NOTE-03`). The rest of the app keeps working meanwhile (`PERF-04`).
4. When the job is `done`, the page reads the result, builds the topic tree and sections, and saves the note with `POST /api/notes` ([01-notes.md](01-notes.md)). Then it deletes the job.
5. For scanned pages, the page asks first (`NOTE-04`, `NOTE-19`), then gets the chosen pages as images (`POST /api/pdf/{job}/images`) and sends them to the AI with `POST /api/chat`.

## Endpoints

| Method and path | What it does | Requirements |
| --- | --- | --- |
| `POST /api/pdf` | Upload a PDF and start reading it | `NOTE-01`, `NOTE-03`, `NOTE-14`, `NOTE-08` |
| `GET /api/pdf/{job}` | Progress | `NOTE-03`, `NOTE-22`, `PERF-04` |
| `GET /api/pdf/{job}/result` | Text per page, outline, what was removed | `NOTE-03`, `NOTE-15`, `NOTE-22`, `REL-10` |
| `POST /api/pdf/{job}/images` | Some pages as JPEG images | `NOTE-04`, `NOTE-19` |
| `DELETE /api/pdf/{job}` | Stop reading, and delete the temporary file | `NOTE-22` |

Reading a PDF stores nothing in the data folder, so these endpoints need no writer role.

## `POST /api/pdf`

- Body: the PDF file's bytes, `Content-Type: application/pdf`. At most 256 MB (draft).
- Header `X-File-Name`: the file name, percent-encoded (used only in messages).

Reply 202:

```json
{"job": "mj9x2k4qa7f3e", "pages": 480, "status": "reading"}
```

### Errors

These come before any reading starts:

| Code | HTTP | When |
| --- | --- | --- |
| `pdf_unreadable` | 422 | Not a PDF, or so damaged that not even its page count can be read |
| `pdf_locked` | 422 | It needs a password to open |
| `too_many_pages` | 413 | Over 1,000 pages (`NOTE-14`, draft). Message: "This PDF has 1,240 pages. Rehearse reads up to 1,000 pages. Split it, or add only the chapters you need." |
| `too_large` | 413 | Over 256 MB |

At most 2 PDFs are read at the same time; more jobs wait their turn (`status: "waiting"`).

## `GET /api/pdf/{job}`

```json
{"job": "mj9x2k4qa7f3e", "status": "reading", "pages": 480, "done": 150,
 "parts": [{"from": 1, "to": 50, "status": "done"}, {"from": 51, "to": 100, "status": "done"}, {"from": 101, "to": 150, "status": "failed"}]}
```

`status`: `waiting`, `reading`, `done`, `failed` (nothing could be read) or `cancelled`. `done` is the number of pages handled so far. A part's `status` is `waiting`, `reading`, `done` or `failed`.

Errors: 404 (unknown or expired job). Jobs and their files are removed one hour after they finish, and when the server starts.

## `GET /api/pdf/{job}/result`

Only when `status` is `done`; otherwise 409 `conflict`.

```json
{
  "pages": [
    {"n": 1, "text": "", "kind": "front", "why": "copyright"},
    {"n": 7, "text": "Chapter 1\nIntroduction to Java\n…", "kind": "content"},
    {"n": 8, "text": "", "kind": "scanned"},
    {"n": 9, "text": "", "kind": "blank"},
    {"n": 480, "text": "", "kind": "back", "why": "index"}
  ],
  "outline": [
    {"title": "Chapter 1 Introduction to Java", "page": 7, "level": 1},
    {"title": "1.1 History", "page": 8, "level": 2}
  ],
  "outlineFrom": "bookmarks",
  "scanned": false,
  "skipped": {"blankPages": [9], "removed": [{"what": "copyright", "from": 1, "to": 2}, {"what": "index", "from": 478, "to": 480}], "failed": [{"from": 101, "to": 150}], "headerFooterLines": 912},
  "info": {"title": "Core Java", "pages": 480}
}
```

| Field | Meaning |
| --- | --- |
| `pages[].kind` | `content`; `scanned` (no text layer but has an image: the AI can read it, `NOTE-04`); `blank`; `front` or `back` (front and back matter, removed, `NOTE-22`); `toc` (the table of contents: used for the outline, not kept as content); `failed` (could not be read, `REL-10`) |
| `pages[].text` | Only for `content` pages: the page's text in reading order, with repeated headers and footers and page numbers removed. Empty for every other kind, so removed parts never reach the AI. |
| `pages[].why` | For `front` and `back`: `copyright`, `dedication`, `acknowledgements`, `toc`, `index`, `bibliography`, `glossary`, `about_author` |
| `outline` | For the topic tree (`NOTE-15`). From the PDF's bookmarks (`outlineFrom: "bookmarks"`); if it has none, from its table of contents (`"toc"`, the page numbers matched to real pages); if neither, empty (`"none"`) and the page builds the tree from pages. |
| `scanned` | True when most pages are `scanned`: the page then offers to have the AI read it (`NOTE-04`, `NOTE-19`) |
| `skipped` | What was removed or left out, so the page can say "Skipped: 12 blank pages, index (pages 480–500)" (`NOTE-22`). The note keeps it in its `skipped` field. |

### What is removed, without AI (`NOTE-22`)

All rules are drafts, tuned on real PDFs during the build:

- **Blank pages:** no text and no image.
- **Repeated headers and footers:** a line in the top 3 or bottom 3 lines of a page that repeats (with its numbers ignored) on at least half of the pages around it.
- **Page numbers:** a top or bottom line that is only a number, a Roman numeral, or "Page 12 (of 80)".
- **Front matter:** pages before the first chapter whose text is mostly a copyright notice ("All rights reserved", ISBN), a dedication, acknowledgements, or "About the author".
- **Table of contents:** pages that are mostly lines ending in page numbers (often with dot leaders). Used for the outline, then removed from the content.
- **Back matter:** pages after the last chapter that start with "Index", "Bibliography", "References" or "Glossary", and index pages (lines like "polymorphism, 45, 112").

When in doubt, a page is kept. Chapters that are not needed can still be unticked in the tree (`NOTE-16`).

## `POST /api/pdf/{job}/images`

```json
{"pages": [8, 9, 10, 11]}
```

At most 8 pages per request. Each page is drawn at about 1.15 megapixels (at most 3× scale) and saved as JPEG at quality 0.85, like today's page.

Reply 200:

```json
{"images": [{"page": 8, "dataUrl": "data:image/jpeg;base64,/9j/4AAQ…"}]}
```

The data URLs go straight into `POST /api/chat` `images`. A page that cannot be drawn is left out. Errors: 400, 404, 409 `conflict` (the job is still reading).

## `DELETE /api/pdf/{job}`

Stops the reading process if it is running, and deletes the temporary file. Reply 204.

## The resume

The resume goes through the same endpoints. The page then saves it with `PUT /api/resume` instead of `POST /api/notes` (`NOTE-08`).
