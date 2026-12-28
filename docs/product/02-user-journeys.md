# User journeys

This file describes how the user uses the app from start to finish. Each step carries the ID of the requirement that covers it. The requirements are in the files that follow.

## J1. Opening the app for the first time

1. The user first runs `install.sh`. It says what still needs to be installed and adds "Rehearse" to the menu. Then the user opens "Rehearse" from the menu, and the app opens in its own window. (`APP-13`, `APP-01`, `APP-02`)
2. The first time, the app shows the **Prepare** screen and says that all it needs to start is one AI. In "AI settings" the user picks a provider and enters a key if needed. The app suggests a "Free setup": which free AI is the main one, which are backups, and where to get the keys. (`AI-01`, `AI-03`, `AI-10`, `AI-33`)
3. Adding a resume in the separate **Resume** section of the Prepare screen is optional but a good idea: an Industry interview builds a "Project deep-dive" topic from it, and HR and Managerial rounds need it. Notes are needed only for "From my notes". There is also "Try demo notes" to try it out. (`NOTE-08`, `NOTE-09`, `SETUP-13`)
4. As soon as an AI is set up, the user can start an Industry interview (the default) without notes. From the next time on, the app opens on the **Home** screen. (`APP-06`, `DAILY-01`)

## J2. Adding notes

Notes are needed only for a notes interview. An Industry interview works without notes (`SETUP-13`).

1. The user drops PDF, `.md` or `.txt` files, or pastes text and gives it a name. (`NOTE-01`, `NOTE-02`)
2. The app extracts the text and splits it into sections. This happens in the background, and the list shows the progress. (`NOTE-03`, `NOTE-05`)
3. If a PDF is scanned, the app asks whether to have the AI read it, and says how many AI calls it will take. (`NOTE-04`)
4. If a file among the notes looks like a resume ("resume" or "cv" in its name), the app asks whether to move it to the Resume section. (`NOTE-08`)
5. With checkboxes, the user chooses which notes this interview uses. (`NOTE-06`)
6. Later the user fixes the notes and adds the same file again. The app asks "Replace the old note?", and it remembers which parts are done. (`NOTE-20`)

## J3. Setting up an interview

1. The user picks one of the two cards at the top of Prepare: **From my notes** or **Industry interview**. Each card shows only its own settings. (`SETUP-13`)
2. In From my notes: what to ask about (topics from the ticked notes, weak topics, or both), and interviewer style. There is no length: the interview runs until the whole text is covered, and the app first shows an estimate of how long that will take. Hands-on tasks and Practice mode can be turned on. (`SETUP-04`, `SETUP-14` to `SETUP-16`, `SETUP-09`)
3. In an Industry interview: the resume, role, experience, round, interviewer style, length and company, and if they want, starting with "Tell me about yourself" and Practice mode. (`SETUP-01` to `SETUP-06`, `SETUP-08`, `SETUP-09`)
4. The user picks the interviewer's voice, and listens to the voice with "Hear the voice". (`SETUP-10`, `SETUP-11`)
5. All of this is remembered for next time. (`SETUP-12`)

## J4. Taking the interview

