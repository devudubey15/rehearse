# SQL runs on H2

Requirements: `SQL-01` to `SQL-07`, `SCORE-13`, `SEC-08`, `PERF-05` ([../product/05-live-interview.md](../product/05-live-interview.md#sql-query)).

A query runs on a small database that comes with the app: H2 in MySQL mode (draft, `SQL-05`), inside the same `bwrap` sandbox as Java code (`SEC-08`). Each data set gets a **fresh** in-memory database, so `UPDATE`, `DELETE` and `CREATE` can run too and nothing breaks between runs (`SQL-04`). H2 is only for practice queries: the app's own data never lives in it ([../product/10-data.md](../product/10-data.md#where-the-data-lives)).

## Endpoints

| Method and path | What it does | Requirements |
| --- | --- | --- |
| `POST /api/run/sql` | Run a query (and the reference query) on one or more data sets, and compare | `SQL-04`, `SQL-05`, `SQL-06`, `SCORE-13` |

Whether SQL can run is in `GET /api/run/status` (`sql`, [10-code-runs.md](10-code-runs.md#get-apirunstatus)): true when the sandbox and Java work and the H2 classes are found. Problems come from `GET /api/problems?kind=sql`.

## `POST /api/run/sql`

```json
{
  "mode": "submit",
  "schema": "CREATE TABLE employee (id INT PRIMARY KEY, name VARCHAR(50), salary DECIMAL(10,2), dept_id INT);",
  "datasets": [
    {"id": "sample", "sql": "INSERT INTO employee VALUES (1,'Asha',50000,1),(2,'Ravi',60000,1);"},
    {"id": "ties", "sql": "INSERT INTO employee VALUES (1,'Asha',60000,1),(2,'Ravi',60000,1);", "hidden": true},
    {"id": "empty", "sql": "", "hidden": true}
  ],
  "query": "SELECT MAX(salary) FROM employee WHERE salary < (SELECT MAX(salary) FROM employee)",
  "reference": "SELECT DISTINCT salary FROM employee ORDER BY salary DESC LIMIT 1 OFFSET 1",
  "ordered": false,
  "check": null,
  "timeMs": 2000
}
```

| Field | Meaning |
| --- | --- |
| `mode` | `run` (the page sends only the sample data), `submit` (sample and hidden data), or `reference` (only the reference query, to check an AI-made problem: it must run without error on every data set, `SQL-06`). Default `run` |
| `schema` | The `CREATE TABLE` statements, run first on every data set (required) |
| `datasets` | 1 to 20, each `{id?, sql, hidden?}`. Each is run on a fresh database: schema, then its `sql`. `id` defaults to `d1`, `d2`…; `hidden` is for the page only. Schema and data together at most 4 MB |
| `query` | The user's query: one statement, at most 20,000 characters; a closing `;` is fine. Not needed in `reference` mode |
| `reference` | The reference query (one statement); its result is the expected result (`SQL-06`) |
| `ordered` | Row order counts only when the problem asks for an order (`SQL-04`). Default `false` |
| `check` | For a query that changes data (such as "Delete the duplicate rows"): a `SELECT` run after the query and after the reference, whose results are compared instead. Without a check, a query that returns no rows is compared by how many rows it changed (`updated`) |
| `timeMs` | Time limit per query, 100 to 10,000 (default 2,000, `SQL-05` draft) |

"One statement" follows H2's own rules, because H2 would run every statement it is given: a `;` outside strings (`'it''s'`), quoted names (`` `a;b` ``, `"a;b"`) and comments (`--`, `/* */`), followed by more SQL, is refused. H2 has no backslash escapes and no `#` comments.

### Reply 200

```json
{
  "results": [
    {"id": "sample", "status": "pass",
     "yours": {"columns": ["max(salary)"], "rows": [["50000.00"]], "truncated": false},
     "expected": {"columns": ["salary"], "rows": [["50000.00"]], "truncated": false}},
    {"id": "ties", "status": "wrong",
     "yours": {"columns": ["max(salary)"], "rows": [[null]], "truncated": false},
     "expected": {"columns": ["salary"], "rows": [], "truncated": false}},
    {"id": "empty", "status": "error", "error": "Column \"salry\" not found; SQL statement: …",
     "expected": {"columns": ["salary"], "rows": [], "truncated": false}}
  ],
  "passed": 1,
  "total": 3
}
```

- `status`: `pass`, `wrong`, `error` (the database's message, shown as it is, `SQL-04`), or `time_limit` (`error` is then "Time limit exceeded (2 s)").
- `expected` shows next to an error too. When the reference itself fails on a data set (a broken problem), that data set is `error` with "The reference query failed on this data, so it cannot be checked: …".
- A query that returns no rows (and has no `check`) shows `{"columns": [], "rows": [], "truncated": false, "updated": 2}`.
- Column names come in lower case, as MySQL shows them.
- Values are sent as text (`null` for NULL), at most 1,000 rows per table (`truncated` when more, `SQL-05`). Comparing reads up to 10,000 rows, so a difference after row 1,000 still counts.
- **Comparing** (`SQL-04`): column names and aliases do not count, but the number of columns does; row order counts only when `ordered`; numbers compare by value to 6 decimal places, so 50000 and 50000.00 are the same; NULL equals NULL but not empty text; duplicate rows count.
- With `mode: "reference"`, only `expected` is filled, `status` is `pass` or `error`/`time_limit`, and any `error` means the problem cannot be used (`SQL-06`).

Errors: 400 (more than one statement, no schema, no query, no reference, no data sets or more than 20, a bad `timeMs`), 413 `too_large` (a query over 20,000 characters, data over 4 MB), 503 `sandbox_missing` (without the sandbox, Run and Submit are off, `SQL-05`), 500 `sandbox_failed` (bubblewrap is there but could not start).

## The database

- H2 2.4.240, URL `jdbc:h2:mem:;MODE=MySQL;DATABASE_TO_LOWER=TRUE;NON_KEYWORDS=VALUE,YEAR,MONTH,DAY,USER`: MySQL mode, names in lower case as MySQL shows them, and `value`, `year`, `month`, `day` and `user` work as column names, as in MySQL.
- Works as in MySQL (`SQL-05`): `LIMIT … OFFSET`, `IFNULL`, `COALESCE`, `CASE`, backticks, joins, `GROUP BY`/`HAVING`, subqueries, CTEs (`WITH`, `WITH RECURSIVE`), window functions (`ROW_NUMBER`, `RANK`, `DENSE_RANK`, `LAG`…), `GROUP_CONCAT`, `CAST(x AS DOUBLE)`. NULLs sort first in ascending order and last in descending order, as in MySQL.
- Does **not** work in H2, so the bank's problems never need it: `DATE_FORMAT`, `IF()`, MySQL's two-argument `DATEDIFF(a, b)`, `DIV`, multi-table `DELETE t1 FROM t1 JOIN …`, `CAST(x AS CHAR)` (gives one character). An unquoted column named `key` fails (it is reserved in MySQL too). If a user writes one of these, H2's error shows as it is.
- Each run starts a sandboxed Java process (`SqlHarness`) with H2 inside; for every data set it makes a fresh in-memory database, runs `schema` and the data with H2's `RUNSCRIPT`, then the query. The database is gone when the process ends.
- The reference query and the user's query run in **separate** sandboxes and folders, so the user's query cannot read the reference. The work folder is read-only inside the sandbox; files elsewhere (`/etc`, the home folder) are not there, so `FILE_READ` and `CSVWRITE` fail.
- The query gets 2 seconds; the whole run (all data sets) is killed after 20 seconds. After a time limit the process stops and a new one runs the data sets left. Java and SQL runs take turns (one at a time).
- The sandbox gets the H2 classes read-only at `/rh/h2`: the H2 jar when the server runs from Maven's classes, or the server's own jar, which has H2 inside.
