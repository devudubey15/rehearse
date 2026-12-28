# Rehearse

Rehearse is an open-source Linux desktop app for practising job interviews. Add study notes or a resume, answer an AI interviewer's questions by speaking or typing, then review a scorecard with feedback on your answers and communication.

The app opens in a Chrome app window. A Java backend runs on your computer. It serves the page, saves app data, connects to the AI and optional voice services you configure, reads PDFs, and runs coding and SQL exercises in a sandbox.

## Current status

Rehearse is being developed and is not yet a finished release. The current app page is in [`frontend/`](frontend/). Some integrations have been tested with local fake services, but not with real provider accounts.

## What you need

- Linux
- Java 17 JDK and Maven to build the backend
- Node.js 22 to test the page (the page itself needs no build step)
- Google Chrome to use the desktop app and its microphone
- `bubblewrap` (`bwrap`) to run Java coding and SQL exercises. Without it, those exercises are unavailable.
- An API key for at least one supported AI provider to conduct AI interviews

You configure AI and optional text-to-speech services yourself. When those services receive prompts or audio-related requests, their terms and data-use policies apply.

## Build and run from a checkout

Run these commands from the repository root:

```sh
mvn -f backend/pom.xml package
java -jar backend/target/rehearse.jar \
  --frontend-dir "$PWD/frontend" \
  --problems-dir "$PWD/problems"
```

The server prints a local address, such as `http://127.0.0.1:<port>/`. Open that address in Chrome. The server accepts connections from this computer only. Stop it by pressing `Ctrl+C` in the terminal.

The `--launch` option is for the installed app launcher. It opens the app window and uses the installed app's default paths. If you are running the app from a checkout in a different location, use the `--frontend-dir` and `--problems-dir` options shown above.

## Run tests

```sh
mvn -f backend/pom.xml test
cd frontend && npm test
```

The end-to-end browser tests use a scratch data folder and fake AI responses, so they do not need a real AI key. For browser-flow tests and test-server instructions, see [`frontend/README.md`](frontend/README.md).

## Data and privacy

The backend stores app data in `$XDG_DATA_HOME/rehearse` (by default, `~/.local/share/rehearse`). It stores provider keys in `$XDG_CONFIG_HOME/rehearse` (by default, `~/.config/rehearse`). Do not put personal data or credentials in the repository.

The new page includes its fonts and does not load page assets from the internet. AI and optional voice providers are external services, so interview content sent to them is subject to their policies. The browser's default speech recognition may use an online service. Check the relevant settings and provider terms before using these services.

## Project layout

```text
backend/    Java 17 server, plain Maven, no framework (package com.rehearse)
  src/main/java/com/rehearse/
    Main, AppServer, Launcher   start-up, the page and its security checks, the app window
    http/  store/               routing, requests and replies; safe files in the data folder
    api/                        what every endpoint shares: Api (the route list), App, Fields, Activity
    notes/ interview/ reports/  one package per feature: its endpoints and their rules
    daily/ english/ progress/
    study/ system/ legacy/
    ai/  pdf/  run/             AI providers and chat, PDF reading, the Java and SQL sandbox
frontend/   the page: plain ES modules, no build step (see frontend/README.md)
  src/features/<name>/          <name>.screen.js, <name>.view.js (HTML), <name>.logic.js, <name>.css
  src/shared/  src/core/        parts every feature uses
problems/   the coding and SQL problem bank
tools/      bank-check: checks the problem bank without the sandbox
docs/       product, API and data design
```

## Project documentation

- [`docs/product/`](docs/product/): product requirements and decisions
- [`docs/features.md`](docs/features.md): how far each feature is, and what is left
- [`docs/api/`](docs/api/): design for communication between the page and backend
- [`docs/database/`](docs/database/): file-based data layout and write rules

## License

Rehearse is licensed under the [MIT License](LICENSE), except the optional local voice and mic in [`speech/`](speech/), which is under the [GPL-3.0-or-later](speech/LICENSE) because it uses GPL packages. Notices for third-party software and fonts are in [`THIRD-PARTY-NOTICES`](THIRD-PARTY-NOTICES).
