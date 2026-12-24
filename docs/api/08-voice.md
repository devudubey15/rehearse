# Voice: text-to-speech services

Requirements: `VOICE-01` to `VOICE-05`, `VOICE-07`, `VOICE-08`, `SEC-05`, `PRIV-02`, `INT-18`, `INT-32` ([../product/04-interview-setup.md](../product/04-interview-setup.md#interviewer-voice-indian-and-natural)).

The browser voices (`VOICE-01`, `VOICE-02`), speech recognition in en-IN and hi-IN (`VOICE-05`), and falling back to the browser voice when a service fails (`VOICE-03`) all live in the page. The backend is needed only for the optional **voice service** (`VOICE-03`): it keeps the service's key like the AI keys, sends the interviewer's line to the service, and gives the audio back to the page.

## Services

| Id | Service | Key | Indian voices |
| --- | --- | --- | --- |
| `google` | Google Cloud Text-to-Speech | API key | en-IN, hi-IN |
| `azure` | Microsoft Azure Speech | key and region | en-IN, hi-IN (such as Neerja, Prabhat, Swara) |
| `sarvam` | Sarvam AI | API subscription key | Indian English, Hindi, Hinglish |

The exact request of each service is checked against its own documentation during the build; the shapes below are what the page sees, and they stay the same whichever service is used.

## Endpoints

| Method and path | What it does | Requirements |
| --- | --- | --- |
| `GET /api/tts/config` | The services, whether each has a key, and the chosen one | `VOICE-03`, `SEC-05` |
| `POST /api/tts/config` | Save a service's key, region and chosen voice | `VOICE-03`, `SEC-05` |
| `GET /api/tts/voices?service=<id>` | The service's voices for en-IN and hi-IN, with their type and free amount (Google: only Standard, WaveNet, Neural2, Chirp 3: HD, Studio and Polyglot; never Gemini-TTS) | `VOICE-03`, `VOICE-04` |
| `POST /api/tts` | Turn one sentence into audio | `VOICE-03`, `INT-18` |
| `POST /api/tts/check/{service}` | Check one service: it speaks "Hello." (a few characters are counted) | `VOICE-08` |

### `GET /api/tts/config`

```json
{
  "services": [
    {"id": "azure", "name": "Microsoft Azure Speech", "hasKey": true, "region": "centralindia", "needsRegion": true, "voice": "en-IN-NeerjaNeural", "ready": true, "keyUrl": "https://portal.azure.com/",
     "usage": {"month": "2026-12", "type": "neural", "chars": 12400, "free": 500000, "stopAt": 450000}}
  ],
  "order": ["azure", "browser", "google", "sarvam"],
  "selected": "azure"
}
```

`order` (`VOICE-08`, 2026-12-24): the three services and `browser` (the browser's own voice), in the order the user set; services below `browser` are never used. Without a saved order: the old `selected` first, then `browser`, then the rest. `selected` is the service that speaks first: the first one above `browser` with a key whose `check` is not `bad_key`; `null` when the browser voice speaks.

Each service also has `check`: `ok`, `not_checked` (never checked, or a new key), `bad_key` or `failed`, from the last check or the last line it spoke. Keys never come back (`SEC-05`).

`usage` (`VOICE-07`): the characters spoken this month (UTC) with the service's chosen voice type, its free amount per month (`null` when not known, as for Sarvam AI) and `stopAt`, 90% of it. Kept in `config.json` under `tts.used`: `{"<service>": {"<YYYY-MM>": {"<type>": chars}}}`, only the current and the last month. `period` is `month` for Google and Azure. For Sarvam AI (since 2026-12-24) it is `once`: `chars` counts every character since its key was saved, `free` is 33,333 (`creditInr` 100 at `inrPer1000` 3), `stopAt` 29,999, and `creditGone` is true after Sarvam AI answered `402 Payment Required`; then `POST /api/tts` does not ask it again (429 `rate_limited`, reason `free_limit`, no `retryAt`) until `POST /api/tts/check/sarvam`, which tries again, or a new key, which also sets the count to 0.

### `POST /api/tts/config`

`{"service": "azure", "key": "…", "region": "centralindia", "voice": "en-IN-NeerjaNeural", "select": true}`. An empty or missing `key` keeps the saved one; a different key makes `check` `not_checked`. `select: true` moves the service to the top of the order, `select: false` moves `browser` to the top. `{"order": ["sarvam", "google", "browser", "azure"]}` alone saves the order (unknown names: 400). Saved in `config.json` (mode 600) next to the AI keys.

Reply 200 `{"ok": true}`. Errors: 400 (unknown service, missing region for Azure).

### `GET /api/tts/voices?service=<id>`

Reply 200 `{"voices": [{"id": "en-IN-NeerjaNeural", "name": "Neerja", "lang": "en-IN", "gender": "female", "type": "neural", "free": 500000}]}` or, like `/api/models`, 200 `{"error": "…"}` when the list does not come. Sarvam AI has no voice list to ask for, so its list is the 37 documented speakers of its `bulbul:v3` model (`shubh` first, the default; `gender` empty, because Sarvam does not say). Since 2026-12-24 the app sends `bulbul:v3` with `language_code` (Sarvam turned `bulbul:v2` off); a saved `bulbul:v2` speaker such as `karun` is read as `shubh`.

### `POST /api/tts`

```json
{"text": "Can you explain polymorphism with an example?", "lang": "en-IN", "rate": 1.0}
```

- One sentence or a short line at a time, so the first sentence plays quickly (at most 1,000 characters).
- Without `service`, the services above `browser` are tried in order and the first that speaks answers; with `"service": "<id>"` only that one ("Hear this voice" and the check). A wrong key (Google answers 400 "API key not valid", others 401/403) marks the service `bad_key` and it is passed over until a new key is saved.
- `rate` is 0.8 to 1.3 (`SETUP-11`, `INT-32`).

Reply 200 with the audio: `Content-Type: audio/mpeg` (or `audio/wav` when the service only gives WAV). The page plays it from a `blob:` URL, which the CSP allows.

Errors (JSON): `setup` 400 (no service selected or no key), `bad_key` 502, `rate_limited` 429, `upstream_error` 502. `rate_limited` with reason `free_limit` and `retryAt` (the next month, UTC) when this line would pass 90% of the month's free amount (`VOICE-07`); the line is not sent to the service. Only lines the service turned into audio are counted. On any error the page speaks the same line with the browser voice, and the interview does not stop (`VOICE-03`).

**Privacy:** the interviewer's lines go to the chosen service, sometimes with a few words of the user's answer in them ([../product/09-quality.md](../product/09-quality.md#privacy)). Nothing is logged except the time, the path and the error code (`PRIV-07`).

### `POST /api/tts/check/{service}`

Speaks "Hello." with that service only. Reply 200 `{"state": "ok"}` or `{"state": "bad_key" | "failed", "message": "…"}`; the state is kept as the service's `check`. The page checks a service right after its key is saved, and a never-checked one once by itself when Settings › Voice opens.
