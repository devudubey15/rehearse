# Progress: subjects, topics, ratings data

Requirements: `PROG-01` to `PROG-09`, `PROG-11`, `SCORE-22`, `SCORE-24`, `SCORE-15`, `SCORE-18`, `SCORE-19`, `DAILY-03`, `DAILY-04`, `DAILY-05` ([../product/06-scorecard-and-history.md](../product/06-scorecard-and-history.md#progress-where-you-stand)).

## Stored or computed?

**Draft decision:** the backend **stores** the raw data (the topic list, and each question's score from each scorecard, with the speaking figures), and the **page computes** everything shown on Home from it: the 0–10 ratings with newer interviews weighing more (`PROG-04`), the weak, okay and strong labels (`PROG-05`), the trend, "little data", the weak topics for Prepare's weak-topic window (`SETUP-16`), the confidence estimate (`PROG-08`), the charts (`PROG-09`), "Since last time" (`SCORE-15`), today's focus (`DAILY-03`) and Auto style (`DAILY-04`).

Why: these formulas are drafts that will change after use, and the interview engine already lives in the page, so the rules stay in one place and need no AI. The raw data is small (one entry per scorecard, a few hundred over months), so one request brings all of it. The alternative was to compute ratings in Java and store them; it would mean keeping stored ratings in step with every Recheck, delete and merge.

What the server does keep right is the **data**: each scorecard writes one Progress entry when it is saved, a Recheck changes the score in it (`SCORE-18`), deleting the scorecard removes it (`REL-06`), and topics can be renamed, moved and merged (`PROG-03`).

## Endpoints

| Method and path | What it does | Requirements |
| --- | --- | --- |
| `GET /api/progress` | Every Progress entry and the topic list | `PROG-01` to `PROG-09`, `PROG-11`, `SCORE-15`, `DAILY-03` to `DAILY-05` |
| `GET /api/topics` | The topic list, grouped by subject | `PROG-02` |
| `POST /api/topics` | Add topics (from a note's topic tree) | `PROG-02`, `NOTE-15` |
| `PATCH /api/topics/{id}` | Rename a topic or move it to another subject | `PROG-03` |
| `POST /api/topics/{id}/merge` | Merge this topic into another | `PROG-03` |

## The topic

```json
{"id": "mjd1e2f3a4b5c", "name": "HashMap internals", "subject": "Java", "sections": ["mj8a1b2c3d4e5-0003"], "mergedInto": null, "createdAt": 1766300000000}
```

- `subject` is a name such as `Java`, `SQL`, `Advanced Java`, `DSA`, `System design`, or `Project: Rehearse` for a resume project (`PROG-02`).
- `sections` lists the note sections the topic came from (notes interviews), else `[]`.
- A merged topic keeps its file with `mergedInto` set, so old scores still find their place.
- Topics are matched by subject and name without regard to case, so "HashMap internals" is one topic in every interview (`PROG-02`).

## `GET /api/progress`

```json
{
  "topics": [<topic>, …],
  "entries": [
    {
      "scorecard": "mj9x2k4qa7f3e", "at": 1766300000000, "round": "technical", "type": "industry", "minutes": 22,
      "overall": 6.4, "english": 5.5, "communication": 7,
      "speaking": {"fillersPerMin": 0.8, "wpm": 112, "pauseBeforeSecs": 3.2, "pauseInsideSecs": 1.1, "hedges": 4, "hindiAnswers": 2, "voicePct": 80, "unclearWords": 3},
      "englishPatterns": [{"name": "past tense", "count": 3, "tip": "…", "examples": [{"said": "I use Redis there", "better": "I used Redis there"}]}],
      "habit": "answer_first",
      "habits": [{"id": "answer_first", "count": 4, "of": 6}],
      "competencies": [{"id": "pressure", "state": "weak", "question": 6}],
      "questions": [{"n": 0, "topic": "mjd1e2f3a4b5c", "subject": "Java", "score": 3, "kind": "question"}]
    }
  ]
}
```

`speaking.unclearWords` (since 2026-12-28, `ENG-07`): the count of Words that were not clear, set when `PUT /api/scorecards/{id}/clarity` saves them, and missing until then (and in interviews without the voice and mic on local system or recordings). The Speaking window charts it only once an interview has it (`PROG-07`).

- `entries` are oldest first. `questions[].topic` is already resolved to the final topic (merges followed), so the page only groups by it.
- `kind` is `question`, `coding`, `sql`, `design` or `hands_on`. Coding, SQL and System design count under the subjects "DSA", "SQL" and "System design"; a hands-on task counts under its own topic, not DSA (`SCORE-19`, [../product/06-scorecard-and-history.md](../product/06-scorecard-and-history.md#progress-where-you-stand)).
- `communication` is the scorecard's communication score (0–10, how well the user explained, `SCORE-04`), for its chart (`PROG-07`, `PROG-09`). `habits` are the habits that repeated (`SCORE-22`), with how many answers had them; `habit` is the one named for today's focus (`DAILY-03`).
- `competencies` are the ones that came up in the interview (`SCORE-24`), each `shown` or `weak`, with the question index it came from; the ones not asked are left out. The page counts them across entries for `PROG-11` ("shown 3 times, weak once, last on …").
- A skipped question has score 0. Clarifying questions, Repeat, Say it simpler and "any questions for me?" are not questions here (rules in the product document); the page leaves them out when it writes the scorecard.

## `GET /api/topics`

Reply 200: `{"subjects": [{"name": "Java", "topics": [<topic>, …]}, …]}`. Merged topics are left out.

## `POST /api/topics`

Adds topics, for example the topics of a note's tree when it is added, so untested topics show as "not tested" (`PROG-05`). Topics that already exist (same subject and name) are returned as they are.

```json
{"topics": [{"name": "HashMap internals", "subject": "Java", "sections": ["mj8a1b2c3d4e5-0003"]}]}
```

Reply 200: `{"topics": [<topic>, …]}` in the same order. Errors: 400, 409 `not_writer`, 507.

Topics named in a scorecard are created by `POST /api/scorecards` on their own.

## `PATCH /api/topics/{id}`

`{"name": "HashMap internals", "subject": "Java"}`, either field. If another topic already has that subject and name, the reply is 409 `conflict` ("A topic with this name already exists. Merge them instead.").

Reply 200: the topic. Errors: 400, 404, 409, 507.

## `POST /api/topics/{id}/merge`

`{"into": "<other topic id>"}`. Every score of this topic now counts for the other one. Reply 200: the topic it was merged into. Errors: 400 (merging into itself or into a merged topic), 404, 409 `not_writer`, 507.
