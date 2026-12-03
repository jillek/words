#!/usr/bin/env python3
"""
Multi-Language ElevenLabs Audio Generator for Vocabulary Tracks.
Generates separate word audio (audio_word) and example sentence audio (audio_example),
and updates the CSV's audio_example column automatically.
"""

import argparse
import csv
import logging
import os
import sys
import time
from pathlib import Path
from typing import Dict, List, Tuple

import requests
from dotenv import load_dotenv

DEFAULT_MODEL_ID = "eleven_v4"
DEFAULT_OUTPUT_FORMAT = "mp3_44100_128"
LANG_CODES = {
    "zh": "zh",
    "zh-cn": "zh",
    "yue": "yue",
    "zh-hk": "yue",
    "nl": "nl",
    "nl-nl": "nl",
    "en": "en",
    "en-us": "en",
    "en-gb": "en",
}

VOICE_ENV_VARS = {
    "zh": "ELEVENLABS_VOICE_ID_MANDARIN",
    "yue": "ELEVENLABS_VOICE_ID_CANTONESE",
    "nl": "ELEVENLABS_VOICE_ID_DUTCH",
    "en": "ELEVENLABS_VOICE_ID_ENGLISH",
}


def normalize_lang(raw_lang: str) -> str:
    code = LANG_CODES.get(raw_lang.strip().lower())
    if not code:
        raise ValueError(f"Unsupported language '{raw_lang}'")
    return code


def ensure_trailing_punctuation(text: str, lang: str) -> str:
    cleaned = text.strip()
    if not cleaned or cleaned.endswith(("。", "！", "？", ".", "!", "?")):
        return cleaned
    punctuation = "。" if lang.lower() in {"zh", "yue"} else "."
    return f"{cleaned}{punctuation}"


def build_word_tts_text(word: str, lang: str) -> str:
    return ensure_trailing_punctuation(word, lang)


def build_example_tts_text(example: str, lang: str) -> str:
    return ensure_trailing_punctuation(example, lang)


class ElevenLabsError(Exception):
    pass


def setup_logging(logs_dir: Path) -> None:
    logs_dir.mkdir(parents=True, exist_ok=True)
    log_file = logs_dir / "generate_audio_multilang.log"
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s | %(levelname)s | %(message)s",
        handlers=[
            logging.FileHandler(log_file, encoding="utf-8"),
            logging.StreamHandler(sys.stdout),
        ],
    )


def load_voice_config(root: Path) -> Tuple[str, Dict[str, str]]:
    load_dotenv(root / ".env", override=True)
    api_key = (os.getenv("ELEVENLABS_API_KEY") or "").strip()
    if not api_key:
        raise ValueError("Missing ELEVENLABS_API_KEY in .env")

    voices: Dict[str, str] = {}
    for lang_code, env_var in VOICE_ENV_VARS.items():
        val = (os.getenv(env_var) or "").strip()
        if val:
            voices[lang_code] = val
    return api_key, voices


def request_tts_audio(
    api_key: str,
    voice_id: str,
    text: str,
    lang: str,
    model_id: str = DEFAULT_MODEL_ID,
    output_format: str = DEFAULT_OUTPUT_FORMAT,
    timeout: int = 45,
) -> bytes:
    language_code = normalize_lang(lang)
    url = f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}?output_format={output_format}"
    headers = {
        "xi-api-key": api_key,
        "Content-Type": "application/json",
        "Accept": "audio/mpeg",
    }
    payload = {
        "text": text,
        "model_id": model_id,
        "language_code": language_code,
        "voice_settings": {
            "stability": 0.5,
            "similarity_boost": 0.75,
            "style": 0.0,
            "use_speaker_boost": True,
        },
    }
    response = requests.post(url, headers=headers, json=payload, timeout=timeout)
    if not response.ok:
        raise ElevenLabsError(f"HTTP {response.status_code}: {response.text}")
    return response.content


def resolve_dest_path(root: Path, audio_rel_path: str) -> Path:
    rel = Path(audio_rel_path)
    if rel.is_absolute():
        return rel
    if (root / "public").is_dir() and rel.parts[0] == "audio":
        return root / "public" / rel
    return root / rel


def derive_example_rel_path(word_rel_path: str) -> str:
    p = Path(word_rel_path)
    return str(p.with_name(f"{p.stem}_example{p.suffix}"))


