# ShiftLog - voice-first factory shift log

Factory workers speak what they did ("Press char pe bearing change kiya, dedh ghanta laga, ab chal raha hai") in Hindi, Tamil, Marathi, Gujarati, English or any mix. ShiftLog turns it into a structured record, reads it back in the worker's language, and saves it after a yes or no.

## Run

```bash
docker compose up --build
# open http://localhost:3000
```

No API keys are needed. Without a key the app uses the browser's speech recognition (use Chrome on Android or desktop) and a built-in rule-based extractor. Without a microphone, use the **Test** tab: tap a sample utterance or type your own.

Optional: copy `.env.example` to `.env` and set `OPENAI_API_KEY` to switch on Whisper speech-to-text and LLM extraction (better on noise and dialects). If the key is missing, those features show a "key not set" message.

Without Docker: `node server.js` (Node 20+, no dependencies).

### Cloudflare Workers

`wrangler.jsonc` deploys the app as a Worker: `public/` is served as static assets, and `/api/*` runs in `worker.mjs`, which keeps the shift log in a Durable Object (it survives restarts and redeploys). Deploy with `npx wrangler deploy`, or connect the GitHub repo in the Cloudflare dashboard (Workers Builds) so every push to `main` deploys. To turn on OpenAI features there, run `npx wrangler secret put OPENAI_API_KEY`. Try it locally with `npx wrangler dev`.

## What's in the box

| Tab | For | What it does |
| --- | --- | --- |
| Operator | Floor worker | One big Speak button, spoken read-back, yes/no by button or voice, at most two follow-ups |
| Supervisor | Shift supervisor | Today's entries, low-confidence ones first, edit fields, teach a spoken word → machine, approve shift |
| Owner | Plant manager | Daily summary, repeated problems, machines with no log, machine history, WhatsApp share |
| Test | Builder | Run sample or typed utterances, or an uploaded audio file, through the same pipeline |

## Voice flow

1. Tap Speak (beep, red pulsing button, live level meter). Auto-stops after silence, 60 s cap.
2. Speech-to-text, with the selected language as a hint but code-mixing allowed.
3. Extraction to JSON: machine, action, outcome, quantity, duration, parts, issue, per-field confidence.
4. Missing machine: ask once by voice ("कौन सी मशीन?"), twice at most.
5. Read-back in the operator's language, then Yes / No by tap or voice.
6. Yes saves. No asks again once; a second No saves as "needs review" for the supervisor.

## Noise, accents and mixed languages

- Mic opened with noise suppression, echo cancellation and auto-gain; a "too quiet or noisy" prompt when almost nothing is heard.
- Factory vocabulary and machine ids are passed to speech-to-text and the LLM.
- Number words in several languages ("char", "naalu", "chhe", "ondru") resolve to machine numbers.
- Low confidence never guesses: the app asks, or the entry goes to the supervisor.
- Supervisor corrections add a spoken-word alias that the extractor uses next time.
- Entries are queued in the browser when offline and sent when the network returns.

## Files

- `server.js` - Node HTTP server (static files + API)
- `worker.mjs`, `wrangler.jsonc` - the same app on Cloudflare Workers, data in a Durable Object
- `lib/api.js` - JSON API routes, shared by both
- `lib/extractor.js` - multilingual rule-based extraction and validation
- `lib/llm.js` - optional OpenAI speech-to-text and extraction
- `lib/i18n.js` - spoken read-back and prompts per language
- `lib/store-core.js` - entries, corrections, daily summary
- `lib/store.js` - saves the store to a JSON file (Node)
- `lib/data.js` - machines, operators, seed history
- `public/` - the mobile-first web app
- `test/extractor.test.js` - `node test/extractor.test.js`

## Known limits of this prototype

- Audio is not stored, only the transcript.
- No login: operators pick their name from a list.
- Rule-based extraction covers the demo vocabulary; use an API key for open-ended speech.
- Browser speech recognition quality for Tamil, Marathi and Gujarati varies by device.
