# Mandarin Audio Generator (ElevenLabs)

Generate reusable Mandarin MP3 files for vocabulary and sentence practice.

## Practice web app

The app reads `vocabulary.csv` and plays generated MP3s from `audio/`. Install
Node.js 20.19+ or 22.12+, then run these commands from the project folder on
macOS or Windows:

```sh
npm install
npm run dev
```

Open the localhost URL printed by Vite. Copy the `audio/` folder from the
computer that generated the MP3s to hear them; entries without files are shown
as unavailable. For a production build, run `npm run build` and `npm run preview`.
Build again after adding or changing CSV entries or MP3 files.

### Local Azure pronunciation assessment

Create a `.dev.vars` file with your Azure Speech key and region:

```ini
AZURE_SPEECH_KEY=your-key
AZURE_SPEECH_REGION=your-region
```

Build the app once, then start `npm run dev:worker` and `npm run dev` in
separate terminals. The Vite server proxies `/api/*` requests to the local
Worker on port 8787. `.dev.vars` is git-ignored; never commit Azure credentials.

## D1 database

Install dependencies with `bun install`, then generate and apply the local D1
schema and seed it from `vocabulary.csv`:

```sh
bun run db:generate
bun run db:migrate:local
bun run db:seed:local
```

The seed is safe to rerun and creates one Mandarin lexeme per CSV row, plus the
`gnb-mandarin` track. It registers every matching MP3: combined clips for
vocabulary entries, sentence clips for standalone rows, and any separate word
or sentence practice clips. SQL inserts are chunked below D1's 100-parameter
statement limit. Confirm the D1 database ID in `wrangler.jsonc` matches your Cloudflare
database before applying remote migrations.

The Worker uses `speech_usage` to reserve Azure pronunciation audio seconds
against monthly and per-IP daily limits. The table is ensured at request time;
apply the tracked migration before deploying with:

```sh
npx wrangler d1 migrations apply DB --remote
```

Signed-in users also have server-managed sessions and cloud-saved practice
scores. Guest practice remains available. The Worker verifies Apple and Google
identity tokens before creating a user or session; client-provided user IDs are
never trusted. Run the migrations locally or remotely before using auth:

```sh
bun run db:migrate:local
# For deployment, after checking the D1 database configured in wrangler.jsonc:
bun run db:migrate:remote
```

For local development, put the server-only values in the ignored `.dev.vars`:

```ini
AZURE_SPEECH_KEY=your-key
AZURE_SPEECH_REGION=your-region
GOOGLE_CLIENT_ID=your-google-web-client-id.apps.googleusercontent.com
APPLE_WEB_CLIENT_ID=your-apple-service-id
```

`GOOGLE_CLIENT_ID` may be a comma-separated list when Google issues ID tokens
for multiple configured OAuth audiences; the first must be the Google web
client ID. The app fetches these public client IDs from `/api/auth/config` at
runtime; do not put a client secret in either variable. Set
`APPLE_WEB_CLIENT_ID` to the Apple Service ID for web sign-in; without it the
endpoint returns the native bundle ID, which is not a substitute for a web
Service ID. `VITE_GOOGLE_CLIENT_ID` (or the existing
`VITE_GOOGLE_WEB_CLIENT_ID`) and `VITE_APPLE_WEB_CLIENT_ID` are optional
build-time overrides and must match the Worker's accepted audiences. Register
`https://littlebylittle.jillekuipers.com/auth/google/callback` as an allowed
Google web redirect URI, and configure the Apple Service ID to return to
`https://littlebylittle.jillekuipers.com/auth/apple/callback`.

Native Google sign-in additionally needs a real iOS OAuth client ID in
`ios/App/App/Info.plist` (`GIDClientID` and its URL scheme); the app intentionally
keeps placeholders there so credentials are not committed. Configure the
matching web client ID in the Worker environment. Apple Sign In
also requires the Apple capability and associated domains configured for the
app's Apple Developer identifier.

### AI Teacher

The AI Teacher is separate from flashcard practice. Open it from the practice
menu on mobile or the header on desktop. Guests can try three turns per UTC
day; preview text stays on the current screen unless the learner signs in,
when it is saved to their account. Signed-in users can resume conversations
and save teacher phrases.

