# Quality (non-functional requirements)

The earlier files say **what** the app does. This file says **how** it is done: how safe, how reliable, how fast.

## Privacy

| ID | Requirement | Priority | Today |
| --- | --- | --- | --- |
| PRIV-01 | All data (notes, sections, settings, the running interview, scorecards, revision list, My answers, Progress) is saved only on the user's computer, in one data folder ([10-data.md](10-data.md#where-the-data-lives)). No cloud, no account. | P0 |  |
| PRIV-02 | Data leaves the computer only to the chosen AI provider, and only as much as that job needs ([07-ai.md](07-ai.md#rules)). There is one exception, voice: it is under "The voice exception" below (`PRIV-05`). | P0 |  |
| PRIV-03 | No analytics, tracking or "phone home". | P0 |  |
| PRIV-04 | The Claude Code AI cannot run any tool, cannot read files, and does not save its history. | P0 |  |
| PRIV-05 | **Be clear about what voice sends out:** the first time the mic is turned on, a message shows once: "Voice uses Google's speech service. Typing keeps everything on your computer." In the voice list, online voices are marked "(online)". Recognition uses Chrome's online service by default, because testing found on-device recognition less accurate for Indian English; if Chrome can recognise speech on the computer itself (on-device), Settings › Voice has a switch "Recognise speech on this computer (fewer words right)", off by default (`VOICE-04`). When the switch is on but Chrome has not downloaded its en-IN speech pack (fixed on 2026-12-26: Chrome then says "language-not-supported" and never ends that recogniser, so the mic looked on while nothing was written), the mic goes to the online service at once, the interview says so once, and Settings › Voice says the online service is used until Chrome has the pack. Details below. | P1 | — |
| PRIV-06 | No file needed to run the app comes from the internet: libraries and fonts come with the app. Today the font comes from Google Fonts every time the app opens (a connection goes to Google), and pdf.js comes from cdnjs (Cloudflare) when a PDF is added, so PDFs cannot be read without the internet. In Release 1: the Hanken Grotesk font will be self-hosted in the project (`frontend/fonts/`), and PDF reading will move to the Java backend with Apache PDFBox; the page will no longer have pdf.js. | P1 | — |
| PRIV-07 | **No user data in the log:** `server.log` gets only the error type, time, provider and request path (such as `/api/chat`). Never notes, answers, prompts, AI replies, code, My answers or API keys. Reason: log files are often shared with bug reports. | P0 | — |
| PRIV-08 | **Free AI and training:** in AI settings each provider has one line saying whether data sent on its free tier may be used to train its AI, such as "Free tier: Google may use your data to improve its products." This is written during the build after checking each provider's policy, and again whenever a new provider is added. | P1 | — |
| PRIV-09 | **Removing contact details from the resume:** before the resume is sent to the AI, the app itself, without AI, removes the phone number, email, home address (the line with the pin code) and date of birth. The name stays, so the interviewer can use it. The AI does not need these things for an interview. The Resume section shows one line: "Phone, email and address are removed before sending to AI." | P1 | — |

### Which data stays on the computer

| Data | What it is | Does it leave the computer? |
| --- | --- | --- |
| Notes and their sections | Text extracted from PDF, Markdown, text | Only to the AI, and only in a notes interview (table below) |
| Resume | The resume note | Only to the AI, during an interview, with phone, email and address removed (`PRIV-09`) |
| Interview settings | Role, experience, round, length, company, language… | Only to the AI, inside the prompt |
| The running interview | The plan, and all your answers (transcript) | Only to the AI, during the interview |
| Scorecards | Accounts and transcripts of past interviews | No. Only "Practise weak topics" sends the AI the names of weak topics, and "Fix my mistakes" sends that scorecard's weak questions and answers. |
| Revision list and English patterns | Weak questions and the result of each try; repeated English mistakes with the user's own examples | Only in the revision session: the due questions, their key points and the user's answers, for the AI check (`DAILY-15`). The patterns themselves stay on the computer; only the names of today's 2 points go with an explain practice check. |
| Explain practice | The prompts, the user's answers and their checks | Only to the AI, for the check of each try: the prompt, the answer, and today's focus points (`DAILY-18`). |
| My answers | Your answers to the questions every interview has: intro, projects, expected salary, career gap…, and your stories (My stories) | Only to the AI, when you have an answer written or checked, and the key points of that question in the scorecard. |
| AI settings and API keys | Providers, models, keys | Each key goes only to its own provider, to log in. Not even to the page. |
| Coding code, hands-on tasks and SQL queries | Your code or query, and Run results | Only to the AI, during the interview. The code runs on your computer, not on any online judge. |
| Progress and AI counts | Topic ratings, speaking figures, and how many calls and tokens each provider used today (`AI-32`) | No. |
| Voice | Mic audio, the interviewer's lines | Mic audio goes to Google through Chrome. The interviewer's lines go to Google (if a "Google …" voice is chosen), or to the voice service (if one is chosen, `VOICE-03`). See "The voice exception" below. |

### What the AI gets, and when

| Job | What is sent to the AI |
| --- | --- |
| The interview plan | Settings, the text of the chosen notes (if very big, only an outline: section titles and first lines) or the resume, and on a retry the names of weak topics. In an Industry interview no notes are sent; in a notes interview the resume is not sent. |
| Each interviewer turn | The plan, the current topic's note sections (only in a notes interview), a short part of the resume (only in an Industry interview), the interview diary and the last few turns (`AI-28`), and how much time has passed. In the coding round and hands-on tasks, the current code and the last Run's result; in System design, the design notes. |
| Scorecard | In topic-wise pieces (`AI-30`). The plan, the conversation, the interviewer's judgement on each answer, the figures measured by the app, and in a notes interview each topic's part of the notes (to write the better answer). |
| Reading a scanned PDF | Images of the PDF's pages. |
| My answers | Your draft (Hinglish or English) and the resume; for a story, also your answers to its questions. When checking practice, the key points and your spoken answer. |
| How do I say this in English? | Your Hindi or Hinglish sentence and the current question. |
| Making a hands-on task | That topic's note sections, the experience and how much time there is (`HANDS-02`). |
| Recheck | That question, your answer, the key points, and in a notes interview that topic's sections (`SCORE-18`). |

**What is not sent:** unticked notes, old scorecards, other interviews, other providers' keys, and the resume's phone, email, address and date of birth (`PRIV-09`).

**Where it goes:** to the server of the provider you chose. What it does with that data (how long it keeps it, whether it uses it for training) is that provider's own policy. The app notes for each provider whether data on its free tier may go into training (`PRIV-08`).

| Provider | Where the data goes |
| --- | --- |
| Claude (subscription), Claude API | Anthropic |
| OpenAI | OpenAI |
| Google Gemini | Google |
| Groq | Groq |
| OpenRouter | OpenRouter, and the company whose model was chosen |
| Ollama | Nowhere: the model runs on your computer |
| Other (OpenAI-compatible) | The server whose URL you gave |

To keep everything on the computer, choose Ollama and keep voice off.

### The voice exception (today)

- **Mic answers:** the app uses Chrome's speech recognition. Chrome usually sends the audio to Google's servers to turn it into text.
- **The interviewer's voice:** Chrome's voices named "Google …" send the text to Google's servers to make the audio. System voices run on the computer itself.
- **Explain practice, Explain it again and My answers practice:** these use the same Chrome speech recognition, so the audio goes to Google.

So today, when voice is on, your voice, and the interviewer's lines if a Google voice is chosen, go to Google. This is separate from the AI provider you chose. In Release 1 this exception stays, but with a clear message (`PRIV-05`). In Release 2, with Rehearse voice and Rehearse mic on local system (`VOICE-15`, `VOICE-16`), the voice stays on the computer too; the exception remains only for Chrome's recognition, Chrome's "Google …" voices and the voice services the user chooses. The recordings of answers (`SCORE-29`) stay in the data folder and are never sent.

## Security

The server runs only on the user's computer, but any website open in the browser could try to call it. So:

| ID | Requirement | Priority | Today |
| --- | --- | --- | --- |
| SEC-01 | The server listens only on `127.0.0.1`. No other computer on the network can open it. | P0 |  |
| SEC-02 | Every data request needs a secret token, which only the app's page gets. The token is new every time the server starts. | P0 |  |
| SEC-03 | The request's Host and Origin are checked, so another website cannot use the server (through DNS rebinding or a cross-site request). | P0 |  |
| SEC-04 | The page has a Content-Security-Policy, so the page runs only its own scripts. | P0 |  |
| SEC-05 | API keys are in a file only the user can read (mode 600). A key never appears in the page, the log or an error message. | P0 |  |
| SEC-06 | Every input from outside is checked: ids, JSON, size limits. No input can make the server write a file in the wrong place on disk. | P0 |  |
| SEC-07 | Instructions written in notes, the resume and answers are data for the AI, not instructions (`INT-20`). | P0 |  |
| SEC-08 | **Code only in the sandbox:** in the coding round and hands-on tasks (`HANDS-04`), the user's code and the AI's reference solution, and SQL queries and reference queries (`SQL-05`), run only in the `bubblewrap` (`bwrap`) sandbox. Inside, the network is off, the home folder and other files are not visible, and there is only one empty temp folder. Each run has limits on time, memory, processes and output (draft: 2 seconds per test, 20 seconds to compile, 256 MB, 64 KB of output), and when time is up all processes end. If the sandbox is not found, code does not run at all (`CODE-10`). Reason: even if something ever goes wrong in the page, the "run code" path must not harm the computer. | P0 | — |

Checked on this computer on 2026-12-19: `bwrap` is installed and works. Inside it the network was off and `/home` was not visible.

## Reliability

| ID | Requirement | Priority | Today |
| --- | --- | --- | --- |
| REL-01 | No save is ever half done: it is either written in full or not at all. Even if the power goes in the middle, the old data stays intact. | P0 |  |
| REL-02 | The running interview is saved after every turn (`INT-19`). | P0 |  |
| REL-03 | If building the scorecard fails, it can be tried again without losing the interview (`SCORE-06`). | P0 |  |
| REL-04 | The server does not stop because of a mistake in one request (`APP-10`). | P0 |  |
| REL-05 | The idle timer is not upset by changes to the system clock (such as time zone or NTP). | P1 |  |
| REL-06 | **Nothing deleted by mistake:** before deleting a scorecard, note, My answer or revision item, the app asks "Are you sure?". Also when discarding the running interview. After deleting, an "Undo" button stays for 10 seconds. When a scorecard is deleted, its scores leave Progress, but its revision questions stay in the list, because they are your mistakes to learn from. | P1 | — |
| REL-07 | **Data does not break on an app update:** every saved file carries a data version number. The new app converts old-version data to the new format by itself. Before converting, a copy of the whole data folder is made in `backups/` (the last 3 copies are kept). If converting fails, the app leaves the old data untouched and gives a clear message. | P0 | — |
| REL-08 | **Only one window writes:** only one window writes data at a time. If the app is opened a second time, the old window comes to the front if possible. If a second window still opens, it shows "Rehearse is already open in another window", and it writes nothing. Pressing "Use this window" makes this window take over, and the old window stops. | P1 | — |
| REL-09 | **You know when a save fails:** if any save fails (disk full, no permission), a clear message comes at once: "Could not save. Your disk may be full." The data stays in the page, the interview keeps going, and the app saves again by itself after a little while. Until it is saved, a small "Not saved" shows on screen. | P0 | — |
| REL-10 | **A bad PDF does not hang the app:** a PDF is read in the background, in parts (`NOTE-22`). Each part has a time limit (draft: 60 seconds). If the limit is broken or the PDF is damaged, a clear message comes, such as "Pages 120–170 could not be read", and the text of the other pages is kept. The server keeps running (`REL-04`), and the rest of the app keeps working meanwhile. | P1 | — |

## Speed

These are targets; they have not been measured yet:

| ID | Target | Priority |
| --- | --- | --- |
| PERF-01 | Under 2 seconds from clicking the menu to the window opening (even when the server is not already running). | P1 |
| PERF-02 | The AI's first piece shows on screen as soon as it arrives. The app adds no visible delay of its own. | P0 |
| PERF-03 | The notes list and the interviews list open at once, even with a hundred interviews. So the list does not read every scorecard in full. | P1 |
| PERF-04 | The window does not freeze even while reading a big PDF (more than a hundred pages). | P1 |
| PERF-05 | In Coding, hands-on or SQL, under 5 seconds from pressing "Run" to the result, on the sample tests (including the Java compile). | P1 |
| PERF-06 | In explain practice and Explain it again, the check streams in as it comes, with its first line within ~10 seconds of finishing (draft). | P1 |

## Accessibility

| ID | Requirement | Priority | Today |
| --- | --- | --- | --- |
| A11Y-01 | Every interviewer line also shows as text. The whole interview works without sound. | P0 |  |
| A11Y-02 | Keyboard use: `Ctrl+M` for the mic, `Enter` to send (`Ctrl+Enter` in Code mode). | P1 |  |
| A11Y-03 | The screen always shows what is happening now: "Thinking…", "Speaking", "Listening to you", "Your turn". | P1 |  |

## Maintainability

| ID | Requirement | Priority | Today |
| --- | --- | --- | --- |
| MAINT-01 | The code is simple enough for one developer (you) to understand fully. No big framework in the backend: Java 17, Maven, Jackson. | P0 |  |
| MAINT-02 | The interview logic (prompts, reading AI replies, splitting notes) is separate from the UI, and has unit tests. | P0 |  |
| MAINT-03 | One end-to-end test runs a whole interview without a real AI. | P1 |  |
| MAINT-04 | Every API and data design is written in `docs/`, and is updated along with the code. | P1 |  |
