# Study timer

Requirements: `STUDY-01` to `STUDY-17` ([../product/14-study-timer.md](../product/14-study-timer.md)), `DAILY-14`, `REL-01`, `REL-06`.

The timer itself runs in the page, as the interview engine does: building the blocks from the plan, moving from block to block, Skip, Previous, the nap, the fit check, the bells and the chip. The server only keeps the plan, the saved plans and the running timer as files, and counts the study minutes into the calendar. So the page writes the timer only when something changes (a block ends, Pause, Skip, a break), never every second (`STUDY-16`).

## Endpoints

| Method and path | What it does | Requirements |
| --- | --- | --- |
| `GET /api/study` | Everything the Study tab needs at once: the setup, the running timer and the saved plans' names | `STUDY-01`, `STUDY-16` |
| `PUT /api/study/setup` | Save the plan being edited and the sounds | `STUDY-03` to `STUDY-06`, `STUDY-13` |
| `PUT /api/study/run` | Save the running timer | `STUDY-09` to `STUDY-12`, `STUDY-14`, `STUDY-16` |
| `DELETE /api/study/run` | Reset: forget the running timer | `STUDY-09` |
| `GET /api/study/plans/{id}` | One saved plan | `STUDY-08` |
| `POST /api/study/plans` | Save a plan under a name | `STUDY-08` |
| `DELETE /api/study/plans/{id}` | Delete a saved plan, with Undo | `STUDY-08`, `REL-06` |
| `PUT /api/study/days/{date}` | Record the study minutes of one run on a day | `STUDY-15`, `DAILY-14` |

All of them need the writing window for writes, like every other write (`REL-08`).

## `GET /api/study`

```json
{
  "setup": {"plan": {…}, "sounds": {…}},
  "run": {…},
  "plans": [{"id": "mja1b2c3d4e5f", "name": "Normal day", "kind": "day", "savedAt": 1766700000000}],
  "today": "2026-12-26",
  "studyToday": 95
}
```

