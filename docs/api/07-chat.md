# Chat: streaming AI replies

Requirements: `AI-01`, `AI-02`, `AI-06` to `AI-11`, `AI-13` to `AI-17`, `AI-20`, `AI-27`, `AI-31`, `AI-32`, `AI-35`, `INT-18`, `PERF-02`, `PRIV-04`, `PRIV-07`, `SEC-05` ([../product/07-ai.md](../product/07-ai.md)).

The page builds every prompt; the backend sends it to the chosen provider with that provider's key and streams the reply back as plain text. **Today's contract is kept exactly**, so today's page works unchanged; everything new is optional.

## Endpoints

| Method and path | What it does | Requirements |
| --- | --- | --- |
| `POST /api/chat` | Send one prompt, stream the reply | `AI-01`, `AI-02`, `AI-06`, `AI-07`, `AI-08`, `AI-09`, `INT-18`, `PERF-02` |
| `DELETE /api/chat/{id}` | Stop a running call, and end it at the provider too | `AI-11`, `INT-14` |

## `POST /api/chat`

```json
{
  "provider": "gemini",
  "tier": "quick",
  "prompt": "…",
  "parts": null,
  "images": ["data:image/jpeg;base64,…"],
  "id": "chat-mj9x2k4qa7f3e-17"
}
```

