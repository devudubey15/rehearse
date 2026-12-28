# System: status, System check, the data folder, safety rules

Requirements: `APP-02`, `APP-03`, `APP-10`, `APP-12`, `APP-14`, `REL-01`, `REL-04`, `REL-06` to `REL-09`, `SEC-02`, `PRIV-07` ([../product/08-app-and-platform.md](../product/08-app-and-platform.md), [../product/09-quality.md](../product/09-quality.md#reliability)).

## Endpoints

| Method and path | What it does | Requirements |
| --- | --- | --- |
| `GET /api/ping` | Keep the server awake, check the token, keep the writer role | `APP-03`, `SEC-02`, `REL-08` |
| `GET /api/status` | Versions, the data folder, migration result, read-only state | `APP-12`, `REL-07` |
| `POST /api/window` | Claim the writer role for this window | `REL-08` |
| `GET /api/system` | The System check list | `APP-14`, `CODE-10` |
| `POST /api/data-folder/open` | Open the data folder, or another of the app's folders, in the file manager | `APP-12` |
| `POST /api/undo/{undoId}` | Undo a delete | `REL-06` |

The old generic store (`/api/store/…`) and its one-time import were removed on 2026-12-27; their history is in [14-migration.md](14-migration.md).

## `GET /api/ping`

Reply 200 `{"ok": true, "writer": true}`. The page calls it every minute while the window is open, so the server does not stop after 15 minutes without requests, even during a break (`APP-03`). A 403 tells the page its token is old, and it reloads (`SEC-02`). `writer` says whether the window in `X-MI-Window` is the writer (`false` when the header is missing).

## `GET /api/status`

```json
{
  "app": "rehearse",
  "version": "0.1.0",
  "dataVersion": 1,
  "dataDir": "/home/user/.local/share/rehearse/data",
  "readOnly": false,
  "migration": {"state": "none", "from": null, "to": 1, "backup": null, "message": null}
}
```

- `dataDir` is shown in Settings with "Open folder" and the line "To back up, copy this folder." (`APP-12`).
- `migration.state`: `none`, `done` (with `backup`: the folder the copy went to) or `failed` (with a `message` to show; the old data was left untouched, `REL-07`).
- `readOnly`: true when the data was written by a newer Rehearse (`data_too_new`), or when a migration failed. Every write then gets 409 `data_too_new` with a clear message.

## One writing window (`REL-08`)

Only one window writes data, so two windows never overwrite each other.

1. On load, the page makes a random window id (16 or more characters, same rules as other ids) and sends it as the header `X-MI-Window` on every request.
2. It calls `POST /api/window` with `{}`:
   - 200 `{"writer": true}` when there is no writer, the writer is this window, or the writer has not called the server for 3 minutes (a closed or crashed window);
   - 409 `not_writer` `{"code": "not_writer", "message": "Rehearse is already open in another window."}` otherwise.
3. The second window shows that message and writes nothing. "Use this window" calls `POST /api/window` with `{"takeOver": true}`, which always succeeds.
4. From then on, every write from the old window gets 409 `not_writer`, so it shows the same message and stops writing.

The writer is kept in the server's memory; after a restart the first window to claim it gets it. Requests without `X-MI-Window` can only read.

The launcher also tries to bring the old window to the front when the app is opened again ([../product/09-quality.md](../product/09-quality.md#reliability), and the launcher notes in [../database/README.md](../database/README.md#outside-the-data-folder)).

## Save errors (`REL-09`, `REL-01`)

- Every write goes to a temporary file first, then replaces the old file in one step, so a save is never half done (`REL-01`, [../database/02-write-rules.md](../database/02-write-rules.md)).
- When a write fails (disk full, no permission), the reply is **507** `save_failed`: "Could not save. Your disk may be full." The old file is untouched. The page keeps the data, shows "Not saved", and sends the same request again after a little while (`REL-09`). Every write endpoint can be sent again safely.
- An unexpected error is 500 `server_error`, and the server keeps running (`APP-10`, `REL-04`).

## Undo (`REL-06`)

A delete the user can undo (a note, the resume, a scorecard, a revision item, a My answer, the ongoing interview) moves the item's files out of the data folder into `trash/` instead of deleting them, and replies `200 {"undo": "<undoId>"}`.

### `POST /api/undo/{undoId}`

Puts everything back where it was. Reply 200 `{"restored": "note", "id": "mj9x2k4qa7f3e"}`.

Errors: 410 `undo_expired` (after 10 minutes, or after a restart that cleaned the trash), 409 `conflict` (something new took its place, such as a new ongoing interview or a new resume), 409 `not_writer`, 507.

The page shows "Undo" for 10 seconds; the server keeps the trash for 10 minutes and empties older trash at start and every few minutes.

## Backups and migration (`REL-07`)

Every saved file has `"v"`, its data version. Release 1 wrote version 1; since 2026-12-23 it writes version 2 ([../database/02-write-rules.md](../database/02-write-rules.md#version-2-english-patterns-2026-12-23)).

At start, before it accepts requests, the server checks the data folder:

- **All files at the current version:** nothing to do.
- **Some files are older:** the server first copies the whole data folder to `backups/<YYYY-MM-DD_HH-MM-SS>-v<old>/` (the last 3 copies are kept), then converts a copy of the data, and only when every file has converted does it put the converted folder in place of the old one. If anything fails, the old data stays exactly as it was, the server starts read-only, and `GET /api/status` gives the message to show.
- **Some files are newer** than this app knows: the server starts read-only (`data_too_new`), and the message says to update Rehearse.

Details and the folder names: [../database/02-write-rules.md](../database/02-write-rules.md#migration-rel-07).

## `GET /api/system`

The System check in Settings (`APP-14`).

```json
{
  "items": [
    {"id": "chrome", "name": "Google Chrome", "ok": true, "required": true, "detail": "Google Chrome 143.0.7499.40", "neededFor": "The app window, the interviewer's voice and mic answers", "install": "Download it from google.com/chrome"},
    {"id": "java", "name": "Java and javac", "ok": true, "required": true, "detail": "17.0.13", "neededFor": "The app itself, and compiling code in the Coding round", "install": "sudo apt install openjdk-17-jdk-headless"},
    {"id": "bwrap", "name": "bubblewrap", "ok": false, "required": false, "detail": "not installed", "neededFor": "Needed for Run and Submit (Coding, hands-on tasks, SQL)", "install": "sudo apt install bubblewrap"},
    {"id": "claude", "name": "Claude Code CLI", "ok": true, "required": false, "detail": "found", "neededFor": "The Claude subscription provider", "install": "Install Claude Code, then run claude once in a terminal to sign in"},
    {"id": "ollama", "name": "Ollama", "ok": false, "required": false, "detail": "not running at http://127.0.0.1:11434", "neededFor": "A free AI on this computer", "install": "Install it from ollama.com, then run: ollama pull <model>"},
    {"id": "speech", "name": "Voice and mic on local system", "ok": false, "required": false, "detail": "not set up", "neededFor": "Rehearse voice and mic, and the words that were not clear", "install": "bash ~/rehearse/speech/setup.sh"},
  ]
}
```

For items that are not required, red is information, not an error (`APP-14`). The check only looks: it never installs anything and never runs `sudo`. It runs only three small things: `google-chrome --version` (5-second limit, else the detail is just "found"), a tiny sandbox to make sure `bwrap` really works here, and a GET of Ollama's `/api/version` at the saved Ollama address (3-second limit). The Claude check only looks for the command (on `PATH`, `~/.local/bin/claude` or `~/.claude/local/claude`); it never runs it.

- The items always come in this order: `chrome`, `java`, `bwrap`, `claude`, `ollama`, `speech`, `notify` (the last two since 2026-12-28, Release 2). Every item has every field; `install` is shown only when the item is red.
- `chrome`: `google-chrome` or `google-chrome-stable` on `PATH`. Without them, if Chromium is there, the detail says "not installed; Chromium was found, so answers are typed".
- `java`: the detail is this server's Java version, or "…, but javac is missing". `install` and the `bwrap` one follow the package manager found (`apt`, `dnf`, `pacman`, `zypper`), as in `GET /api/run/status`.
- `bwrap`: the detail is "works", "not installed", or why the sandbox could not be made (with `bwrap`'s own error line). When `bwrap` is installed but AppArmor stops it (`/proc/sys/kernel/apparmor_restrict_unprivileged_userns` is 1, Ubuntu 23.10 and later), `install` is one command that writes `/etc/apparmor.d/bwrap`, the same small profile Ubuntu ships for Chrome and VS Code (`flags=(unconfined)` with `userns`), and loads it with `apparmor_parser -r` (added 2026-12-24). The page shows it under a line in plain words, with Copy. Without a working sandbox Run and Submit are off, so the page shows `bwrap` red ("Missing" or "Not working"), never "Optional". Each check runs the sandbox test again, so Run and Submit turn on as soon as the user has installed it, without a restart.

- `speech` (`VOICE-17`): the detail is "ready", "not set up" (no environment), "models missing" (with the model's name), or "the helper did not start" (its error code only). The check asks the helper `ping` only when it is already running; otherwise it only looks at the files. `install` is the setup script, run in a terminal (it asks before it downloads).

## `POST /api/data-folder/open`

Opens one of the app's own folders in the file manager with `xdg-open` (`APP-12`). Body (since 2026-12-24, optional): `{"which": "data"}` (the default, also with no body), `"config"` (the folder of `config.json`, the API keys), `"logs"` (the folder of `server.log`), `"profile"` (the app window's Chrome profile) or `"backups"`. Never a path from the page: any other value is 400, and a folder that does not exist yet (such as `backups` before the first copy) is 404 `not_found`. Any window may ask (it changes no data). Reply 204. If `xdg-open` is missing or fails: 500 `server_error` with the message "Could not open the file manager. The folder is: <path>". When `xdg-open` is still running after 10 seconds (some desktops keep it open), the folder counts as open.

## The launcher (`APP-01` to `APP-03`)

Not an endpoint: what the menu entry runs, `java -jar rehearse.jar --launch` (other options, such as `--port`, are passed on to the server).

1. If `server.json` names a port and `/health` there answers `{"app": "rehearse"}`, that server is reused.
2. Otherwise the launcher starts the server in the background: the same Java and jar, in its own session (`setsid`), with its standard output and error thrown away and a Java crash report (`hs_err`) kept in `tmp/` of the data folder (emptied at the next start). It waits up to 20 seconds for `/health`. If the server cannot start, a desktop notice (`notify-send`) says "Rehearse could not start its local server. Details are in <path of server.log>".
3. Clicking twice cannot make two servers: the second server cannot take `server.lock`, stops with exit code 3, and its launcher waits for the first one instead.
4. Then it opens the window: `google-chrome`, `google-chrome-stable`, `chromium` or `chromium-browser` with `--app=<url>`, its own profile (`--user-data-dir=~/.local/share/rehearse/profile`), `--class=Rehearse` (the taskbar shows it apart from Chrome, `APP-01`) and the same other options as today. Without any of them, `xdg-open` opens the page in the default browser.

The server stops by itself when no request has come for 15 minutes (`--idle`, in seconds) and none is still running, such as a long AI answer (`APP-03`). The time is measured on the monotonic clock, which does not count time asleep. The page's ping every minute keeps it awake while the window is open.

## The log (`PRIV-07`)

`~/.local/share/rehearse/server.log` gets one line per error: the time, the request path (such as `/api/chat`), the provider when there is one, and the error type or code. **Never** notes, answers, prompts, AI replies, code, My answers, keys, or any error message that could contain them. Besides errors it gets only a few lines the program writes itself, such as "Rehearse is running at …" and "Data converted from version 1 to 2".

- The server writes the file itself, readable only by the user (mode 600). When it grows past 1 MB, only the newest 256 KB stay.
- An error is its type (the Java class name) and the place in Rehearse's own code (class and line), never its message. Every part of a line is cut to safe characters (`A-Z a-z 0-9 / _ . ~ -`, at most 120).
- An exception no code caught, and a failed start, are logged the same way.
- The same lines also go to standard error, for a terminal. The launcher throws the background server's standard output and error away, so nothing else (such as a Java crash message) can reach the log.
