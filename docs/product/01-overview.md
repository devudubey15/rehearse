# Overview

## Problem

When preparing for interviews, reading notes is easy, but explaining out loud in an interview is hard. Harder still is handling counter-questions: "You just said X, so what happens in Y?"

Today's options are not enough:

- **Question banks and videos:** the questions are generic. They do not know your syllabus, your resume or your answer, so they cannot follow up.
- **A mock interview with a friend or mentor:** not available every day, and honest feedback is hard for them too.
- **Paid platforms:** expensive. Your notes go to them, and the questions still come from their own question bank.
- **What after the feedback?** A report tells you what is weak, but nobody makes you practise every day or helps weak English improve.

## Solution

Rehearse is an AI interviewer that:

1. runs two kinds of interview:
   - **Notes interview:** questions only on the topics in the notes you give, and around them, the way a panel asks from your syllabus;
   - **Industry interview:** the questions the industry really asks for this role and experience, without notes;
2. asks one question at a time, by voice or text;
3. builds counter-questions from the words of your answer, challenges wrong points in a neutral way, and makes it harder when you answer well;
4. gives an honest scorecard at the end: what was missed on each question, what a better answer would be, and what to revise;
5. keeps you practising daily: a Home screen with what needs work and how far you have come, fixing mistakes, and wrong questions coming back a few days later until they stick.

All data stays on your computer. You choose the AI: a Claude subscription, a paid API, or a free model running on your computer.

## User

There is one user: you.

- You are preparing for tech job interviews, anywhere from fresher to 6+ years of experience.
- You study from your own notes: PDF, Markdown, text.
- You speak English or Hinglish. Your English may be weak, and you want to get comfortable by doing one interview a day.
- You use a Linux desktop with Google Chrome installed (in Chromium, mic answers usually do not work).
- For AI you have one of these: a Claude subscription (Claude Code), an API key from some provider, or Ollama.

## Goals

| ID | Goal |
| --- | --- |
| G1 | Feels like a real interview |
| G2 | Two kinds of interview: from notes, or industry questions |
| G3 | Feedback you can learn from |
| G4 | Progress is visible, and weak areas get practised again |
| G5 | Privacy: data stays on your computer |
| G6 | Choice of AI, and the interview never stops |
| G7 | Trust: nothing is lost |
| G8 | Spoken English improves |
| G9 | Real improvement through daily practice |

Below, each goal lists the requirements for Release 1 and what comes later.

### G1. Feels like a real interview

The interview should feel like a real person is sitting across from you: they listen, catch your words, and also put on pressure.

**Release 1:**

- One question at a time. A question can be direct, or scenario-based: first a situation, then a question on it. (`INT-02`)
- Follow-ups built from your own words. Neutral challenge on wrong points. Moving on according to the time limit. **No hints**, as in a real interview. (`INT-03` to `INT-07`)
- Starts with "Tell me about yourself" and ends with "Any questions for me?". (`SETUP-08`, `INT-09`)
- The interviewer's mood (Friendly, Professional, Tough), the round (Screening, Technical, Coding, System design, Managerial, HR, Mixed), depth by experience, and the target company's style. (`SETUP-02` to `SETUP-06`)
- Answer by speaking or typing, in English or Hinglish. The interviewer's voice has an Indian accent so it feels natural. Your voice is also recognised as Indian English. (`INT-10`, `INT-18`, `SETUP-07`, `VOICE-01` to `VOICE-05`)
- The interviewer does not teach: on a wrong answer it does not give the right answer at that moment, it just moves on. The right answer comes at the end, in the scorecard. (`INT-05`)
- The interviewer asks questions in its own way: only the topic comes from the notes; questions are not made by reading the notes. (`INT-30`)
- An Industry interview lasts from 2 minutes to 3 hours, or a custom length. From my notes has no length: it goes on until every point of the notes is covered, or until you end it. In a long interview you can take a break. (`SETUP-05`, `SETUP-14`, `INT-31`, `INT-38`)
- You can ask a clarifying question, and it does not count as a mistake. (`INT-24`)
- The interviewer remembers what was said earlier. Whether the answer is long or you are silent, it **never cuts you off**: only a light sign on the screen, and at most one "Take your time" during silence. (`INT-25` to `INT-27`)
- A Tough interviewer asks a curveball: a sudden pressure question, such as "I don't think that's right, convince me" even after a right answer. The aim is not to test knowledge but to see how you behave under pressure. The scorecard later says it was a curveball and whether your first answer was right. In the HR round there are real topics like notice period, CTC and relocation. (`INT-28`, `INT-29`, `SCORE-10`)

