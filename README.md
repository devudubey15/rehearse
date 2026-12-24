# Rehearse

Rehearse is an open-source Linux desktop app for practising job interviews. Add study notes or a resume, practise by speaking or typing with an AI interviewer, and review a scorecard with feedback on your answers and communication.

The app opens in a Chrome app window. Its Java backend listens on the local computer and serves the page, stores data, connects to configured AI and voice services, reads PDFs, and runs coding and SQL exercises in a sandbox.

## Status

Rehearse is in active development and is not yet a finished release. The current app page is in [`frontend-next/`](frontend-next/). Some integrations have only been tested with local fakes, not real provider accounts.

## Requirements

- Linux
- Java 17 JDK and Maven to build the backend
- Node.js 22 to build and test the page
- Google Chrome to use the desktop app and microphone
- `bubblewrap` (`bwrap`) for the Java coding and SQL exercises; without it, those exercises are unavailable
- An API key for at least one supported AI provider to conduct AI interviews

AI and optional text-to-speech services are configured by the user. Their service terms and data-use policies apply when those services receive prompts or audio-related requests.

## Build and run from a checkout

From the repository root:

```sh
node frontend-next/build.mjs
mvn -f backend/pom.xml package
java -jar backend/target/rehearse.jar \
  --frontend-dir "$PWD/frontend-next" \
  --problems-dir "$PWD/problems"
```

Open the `http://127.0.0.1:<port>/` address printed by the server in Chrome. The server binds to loopback only. Stop it with `Ctrl+C`.

The `--launch` option is intended for the installed app launcher: it opens the app window and uses the installed app's default paths. For a checkout in another location, use the explicit `--frontend-dir` and `--problems-dir` options as above.

## Tests

```sh
mvn -f backend/pom.xml test
node frontend-next/build.mjs --check
node --test frontend-next/tests/*.test.mjs
```

The end-to-end browser tests use a scratch data folder and fake AI responses; they do not need a real AI key. See [`frontend-next/README.md`](frontend-next/README.md) for browser-flow tests and test-server instructions.

## Data and privacy

The backend stores app data under `$XDG_DATA_HOME/rehearse` (by default `~/.local/share/rehearse`) and provider keys under `$XDG_CONFIG_HOME/rehearse` (by default `~/.config/rehearse`). Keep these personal data and credentials out of the repository.

The new page bundles its fonts and does not load page assets from the internet. AI and optional voice providers are external services; interview content sent to them is subject to their policies. The browser's default speech recognition may use an online service. Review the relevant settings and provider terms before use.

## Project documentation

- [`docs/product/`](docs/product/): product requirements and decisions
- [`docs/api/`](docs/api/): page-to-backend API design
- [`docs/database/`](docs/database/): file-based data layout and write rules

## License

Rehearse is licensed under the [MIT License](LICENSE). Third-party software and font notices are in [`THIRD-PARTY-NOTICES`](THIRD-PARTY-NOTICES).
