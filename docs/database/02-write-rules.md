# Write rules

How the server writes, so that nothing is ever half saved or lost: `REL-01`, `REL-06` to `REL-09`, `INT-19`, `NOTE-07`, `NOTE-20`, `SEC-05`, `SEC-06` ([../product/09-quality.md](../product/09-quality.md#reliability)).

## Safe writes (`REL-01`)

Every file in the data folder is written the same way:

1. Write the whole new content to a temporary file **in the same folder**, named `.<name>.<random>.tmp`.
2. Flush it to the disk (`fsync`).
3. Rename it over the real file in one step (an atomic rename). A reader sees either the whole old file or the whole new one, never a mix.
4. Flush the folder, so the rename itself survives a power cut.

If anything fails before step 3, the temporary file is deleted and the old file is untouched. Leftover `.tmp` files from a crash are deleted when the server starts.

Readers take no lock: because of the rename, a file is always whole.

## Saving several files together

Some changes touch more than one file. They are made safe in one of two ways.

### A folder written in one step

A **note and its sections** must be saved together or not at all ([../product/10-data.md](../product/10-data.md#rules)). So a note is a folder:

- **New note:** the server writes `note.json` and every section into a new folder `library/.new-<id>-<random>/`, then renames that folder to `library/<id>/`. Until the rename, the note does not exist; after it, all of it does.
- **Replacing a note** (`NOTE-20`): the new folder is written the same way; then the old folder is renamed to `library/.old-<id>-<random>/`, the new one is renamed to `library/<id>/`, and the old one is deleted.
- **At start**, the server cleans up after a crash: `.new-*` folders are deleted (they were never finished); an `.old-<id>-*` folder is renamed back to `<id>` when `<id>` is missing (the crash came between the two renames), or deleted when `<id>` exists.

A new scorecard folder (`scorecard.json` and `summary.json`) is made the same way.

### Steps in a safe order, and safe to repeat

Saving a scorecard also writes Progress, coverage, possible mistakes, revision items, English patterns and the calendar, and removes the ongoing interview ([../api/03-scorecards.md](../api/03-scorecards.md#post-apiscorecards)). These are separate files, so the server writes them **in an order where a crash at any point loses nothing**:

1. the scorecard folder (from here on the interview cannot be lost);
2. the Progress entry, coverage, possible mistakes, revision items, English patterns, the activity day;
3. last, it removes the ongoing interview.

Every step is keyed by the scorecard's id, so if the page sends the same request again (after a crash, or after a 507), nothing is added twice: coverage remembers the last scorecard per section, revision items have ids made from the scorecard id, English patterns remember the checks already counted, and the activity day keeps scorecard ids, not counts. At start, an ongoing interview whose scorecard already exists is removed (the crash came between steps 1 and 3).

## One writer

### One server per data folder

The server holds an operating-system lock on `server.lock` for as long as it runs. A second server started on the same folder cannot take it and stops at once, so two processes never write the same files.

Inside the server, all writes go through one lock, one at a time. Writes are small and fast, so this costs nothing that the user can notice, and it makes every read-change-write (such as adding a try to a revision item) safe.

### One writing window (`REL-08`)

Each page load has a window id, sent in the `X-MI-Window` header. The server remembers which window is the writer (in memory only):

- `POST /api/window` makes a window the writer when there is none, when it already is, or when the writer has been silent for 3 minutes; `{"takeOver": true}` always does ("Use this window").
- A write from any other window is refused with 409 `not_writer` before anything is touched.
- After a server restart there is no writer until a window claims it.

Details: [../api/12-system.md](../api/12-system.md#one-writing-window-rel-08).

## Deletes and Undo (`REL-06`, `NOTE-07`)

A delete moves files instead of erasing them:

| Delete | What moves to `trash/<undoId>/` |
| --- | --- |
| A note (`NOTE-07`) | `library/<id>/` (the note and all its sections) and `coverage/<id>.json` |
| The resume | its `library/<id>/` folder |
| A scorecard (`HIST-03`) | `scorecards/<id>/` and `progress/<id>.json`. Its revision items stay, by rule ([../product/10-data.md](../product/10-data.md#rules)). |
| The ongoing interview | `interview/` |
| A My answer | `my-answers/<id>.json` |
| A revision item | nothing moves: a copy of the file is kept in the trash, and the item is rewritten with `status: "removed"` |

Each move is a rename on the same disk, so it is instant and safe. The trash entry's `manifest.json` lists the moves ([01-items.md](01-items.md#trash-entry)).

`POST /api/undo/{undoId}` renames everything back, or puts back the saved copies. If something new already took the place (a new resume, a new ongoing interview), the undo is refused with 409 `conflict` and nothing changes. Trash older than 10 minutes is deleted at start and every few minutes; after that the undo answers 410 `undo_expired`.

## Failed saves (`REL-09`)

When a write fails (the disk is full, a permission is wrong), the temporary file is removed, the old file stays as it was, and the reply is 507 `save_failed` ("Could not save. Your disk may be full."). The page keeps its data, shows "Not saved", and sends the same request again after a little while. Every write endpoint is safe to repeat: it either replaces a whole file with the same content, or is keyed by an id as above.

The log gets one line: the time, the path and `save_failed` with the error type, never the content (`PRIV-07`).

## Migration (`REL-07`)

When a new app version changes the shape of some item, it raises the data version and brings a converter for each old version.

At start, before the server accepts any request:

1. It reads the `"v"` of every file in `data/` (old store files count as version 0, but they are converted only by the one-time import, [03-legacy-store.md](03-legacy-store.md)).
2. If every file is at the current version, nothing happens.
3. If any file is **older**:
   1. Copy the whole `data/` folder to `backups/<YYYY-MM-DD_HH-MM-SS>-v<oldest version>/`. Keep only the 3 newest copies.
   2. Copy `data/` to `data.migrating/` and convert the old files there, one by one, each with a safe write.
   3. If every file converted: rename `data/` to `data.old-<stamp>/`, rename `data.migrating/` to `data/`, and delete `data.old-<stamp>/`.
   4. If anything failed: delete `data.migrating/`, leave `data/` exactly as it was, start **read-only**, and report the message in `GET /api/status` (`migration.state: "failed"`).
4. If any file is **newer** than this app knows (an older app opened data from a newer one): start read-only, so nothing is overwritten with an older shape (`data_too_new`).
5. At start, a leftover `data.migrating/` is deleted, and if `data/` is missing while a `data.old-*` folder exists, that folder is renamed back to `data/`.

Release 1 first wrote version 1. Version 2 (2026-12-23) is the first change with a converter, below.

### Version 2: English patterns (2026-12-23)

After the first real interviews, a mistake becomes a pattern only with 5 samples, every sample is kept, and nothing is "learned" any more (`DAILY-17`, [../api/04-daily-practice.md](../api/04-daily-practice.md#english-patterns-daily-17)). The data version becomes 2. The converter from 1 to 2 runs with the steps above (backup first, convert a copy, swap), so the user's patterns and scorecards are safe if anything fails.

Per file:

- `english/<id>.json`: each of `examples` becomes a sample (`said`, `better`, `where` and `at` kept; `why`, `question`, `prompt` and `q` are `null`; `ref` and `key` are taken from the `seen` entry with the same `at` and `where`, which the old server wrote at the same moment, else `null`); `status: "learned"` becomes `active`; `cleanRun` is removed; `seen` is kept as it is.
- `english-checks.json`: each of `keys` (`"<where>/<ref>/<key>"`) becomes a check `{"where", "ref", "key", "at": null, "answers": null}`, in the same order.
- Every other file: only `"v"` changes. Old scorecards, turns, settings and Progress entries need nothing: the new fields are optional and read as missing ([01-items.md](01-items.md#scorecard)).

Then one step over the whole converted copy, because it reads several files:

- **Samples from old scorecards:** each correction in a scorecard's `evaluation.english.corrections` that has a `pattern` becomes a sample of that pattern, unless the pattern already has a sample with the same `ref` and the same `said` (ignoring case and spaces, so the examples converted above are not doubled): `where: "interview"`, `ref`: the scorecard id, `key`: `""`, `at`: the scorecard's `at`, `question`: the first of the correction's `questions` if it has them and it is an index of the scorecard's `evaluation.questions`, else `null`, and `q` from that question; `why` from the correction, else `null`. A correction said several times (`count`) is one sample. A pattern without a file is not made, because its label and rule live in the page. Samples are sorted latest first.
- **Times of old checks:** a check without `at` gets the `at` of a `seen` entry with the same `where`, `ref` and `key` in any pattern, and its `answers` from the same entry; else, for `interview` and `explain_again`, the scorecard's `at`; else, for `practice`, the `checkedAt` of the try with that key (`p<prompt>-t<n>`) in `explain/<ref>.json`; else it stays `null`. Checks keep their order; the sessions are put in time order when they are read, and a session still without a time stays right after the session before it.

The steps above run as the migration's **folder step**: it runs once every file of the copy is at the new version, and before the copy is put in place, so a failure here also leaves `data/` as it was (built 2026-12-23: `EnglishV2` in the backend). The server's tests convert a folder with old pattern files (with `learned`, `cleanRun`, 3 examples), an old `english-checks.json` and old scorecards, and check the result, the backup copy, and that a failed conversion leaves the folder as it was.

## Folder modes and limits

- `$XDG_DATA_HOME/rehearse/` is mode 700, so only the user can read the data. `$XDG_CONFIG_HOME/rehearse/` is mode 700 and `config.json` is mode 600 (`SEC-05`); `config.json` is written with the same safe-write steps, and the file is created with mode 600 before any key is written into it.
- Every path is built from checked ids only (`SEC-06`), so no request can make the server write outside its folders.
- Sizes: see the body limits in [../api/README.md](../api/README.md#body-size-limits). One turn is at most 256 KB, one interview state 4 MB, one scorecard 8 MB.
- `tmp/` (PDF uploads, sandbox work folders) and `trash/` live outside `data/`: `tmp/` is emptied at start and `trash/` keeps only the last 10 minutes, so a copy of `data/` holds only real data.
