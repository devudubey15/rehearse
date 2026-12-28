# Settings, app state and AI setup

Requirements: `SETUP-01` to `SETUP-15`, `SETUP-12`, `INT-32`, `APP-15`, `PRIV-05`, `J1`, `AI-01` to `AI-20`, `AI-29`, `AI-31` to `AI-33`, `AI-36` to `AI-38`, `PRIV-08`, `SEC-05` ([../product/04-interview-setup.md](../product/04-interview-setup.md), [../product/07-ai.md](../product/07-ai.md)).

## Endpoints

| Method and path | What it does | Requirements |
| --- | --- | --- |
| `GET /api/settings` | The interview settings, or 204 the first time | `SETUP-12` |
| `PUT /api/settings` | Save the interview settings | `SETUP-01` to `SETUP-15`, `SETUP-12`, `INT-32` |
| `GET /api/app-state` | The app's small memories | `J1`, `PRIV-05`, `APP-15`, `DAILY-04` |
| `PATCH /api/app-state` | Change some of them | same |
| `GET /api/config` | The AI providers as the page may see them, and the backup list | `AI-01`, `AI-03`, `AI-05`, `AI-09`, `AI-10`, `AI-12`, `AI-33`, `PRIV-08` |
| `POST /api/config` | Save one provider's settings and key | `AI-03`, `AI-04`, `AI-05` |
| `POST /api/config/{account}/accounts` | Add one more account (key) to that account's provider | `AI-36` |
| `POST /api/config/providers` | Add the user's own AI: a name and an address | `AI-37` |
| `DELETE /api/config/{provider}/key` | Remove the saved key | `AI-03` |
| `DELETE /api/config/{provider}` | Take a provider out of the list: its key and settings go too | `AI-03`, `AI-12` |
| `GET /api/models?provider=<id>` | The provider's model list | `AI-04`, `AI-09`, `AI-29` |
| `PUT /api/ai/chain` | Save the order of the backup list | `AI-12`, `AI-20` |
| `GET /api/ai/usage` | What each provider has used today, what is left, when it refills, and which are paused | `AI-17`, `AI-31`, `AI-32`, `AI-34` |
| `PUT /api/ai/limits/{provider}` | The user's own daily limit for a provider | `AI-32` |
| `POST /api/ai/test/{account}` | Try models with one tiny call each, keep the results | `AI-38` |

## Interview settings

### `GET /api/settings`

Reply 200 with the saved settings, or 204 before anything was saved (the page then uses its defaults).

```json
{
  "type": "industry", "role": "Software Developer", "exp": "fresher", "round": "technical", "style": "professional",
  "mins": 20, "untilDone": false, "handsOn": true, "company": "", "lang": "en", "intro": true, "practice": false,
  "speed": "fast", "voiceOn": true, "voice": "", "rate": 1.0, "micOnDevice": false, "saveRecordings": true, "ask": "notes", "weak": null
}
```

The fields are the settings in [../product/04-interview-setup.md](../product/04-interview-setup.md): `type` (`notes` or `industry`, `SETUP-13`); `role`, `exp`, `round`, `company` and `intro` apply only to the Industry interview, `mins` too since 2026-12-28 (`SETUP-05`), and `handsOn` (`SETUP-15`), `ask` and `weak` only to From my notes. `untilDone` is kept in older files but not shown or used in the saved settings since then: From my notes always runs until every point is covered (`SETUP-14`), and the settings copy inside such an interview has `untilDone: true`. All are kept while the other type is chosen; `style` may be `auto` (`DAILY-04`), `speed` (`fast`, `balanced` or `best`) is kept in older files but not shown or used since 2026-12-23 (`SETUP-10`: each AI has one model), `voice` and `rate` (`SETUP-11`, `INT-32`), `micOnDevice` is Settings › Voice's switch "Recognise speech on this computer (fewer words right)", shown only when Chrome offers on-device recognition: `false` (the default, also when the field is missing, as in settings saved before 2026-12-23) uses Chrome's online recognition (`PRIV-05`), `saveRecordings` is Settings › Voice's switch "Save my answers' recordings" (`SCORE-29`, since 2026-12-28; `true`, the default, also when missing), `ask` is `notes`, `weak` or `both`, and `weak` is `null` or the weak topics (`SETUP-16`): `{"from": "scorecard" | "home" | "chosen", "ref": "<scorecard id or null>", "topics": [{"subject": "SQL", "topic": "Joins"}]}`, at most 5 topics, filled by "Practise this" (`DAILY-02`) and "Practise weak topics" (`HIST-04`). The server keeps the object as sent; the page owns its fields and defaults.

