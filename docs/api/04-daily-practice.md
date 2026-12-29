# Daily practice: revision, explain practice, English patterns, My answers, calendar

Requirements: `DAILY-01` to `DAILY-18`, `SCORE-18`, `PROG-11`, `REL-06`, `AI-31` ([../product/13-daily-practice.md](../product/13-daily-practice.md)).

The rules that keep the revision list moving (1, 3 and 7 days, three good answers make "Learned", a bad answer goes back to 1 day) and the rule that makes an English mistake a pattern (5 samples, changed on 2026-12-23) are **data rules**, so the server applies them: the page only reports each try and its check. Everything else here (today's focus, picking the explain practice prompts, Auto style) is worked out in the page from data it already has, without AI. Changed on 2026-12-21: the revision holds only questions; the English list and English practice (corrected sentences said again) were replaced by English patterns (`DAILY-17`) and explain practice (`DAILY-18`).

## Endpoints

| Method and path | What it does | Requirements |
| --- | --- | --- |
| `GET /api/revision` | Revision items: all, due today, pending, learned, or waiting for the AI check | `DAILY-10`, `DAILY-15` |
| `GET /api/revision/summary` | Counts for the Home screen | `DAILY-01`, `DAILY-10` |
| `GET /api/revision/{id}` | One item with every try | `DAILY-10` |
| `POST /api/revision/{id}/attempts` | Record one try | `DAILY-10`, `DAILY-15` |
| `POST /api/revision` | Add questions of today's interview chosen by the user | `DAILY-10`, `SCORE-25` |
| `POST /api/revision/results` | Record the AI check of a part of a session | `DAILY-15`, `AI-31` |
| `DELETE /api/revision/{id}` | The user removes an item, with Undo | `DAILY-10`, `REL-06` |
| `GET /api/english/patterns` | The English patterns and the mistakes not yet patterns, with the wrong count per session | `DAILY-01`, `DAILY-03`, `DAILY-17`, `ENG-02` |
| `GET /api/english/patterns/{id}` | One pattern with every sample | `DAILY-17` |
| `PUT /api/english/patterns/{id}` | Hide a pattern ("Not a mistake") or show it again | `DAILY-17` |
| `POST /api/english/checks` | Count the patterns of one checked answer (Explain it again) | `DAILY-09`, `DAILY-17` |
| `GET /api/explain` | The last days' explain practice, in short | `DAILY-01`, `DAILY-18` |
| `GET /api/explain/{date}` | One day's explain practice | `DAILY-18` |
| `PUT /api/explain/{date}` | Start a day's explain practice, or change its status | `DAILY-18` |
| `POST /api/explain/{date}/tries` | Record one try, with its check or waiting for it | `DAILY-17`, `DAILY-18`, `AI-31` |
| `POST /api/explain/{date}/tries/{prompt}/{n}/check` | Record a check that was waiting for an AI | `DAILY-18`, `AI-31` |
| `GET /api/my-answers` | My answers and My stories | `DAILY-11`, `DAILY-16`, `PROG-11` |
| `POST /api/my-answers` | Add a prepared answer or a story | `DAILY-11`, `DAILY-16` |
| `GET /api/my-answers/{id}` | One answer or story with its practice tries | `DAILY-11`, `DAILY-12`, `DAILY-16` |
| `PUT /api/my-answers/{id}` | Change the draft, the answer, its key points, or a story's parts and competencies | `DAILY-11`, `DAILY-16` |
| `DELETE /api/my-answers/{id}` | Delete it, with Undo | `DAILY-11`, `REL-06` |
| `POST /api/my-answers/{id}/practice` | Record one practice try | `DAILY-12` |
| `GET /api/calendar` | Practice days and the streak | `DAILY-14`, `DAILY-01` |

Revision items are **added** by `POST /api/scorecards` ([03-scorecards.md](03-scorecards.md#post-apiscorecards)), at most 3 questions per interview by themselves (`DAILY-10`), and by `POST /api/revision`, the other questions the user chooses on the day of the interview (`SCORE-25`). English patterns are made and counted by `POST /api/scorecards`, `POST /api/explain/{date}/tries` and `POST /api/english/checks`.

## The revision item

```json
{
  "id": "mj9x2k4qa7f3e-q4",
  "kind": "question",
  "question": "What is an index, and why can too many indexes hurt?",
  "keyPoints": ["B+ tree", "writes get slower"],
  "subject": "SQL", "topic": "Indexing",
  "story": false,
  "from": "mj9x2k4qa7f3e", "fromQuestion": 4,
  "addedAt": 1766300000000, "addedBy": "auto",
  "due": "2026-12-22",
  "step": 0,
  "status": "pending",
  "removedBy": null,
  "attempts": [
    {"n": 0, "at": 1766390000000, "where": "session", "answer": "An index is a B+ tree…", "counts": true,
     "result": {"score": 4, "missing": "did not mention storage"}, "checkedAt": 1766390100000}
  ]
}
```

| Field | Meaning |
| --- | --- |
| `kind` | Always `question` (`DAILY-10`) |
| `question`, `keyPoints` | The question and its key points |
| `subject`, `topic` | Which topic it belongs to |
| `story` | `true` for an HR or Managerial story told poorly (`DAILY-10`); it is judged on its parts too (`DAILY-15`). `false` otherwise, and for items saved before this field existed |
| `from`, `fromQuestion` | The scorecard it came from, and the question's index there (for Recheck, `SCORE-18`) |
| `addedBy` | `auto` when added with the scorecard (the 3 weakest), `user` when the user chose it (`SCORE-25`); items saved before this field existed are read as `auto` |
| `due` | The day it comes back |
| `step` | How many good answers in a row: 0, 1 or 2 while pending, 3 when learned. The ticks on screen: `step` of 3 (✓ ✓ ○) |
| `status` | `pending`, `learned` or `removed` |
| `removedBy` | `user` or `recheck` when removed |

### The step rules (server)

- A new item: `step` 0, due the next day.
- A **good** try (scored 4 or 5 by the AI): `step` + 1, and due again after 3 days (from step 1) or 7 days (from step 2). After the third good try in a row the item is `learned`.
- A **bad** try: `step` back to 0, due the next day.
- A try only moves the step when the item is due on the day of the try (`counts: true`). A try before the due date is recorded but does not move anything (Draft decision).
- A try waits for the AI check (`result: null`). Until the check arrives, the item keeps its step and date (`DAILY-15`); the step moves when the result is recorded.
- A **story** item (`story: true`): the result may carry `parts`, the parts of the story that came up (`situation`, `task`, `action`, `result`, `learning`). When `parts` is given without `action` or without `result`, the server lowers a score of 4 or 5 to 3, so a story without its Action or Result never counts as good (`DAILY-15`). Without `parts`, the score is taken as it is.

## `GET /api/revision`

Query: `view=` one of

| View | Items |
| --- | --- |
| `due` | pending items due today or earlier, oldest due date first (`DAILY-10`, `DAILY-15`) |
| `pending` | all pending items |
| `learned` | learned items ("Learned ✓", they are never deleted) |
| `all` (default) | everything except removed items |
| `waiting` | items with a try still waiting for the AI check (`DAILY-15`, `AI-31`) |

Reply 200: `{"today": "2026-12-21", "items": [<item>, …]}`. The list includes the tries, so an open item can show each try with its result.

## `GET /api/revision/summary`

Reply 200: `{"today": "2026-12-21", "dueToday": 8, "pending": 22, "learned": 11, "waiting": 3}`, for "Start revision session · 8 due" on Home (`DAILY-01`, `DAILY-15`).

## `GET /api/revision/{id}`

Reply 200: the item. Errors: 404.

## `POST /api/revision/{id}/attempts`

Records one try, as soon as the user answers, so nothing is lost if the session stops.

```json
{"where": "session", "answer": "An index is a B+ tree…", "result": null}
```

- `where`: `session` (the revision session). Anything else is 400.
- `result`: `null` while waiting for the AI check; `{"score": 4, "missing": "…"}` if it was already checked, with `"parts": ["situation", "action"]` for a story item.
- `answer` is at most 20,000 characters.

Reply 201: the updated item (with the new try and, if the result is there, the new step and due date). The server also marks today as a revision day for the calendar (`DAILY-14`).

Errors: 400, 404, 409 `conflict` (the item is removed), 409 `not_writer`, 507.

## `POST /api/revision/results`

Records the AI check of one part of a revision session (up to 10 answers, one AI call, `DAILY-15`), or answers that were waiting for an AI (`AI-31`).

```json
{"results": [{"item": "mj9x2k4qa7f3e-q4", "attempt": 0, "score": 4, "missing": "did not mention storage"},
             {"item": "mj9x2k4qa7f3e-q6", "attempt": 1, "score": 3, "missing": "No result: say what changed.", "parts": ["situation", "task", "action"]}]}
```

At most 50 results. `parts` is optional, for story items. Each one fills the try's `result` and applies the step rules. Results for removed items or already checked tries are ignored.

Reply 200: `{"items": [<updated item>, …]}`. Errors: 400, 409 `not_writer`, 507.

## `POST /api/revision`

The user adds questions of today's interview from the scorecard's "Topics for revision" (`SCORE-25`, `DAILY-10`).

```json
{"scorecard": "mj9x2k4qa7f3e", "items": [
  {"kind": "question", "question": 2, "text": "How does HashMap handle two keys with the same hash?", "keyPoints": ["treeify", "equals()"], "subject": "Java", "topic": "HashMap"}
]}
```

`items` have the shape of a scorecard's `revision` items ([03-scorecards.md](03-scorecards.md#post-apiscorecards)), 1 to 50 of them.

- The scorecard must exist (404), and its day (the local date of its `at`) must be today, else 409 `not_today`: the part shows only on the day of the interview.
- `question` must be the index of one of that scorecard's questions (400 otherwise). The item's id is `<scorecardId>-q<index>`, like the ones the scorecard adds, so a question already in the list is skipped, never added twice. The same question text pending from another interview (case, spaces and the end mark do not count) is skipped too, and so is it when the scorecard adds its own items (`DAILY-10`, added on 2026-12-29); one the user removed comes back as a new item.
- There is no limit of 3 here. Each added item gets `addedBy: "user"`, `step` 0, and is due the next day.

Reply 200: `{"added": ["mj9x2k4qa7f3e-q2"], "skipped": []}`. Errors: 400, 404, 409 `not_today`, 409 `not_writer`, 507.

## `DELETE /api/revision/{id}`

The user removes an item (`DAILY-10`). It stays in its file with `status: "removed"` and `removedBy: "user"`, and leaves every list.

Reply 200 `{"undo": "<undoId>"}`. Errors: 404, 409 `not_writer`, 507.

## English patterns (`DAILY-17`)

One small file per pattern. The pattern names come from a fixed list in the page (`ENGLISH_PATTERNS` in core `features/reports/score.logic.js`, draft: 20); the server checks only their form (`id`: lowercase letters, digits and `_`, at most 40), so the list can change without a server change. The page asks the AI for ids from that list only, and drops any other id before sending (`ENG-02`).

Changed on 2026-12-23, after the first real interviews: **a mistake becomes a pattern only with 5 samples**, every sample is stored and shown, and there is **no "Learned"**: a pattern only counts how often the wrong form came up in each session. Old files are converted at start (data version 2, [../database/02-write-rules.md](../database/02-write-rules.md#version-2-english-patterns-2026-12-23)).

```json
{
  "id": "past_tense_projects",
  "label": "Past tense for projects",
  "rule": "A finished project is told in the past tense: built, used, led.",
  "status": "active",
  "samples": [
    {"said": "I am building a chat app last year", "better": "I built a chat app last year", "why": "The project is finished, so use the past tense.",
     "where": "interview", "ref": "mj9x2k4qa7f3e", "key": "", "question": 2, "prompt": null, "q": "Tell me about your last project.", "at": 1766300000000},
    {"said": "I am using Redis there", "better": "I used Redis there", "why": null,
     "where": "practice", "ref": "2026-12-21", "key": "p0-t0", "question": null, "prompt": 0, "q": "Explain how you used caching in your project.", "at": 1766390000000}
  ],
  "seen": [{"at": 1766300000000, "where": "interview", "ref": "mj9x2k4qa7f3e", "key": "", "answers": 9, "hits": 3}],
  "lastHitAt": 1766390000000,
  "firstAt": 1766300000000
}
```

| Field | Meaning |
| --- | --- |
| `status` | `active`, or `hidden` (the user said "Not a mistake" for the whole pattern). There is no `learned` since 2026-12-23 |
| `samples` | Every sentence of the user's that showed this mistake, the latest first: what was said, the better form, why (`null` when the AI gave no reason), where it came from (`interview`, `explain_again`, `practice`), the scorecard id or the practice day (`ref`), the check's `key`, the scorecard question's index (`question`, for `interview` and `explain_again`) or the explain practice prompt's index (`prompt`), the question or prompt text (`q`, filled by the server) and when (`at`). At most 500 (draft); the oldest leave first, and `seen` still counts them |
| `seen` | Every check that counted it (at most 500, draft): where, which scorecard or day, the check's key, how many answers the check covered, and how many times it came up (`hits`). This is the wrong count over time; right uses are never counted |
| `lastHitAt`, `firstAt` | The last and the first time it came up |

The server adds these to every pattern it sends (they are never stored):

| Field | Meaning |
| --- | --- |
| `sampleCount` | How many samples are stored |
| `level` | `pattern` when `sampleCount` is 5 or more (draft), else `new` ("not a pattern yet", shown as "2 of 5 samples") |
| `chart` | Its hits in each session of `sessions` (see below), in the same order, `0` where it did not come up |
| `lately` | Its hits in the last 5 sessions (draft), for the order |

A **session** is one interview (its scorecard), one day of explain practice, or the Explain it again tries of one scorecard: all checks with the same `where` and `ref`. Sessions come from the counted checks in `english-checks.json` ([../database/01-items.md](../database/01-items.md#english-pattern)), so a session in which a pattern did not come up still shows as a 0 on its chart.

The **right pattern** (`DAILY-17`, draft) needs no field: its one-line frame ("I did / completed / worked on + the work") is fixed text in the page, one for every id of the fixed list, and the user's own sentences rewritten in it are the samples' `better`.

### The pattern rules (server)

Each check covers one or more explained answers (`answers`; a whole interview covers all of its answers) and brings, for each pattern that came up, its samples.

- A pattern with at least one sample, or `hits` above 0, came up: it is made if it is new (`status: "active"`, with its `label` and `rule` from the check), its samples are added in front, `lastHitAt` is set, and one `seen` entry is added with `hits` (the number of samples when `hits` is not given, and never fewer than the samples).
- Patterns not in the check do not change. Nothing is counted for answers without the mistake, and nothing ever becomes "learned".
- The check itself is remembered with its `where`, `ref`, `key`, `at` and `answers`, also when no pattern came up, so the session shows on the charts. A check sent again (same `where`, `ref` and `key`) is ignored, so a request can be repeated safely after a 507.
- A `hidden` pattern is still counted and keeps its samples, but it never shows in today's focus or in the scorecard's lists, and only `status=hidden` or `all` returns it.
- `q` is filled by the server: for `interview` and `explain_again`, the text of question `question` of the scorecard `ref` (`evaluation.questions[n].q`); for `practice`, the text of prompt `prompt` of that day. It is `null` when the question is not known.
- For an interview, `at` is the scorecard's `at` (the day of the interview, `state.endedAt`); otherwise it is the time the check is counted.

### `GET /api/english/patterns`

Query: `status=` `active` (default), `hidden` or `all`; `level=` `pattern` or `new` (optional, both by default). `status=learned` is 400 since 2026-12-23.

Reply 200:

```json
{"sessions": [{"where": "interview", "ref": "mj9x2k4qa7f3e", "at": 1766300000000, "answers": 9},
              {"where": "practice", "ref": "2026-12-21", "at": 1766390000000, "answers": 3}],
 "patterns": [<pattern with sampleCount, level, chart and lately; samples cut to the latest 3>, …]}
```

- `sessions`: the last 30 sessions (draft), oldest first; `at` is the first check's, and `answers` adds up the session's checks. Both can be `null` for a session of an old check whose time or size was not known ([../database/02-write-rules.md](../database/02-write-rules.md#version-2-english-patterns-2026-12-23)); such a session stays right after the session before it.
- `patterns`: `level: "pattern"` first, then by `lately`, most first, then by `sampleCount`, then by `id`; with `status=all` the hidden ones come last. Only the latest 3 samples come with each pattern, so the reply stays small; the whole list is in `GET /api/english/patterns/{id}`.

Home uses it for the link in "Explain better" and today's focus (`DAILY-01`, `DAILY-03`); the scorecard uses it for "Your patterns" and "New this time" (`ENG-02`): a pattern of this scorecard (one named in its `english.corrections`, or for a scorecard saved before 2026-12-23 in its `english.patterns`; the list holds only 3 samples per pattern, so the scorecard's own samples are shown) goes to "Your patterns" when its `level` is `pattern`, else to "New this time" with "`sampleCount` of 5 samples"; a hidden one is left out. When the list cannot be read, every pattern of the scorecard shows under "New this time" with its count in this interview. The level is the one of today, so an old scorecard shows how far each mistake has come since.

### `GET /api/english/patterns/{id}`

Reply 200: the pattern with **all** its samples, latest first, plus `sampleCount`, `level`, `chart`, `lately` and the `sessions` the chart follows (as in the list). The patterns window opens it (`DAILY-17`). Errors: 400 (a bad id), 404.

### `PUT /api/english/patterns/{id}`

`{"hidden": true}` hides a pattern; `{"hidden": false}` shows it again as `active`. Reply 200: the pattern as in the list. Errors: 400, 404, 409 `not_writer`, 507.

### `POST /api/english/checks`

Counts the patterns of one checked answer that is not an interview or explain practice: today, a try in Explain it again (`DAILY-09`).

```json
{"where": "explain_again", "ref": "mj9x2k4qa7f3e", "key": "q4-t0", "answers": 1, "question": 4,
 "patterns": [{"id": "past_tense_projects", "label": "Past tense for projects", "rule": "…", "hits": 1,
               "samples": [{"said": "I am building a chat app", "better": "I built a chat app", "why": "The project is finished."}]}]}
```

- `where` is `explain_again`; `answers` 1 to 100; `question` (optional, 0 to 999) is the scorecard question the try re-explains, and gives the samples their `question` and `q`.
- At most 30 patterns and 50 samples each (draft); `said` and `better` are required in a sample, `why` is optional; texts at most 2,000 characters. `hits` is optional (default: the number of samples).
- `examples` (`[{"said", "better"}]`, the shape before 2026-12-23) is still read, as samples without `why`, so an older page keeps working.

Reply 200: `{"applied": true}`, or `{"applied": false}` when this check was already counted. Errors: 400, 409 `not_writer`, 507.

## Explain practice (`DAILY-18`)

One small file per day (`date` is the local day, `YYYY-MM-DD`). The page picks the prompts and makes each check with one small AI call; the server keeps them and counts the English patterns.

```json
{
  "date": "2026-12-21",
  "status": "in_progress",
  "focus": {"habit": "answer_first", "patterns": ["past_tense_projects", "filler_basically"]},
  "prompts": [
    {"from": {"kind": "answer", "ref": "mj9x2k4qa7f3e", "question": 4}, "text": "What is an index, and why can too many indexes hurt?", "seconds": [30, 90]},
    {"from": {"kind": "my_answer", "ref": "mjc1d2e3f4a5b"}, "text": "Tell me about yourself", "seconds": [90, 120]},
    {"from": {"kind": "topic", "ref": "Java › HashMap"}, "text": "Explain how a HashMap works, as to a junior.", "seconds": [30, 90]}
  ],
  "tries": [
    {"prompt": 0, "n": 0, "at": 1766390000000, "answer": "So basically index is…", "seconds": 84, "voice": true,
     "check": {"score": 2, "checks": {"answerFirst": false, "order": true, "example": false, "length": true, "close": false, "onQuestion": true},
               "fix": "Start with the answer: an index makes reads fast.",
               "corrections": [{"pattern": "filler_basically", "label": "Saying \"basically\"", "rule": "…", "said": "So basically index is…", "better": "An index is…", "why": "Pause instead of saying \"basically\"."}],
               "hindi": [], "focus": {"answer_first": false, "past_tense_projects": true, "filler_basically": false},
               "better": "An index makes reads fast. It is a B+ tree…", "fact": null},
     "checkedAt": 1766390010000}
  ]
}
```

| Field | Meaning |
| --- | --- |
| `status` | `in_progress`, `stopped` ("Stop for now") or `done` |
| `focus` | Today's focus when it started (`DAILY-03`) |
| `prompts` | At most 5 (draft: 3). `from.kind`: `answer` (a poorly explained answer of a scorecard), `my_answer`, `story`, `topic` or `starter` (before the first interview); `seconds`: the right length (`SCORE-20`) |
| `tries` | At most 2 per prompt: `n` 0 is the first, 1 is "Try again with the fix". `check` is `null` while waiting for the AI (`AI-31`) |
| `check` | Written by the page from the AI's reply and kept as sent, except that the server reads `score` (0–5) and each correction's `pattern`, `label`, `rule`, `said`, `better` and `why` (optional, since 2026-12-23) to count the English patterns: each correction with a `pattern` is one sample, with `prompt` and `q` from this try's prompt |

### `GET /api/explain`

Query: `days=` 1 to 60 (default 7). Reply 200: `{"days": [{"date": "2026-12-20", "status": "done", "prompts": 3, "scores": [[2, 4], [3, 4], [4, null]]}, …]}`, newest first: for each prompt, the first and second try's score. Home shows the last one in a line ("Yesterday: 2/5 → 4/5 after the fix", `DAILY-01`).

### `GET /api/explain/{date}`

Reply 200: the day's practice. Errors: 400 (a bad date), 404.

### `PUT /api/explain/{date}`

`{"focus": {…}, "prompts": […]}` starts the day; `{"status": "stopped"}` or `{"status": "done"}` changes only the status. The prompts can be replaced only while the day has no tries. `date` cannot be in the future. Reply 200: the day's practice. Errors: 400, 409 `conflict` (prompts sent after a try), 409 `not_writer`, 507.

### `POST /api/explain/{date}/tries`

```json
{"prompt": 0, "n": 0, "answer": "So basically index is…", "seconds": 84, "voice": true, "check": {…}}
```

Records the try as soon as it is checked, or with `"check": null` when no AI is available. The same `prompt` and `n` again replace the try only while its check is `null`. When the check is there, the server counts the English patterns (one answer; `where: "practice"`, `ref`: the date, `key`: `p<prompt>-t<n>`, see [the pattern rules](#the-pattern-rules-server)) and marks the day as a practice day for the calendar (`DAILY-14`). `answer` at most 20,000 characters. Reply 201: the day's practice. Errors: 400 (`prompt` out of range, `n` not 0 or 1, a second try before the first), 404 (no practice that day), 409 `conflict` (that try is already checked), 409 `not_writer`, 507.

### `POST /api/explain/{date}/tries/{prompt}/{n}/check`

`{"check": {…}}` fills a check that was waiting for an AI (`AI-31`), and counts the patterns as above. Reply 200: the day's practice. Errors: 400, 404, 409 `conflict` (already checked), 409 `not_writer`, 507.

## My answers and My stories (`DAILY-11`, `DAILY-12`, `DAILY-16`)

My stories are My answers with `kind: "story"`: the same list, file and endpoints, with four more fields. The page shows them as two lists on Prepare.

### The answer

```json
{
  "id": "mjc1d2e3f4a5b",
  "question": "Tell me about yourself",
  "kind": "intro",
  "project": null,
  "draft": "Main final year CSE student hoon…",
  "answer": "I am a final-year computer science student…",
  "keyPoints": ["final-year CSE", "chat app in React and Node", "likes backend work"],
  "storyKind": null, "competencies": [], "parts": null, "followUps": [],
  "practice": [{"n": 0, "at": 1766300000000, "seconds": 74, "keyPointsHit": [0, 2], "partsHit": [], "fillers": 3}],
  "updatedAt": 1766300000000
}
```

A story:

```json
{
  "id": "mjc9e8d7c6b5a",
  "question": "Tell me about a time you worked to a tight deadline.",
  "kind": "story",
  "project": "Rehearse",
  "draft": "Demo se 2 din pehle login toot gaya tha…",
  "answer": "Two days before our final-year demo, the login stopped working…",
  "keyPoints": ["login broke 2 days before the demo", "I found the token bug", "demo went out on time"],
  "storyKind": "deadline",
  "competencies": ["pressure", "ownership"],
  "parts": {"situation": "Two days before our final-year demo, the login stopped working.", "task": "I owned the login part.",
            "action": "I traced the requests and found that the token expired after one minute. I fixed it and added a test.",
            "result": "The demo went out on time, and login errors went from 30 a day to zero.",
            "learning": "Now I add a test for every bug I fix."},
  "followUps": [{"q": "What was the result? Any number?", "a": "Demo time pe hua, errors 30 se zero"}],
  "practice": [{"n": 0, "at": 1766300000000, "seconds": 96, "keyPointsHit": [0, 1], "partsHit": ["situation", "action", "result"], "fillers": 4}],
  "updatedAt": 1766300000000
}
```

| Field | Meaning |
| --- | --- |
| `kind` | `intro`, `project`, `why_change`, `strengths`, `weaknesses`, `career_gap`, `salary`, `why_company`, `other`, or `story` (`DAILY-16`) |
| `project` | The resume project, for `kind: "project"`; a story may name one too |
| `storyKind` | Stories only: which of the 8 kinds of story it is (draft: `conflict`, `failure`, `deadline`, `ownership`, `disagree_manager`, `helping`, `hard_decision`, `learning_fast`), or `other`. `null` for other answers |
| `competencies` | Stories only: the competencies it shows, at most 10 (`SCORE-24`, draft: `ownership`, `teamwork`, `conflict`, `leadership`, `pressure`, `decisions`, `stakeholders`, `learning`, `failure`, `priorities`). `[]` for other answers |
| `parts` | Stories only: the story's five parts, each a text or `null` while the user has not told it. `answer` is the whole story as it is said, the parts joined |
| `followUps` | Stories only: the AI's short questions about missing parts and the user's replies, at most 3 when the story is made (`DAILY-16`); kept so the story can be written again from the same facts |
| `practice[].partsHit` | Stories only: which of the five parts came up in the try (found by the same small AI call as `keyPointsHit`) |

**Draft decision:** the server checks only the form of `storyKind` and of each competency (a short name of lowercase letters and `_`), not that it is on the list, so the draft lists can change in the page without a server change. It does check that the four story fields are used only on a story.

"Which competencies have a ready story" (`PROG-11`) needs no endpoint: the page reads it from `GET /api/my-answers` (a story with an `answer` is ready) and the competencies in `GET /api/progress`.

### Endpoints

- `GET /api/my-answers` → 200 `{"answers": [<answer without practice>, …]}`. `?kind=story` returns only stories; `?kind=answers` returns everything else.
- `POST /api/my-answers` with `question`, `kind`, `project`, `draft`, `answer`, `keyPoints`, and for a story also `storyKind` (default `other`), `competencies`, `parts`, `followUps` → 201 the answer. The page makes the AI call that writes `answer` and `keyPoints` (and a story's `parts`) from the draft (only the user's facts, `DAILY-11`, `DAILY-16`).
- `GET /api/my-answers/{id}` → 200 the answer with all practice tries.
- `PUT /api/my-answers/{id}` with any of `question`, `draft`, `answer`, `keyPoints`, and for a story `storyKind`, `competencies`, `parts`, `followUps` → 200 the answer. `parts` is replaced as a whole. `kind` cannot change.
- `DELETE /api/my-answers/{id}` → 200 `{"undo": "<undoId>"}`.
- `POST /api/my-answers/{id}/practice` with `seconds`, `keyPointsHit` (indexes into `keyPoints`, found by one small AI call in the page), `fillers` (counted in the page), and for a story `partsHit` → 201 the answer.

Errors: 400 (also a story field on an answer that is not a story, an unknown part name, more than 10 competencies or follow-ups), 404, 409 `not_writer`, 507. Texts are at most 20,000 characters.

## Today's focus (`DAILY-03`)

No endpoint of their own. The page picks today's 2 English points from `GET /api/english/patterns?level=pattern` (active patterns with 5 or more samples, never the ones not yet patterns, changed on 2026-12-23), by their hits in the last 3 interviews and explain practices (their `chart`), and the habit from the last 3 entries of `GET /api/progress` ([05-progress.md](05-progress.md)), which carry the habits that repeated in each scorecard, with their counts (`SCORE-22`); the habit is the one named most often. Before the first scorecard, the starter habit is a fixed one in the page. Today's focus stores nothing. (The warm-up, `DAILY-05`, was dropped on 2026-12-21.)

## `GET /api/calendar`

Query: `from=YYYY-MM-DD&to=YYYY-MM-DD` (at most 400 days; default: the current month).

```json
{
  "today": "2026-12-21",
  "days": {
    "2026-12-19": {"interviews": 1, "fix": true, "revision": 0, "explain": false},
    "2026-12-20": {"interviews": 0, "fix": false, "revision": 8, "explain": true, "study": 220}
  },
  "streak": {"current": 3, "thisWeek": ["2026-12-15", "2026-12-16", "2026-12-19", "2026-12-20"]}
}
```

- A day counts as practised when it has an interview, one ended without a scorecard (`INT-37`, [02-interview.md](02-interview.md)), improvement work ("Fix my mistakes"), a revision try, explain practice (`DAILY-14`, [../product/10-data.md](../product/10-data.md#my-answer)), or at least 30 minutes of study with the study timer (`STUDY-15`, [15-study.md](15-study.md#put-apistudydaysdate)).
- `study`: the day's study minutes, also when under 30 (then the day is listed only if it counts for another reason).
- `streak.current`: days in a row ending today, or ending yesterday if today has nothing yet, so the streak does not drop in the morning. A missed day starts it again from 0, without scolding.
- `thisWeek`: practised days from Monday to today, for the Streak tile (`DAILY-01`).

The server keeps one small file per day with activity, updated by the scorecard, Fix my mistakes, revision, explain practice and study timer endpoints, so the calendar never reads the scorecards ([../product/10-data.md](../product/10-data.md#what-to-decide-in-phase-3)).