- **Coding round:** (`CODE-01` to `CODE-13`, `SEC-08`)
  - The interviewer gives a problem. It stays visible on one side of the screen.
  - On the other side is a simple editor where you write Java code.
  - Pressing "Run" runs your code on your own computer and checks it against test cases: which test passed and which failed. The code runs in a closed box (sandbox) so it cannot harm your computer.
  - Problems come from the project's own list. Ideas may come from sites like LeetCode, but the text is our own.
  - After the code, the interviewer asks: walk through the code on an example (dry run), what the complexity is, and which edge cases there are.
  - The app runs your code on small to large inputs, measures the time, and says what the complexity actually turned out to be.
- **System design round:** explain the design by speaking or writing, with a design notes box. Under 3 years of experience it is low-level design: classes, interfaces and design patterns, with its own order and its own checks. (`SD-01` to `SD-05`)
- **SQL query:** in Technical and Mixed rounds, when an SQL topic comes up. (`SQL-01` to `SQL-07`)
  - The interviewer asks you to write a query, such as "Write a query to find the second highest salary".
  - The tables are shown on screen: columns and a few sample rows.
  - You write the query in the same simple editor.
  - "Run" runs the query on a small database on your computer and shows the result as a table.
  - "Submit" also checks the query on tricky data: NULLs, two people with the same salary, an empty table.
  - Then the interviewer asks: why a LEFT JOIN, the difference between WHERE and HAVING, or which index would help.
- **Hands-on task:** in From my notes, a small practical task on important topics of the notes, such as "group these employees by department using streams". Each task has its own timer, sized to the task. Java code is run and checked in the sandbox, and then the interviewer asks about the code. (`HANDS-01` to `HANDS-05`, `SETUP-15`)

**Later:** panel interviews and the full interview loop. (`P2-12`, `P2-13`)

No puzzles or aptitude for now (`P2-11`, dropped).

### G2. Two kinds of interview

**Release 1:**

- **From my notes:** getting ready on what you studied: questions only on the topics of the chosen notes, and around them. No new topic from outside the notes, no round and no resume. Answers are judged by what is correct: if the notes have a mistake, the scorecard says "Your notes say X; the correct point is Y". (`SETUP-13`, `INT-22`, `SCORE-14`)
- However big the notes are (a whole folder, a 500-page book), the interview works and the AI cost stays about the same. The notes get a topic tree, you can choose chapters, and the app remembers which parts are done. (`NOTE-13` to `NOTE-19`)
- **Industry interview:** the questions the industry really asks for the role, experience and round. No notes needed. Every round (Coding, System design, HR, Managerial, Mixed…) is an Industry interview. (`SETUP-13`, `INT-23`)
- The default is Industry interview. After that the app remembers your last choice.
- The resume has its own section, and an Industry interview uses it: it gets a "Project deep-dive" topic. (`NOTE-08`)
- Notes are `.md`, `.txt` or PDF; the resume is PDF only. If you fix your notes and add them again, the old note is replaced, and the app remembers which parts are done. (`NOTE-08`, `NOTE-20`)
- HR and Managerial rounds use no notes, only the resume. In Mixed, the technical part comes from the notes and the HR part from the resume. (`SETUP-13`)
- Small notes give fewer topics, but more depth on each topic.

**Later:** a third type, "My topics", where you write the topics yourself. (`P2-07`)

### G3. Feedback you can learn from

Not just a number: what was missed, what a better answer would be, and what to revise.

**Release 1:**