1. The user presses "Start interview". The AI makes a private plan: who the interviewer is, which topics, and which questions on each topic. In From my notes it has the parts of the text instead, and each part's points when it starts. (`INT-01`, `NOTE-23`, `NOTE-24`)
2. The interviewer introduces themselves and asks the first question: as text on screen, and out loud if voice is on. (`INT-02`, `INT-18`)
3. The user answers by speaking (mic, `Ctrl+M`) or typing. To write code, the user turns on "Code". (`INT-10`, `INT-11`)
4. Based on the answer, the interviewer picks a follow-up, a challenge or the next topic. It gives no hints, as in a real interview. Sometimes it links to something said earlier, and a Tough interviewer may also throw a curveball. (`INT-03` to `INT-06`, `INT-25`, `INT-28`)
5. If the question is unclear, the user asks a clarifying question. If the user stays silent for long or the answer runs long, the interviewer does not stop them: only a light sign appears on screen, and once during silence, "Take your time". (`INT-24`, `INT-26`, `INT-27`)
6. The user can hear the question again (Repeat), have it asked in easier English (Say it simpler), skip it (Skip), stop the AI's reply while it is being written (Stop), or end the interview at any time (End interview). In a long interview the user can take a break with "Take a break". (`INT-12` to `INT-14`, `INT-31`, `INT-33`)
7. Progress shows at the top ("Topic 2 of 3", or in From my notes "Covered 18 of 52 points"), and the full transcript at the side. (`INT-15`, `INT-16`, `INT-39`)
8. With Practice mode on, short feedback comes after each answer. (`INT-17`)
9. When time is up, or in From my notes when every point is covered, the interviewer asks: "Do you have any questions for me?" It answers the user's questions and ends the interview. (`INT-07`, `INT-09`, `INT-38`)

## J5. Viewing the scorecard

1. The app builds the scorecard. At the very top is the "Since last time" line, such as "HashMap 3 → 6". Then the overall score, the verdict, and an account of each topic and each question. (`SCORE-01` to `SCORE-05`, `SCORE-15`)
2. "Your English" first shows the 10 most useful corrections, and an English version of the parts spoken in Hindi. (`ENG-01`, `ENG-06`)
3. In a notes interview, if a mistake in the notes was found, it is written separately: "Your notes say X; the correct point is Y". (`SCORE-14`)
4. If the AI fails, "Try again" appears. The transcript is not lost. (`SCORE-06`)
5. The user can copy the report, or start working on the mistakes with "Fix my mistakes" (J13). (`SCORE-07`, `DAILY-06`)

## J6. Practising weak topics again

1. Pressing "Practise weak topics" on the scorecard opens Prepare in From my notes with "Weak topics" chosen and that interview's weak topics in it. (`HIST-04`, `SETUP-16`)
2. The user can remove a topic or add another weak one, then presses "Start interview · 3 weak topics". The interview asks only about them. (`SETUP-16`, `DAILY-02`)

## J7. Viewing past interviews

1. The **Reports** screen lists all past interviews: date, interview type, role, round, length, verdict and score. (`HIST-01`, `HIST-05`)
2. The user can open the scorecard of any interview, or delete it. Before deleting, "Are you sure?", and "Undo" for 10 seconds. (`HIST-02`, `HIST-03`, `REL-06`)

## J8. An interview that stopped in the middle

1. During an interview the window closed, or the computer shut down. (`INT-19`)
2. The next time the app opens, the user finds the same interview. They can continue it, or remove it with "Discard the interview". Before removing it, the app asks "Are you sure?". (`REL-06`)

## J9. Changing AI settings

1. In "AI settings" the user picks a provider, enters or changes the key, and changes the base URL (for Ollama or a custom server). (`AI-03`, `AI-05`)
2. With "Load model list" the user sees the provider's models and picks one model each for fast, main and best. (`AI-04`)
3. The user sets the order of backup AIs: the first is the main AI, the rest are backups, and Ollama is last. (`AI-12`, `AI-20`)
4. The user sees each provider's remaining limit for today and its reset time. (`AI-32`)

## J10. The AI stops during an interview

1. The main AI's limit runs out, or the network goes down.
2. The app asks the same question to the next AI on the list by itself. The user sees only a small note: "Now using Gemini". (`AI-13`, `AI-19`)
3. The interview continues from the same place, because the new AI also gets the plan, the diary and the last turns. The scorecard says which AIs were used. (`AI-14`, `AI-19`, `AI-28`)
4. If every AI's limit runs out, the app says when the first one opens again ("Gemini opens in 3 min"), stops the timer, and tries again by itself at that time. Until then the user can take a break. (`AI-31`, `INT-31`)

## J11. Viewing progress