- `setup` and `run` are `null` until the page first saves them; the page then uses its defaults (the old timer's defaults: a Full day of 2, 3 and 4 hours by the hourly rule, a 2-hour wait-for-me break after the first session and a 15-minute break after the second, finish by 11:00 PM, every bell on).
- `plans`: names only, sorted by name, so the list stays small; a plan is read when it is loaded.
- `studyToday`: today's study minutes in all runs (`STUDY-15`), for the line under the timer.

## `PUT /api/study/setup`

Body (at most 64 KB):

```json
{
  "plan": {
    "mode": "day",
    "startAt": "",
    "deadline": "23:00",
    "single": {"total": 180, "subs": [[50, 5], [50, 5], [50, 5]]},
    "day": {
      "sessions": [{"total": 120, "subs": [[55, 5], [60, 0]]}, {"total": 180, "subs": [[55, 5], [55, 5], [60, 0]]}],
      "gaps": [{"m": 120, "wait": true}]
    }
  },
  "sounds": {"vol": 0.7, "events": {"breakStart": {"on": true, "tone": "gong"}, "day": {"on": true, "tone": "fanfare"}}}
}
```

| Field | Meaning |
| --- | --- |
| `plan.mode` | `day` (Full day) or `single` (Single session) (`STUDY-03`) |
| `plan.startAt` | `""` (not chosen: 8:00 AM, or now if later) or `"HH:MM"` (`STUDY-06`) |
| `plan.deadline` | Finish by, `"HH:MM"` |
| `plan.single`, `plan.day.sessions[]` | A session: `total` minutes (5–720) and `subs`, its study blocks as `[study, break]` minutes (study 1–240, break 0–60; the last block's break never runs) (`STUDY-04`) |
| `plan.day.gaps[]` | The break after each session but the last: `m` minutes (0–300, 0 is no break) and `wait` (`STUDY-05`) |
| `sounds.vol` | 0 to 1 |
| `sounds.events` | For each moment (`breakStart`, `breakEnd`, `done`, `day`, `warn`, `begin`, `wake`, `paused`): `on` and `tone` (`gong`, `chime`, `fanfare`, `beeps`, `twonote`, `rising`, `ding`) (`STUDY-13`) |

The server checks the form above (types, ranges, at most 12 sessions and 24 blocks per session, `gaps` one shorter than `sessions` or shorter still) and answers `400 bad_request` naming the field. Whether the blocks fit their session is the page's check (`STUDY-04`). Reply: `204`.

## `PUT /api/study/run`

Body (at most 256 KB): the running timer, as the page keeps it.

```json
{
  "id": "mja1b2c3d4e5f",
  "day": "2026-12-26",
  "state": "running",
  "mode": "day",
  "blocks": [{"k": "s", "m": 55, "sess": 0, "sub": 0}, {"k": "b", "m": 5, "sess": 0, "sub": 0}],
  "i": 0, "acc": 0, "runStart": 1766720000000,
  "spent": [1200000, 0],
  "planStart": 1766720000000, "startAt": null, "deadline": 1766770200000,
  "pausedAt": null, "prev": null, "intr": null, "lastSkip": null, "reason": null,
  "missed": []
}
```

| Field | Meaning |
| --- | --- |
| `id` | A new id at every Start; the study minutes of a day are counted per run (below) |
| `day` | The day the run started on; its study minutes count for that day |
| `state` | `waiting` (for the start time), `running`, `paused`, `interrupt` (a nap or other break), `done` |
| `blocks[]` | The blocks being run: `k` is `s` (study), `b` (stretch), `gap` (a break between sessions that counts down) or `main` (a wait-for-me break); `m` minutes; `sess` and `sub` say where it came from (`STUDY-04`, `STUDY-05`) |
| `i`, `acc`, `runStart` | The block now running, the milliseconds already spent in it before `runStart`, and when it last started running |
| `spent[]` | Milliseconds spent in each block, for the study minutes and All blocks (`STUDY-12`, `STUDY-15`) |
| `planStart`, `startAt`, `deadline` | When the plan started, the start time being waited for, the finish time (or `null`) (`STUDY-06`) |
| `pausedAt`, `prev`, `intr` | When Pause was pressed (for the pause bell, `STUDY-11`); during a nap or other break, the state to go back to and `{"k": "nap" or "other", "start"}` (`STUDY-10`) |
| `lastSkip` | `{"from", "acc"}`: the block left by the last Skip or jump, so Previous can go back to it (`STUDY-09`) |
| `reason` | When `done`: `plan` (everything done) or `deadline` (the finish time came) |
| `missed[]` | Bells that stayed silent during an interview: `{"event", "at"}`, at most 50 (`STUDY-14`); the page empties it once shown |

The server checks only the form (the states and kinds above, numbers where numbers are, at most 400 blocks) and stores it. Reply: `204`.

## `DELETE /api/study/run`

Reset (`STUDY-09`): removes the running timer. The page asks first, so there is no Undo; the study minutes already recorded stay in the calendar. Reply: `204`, also when there was none.

## Saved plans

`POST /api/study/plans` body: `{"name": "Normal day", "plan": {…}}`, the name 1–60 characters and the plan in the form of `PUT /api/study/setup`. A plan with the same name (case ignored) is replaced, as in the old timer. Reply `201`: `{"id": "mja1b2c3d4e5f"}`.

`GET /api/study/plans/{id}`: `{"id", "name", "plan", "savedAt"}`, or `404 not_found`.

`DELETE /api/study/plans/{id}`: `{"undo": "<undoId>"}`; `POST /api/undo/{undoId}` brings it back within 10 minutes (`REL-06`, [12-system.md](12-system.md)).

## `PUT /api/study/days/{date}`

Body: `{"run": "mja1b2c3d4e5f", "minutes": 95}`. The page sends it when a block ends or is left, at every action, every 5 minutes of study, and when the run ends, with the study minutes of that run so far (0–1440). The server keeps the largest number per run, so sending it again, or late, is harmless, and a Reset followed by a new Start adds a second run instead of replacing the first. Reply `200`: `{"day": "2026-12-26", "minutes": 140}` (that day's total).

A day with at least **30** study minutes (draft, `STUDY-15`) counts as practised in `GET /api/calendar` ([04-daily-practice.md](04-daily-practice.md#get-apicalendar)), which also gives each listed day its `study` minutes.
