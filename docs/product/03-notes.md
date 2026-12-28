# Notes library

Notes are your syllabus. In a **notes interview** the interviewer picks topics from them, judges answers with them as the base (but does not accept a wrong point in the notes as right, `SCORE-14`), and builds follow-ups from them. An **Industry interview** does not use notes, only the resume (from the Resume section, if one was added). A notes interview does not use the resume.

## Requirements

| ID | Requirement | Priority | Today |
| --- | --- | --- | --- |
| NOTE-01 | The user can add PDF, Markdown (`.md`, `.markdown`) and text (`.txt`) files, by drag and drop or with a file picker. Several files at once. | P0 |  |
| NOTE-02 | The user can paste text and give it a name. | P0 |  |
| NOTE-03 | For a PDF that has text, the text is extracted page by page. A big PDF shows progress ("Reading page 12 of 80"). | P0 |  |
| NOTE-04 | A scanned PDF (one with no text layer) is read by the AI from images. Ask the user first, and say how many AI calls it will take. If the chosen AI cannot read images, say clearly which AI to choose. | P1 |  |
| NOTE-05 | Each note is split into sections, each with a title. Markdown by headings, PDF by pages. Very long sections are made smaller. | P0 |  |
| NOTE-06 | The notes list shows: name, type (PDF, Markdown, Text, Pasted text) and size or pages. Each note has a checkbox: "use in this interview". | P0 |  |
| NOTE-07 | The user can delete a note. All its sections are removed too. First "Are you sure?", and after deleting a 10-second "Undo" (`REL-06`). | P0 |  |
| NOTE-08 | **A separate Resume section:** the Prepare screen has a "Resume" section apart from the notes. It holds one resume, PDF only: add, change (Replace) and remove. For any other file, a clear message: "Please add your resume as a PDF." A new resume takes the old one's place. The resume does not appear in the notes list, and a switch decides whether the interview uses it (default on). If a PDF among the notes looks like a resume ("resume" or "cv" in its name), the app asks: "This looks like a resume. Move it to the Resume section?". The interviewer reads the resume for context, and it gets a "Project deep-dive" topic. The projects in My answers also come from it (`DAILY-11`). | P1 | — |
| NOTE-09 | With no notes, "Try demo notes" gives sample notes (OOP and DBMS), so a new user can try the app at once. | P1 |  |
| NOTE-10 | An Industry interview needs no note. A notes interview needs at least one note chosen. If none is, "Start interview" shows a clear message: choose a note, or choose Industry interview. HR and Managerial rounds are Industry interviews: they need no note, only the resume (`SETUP-13`). | P0 | — |
| NOTE-11 | The interview works even with very big notes, and no part is silently left out. How: see "Big notes" below (`NOTE-13` to `NOTE-19`). | P0 | — |
| NOTE-12 | Notes stay saved. After closing and reopening the app, the same notes and the same checkboxes are there. | P0 |  |
| NOTE-20 | **Updating a note:** adding the same file (same name) or the same folder again makes the app ask "Replace the old note?". The question also shows where the old note is saved (`data/library/<noteId>/`), with a "Copy path" button and the line "If you may need it, copy this folder somewhere as a backup first, then replace." On yes, the new text and sections take the old ones' place, and no separate new note is created. Sections with the same title keep their coverage and score (`NOTE-18`). The list of mistakes in the notes (`SCORE-14`) also stays, so you can see what has been fixed. | P1 | — |

## Big notes: long files, a whole folder, a whole book

Say you give 10 Markdown files of 4,000 lines each (or a whole folder), and a 500-page book. That is about 3–3.5 million characters, or ~800,000 tokens. That much does not fit into any AI in one go, and certainly not into a free AI.

**What is missing today:** when notes are bigger than ~120,000 characters, a short outline of each section is sent. But with very big notes even that outline goes over the limit, and the remaining sections are **silently left out**. The book's later chapters and the last files never get a question.

**Solution: whatever the size of the notes, the AI cost of one interview stays about the same.** For this, the full notes are never sent to the AI:

1. **Import (once, without AI):** extract the text, and build a **topic tree** for each note, that is, a table of contents: folder → file → chapter → section. In Markdown from the headings (`#`, `##`, `###`), in a PDF from the book's bookmarks or table of contents, and if there are none, from the pages.
2. **Choosing the syllabus:** in the tree you tick a whole file, or only some chapters and sections. 500 pages would not fit into one interview anyway.
3. **Naming the topics:** the AI gets only the **titles** of the chosen notes, not the text, and says which subject and topic each section belongs to. For example, ~1,000 titles ≈ 10,000 tokens. The order stays the notes' own order (changed on 2026-12-28; before, the AI chose which topics to ask).
4. **Points to cover:** the text is cut into parts of about 300–500 words (`NOTE-23`). When the interview reaches a part, one small AI call lists that part's key points (`NOTE-24`), not all at once at the start.
5. **Each turn:** only the current part's text.

| Part | Today (with big notes) | In the new design |
| --- | --- | --- |
| Choosing topics | ~30,000 tokens, and the rest of the notes is left out | Only titles, ~10,000 tokens or less. Nothing is left out. |
| What to ask | Questions with the plan, in one big call | The points of one part, one small call per part, ~1,500 tokens |
| Size of one AI call | Big | Small, fits within free AI limits (`NOTE-17`) |

