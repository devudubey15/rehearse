# Rehearse: product document (PRD)

This document says **what to build**: what the app is for, who it is for, and everything it should do. It does not describe how today's code is written.

- **Status:** Product requirements are complete. Draft decisions are marked in the relevant requirement documents.
- **Last updated:** 2026-12-21 (how well you explain, and HR and Managerial depth: `SCORE-20` to `SCORE-24`, `DAILY-16`, `INT-36`, `PROG-11`)

## How the project will be built

| Phase | What gets decided | Where it is written | Status |
| --- | --- | --- | --- |
| 1. Product | What to build and what it must do | `docs/product/` (this) |  Ready |
| 2. API design | The endpoints between frontend and backend, with requests, replies and errors | `docs/api/` | Next |
| 3. Data design | The layout of the data folder: which file goes where, under what name, and what is inside. No database server (decided 2026-12-20) | `docs/database/` | Later |
| 4. Build | The Java backend, connecting the frontend to the new API, tests | code | Later |

Each phase's output is the next phase's input:

- Every API endpoint will be tied to a requirement in this document, such as `NOTE-03`. An endpoint that does not serve a requirement will not be built.
- The data design starts from [10-data.md](10-data.md). It says what the app must remember, without naming any technology.

Steps 1 and 2 of the Java backend (server, security) are done. Every design will use them, so they were not wasted.

## How to read the requirements

Every requirement has an ID, such as `INT-04`. Designs and code refer to it by this ID.

**Priority:**

| Priority | Meaning |
| --- | --- |
| P0 | Required in the first release. Without it the app does not do its job. |
| P1 | Should be in the first release, but the app is still useful without it. |
| P2 | Later ideas. They are kept in [11-roadmap.md](11-roadmap.md), and you decide on them. |

**"Today" column:**  means today's app has it. — means it does not.

## Files

| File | What it is |
| --- | --- |
| [01-overview.md](01-overview.md) | Problem, user, goals, what not to build, how success is measured |
| [02-user-journeys.md](02-user-journeys.md) | How the user uses the app from start to finish |
| [03-notes.md](03-notes.md) | The notes library: adding, reading, splitting and choosing notes |
| [04-interview-setup.md](04-interview-setup.md) | Interview settings |
| [05-live-interview.md](05-live-interview.md) | What the interviewer and the app do during the interview, and the special rounds: Coding, System design and SQL queries |
| [06-scorecard-and-history.md](06-scorecard-and-history.md) | Scorecard, past interviews, progress on the Home screen (weak and strong topics), English feedback |
| [07-ai.md](07-ai.md) | AI providers, models, speed, errors |
| [08-app-and-platform.md](08-app-and-platform.md) | How the app opens, screens, the local server |
| [09-quality.md](09-quality.md) | Privacy, security, reliability, speed (non-functional requirements) |
| [10-data.md](10-data.md) | Everything the app must remember (the input to the data design) |
| [11-roadmap.md](11-roadmap.md) | Release plan and later ideas (P2) |
| [13-daily-practice.md](13-daily-practice.md) | Daily practice: the Home screen, fixing mistakes, revision list and session, explain practice and English patterns, My answers |
| [14-study-timer.md](14-study-timer.md) | The study session timer: the Study tab, the day's plan, the timer, its bells, and study days on Home |