### `PUT /api/settings`

Body: the whole settings object (at most 64 KB). Reply 204. Errors: 400, 409 `not_writer`, 507.

Voice on/off and speed changed during an interview are saved here too, so they are remembered (`INT-32`). The interview itself keeps its own copy from the start ([02-interview.md](02-interview.md)).

## App state

### `GET /api/app-state`

Reply 200, always (defaults when nothing is saved):

```json
{"firstRunDone": false, "micNoticeShown": false, "theme": null, "lastType": null, "autoStyle": null}
```

- `firstRunDone`: once an AI is set up, the app opens on Home (`J1`, `DAILY-01`).
- `micNoticeShown`: the one-time voice privacy message (`PRIV-05`).
- `theme`: `light`, `dark`, or `null` to follow the computer (`APP-15`).
- `lastType`: the last interview type chosen (`SETUP-13`: "after that the app remembers your last choice").
- `autoStyle`: the level Auto style reached last, so the page can say when it changes (`DAILY-04`).

### `PATCH /api/app-state`

Body: any of the fields above. Unknown fields are kept too, so a new small memory needs no server change. Reply 200: the whole state. Errors: 400, 409 `not_writer`, 507.

## AI providers

Today's contract (the one `server.py` and the page use) stays; new fields are only added, so today's page keeps working.

### `GET /api/config`

```json
{
  "providers": [
    {
      "id": "gemini", "account": "gemini", "name": "Google Gemini", "needsKey": true, "hasKey": true,
      "base": "https://generativelanguage.googleapis.com/v1beta", "editableBase": false,
      "models": {"fast": "gemini-flash-lite", "main": "gemini-flash", "best": "gemini-pro"},
      "vision": true, "help": "Paste an API key from Google AI Studio…", "ready": true, "notReady": null,
      "free": "yes", "freeNote": "Free with a daily limit.", "keyUrl": "https://aistudio.google.com/apikey", "training": null
    }
  ],
  "chain": ["gemini", "groq", "openrouter", "ollama"],
  "freeSetup": {"main": "gemini", "backups": ["groq", "openrouter", "ollama"]}
}
```

| Field | Meaning |
| --- | --- |
| `models` | `{fast, main, best}` as today. Since 2026-12-23 each AI has one model (`AI-06`): `main` is the model every job uses, and the page saves the same model in all three. Older files may still differ; `fast` and `best` are then not used. |
| `id`, `name`, `needsKey`, `hasKey`, `base`, `editableBase`, `vision`, `help`, `ready` | As today. `hasKey` says only whether a key is saved; **the key itself is never sent to the page** (`AI-03`, `SEC-05`). |
| `account` | The account id. A provider's first account has the provider's id (`gemini`); more accounts (`AI-36`) are `<provider>.<n>` (`gemini.2`, `gemini.3`), and the user's own AIs (`AI-37`) have ids `my-<name>` (`my-together`). The backup list, usage, limits and every endpoint below that takes `{provider}` take an account id. `providers` lists every account: the providers table's order, each provider's added accounts right after it, then the user's own AIs. |
| `extra` | `true` for an added account (`gemini.2`): removing it deletes it |
| `userAdded` | `true` for the user's own AI (`AI-37`): removing it deletes it with its accounts |
| `canAddAccount` | Whether "Add another key" is offered (not for the Claude subscription and Ollama, and not past 9 accounts) |
| `checked` | What the last tests found per model (`AI-38`): `{"<model>": {"ok": true, "code": null, "at": 1766500000000}}`; `code` is `not_free`, `not_chat`, `limited`, `bad_key`, `not_found` or `error` when `ok` is false. At most 200 models are kept. |
| `limitsUrl` | Where the provider shows its limits, for providers that do not report them (Gemini), or `null` |
| `baseHint` | For an editable address, an example to show in the empty box (Cloudflare: `https://api.cloudflare.com/client/v4/accounts/<account ID>/ai/v1`), or `null` |
| `notReady` | Why it is not ready: `no_key`, `no_model`, `no_base`, `cli_missing`, or `null` (`AI-10`) |
| `check` | What the last check found (`AI-10`, 2026-12-24): `ok` (a model answered in the key check or in a real call), `not_checked` (never, or the key changed), `bad_key`, `needs_plan` (since 2026-12-24: the provider answered 402, so the account needs a subscription, a payment method or credit; the page says "Needs a plan or card"), `failed` (no model worked). The page shows "Ready" only for `ok`. |
| `limitNote` | One line on where this AI's limit comes from, with its published free limit (read on 2026-12-24), or `null` (`AI-32`) |
| `free` | `yes`, `no`, `some`, `trial` or `depends`, from the providers table (`AI-33`) |
| `freeNote` | One line for the "Free?" column |
| `limitEvery` | When the free amount comes back (`AI-42`): `day`, `month`, `once`, `minute`, `paid`, `subscription` or `none` (on this computer); `null` for an AI the user added |
| `keyUrl` | Where to get a key, for the Free setup links (`AI-33`) |
| `training` | One line on whether the free tier may use data for training (`PRIV-08`). `null` until each provider's policy has been checked during the build. |
| `chain` | The backup list: the first ready one is the main AI, the rest are backups (`AI-12`, `SETUP-10`). Empty until the user saves one; the page then uses the first ready provider. |
| `freeSetup` | The suggested free setup (`AI-33`). Draft until the AI tests decide the order (`AI-24`, `AI-26`). |

