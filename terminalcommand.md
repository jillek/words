npm run dev


python generate_audio_multilang.py --csv public/tracks/amsterdamse_schoollijst_starter.csv --lang nl --force

python generate_audio_multilang.py --csv public/tracks/dutch_bak/peuters_kleuters_multilang.csv --lang nl --limit 10 --force

--
Here are the exact commands for `public/tracks/mandarin/hsk1-3_multilang.csv`.

Because the script automatically skips any MP3 that already exists on disk (when `--force` is omitted), `--limit N` always scans from row 1 up to row `N`, skips the ones already generated, and only generates the missing ones in that window.

### 1. First 10 Words + 10 Example Sentences (Test Check)

* **Overwrite the first 10 (use this if you already ran the old combined script on rows 1–10):**
```bash
python generate_audio_multilang.py --csv public/tracks/mandarin/hsk1-3_multilang.csv --lang zh --limit 10 --force

```


* **Skip already-generated files in the first 10:**
```bash
python generate_audio_multilang.py --csv public/tracks/mandarin/hsk1-3_multilang.csv --lang zh --limit 10

```



### 2. Batch by First `X00` Rows (Skipping Already-Done Files)

Adjust `--limit` to process in chunks (for example, `500` covers all of HSK1, `1300` covers HSK1–2, etc.) without touching files already created:

```bash
# Process up to row 500 (skips rows 1–10 if already done, generates rows 11–500)
python generate_audio_multilang.py --csv public/tracks/mandarin/hsk1-3_multilang.csv --lang zh --limit 500

# Later, increase to 1000 (skips rows 1–500, generates rows 501–1000)
python generate_audio_multilang.py --csv public/tracks/mandarin/hsk1-3_multilang.csv --lang zh --limit 1000

```

### 3. Full Run (All 2,226 Rows, Skipping Already-Done Files)

```bash
python generate_audio_multilang.py --csv public/tracks/mandarin/hsk1-3_multilang.csv --lang zh

```

*(Note: If you ever want to generate **only** missing example sentences and leave all existing word audio untouched, add `--mode example` to any of the commands above.)*

python generate_audio_multilang.py --csv public/tracks/mandarin/hsk1-3_multilang.csv --lang zh --limit 10



python generate_audio_multilang.py --csv public/tracks/dutch_bak/peuters_kleuters_multilang.csv --lang nl

python generate_audio_multilang.py --csv public/tracks/dutch_bak/peuters_kleuters_multilang.csv --lang nl --limit 10 --force

temrinal 1
cd /Users/jillekuipers/Documents/GitHub/mandarin_audio && npm run dev

terminal 2
cd /Users/jillekuipers/Documents/GitHub/mandarin_audio && npm run dev:worker