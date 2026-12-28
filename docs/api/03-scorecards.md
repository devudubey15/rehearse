# Scorecards and history

Requirements: `SCORE-01` to `SCORE-28`, `HIST-01` to `HIST-05`, `DAILY-06` to `DAILY-10`, `NOTE-18`, `SCORE-14`, `REL-06`, `PERF-03` ([../product/06-scorecard-and-history.md](../product/06-scorecard-and-history.md)).

The page writes the scorecard (in topic pieces, `AI-30`, saved on the ongoing interview meanwhile, see [02-interview.md](02-interview.md)). When it is complete, the page saves it once with `POST /api/scorecards`. A scorecard is complete on its own: it keeps a copy of the settings, the problem copies and the transcript, so it still shows correctly after notes are deleted ([../product/10-data.md](../product/10-data.md#scorecard)).

## Endpoints

| Method and path | What it does | Requirements |
| --- | --- | --- |
| `GET /api/scorecards` | The past interviews list, newest first | `HIST-01`, `HIST-05`, `PERF-03`, `DAILY-06` |
| `POST /api/scorecards` | Save a finished scorecard, and everything it changes | `SCORE-01` to `SCORE-28`, `ENG-02`, `PROG-11`, `NOTE-18`, `SCORE-14`, `DAILY-10`, `DAILY-17`, `INT-19` |
| `GET /api/scorecards/{id}` | One whole scorecard | `HIST-02`, `SCORE-08`, `SCORE-15` |
| `DELETE /api/scorecards/{id}` | Delete it, with Undo | `HIST-03`, `REL-06` |
| `PUT /api/scorecards/{id}/fix` | Save how far "Fix my mistakes" got | `DAILY-06`, `DAILY-07`, `DAILY-09` |
| `POST /api/scorecards/{id}/questions/{n}/recheck` | Save a Recheck result | `SCORE-18` |
| `GET /api/scorecards/{id}/recordings` | Which answers of this scorecard have a recording | `SCORE-29` |
| `GET /api/scorecards/{id}/recordings/{n}` | The recording of answer `n` | `SCORE-29`, `ENG-07` |
| `PUT /api/scorecards/{id}/clarity` | Save the words that were not clear | `ENG-07` |
| `GET /api/recordings` | How many recordings there are and their size, for Settings | `SCORE-29` |

"Copy report" (`SCORE-07`), "Since last time" (`SCORE-15`, worked out from `GET /api/progress`) and "Practise weak topics" (`HIST-04`) need no endpoint of their own.

## The scorecard summary

One small file per scorecard, so the list opens at once even with hundreds of interviews (`PERF-03`). The server makes it from the scorecard; the page never writes it.

```json
{
  "id": "mj9x2k4qa7f3e",
  "at": 1766300000000,
  "minutes": 22,
  "type": "industry",
  "role": "Java Developer",
  "round": "technical",
  "exp": "fresher",
  "verdict": "Lean hire",
  "overall": 6.4,
  "english": 5.5,
  "fix": {"done": 1, "total": 2}
}
```

`type` is `notes` (From my notes) or `industry` (`HIST-05`). Every round is an Industry interview, so when `type` is `notes`, `role`, `round` and `exp` are `null` (`SETUP-13`). `fix` feeds "Mistakes: 1 of 2 steps done" on today's row in the list (`DAILY-06`).

## `GET /api/scorecards`

Query: `limit=<n>` (optional) returns only the newest `n`.

Reply 200: `{"scorecards": [<summary>, …]}`, newest first (`HIST-01`).

## `POST /api/scorecards`

Saves a finished interview's scorecard. Body:

```json
{
  "scorecard": {
    "id": "mj9x2k4qa7f3e",
    "at": 1766300000000,
    "minutes": 22,
    "settings": {"...": "a copy of the interview settings"},
    "interviewer": {"name": "Neha Sharma", "title": "Senior Software Engineer"},
    "ai": [{"provider": "gemini", "model": "gemini-flash", "calls": 31}],
    "evaluation": {
      "overall": 6.4, "verdict": "Lean hire", "summary": "…", "strengths": ["…"], "improve": ["…"], "top3": ["…"], "nextSteps": ["…"],
      "communication": {"score": 7, "notes": "…", "habit": "answer_first",
                        "habits": [{"id": "answer_first", "count": 4, "of": 6, "examples": ["…"], "tip": "…", "phrase": "The short answer is…"}]},
      "topics": [{"title": "Polymorphism", "subject": "Java", "score": 7.5, "note": "…"}],
      "questions": [{"n": 0, "q": "…", "gist": "…", "score": 3, "missed": ["…"], "better": "…", "revise": "…", "subject": "Java", "topic": "Polymorphism",
                     "sections": ["mj8a1b2c3d4e5-0003"], "missedPart": "…", "star": null, "rechecked": null,
                     "explain": {"score": 2, "checks": {"answerFirst": false, "order": true, "example": false, "length": true, "close": false, "onQuestion": true},
                                 "seconds": 95, "note": "The main point came at the end.", "fix": "Start with the answer, then explain how.", "better": null},
                     "english": [{"said": "I am having 2 years of experience", "better": "I have 2 years of experience", "why": "…", "pattern": "have_continuous"}]}],
      "redFlags": [],
      "competencies": [],
      "english": {"score": 5.5, "corrections": [{"said": "…", "better": "…", "why": "…", "kind": "grammar", "pattern": "have_continuous", "count": 2, "questions": [0, 3]}],
                  "patterns": [], "hindi": [], "flow": {}, "phrases": []},
      "...": "pressure, coding, handsOn, sql, design, notesMistakes, yourQuestions, keyPointsUsed"
    },
    "sinceLast": "Since last time: HashMap 3 → 6, filler words 12 → 7",
    "stats": {"answers": 9, "skipped": 1, "avgWords": 48, "avgSecs": 35, "fillers": 14, "fillersPerMin": 0.8, "wpm": 112, "pauseBeforeSecs": 3.2, "pauseInsideSecs": 2.4, "longPauses": 5, "voicePct": 80, "englishHelp": 2},
    "focus": {"points": ["…"], "habit": "answer_first", "howItWent": "…"},
    "turns": [{"who": "ai", "text": "…"}]
  },
  "coverage": [{"section": "mj8a1b2c3d4e5-0003", "score": 3}],
  "noteIssues": [{"note": "mj8a1b2c3d4e5", "section": "Collections › HashMap", "notesSay": "…", "correct": "…", "since": "Java 8", "sure": true}],
  "revision": [
    {"kind": "question", "question": 4, "text": "What is an index…?", "keyPoints": ["B+ tree", "slower writes"], "subject": "SQL", "topic": "Indexing"},
    {"kind": "question", "question": 6, "text": "Tell me about a time you missed a deadline.", "keyPoints": ["…"], "subject": "HR", "topic": "Handling pressure", "story": true}
  ],
  "englishPatterns": {"answers": 9, "patterns": [
    {"id": "past_tense_projects", "label": "Past tense for projects", "rule": "A finished project is told in the past tense.", "hits": 3,
     "samples": [{"said": "I am building a chat app", "better": "I built a chat app", "why": "The project is finished.", "question": 2},
                 {"said": "I am using Redis there", "better": "I used Redis there", "why": null, "question": 2},
                 {"said": "We are deploying it on AWS", "better": "We deployed it on AWS", "why": null, "question": 5}]}
  ]}
}
```

The full shape of `scorecard` is in [../database/01-items.md](../database/01-items.md#scorecard). The server reads only the fields it needs for the summary and Progress (`id`, `at`, `minutes`, `settings.type`, `settings.role`, `settings.round`, `settings.exp`, `evaluation.overall`, `evaluation.verdict`, `evaluation.english.score`, each question's `subject`, `topic`, `score`, the speaking figures in `stats`, `evaluation.communication.score` and `habits`, and `evaluation.competencies`); the rest is kept as sent.

**The scorecard follows the questions** (`SCORE-26`, added on 2026-12-23, a draft): each question carries what the screen shows in its row, and the summary sections are worked out in the page from these fields, without AI and without new stored fields:

- `questions[].english`: the English mistakes made in that answer, each `{"said", "better", "why", "pattern"}`; `pattern` is an id of the fixed list or `""` (`ENG-02`); `[]` when there were none. The question's `better` is the better way to say the whole answer.
- `questions[].explain.note`: one plain line on how it was explained ("The main point came at the end."), next to the one `fix`.
- `english.corrections[].questions`: the indexes of the questions each correction came from (a correction said in several answers is shown once, with its `count`), so every English sample names its question.
- "How you explain" and "English mistakes" sum up, in words, which questions had the same problem: the page groups the questions by a failed check of `explain.checks` and by `english[].pattern`.

A scorecard saved before 2026-12-23 has none of these: its rows show without the English part and the plain line, and its corrections show in one list without question names ("Question not recorded"). Nothing is converted.

The fields for how well the user explained (`SCORE-20` to `SCORE-24`, `SCORE-09`) are written by the page and kept as sent; their shapes are in [../database/01-items.md](../database/01-items.md#scorecard). The server reads only `communication.habits` and `competencies`, for Progress (`PROG-07`, `PROG-11`), and skips any item of them whose form is wrong instead of refusing the scorecard: an interview is never lost over a detail of its feedback.

What the server does, in this order:

1. Writes the scorecard and its summary. From here on the interview cannot be lost.
2. Writes the Progress entry for this scorecard: each question's subject, topic and score, and the speaking figures ([05-progress.md](05-progress.md)). Topic names are matched to the topic list, and new topics are created (`PROG-02`).
3. Adds `coverage` to each section's coverage (`NOTE-18`), and `noteIssues` to the notes' possible mistakes (`SCORE-14`). Sections or notes that no longer exist are skipped. In From my notes the page joins the parts of one topic before it sends the scorecard: `evaluation.topics` has one entry per topic, never per part (`SCORE-28`), and `coverage` names the sections as before.
4. Adds the `revision` items (`DAILY-10`), with `addedBy: "auto"`: at most **3** questions per scorecard (a story told poorly, `"story": true`, is one of the 3). Extra items are left out, so the list never piles up; on the same day the user can add others with `POST /api/revision` (`SCORE-25`). Each item is due the next day. An item with a `kind` other than `question` is 400.
5. Counts `englishPatterns` (`DAILY-17`): one check that covers the interview's `answers` explained answers, with each pattern's `hits` and **every** sample of it, each with the index of the question it came from ([the pattern rules](04-daily-practice.md#the-pattern-rules-server), `where: "interview"`, `ref`: the scorecard id, `key`: `""`; the server fills each sample's `q` from `evaluation.questions[question].q`). It is optional; at most 30 patterns and 50 samples each (draft). `examples` (the shape before 2026-12-23, at most 3) is still read as samples without `why` and `question`. A pattern or sample of the wrong form (a bad id, no `label` or `rule`, a pattern named twice, no `said` or `better`) is skipped, a `question` that is not an index of `evaluation.questions` becomes `null`, and an `answers` that is not 1 to 1,000 becomes the number of questions: a detail of the feedback never refuses the scorecard (only an `englishPatterns` that is not an object is 400).
6. Marks today as an interview day for the calendar (`DAILY-14`).
7. Removes the ongoing interview if it has the same id (`INT-19`).

The request can be sent again safely (for example after a 507): every step above is keyed by the scorecard's id, so nothing is added twice. A scorecard that is already saved is kept as it is, with its Rechecks and Fix my mistakes progress; the second request only finishes the steps the first one did not reach.

A revision item may carry `"story": true` (a question only): an HR or Managerial story told poorly (explanation score 0–2, `DAILY-10`). The revision session then judges it on its parts too (`DAILY-15`, see [04-daily-practice.md](04-daily-practice.md#the-step-rules-server)).

Reply 201: the summary. Errors: 400 (no `scorecard.id`, a bad field type, `story` that is not true or false), 413 (over 8 MB), 409 `not_writer`, 507 `save_failed`.

## `GET /api/scorecards/{id}`

Reply 200: the whole scorecard as saved, with any Recheck changes, plus `fix` (the saved Fix my mistakes progress, or `null`) and `summary`. Errors: 404.

## `DELETE /api/scorecards/{id}`

Deletes the scorecard and its Progress entry, so its scores leave Progress. Its revision items **stay**, because they are the user's mistakes to learn from (`REL-06`). Coverage and the calendar are not changed (Draft decision: they record what was practised, not the score).

Since 2026-12-28 (`SCORE-29`) its recordings go to the trash with it, and Undo brings them back.

Reply 200 `{"undo": "<undoId>"}`. Errors: 404, 409 `not_writer`, 507.

## Recordings and clear words (`SCORE-29`, `ENG-07`)

Added on 2026-12-28 (Release 2).

- `GET /api/scorecards/{id}/recordings`: 200 `{"items": [{"n": 4, "bytes": 81234}]}`, the turns with a recording, in order (`[]` when none). Errors: 404 (no such scorecard).
- `GET /api/scorecards/{id}/recordings/{n}`: 200 with the audio (`Content-Type: audio/webm`). The page fetches it with its token and plays it from a `blob:` URL (an `<audio src>` could not send the token). Errors: 404.
- `PUT /api/scorecards/{id}/clarity`: the page's result of `ENG-07`, saved into the scorecard as `evaluation.english.clarity`: `{"words": [{"w": "HashMap", "heard": "hash map", "q": 2, "n": 4, "start": 3.12, "end": 3.58, "why": "typed" | "differs" | "unsure", "times": 3}], "count": 7, "at": …}`, at most 10 words (`count` is all of them before the cut, so at least their number; `heard` is optional; no other fields). The server adds `at`, sets the count as `speaking.unclearWords` in the scorecard's Progress entry ([05-progress.md](05-progress.md)), and checks only the form ([../database/01-items.md](../database/01-items.md#scorecard)). Reply 204. Errors: 400, 404, 409 `not_writer`, 507.
- `GET /api/recordings`: 200 `{"count": 52, "bytes": 3456789}` over all scorecards, for Save my answers' recordings in Settings › Voice.

## `PUT /api/scorecards/{id}/fix`

Saves how far "Fix my mistakes" got, after each step, so it continues from the same place later (`DAILY-06`).

```json
{
  "stepsDone": 1,
  "steps": 2,
  "at": 1766301000000,
  "learn": {"cards": 5, "seen": [0, 1, 2, 3, 4], "position": 4},
  "explainAgain": {"answers": 3, "results": [{"question": 4, "scores": [2, 4]}], "position": 1}
}
```

`stepsDone` and `steps` feed the summary; the rest is the page's own. The server also marks today as a day of improvement work for the calendar (`DAILY-14`).

Reply 204. Errors: 400, 404, 409 `not_writer`, 507.

"Explain it again" (`DAILY-09`) keeps its tries here. The English patterns of each checked try are counted with `POST /api/english/checks` (`where: "explain_again"`, `ref`: the scorecard id, `key`: `q<question>-t<try>`, `question`: the question's index, [04-daily-practice.md](04-daily-practice.md#post-apienglishchecks)). Changed on 2026-12-21: it replaced "Say it again".

## `POST /api/scorecards/{id}/questions/{n}/recheck`

Saves the result of "Recheck" for question `n` (the index in `evaluation.questions`). The page makes the AI call with the best model (`SCORE-18`); this endpoint only stores the result and applies the data rules.

```json
{"score": 4, "reason": "The answer named the B+ tree and the write cost.", "provider": "anthropic", "model": "claude-opus-5-5"}
```

The server, in one step:

- sets the question's `score` to the new score and adds `rechecked: {"from": 1, "score": 4, "reason": "…", "model": "…", "at": …}`;
- changes the same question's score in Progress, so the topic's rating changes (`PROG-04`);
- if the new score is 3 or above, removes that question's revision item from the list (status `removed`, `removedBy: "recheck"`, `DAILY-10`).

The overall score and the verdict are **not** rebuilt (`SCORE-18`).

Reply 200: the updated question. Errors: 400 (score not 0–5), 404 (no such scorecard or question), 409 `conflict` ("This question was already rechecked.", once per question, draft), 409 `not_writer`, 507.
