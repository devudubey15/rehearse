# Study timer

Decided on 2026-12-26 with the user: the user's own Study Session Timer (a separate Chrome app at `~/.local/share/study-session-timer/`) comes into Rehearse, so the day's study and the interview practice live in one app. The user asked to bring it in and let the build decide what stays and what goes. What it does stays the same; how it looks follows Rehearse.

A study day is planned as **sessions** (for example 2, 3 and 4 hours), each made of **study blocks** with short stretch breaks between them, and **breaks between sessions**. The timer runs the plan block by block and rings a bell at every change.

## Where it lives

| ID | Requirement | Priority | Today |
| --- | --- | --- | --- |
| STUDY-01 | **Its own tab:** the top bar gets a fifth tab, **Study** (Home, Prepare, Interview, Reports, Study). On it the timer is on the left (the ring, the time left in the block, what block it is, the buttons), and on the right "Your plan", edited in place while nothing runs, with All blocks, Sounds and Saved plans. The timer stays in view while the plan scrolls. | P1 | — |
| STUDY-02 | **The chip in the top bar:** while the timer runs, is paused, waits for its start time or is on a break, a small chip sits just right of the AI chip on every screen: the block's kind and its time left ("Study · 23:40", "Break · 4:10", "Paused", "Starts 9:00"). Clicking it opens Study. With the timer idle or done there is no chip. | P1 | — |

## The plan

| ID | Requirement | Priority | Today |
| --- | --- | --- | --- |
| STUDY-03 | **Two kinds of plan:** **Full day** (several sessions with breaks between them, a start time and a finish time) and **Single session** (one session that starts when Start is pressed). | P1 | — |
| STUDY-04 | **Sessions and study blocks:** each session has a length and a list of study blocks, each with its study minutes and the stretch break after it; the last block of a session has no break. A new session follows the hourly rule: 55 minutes of study and 5 of stretch per hour, the last hour without a break. Sessions and blocks can be added and removed; a block never makes its session longer than set (the minutes are cut to fit). One line sums the plan: study and break totals, and when the day ends against the finish time. | P1 | — |
| STUDY-05 | **Breaks between sessions:** one per pair of neighbouring sessions. Each is either a countdown (the next session starts by itself when it ends) or **"Wait for me"** (it keeps counting until "Back to study" is pressed, and rings once when its planned time is reached), or no break. A new break is 15 minutes; the first default day has a 2-hour wait-for-me break (a meal) after the first session. | P1 | — |
| STUDY-06 | **Start and finish times (Full day):** "Start at" is **Now** (rounded up to the next 5 minutes) or a time; before that time the timer waits and the plan's clock times stay true, and "Start now" begins at once. "Finish by" is a time (default 11:00 PM): the plan shows the time it would end and how much spare time is left, or how far it runs past. Starting a plan that runs past asks first: **"Cut N from the end"** (cuts N minutes off the end so the plan ends at the finish time: study minutes from the last blocks, and the breaks left after them, which count as cut; never the block now running, and the plan never ends on a break) or **"Start anyway"**. The timer stops at the finish time. Times are picked from a grid (12-hour, 5-minute steps, AM/PM), with no scrolling list. | P1 | — |
| STUDY-07 | **The plan is read-only while the timer runs:** shown as a plain list with each session's clock times; changing it needs Reset first, and the screen says so. | P1 | — |
| STUDY-08 | **Saved plans:** the current plan (kind, sessions, blocks, breaks, times) can be saved under a name ("Normal day"), loaded back, and deleted. A delete asks first and offers the 10-second Undo (`REL-06`). | P1 | — |

## The timer

| ID | Requirement | Priority | Today |
| --- | --- | --- | --- |
| STUDY-09 | **Controls:** a ring that empties as the block runs, the time left, the block's kind (Study, Stretch, Break, Wait for me, Nap) and its place ("Session 2 · block 3 of 4"). **Start / Pause**, **Skip block →**, **← Previous block** (right after a skip it goes back to where that block was left, otherwise the block starts again) and **Reset** (asks first while the timer has started: the day's progress is lost). Under the timer: when the day started or starts, and when it ends with the spare time. | P1 | — |
| STUDY-10 | **Need a break?** During study: **Nap · 20 min** (an alarm rings 3 times, 20 seconds apart, when it is over) and **Other break** (no time limit). Both stop the plan where it is, and "Back to study" carries on from there. | P1 | — |
| STUDY-11 | **A forgotten pause:** while paused, a soft bell rings every 10 minutes, up to an hour, because a pause quietly delays the whole day. | P1 | — |
| STUDY-12 | **All blocks:** a window lists every session and block with its planned clock times and where the timer is against the plan (on time, N minutes late or early); clicking a block jumps to it (Previous can come back). | P1 | — |

## Sounds

| ID | Requirement | Priority | Today |
| --- | --- | --- | --- |
| STUDY-13 | **Bells:** a warm, clear sound for each moment (real bell overtones that fade as a struck bell does, a small room echo, never harsh or crackling; the user asked for good sounds): a break starts, a break ends, a session ends, the day ends, 15 minutes before the finish time (only if the plan still runs then), the day starts (after waiting for the start time), the nap alarm, and still paused. Each can be turned off and given one of 7 tones (gong, chime, long fanfare, alarm beeps, two-note bell, rising notes, soft ding) with ▶ Play; one volume for all. The tones are made in the page (no sound files, nothing from the internet, `PRIV-06`). Bells are queued ahead on the audio clock, so they ring on time while the window is hidden or minimised, and the screen is kept awake while the timer runs. | P1 | — |
| STUDY-14 | **Quiet during an interview:** while a live interview runs (`INT-*`), the timer keeps running but makes no sound, so it never talks over the interviewer. After the interview, a message says what was missed ("A break started at 10:55 AM"), and the Study tab shows it until "Got it". | P1 | — |

## With the rest of Rehearse

| ID | Requirement | Priority | Today |
| --- | --- | --- | --- |
| STUDY-15 | **Study counts on Home:** the study minutes the timer runs are kept per day; a day with at least 30 minutes of study counts as practised for the Streak and the calendar (`DAILY-14`), and the calendar shows the day's study time ("3 h 40 m studied"). No new Home tile. | P1 | — |
| STUDY-16 | **Kept like all data:** the plan, the saved plans and the running timer are files in the data folder (`REL-01`), so closing and opening the app carries on where the clock says (a block that ended while the window was closed moves on by itself; bells ring only while the window is open, minimised is fine). The theme is Rehearse's (`APP-15`): study in the yellow accent, breaks in their own calm colour, both meeting WCAG AA in light and dark. | P1 | — |
| STUDY-17 | **Timers in a hidden window:** the app window is opened so Chrome does not slow its timers or sound when it is hidden or behind other windows, and lets sound start without a click, as the old timer app did (the launcher already opens it this way). | P1 | — |

## What was left out

- **Its own light/dark switch and title bar:** Rehearse's theme button and top bar do this.
- **The phone-sized single column** (520 px wide): Study uses the wide two-column layout.
- **Ubuntu's orange and aubergine colours:** Rehearse's tokens instead.
- **Reading the old app's settings** (`padhai-cfg-v2`, the old 5:00 AM start): only that app needed it.
- **Browser storage:** files in the data folder instead (`STUDY-16`).
- **The Windows build** (`~/study-session-timer-windows`): Rehearse is a Linux app.
- **The "Turn sound back on" notice** stays only as a fall-back: the app window lets sound start without a click (`STUDY-17`).

The old Study Session Timer app is not removed; the user decides later whether to keep it. Its saved plans are not copied over (they live in that app's own browser storage); the user saves them again in Study.
