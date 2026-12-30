# Rehearse

Rehearse is an open-source Linux desktop app for practising job interviews. Add your study notes or a resume, answer an AI interviewer by speaking or typing, and get a scorecard that shows what you got right, how well you explained it, and the English mistakes to fix. Daily practice then brings your weak questions and mistakes back until they stick.

The app opens in a Chrome app window. A Java backend runs on your computer: it serves the page, keeps your data in one local folder, talks to the AI and voice services you choose, reads PDFs, and runs coding and SQL exercises in a sandbox.

![Home: scores over time, the revision list, the streak calendar](docs/images/home.png)

## What it does

- **Two kinds of interview.** *From my notes* asks about the notes you tick (Markdown, text or PDF) until every key point is covered. *Industry interview* is a real-style round for a role and experience level: Screening, Technical, Coding, System design, HR, Managerial or Mixed.
- **A real interviewer.** It asks follow-up questions built from your own words, never reads questions out of your notes, and never cuts you off. Repeat and "Say it simpler" are always there.
- **Voice or text.** The interviewer speaks (browser voices, online voice services, or a voice on your own computer), and you answer with the mic or the keyboard.
- **Coding and SQL rounds.** Java problems and SQL queries from the project's own problem bank, run in a `bubblewrap` sandbox with no network. Submit checks hidden tests and measures complexity.
- **Scorecard.** A score per question and per area (technical, how you explain, English), the top things to work on, "Since last time", and a fix for each weak answer.
- **Daily practice.** Fix my mistakes right after an interview, a revision session for weak questions (they return after 1, 3 and 7 days), Explain practice, English patterns, My answers and My stories for HR rounds, a streak calendar and progress charts.
- **Study timer** with bells and a day plan, and themes in light and dark.
- **Free AI.** Works with free tiers (Google Gemini, Groq, OpenRouter, Cohere, Cloudflare and more) in a backup chain: when one AI reaches its limit, the next one answers.

![An interview: the question, the answer box and the transcript](docs/images/interview.png)

## Current status

Rehearse is under active development, not a finished release, but it is used for daily practice. The free AI providers above are used with real accounts; some other providers and voice services have only been tested against local fake services. There is no installer yet (see "Run it" below).

## What you need

- Linux
- Java 17 JDK and Maven, to build the backend
- Google Chrome: the app window, and the mic (in Chromium, answers are typed)
- `bubblewrap` (`bwrap`), for the coding and SQL exercises. Without it, those exercises are off.
- An AI to run the interviews: one free API key is enough (for example Google Gemini or Groq). Settings › AI has a "Free setup" with links to get keys. The Claude Code app (your Claude subscription) and Ollama on your own computer need no key.
- Node.js 22, only to run the page's tests (the page itself has no build step)
- Optional: Python 3, for the voice and mic that run on your own computer (`speech/`, below)

## Run it

From the repository root:

```sh
mvn -f backend/pom.xml package
java -jar backend/target/rehearse.jar \
  --frontend-dir "$PWD/frontend" \
  --problems-dir "$PWD/problems"
```

The server prints a local address such as `http://127.0.0.1:<port>/`. Open it in Google Chrome. The server only accepts connections from your own computer. Stop it with `Ctrl+C`.

`--launch` is what a desktop launcher runs: it reuses a running server or starts one in the background, then opens the app in its own Chrome window. The server stops by itself after 15 minutes without use. An `install.sh` that adds the launcher, the menu entry and the icon is planned; until then, run the commands above.

### Optional: voice and mic on your own computer

[`speech/`](speech/) adds a free voice for the interviewer (Kokoro and Piper, American English) and a mic that turns your answers into text without the internet (NVIDIA Parakeet, English). `speech/setup.sh` asks first, then makes a Python environment and gets about 0.9 GB of models into `~/.local/share/rehearse/speech/`. Settings › Voice then offers them. See [`speech/README.md`](speech/README.md).

## Run the tests

```sh
mvn -f backend/pom.xml test
cd frontend && npm test
```

The browser tests drive a whole interview against the jar on a scratch data folder with fake AI replies, so they need no AI key. See [`frontend/README.md`](frontend/README.md).

![A scorecard: verdict, top things to work on, score by area](docs/images/scorecard.png)

## Data and privacy

- All your data stays on your computer, one small JSON file per item, in `$XDG_DATA_HOME/rehearse/data` (by default `~/.local/share/rehearse/data`). To back up, copy that folder. Settings › Data folder shows the path.
- API keys are kept apart in `$XDG_CONFIG_HOME/rehearse/config.json` (by default `~/.config/rehearse/config.json`), readable only by you. They are never sent back to the page.
- Your spoken answers are recorded so you can listen to them on the scorecard (about 7 MB an hour). They stay in the data folder, are deleted with their scorecard, and can be turned off in Settings › Voice.
- `server.log` holds only error types, times and request paths, never your notes, answers, prompts or keys.
- The page loads nothing from the internet (its fonts are included). What goes out goes to the AI and voice services you set up, and their terms apply. Chrome's default speech recognition is an online Google service; the mic on your own computer (above) is not.
- Do not put personal data or keys in the repository.

## Project layout

```text
backend/      Java 17 server, plain Maven and Jackson, no framework (package com.rehearse)
  src/main/java/com/rehearse/
    app/        start-up and wiring: the server, security filters, the launcher
    controller/ one controller per area: reads the request, calls a service, writes the reply
    service/    the rules
    repository/ the data folder and config.json
    model/      data shapes and the AI provider list
    provider/   one class per outside service: ai/, voice/, mic/
    sandbox/    Java and SQL runs inside bubblewrap
    worker/     PDF reading in its own process
    storage/    safe writes, the trash for Undo, data migrations
    common/     HTTP, errors, JSON, logging and other shared code
frontend/     the page: plain ES modules, no build step (see frontend/README.md)
  src/features/<name>/   <name>.screen.js, <name>.view.js, <name>.logic.js, <name>.css
  src/shared/ src/core/  parts every feature uses
problems/     the coding and SQL problem bank, written in our own words
speech/       optional voice and mic on your own computer (Python, GPL)
tools/        bank-check: checks the problem bank without the sandbox
docs/         product, API and data design
```

## Documentation

- [`docs/product/`](docs/product/): what to build, with a requirement ID for each feature
- [`docs/features.md`](docs/features.md): the status of every requirement, and what is left
- [`docs/api/`](docs/api/): every endpoint between the page and the backend
- [`docs/database/`](docs/database/): the data folder's layout and write rules

## License

Rehearse is under the [MIT License](LICENSE), except [`speech/`](speech/), which is under the [GPL-3.0-or-later](speech/LICENSE) because it uses GPL packages; the backend only talks to it through standard input and output. Notices for third-party software and fonts are in [`THIRD-PARTY-NOTICES`](THIRD-PARTY-NOTICES).