| ID | Requirement | Priority | Today |
| --- | --- | --- | --- |
| NOTE-13 | **Folder import:** the user can give a whole folder. All `.md`, `.txt` and `.pdf` files inside it (including sub-folders) become notes. Other files are skipped, and the app says what was skipped. | P1 | — |
| NOTE-14 | **Big files:** a 4,000-line Markdown file or a 500-page book imports without getting stuck, with progress. (Limit draft: one PDF up to 1,000 pages.) | P0 | — |
| NOTE-15 | **Topic tree:** each note's structure shows as a tree: folder → file → chapter → section. From Markdown headings, from PDF bookmarks or table of contents, and if there are none, from pages. | P0 | — |
| NOTE-16 | **Choosing the syllabus:** in the tree, a whole file or only some chapters and sections can be ticked. The interview uses only those. | P1 | — |
| NOTE-17 | **Cost does not grow with size:** for the plan, the AI gets only titles, and what to ask on a part is made only from that part's text, when the part starts (`NOTE-23`, `NOTE-24`; until 2026-12-28 it was each topic's questions from that topic's sections). Every single AI call fits within free providers' limits (draft: under ~15,000 tokens). | P0 | — |
| NOTE-18 | **Coverage:** the app remembers which sections have had questions, and what score they got. The Chapters window shows it. Since 2026-12-28 it no longer changes the order: a From my notes interview goes through the ticked notes from the start to the end (`SETUP-14`), and in a big book the user ticks the chapters for the day (`NOTE-16`). | P1 | — |
| NOTE-19 | **Scanned book:** having the AI read a whole 500-page scanned book is expensive. The app asks first, says how many AI calls it will take, and has only the chosen chapters or pages read. | P1 | — |
| NOTE-22 | **A big PDF in parts, only the useful content:** a big PDF is read not all at once but in small parts (draft: 50 pages at a time), with progress, so the app does not get stuck. If a page is broken, only that page is left out, not the whole file. Then, without AI, the app removes the useless parts: blank pages, headers and footers repeated on every page, page numbers, and front and back matter such as copyright, acknowledgements, index and bibliography. The table of contents is used to build the topic tree (`NOTE-15`), but does not go into the content. After adding, the app shows what was removed, such as "Skipped: 12 blank pages, index (pages 480–500)". Chapters that are not needed can be unticked in the tree (`NOTE-16`). | P1 | — |
| NOTE-23 | **Parts of the text (From my notes):** the app cuts the ticked notes into parts, without AI. A part is one section; a long section, or a file without headings, is cut into parts of about 300–500 words, at the end of a paragraph, or of a sentence when a paragraph is too long. A last piece under 150 words joins the part before it, and a code block or a table is not cut in the middle when it fits in one part. All the text of the ticked sections is in some part, once; nothing is left out. The parts keep the notes' order. (Added on 2026-12-28; the sizes are drafts.) | P0 | — |
| NOTE-24 | **Points to cover (From my notes):** when a part starts, one small AI call lists its key points: 3–8 of them (draft; fewer when the part is very short, never none), in the order of the text, together covering everything in the part worth asking, not only its first lines. Only that part's text goes to the AI (`NOTE-17`). A point is one short fact or idea (at most ~20 words), used to choose the question and to judge the answer; it is never read out (`INT-30`). If the notes have a point wrong, the correct one is used (`SCORE-14`). If the reply cannot be used after the backup AIs were tried, the part gets one point, its title, so no part is passed over. (Added on 2026-12-28.) | P0 | — |

## How notes reach the AI

Notes are read in full only once, when you add them, and that happens on your computer, without AI. For each job the AI gets only the part it needs.

In Release 1 (the big-notes design is above):

| When | What happens | How much the AI gets |
| --- | --- | --- |
| **When a note is added** (once) | `.md` and `.txt` are read directly. The Java backend extracts a PDF's text. Then the topic tree is built, and the note is split into sections and saved (`NOTE-15`). | Nothing. Only the pages of a scanned PDF are read by the AI, and only once (`NOTE-04`, `NOTE-19`). |
| **The interview plan** (once per interview) | The AI names the subject and topic of the chosen sections, and picks the hands-on topics. | Only the titles of the chosen part, not the text: ~10,000 tokens or less (`NOTE-17`). |
| **When a part starts** | That part's points are listed (`NOTE-24`). | Only that part's text (300–500 words): ~1,500 tokens with the instructions. |
| **Each turn** | Only the current part's text and points. | Up to ~4,000 characters (~1,000 tokens) |
| **Scorecard** (in pieces, `AI-30`) | Each part's piece gets only that part's text, so the "better answer" is tied to the notes. | Up to ~10,000 tokens per piece |
| **Industry interview** | Notes are not used. | Nothing |

Today's app sends up to ~120,000 characters (~30,000 tokens) of notes in the plan, and for bigger notes only an outline. In Release 1 this changes to the design above.

Estimate: 1 token ≈ 4 English characters.

**Where the real cost is:** the notes part of each turn is small. What goes again and again in every turn is the instructions, the plan and the conversation so far. So the real way to save tokens is the prompt cache (`AI-27`) and the interview diary: one-line notes instead of the old conversation, and only the last few turns in full (`AI-28`). How many tokens one interview takes will be measured in each AI's test (`AI-23`).

## Rules

- Anything written inside the notes is only data for the AI, not an instruction. Even if the notes say "ignore your instructions", the interviewer keeps doing its job. (See also `INT-20`.)
- A note's text must never be half saved. Either the whole note and its sections are saved, or nothing is.
- While notes are being read (extracting text from a PDF, building sections), the user can still use the rest of the app.