| Field | Meaning |
| --- | --- |
| `provider` | The account id from `GET /api/config` (in Release 1 the provider id) |
| `tier` | `quick`, `default` or `complex`: picks the fast, main or best model and the effort low, medium or high (`AI-06`). Anything else means `default`. |
| `prompt` | The whole prompt as one text (today's form) |
| `parts` | Optional, instead of `prompt`: `[{"text": "…", "stable": true}, {"text": "…"}]`. The parts are joined in order. Parts marked `stable` are the same on every turn (instructions, plan, the topic's notes), so the server can mark them for the provider's prompt cache: Anthropic gets `cache_control` on the last stable part; other providers cache by the shared beginning on their own (`AI-27`). |
| `images` | Optional, at most 8 `data:image/(jpeg\|png\|webp);base64,…` URLs: pages of a scanned PDF (`NOTE-04`). Only for providers that can read images (`AI-09`). |
| `id` | Optional, made by the page (same rules as other ids). Needed only to stop the call with `DELETE /api/chat/{id}`. |

### Reply

- **200**, `Content-Type: text/plain; charset=utf-8`, sent in pieces as the AI writes (`AI-07`, `PERF-02`). `\u0000` characters inside the AI's text are dropped.
- Headers before the text: `X-Rehearse-Provider: <account>` and `X-Rehearse-Model: <model>`, the model that actually answered, so the interview screen and the scorecard can say which AIs and models were used (`AI-19`).
- The model is the account's `main` model for every tier; the tier sets only the effort (`AI-06`). When that model answers `rate_limited` before any text, the server tries the account's other models that worked in the last key check (`checked`, `AI-39`): the same kind first (light, full, big by name), then full, big and light, the quickest first, at most 5 more. It remembers in memory until when each model is limited (`retryAt`, or one minute when the provider does not say) and skips those. Only when all are limited does the page get `rate_limited`, with the earliest `retryAt`. Key checks (`POST /api/ai/test/{account}`) never switch models.
- A leading `<think>…</think>` block, which some open models write before the answer, is removed.
- **Error before the first byte:** a non-200 JSON reply `{code, message, reason?, retryAt?}`.
- **Error after the first byte:** the character `\u0000`, then the same JSON, then the reply ends. The page drops the unfinished text and asks the next provider (`AI-15`).
- A reply with no text at all is the error `empty_completion` (`AI-13`).

Every call is counted for its account (requests, and tokens from the provider's own count or estimated), and limit information from the provider's reply headers is stored ([06-settings-and-ai.md](06-settings-and-ai.md#usage-and-limits-ai-17-ai-31-ai-32)).

### Errors

| Code | HTTP | `reason` | When |
| --- | --- | --- | --- |
| `bad_request` | 400 | | The prompt is empty, or the JSON is not valid |
| `setup` | 400 | | The provider is not set up (no model, no base URL, Claude Code not found), or it cannot read images |
| `no_key` | 400 | | The provider needs a key and has none |
| `bad_key` | 502 | | The provider refused the key (401, 403) |
| `signed_out` | 502 | | Claude Code is signed out |
| `rate_limited` | 429 | `usage_limit` (the Claude subscription), `requests` or `tokens` | A limit was reached. `retryAt` (epoch ms) when the provider says when it opens again; the server also stores it as the account's `pausedUntil` (`AI-17`, `AI-31`). |
| `prompt_too_large` | 502 | | The prompt does not fit the model (`AI-08`, `AI-29`) |
| `refused` | 502 | | The AI declined the request |
| `empty_completion` | 502 | | The reply had no text |
| `upstream_error` | 502 | `network`, `timeout`, `server`, `not_found` or none | Anything else from the provider. `network` (the provider could not be reached) is what the page uses to notice it is offline (`AI-35`). |
| `cancelled` | 499 | | Stopped by `DELETE /api/chat/{id}` |
| `too_large` | 413 | | The body is over 40 MB |

The `message` is shown to the user (`AI-08`). It never contains a key, and it is never written to `server.log` (`PRIV-07`): the log gets only the time, the path, the provider and the code.

## `DELETE /api/chat/{id}`

Stops the call with this id: the server closes the connection to the provider, or ends the Claude Code process and its children, so the call stops using limits or money (`AI-11`). The stream, if the page still reads it, ends with `\u0000{"code":"cancelled",…}`.

Reply 204, also when the call had already finished. Closing the request from the page (aborting the fetch) also ends the call, as soon as the server next tries to write.

## How each provider is called

The same as `server.py` today, so nothing changes for the user.

| Provider | How |
| --- | --- |
| `claude-code` (`AI-02`, `PRIV-04`) | The command `claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages --model haiku\|sonnet\|opus --effort low\|medium\|high --system-prompt … --tools "" --strict-mcp-config --no-session-persistence --setting-sources project --disable-slash-commands`. The prompt (and images) go on stdin as one stream-json user message. Working folder `~/.local/share/rehearse/claude-code`. `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDECODE`, `CLAUDE_CODE_ENTRYPOINT` and `CLAUDE_CODE_SSE_PORT` are removed from its environment, so it stays on the subscription. **Never `--bare`**: it turns off the subscription login. The process is killed after 10 minutes. Text comes from `stream_event` text deltas; a `result` event with `is_error` becomes an error: sign-in words → `signed_out`, limit words → `rate_limited` with reason `usage_limit`, and `retryAt` when the message says when it resets. |
| `anthropic` | `POST {base}/v1/messages` with `stream: true`, header `anthropic-version: 2026-10-21`, `x-api-key` (or a token from `ant auth login`), `output_config.effort` from the tier, and for Opus 5 and Sonnet 5.5 models `fallbacks: "default"` with the header `anthropic-beta: server-side-fallback-2026-07-01`. If the model rejects these newer settings (a 400 that names them), it is tried once without them. A `refusal` stop reason is `refused`. |
| `openai`, `groq`, `openrouter`, `custom` | `POST {base}/chat/completions` with `stream: true` and `stream_options: {"include_usage": true}`, `Authorization: Bearer <key>` when there is a key. Images as `image_url` parts. A `content_filter` finish is `refused`. |
| `ollama` | Draft decision: Ollama's own `POST /api/chat` (the base URL without `/v1`), with `options.num_ctx` set from the prompt's size, because Ollama silently cuts a prompt that is longer than its context and its OpenAI-style endpoint cannot change that (`AI-20`). The model list still comes from `GET {base}/models`. |
| `gemini` | `POST {base}/models/{model}:streamGenerateContent?alt=sse` with the header `x-goog-api-key`. Thought parts are dropped. A block reason or a safety finish is `refused`. |

Network rules: local addresses (`127.*`, `localhost`, `::1`) are reached without a proxy; others use the system proxy settings. Connecting may take up to 30 seconds, and a reply that stops sending for 120 seconds is `upstream_error` with reason `timeout`.

HTTP errors from providers: 401 and 403 → `bad_key`; 429 → `rate_limited` (with `retryAt` from `Retry-After` or the provider's reset headers); 413, or a 400 that talks about the context length → `prompt_too_large`; 404 → `upstream_error` reason `not_found`; 5xx → `upstream_error` reason `server`.