Cloudflare (`AI-40`, since 2026-12-24): the page shows an "Account ID" box and sends the address it builds; `POST /api/config` takes only `https://api.cloudflare.com/client/v4/accounts/<32 hex>/ai/v1` for it (else 400 "That is not a Workers AI address…"), and a saved address without such an ID reads as `notReady: "no_base"`. `GET /api/models?provider=cloudflare` does not call `{base}/models` (Cloudflare answers 405 there): it calls `GET https://api.cloudflare.com/client/v4/accounts/<ID>/ai/models/search?task=Text%20Generation&per_page=100&page=N` with `Authorization: Bearer <key>`, reads `result[].name` (names starting with `@`, such as `@cf/meta/llama-3.1-8b-instruct`) and the `context_window` property, and reads the next page while a page is full (at most 10 pages).

### `POST /api/config`

As today: `{"provider": "<id>", "base": "…", "models": {"fast": "…", "main": "…", "best": "…"}, "key": "…"}`. The page sends the one chosen model in all three (`AI-06`).

- `key` is optional: an empty or missing key keeps the saved one. `"key": null` is not special; a key is removed only with `DELETE /api/config/{provider}/key` (below).
- `base` is used only for providers with `editableBase` (Ollama, Other); it must start with `http://` or `https://`.
- Saved in `~/.config/rehearse/config.json`, mode 600, folder mode 700 (`SEC-05`).

Reply 200 `{"ok": true}`. Errors: 400 `bad_request` ("Unknown AI provider.", a bad base URL). Not a data-folder write, so no writer check.

### `POST /api/config/{account}/accounts`

"Add another key" (`AI-36`). Body: none (or `{}`). Adds the next account of that account's provider: `<provider>.<n>` with the smallest free `n` from 2, named "<provider name> <n>", with no key, the models of the account it was added from, and (for an editable address) its address. It goes into `chain` just after the provider's last account there (before Ollama), or at the end. Reply 200 `{"account": "gemini.2", "chain": [...]}`. Errors: 400 `bad_request` ("Unknown AI provider.", "This AI has only one account." for the Claude subscription and Ollama, "At most 9 accounts for one AI.").

### `POST /api/config/providers`

"Your own AI" (`AI-37`). Body `{"name": "Together", "base": "https://api.together.xyz/v1"}`: a name of 1 to 40 characters (not one the table already has) and an address starting with `http://` or `https://`. It is an OpenAI-compatible provider (`kind` `openai`) with an editable address, an optional key, no image reading and `free` `depends`. Its id is `my-` plus the name in small letters with other characters as `-` (`my-together`, then `my-together-2` if taken). It goes at the end of `chain` (before Ollama). Reply 200 `{"account": "my-together", "chain": [...]}`. Errors: 400 `bad_request` (no name, a name already used, a bad address, "At most 20 AIs of your own.").

