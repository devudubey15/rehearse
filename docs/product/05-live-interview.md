# Live interview

This is the heart of the app. The interviewer should feel like a real person: it listens, catches your words, and builds the next question from them.

## Interview phases

```
plan  →  opening  →  topics (1…N)  →  questions  →  done  →  scorecard
```

| Phase | What happens |
| --- | --- |
| plan | The AI quietly makes the plan. The user sees something like "Preparing your interview…". |
| opening | The interviewer introduces themselves. If "Tell me about yourself" is on, the user introduces themselves, and the interviewer may ask one follow-up on it. |
| topics | The plan's topics, one by one. Each topic has an opening question, then follow-ups or challenges. In From my notes: the parts of the notes, one by one, and in each part its points (`INT-38`). |
| questions | "Do you have any questions for me?" Answers to at most 2 of the user's questions. |
| done | The interviewer says thank you. The app starts building the scorecard. |

## Interviewer moves

On each turn the interviewer chooses a "move". The app decides which moves are allowed at that moment (from the phase, the time and the follow-up count). The AI chooses only among them.

| Move | Meaning |
| --- | --- |
| intro | Greet, give their name and role, and ask the user to introduce themselves |
| probe_intro | One question on something specific in the user's introduction |
| followup | A deeper question on the same topic, from the user's own words |
| challenge | Challenge a wrong or shaky point in a neutral way, so the user corrects it themselves |
| repeat | The last question again in the same words, when the user asks for it by speaking or writing. The Repeat button (`INT-12`) works without AI. |
| rephrase | The last question in easier English, same meaning, no hint (`INT-33`) |
| clarify | A short answer to the user's clarifying question ("Do you mean X or Y?"), without giving the right answer. Then the same question. |
| curveball | A pressure or unexpected question from the plan (Tough interviewer only) |
| problem | Give a Coding or System design problem, a query question in an SQL topic (`SQL-01`), or a hands-on task on a notes topic (`HANDS-01`) |
| next_point | From my notes only: the first question on the next point of the same part that is not covered yet (`INT-38`) |
| next_topic | The opening question of the next topic. In From my notes: the first question on the next part. |
| wrap_up | Questions are over. "Do you have any questions for me?" |
| answer_question | A short, realistic answer to the user's question |
| end | Thank you and goodbye |

## Requirements

### Interviewer behaviour