1. The user opens **Home**. At the top, the Overall score, Speaking and Streak tiles show how far they have come; a click on Overall score or Speaking opens the chart over time, and each dot opens that scorecard. (`PROG-01`, `PROG-09`)
2. The Topics covered tile shows how many topics have been tested, with a short bar per subject. "See by subject" opens the Subjects window: each subject (Java, SQL, Advanced Java, projects) with a rating out of 10, and how many topics were tested and how many are left. (`PROG-02`, `PROG-04`)
3. Opening a subject shows each topic's rating, label (weak, okay, strong, not tested) and trend. (`PROG-04`, `PROG-05`)
4. To practise a weak topic, the user goes to Prepare, picks From my notes and "Ask about: Weak topics", or presses "Practise weak topics" on a scorecard. (`SETUP-16`, `HIST-04`)
5. The Speaking window, opened from the Speaking tile, holds the speaking figures: the English score, filler words, pauses, speed, how well you explain and a confidence estimate, each with its chart. (`PROG-07` to `PROG-09`)
6. If a topic's name is wrong or two topics are the same, the user fixes it in the same window: the pencil renames, dragging onto a subject moves it, dropping onto another topic merges them. (`PROG-03`)

## J12. Taking a coding round

1. The user picks **Coding** as the round. The language is Java. (`SETUP-03`, `CODE-08`)
2. The interviewer gives a problem from the problem bank. On one side of the screen is the problem, on the other the starter code in a simple editor. (`CODE-01`, `CODE-04`, `CODE-11`, `APP-11`)
3. The user asks clarifying questions and explains the approach out loud. Then the user writes the code. While the user codes, the interviewer does not interrupt. (`INT-24`, `CODE-07`)
4. With "Run" the user runs the sample tests and sees which test failed and why. The code runs on the computer itself, in the sandbox. (`CODE-05`, `CODE-06`)
5. "Submit" also runs the hidden tests, and the app runs the code on large inputs to measure its complexity. The interviewer asks for a dry run, the complexity and edge cases. (`CODE-05`, `CODE-07`, `CODE-13`)
6. The scorecard has the test results, the complexity (stated and measured), how long it took, code quality, and a reference solution. (`SCORE-11`)

## J13. Daily practice

1. The user opens the app. The **Home** screen shows what needs work: today's due questions in the revision, and in Explain better today's focus and the last explain practice. (`DAILY-01`)
2. Most of the time goes into the revision session: the due questions come one after another, the user answers each one, and at the end the AI checks all the answers together and shows what was missing. Each item's ticks move forward, and three good answers make it "Learned". (`DAILY-10`, `DAILY-15`)
3. Then explain practice, from "Explain better": 3 prompts; the user explains each one out loud, sees how the explanation went and the English corrections in it, and tries once more with the fix. Above it, today's focus: one habit and 2 English patterns. (`DAILY-03`, `DAILY-17`, `DAILY-18`)
4. The user starts an interview from **Prepare**. During the interview, today's English points show small in a corner. (`DAILY-02`, `DAILY-03`)
5. Practice mode is on, so when the words do not come, the user says it in Hindi with "How do I say this in English?" and learns how to say it in English. (`DAILY-13`)
6. Right after the interview, "Fix my mistakes" on the scorecard: the user reads the Learn card for each mistake, then explains the weakest answers again with a better structure and the English corrected. (`DAILY-06` to `DAILY-09`)
7. The 3 weakest questions go to the revision list, the user can add others the same day from "Topics for revision" on the scorecard (`SCORE-25`), and they come back the next day, and the English mistakes update the English patterns. The day is filled in on the calendar and the Streak tile on Home. (`DAILY-10`, `DAILY-14`)

## J14. Preparing "Tell me about yourself"