### `DELETE /api/config/{provider}/key`

"Remove the saved key? Yes, remove" in AI settings (`AI-03`, decided 2026-12-22 with the AI settings design). Deletes only the key from `config.json`; base and models stay. Reply 200 `{"ok": true}` (also when no key was saved). Errors: 400 `bad_request` ("Unknown AI provider."). The provider then shows `notReady: "no_key"`.

### `DELETE /api/config/{provider}`

"Remove from list" in AI settings ("Its saved key and settings go too"): deletes the provider's key, base and models from `config.json` and takes it out of `chain`. It stays in the providers of `GET /api/config`, so "Add to list" can bring it back. For an added account (`extra`) the account is deleted, so it leaves `GET /api/config` too; for the user's own AI (`userAdded`) the AI, its name and address, and all its accounts are deleted. Reply 200 `{"chain": [...]}` as saved. Errors: 400 `bad_request` ("Unknown AI provider."). Keeping at least one AI in the list is the page's rule ("Keep at least one AI in the list."); the server allows an empty chain, as before the first save. Usage counts and paused limits stay, because they are not settings.

### `GET /api/models?provider=<id>`

As today, HTTP 200 either way: `{"models": ["…"]}` or `{"error": "…"}` (`AI-04`). New, optional: `info` with what the provider tells about each model, used to size prompts (`AI-29`) and to send images only to models that can read them (`AI-09`):

```json
{"models": ["llama-3.3-70b", "llava"], "info": {"llava": {"context": 8192, "vision": true}, "llama-3.3-70b": {"context": 131072, "vision": false}}}
```