Apply the new D1 migration before using the teacher, and enable the Workers AI
binding in the deployed Worker. Free accounts get five teacher turns per UTC
day; Pro accounts get 60. Free and guest speech is transcribed with Workers AI
Whisper. The first eligible spoken Free turn also uses Azure pronunciation
assessment; Pro spoken turns use Azure transcription and assessment. These
Azure calls reserve the existing speech quota. Device speech synthesis is used
for Free/guest playback; Pro playback uses Azure TTS and is limited to 60
playbacks per user per day.

Chat recordings are sent to Cloudflare Workers AI or Azure Speech, and
conversation text is sent to Workers AI. Signed-in conversation text, feedback
and saved phrases are stored in D1; recordings are not stored. Guest usage
stores a hashed IP and quota counters, not conversation content.

Teacher requests are limited to 15 seconds of audio, six previous messages,
and 220 generated tokens. The teacher uses Llama 3.3 70B because Cloudflare
lists the requested Llama 3.2 3B model as deprecated. An atomic, app-wide limit
of 8,500 estimated units
per UTC day uses `ceil(audioSeconds * 15) + 40` per attempt. Attempts count
even when a provider fails. This is an application estimate, **not
Cloudflare's actual Neuron meter or a guaranteed billing limit**: model rates,
token counts, and other account workloads differ. Monitor the Workers AI
dashboard and set account-level billing controls as appropriate. Azure TTS
usage is separate from the shared speech-to-text seconds quota.

Generate normalized voiced-pitch contours for the MP3s before seeding:

```sh
python3 -m pip install -r requirements.txt
python3 scripts/extract_pitch_contours.py
bun run db:seed:local
```

The contour JSON is written to `audio/pitch_contours.json`; the seeder stores
each contour on its matching audio asset. It recognizes the combined
`<base>.mp3`, `<base>_word.mp3`, and `<base>_sentence.mp3` variants, as well as
standalone sentence files. Clips without enough confidently voiced frames have
a `null` contour.

Import a language track from JSON containing `track` metadata and an `items`
array, where each item has a shared semantic `slug` and `scriptText`:

```sh
bun scripts/import-track.ts --local --file ./edb-k1.json
```

For example:

```json
{
  "track": {
    "slug": "edb-k1",
    "title": "EDB K1",
    "targetLangCode": "zh-HK",
    "translationLangCode": "en-US",
    "audience": "kids",
    "isFreeTier": true
  },
  "items": [
    {
      "slug": "water",
      "category": "Daily life",
      "scriptText": "水",
      "romanization": "seoi2",
      "position": 1
    }
  ]
}
```

For CSV input, provide the track metadata on the command line; the CSV needs
`slug` and `scriptText` (or `script_text`) columns:

```sh
bun scripts/import-track.ts --local --file ./bak-nl.csv \
  --slug bak-nl --title "Dutch BAK" --target-lang nl-NL \
  --translation-lang en-US --audience kids
```

Use the same concept `slug` across tracks to link language-specific lexemes.
Track imports are idempotent and chunk bulk statements below D1's parameter
limit. Use `--dry-run` to validate an input file without writing to local D1.

The first 30 vocabulary entries include starter English translations. Add or
edit translations for any entry in the app. Translation edits, favorites, and
practice marks are stored in the browser on that device, not synced or backed
up. Browser recordings stay in memory and disappear when you change words or
close the page. Microphone access requires localhost or HTTPS and permission.
Pinyin is generated automatically and may need checking for context. The beta
pitch graph uses the separately generated word or sentence clip and your local
recording. Each contour is centered on its own median pitch and stretched to
its voiced duration; this is not time-aligned or a pronunciation score. Quiet,
noisy, and unvoiced audio may not have enough reliable pitch to display.
The app does not use or expose the ElevenLabs API key.

## Project structure

- `generate_audio.py`
- `vocabulary.csv`
- `.env.example`
- `.gitignore`
- `audio/`
- `logs/`

## What the script speaks for each row

For each row, generated speech is:

1. `word`
2. pause
3. `word`
4. pause
5. `example`

For vocabulary entries, this combined listening track is preserved. The
generator also makes separate word-only and example-sentence clips for practice.
Standalone sentences have one sentence clip. Only the text for each clip is
sent to TTS; no API request is made by the web app.

The recovered source contains 317 vocabulary entries and 77 standalone
sentences. The larger numbers in its "Learning structure" section are not
present as content in these files. Existing word duplicates across categories
are retained.