1. The user opens "My answers" on the **Prepare** screen, next to the resume. It shows the list of questions every interview has: intro, each project, "Why a change?", strengths… (`DAILY-11`)
2. For "Tell me about yourself" the user tells their story in Hinglish. The app writes the answer in simple English, using only their facts, with 3–5 key points. The user edits it a little. (`DAILY-11`)
3. The user practises saying the answer. The app shows which key points came up, how long it took, and how many filler words there were. The user repeats until fluent. (`DAILY-12`)
4. When this question comes up in the next interview, the scorecard says how many key points of the prepared answer came up. (`DAILY-12`)

## J15. An SQL query question

1. An SQL topic comes up in a Technical round, and the interviewer says: "Write a query to find the second highest salary." (`SQL-01`)
2. The screen changes by itself: on one side the problem and the tables (columns, keys, sample rows), on the other the SQL editor, and the result below. (`SQL-02`, `SQL-03`, `APP-11`)
3. The user first explains the approach, then writes the query, and with "Run" runs it on the sample data to see their result and the expected one. (`SQL-04`, `SQL-07`)
4. "Submit" also runs the query on hidden data: NULLs, equal salaries, an empty table. The interviewer asks: "What if two employees have the same highest salary?" (`SQL-04`, `SQL-07`)
5. When the question is over, the screen goes back to the normal interview. The scorecard says which data the query failed on, and gives the right query with an explanation. (`SQL-03`, `SCORE-13`)

## J16. System design round

1. The user picks **System design** as the round. With less than 3 years of experience it is low-level design, such as "Design a parking lot". With 3+ years it is high-level, such as "Design a URL shortener". (`SETUP-03`, `SD-01`)
2. The problem is a little incomplete. The user asks about requirements, and the interviewer answers with numbers already fixed in the plan. (`SD-02`, `SD-05`)
3. The user explains the design by speaking or writing, and writes components or classes in the design notes box. (`SD-03`, `SD-05`)
4. The interviewer asks "Why?" on each choice, and brings in changes along the way: "Now traffic is 10x" or "Now add EV charging spots". (`SD-04`, `SD-05`)
5. The scorecard has an account of each part, and an outline of a good design. (`SCORE-12`)

## J17. A hands-on task from notes

1. The user picks From my notes, and "Hands-on tasks" stays on. (`SETUP-13`, `SETUP-15`)
2. After a few questions on the Java Streams topic, the interviewer gives a small task: "Using streams, group these employees by department." The screen shows the task, the editor and a 10-minute countdown timer. (`HANDS-01` to `HANDS-03`)
3. The user writes the code, runs it on the sample tests with "Run", then submits it. If time ran out, the interviewer would say "Let's stop here". (`HANDS-03`, `HANDS-04`)
4. The interviewer asks 1–2 questions about the code, such as "What happens if the list is empty?". (`HANDS-05`)
5. The scorecard has an account of the task and a reference solution, and the score is added to the Streams topic's rating. (`SCORE-19`)

## J18. Getting strong at HR and Managerial

1. The user opens "My stories" in My answers on the **Prepare** screen. It shows the 8 kinds of story and which competencies still have none. (`DAILY-16`, `PROG-11`)
2. For "a tight deadline" the user tells what happened in Hinglish. The app asks "What was the result? Any number?", the user answers, and the app writes the story as Situation, Task, Action, Result and Learning, with key points, using only their facts. (`DAILY-16`)
3. The user practises saying it: the app shows which key points and parts came up, the time, and the filler words. (`DAILY-12`, `DAILY-16`)
4. In a Managerial interview the user tells the story but skips the result. The interviewer asks "What was the result? Any numbers?", as a real panel would. (`INT-36`)
5. The scorecard shows, for each answer, the explanation checks and one fix; the weakest answer told again with a better structure; the habits that repeat; the STAR parts; any red flags; and which competencies were shown, weak or not asked. (`SCORE-20` to `SCORE-24`, `SCORE-09`)
6. A story told poorly goes to the revision list and comes back the next day, judged on its parts too. "Answer first" becomes today's habit in Your English. (`DAILY-10`, `DAILY-15`, `DAILY-03`)