- Overall score, verdict, summary, strengths, what to improve, and next steps. (`SCORE-01`)
- At the top of the scorecard, "Since last time": what changed since the last time, such as "HashMap 3 → 6, filler words 12 → 7". (`SCORE-15`)
- A score for each topic, and an account of each question: the gist of the answer, score, what was missed, a better answer, and what to revise. (`SCORE-02`, `SCORE-03`)
- A communication score, and figures measured by the app: filler words, answer length, how many answers were spoken. (`SCORE-04`, `SCORE-05`)
- How well you explained each answer: answer first, order, an example, length and a clear close, with one fix each; your weakest answers told again with a better structure, using only your facts; and the habits that repeat, with a tip and a ready phrase. (`SCORE-20` to `SCORE-22`)
- STAR checks on HR answers (with Learning, the Result in numbers, and your own part), red flags and facts that do not match, the competencies the panel was checking, and how you answered under pressure on a curveball. (`SCORE-09`, `SCORE-10`, `SCORE-23`, `SCORE-24`)
- "My stories": 8 stories from your own work, ready for "Tell me about a time when…", and which competencies still have none. (`DAILY-16`, `PROG-11`)
- In Coding: tests, complexity (what you said and what was measured), time, code quality and a reference solution. In System design, an account of each part, and for low-level design also of the classes and patterns. In SQL, which data the query failed on, and the right query. (`SCORE-11`, `SCORE-12`, `SCORE-13`, `CODE-13`)
- In Practice mode, short feedback right after each answer. (`INT-17`)
- If the notes have a mistake, the scorecard says so plainly: "Your notes say X; the correct point is Y". (`SCORE-14`)
- Improvement after the feedback: with "Fix my mistakes", understand each mistake and explain your weakest answers again, with the English in them corrected, right after the interview (G9, `DAILY-06` to `DAILY-09`).

**Later:** exporting the scorecard to a file. (`P2-02`)

### G4. Progress is visible, and weak areas get practised again

**Release 1:**

- A list of past interviews (date, type, role, round, verdict, score). You can open or delete any scorecard. (`HIST-01` to `HIST-03`, `HIST-05`)
- "Practise weak topics": a new interview on weak topics, in the same type. (`HIST-04`)
- **Progress on the Home screen:** a subject-wise list of topics (Java, SQL, Advanced Java, projects…), a rating out of 10 for each topic, and weak and strong ones, in a Topics covered tile that opens the Subjects window. (`PROG-01` to `PROG-05`)
- Speaking figures are there too, in the Speaking window: English, filler words, pauses, speed, how well you explain, and a confidence estimate. All as charts over time, so you see how far you have come. (`PROG-07` to `PROG-09`)
- Daily work on weak areas (revision list, fixing mistakes) is in G9.
- **Backup:** all data lives as files in one folder. To back up, just copy that folder. Settings show the folder path and an "Open folder" button. (`APP-12`)

**Later:** search and filters in history, and one-click export and import. (`P2-06`, `P2-05`)

### G5. Privacy: data stays on your computer

**Release 1:**

- Notes, resume, answers, scorecards and settings are saved only on your computer, in one folder. No cloud, no account. (`PRIV-01`, `APP-12`)
- Only the chosen AI gets anything from outside, and only as much as that job needs. In an Industry interview the notes are not sent at all. (`PRIV-02`)
- Each API key goes only to its own provider. Not even the page gets it. (`SEC-05`)
- If you choose Ollama, nothing leaves the computer.
- The server's log file holds only errors. Never your notes, answers or keys, so even if you have to show the log to someone, your data does not go with it. (`PRIV-07`)
- Nothing loads from the internet: the font comes with the app, and the Java backend reads PDFs. So no request goes to Google Fonts or Cloudflare. (`PRIV-06`)
- **Exception:** when voice is on, your voice goes through Chrome to Google. The app says so clearly. (`PRIV-05`)