## CSV format

`vocabulary.csv` columns:

- `id`
- `word`
- `example`
- `category`
- `audio_file`
- `status`

Standalone sentences use the `word` column for the full sentence and leave
`example` empty. Their `audio_file` points to the sentence clip. Existing
vocabulary audio paths and status values remain compatible.

Example row:

`001,需要,我们需要更多数据。,Business,audio/001_需要.mp3,`

## Windows PowerShell setup (VS Code)

From the `mandarin_audio` folder:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install --upgrade pip
pip install -r requirements.txt
```

## Create your `.env`

In the same folder as `generate_audio.py`, create a file named `.env` (do not commit it):

```env
ELEVENLABS_API_KEY=your_real_api_key
ELEVENLABS_VOICE_ID=your_voice_id
```

`.env` is ignored by git via `.gitignore`.

## ElevenLabs Python SDK

The `elevenlabs_client.py` helper creates a server-side ElevenLabs SDK client
and loads `ELEVENLABS_API_KEY` from the project `.env` file:

```python
from elevenlabs_client import create_elevenlabs_client

client = create_elevenlabs_client()
```

Keep the client in server-side Python code; do not expose the API key in
browser-side code.

## How to get/set `ELEVENLABS_VOICE_ID`

1. Open ElevenLabs dashboard.
2. Go to your Voices.
3. Select a voice that supports Mandarin with multilingual model usage.
4. Copy that voice's ID.
5. Put it in `.env` as `ELEVENLABS_VOICE_ID=...`.

Default model in script is `eleven_multilingual_v2`.

## Import your existing Markdown/TXT list (317 items)

If your source contains lines like:

- `- **需要** — 我们需要更多数据。`
- `- **压力** — 系统可以记录压力。`

and optional Markdown headings (`# Business`, `## Pressure Sensing`, etc.), run:

```powershell
python generate_audio.py --import-md .\your_vocab.md --import-overwrite --import-only
```

- Headings are used as `category`.
- Original Markdown file is never modified.

## Dry run (no API call, no cost)

```powershell
python generate_audio.py --dry-run
```

Dry run shows:
- how many entries would be generated
- total characters to submit
- example filenames
- TTS text preview for first 3 entries

The dry run now counts individual clips, not just entries. For an existing
collection that already has the combined tracks, use `--clips practice` to
generate only the word and sentence reference clips. The default `--clips all`
creates all missing clips, including standalone sentences. Existing nonempty
files are skipped unless `--force` is used.

On the Mac, copy the updated project files and `vocabulary.csv`, retain your
local `.env` and existing `audio/` folder, and run:

```sh
.venv/bin/python generate_audio.py --dry-run
.venv/bin/python generate_audio.py --from 1 --to 5
```

Listen to the five entries before generating the rest with
`.venv/bin/python generate_audio.py`. Check ElevenLabs credits first: generating
separate practice clips adds API requests and characters. Copy the completed
`audio/` folder to the computer running the app.

To add the standalone sentences again after a fresh Markdown import, run:

```sh
python generate_audio.py --append-sentences "Download the updated Mandarin vocabulary file.md" --import-only
```

This append is idempotent and preserves the existing CSV rows. Do not use
`--import-overwrite` unless you intend to replace existing CSV status values.

## Generate audio

Generate all missing files:

```powershell
python generate_audio.py
```

Generate first 5 items:

```powershell
python generate_audio.py --from 1 --to 5
```

Generate one ID:

```powershell
python generate_audio.py --id 23
```

Generate range:

```powershell
python generate_audio.py --from 50 --to 100
```

Generate one category:

```powershell
python generate_audio.py --category "Pressure Sensing"
```

Retry only failed rows:

```powershell
python generate_audio.py --retry-failed
```

Overwrite existing MP3s explicitly:

```powershell
python generate_audio.py --force
```

## Resume behavior

If an output file already exists and is non-empty (for example `audio/023_项目.mp3`), it is skipped by default.

This allows safe stop/resume without regenerating completed files.

## Logging and safety

- Logs written to `logs/generate_audio.log`
- Errors do not stop the whole run
- Failed rows are marked `status=failed`
- Audio is written to a temporary file and renamed only after a successful download
- Existing files are not deleted
- API key is never printed or stored in CSV/log output
