# Items: what is inside each file

Every item from [../product/10-data.md](../product/10-data.md#entities), with its file and its JSON shape. The API replies in [../api/](../api/README.md) are made from these files.

## Common rules

### Data version

Every file the server writes in `data/` starts with `"v"`, the data version (`REL-07`): `1` in Release 1's first build, `2` since 2026-12-23 (the English patterns, [02-write-rules.md](02-write-rules.md#version-2-english-patterns-2026-12-23)). The examples below show `"v": 2`. `config.json` and the problem bank are not in `data/` and keep their own version, 1. The server adds it on write; the page never sends it. When a later app changes a shape, it raises the version and converts old files at start ([02-write-rules.md](02-write-rules.md#migration-rel-07)). Files of today's generic store have no `v`; they are version 0 ([03-legacy-store.md](03-legacy-store.md)).

### Ids

- All ids match `[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}` and are checked before any path is built from them (`SEC-06`). An id never contains `/`, and never starts with `.`.
- **New items** get an id from the server: the time in milliseconds in base 36, then 5 random base-36 characters, such as `mj9x2k4qa7f3e`. Ids sort by creation time, and two items made in the same millisecond still differ.
- **Sections:** `<noteId>-<order>`, the order with at least 4 digits: `mj9x2k4qa7f3e-0007`. The file is `library/<noteId>/sections/0007.json`.
- **Interview and scorecard:** the scorecard of an interview has the interview's id.
- **Revision items** made from a scorecard: `<scorecardId>-q<question index>`, so saving the same scorecard twice never adds an item twice.
- **English patterns:** the pattern's name from the page's fixed list, such as `past_tense_projects`.
- **Explain practice:** the day, `2026-12-21.json`.
- **Turns:** their number in the interview, as the file name `00012.json`.
- **Activity days:** the day, `2026-12-21.json`.
- **AI usage:** the account id (the provider id in Release 1).

### Times

Moments are milliseconds since 1970 (UTC). Days are `YYYY-MM-DD` in the computer's local time.

### Text

All files are UTF-8 JSON, written without extra spaces. Keys are in English camelCase. Unknown fields are kept when the server rewrites a file, so a newer page can add a field without a server change.

## settings.json

The interview settings (`SETUP-*`), one copy. The page owns the fields ([../api/06-settings-and-ai.md](../api/06-settings-and-ai.md#interview-settings)); the server stores the object as it is.

```json
{"v": 2, "type": "industry", "role": "Software Developer", "exp": "fresher", "round": "technical", "style": "professional",
 "mins": 20, "untilDone": false, "handsOn": true, "company": "", "lang": "en", "intro": true, "practice": false,
 "speed": "fast", "voiceOn": true, "voice": "", "rate": 1.0, "micOnDevice": false, "saveRecordings": true, "ask": "notes", "weak": null}
```

`mins` is used only by the Industry interview since 2026-12-28, and `untilDone` is no longer used here (`SETUP-05`, `SETUP-14`); both stay in the file.

## app-state.json

The app's small memories, one copy (`J1`, `PRIV-05`, `APP-15`, `DAILY-04`).

```json
{"v": 2, "firstRunDone": true, "micNoticeShown": true, "theme": null, "lastType": "industry", "autoStyle": "friendly"}
```

## Note

`library/<noteId>/note.json` (`NOTE-*`). The resume is a note with `isResume: true` (`NOTE-08`); at most one note has it.

```json
{
  "v": 2,
  "id": "mj9x2k4qa7f3e",
  "name": "Java notes.md",
  "type": "md",
  "source": "java-prep/core/Java notes.md",
  "folder": "java-prep",
  "size": 48213,
  "pages": null,
  "readByAI": false,
  "skipped": null,
  "characters": 46120,
  "sections": 38,
  "use": true,
  "isResume": false,
  "issues": [
    {"id": "mjab1c2d3e4f5", "section": "Collections › HashMap", "notesSay": "HashMap is synchronized.",
     "correct": "HashMap is not synchronized.", "since": null, "sure": true,
     "scorecard": "mjc9d8e7f6a5b", "at": 1766300000000, "status": "open", "statusAt": null}
  ],
  "addedAt": 1766300000000,
  "updatedAt": 1766300000000
}
```

Field meanings are in [../api/01-notes.md](../api/01-notes.md#the-note-summary). `issues` are the possible mistakes in the notes (`SCORE-14`); they are tied to a section by its title, so they survive a replacement (`NOTE-20`).

## Section

`library/<noteId>/sections/<order>.json`, one per section (`NOTE-05`, `NOTE-15`, `NOTE-16`).

```json
{
  "v": 2,
  "id": "mj9x2k4qa7f3e-0001",
  "note": "mj9x2k4qa7f3e",
  "order": 1,
  "parent": "mj9x2k4qa7f3e-0000",
  "level": 2,
  "title": "Collections › HashMap",
  "pages": [12, 13],
  "use": true,
  "text": "A HashMap stores key-value pairs in buckets…"
}
```

`pages` is `null` for Markdown and text. `use` is the syllabus tick (`NOTE-16`). A section is never changed after it is written, except `use`.

## Coverage

`coverage/<noteId>.json` (`NOTE-18`). Keyed by section **title**, so coverage is kept when the note is replaced and the sections get new ids (`NOTE-20`).

```json
{
  "v": 2,
  "note": "mj9x2k4qa7f3e",
  "byTitle": {
    "Collections › HashMap": {"asked": 3, "lastAt": 1766300000000, "lastScore": 2, "lastScorecard": "mjc9d8e7f6a5b"}
  }
}
```

`lastScorecard` makes saving the same scorecard again harmless: a section already counted for that scorecard is not counted twice.

## Ongoing interview

At most one, in `interview/` (`INT-19`). Everything except the fields named below is the page's own data, kept as sent ([../api/02-interview.md](../api/02-interview.md)).

`interview/interview.json`, the state:

```json
{
  "v": 2,
  "id": "mj9x2k4qa7f3e",
  "startedAt": 1766300000000,
  "status": "live",
  "settings": {"...": "a copy of settings.json at the start"},
  "plan": {
    "interviewer": {"name": "Neha Sharma", "title": "Senior Software Engineer"},
    "topics": [{"title": "Polymorphism", "subject": "Java", "sections": ["c2"], "questions": ["…"], "keyPoints": ["…"], "handsOn": false}],
    "curveball": {"topic": 2, "question": "…"},
    "problems": []
  },
  "state": {"phase": "topics", "topic": 1, "follow": 2, "curveballDone": false, "userQuestions": 0, "activeMs": 412000, "onBreak": false, "endedAt": null},
  "diary": [{"turn": 6, "note": "Used Redis for caching in the payments project"}],
  "resumeNote": "mj8a1b2c3d4e5",
  "sectionRefs": {"c2": "mj8a1b2c3d4e5-0003"},
  "coding": {"problem": "pair-with-target-sum", "startedAt": 1766300500000, "lastRun": {"...": "the short form of the last Run or Submit"},
             "items": {"pair-with-target-sum": {"startedMs": 120000, "endedMs": null, "runs": 3, "submits": 1, "last": {"...": "short run"}, "submit": {"...": "short run"}, "code": null}}},
  "handsOn": null,
  "sql": {"items": {"second-highest-salary": {"startedMs": 300000, "endedMs": null, "runs": 2, "submits": 1, "last": {"...": "short SQL run"}, "submit": {"...": "short SQL run"}, "query": null}}},
  "updatedAt": 1766300400000
}
```

### A From my notes interview: parts and points

Since 2026-12-28 (`NOTE-23`, `NOTE-24`, `INT-38`). `plan.by` is `"points"`, and every entry of `plan.topics` is one **part** of the notes, in the notes' order, so `state.topic`, a turn's `topic` and the scorecard piece `topic-<i>` mean the part. The other fields stay as above.

```json
{
  "settings": {"type": "notes", "untilDone": true, "...": "the rest of the copy"},
  "plan": {
    "by": "points",
    "interviewer": {"name": "Neha Sharma", "title": "Senior Software Engineer"},
    "topics": [
      {"title": "Collections › HashMap (1/2)", "subject": "Java", "topic": "HashMap", "kind": "talk", "handsOn": false,
       "sections": ["c7"], "range": [0, 2610], "words": 430, "questions": [], "keyPoints": [],
       "points": [{"id": "p1", "text": "Keys go to buckets by their hash"}, {"id": "p2", "text": "The table doubles when the load factor 0.75 is passed"}]},
      {"title": "Collections › HashMap (2/2)", "subject": "Java", "topic": "HashMap", "kind": "talk", "handsOn": true,
       "sections": ["c7"], "range": [2610, 4980], "words": 395, "questions": [], "keyPoints": [], "points": null}
    ]
  },
  "state": {"phase": "topics", "topic": 0, "follow": 1, "point": "p2", "breakFromMs": 2700000,
            "points": {"0": {"p1": {"state": "covered", "turn": 5}}}, "...": "the rest as above"}
}
```

- `title` is the section's title, with "(1/2)" when it was cut. `topic` is the topic the parts of one subject matter share: the scorecard and Progress use it (`SCORE-28`). When a topic has a hands-on task or an SQL question, only its last part has `handsOn: true` or `kind: "sql"`.
- `range` is the part's start and end in the section's text, in characters (the end is not included). It is saved, not worked out again, so a later version that cuts differently still continues this interview. A weak topic that no note covers has `sections: []` and `range: null` (`SETUP-16`).
- `points` is `null` until the part starts. Then it never changes. Ids are `p1`, `p2`… inside the part. `words` gives the count of points expected before that (`INT-39`).
- `state.point` is the point being asked, and `state.follow` counts the follow-ups on it. While a hands-on task or a query is worked on, `point` is `null` and `follow` counts the questions on the task. `state.points` has, per part index, only the finished points: `state` is `covered` (explained well) or `missed` (skipped, not known, or the follow-ups used up), and `turn` is the user turn that finished it. A point not listed is open. A missed point becomes `covered` when a later answer in the same part explains it well. "Covered N of M" counts both kinds.
- `state.breakFromMs` is the used time (`activeMs`) of the last break or break offer, 0 at the start; the next offer comes 45 minutes later (`INT-31`).
- **Older interviews:** all these fields are optional on read, so the data version stays 2 and nothing is migrated (`REL-07`). An ongoing From my notes interview without `plan.by` was started under the earlier rules and finishes under them (topics, planned questions, its own `mins` or `untilDone`). Old scorecards are not changed.

### The rest of the ongoing interview

In a Coding round (`CODE-01`) `plan.problems` holds a copy of each problem from the bank without its `tests` and `scale` (the page reads them again by id from `GET /api/problems/{id}`), each with a `key` (`p1`, `p2`…) that the plan's coding topics name in `problem`. `coding.problem` is the id on screen; `items` has one entry per problem started: the time used when it started and ended (`startedMs`, `endedMs`, the interview's time in ms), the number of Runs and Submits, `last` and `submit` as the short form of a run (compile errors, sample and hidden counts `[passed, total]`, the sample tests with input, expected and output, only the first failed hidden test with its input, and the complexity estimate), and `code` once the problem is left. The editor file holds the code of the problem on screen.

`handsOn` (`HANDS-01` to `HANDS-05`) is `null` until a hands-on task is made: `{"tasks": {"<plan topic index>": {"id": "h2", "kind": "hands_on", "topicIndex": 1, "title", "statement", "language": "java" | "text", "minutes", "examples": [{"input", "output"}], "starter", "checker", "tests": [{"id", "input", "expected", "hidden"}], "runnable": true, "reference": {"code", "explanation"}}}, "items": {"h2": {"startedMs", "endedMs", "runs", "submits", "last", "submit", "code", "timeUp"}}}`. The task is made when its topic first allows the `problem` move; the reference solution has been run on the tests and the tests it failed are gone (`HANDS-04`); a task that cannot be run (`language: "text"`, or fewer than two tests left) has `tests: []` and `runnable: false`. In a System design round (`SD-01` to `SD-05`) a plan topic with `kind: "design"` holds `design: {"kind": "lld" | "hld", "statement", "facts": [...], "change", "concurrency", "deepDive": [...]}`, and `state` holds `designStep` (1–5, low-level design) and `designChange` (the change was brought); the notes box text is `editor.designNotes`.

An SQL query problem (`SQL-01`) works the same way: a plan topic with `"kind": "sql"` names its problem in `sql` (`q1`, `q2`…), and `plan.sqlProblems` holds the copies without their `datasets`. The screen shows the problem and the editor from the moment the interviewer gives it (the `problem` move) until the topic is over. `sql.items` has one entry per problem given, like `coding.items`; `last` and `submit` are the short form of an SQL run: `{mode, at, sets: [{id, hidden, covers, status, error, yours, expected, diff, differs}], sample: [passed, total], hidden: [passed, total], failedOn: ["ties"], firstHidden}`; hidden data sets keep no tables. The query is in the editor file's `query`.

The server reads only `id` and `status` (`planning`, `live`, `paused`, `reporting`). `state.endedAt` is set when the interview ends (status `reporting`) and becomes the scorecard's `at`, so building it again later keeps the day.

`interview/turns/<n>.json`, one per turn (`INT-15`, `INT-08`):

```json
{"v": 2, "n": 1, "interview": "mj9x2k4qa7f3e", "who": "me", "text": "…", "via": "voice", "isCode": false,
 "seconds": 42, "words": 61, "pauseBefore": 3.4, "pauseInside": 5.1, "longPauses": 2, "at": 1766300100000, "phase": "opening", "topic": -1,
 "judgement": {"score": null, "verdict": "n/a", "missed": "", "move": "probe_intro"}}
```

`pauseBefore`, `pauseInside` and `longPauses` are on spoken answers only (`SCORE-05`, added on 2026-12-23; meanings in [../api/02-interview.md](../api/02-interview.md#put-apiinterviewturnsn)). A turn saved before has none, and counts as an answer without pause figures. The mic's unsure pieces (`VOICE-06`) are not stored.

A spoken answer may also have `heard` (the mic's text before the user typed into it) and `recorded: true` (its recording `interview/recordings/<n>.webm` was saved), since 2026-12-28 (`ENG-07`, `SCORE-29`, [../api/02-interview.md](../api/02-interview.md#put-apiinterviewturnsn)); both are missing in older turns. Recordings are the only files in the data folder that are not JSON: they are written with the same safe write (temp file, then rename), carry no data version, and are moved, deleted and undone together with their interview or scorecard.

In From my notes an interviewer turn also has `point`, and `judgement` has `covers`: a list of point ids (`INT-38`, [../api/02-interview.md](../api/02-interview.md#put-apiinterviewturnsn)). Both are missing in older turns.

`interview/editor.json`: `{"v": 2, "interview": "…", "code": "…", "query": null, "designNotes": null, "at": …}` (`CODE-04`, `SQL-03`, `SD-03`).

`interview/parts/<key>.json`: `{"v": 2, "interview": "…", "key": "topic-0", "piece": {…}, "at": …}` (`AI-30`). Keys: `opening` ("Tell me about yourself"), `topic-<i>` (plan topic `i`; in From my notes, part `i`), `final` (overall, verdict, summary, English).

## Scorecard

`scorecards/<id>/scorecard.json`: the full account of a finished interview (`SCORE-*`). It is complete on its own: copies of the settings, problems and transcript are inside, and it never points to settings; it points to note sections only for "Open in notes", which then says when the section is gone (`DAILY-07`).

```json
{
  "v": 2,
  "id": "mj9x2k4qa7f3e",
  "at": 1766300000000,
  "minutes": 22,
  "settings": {"...": "a copy of the interview's settings"},
  "interviewer": {"name": "Neha Sharma", "title": "Senior Software Engineer"},
  "ai": [{"provider": "gemini", "model": "gemini-flash", "calls": 31}],
  "evaluation": {
    "overall": 6.4,
    "verdict": "Lean hire",
    "summary": "…",
    "strengths": ["…"],
    "improve": ["…"],
    "top3": ["…"],
    "nextSteps": ["…"],
    "communication": {"score": 7, "notes": "…", "habit": "answer_first",
                      "habits": [{"id": "answer_first", "count": 4, "of": 6, "examples": ["…"], "tip": "…", "phrase": "The short answer is…"}]},
    "topics": [{"title": "Polymorphism", "subject": "Java", "score": 7.5, "note": "…"}],
    "questions": [{
      "n": 0, "q": "Can you explain polymorphism with an example?", "gist": "…", "score": 3, "missed": ["run-time dispatch"], "wrong": [{"said": "…", "right": "…"}],
      "better": "…", "revise": "OOP › Polymorphism", "subject": "Java", "topic": "Polymorphism", "kind": "question",
      "sections": ["mj8a1b2c3d4e5-0003"], "missedPart": "…",
      "star": null, "curveball": false, "notesIssue": null, "keyPointsUsed": null, "rechecked": null,
      "explain": {"score": 2, "checks": {"answerFirst": false, "order": true, "example": false, "length": true, "close": false, "onQuestion": true},
                  "seconds": 95, "note": "The main point came at the end.", "fix": "Start with the answer: 'HashMap keeps entries in buckets…', then explain how.",
                  "better": {"parts": [{"label": "Answer", "text": "…"}, {"label": "Reason", "text": "…"}, {"label": "Example", "text": "…"}, {"label": "Close", "text": "…"}],
                             "changes": ["Moved the answer to the first line"]}},
      "english": [{"said": "Polymorphism is when one method is having many forms", "better": "Polymorphism is when one method has many forms", "why": "…", "pattern": "have_continuous"}]
    }],
    "redFlags": [{"question": 5, "kind": "blame", "said": "My manager never gave clear tasks", "instead": "…"}],
    "competencies": [{"id": "pressure", "state": "weak", "question": 6}, {"id": "teamwork", "state": "not_asked", "question": null}],
    "managerial": null,
    "learn": [{"kind": "question", "question": 0, "point": null, "yourExample": "…", "exampleWrong": "…", "explanation": "…", "example": "…", "model": "…"}],
    "pressure": null,
    "english": {
      "score": 5.5,
      "corrections": [{"said": "I am having 2 years of experience", "better": "I have 2 years of experience", "why": "…", "kind": "hindi_translation", "pattern": "have_continuous", "count": 3, "questions": [0, 4]}],
      "hindi": [{"said": "…", "english": "…"}],
      "hindiCount": 2,
      "patterns": [{"name": "present continuous for states", "count": 3, "examples": [{"said": "…", "better": "…"}], "tip": "…"}],
      "phrases": ["Let me think about that for a second."],
      "flow": {"wpm": 112, "fillers": "…", "halting": "…", "repeats": "…", "sentences": "…"}
    },
    "coding": [],
    "handsOn": [],
    "sql": [],
    "design": null,
    "yourQuestions": "Good question about the team's work: it shows interest."
  },
  "sinceLast": "Since last time: HashMap 3 → 6, filler words 12 → 7",
  "stats": {"answers": 9, "skipped": 1, "avgWords": 48, "avgSecs": 35, "fillers": 14, "fillersPerMin": 0.8, "top": [["basically", 5]],
            "voicePct": 80, "wpm": 112, "pauseBeforeSecs": 3.2, "pauseInsideSecs": 2.4, "longPauses": 5, "hedges": 4, "englishHelp": 2},
  "focus": {"points": ["…", "…"], "habit": "answer_first", "howItWent": "…"},
  "problems": [],
  "turns": [{"who": "ai", "text": "…"}, {"who": "me", "n": 1, "text": "…", "via": "voice", "recordedMs": 41200, "isCode": false, "judgement": {"…": "…"}}]
}
```

What each part is for:

| Field | Requirement |
| --- | --- |
| `overall`, `verdict`, `summary`, `strengths`, `improve`, `nextSteps` | `SCORE-01` |
| `top3` | "Top 3 things to work on" at the top (`SCORE-17`) |
| `topics` | `SCORE-02` |
| `questions` | `SCORE-03`; `wrong` (`SCORE-27`, since 2026-12-23, may be missing in older files): at most 5 `{"said": "what the user said, in short", "right": "the correct fact"}`, and `missed` then holds only the points not said; `star` (`SCORE-09`): `{"situation": true, "task": true, "action": false, "result": false, "learning": false, "shortSetup": true, "resultNumber": false, "ownPart": "clear" \| "only_we"}`, or `null` for a question that is not a story; `explain` (`SCORE-20`, `SCORE-21`): `score` 0–5, the five `checks` and `onQuestion`, `seconds` (the answer's time, or its words ÷ 130 × 60 for a typed answer), `fix`, and `better` ("Explain it better", `null` for most answers; a story's labels are Headline, Situation, Task, Action, Result, Learning), or `explain: null` for a skipped answer and "I don't know"; `explain.note` (`SCORE-26`, since 2026-12-23): one plain line on how it was explained; `english` (`SCORE-26`, `ENG-02`, since 2026-12-23): the English mistakes in that answer, `[{"said", "better", "why", "pattern"}]`, `pattern` an id of the fixed list or `""`; `curveball` (`SCORE-10`); `notesIssue` (`SCORE-14`): `{"notesSay", "correct", "since", "sure"}`; `keyPointsUsed` (`DAILY-12`, `DAILY-16`): `{"answer": "<myAnswerId>", "hit": 2, "of": 4, "parts": ["situation", "action"]}` (`parts` for a story only); `rechecked` (`SCORE-18`): `{"from", "score", "reason", "model", "at"}`; `sections` and `missedPart` ("Open in notes", `DAILY-07`); `kind`: `question`, `coding`, `sql`, `design`, `hands_on` |
| `communication` | `SCORE-04`; `habit` is one of the app's fixed habits (`DAILY-03`); `habits` (`SCORE-22`): at most 3, most repeated first, each with an `id` from the same fixed list (draft: `answer_first`, `example`, `short`, `summary`, `result_number`, `learning`, `own_part`, `on_question`, `think_aloud`, `ask_clarify`), `count` of `of` answers, 1–2 `examples` of the user's own words, a `tip` and a ready `phrase` |
| `redFlags` | `SCORE-23`: `[]` means "No red flags". `kind` (draft): `bad_mouthing`, `blame`, `fake_weakness`, `cliche`, `money_only`, `desperate`, `personal`, `no_research`, `mismatch` (`said` then holds both versions), `resume_mismatch`. `[]` also in rounds without HR questions |
| `competencies` | `SCORE-24`: every competency of the fixed list (draft: `ownership`, `teamwork`, `conflict`, `leadership`, `pressure`, `decisions`, `stakeholders`, `learning`, `failure`, `priorities`), `shown`, `weak` or `not_asked`, with the question it came from. `[]` in rounds without HR questions |
| `managerial` | `SCORE-24`, Managerial only: `{"reasons": "…", "numbers": "…"}`, whether decisions came with their reasons and trade-offs, and whether numbers were used; `null` in other rounds |
| `learn` | The Learn cards, built with the scorecard (`DAILY-07`): `kind` is `question` (a weak question) or `missed` (a missed point, in `point`); `yourExample` is the example the user gave, or `null` if none; `exampleWrong` says what was wrong with it, or `null`; `explanation` is the correct answer in simple words, `example` the correct example to say aloud, and `model` the 30-second answer. |
| `pressure` | `SCORE-10`: `{"question", "firstAnswerRight", "rightPoint", "behaviour": "calm" \| "stood_by" \| "changed_without_reason", "note"}` |
| `english` | `ENG-01` to `ENG-07`; `clarity` (since 2026-12-28, `ENG-07`, missing until the second listen is done, and never without the local engine and recordings): `{"words": [{"w", "heard"?, "q", "n", "start", "end", "why": "typed" | "differs" | "unsure", "times"}], "count", "at"}` (`start`, `end`: seconds in answer `n`'s recording; `times`: how many places in the interview had that word; its Progress entry gets `speaking.unclearWords`), at most 10 words, saved by `PUT /api/scorecards/{id}/clarity`; `corrections[].questions` (since 2026-12-23): the indexes of the questions each correction came from (`SCORE-26`); `patterns` stays as before and feeds Progress |
| `coding` | `SCORE-11`: per problem `{"problem", "title", "difficulty", "submitted", "code", "tests": {"sample": [2, 2], "hidden": [8, 10] or null before Submit}, "approach", "complexity": {"expected", "stated", "measured"}, "minutes": {"taken", "expected"}, "edgeCases", "quality", "explained", "reference": {"brute", "optimal", "explanation"}, "practiceLink"}` |
| `handsOn` | `SCORE-19`: per task `{"task", "topic", "tests", "minutes": {"given", "taken"}, "correct", "clean", "missed", "answers", "reference": {"code", "explanation"}, "score"}` |
| `sql` | `SCORE-13`: per problem `{"problem", "title", "difficulty", "submitted", "results": {"sample": [1, 1], "hidden": [4, 6] or null before Submit}, "failedOn": ["ties"], "approach", "clean", "minutes": {"taken", "expected"}, "answers", "query" (the final one), "reference": {"query", "explanation", "other"}, "practiceLink"}` |
| `design` | `SCORE-12`: `{"kind": "hld" \| "lld", "parts": [{"name", "score", "note"}], "outline"}` |
| `yourQuestions` | `SCORE-16` |
| `sinceLast` | A copy of the line as built, so an old scorecard shows the same later (`SCORE-15`); `sinceLastItems` holds its items, `[{"what": "topic" \| "overall" \| "english" \| "fillers", "label", "from", "to", "dir": "better" \| "worse" \| "same"}]`, so the screen can mark each one (`[]` on the first interview) |
| `stats` | `SCORE-05`, `ENG-04`, `PROG-07`, `PROG-08`, `DAILY-13`. Pauses (spoken answers only, measured since 2026-12-23): `pauseBeforeSecs` and `pauseInsideSecs` are the averages of the turns' `pauseBefore` and `pauseInside`, `longPauses` the number of long pauses in all answers; `null` (or missing) when no answer was spoken |
| `focus` | `DAILY-03` |
| `problems` | Copies of the coding, SQL and hands-on problems used, so the scorecard does not change when the bank changes ([../product/10-data.md](../product/10-data.md#problem-bank)) |
| `turns` | `SCORE-08`. Since 2026-12-28 an answer keeps its interview turn number `n` (the name of its recording, `recordings/<n>.webm`), and a recorded spoken answer keeps `recordedMs`, the length of its recording (`SCORE-29`), and `heard`, what the mic wrote when the user typed into it (`ENG-07`); all are missing in older scorecards. If the scorecard grows very big, old turns' text may be shortened; scores and "what was missed" are never removed ([../product/10-data.md](../product/10-data.md#rules)). |

A scorecard saved before 2026-12-23 has no `questions[].english`, no `explain.note`, no `corrections[].questions` and no `longPauses`; the page shows it without them ([../api/03-scorecards.md](../api/03-scorecards.md#post-apiscorecards)). Scorecard files are not converted for version 2 (only their `"v"` changes).

`scorecards/<id>/summary.json`, made by the server from the scorecard ([../api/03-scorecards.md](../api/03-scorecards.md#the-scorecard-summary)):

```json
{"v": 2, "id": "mj9x2k4qa7f3e", "at": 1766300000000, "minutes": 22, "type": "industry", "role": "Java Developer", "round": "technical",
 "exp": "fresher", "verdict": "Lean hire", "overall": 6.4, "english": 5.5, "fix": {"done": 1, "total": 2}}
```

`scorecards/<id>/fix.json`, the Fix my mistakes progress (`DAILY-06` to `DAILY-09`): the body of `PUT /api/scorecards/{id}/fix` with `"v": 2`.

## Progress entry

`progress/<scorecardId>.json`, made by the server when a scorecard is saved, changed by Recheck, removed with the scorecard (`PROG-*`). The shape is one entry of `GET /api/progress` ([../api/05-progress.md](../api/05-progress.md#get-apiprogress)), with `"v": 2`, including `communication`, `habits` (only `id`, `count` and `of`) and `competencies` (only `shown` and `weak`; entries made before 2026-12-21 have neither and read as `[]`), except that each question keeps the topic's **name** and **subject** as written in the scorecard, next to the topic id it was matched to:

```json
{"n": 0, "topic": "mjd1e2f3a4b5c", "topicName": "Polymorphism", "subject": "Java", "score": 3, "kind": "question"}
```

## Topic

`topics/<topicId>.json` (`PROG-02`, `PROG-03`):

```json
{"v": 2, "id": "mjd1e2f3a4b5c", "name": "HashMap internals", "subject": "Java", "sections": [], "mergedInto": null, "createdAt": 1766300000000}
```

## Revision item

`revision/<itemId>.json` (`DAILY-10`, `DAILY-15`): the item in [../api/04-daily-practice.md](../api/04-daily-practice.md#the-revision-item), with `"v": 2`. An item saved without `story` is read as `"story": false`, so no migration is needed. Only questions: English left the revision on 2026-12-21 and became English patterns. The tries live inside the item; an item has a few dozen tries at most.

## English pattern

`english/<patternId>.json` (`DAILY-17`): the pattern in [../api/04-daily-practice.md](../api/04-daily-practice.md#english-patterns-daily-17), with `"v": 2`: `id`, `label`, `rule`, `status` (`active` or `hidden`), `samples` (every sample, the latest first, at most 500, draft), `seen` (every check that counted it, at most 500, draft), `lastHitAt`, `firstAt`. `sampleCount`, `level`, `chart` and `lately` are worked out on every read and never stored. A sample is about 300 bytes, so even a pattern with 500 samples stays under about 200 KB, and a typical one under 20 KB.

The checks already counted are in `english-checks.json`, the last 2,000 (each check is one session part: a whole interview, one explain practice try or one Explain it again try):

```json
{"v": 2, "checks": [{"where": "interview", "ref": "mj9x2k4qa7f3e", "key": "", "at": 1766300000000, "answers": 9},
                    {"where": "practice", "ref": "2026-12-21", "key": "p0-t0", "at": 1766390000000, "answers": 1}]}
```

Oldest first. A check sent again is found here by `where`, `ref` and `key` and not counted twice; the sessions of `GET /api/english/patterns` (one per `where` and `ref`) are made from this list.

Version 1 (before 2026-12-23) was different: a pattern had `examples` (only the last 3, `said`, `better`, `where`, `at`), `cleanRun`, the status `learned`, and `seen` kept only the last 20; `english-checks.json` held only `"keys": ["practice/2026-12-21/p0-t0", …]`. How they are converted: [02-write-rules.md](02-write-rules.md#version-2-english-patterns-2026-12-23).

## Explain practice

`explain/<YYYY-MM-DD>.json` (`DAILY-18`): one day's explain practice in [../api/04-daily-practice.md](../api/04-daily-practice.md#explain-practice-daily-18), with `"v": 2`. A few KB a day.

## My answer

`my-answers/<answerId>.json` (`DAILY-11`, `DAILY-12`, `DAILY-16`): the answer or story in [../api/04-daily-practice.md](../api/04-daily-practice.md#the-answer), with `"v": 2`. Stories live in the same folder with `kind: "story"`. An answer saved without the story fields is read as `storyKind: null`, `competencies: []`, `parts: null`, `followUps: []`, and a practice try without `partsHit` as `[]`, so no migration is needed.

## Activity day

`activity/<YYYY-MM-DD>.json`, updated when a scorecard is saved, when Fix my mistakes moves on, when a revision try is recorded, and when an explain practice try is checked (`DAILY-14`):

```json
{"v": 2, "day": "2026-12-21", "interviews": ["mj9x2k4qa7f3e"], "ended": ["mj9x2k4qa7f4f"], "fix": ["mj9x2k4qa7f3e"], "revision": 8, "explain": true}
```

`ended` (optional, added on 2026-12-23): ids of interviews ended without a scorecard (`INT-37`). The day counts as practised, but the calendar does not count them as interviews. A file without it reads as an empty list.

`study` (optional, added on 2026-12-26): the study minutes of each study timer run on that day, `{"<runId>": 95}`, written by `PUT /api/study/days/{date}`, which keeps the larger number per run (`STUDY-15`). The day counts as practised when they add up to at least 30. A file without it reads as `{}`.

Ids instead of counts make saving the same scorecard again harmless.

## Study timer

`study/setup.json`, `study/run.json` and `study/plans/<planId>.json` (`STUDY-*`): the setup, the running timer and a saved plan (`{"id", "name", "plan", "savedAt"}`) in the shapes of [../api/15-study.md](../api/15-study.md), each with `"v": 2`. A few KB each. `run.json` is written at each block change, Pause, Skip or break, never every second; Reset removes it. A deleted saved plan goes to the trash for Undo (`REL-06`).

## AI usage

`ai-usage/<account>.json` (`AI-17`, `AI-32`). Written after every AI call, so it stays small: only the last 14 days are kept.

```json
{
  "v": 2,
  "account": "groq",
  "provider": "groq",
  "days": {"2026-12-21": {"requests": 12, "tokens": 30100, "estimatedTokens": 0}},
  "pausedUntil": null,
  "reported": {"at": 1766300000000, "requestsLimit": 1000, "requestsRemaining": 988, "tokensLimit": 100000, "tokensRemaining": 69900, "resetAt": 1766303000000},
  "userLimit": {"requestsPerDay": null, "tokensPerDay": null},
  "learned": {"2026-12-20": {"requests": 176, "tokens": 412000}, "2026-12-22": {"requests": 181, "tokens": 398500}}
}
```

`reported` is what the provider said in its last reply's headers; `userLimit` is what the user entered. Neither is secret. `learned` (`AI-41`, since 2026-12-24, may be missing) holds one sample per day on which the AI said its daily limit ran out: what was used that day by then. Only the last 7 days are kept.

## config.json

`$XDG_CONFIG_HOME/rehearse/config.json`, mode 600 in a folder of mode 700 (`SEC-05`). Not in the data folder, so it is not in a backup copy.

```json
{
  "v": 1,
  "providers": {
    "gemini": {"base": "", "models": {"fast": "", "main": "gemini-flash", "best": ""}, "key": "…"},
    "gemini.2": {"provider": "gemini", "models": {"fast": "", "main": "gemini-flash", "best": ""}, "key": "…",
                 "checked": {"gemini-flash": {"ok": true, "code": null, "at": 1766500000000}}},
    "my-together": {"base": "https://api.together.xyz/v1", "models": {"fast": "", "main": "some-model", "best": ""}, "key": "…"},
    "ollama": {"base": "http://127.0.0.1:11434/v1", "models": {"fast": "", "main": "qwen3:8b", "best": ""}}
  },
  "added": {"my-together": {"name": "Together"}},
  "chain": ["gemini", "groq", "ollama"],
  "tts": {"selected": "azure", "order": ["azure", "browser", "google", "sarvam"], "services": {"azure": {"key": "…", "region": "centralindia", "voice": "en-IN-NeerjaNeural", "checked": {"state": "ok", "code": null, "engine": "azure", "at": 1797847800000}}},
          "used": {"azure": {"2026-12": {"neural": 12400}}}},
  "stt": {"use": "deepgram", "services": {"deepgram": {"key": "…", "checked": {"state": "ok", "code": null, "at": 1797847800000}, "seconds": 5400, "creditGone": false}}}
}
```

`speech` (since 2026-12-28, `VOICE-17`): `{"placed": true}` once the local voice was put at the top of `tts.order` and `stt.use` was set to `local`, so it happens only once. `tts.order` may hold `local` and `stt.use` may be `local` (`VOICE-15`, `VOICE-16`); the local service has no key and no counts.

`stt` (since 2026-12-26, `VOICE-12`): the mic's choice (`chrome` when missing) and the Deepgram key, its last check, the seconds of audio sent since the key was saved (a new key sets 0) and `creditGone`. No audio and no words are ever stored.

`tts.services.sarvam.spent` (since 2026-12-24) counts the characters spoken with Sarvam AI's saved key (missing: the sum of `used.sarvam`; a new key sets 0), and `creditGone: true` marks a `402` reply until a check or a new key (`VOICE-07`).

`checked.engine` (since 2026-12-24) is the model the check spoke with (`bulbul:v3` for Sarvam AI, the service id for the others); a `failed` check with another or no `engine` reads as `not_checked`, so a model change is checked again.

This is today's shape from `server.py` with `chain`, `tts` and `v` added; a file without `v` is read as version 1. The keys in `providers` are account ids: a provider's first account has its id, an added account (`AI-36`) is `<provider>.<n>` with a `provider` field naming its provider, `checked` keeps the last test result per model (`AI-38`; a `needs_plan` result, since 2026-12-24, also keeps the provider's `message`, at most 300 characters), and the user's own AIs (`AI-37`) are listed in `added` (id → name) with their address in their `providers` entry. `server.py` ignores the entries it does not know.

## Trash entry

`trash/<undoId>/manifest.json` plus the moved files (`REL-06`). Paths in the manifest are relative to `data/`:

```json
{"v": 2, "undo": "mjf1a2b3c4d5e", "at": 1766300000000, "kind": "note", "id": "mj9x2k4qa7f3e",
 "moves": ["library/mj9x2k4qa7f3e", "coverage/mj9x2k4qa7f3e.json"],
 "restore": ["revision/mj9x2k4qa7f3e-q4.json"]}
```

`moves` were renamed to `trash/<undoId>/files/<path>` and are put back by renaming; `restore` lists files that were changed in place (such as a revision item set to `removed`), whose copy from before the change is in `trash/<undoId>/before/<path>`.

## Problem bank

Not user data: it comes with the app (`CODE-11`, `SQL-06`), in `problems/coding/<id>.json` and `problems/sql/<id>.json` in the project, and under `app/problems/` after install. Every text is in our own words (`CODE-12`).

```json
{
  "v": 1,
  "id": "pair-with-target-sum",
  "kind": "coding",
  "title": "Pair with a target sum",
  "difficulty": "easy",
  "topics": ["arrays", "hashing"],
  "exp": ["fresher", "1-3"],
  "statement": "…",
  "inputFormat": "…",
  "outputFormat": "…",
  "constraints": ["2 ≤ n ≤ 100000"],
  "examples": [{"input": "…", "output": "…", "explain": "…"}],
  "starter": "import java.util.*;\npublic class Main { … }",
  "tests": [{"id": "s1", "input": "…", "expected": "…", "hidden": false}],
  "checker": "tokens",
  "scale": {"generator": "public class Gen { … }", "sizes": [1000, 10000, 100000]},
  "complexity": {"optimal": {"time": "O(n)", "space": "O(n)"}, "brute": {"time": "O(n²)", "space": "O(1)"}},
  "solveMinutes": 20,
  "reference": {"brute": "…", "optimal": "…", "explanation": "…"},
  "mistakes": ["…"],
  "edgeCases": ["…"],
  "followUp": "…",
  "practiceLink": "https://…"
}
```

An SQL problem has `"kind": "sql"` and, instead of `inputFormat`, `constraints`, `starter`, `tests`, `checker`, `scale` and `complexity`: `"schema"` (the `CREATE TABLE` statements), `"tables"` (for the screen, `SQL-02`: `[{"name", "columns": [{"name", "type", "key"?}], "rows": [[…]]}]` with the sample rows), `"datasets": [{"id", "sql", "hidden", "covers": ["nulls", "ties", "duplicates", "empty"]}]`, `"examples": [{"dataset", "columns", "rows", "explain"}]` (the expected result on a sample data set), `"ordered"`, `"check"` (a `SELECT` or `null`), and `"reference": {"query", "other", "explanation"}` (two different correct queries) ([../api/11-sql.md](../api/11-sql.md)). Example: `problems/sql/second-highest-salary.json`. The bank test runs both reference queries on every data set and checks they give the same result (`SQL-06`).

## server.json

`$XDG_DATA_HOME/rehearse/server.json`: `{"port": 41917, "pid": 12345}` (`APP-02`). Not data, no version. The server writes it (temp file, then rename, mode 600) once it listens, and removes it as it stops, but only while it still holds its own pid. The launcher trusts it only when `/health` on that port answers `{"app": "rehearse"}`. `server.py` uses the same file, so the two servers can replace each other.

## Old store files

`data/meta/`, `data/notes/`, `data/chunks/`, `data/reports/`, `data/rindex/`: today's generic store. Their shapes and how they turn into the items above are in [03-legacy-store.md](03-legacy-store.md).
