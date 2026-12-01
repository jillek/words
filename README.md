# Mandarin Audio Generator (ElevenLabs)

Generate one reusable Mandarin MP3 file per vocabulary entry for language learning.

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

The first 30 vocabulary entries include starter English translations. Add or
edit translations for any entry in the app. Translation edits, favorites, and
practice marks are stored in the browser on that device, not synced or backed
up. Browser recordings stay in memory and disappear when you change words or
close the page. Microphone access requires localhost or HTTPS and permission.
Pinyin is generated automatically and may need checking for context. Tone
shapes are illustrative, not pitch measurement or pronunciation scores.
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

Only Mandarin text is sent to TTS.

## CSV format

`vocabulary.csv` columns:

- `id`
- `word`
- `example`
- `category`
- `audio_file`
- `status`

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
