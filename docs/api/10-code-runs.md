# Code runs: Java in the sandbox, and the problem bank

Requirements: `CODE-01` to `CODE-13`, `HANDS-02` to `HANDS-04`, `SEC-08`, `PERF-05`, `APP-14` ([../product/05-live-interview.md](../product/05-live-interview.md#coding-round)).

"Run" and "Submit" do in the background what you would do in a terminal: compile with `javac`, then run with `java`. They just happen inside the `bubblewrap` (`bwrap`) sandbox (`CODE-05`, `CODE-06`, `SEC-08`). The user's code and the AI's reference solution **only** ever run there. Without `bwrap`, nothing runs: Run and Submit are off (`CODE-10`).

## Endpoints

| Method and path | What it does | Requirements |
| --- | --- | --- |
| `GET /api/run/status` | Whether code can run here, and if not, why | `CODE-10`, `SQL-05`, `APP-14` |
| `POST /api/run/java` | Compile and run Java on tests: Run, Submit, or checking a reference solution | `CODE-02`, `CODE-03`, `CODE-05`, `CODE-06`, `CODE-13`, `HANDS-04`, `SEC-08`, `PERF-05` |
| `GET /api/problems` | The problem bank's list | `CODE-01`, `CODE-11`, `SQL-01`, `SQL-06` |
| `GET /api/problems/{id}` | One whole problem | `CODE-01`, `CODE-11`, `SQL-06` |

Runs store nothing: the page keeps the code and the last results in the ongoing interview ([02-interview.md](02-interview.md)), so no writer role is needed.

## `GET /api/run/status`

```json
{"sandbox": true, "java": true, "javac": true, "sql": true, "reason": null, "install": null}
```

When `sandbox` is false, `reason` says why (`"bubblewrap is not installed"`, `"bubblewrap cannot create a sandbox on this computer"`) and `install` gives the command to show, such as `sudo apt install bubblewrap` (`CODE-10`), for the package manager the computer has (apt, dnf, pacman or zypper). When bubblewrap is there but fails, `detail` carries its first error line, for the System check (`APP-14`). Without `javac`, `reason` is `"The Java compiler (javac) was not found"` and `install` gives the JDK package. The server checks on the first request, and again when asked with `?recheck=1`. `sql` is true when the sandbox and Java work and the H2 classes are there ([11-sql.md](11-sql.md)).

## `POST /api/run/java`

```json
{
  "mode": "run",
  "code": "import java.util.*;\npublic class Main { public static void main(String[] a) { … } }",
  "tests": [
    {"id": "s1", "input": "3\n1 2 3\n", "expected": "6\n"},
    {"id": "h1", "input": "0\n\n", "expected": "0\n", "hidden": true}
  ],
  "checker": "tokens",
  "timeMs": 2000,
  "scale": null
}
```

| Field | Meaning |
| --- | --- |
| `mode` | `run` (sample tests only, `CODE-05`), `submit` (all tests, and the complexity measurement when `scale` is given), or `reference` (the AI's reference solution on all tests, to drop wrong tests, `CODE-03`, `HANDS-04`). The server runs exactly the tests it is sent; `mode` decides only what is measured and reported. |
| `code` | One Java file, at most 200,000 characters. The file is named after its `public class` (usually `Main`); the class with `main` is run. |
| `tests` | At most 100. `input` goes to standard input; `expected` is compared with standard output. At most 4 MB in all. |
| `checker` | How output is compared: `exact` (after removing trailing spaces on each line and trailing empty lines, the default), `tokens` (words compared one by one, any spacing), `float` (like `tokens`, numbers within 1e-6), `lines-unordered` (the same lines in any order) |
| `timeMs` | Time limit per test, 100 to 10,000 (default 2,000, `SEC-08` draft) |
| `scale` | Only with `submit`: `{"generator": "<Java source of a class Gen whose main(String[] args) prints the input for size n = args[0]>", "sizes": [1000, 10000, 100000], "timeMs": 10000}` (`CODE-13`). The generator runs in the sandbox too. |

### Reply 200

```json
{
  "compile": {"ok": true, "ms": 930, "errors": []},
  "tests": [
    {"id": "s1", "status": "pass", "output": "6\n", "ms": 41},
    {"id": "h1", "status": "runtime_error", "output": "", "ms": 38,
     "error": "java.lang.ArrayIndexOutOfBoundsException: Index 0 out of bounds for length 0", "line": 7}
  ],
  "passed": 1,
  "total": 2,
  "complexity": null
}
```

- A compile error gives `compile.ok: false` and `errors: [{"line": 12, "message": "';' expected"}]`, and no tests run (`CODE-05`).
- A test's `status`: `pass`, `wrong`, `time_limit` ("Time limit exceeded"), `memory_limit`, `output_limit`, or `runtime_error` (with the exception's first line and the line number in the user's code).
- `ms` is the time inside the program, without the JVM's own start-up, so it is fair to the code. One JVM runs all the tests one after another; each test loads the code with a fresh class loader, so static fields start fresh. After a time or memory limit, or `System.exit`, a new sandbox runs the tests left.
- `System.exit(0)` ends the test normally; any other exit code is a `runtime_error` ("The program called System.exit(3).").
- `output` is cut at 64 KB. The output limit is 64 KB, or twice the test's expected output when that is bigger (at most 8 MB), so a test that must print a lot can pass.
- Code with no `main` method gives `compile.ok: false` with "No main method found…". The class run is the public class, else the first class that has `main`.
- The page decides what to show: for hidden tests only how many passed and the input of the first failure (`CODE-05`).
- `complexity` (only with `scale`): `{"points": [{"n": 1000, "ms": 3}, {"n": 10000, "ms": 21}, {"n": 100000, "ms": 260}], "estimate": "O(n log n)", "slope": 1.1}`. The estimate comes from how the time grew from size to size: each size runs at least 3 times with the same class loader, and up to 10 while it has taken under 1.5 seconds; the fastest run counts (the first ones warm up the JIT), and each run starts after a garbage collection. The time on a tiny input (the first size ÷ 100) is the fixed part of every run (starting the code, reading the input); it is taken away from every size (at most 90% of the fastest), so it does not make the growth look slower. Then each candidate (O(1), O(log n), O(n), O(n log n), O(n²), O(n² log n), O(n³), O(2ⁿ) for small n) gets its best constant c in time ≈ c · f(n), and the closest on a log scale wins; no other number is fitted, because with three sizes it would fit the noise. `slope` is the slope of log(time − fixed part) over log(n). Times under 2 ms are noise and left out; when fewer than two sizes are left, the estimate is "too fast to measure". A generator that does not compile or fails gives `error` and no estimate; so does code that fails at a size. The screen calls it an estimate, because JVM warm-up and the computer's speed make times vary (`CODE-13`). If a size breaks its time limit, the larger sizes are not tried and the estimate says "too slow at n = 100000".

Errors: 400 (bad JSON, no code, too many tests, a bad field), 413 (code over 200,000 characters, tests over 4 MB), 503 `sandbox_missing` (with the reason and the install command in the message), 500 `sandbox_failed` (bubblewrap stopped working after the check).

One run uses the processor fully for a few seconds, so the server runs one request at a time and queues the next (they are short, `PERF-05`: under 5 seconds for the sample tests including the compile).

## The sandbox (`SEC-08`)

Every compile and every run is its own `bwrap` call:

- **No network:** all namespaces are new (`--unshare-all`), so the only network is an empty loopback.
- **No home folder, no other files:** only the system libraries (`/usr/lib` and its siblings, `/lib`, `/lib64`, never `/usr/bin` or `/etc`), the JDK's own folder, and **one empty work folder** are visible. A JDK under `/usr` keeps its path (and the files in `/etc` it links to are mounted too); any other JDK, such as one in the home folder, is mounted at `/jdk`, so no home path shows; all are read-only except the work folder while compiling. `/tmp` is a small private tmpfs.
- **Limits** (drafts): 20 seconds to compile, 2 seconds per test, 256 MB for the program's heap, 64 KB of output, 256 threads and processes (set with `ulimit` by `/bin/sh` inside the sandbox, so only the sandbox's own processes count), no core files, a 64 MB `/tmp`, a 64 MB stack for `main` (deep recursion works). When time is up, the whole sandbox is killed, so every process inside ends with it (`--die-with-parent`, its own process namespace).
- A clean environment (`--clearenv`), a new session (`--new-session`, so it cannot type into the terminal), and the work folder deleted afterwards.

## The problem bank (`CODE-11`, `SQL-06`)

The bank comes with the app (it is not user data): `problems/coding/<id>.json` and `problems/sql/<id>.json` in the project, installed under `~/.local/share/rehearse/app/problems/` ([../product/10-data.md](../product/10-data.md#where-the-data-lives)). Every problem is written in our own words; ideas may come from LeetCode, Codeforces or CodeChef, but never their text, and the app never downloads anything (`CODE-12`).

### `GET /api/problems`

Query (all optional): `kind=coding|sql`, `topic=<topic>`, `exp=fresher|1-3|3-6|6+`, `difficulty=easy|medium|hard`, `exclude=<id>,<id>` (recently done problems, `CODE-01`).

Reply 200: `{"problems": [{"id": "two-sum-pairs", "kind": "coding", "title": "…", "difficulty": "easy", "topics": ["arrays", "hashing"], "exp": ["fresher", "1-3"], "solveMinutes": 20}]}`.

### `GET /api/problems/{id}`

Reply 200: the whole problem, including the hidden tests and the reference solutions (they stay out of the interview screen and show in the scorecard, `CODE-03`, `SCORE-11`). Its shape is in [../database/01-items.md](../database/01-items.md#problem-bank). Errors: 404.