Fields that the provider does not report are left out. `free: true` marks a model the provider says is free: OpenRouter models whose prompt and completion prices are 0, and every Groq model (Groq's free plan covers them all) (`AI-38`).

## The backup list

### `PUT /api/ai/chain`

`{"order": ["gemini", "groq", "openrouter", "ollama"]}`. Unknown ids are 400. Ollama, if present, is moved to the end, because it is the last resort (`AI-20`). Saved in `config.json` with the provider settings.

Reply 200 `{"chain": [...]}` as saved.

Switching to the next provider when a call fails is done **by the page** (`AI-13` to `AI-16`, `AI-19`): each provider gets a prompt built for its own model (`AI-29`), and the page must know which provider answered. The backend gives what the page needs for that: an error code and, for limits, `retryAt` ([07-chat.md](07-chat.md#errors)), and the paused providers below.

## Usage and limits (`AI-17`, `AI-31`, `AI-32`)

The server counts every `/api/chat` call per account and per day (the computer's local day), and remembers when a provider's limit opens again, even after a restart (`AI-17`). These counts are not secret, so they live in the data folder ([../database/01-items.md](../database/01-items.md#ai-usage)).

### `GET /api/ai/usage`

```json
{
  "today": "2026-12-21",
  "providers": [
    {"account": "gemini", "requests": 31, "tokens": 84200,
     "limit": {"requests": 250, "tokens": null, "source": "user"},
     "remaining": {"requests": 219, "tokens": null, "source": "count"},
     "resetAt": 1797877800000, "pausedUntil": null},
    {"account": "groq", "requests": 12, "tokens": 30100,
     "limit": {"requests": 1000, "tokens": 100000, "source": "provider"},
     "remaining": {"requests": 900, "tokens": 50000, "source": "provider"},
     "resetAt": 1797847260000, "pausedUntil": null},
    {"account": "claude-code", "requests": 40, "tokens": 118000, "limit": null, "remaining": null,
     "resetAt": null, "pausedUntil": 1797847800000}
  ]
}
```

- `providers`: every account in the order of `GET /api/config`, even before its first call (then with zeros).
- `requests`, `tokens`: today's counts (the computer's local day). `tokens` is the provider's own count when it sends one, else an estimate (characters ÷ 4).
- `limit`: the user's own limit when one was entered before 2026-12-24 (it wins; the page no longer has a box for it), else what the provider reported, else the provider's published free limit (OpenRouter 50 requests, SambaNova 20 requests and 200,000 tokens, Cerebras 1,000,000 tokens a day), else `null`.
- What the provider reports: `x-ratelimit-*` headers (Groq, Mistral; SambaNova's `x-ratelimit-*-requests-day` win over its per-minute ones), OpenRouter's `GET /key` (`data.free_model_daily_requests`, asked in the background at most every 5 minutes per account when this list is read; it refills at midnight UTC), and Gemini's 429 body (a `quotaId` with `PerDay` and its `quotaValue`: the daily limit, refilling at midnight Pacific).
- `limit.source`: `provider` (it reports limits, such as Groq's `x-ratelimit-*` headers or Anthropic's `anthropic-ratelimit-*` headers), `user` (entered below), `learned` (`AI-41`, since 2026-12-24: the average of the days of the last 7 on which the AI said its daily limit ran out; `limit.samples` says how many days), `published` (the list above) or `null` when unknown. Order: `user`, `provider`, `learned`, `published`.
- Learning (`AI-41`): a `rate_limited` reply is a sample when it is about a daily limit: its message mentions a day, daily, 24 hours or a free quota or allocation, or it opens again an hour or more later. A 429 that says the limit is 0 (a model outside the free plan) is not. The sample is that day's `requests` and `tokens` at that moment (the larger, when the same day has two). No request is sent only to learn a limit.
- `remaining.source`: `provider` while the provider's last report is still current (its reset time has not passed, or, without a reset time, it came today), else `count` (the limit minus today's count, never below 0). The provider's numbers can be lower than the count says when the same key is used elsewhere too. Many providers report limits per minute, not per day, so these numbers are a guide.
- `resetAt`: when the provider said it refills (while its report is current), else the next local midnight; `null` when there is no limit.
- `pausedUntil`: when a `rate_limited` error said when it opens again (`AI-17`). The page skips the provider until then, and if every provider is paused it waits until the earliest one (`AI-31`). The Claude subscription reports no remaining limit, only this (`AI-32`).

"Interviews left today" in the top bar is worked out in the page from these numbers and the measured cost of one interview (`AI-26`, `AI-34`).

### `POST /api/ai/test/{account}`

"Test" and "Find free models" in AI settings (`AI-38`). Body `{"models": ["gemini-flash", "gemini-pro"]}`: 1 to 25 model names (duplicates count once). The server sends each model one tiny prompt ("Reply with the single word OK.") through the same path as `/api/chat`, one after the other, so each try is counted in usage and any limits the provider reports are kept (`AI-32`). After a `bad_key` it stops. The optional `"worked": true` says a model of this same check already worked (the page checks one model per request): then a 401 or 403 is `no_access` (the key cannot use that model, as Cloudflare answers for paid-only models) and the check goes on. A refused model in a check never marks the other models of the account as a bad key (only a refused chat does). Reply 200:

```json
{"results": [
  {"model": "gemini-flash", "ok": true, "ms": 812},
  {"model": "gemini-pro", "ok": false, "code": "not_free", "message": "Not on the free plan."}
 ],
 "usage": {"account": "gemini", "requests": 2, "...": "the usage entry, as in GET /api/ai/usage"}}
```

`code`: `not_free` (a 429 whose message says the limit is 0, as Gemini does for models outside its free plan), `not_chat` (the provider says the model does not do chat, such as Gemini's "only supports Interactions API"), `limited` (another 429; `retryAt` when known), `bad_key`, `no_access` (see above), `needs_plan` (a 402: the account needs a subscription, a payment method or credit; `message` holds the provider's own words, the check stops there and the models not tried get the same code with `notTried: true`, and every model saved for the account becomes `needs_plan` too, because nothing works until the account is set up), `not_found`, `not_ready` (no key or address yet) or `error` (with the provider's message). The results are saved in `config.json` under the account (`checked`). Errors: 400 (unknown account, no models, more than 25).

### `PUT /api/ai/limits/{provider}`

`{"requestsPerDay": 250, "tokensPerDay": null}`: the user's own limit for a provider whose limit is not reported (`AI-32`: "the user can also enter or change each provider's limit themselves"). Each value is a whole number from 1 to 10<sup>12</sup>; `null` clears it, and a field left out stays as it was. It is saved in `data/ai-usage/<account>.json` (`userLimit`), so only the writer window may set it. Reply 200: that provider's usage entry. Errors: 400, 404 (unknown provider), 409 `not_writer` or `data_too_new`, 507.