| ID | Requirement | Priority | Today |
| --- | --- | --- | --- |
| INT-01 | At the start the AI makes a private plan (with big notes, topics from titles only, and each topic's questions when that topic starts, `NOTE-17`): the interviewer's name and title, the topics (the count comes from the length, and where they come from depends on the interview type: [04-interview-setup.md](04-interview-setup.md)), 3–5 questions per topic, 3–6 key points per topic (used to judge answers), and the relevant note sections for each topic. The user never sees the plan. In From my notes (since 2026-12-28) the plan has no questions and no fixed count: it has the parts of the text in the notes' order (`NOTE-23`), each with its subject and topic, and each part's points are added when the part starts (`NOTE-24`, `INT-38`). | P0 |  |
| INT-02 | **One question at a time, but a question can be hard.** Each turn asks only one thing: not two or three separate questions together. A question can be direct (1–3 short sentences), or scenario-based: first a short situation (such as "Suppose your API is slow in production and…"), then one clear question on it. Difficulty rises with experience and as the interview goes on. Text that can be spoken: no lists, markdown or code blocks. The question stays on screen while you answer, so you do not have to remember a long scenario. | P0 |  |
| INT-03 | On each turn the interviewer chooses a move from the table above. The app decides the allowed moves. | P0 |  |
| INT-04 | Counter-questions are built from the user's own words. A wrong point is not corrected directly; it gets a neutral challenge. A vague or textbook answer gets an example or a question one level deeper. A right and complete answer makes it harder: an edge case, a failure, scale, a trade-off, or use in a project. | P0 |  |
| INT-05 | **The interviewer does not teach:** even if an answer is wrong or the user says "I don't know", the interviewer does not give the right answer at that moment. It moves on or gives a neutral challenge. If the user asks for the right answer, it says "we can discuss it at the end". The right (better) answer comes at the end, in the scorecard (`SCORE-03`). The interviewer never gives wrong information. Practice mode is the exception to this rule (`INT-17`). | P0 |  |
| INT-06 | **No hints:** as in a real interview, the interviewer gives no hints. If the user does not know, it politely moves on ("No problem, let's move on."). | P0 | — |
| INT-07 | Keeping time: when a topic has used ~1.6 times its share of the time, or the follow-up limit is reached, the next topic. When the total time is up, wrap-up. From my notes keeps no time (`SETUP-14`): it moves on when a point is finished, and wrap-up comes when every point is (`INT-38`). | P0 |  |
| INT-08 | Each answer is judged quietly: score 0–5, verdict (correct, partial, wrong, no_answer), and what was missed (up to 15 words). The scorecard is built from this. | P0 |  |
| INT-22 | In a notes interview the interviewer does not go outside the topics of the notes. Follow-ups can go deep, and common questions on the topic that are not written in the notes directly can come too, but the topic stays the same. How to ask the questions is decided by the interviewer, not the notes (`INT-30`). The notes are only the base: if the user's answer differs from the notes but is right, the interviewer does not treat it as wrong (`SCORE-14`). | P0 |  |
| INT-23 | In an Industry interview the topics and questions are the ones the industry really asks for this role, experience and round. The mix of questions is like a real interview: "what is it", the difference between two things, how it works inside, a production scenario, a trade-off, and "have you used it in a project?". | P0 |  |
| INT-24 | **Clarifying question:** if the user asks what the question means ("Do you mean X or Y?"), the interviewer gives a short answer without hinting at the right answer, and the same question continues. This does not count as a mistake, a skip or an answer. | P1 | — |
| INT-25 | **Remembering what was said:** sometimes, in a new topic, the interviewer links to something the user said earlier ("Earlier you mentioned Redis…"). Not on every turn, only when it is really useful. | P1 | — |
| INT-26 | **Long answer, only a sign:** the interviewer never cuts in, and the mic is not turned off. The user gets the full time to explain an answer. If one answer runs longer than ~2 minutes, only a light sign shows on screen (such as "2 min on this answer"). (The time is a draft for now.) | P1 | — |
| INT-27 | **Silence, only a sign (voice):** if the user says nothing for ~20 seconds after a question, a light sign shows on screen, and the interviewer says "Take your time." at most once. Nothing more. This is a fixed line, not an AI call. It does not count as a skip. (The time is a draft for now.) | P1 | — |
| INT-28 | **Curveball:** a Tough interviewer asks at most one pressure question per interview. For example, "I don't think that's right, convince me" even after a right answer, or "Why should we not hire you?". It is fixed in the plan beforehand. The scorecard shows how the user answered under pressure (`SCORE-10`). | P1 | — |
| INT-29 | **Real HR topics:** HR and Mixed rounds also have the practical questions common in India: notice period, current and expected CTC, relocation or shifts, why you are changing jobs, a career gap. By experience: a fresher is not asked about CTC and notice period, but about relocation, a bond or plans for higher studies. | P1 | — |
| INT-30 | **The interviewer's own questions:** the notes decide only **what** to ask (topic and depth). **How** to ask is decided by the interviewer, like a real interviewer: a scenario, "why", the difference between two things, a production situation, "when have you used it?". Questions are not made by reading lines of the notes, and the notes' text does not appear word for word in a question. In both interview types. | P0 | — |
| INT-36 | **Probing a story (HR and Managerial):** in HR, Managerial and the HR part of Mixed, when a story misses a part, the interviewer asks about that part, as a real panel does: no Action of the user's own → "What exactly did you do there?"; no Result → "What was the result? Any numbers?"; no Learning → "Looking back, what would you do differently?"; only "we" → "What was your own part in that?". In Managerial, also about decisions: "Why that option and not the other?", "How did you tell your manager?", "What if the deadline was cut in half?". At most one such follow-up per answer. It is the turn's follow-up (`INT-04`), so it costs no extra AI call, and it never gives the answer (`INT-05`, `INT-06`). | P1 | — |
| INT-38 | **Points, not a set of questions (From my notes):** the interview covers the points of each part (`NOTE-24`), and there is no fixed number of questions. (1) The interviewer asks on the first point not covered yet, in its own words (`INT-30`), one question at a time (`INT-02`). (2) It keeps asking on that point, with follow-ups and challenges built from the user's words (`INT-04`), until the user has explained it well, or 3 follow-ups were asked (draft, the same in every style). (3) With each judgement (`INT-08`) the AI also names the points of this part that the answer explained well. Such a point counts as **covered** even when the question was about another one, and it is not asked again. The app accepts this only for an answer scored 3 or more (draft). (4) A point the user could not explain (skipped, "I don't know", or 3 follow-ups used up) is **finished but missed**: the interviewer moves on without giving the answer (`INT-05`, `INT-06`), it counts as done, and the scorecard shows what was missed (draft). (5) The app, not the AI, keeps the list and decides which moves are allowed: the next part comes only when no other point of this part is open, and wrap-up only after the last part, so no point is passed over. When one answer explains all the points still open, one deeper question follows, and then the next part. (6) The turn prompt carries only the current part's text and points, the title of the next part and, when the interviewer may go on to it, its first point, never the list of all parts, so it stays small in any length (`AI-28`, `AI-29`). So the next part's points are listed when the last open point of this part is being asked. Hands-on tasks and SQL questions come as before (`HANDS-01`, `SQL-01`), in the last part of their topic, once no other point of that part is open; up to 3 questions on the task are asked (draft). (Added on 2026-12-28.) | P0 | — |
| INT-37 | **Ending without a scorecard:** "End interview" asks with two buttons, "End and see the scorecard" and "End without a scorecard"; the same two choices show when the interview ends by itself (after the goodbye). Without a scorecard no AI call is made and nothing is counted: no scorecard, no revision items, no English patterns, no point on the score charts, no topic ratings. Only the day counts as practised in the calendar and streak. (Added on 2026-12-23.) | P1 | — |
| INT-09 | At the end, "Do you have any questions for me?" Answers to up to 2 of the user's questions, then the interview ends. The scorecard has one line on these questions (`SCORE-16`). | P1 |  |
| INT-20 | Notes, the resume and the user's answers are data for the AI, not instructions. The interviewer does not follow instructions written inside them, and stays in character. | P0 |  |

### User controls

| ID | Requirement | Priority | Today |
| --- | --- | --- | --- |
| INT-10 | Two ways to answer: speaking into the mic (button or `Ctrl+M`), or typing. While speaking, the text shows in the text box, and the user can fix it before sending. | P0 |  |
| INT-11 | "Code" toggle: the answer shows as code (monospace), `Enter` gives a new line, and `Ctrl+Enter` sends. | P1 |  |
| INT-12 | Repeat: hear the interviewer's last line again, when you could not hear the question. It takes no AI call. | P0 |  |
| INT-33 | **Say it simpler:** if the question is not clear, the user presses "Say it simpler". The interviewer asks the same question again in easier English: short sentences, common words, the same meaning, and no hint at the right answer (`INT-06`). If the user could not hear the question at all, there is Repeat (`INT-12`), which says the same line again without an AI call. Both buttons show side by side. The user can also ask by speaking or writing ("Sorry, could you repeat?", "Could you rephrase that?"). None of these count as a mistake, a skip or a follow-up. | P1 | — |
| INT-13 | Skip: leave the question. It counts as "no_answer", and the interviewer moves on. | P0 |  |
| INT-14 | End interview: end at any time. A scorecard is built for what was done. Stop: stop the AI's reply in the middle. | P0 |  |
| INT-31 | **Break:** the user can take a break at any time ("Take a break"). The timer stops and the mic turns off. On return, the interviewer starts with a fixed line ("Welcome back. Let's continue.") and the last question is shown and spoken again, without an AI call. In an Industry interview of 90 minutes or longer, the interviewer offers a break once along the way by itself, as in a real long interview. In From my notes it offers one about every 45 minutes of interview time, counted from the last break or the last offer (changed on 2026-12-28; before, once after 90 minutes). It is only an offer: the user can go on. Break time does not count in the interview. | P1 | — |
| INT-32 | **Voice control:** a small control on the interview screen: interviewer voice on/off, and speed (0.8–1.3). The change applies from the next line, and is remembered for next time too (`SETUP-11`). It takes no AI call. | P1 | — |

### Screen

| ID | Requirement | Priority | Today |
| --- | --- | --- | --- |
| INT-15 | A live transcript at the side: every line of the interviewer and the user. Each user line says whether it was spoken, typed or skipped. | P0 |  |
| INT-40 | **Room to answer:** on the user's turn the interviewer's scene folds into a slim strip at the top (the same interviewer, the status and the timer), and the answer box sits right under the question and takes the free height, at least about 6 lines, so a long spoken answer stays in view. While the interviewer speaks or thinks, the full scene is back. The transcript stays at the side (`INT-15`). In Coding, SQL and hands-on the strip, the buttons and the tools stay compact all the time, so the problem keeps its height. In dark mode the room's wall is dark too. The layout changes at once; only the answer area fades in (`APP-16`). (Added on 2026-12-29, idea board 1A.) | P1 |  |
| INT-16 | Progress: "Introduction", "Topic 2 of 5" or "Wrapping up", and one dot per topic. | P0 |  |
| INT-39 | **Progress in From my notes:** instead of "Topic 2 of 5" the screen shows "Covered 18 of 52 points", with the title of the current part, and no dot per part (a long note has too many). The first number counts finished points, missed ones too (`INT-38`). The second is exact for the parts already started; the parts still to come are counted by their length, as in the estimate before the start (`SETUP-14`), because their points are listed only when they start, so this number can move a little when a new part starts (draft). (Added on 2026-12-28.) | P0 | — |
| INT-34 | **Timer:** the screen shows the time passed and the total time, such as "5:12 / 20:00". In From my notes (`SETUP-14`) only the time passed, and in Coding the time left (`CODE-09`). The timer stays stopped during: a break (`INT-31`); waiting for the AI's reply, that is, from sending the answer until the interviewer's first word arrives; waiting when every AI's limit has run out (`AI-31`); no internet (`AI-35`); the laptop sleeping (`INT-35`); "How do I say this in English?" (`DAILY-13`); and while the app is closed. Reason: a free AI sometimes takes 5–15 seconds for one reply, and that time does not belong to the interview. | P1 | — |
| INT-17 | With Practice mode on, short feedback in the transcript after each answer: score, what was missed, the single most useful English correction (`ENG-05`), and the single most useful explanation fix in one line (`SCORE-20`), such as "Result missing: say what changed, with a number." | P1 | — |
| INT-18 | The interviewer's reply shows and is spoken as it arrives (streaming). No waiting for the whole reply. | P0 |  |

### Trust

| ID | Requirement | Priority | Today |
| --- | --- | --- | --- |
| INT-19 | The interview is saved after every turn. If the window closes, the app crashes or the computer restarts, the same interview is there next time: continue it or discard it. | P0 |  |
| INT-21 | If the AI gives an error (limit, network, refusal), first move to a backup AI ([07-ai.md](07-ai.md#the-interview-never-stops-backup-ai)). Only if all fail, a clear message and "Try again". The interview and transcript are never lost. | P0 |  |
| INT-35 | **The laptop sleeps:** if the laptop sleeps during an interview (lid closed, or by itself), on waking the app treats it like a break (`INT-31`): the sleep time does not count in the interview (`INT-34`), the interviewer says "Welcome back. Let's continue." and the last question is shown and spoken again, without an AI call, and if the mic was on before, it gets ready again. If an AI call was left unfinished during sleep, it runs again (`AI-15`). | P1 | — |

## Special rounds

The requirements above apply to every round. Below are the ones that happen only in Coding and System design rounds, and two things that come inside a technical interview: the SQL query question (Industry Technical and Mixed rounds, and From my notes), and the hands-on task (From my notes only). Panel interviews and the full interview loop come later (`P2-12`, `P2-13`, [11-roadmap.md](11-roadmap.md)).

### Coding round

Like a real coding interview: the problem is on screen, you first explain your approach, then write the code, and the code runs against test cases on your own computer. The editor is simple, and the language is Java. Then the interviewer asks about the dry run, complexity and edge cases.

```
problem  →  clarify and approach  →  code + Run  →  Submit  →  dry run, complexity, edge cases  →  next problem or end
```

| ID | Requirement | Priority | Today |
| --- | --- | --- | --- |
| CODE-01 | **Problem:** in the plan the app picks a problem from the problem bank (`CODE-11`): by role and experience (the Coding round is an Industry interview, `SETUP-13`), leaving out recently done problems. Only if the bank has no problem on that topic does the AI make a new one. A problem has: title, statement, 1–2 examples, constraints, input and output format, and starter code in Java. The starter code already has the input-reading part written, so the user only writes the function. The problem stays on screen for the whole round. | P1 | — |
| CODE-02 | **Tests:** each problem comes with sample tests (shown to the user) and hidden tests: edge cases, and large inputs that catch code with the wrong complexity at the time limit. | P1 | — |
| CODE-03 | **Trustworthy tests:** the bank's problems have tests checked beforehand: their reference solution passes all tests (`CODE-11`). For a problem made by the AI, the AI also writes a reference solution. Before showing the problem, the app runs it on all tests in the sandbox. Any test where the reference's output does not match the expected one is removed. If too few tests remain, a new problem is made. The reference solution is not shown in the interview; it is shown in the scorecard (`SCORE-11`). | P1 | — |
| CODE-04 | **A simple Java editor:** not like VS Code. Just monospace text, line numbers, `Tab` to indent, and on `Enter` the same indent as the line above. No autocomplete, suggestions, red error lines or debugger, as in a real interview's online editor. No editor library, our own small code. The code is saved with the interview every few seconds, so it is not lost in a crash (`INT-19`). | P1 | — |
| CODE-05 | **Run and Submit:** "Run" runs the code on the sample tests. For each test it shows pass or fail, the input, the expected output, your output and the time. For a compile or runtime error it shows the error and the line number. "Submit" also runs the hidden tests: how many passed, and the input of the first failed test. Run can be used any number of times. Inside, the backend does in the background what you would do in a terminal: compile with `javac`, then run with `java`. It just happens inside the sandbox (`CODE-06`), and the result shows on the page. | P1 | — |
| CODE-06 | **Sandbox:** the user's code and the reference solution run only in the sandbox (`SEC-08`): no network, your files are not visible, and limits on time, memory and output. When a limit is broken, the code is stopped and a clear message shows, such as "Time limit exceeded". | P0 | — |
| CODE-07 | **Interviewer behaviour:** asks for the approach before the code (once, if the user starts coding straight away). Stays quiet while the user codes: gives a short answer only when the user speaks or asks. After Submit, asks about the dry run, time and space complexity, edge cases, and on a failed test questions like "What does your code return for…?". Never gives the solution or a fix (`INT-06`). On each turn the AI gets the current code and the last Run's result. | P1 | — |
| CODE-08 | **Language:** only Java in Release 1. Other languages later (`P2-16`). | P1 | — |
| CODE-09 | **Time:** the screen shows the time left in the round. When time is up, the interviewer stops politely ("Let's stop here"), and the code goes into the scorecard as it is. Each problem has an expected time (`CODE-11`). The scorecard shows how long you took and how long it should take. Silence is normal while coding, so the silence sign and "Take your time" (`INT-27`) do not appear. | P1 | — |
| CODE-10 | **Without a sandbox:** the coding round still works; only Run and Submit are off. The interviewer reads the code and asks questions, and the app says what to install to run code (`bubblewrap`). | P1 | — |
| CODE-11 | **Problem bank:** a list of problems comes with the project (open source, MIT). Each problem has: a title; difficulty (Easy, Medium, Hard); topics (arrays, hashing, two pointers, graphs, DP…); which experience it is for; statement, input and output format, constraints and examples; Java starter code; sample and hidden tests; expected time and space complexity, both optimal and brute force; expected solve time; a reference solution, both brute force and optimal; common mistakes and edge cases, which the interviewer uses for follow-ups; one follow-up variant; and a link to a similar problem for practice (LeetCode, Codeforces, CodeChef). Release 1 starts with about 25 problems, covering all main topics, from Easy to Hard, each one checked. More problems keep being added later (the count is a draft for now). | P1 | — |
| CODE-12 | **In our own words:** a problem's idea can come from sites like LeetCode, Codeforces and CodeChef, but the statement, examples and tests are written in our own words. Their text is not copied, and the app does not download or scrape anything from these sites. Only a link may be given. | P0 | — |
| CODE-13 | **Measuring complexity:** on Submit the app runs the code on growing input sizes (such as n = 1,000, 10,000, 100,000), measures the time each run, and from how the time grew estimates the complexity: O(n), O(n log n), O(n²)… The scorecard shows three things together: the expected complexity, what you said, and what was measured. This is an estimate, because Java's warm-up and the computer's speed make times vary a little. So the screen says "estimate". | P1 | — |

### System design round

You explain the design by speaking or typing, like a design interview over the phone. There is no drawing board (decided 2026-12-19). There are two kinds of design, by experience (`SD-01`), and each has its own order:

```
High-level design (3+ years):
requirements  →  scale estimate  →  high-level design  →  API and data  →  deep dive  →  trade-offs

Low-level design (under 3 years):
requirements  →  main entities  →  classes and their relations  →  interfaces and methods  →  walk through a flow  →  changes
```

| ID | Requirement | Priority | Today |
| --- | --- | --- | --- |
| SD-01 | **Problem by experience:** for 3+ years, high-level design, such as a URL shortener, a chat app, food delivery tracking or a rate limiter. For under 3 years, low-level design (classes and interfaces), such as a parking lot or a library system, which is common in Java interviews in India (order in `SD-05`). Then a small note on screen says that high-level design is usually asked of people with 3+ years. In From my notes the problem comes from the design topics in the notes. | P1 | — |
| SD-02 | **Requirements and scale (high-level design):** the problem is given a little incomplete on purpose. The user asks about requirements and scale (users, requests per second, data), and the interviewer answers with numbers already fixed in the plan, so the story stays the same through the interview. Asking about requirements is not a mistake but a good thing, and it counts in the scorecard. | P1 | — |
| SD-03 | **Design notes box:** a big text box on screen (monospace), where the user can write components, APIs, tables and flows, such as "Client → Load balancer → API → Redis → DB". In low-level design the outline of classes and interfaces is written in this box (`SD-05`). It goes to the AI on every turn, and is saved with the interview. | P1 | — |
| SD-04 | **Interviewer behaviour (high-level design):** asks "why" on each choice, and how it differs from the other option. Can change a requirement along the way ("Now traffic is 10x. What changes?"). Picks 1–2 parts for a deep dive: database, caching, queue or consistency. No single answer counts as the right one; explaining the trade-offs is what matters. The interviewer does not make the design itself, and gives no hints (`INT-06`). | P1 | — |
| SD-05 | **Order of low-level design:** with under 3 years of experience the interview follows this order: asking about requirements (what it must do, and what not), finding the main entities (in a parking lot: Vehicle, Spot, Ticket), classes, fields and their relations (inheritance or composition), interfaces and methods, then walking through one use case from start to end ("A car enters, parks and pays"). In the design notes box the user writes a Java-like outline, such as `class Ticket { Spot spot; Instant entry; }` or `interface PaymentMethod { void pay(Money amount); }`. This outline is not run, and there are no tests like in the Coding round. Scale and server questions (`SD-02`, `SD-04`) do not come up here. The interviewer asks: why this class, why inheritance and not composition, which design pattern (Strategy, Factory, Observer, Singleton) and why, and whether any SOLID principle is broken. Along the way it brings one change ("Now add EV charging spots") and sees how easily the design changes. There may also be one concurrency question ("Two cars try to take the last spot at the same time"). Naming a pattern is not required; using a pattern without need counts as a weakness. No hints (`INT-06`). | P1 | — |

### SQL query

When an SQL topic comes up in a Technical or Mixed round, the interviewer may ask for a query, as in a real interview: "Write a query to find the second highest salary". The tables are on screen, you write the query, and the query runs on a small database on your computer. The editor, sandbox and problem bank are the same as in the Coding round (added 2026-12-19).

```
problem and tables  →  approach  →  query + Run  →  Submit (hidden data)  →  questions on tricky cases and differences  →  next question
```

| ID | Requirement | Priority | Today |
| --- | --- | --- | --- |
| SQL-01 | **When it comes:** in Industry Technical and Mixed rounds when the role involves database work, and in From my notes when the notes have an SQL topic. At most one query problem per SQL topic (draft). The other questions are on concepts (indexes, the difference between joins, normalization). It comes from the problem bank (`SQL-06`), by experience: for a fresher, joins, GROUP BY and subqueries; for 3+ years, window functions and "Why is this query slow?". From my notes has no experience setting, so it picks by what the notes cover, at Fresher to 1–3 years (draft). If little time is left, the query question does not come. | P1 | — |
| SQL-02 | **Tables on screen:** each table shows with the problem: name, columns and their types, primary and foreign keys, and a few sample rows. It stays on screen for the whole question (`APP-11`). | P1 | — |
| SQL-03 | **SQL editor:** when the interviewer gives a query question, the screen changes by itself: the problem and tables on one side, the editor on the other, the result below (`APP-11`). The user does not have to search for or open anything. The editor is the same simple editor (`CODE-04`), for SQL: no autocomplete or suggestions. When the question is over, the screen goes back to the normal interview. The query is saved with the interview. | P1 | — |
| SQL-04 | **Run and Submit:** "Run" runs the query on the sample data and shows both your result and the expected result as tables. If the query has an error, the database's error shows as it is. "Submit" also runs the query on hidden data with tricky cases: NULLs, equal values (ties), duplicate rows, empty tables, and rows with no match. The result is compared with the reference query's result: row order counts only when the problem asks for an order, column names (aliases) do not count, and a difference like 50000 vs 50000.00 does not fail. Each run is on a fresh copy, so UPDATE, DELETE or CREATE can run too (as in "Delete the duplicate rows" questions), and nothing breaks. | P1 | — |
| SQL-05 | **Database:** a small database that comes with the app; nothing to install separately. MySQL-like syntax, because it is the most common in interviews in India (`LIMIT`, `IFNULL`, backticks). Draft: the H2 database in MySQL mode (to be confirmed during the build). If some MySQL function does not work, the error shows clearly, and the bank's problems are written so that such functions are not needed. The query runs in the sandbox (`SEC-08`), with a time limit (draft: 2 seconds), and at most 1,000 rows show in the result. Without a sandbox, Run and Submit are off, and the interviewer reads the query and asks questions (as in `CODE-10`). | P1 | — |
| SQL-06 | **SQL in the problem bank:** the same bank (`CODE-11`) also has SQL problems. Each problem has: a title; difficulty; topics (joins, self join, GROUP BY and HAVING, subqueries, window functions, NULL, dates); which experience it is for; tables (`CREATE TABLE`); sample and hidden data; a reference query and one other way; the expected result (made by running the reference query); common mistakes; one follow-up variant; and a practice link. In our own words (`CODE-12`). Release 1 starts with about 15 SQL problems, more later (draft). A problem made by the AI is used only if its reference query runs without error on all data. | P1 | — |
| SQL-07 | **Interviewer behaviour:** asks for the approach before the query ("Which tables do you need, and how will you join them?"). After Submit, asks about tricky cases: "What if two employees have the same highest salary?", "What about a department with no employees?". Asks about differences: INNER and LEFT JOIN, WHERE and HAVING, `COUNT(*)` and `COUNT(column)`, a subquery and a window function. For 3+ years: "Which index would help this query?". Never writes the query itself, and gives no hints (`INT-06`). On each turn the AI gets the current query and the last Run's result. Silence is normal while writing a query (as in `CODE-09`). | P1 | — |

### Hands-on task (notes interview)

In a From my notes interview, when an important topic of the notes is something that can be shown by doing it, such as Java Streams, exceptions, collections or multithreading, that topic gets a small hands-on task: "Using streams, group these employees by department and find the highest salary in each." Each task has its own timer, and the time is set by the size of the task. The editor, sandbox and screen are the same as in the Coding round (added 2026-12-20).

```
topic questions  →  task and timer  →  code + Run  →  Submit or time up  →  1–2 questions on the code  →  next topic
```

| ID | Requirement | Priority | Today |
| --- | --- | --- | --- |
| HANDS-01 | **When it comes:** only in From my notes (which has no round), when the setting is on (`SETUP-15`). Industry interviews have no hands-on tasks (decided 2026-12-22). While making the plan, the AI picks among the notes' topics those that are important (the notes say a lot about them, or interviews often ask about them) and suit hands-on work, meaning something can be shown by writing or running it: code, a query or a command. This is decided from the titles alone (`NOTE-17`). No task on theory-only topics. At most one task per topic, after a few questions on that topic. How many tasks: one on every topic that is important and suits hands-on work. (This was the rule for "Until all topics are done", which every From my notes interview is since 2026-12-28, `SETUP-14`; the counts by length are gone with the length. The user has not decided anything else about these tasks for the new interview.) The hands-on part of an SQL topic is its query problem (`SQL-01`), not a separate task. | P1 | — |
| HANDS-02 | **Task:** when the topic starts, the AI makes the task from that topic's sections, in its own words (`INT-30`): what to build, an example or input and output, Java starter code (where useful), and how much time there is. The task is small, 5–20 minutes (draft). The AI also writes a reference solution and a few tests with it. If the notes are about something other than Java (a Linux command, Git, Docker, Spring config), the task is about that too. The task, code and results are saved with the interview (`INT-19`). | P1 | — |
| HANDS-03 | **Timer:** each task has its own time, set by its size: such as making a custom exception 5 minutes, grouping with streams 10 minutes, a thread-safe counter 15 minutes (draft). A countdown timer shows above the task. When time is up, the interviewer stops politely ("Let's stop here"), and the code is checked as it is. The user can Submit earlier too. A task may take up to 20 minutes, because From my notes has no length (`SETUP-14`); the rule of at most ~1/3 of the interview length went with the length on 2026-12-28. Silence is normal while writing, so there is no silence sign and no "Take your time" (as in `CODE-09`). | P1 | — |
| HANDS-04 | **Running and checking:** a Java task runs in the Coding round's editor (`CODE-04`) and sandbox (`CODE-06`, `SEC-08`): Run on the sample tests, Submit on the rest. Trust in the AI's tests works as in `CODE-03`: the reference solution must pass all tests in the sandbox, otherwise that test is removed, and if too few tests remain, the task goes on without tests. What cannot be run (a command, config, another language) is only written, and the interviewer reads and checks it. The same applies without a sandbox (`CODE-10`). | P1 | — |
| HANDS-05 | **Interviewer behaviour:** stays quiet while the user writes; gives a short answer only when asked. After Submit or when time is up, 1–2 questions on the code: "Why did you use groupingBy here?", "What happens if the list is empty?". Never gives the solution or a hint (`INT-06`). On each turn the AI gets the current code and the last Run's result (as in `CODE-07`). | P1 | — |

## Rules

- Only one interview can run at a time.
- In Coding and System design there are problems instead of topics. How many is decided by the length ([04-interview-setup.md](04-interview-setup.md#rules)).
- `clarify`, `repeat` and `rephrase` do not count as follow-ups. A `curveball` counts as one follow-up.
- Time counts only while the interview is running on screen. Time while the app was closed is not added. Waiting for the AI's reply and breaks do not count either (`INT-34`).
- Every line the interviewer speaks also shows as text, so the interview works without sound too.