def process_track_csv(
    csv_path: Path,
    lang: str,
    mode: str = "both",
    dry_run: bool = False,
    force: bool = False,
    limit: int = 0,
) -> None:
    root = Path(__file__).resolve().parent
    if not csv_path.is_absolute():
        csv_path = root / csv_path
    setup_logging(root / "logs")

    api_key = ""
    voices: Dict[str, str] = {}
    if not dry_run:
        api_key, voices = load_voice_config(root)

    with open(csv_path, mode="r", encoding="utf-8-sig") as f:
        dict_reader = csv.DictReader(f)
        fieldnames: List[str] = list(dict_reader.fieldnames or [])
        all_rows = list(dict_reader)

    if "audio_example" not in fieldnames:
        fieldnames.append("audio_example")

    target_rows = all_rows[:limit] if limit > 0 else all_rows
    logging.info(
        f"Processing {len(target_rows)}/{len(all_rows)} rows in {csv_path.name} (mode={mode})"
    )

    generated_word = 0
    generated_example = 0
    csv_updated = False

    for row in target_rows:
        row_lang_raw = row.get("source_lang", "") if lang.lower() == "auto" else lang
        row_lang = normalize_lang(row_lang_raw)

        word = (row.get("word") or "").strip()
        example = (row.get("example") or "").strip()

        word_rel_path = (
            row.get("audio_word")
            or row.get("audio_file")
            or f"audio/{row_lang}/{row['id']}_{word}.mp3"
        ).strip()
        if "audio_word" in row and not row["audio_word"].strip():
            row["audio_word"] = word_rel_path
            csv_updated = True

        example_rel_path = (row.get("audio_example") or "").strip()
        if example and not example_rel_path:
            example_rel_path = derive_example_rel_path(word_rel_path)
            row["audio_example"] = example_rel_path
            csv_updated = True

        voice_id = ""
        if not dry_run:
            voice_id = voices.get(row_lang, "")
            if not voice_id:
                env_var = VOICE_ENV_VARS[row_lang]
                raise ValueError(f"Missing voice ID for '{row_lang}'. Set {env_var} in .env")

        # 1. Generate Word Audio
        if mode in {"both", "word"} and word:
            dest_word = resolve_dest_path(root, word_rel_path)
            if not (dest_word.exists() and dest_word.stat().st_size > 0 and not force):
                logging.info(f"[{row['id']}] ({row_lang}) WORD: '{word}' -> {dest_word.relative_to(root)}")
                if dry_run:
                    generated_word += 1
                else:
                    dest_word.parent.mkdir(parents=True, exist_ok=True)
                    try:
                        audio_bytes = request_tts_audio(
                            api_key, voice_id, build_word_tts_text(word, row_lang), row_lang
                        )
                        with open(dest_word, "wb") as af:
                            af.write(audio_bytes)
                        generated_word += 1
                        time.sleep(0.3)
                    except Exception as e:
                        logging.error(f"Failed word audio for '{word}': {e}")

        # 2. Generate Example Sentence Audio
        if mode in {"both", "example"} and example and example_rel_path:
            dest_ex = resolve_dest_path(root, example_rel_path)
            if not (dest_ex.exists() and dest_ex.stat().st_size > 0 and not force):
                logging.info(f"[{row['id']}] ({row_lang}) SENTENCE: '{example}' -> {dest_ex.relative_to(root)}")
                if dry_run:
                    generated_example += 1
                else:
                    dest_ex.parent.mkdir(parents=True, exist_ok=True)
                    try:
                        audio_bytes = request_tts_audio(
                            api_key, voice_id, build_example_tts_text(example, row_lang), row_lang
                        )
                        with open(dest_ex, "wb") as af:
                            af.write(audio_bytes)
                        generated_example += 1
                        time.sleep(0.3)
                    except Exception as e:
                        logging.error(f"Failed sentence audio for '{word}': {e}")

    # Save updated audio_example paths back to CSV
    if csv_updated and not dry_run:
        with open(csv_path, mode="w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames)
            writer.writeheader()
            writer.writerows(all_rows)
        logging.info(f"Updated audio_example paths in {csv_path.name}")

    prefix = "Dry run complete! Would generate" if dry_run else "Complete! Generated"
    logging.info(f"{prefix} {generated_word} word files and {generated_example} sentence files.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Multi-language Audio Generator")
    parser.add_argument("--csv", required=True, help="Path to track CSV file")
    parser.add_argument(
        "--lang",
        required=True,
        choices=["auto", "zh", "yue", "nl", "en"],
        help="Language code, or 'auto' to use each row's source_lang column",
    )
    parser.add_argument(
        "--mode",
        default="both",
        choices=["both", "word", "example"],
        help="Generate 'word', 'example', or 'both' (default: both)",
    )
    parser.add_argument("--limit", type=int, default=0, help="Only process the first N rows (0 = all)")
    parser.add_argument("--dry-run", action="store_true", help="Simulate generation without making API calls")
    parser.add_argument("--force", action="store_true", help="Overwrite existing audio files")
    args = parser.parse_args()

    process_track_csv(
        Path(args.csv),
        args.lang,
        mode=args.mode,
        dry_run=args.dry_run,
        force=args.force,
        limit=args.limit,
    )