Full list: [09-quality.md](09-quality.md#privacy).

**Release 2:** Rehearse voice and Rehearse mic, open-source models running on local system. With them, your voice and the interviewer's lines do not leave the computer. Answers are recorded on the computer so you can listen to them. (`VOICE-15` to `VOICE-17`, `SCORE-29`)

### G6. Choice of AI, and the interview never stops

**Release 1:**

- 8 providers: Claude subscription, Claude API, OpenAI, Gemini, Groq, OpenRouter, Ollama, and any OpenAI-compatible server. (`AI-01`)
- Starting with free AI is easy: the app says which free AIs to set up and where to get the keys, and the daily interview is kept within the free limits. (`AI-33`, `AI-34`)
- A list of backup AIs: if one AI fails (limit, network, server), the same question goes to the next AI by itself. The interview keeps going. (`AI-12` to `AI-21`)
- Ollama is at the end of the list: it has no limit, and it works without the internet. (`AI-20`)
- Even a 3-hour interview runs on free AI: the AI does not need to remember anything, because the app keeps the interview's memory (the diary). Every call stays small, the scorecard is built in pieces, and if every AI is stopped, the app waits by itself and tries again. (`AI-28` to `AI-31`)
- Quality stays even: every AI and model first goes through the same test. Only those that pass go on the list. (`AI-22` to `AI-26`)
- Each AI provider's remaining limit for today and its reset time are shown, and one line says how many interviews can be done today. (`AI-32`)

- Several keys for one provider, such as separate email accounts made only for AI: when one account's limit runs out, the app uses the next. And the user can add any OpenAI-compatible AI themselves, with a name and an address. (`AI-36`, `AI-37`; several keys moved up from later on 2026-12-23)

### G7. Trust: nothing is lost

**Release 1:**

- The interview is saved after every turn. If the window closes or the computer restarts, it continues from the same place. (`INT-19`)
- If the AI fails while building the scorecard, there is "Try again". The transcript is not lost. (`SCORE-06`)
- No save is ever half done: it is either complete or does not happen at all. (`REL-01`)
- If something is deleted by mistake, there is "Undo" for 10 seconds. Before deleting, the app also asks "Are you sure?". (`REL-06`)
- A new version of the app converts old data to the new format by itself, and first makes a copy of the data. (`REL-07`)
- Even if the app is opened twice, only one window writes data, so one does not erase what the other wrote. (`REL-08`)
- If a save fails (for example, the disk is full), you find out at once, and the app tries again. (`REL-09`)
- If the laptop sleeps or the internet goes, the interview pauses and continues from the same place, and that time is not counted. A big PDF is read in parts, and only useful content is kept. (`INT-35`, `AI-35`, `NOTE-22`, `REL-10`)
- Install and update with one script: it says what still needs to be installed, and an update keeps your data as it is. "System check" in Settings says what is not working and why. (`APP-13`, `APP-14`)
- For a backup, copy the data folder. (`APP-12`)

**Later:** a backup of the data to your Google Drive, and one-click export and import. (`P2-20`, `P2-05`)

### G8. Spoken English improves

Along with interview practice, spoken English should improve too: where it falls short, how to say it better, and what to practise.

**Release 1:**

- "Your English" in the scorecard: what you said → how to say it better, and an English score. First only the 10 most useful corrections, the rest under "Show all", so a long list does not discourage you. (`ENG-01`)
- Any part you said in Hindi also gets an English version: "You said (Hindi) → In English: …". This does not count as a mistake. (`ENG-06`)
- Patterns of repeated mistakes, with examples, and a tip to fix each pattern. Also phrases that are useful in interviews. (`ENG-02`, `ENG-03`)
- Speaking flow: speed, filler words, halting speech, repetition. (`ENG-04`)
- In Practice mode, one English correction after each answer. (`ENG-05`)
- English mistakes do not lower the technical score.
- You get the full time to explain an answer: the interviewer never cuts you off. (`INT-26`)
- If you could not hear a question, listen again with "Repeat". If you did not understand it, press "Say it simpler", and the interviewer asks the same question in easier English. The question also stays written on the screen, and you can slow the voice down. (`INT-02`, `INT-12`, `INT-33`, `INT-32`)
- A chart of English score and mistakes over time, opened from the Speaking tile on the Home screen. (`PROG-07`, `PROG-09`)
- Practice on explaining and the English in it (Explain it again, explain practice and English patterns) is in G9.

**Release 2:** listen to each answer on the scorecard, and see the words that did not come through clearly, with your voice and the right way to say them. The accent itself is never judged. (`SCORE-29`, `ENG-07`)

**Later:** checking the tone of voice and the accent (`P2-15`).

### G9. Real improvement through daily practice

One interview a day, and each day's mistakes get fewer the next day: in concepts and in spoken English. The scorecard does not just tell you, it also makes you improve ([13-daily-practice.md](13-daily-practice.md)).

**Release 1:**

- **Home screen:** how far you have come at the top (overall score, English, streak), then the revision session for questions, where most practice time goes, then what to work on and Explain better with explain practice, then the details. Interviews start from Prepare, and the interviewer style can be "Auto": it starts Friendly and slowly becomes Tough as you get better. (`DAILY-01` to `DAILY-04`)
- **Today's focus:** before the interview, the 2 English mistakes that repeated most lately and one interview habit to pay attention to today. (`DAILY-03`)
- **"Fix my mistakes"** on the scorecard, right after the interview: (`DAILY-06` to `DAILY-09`)
  - **Learn:** a plain explanation of each mistake, a short example and a 30-second model answer, all in English.
  - **Explain it again:** explain your weakest answers again with a better structure and the English in them corrected; the AI checks how it went.
- **Revision list:** wrong questions come back after 1, 3 and 7 days, until they stick. Each interview adds the 3 weakest by itself, and on the same day the user can add any other question from the scorecard, and a "Revision session" (answer the due questions, then one AI check for all of them) keeps the list moving. Old wrong questions come back only here. (`DAILY-10`, `DAILY-15`)
- **Explain practice and English patterns:** in "Explain better", explain 3 things out loud each day; one AI check says how you explained and corrects the English in it, and you try again with the fix. Repeated English mistakes are kept as patterns, and each practice checks whether they still come up. (`DAILY-17`, `DAILY-18`)
- **My answers:** answers to the questions every interview has, such as "Tell me about yourself", projects and "Why a change?". You tell it in Hinglish, the app writes it in simple English using only your facts, and then you practise saying it. (`DAILY-11`, `DAILY-12`)
- **"How do I say this in English?":** in Practice mode, if you cannot find the words, say it in Hindi and the app gives it to you in English. (`DAILY-13`)
- **Calendar** on Home: which days you practised, and how many days in a row. (`DAILY-14`)
- The revision list, the English patterns and the calendar work without AI, so they do not stop even when the AI limit runs out.
- If you want the voice slower, you can lower the interviewer's speed to 0.8. (`SETUP-11`)

## Non-goals: what not to build

- Multiple users, login or user accounts in Rehearse, and cloud sync (the same data on two computers at once). A backup to Google Drive (`P2-20`) is different: it only keeps a copy, and comes later.
- A mobile app, or an app for Windows and Mac (decided on 2026-12-18: Linux only).
- Analysis of video, face or body language.
- A VS Code-like editor (autocomplete, suggestions, debugger). The coding editor is simple (`CODE-04`).
- Copying or downloading problems from sites like LeetCode, Codeforces or CodeChef. Problems are written in our own words (`CODE-12`).
- A drawing board for system design. The design is explained by speaking or writing (`SD-03`).
- Job search, a resume builder or application tracking.
- A full English course (grammar lessons, vocabulary course). The English work is only for speaking in interviews (G8, G9).
- Arranging interviews with a person (friend, mentor).
- Any payments, subscriptions, ads or premium features inside the app. Rehearse is free for everyone, especially for people who cannot pay for AI every month.
- Any mechanism to get around AI providers' limits or their detection: changing IPs, hiding identity, or making requests look like they come from different people. Several accounts per provider (`AI-36`) is different: it only means keeping several keys.

## How success is measured

- As soon as the app opens, today's revision is one click away (`DAILY-01`), and an interview starts from Prepare in a few clicks. An Industry interview needs no notes, and a notes interview also starts within a few clicks after adding the notes.
- The interviewer's follow-ups are based on the words of your answer, not generic.
- The scorecard has "what was missed" and "a better answer" for every question.
- The effect of daily practice is visible: revision questions and English sentences keep becoming "Learned", and the English score and topic ratings rise over time.
- The daily 20–30 minute interview completes on free AI alone. Even if one AI's limit runs out, the interview does not stop, and the app says in advance how many interviews can be done today (`AI-13`, `AI-32`).
- Even if the window closes or the computer restarts, the interview continues from the same place, and no scorecard is lost.
- None of your data leaves the computer except to the chosen AI provider. Today, voice answers are one exception to this rule ([09-quality.md](09-quality.md#privacy)).
