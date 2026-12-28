# The ongoing interview

Requirements: `INT-19`, `INT-38`, `INT-39`, `NOTE-23`, `NOTE-24`, `REL-02`, `SCORE-05`, `AI-28`, `AI-30`, `CODE-04`, `HANDS-02`, `SQL-03`, `SD-03`, `INT-31`, `INT-34`, `INT-35`, `REL-06`, `REL-09` ([../product/05-live-interview.md](../product/05-live-interview.md)).

The interview engine lives in the page. The backend only keeps the interview safe, so it can continue after the window closes, the app crashes or the computer restarts (`INT-19`). There is at most **one** ongoing interview ([../product/05-live-interview.md](../product/05-live-interview.md#rules)).

The interview is saved in small pieces, so the most frequent writes stay small ([../database/02-write-rules.md](../database/02-write-rules.md)):

| Piece | Written | Endpoint |
| --- | --- | --- |
| **State**: settings copy, plan, phase, current topic (in From my notes the parts, their points and which are covered), follow-up count, time used, the diary, the coding, hands-on or SQL problem copy and the last Run result | after every turn | `PUT /api/interview` |
| **One turn**: one line of the conversation with its judgement | after every turn, and again when its judgement arrives | `PUT /api/interview/turns/{n}` |
| **Editor text**: the code, the query or the design notes | every few seconds while typing | `PUT /api/interview/editor` |
| **Scorecard pieces**: each finished topic piece while the scorecard is built | as each piece finishes | `PUT /api/interview/parts/{key}` |

There is no "start interview" or "send answer" endpoint (decided 2026-12-19).

## Endpoints

| Method and path | What it does | Requirements |
| --- | --- | --- |
| `GET /api/interview` | The whole ongoing interview, or 204 | `INT-19`, `J8` |
| `PUT /api/interview` | Create it, or save its state | `INT-19`, `REL-02`, `AI-28`, `INT-31`, `INT-34` |
| `PUT /api/interview/turns/{n}` | Save one turn | `INT-19`, `INT-08`, `INT-15`, `AI-28` |
| `PUT /api/interview/editor` | Save the editor text | `CODE-04`, `SQL-03`, `SD-03`, `HANDS-02` |
| `PUT /api/interview/parts/{key}` | Save one finished scorecard piece | `AI-30`, `SCORE-06`, `SCORE-17` |
| `PUT /api/interview/recordings/{n}` | Save the recording of spoken answer `n` | `SCORE-29` |
| `DELETE /api/interview` | Discard the interview, with Undo; with `?practised=1`, end it without a scorecard | `REL-06`, `J8`, `INT-37` |

Finishing the interview is `POST /api/scorecards` ([03-scorecards.md](03-scorecards.md)): the server saves the scorecard first and only then removes the ongoing interview, so nothing is lost in between ([../product/10-data.md](../product/10-data.md#rules)).

## `GET /api/interview`

Reply 200, or 204 when there is no ongoing interview:

```json
{
  "id": "mj9x2k4qa7f3e",
  "startedAt": 1766300000000,
  "status": "live",
  "settings": {"type": "industry", "role": "Java Developer", "round": "technical", "mins": 30, "...": "a copy of the settings at the start"},
  "plan": {"interviewer": {"name": "Neha Sharma", "title": "Senior Software Engineer"}, "topics": ["..."]},
  "state": {"phase": "topics", "topic": 1, "follow": 2, "curveballDone": false, "userQuestions": 0, "activeMs": 412000, "onBreak": false},
  "diary": [{"turn": 6, "note": "Used Redis for caching in the payments project"}],
  "resumeNote": "mj8a1b2c3d4e5",
  "sectionRefs": {"c3": "mj9x2k4qa7f3e-0007"},
  "coding": null,
  "handsOn": null,
  "sql": null,
  "updatedAt": 1766300400000,
  "turns": [
    {"n": 0, "who": "ai", "text": "Hi, I am Neha…", "at": 1766300001000},
    {"n": 1, "who": "me", "text": "I am a final-year student…", "via": "voice", "isCode": false, "seconds": 42, "words": 61,
     "judgement": {"score": null, "verdict": "n/a", "missed": "", "move": "probe_intro"}}
  ],
  "editor": {"code": "public class Main { … }", "query": null, "designNotes": null, "at": 1766300399000},
  "parts": {"topic-0": {"...": "the finished piece"}}
}
```

- `turns` are sorted by `n`. `editor` is `null` when nothing was typed; `parts` is `{}` when no piece is finished.
- Everything except `id`, `status`, `turns`, `editor`, `parts` and `updatedAt` is the page's own data: the server keeps it as it was sent. Its shape is in [../database/01-items.md](../database/01-items.md#ongoing-interview).

**From my notes (`INT-38`, 2026-12-28):** the parts and their points are in `plan`, and what happened to each point is in `state.points`, both saved with `PUT /api/interview` after every turn, so a reload or a crash goes on at the same point (`INT-19`). The shapes are in [../database/01-items.md](../database/01-items.md#a-from-my-notes-interview-parts-and-points). They are the page's own data: the server keeps them as sent, so no endpoint and no check changed. A turn and the state are two requests, so a crash between them can leave the state one turn behind. On continuing, the page repairs it from the last saved turns (`point`, `move`, `judgement.covers`) and saves it again.

If the server finds an ongoing interview whose id already has a scorecard (a crash between saving the scorecard and removing the interview), that interview is finished: the server removes it and this endpoint replies 204.

## `PUT /api/interview`

Creates the ongoing interview, or saves its state. The body is the reply above **without** `turns`, `editor` and `parts` (those have their own endpoints; sending them is 400 `bad_request`, so a page cannot believe they were saved).

- `id` and `status` are required. `status` is one of `planning`, `live`, `paused` (a break, `INT-31`, or the laptop slept, `INT-35`), `reporting` (the scorecard is being built).
- If another interview with a **different** id is ongoing, the reply is 409 `conflict` ("Another interview is unfinished."): the page must discard or finish it first, because only one interview runs at a time.
- If a scorecard with this id is already saved, the reply is 409 `conflict` ("This interview is already finished."), so a late retry cannot bring a finished interview back.

Reply 204. Errors: 400, 409 `conflict`, 409 `not_writer`, 413 `too_large` (over 4 MB), 507 `save_failed`.

## `PUT /api/interview/turns/{n}`

Saves turn number `n` (0, 1, 2…). Saving the same `n` again replaces it, which is how a user turn gets its judgement after the interviewer's next reply (`INT-08`), and how the page retries after a failed save (`REL-09`).

```json
{"interview": "mj9x2k4qa7f3e", "who": "me", "text": "It means one interface with many forms…", "via": "typed", "isCode": false,
 "seconds": 38, "words": 54, "at": 1766300100000, "phase": "topics", "topic": 0,
 "judgement": {"score": 3, "verdict": "partial", "missed": "did not explain run-time dispatch", "move": "followup"}}
```

- `interview` must be the ongoing interview's id, otherwise 409 `conflict`. This stops a late retry from an old interview landing in a new one.
- In From my notes (`INT-38`), an interviewer turn also has `point`, the id of the point it asks about (none while a task is worked on and after the last point), and a user turn's `judgement` has `covers`, the ids of the points of this part that the answer explained well (often `[]`):

  ```json
  {"who": "ai", "text": "What happens inside a HashMap when it gets too full?", "move": "next_point", "phase": "topics", "topic": 3, "point": "p2"}
  {"who": "me", "judgement": {"score": 4, "verdict": "correct", "missed": "", "move": "next_point", "covers": ["p2", "p4"]}}
  ```

- `who` is `ai` or `me`. `via` (user turns only) is `voice`, `typed` or `skip` (`INT-15`). The other fields are the page's own.
- **Pauses** (`SCORE-05`, `PROG-07`, added on 2026-12-23), on spoken answers only (`via: "voice"`; absent or `null` otherwise): `pauseBefore`, the seconds from when the question was fully asked (the interviewer stopped speaking, or the question showed when the voice is off) until the mic first heard words; `pauseInside`, the seconds of the long pauses inside the answer together (each a gap of 2 s or more between heard words, draft); `longPauses`, how many there were. A break, the laptop sleeping and the interviewer speaking (Repeat, Say it simpler) are not counted (`INT-31`, `INT-35`). They are only measured: the app never sends an answer by itself after a pause.

  ```json
  {"via": "voice", "seconds": 42, "words": 61, "pauseBefore": 3.4, "pauseInside": 5.1, "longPauses": 2}
  ```

- The unsure pieces the mic underlined (`VOICE-06`) are **not** stored: the underline only helps the user fix the text before sending, and what is sent is judged as it is. If a later need comes (such as a figure for how often the mic was unsure), an optional field can be added to the turn.
- **What the mic wrote** (`ENG-07`, Release 2, 2026-12-28), on spoken answers only: `heard`, the answer's text as the mic wrote it, before the user typed into it (absent when nothing was typed, so `text` is what was heard), and `recorded: true` when its recording was saved (`SCORE-29`). Both are missing in older turns.
- `n` is 0 to 99,999; one turn is at most 256 KB.

Reply 204. Errors: 400, 404 (no ongoing interview), 409 `conflict`, 409 `not_writer`, 413, 507.

## `PUT /api/interview/editor`

The editor's text, saved every few seconds while the user types, so a crash loses at most a few seconds of code (`CODE-04`).

```json
{"interview": "mj9x2k4qa7f3e", "code": "public class Main {…}", "query": null, "designNotes": null}
```

Any of `code`, `query` (`SQL-03`) and `designNotes` (`SD-03`) may be `null`. Each is at most 200,000 characters. The server adds `at`.

Reply 204. Errors as for turns.

## `PUT /api/interview/parts/{key}`

Saves one finished piece of the scorecard as soon as it is ready (`AI-30`). If a later piece fails, the finished ones are not built again, and the page can show each part as it is ready (`SCORE-17`). `key` is an id such as `opening`, `topic-0`, `topic-1`, `final`.

```json
{"interview": "mj9x2k4qa7f3e", "piece": {"...": "the page's own data"}}
```

Reply 204. Errors as for turns (one piece is at most 1 MB).

## `PUT /api/interview/recordings/{n}`

Added on 2026-12-28 (`SCORE-29`, Release 2). The body is the whole recording of the spoken answer of turn `n` (`Content-Type: audio/webm`, Opus from the page's `MediaRecorder`), sent once when the answer is sent, at most 16 MiB (about 9 hours of speech, so in practice never reached). Saved as `interview/recordings/<n>.webm` by the usual safe write. Saving the same `n` again replaces it. When Save my answers' recordings is off, the page does not send it. The page adds `?interview=<id>`, the ongoing interview's id, so a recording that arrives late never lands in the next interview (409 `conflict` when it differs). The page records only while the mic is on during the answer (`MediaRecorder` paused otherwise), and sends it only when the answer was spoken. The recording is never sent anywhere else and never logged (`PRIV-07`).

Reply 204. Errors: 400 (not audio: the type must be `audio/webm` or `audio/ogg` and the bytes must start like one), 404 (no ongoing interview), 409 `not_writer` or `conflict`, 413, 507.

When the scorecard is saved (`POST /api/scorecards`), the recordings move with it to `scorecards/<scorecardId>/recordings/` in the same step. Discarding the interview, and ending it without a scorecard (`INT-37`), move them to the trash with the interview, so Undo brings them back.

## `DELETE /api/interview`

"Discard the interview" (`J8`). The page asks "Are you sure?" first (`REL-06`).

Reply 200 `{"undo": "<undoId>"}`; `POST /api/undo/{undoId}` brings it back, unless a new interview has started meanwhile (then 409 `conflict`). 204 when there was nothing to discard.

**Ending without a scorecard** (`INT-37`, added on 2026-12-23): `DELETE /api/interview?practised=1`. It does the same as a discard (the interview goes to the trash, the same reply with `undo`), and also marks today as a practice day: the interview's id is added to the day's `ended` list ([../database/01-items.md](../database/01-items.md#activity-day)). Nothing else is counted: no scorecard, revision item, English pattern, chart point or topic rating, and `GET /api/calendar` does not add to that day's `interviews` count. No AI call is made. If there is no ongoing interview, the reply is 204 and nothing is marked. Ending the same interview twice marks it once (ids, not counts). The page asks with two buttons ("End and see the scorecard", "End without a scorecard") when the user presses End, and shows "End without a scorecard" next to "See your scorecard" after the goodbye.

Errors: 409 `not_writer`, 507.

## What stays in the page

- Cutting the notes into parts, listing points, deciding which are covered (`NOTE-23`, `NOTE-24`, `INT-38`), choosing moves, keeping time, the timer and its pauses (`INT-07`, `INT-34`), breaks (`INT-31`), noticing that the laptop slept (`INT-35`), Repeat and Say it simpler (`INT-12`, `INT-33`), and building the diary line from each AI reply (`AI-28`).
- The backend only stores what the page sends. It never reads the plan or the turns, except `id`, `status` and `n`.
