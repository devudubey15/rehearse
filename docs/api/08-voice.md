# Voice: text-to-speech and speech-to-text services

Requirements: `VOICE-01` to `VOICE-05`, `VOICE-07`, `VOICE-08`, `VOICE-12`, `VOICE-13`, `VOICE-15` to `VOICE-17`, `ENG-07`, `SEC-05`, `PRIV-02`, `INT-18`, `INT-32` ([../product/04-interview-setup.md](../product/04-interview-setup.md#interviewer-voice-indian-and-natural)).

The browser voices (`VOICE-01`, `VOICE-02`), speech recognition in en-IN and hi-IN (`VOICE-05`), and falling back to the browser voice when a service fails (`VOICE-03`) all live in the page. The backend is needed only for the optional **voice service** (`VOICE-03`): it keeps the service's key like the AI keys, sends the interviewer's line to the service, and gives the audio back to the page.

## Services

| Id | Service | Key | Indian voices |
| --- | --- | --- | --- |
| `google` | Google Cloud Text-to-Speech | API key | en-IN, hi-IN |
| `azure` | Microsoft Azure Speech | key and region | en-IN, hi-IN (such as Neerja, Prabhat, Swara) |
| `sarvam` | Sarvam AI | API subscription key | Indian English, Hindi, Hinglish |
| `local` | Rehearse voice, on local system (`VOICE-15`, Release 2, 2026-12-28) | none | none: US English (Kokoro, Piper) |
| `deepgram` | Deepgram Aura-2 (`VOICE-13`, 2026-12-26) | the mic's Deepgram key (`stt.services.deepgram.key`), one key for both | none: English with American, British, Australian or Filipino accents |

The exact request of each service is checked against its own documentation during the build; the shapes below are what the page sees, and they stay the same whichever service is used.

## Endpoints

| Method and path | What it does | Requirements |
| --- | --- | --- |
| `GET /api/tts/config` | The services, whether each has a key, and the chosen one | `VOICE-03`, `SEC-05` |
| `POST /api/tts/config` | Save a service's key, region and chosen voice | `VOICE-03`, `SEC-05` |
| `GET /api/tts/voices?service=<id>` | The service's voices for en-IN and hi-IN, with their type and free amount (Google: only Standard, WaveNet, Neural2, Chirp 3: HD, Studio and Polyglot; never Gemini-TTS) | `VOICE-03`, `VOICE-04` |
| `POST /api/tts` | Turn one sentence into audio | `VOICE-03`, `INT-18` |
| `POST /api/tts/check/{service}` | Check one service: it speaks "Hello." (a few characters are counted) | `VOICE-08` |
| `POST /api/speech/listen` | Listen to one saved answer again on local system: its words with their times | `ENG-07`, `VOICE-17` |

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

Each service also has `limitedUntil` (`VOICE-08`), only while a limit it reported (HTTP 429) is still running: the time in ms when the app asks it again (the time the service gave, such as Retry-After or "retry in 15h26m45s", else one hour). Until then the app skips it without a request, and `POST /api/tts` with `service` set answers `rate_limited` with `retryAt` at once; `POST /api/tts/check/{service}` clears it and tries again.

Each service also has `limitEvery` (`AI-42`, `VOICE-08`): `day`, `month`, `once` or `paid`, for the tag on its row and chip; the browser voice is always `none`.

Each service also has `check`: `ok`, `not_checked` (never checked, or a new key), `bad_key` or `failed`, from the last check or the last line it spoke. Keys never come back (`SEC-05`).

`usage` (`VOICE-07`): the characters spoken this month (UTC) with the service's chosen voice type, its free amount per month (`null` when not known, as for Sarvam AI) and `stopAt`, 90% of it. Kept in `config.json` under `tts.used`: `{"<service>": {"<YYYY-MM>": {"<type>": chars}}}`, only the current and the last month. `period` is `month` for Google and Azure. For Sarvam AI (since 2026-12-24) it is `once`: `chars` counts every character since its key was saved, `free` is 33,333 (`creditInr` 100 at `inrPer1000` 3), `stopAt` 29,999, and `creditGone` is true after Sarvam AI answered `402 Payment Required`; then `POST /api/tts` does not ask it again (429 `rate_limited`, reason `free_limit`, no `retryAt`) until `POST /api/tts/check/sarvam`, which tries again, or a new key, which also sets the count to 0.

Deepgram (`VOICE-13`): `hasKey` is true when the mic's Deepgram key is saved; `usage` has `free: null` (Deepgram does not say whether its credit covers voices, so the app only counts), `spent`, the characters spoken since the key was saved (kept as `tts.services.deepgram.spent`, set to 0 by a new key), and `usdPer1000`, 0.030 (Aura-2, 2026-12-26); `creditGone` comes from the mic's Deepgram settings. The page shows one Deepgram credit bar, for the mic and the voice together, in this row (also while it is below the browser voice) and under Your mic. A new service id is added at the end of `order`, below `browser`, so it is not used until the user moves it up.

Cartesia, ElevenLabs and Smallest.ai (`VOICE-14`, 2026-12-26):

| Service | Speaks with | Voices | Free amount in `usage` |
| --- | --- | --- | --- |
| `cartesia` | `POST https://api.cartesia.ai/tts/bytes`, `Authorization: Bearer`, `Cartesia-Version: 2026-08-14`; `model_id` `sonic-3.6`, `voice.id`, MP3 44.1 kHz 128 kbps, `language` `en` or `hi`, `generation_config.speed` (0.6–1.5) | `GET /voices?language=…` (pages of 100): the voices with an `en-IN` or `hi-IN` accent | `period` `month`, `free` 20,000, `stopAt` 18,000 (the app's count) |
| `elevenlabs` | `POST https://api.elevenlabs.io/v1/text-to-speech/{voice}?output_format=mp3_44100_128`, `xi-api-key`; `model_id` `eleven_flash_v2_5`, `language_code` `en` or `hi`, `voice_settings.speed` (0.7–1.2) | `GET /v2/voices?page_size=100`, Indian accent first | `period` `month`; `chars`, `free` and `resetAt` from `GET /v1/user/subscription` (`character_count`, `character_limit`, `next_character_count_reset_unix`) when the last check or line could read it, otherwise the app's count of 10,000; `stopAt` 90% |
| `smallest` | `POST https://api.smallest.ai/waves/v1/tts`, `Authorization: Bearer`; `model` `lightning_v3.1_pro`, `voice_id`, `language` `hi` (Indian English and Hindi), `output_format` `mp3`, `sample_rate` 24000, `speed` (0.5–2) | `GET /waves/v1/lightning-v3.1-pro/get_voices`, only `tags.accent` `indian` | `period` `paid`, `free: 0`, `stopAt: null`, `chars` this month, `usdPer1000` 0.0195: it costs money from the first line and the app does not stop it |

| `speechmatics` | `POST https://preview.tts.speechmatics.com/generate/{voice}?output_format=wav_16000`, `Authorization: Bearer`, `{"text"}`; WAV; no speed; English only (a Hindi line is 400 `setup`, so the next voice speaks) | the 4 documented voices: `sarah`, `theo` (British), `megan`, `jack` (American) | `period` `once`, `chars` since the key was saved, `creditUsd` 100, `usdPer1000` 0.011, `free` 9,090,909, `stopAt` 90% |
| `gemini` | `POST https://generativelanguage.googleapis.com/v1beta/interactions`, `x-goog-api-key` (its own saved key, else the Gemini key of Settings › AI); `{"model": "gemini-3.8-flash-tts", "input": [{"type": "user_input", "content": [{"type": "text", "text", "annotations": [{"type": "speech_metadata", "style"}]}]}], "response_format": {"type": "audio"}, "generation_config": {"speech_config": [{"voice"}]}}`; the audio is the last `steps[].content[]` item of type `audio`, base64 WAV 24 kHz; the pace goes in `style` | the 30 prebuilt voices (`Kore`, `Charon`, `Puck`…) | `free: null`, `period` `day`, `perDay` 10 (the free tier's 10 requests a day, from Google's 429 reply of 2026-12-26) and `linesToday` (lines spoken today, Pacific time, kept as `tts.services.gemini.day` `{date, lines}`); `fromAi: true` when the key is the AI's |
| `gnani` | `POST https://api.vachana.ai/api/v1/tts/inference`, `X-API-Key-ID`; `{"text", "voice", "model": "timbre-v3.0", "language": "en-IN" or "hi-IN", "speed" (0.8 or 1.2, left out at 1.0), "audio_config": {"sample_rate": 24000, "container": "mp3", "bitrate": "128k"}}`; MP3 | the 34 Timbre v3.0 voices (docs.gnani.ai, no voice list endpoint) | `period` `once`, `creditInr` 5000, `inrPer1000` 1.8, `free` 2,777,778, `stopAt` 90% |
| `vartaloop` | `POST https://api.vartaloop.ai/v1/tts`, `x-api-key`; `{"text", "voice", "format": "wav", "sample_rate": 24000, "speed", "stream": false}`; WAV; the voice sets the language | `GET /v1/voices`: the Hinglish (`hi-IN+en-IN`) and Indian English (`en-IN`) voices | `period` `prepaid`, `free: 0`, `stopAt: null`, `chars` this month, `inrPer1000` 0.1, and `balanceChars` from `GET /v1/balance` (`balance_chars`) when the last check or line could read it |

Without a saved voice, the first voice of the service's list is used and saved. A `402` reply, or ElevenLabs' `quota_exceeded`, is `rate_limited` (`free_limit`) until a check or a new key; the next voice speaks.

### `POST /api/tts/config`

`{"service": "azure", "key": "…", "region": "centralindia", "voice": "en-IN-NeerjaNeural", "select": true}`. An empty or missing `key` keeps the saved one; a different key makes `check` `not_checked`. `select: true` moves the service to the top of the order, `select: false` moves `browser` to the top. `{"order": ["sarvam", "google", "browser", "azure"]}` alone saves the order (unknown names: 400). Saved in `config.json` (mode 600) next to the AI keys. A `key` for `deepgram` is saved as the mic's Deepgram key (`stt.services.deepgram.key`), never under `tts`; a different key also resets the mic's check and count, as `POST /api/stt/config` does.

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

## Mic: speech-to-text service (`VOICE-12`)

Added on 2026-12-26. Without it the page uses Chrome's own recognition and the backend is not involved. With **Deepgram** chosen, the page records the mic and sends the audio to the backend in small parts; the backend keeps one live connection to Deepgram per answer and passes the words back as they come. The key stays in the backend (`SEC-05`), and the page never talks to Deepgram itself, so the CSP keeps `connect-src 'self'`. The JDK server has no WebSocket, so the page side is plain HTTP: audio parts go up as `POST`s, and the words come down on one streamed reply, like `/api/chat`.

The exact Deepgram request (model, `language=en-IN`, interim results, word confidence, `keyterm`, the model-improvement opt-out) is checked against its documentation during the build; the shapes below are what the page sees.

| Method and path | What it does | Requirements |
| --- | --- | --- |
| `GET /api/stt/config` | The mic choice, whether Deepgram has a key, its check and the credit used | `VOICE-12`, `SEC-05` |
| `POST /api/stt/config` | Save the choice and the key | `VOICE-12`, `SEC-05` |
| `DELETE /api/stt/config/deepgram/key` | Remove the key | `VOICE-12` |
| `POST /api/stt/check/deepgram` | Check the key without sending audio | `VOICE-12` |
| `POST /api/stt/streams` | Open a live stream for one answer | `VOICE-12`, `VOICE-05` |
| `POST /api/stt/streams/{id}/audio` | Send the next part of the audio | `VOICE-12` |
| `GET /api/stt/streams/{id}/words` | The words as they come, streamed | `VOICE-12`, `VOICE-06` |
| `DELETE /api/stt/streams/{id}` | End the answer: the last words come, then the stream closes | `VOICE-12` |

### `GET /api/stt/config`

```json
{
  "use": "deepgram",
  "services": [
    {"id": "deepgram", "name": "Deepgram", "hasKey": true, "check": "ok", "keyUrl": "https://console.deepgram.com/",
     "usage": {"period": "once", "seconds": 5400, "creditUsd": 200, "usdPerMinute": 0.0061, "free": 1967213, "creditGone": false, "voiceChars": 12000, "voiceUsdPer1000": 0.03, "balanceUsd": 187.46, "balanceAt": 1797847800000}}
  ]
}
```

`use` is `chrome` (the default) or `deepgram`. `check` is `ok`, `not_checked`, `bad_key` or `failed`, as for the voice services. `usage` counts the seconds of audio sent since the key was saved (a new key sets 0); `free` is the credit in seconds at the listed rate: $0.0048 a minute for Nova-3 streaming plus $0.0013 for key terms (deepgram.com/pricing, 2026-12-26, marked as promo pricing), so $200 is about 546 hours. `balanceUsd` and `balanceAt` are there only when the last check could read the credit left (`GET /v1/projects/{id}/balances`; Deepgram does not say which keys may); otherwise the page shows the estimate. `voiceChars` and `voiceUsdPer1000` are the voice's characters since the key was saved and their price (`VOICE-13`), so the one credit bar can add both: used = seconds / 60 × `usdPerMinute` + `voiceChars` / 1000 × `voiceUsdPer1000`; left is `balanceUsd` when known, otherwise `creditUsd` − used. `creditGone` is true after Deepgram answered that the credit is empty, until a check or a new key.

### `POST /api/stt/config`

`{"use": "deepgram", "key": "…"}`. An empty or missing `key` keeps the saved one; a different key makes `check` `not_checked`. `use: "deepgram"` without a key is 400. Saved in `config.json` (mode 600) under `stt`. Reply 200 `{"ok": true}`.

### `POST /api/stt/check/deepgram`

Asks Deepgram for the key's projects (no audio, no credit used), then tries to read the credit left. A check also clears `creditGone`. Reply 200 `{"state": "ok"}` or `{"state": "bad_key" | "failed", "message": "…"}`; the state is kept as `check`.

### `POST /api/stt/streams`

```json
{"lang": "en-IN", "keyterms": ["HashMap", "load factor", "Collections"]}
```

`keyterms` (at most 50, each at most 60 characters, draft) are the topic name, its section titles and the question's technical words; never note text, the resume or answers. The backend opens the connection to Deepgram and replies 201 `{"id": "s_…"}`. Only one stream is open at a time: opening a new one closes the old one.

Errors (JSON, never 403): `no_key` 400, `bad_key` 502, `credit_gone` 402, `rate_limited` 429, `upstream_error` 502. On any error the page falls back to Chrome's recognition (`VOICE-12`).

### `POST /api/stt/streams/{id}/audio`

The body is the next part of the recording (`audio/webm;codecs=opus` from the page's `MediaRecorder`, about every 250 ms, at most 64 KiB a part). Reply 204. An unknown or closed stream is 404. A stream that gets no audio for 30 seconds is closed by the backend.

### `GET /api/stt/streams/{id}/words`

The last stream that ended can still be read, so its last words are not lost when the page asks late. A streamed reply, one JSON object per line:

```json
{"text": "a HashMap stores keys", "final": false, "words": [{"w": "a", "c": 0.99}, {"w": "HashMap", "c": 0.97}, {"w": "stores", "c": 0.62}, {"w": "keys", "c": 0.95}]}
```

`final: false` lines are guesses that the next line replaces; a `final: true` line is fixed. `c` is the word's confidence (`VOICE-06`). An error after the stream started is one line `{"error": {"code": "…", "message": "…"}}`, then the reply ends.

### `DELETE /api/stt/streams/{id}`

Tells Deepgram the answer ended. The words stream sends the last final lines and ends. Reply 204.

**Privacy:** the audio goes only to Deepgram, with the opt-out from its model improvement. A stream never writes audio or words to disk or to `server.log` (`PRIV-07`), only the time, the path and the error code. Keeping the answers' recordings is a separate request of the page (`SCORE-29`, [02-interview.md](02-interview.md#put-apiinterviewrecordingsn)).

## Rehearse voice and mic on local system (`VOICE-15` to `VOICE-17`)

Added on 2026-12-28 (Release 2). The models run in a Python helper, `speech/helper.py` in the repo, set up once with `speech/setup.sh` (`VOICE-17`). The page sees no new endpoint for speaking or for the mic: the voice is one more service in `/api/tts` (id `local`), and the mic one more choice in `/api/stt` (`use: "local"`). Only the second listen for `ENG-07` is new.

**The helper.** The backend starts `~/.local/share/rehearse/speech/venv/bin/python <repo>/speech/helper.py` when the local voice or mic is first used, with `OMP_NUM_THREADS=4`, at `nice` 10, and keeps it until it has been unused for 5 minutes (draft) or the server stops. They talk through the helper's standard input and output, one request at a time: a JSON line, then the audio bytes when there are any; the reply is a JSON line, then its bytes. The requests (written at the top of `speech/helper.py`): `ping` (which models are there), `voices`, `speak` (`voice`, `text`, `speed` → WAV), `open`, `feed` and `close` for one live mic stream (16 kHz mono 16-bit PCM in; the pieces written so far out), `listen` (a whole recording, `webm` or `pcm` → its words with times) and `quit`. Words are `{"w", "start", "end", "c"}`, `c` being the model's confidence from 0 to 1 (the lowest of the word's pieces). The mic and the voice share the one helper, so they never run at the same moment (`VOICE-17`). Its error lines are `{"ok": false, "code": "…", "message": "…"}`; nothing the user said or the helper heard goes to `server.log` (`PRIV-07`).

**Ready or not.** The engine is ready when the environment, the helper and the models are all there and the helper answers `ping`. `GET /api/system` has its line (`APP-14`, [12-system.md](12-system.md)). The first time `GET /api/tts/config` or `GET /api/stt/config` finds it ready, the backend moves `local` to the top of the voice order and sets the mic's `use` to `local`, once (kept as `speech.placed` in `config.json`); the user can change both afterwards.

**The voice.** In `GET /api/tts/config`, `local` has `hasKey: true` and `needsKey: false`, `limitEvery: "none"`, no `usage`, and `check` `ok` or `not_set_up` (with `setupCommand`, the command to run). `GET /api/tts/voices?service=local` gives the fixed list of `VOICE-15` (`kokoro:am_michael` first). `POST /api/tts` with `local` answers `audio/wav`; `rate` becomes the model's speed. A Hindi line (`lang: "hi-IN"`) is 400 `setup`, so the next voice speaks. Errors: `setup` 400 (not set up, or Hindi), `upstream_error` 502 (the helper failed, or a piece took more than 15 s, draft); the page then speaks the line with the next voice.

**The mic.** `GET /api/stt/config` lists `local` among the services (`hasKey: true`, `check` `ok` or `not_set_up`, no `usage`), and `POST /api/stt/config {"use": "local"}` chooses it. A stream works as with Deepgram (`POST /api/stt/streams`, its audio and words), but `keyterms` are ignored and `lang` must be `en-IN` (`hi-IN` is 400 `setup`, so the page uses Chrome). With `local` the page sends 16 kHz mono 16-bit PCM (`Content-Type: audio/L16; rate=16000`, from an audio worklet, about every 250 ms, 8 KB a part) instead of Opus, so nothing has to be decoded while the user speaks. The helper cuts the audio at each pause (draft: 0.6 s without speech, and a piece longer than 15 s at its quietest moment), writes each piece once, and the backend sends one `final: true` line per piece; there are no `final: false` lines. Errors before the stream: `setup` 400; after: the `upstream_error` line. On any error the page falls back to Chrome (`VOICE-16`).

### `POST /api/speech/listen`

```json
{"scorecard": "mj9x2k4qa7f3e", "n": 4}
```

The second listen of `ENG-07`: the helper listens to answer `n`'s recording of that scorecard (`SCORE-29`) and gives each word with its time in seconds. Reply 200 `{"words": [{"w": "HashMap", "start": 3.12, "end": 3.58, "c": 0.41}]}` (`c` only when the model gives it). Errors: `setup` 400 (not set up), `not_found` 404 (no such scorecard or recording), `upstream_error` 502 (the helper failed, or took longer than 60 s plus the recording's length). A word without times is left out; the helper's `text` is not sent back. The page asks for one answer at a time, the first time the scorecard is opened with recordings while the engine is set up (Settings › Voice › Your mic shows `local` with `check: "ok"`), and compares the words itself (`ENG-07`, `features/reports/clarity.logic.js`); the result is saved with `PUT /api/scorecards/{id}/clarity` ([03-scorecards.md](03-scorecards.md)).
