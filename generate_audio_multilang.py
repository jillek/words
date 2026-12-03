#!/usr/bin/env python3
"""
Multi-Language ElevenLabs Audio Generator for Vocabulary Tracks.
Supports distinct Voice IDs per language and track-based batch generation.
"""

import argparse
import csv
import logging
import os
import re
import sys
import tempfile
import time
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import requests
from dotenv import load_dotenv

DEFAULT_MODEL_ID = "eleven_v4"
DEFAULT_OUTPUT_FORMAT = "mp3_44100_128"
LANG_CODES = {
    "zh": "zh",
    "yue": "yue",
    "nl": "nl",
    "en": "en",
}

# Voice ID environment variable mapping per language
VOICE_ENV_VARS = {
    "zh": "ELEVENLABS_VOICE_ID_MANDARIN",
    "yue": "ELEVENLABS_VOICE_ID_CANTONESE",
    "nl": "ELEVENLABS_VOICE_ID_DUTCH",
    "en": "ELEVENLABS_VOICE_ID_ENGLISH",
}


def ensure_trailing_punctuation(text: str, lang: str) -> str:
    cleaned = text.strip()
    if not cleaned or cleaned.endswith(("。", "！", "？", ".", "!", "?")):
        return cleaned
    punctuation = "。" if lang.lower() in {"zh", "yue"} else "."
    return f"{cleaned}{punctuation}"


def build_tts_text(word: str, example: str, lang: str) -> str:
    punctuated_word = ensure_trailing_punctuation(word, lang)
    segments = [punctuated_word, punctuated_word]
    punctuated_example = ensure_trailing_punctuation(example, lang)
    if punctuated_example:
        segments.append(punctuated_example)
    return "\n".join(segments)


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

def get_voice_id_for_lang(lang: str, root: Path) -> Tuple[str, str]:
    load_dotenv(root / ".env", override=True)
    api_key = (os.getenv("ELEVENLABS_API_KEY") or "").strip()
    if not api_key:
        raise ValueError("Missing ELEVENLABS_API_KEY in .env")

    env_var_name = VOICE_ENV_VARS.get(lang.lower())
    if not env_var_name:
        raise ValueError(f"Unsupported language '{lang}'")
    voice_id = (os.getenv(env_var_name) or "").strip()
    if not voice_id:
        raise ValueError(
            f"Missing voice ID for language '{lang}'. Set {env_var_name} in .env"
        )
    return api_key, voice_id

def request_tts_audio(
    api_key: str,
    voice_id: str,
    text: str,
    lang: str,
    model_id: str = DEFAULT_MODEL_ID,
    output_format: str = DEFAULT_OUTPUT_FORMAT,
    timeout: int = 45,
) -> bytes:
    language_code = LANG_CODES.get(lang.lower())
    if language_code is None:
        raise ValueError(f"Unsupported language '{lang}'")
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

def process_track_csv(csv_path: Path, lang: str, dry_run: bool = False, force: bool = False) -> None:
    root = Path(__file__).resolve().parent
    if not csv_path.is_absolute():
        csv_path = root / csv_path
    logs_dir = root / "logs"
    setup_logging(logs_dir)

    api_key = ""
    voice_id = ""
    if not dry_run:
        api_key, voice_id = get_voice_id_for_lang(lang, root)
        logging.info(f"Loaded config: Lang='{lang}' -> Voice ID='{voice_id[:6]}***' from CSV '{csv_path.name}'")

    with open(csv_path, mode="r", encoding="utf-8-sig") as f:
        reader = list(csv.DictReader(f))

    logging.info(f"Found {len(reader)} items in {csv_path.name}")
    generated_count = 0

    for row in reader:
        word = (row.get("word") or "").strip()
        example = (row.get("example") or "").strip()
        audio_rel_path = (row.get("audio_file") or f"audio/{lang}/{row['id']}_{word}.mp3").strip()
        dest_file = root / audio_rel_path

        if dest_file.exists() and dest_file.stat().st_size > 0 and not force:
            continue

        logging.info(f"[{row['id']}] Generating audio for: '{word}' -> {audio_rel_path}")
        if dry_run:
            generated_count += 1
            continue

        dest_file.parent.mkdir(parents=True, exist_ok=True)
        try:
            audio_bytes = request_tts_audio(
                api_key,
                voice_id,
                build_tts_text(word, example, lang),
                lang,
            )
            with open(dest_file, "wb") as af:
                af.write(audio_bytes)
            generated_count += 1
            time.sleep(0.3)  # Gentle rate limiting
        except Exception as e:
            logging.error(f"Failed to generate for {word}: {e}")

    if dry_run:
        logging.info(f"Dry run complete! Would generate {generated_count} audio files.")
    else:
        logging.info(f"Complete! Processed {generated_count} audio files.")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Multi-language Audio Generator")
    parser.add_argument("--csv", required=True, help="Path to track CSV file")
    parser.add_argument("--lang", required=True, choices=["zh", "yue", "nl", "en"], help="Language code")
    parser.add_argument("--dry-run", action="store_true", help="Simulate generation without making API calls")
    parser.add_argument("--force", action="store_true", help="Overwrite existing audio files")
    args = parser.parse_args()

    process_track_csv(Path(args.csv), args.lang, dry_run=args.dry_run, force=args.force)
