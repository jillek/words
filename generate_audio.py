import argparse
import csv
import logging
import os
import re
import sys
import tempfile
import time
from pathlib import Path
from typing import Dict, List, Tuple

import requests
from dotenv import load_dotenv

FIELDNAMES = ["id", "word", "example", "category", "audio_file", "status"]
ILLEGAL_WINDOWS_CHARS = r'[<>:"/\\|?*\x00-\x1F]'
DEFAULT_MODEL_ID = "eleven_multilingual_v2"
DEFAULT_OUTPUT_FORMAT = "mp3_44100_128"


class ElevenLabsError(Exception):
    pass


def ensure_project_dirs(root: Path) -> Tuple[Path, Path]:
    audio_dir = root / "audio"
    logs_dir = root / "logs"
    audio_dir.mkdir(parents=True, exist_ok=True)
    logs_dir.mkdir(parents=True, exist_ok=True)
    return audio_dir, logs_dir


def setup_logging(logs_dir: Path) -> None:
    log_file = logs_dir / "generate_audio.log"
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s | %(levelname)s | %(message)s",
        handlers=[
            logging.FileHandler(log_file, encoding="utf-8"),
            logging.StreamHandler(sys.stdout),
        ],
    )


def parse_id(value: str) -> int:
    value = (value or "").strip()
    if not value:
        raise ValueError("Missing id")
    return int(value)


def format_id(id_value: int) -> str:
    return f"{id_value:03d}"


def sanitize_filename_component(text: str) -> str:
    text = (text or "").strip()
    text = re.sub(ILLEGAL_WINDOWS_CHARS, "_", text)
    text = text.rstrip(" .")
    text = re.sub(r"\s+", " ", text)
    return text or "item"


def ensure_trailing_punctuation(text: str) -> str:
    cleaned = (text or "").strip()
    if not cleaned:
        return cleaned
    if cleaned[-1] in "。！？.!?":
        return cleaned
    return cleaned + "。"


def build_tts_text(word: str, example: str) -> str:
    w = ensure_trailing_punctuation(word)
    e = ensure_trailing_punctuation(example)
    return f"{w}\n{w}\n{e}"


def build_audio_rel_path(id_int: int, word: str) -> str:
    safe_word = sanitize_filename_component(word)
    return f"audio/{format_id(id_int)}_{safe_word}.mp3"


def build_audio_variants(row: Dict[str, str]) -> List[Tuple[str, str, str]]:
    audio_path = Path(row["audio_file"] or build_audio_rel_path(parse_id(row["id"]), row["word"]))
    if not row["example"]:
        return [("sentence", audio_path.as_posix(), ensure_trailing_punctuation(row["word"]))]
    word_path = audio_path.with_name(f"{audio_path.stem}_word{audio_path.suffix}")
    sentence_path = audio_path.with_name(f"{audio_path.stem}_sentence{audio_path.suffix}")
    return [
        ("combined", audio_path.as_posix(), build_tts_text(row["word"], row["example"])),
        ("word", word_path.as_posix(), ensure_trailing_punctuation(row["word"])),
        ("sentence", sentence_path.as_posix(), ensure_trailing_punctuation(row["example"])),
    ]


def load_csv_rows(csv_path: Path) -> List[Dict[str, str]]:
    if not csv_path.exists():
        raise FileNotFoundError(f"CSV not found: {csv_path}")

    rows: List[Dict[str, str]] = []
    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        if reader.fieldnames is None:
            raise ValueError("CSV has no headers")
        missing = [name for name in FIELDNAMES if name not in reader.fieldnames]
        if missing:
            raise ValueError(f"CSV missing required columns: {', '.join(missing)}")
        for row in reader:
            normalized = {name: (row.get(name, "") or "").strip() for name in FIELDNAMES}
            rows.append(normalized)
    return rows


def save_csv_rows(csv_path: Path, rows: List[Dict[str, str]]) -> None:
    with csv_path.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=FIELDNAMES)
        writer.writeheader()
        writer.writerows(rows)


def parse_markdown_vocabulary(markdown_path: Path) -> List[Dict[str, str]]:
    heading_re = re.compile(r"^\s{0,3}#{1,6}\s+(.*?)\s*$")
    bullet_bold_re = re.compile(r"^\s*[-*+]\s+\*\*(.+?)\*\*\s*(?:—|–|-|:)\s*(.+?)\s*$")
    bullet_plain_re = re.compile(r"^\s*[-*+]\s+(.+?)\s*(?:—|–|-|:)\s*(.+?)\s*$")

    category = "Uncategorized"
    items: List[Tuple[str, str, str]] = []

    with markdown_path.open("r", encoding="utf-8") as f:
        for raw_line in f:
            line = raw_line.strip()
            if not line:
                continue

            heading_match = heading_re.match(line)
            if heading_match:
                category = heading_match.group(1).strip() or "Uncategorized"
                continue

            matched = bullet_bold_re.match(line) or bullet_plain_re.match(line)
            if matched:
                word = matched.group(1).strip()
                example = matched.group(2).strip()
                if word and re.search(r"[\u3400-\u9fff\uf900-\ufaff]", example):
                    items.append((word, example, category))

    rows: List[Dict[str, str]] = []
    for idx, (word, example, cat) in enumerate(items, start=1):
        row_id = format_id(idx)
        rows.append(
            {
                "id": row_id,
                "word": word,
                "example": example,
                "category": cat,
                "audio_file": build_audio_rel_path(idx, word),
                "status": "",
            }
        )
    return rows


def import_markdown_to_csv(markdown_path: Path, csv_path: Path, overwrite: bool = False) -> int:
    if not markdown_path.exists():
        raise FileNotFoundError(f"Markdown source not found: {markdown_path}")
    if csv_path.exists() and not overwrite:
        raise FileExistsError(
            f"CSV already exists: {csv_path}. Use --import-overwrite to replace it."
        )

    rows = parse_markdown_vocabulary(markdown_path)
    if not rows:
        raise ValueError("No vocabulary rows found in markdown source.")

    save_csv_rows(csv_path, rows)
    return len(rows)


def append_standalone_sentences(markdown_path: Path, rows: List[Dict[str, str]]) -> int:
    sections = {"Project-management sentences", "FEI, AD and G&B sentences"}
    existing = {(row["category"], row["word"]) for row in rows if not row["example"]}
    next_id = max((parse_id(row["id"]) for row in rows), default=0) + 1
    category = ""
    added = 0
    with markdown_path.open("r", encoding="utf-8") as source:
        for raw_line in source:
            line = raw_line.strip()
            if line.startswith("## "):
                category = line[3:].strip()
            elif category in sections and re.search(r"[\u3400-\u9fff\uf900-\ufaff]", line) and line.endswith(("。", "！", "？", ".", "!", "?")):
                if (category, line) in existing:
                    continue
                row_id = format_id(next_id)
                rows.append({"id": row_id, "word": line, "example": "", "category": category, "audio_file": f"audio/{row_id}_sentence.mp3", "status": ""})
                existing.add((category, line))
                next_id += 1
                added += 1
    return added


def select_rows(rows: List[Dict[str, str]], args: argparse.Namespace) -> List[Dict[str, str]]:
    selected: List[Dict[str, str]] = []

    for row in rows:
        try:
            id_int = parse_id(row["id"])
        except Exception:
            continue

        if args.id is not None and id_int != args.id:
            continue
        if args.from_id is not None and id_int < args.from_id:
            continue
        if args.to_id is not None and id_int > args.to_id:
            continue
        if args.category and row["category"].strip().lower() != args.category.strip().lower():
            continue
        if args.retry_failed and row["status"].strip().lower() != "failed":
            continue

        selected.append(row)

    selected.sort(key=lambda r: parse_id(r["id"]))
    return selected


def get_credentials(root: Path) -> Tuple[str, str]:
    load_dotenv(root / ".env", override=True)
    api_key = (os.getenv("ELEVENLABS_API_KEY") or "").strip()
    voice_id = (os.getenv("ELEVENLABS_VOICE_ID") or "").strip()
    if not api_key or not voice_id:
        raise ValueError(
            "Missing ELEVENLABS_API_KEY or ELEVENLABS_VOICE_ID. Add them to .env."
        )
    return api_key, voice_id


def request_tts_audio(
    api_key: str,
    voice_id: str,
    text: str,
    model_id: str,
    timeout: int,
) -> bytes:
    url = f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}"
    headers = {
        "xi-api-key": api_key,
        "Content-Type": "application/json",
        "Accept": "audio/mpeg",
    }
    payload = {
        "text": text,
        "model_id": model_id,
        "output_format": DEFAULT_OUTPUT_FORMAT,
    }

    response = requests.post(url, headers=headers, json=payload, timeout=timeout)

    if response.status_code in (401, 403):
        raise ElevenLabsError("Authentication failed. Check API key and voice ID.")
    if response.status_code == 404:
        raise ElevenLabsError("Voice ID not found.")
    if response.status_code == 429:
        raise ElevenLabsError("RATE_LIMIT")
    if response.status_code >= 400:
        message = response.text[:300] if response.text else "Unknown error"
        raise ElevenLabsError(f"HTTP {response.status_code}: {message}")

    data = response.content
    if not data:
        raise ElevenLabsError("Empty audio response")
    return data


def write_audio_atomically(target_path: Path, audio_bytes: bytes) -> None:
    target_path.parent.mkdir(parents=True, exist_ok=True)
    temp_file = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="wb", delete=False, dir=str(target_path.parent), suffix=".tmp"
        ) as tmp:
            temp_file = Path(tmp.name)
            tmp.write(audio_bytes)

        if temp_file.stat().st_size == 0:
            raise IOError("Temporary audio file is empty")

        os.replace(temp_file, target_path)
    except Exception:
        if temp_file and temp_file.exists():
            temp_file.unlink(missing_ok=True)
        raise


def should_skip_existing(audio_path: Path, force: bool) -> bool:
    return audio_path.exists() and audio_path.stat().st_size > 0 and not force


def selected_variants(row: Dict[str, str], clips: str) -> List[Tuple[str, str, str]]:
    variants = build_audio_variants(row)
    if clips == "all":
        return variants
    if clips == "practice":
        return [variant for variant in variants if variant[0] != "combined"]
    return [variant for variant in variants if variant[0] == clips]


def run_dry_run(root: Path, selected: List[Dict[str, str]], force: bool, clips: str = "all") -> None:
    would_generate: List[Tuple[str, str, str]] = []
    skipped_existing = 0

    for row in selected:
        for variant in selected_variants(row, clips):
            if should_skip_existing(root / variant[1], force):
                skipped_existing += 1
            else:
                would_generate.append(variant)

    total_chars = sum(len(text) for _, _, text in would_generate)

    print("Dry run summary")
    print(f"Selected entries: {len(selected)}")
    print(f"Audio files to generate: {len(would_generate)}")
    print(f"Existing audio files to skip: {skipped_existing}")
    print(f"Total TTS characters to submit: {total_chars}")

    print("\nExample output files:")
    for kind, path, _ in would_generate[:6]:
        print(f"- {kind}: {path}")

    print("\nTTS text preview (first 3 entries):")
    for idx, (kind, _, text) in enumerate(would_generate[:3], start=1):
        print(f"\n[{idx}] {kind}")
        print(text)


def generate_audio(args: argparse.Namespace) -> int:
    root = Path(__file__).resolve().parent
    _, logs_dir = ensure_project_dirs(root)
    setup_logging(logs_dir)

    csv_path = root / args.csv
    rows = load_csv_rows(csv_path)

    selected = select_rows(rows, args)
    if not selected:
        print("No entries matched your filters.")
        return 0

    if args.dry_run:
        run_dry_run(root, selected, args.force, args.clips)
        return 0

    api_key, voice_id = get_credentials(root)

    generated = 0
    skipped = 0
    failed = 0
    total = len(selected)

    for index, row in enumerate(selected, start=1):
        try:
            id_int = parse_id(row["id"])
        except Exception:
            failed += 1
            logging.error("Invalid id in row: %s", row)
            continue

        word = row["word"].strip()
        example = row["example"].strip()
        if not word:
            failed += 1
            row["status"] = "failed"
            logging.error("Missing text for id=%s", row["id"])
            save_csv_rows(csv_path, rows)
            continue

        if not row["audio_file"]:
            row["audio_file"] = build_audio_rel_path(id_int, word)

        print(f"[{index}/{total}] {word}")
        row_failed = False
        variants = selected_variants(row, args.clips)
        if not variants:
            continue
        for kind, relative_path, text in variants:
            audio_path = root / relative_path
            if should_skip_existing(audio_path, args.force):
                skipped += 1
                continue

            attempt = 0
            success = False
            while attempt < args.max_retries:
                attempt += 1
                try:
                    audio_bytes = request_tts_audio(
                        api_key=api_key, voice_id=voice_id, text=text,
                        model_id=args.model_id, timeout=args.timeout,
                    )
                    write_audio_atomically(audio_path, audio_bytes)
                    generated += 1
                    success = True
                    break
                except requests.RequestException as ex:
                    wait_time = min(2 ** (attempt - 1), 30)
                    logging.warning("Network error id=%s clip=%s attempt=%s/%s: %s", row["id"], kind, attempt, args.max_retries, ex)
                    time.sleep(wait_time)
                except ElevenLabsError as ex:
                    if str(ex) == "RATE_LIMIT":
                        wait_time = min(2 ** (attempt - 1), 60)
                        logging.warning("Rate limited for id=%s clip=%s attempt=%s/%s. Backing off %ss.", row["id"], kind, attempt, args.max_retries, wait_time)
                        time.sleep(wait_time)
                        continue
                    logging.error("TTS error for id=%s clip=%s: %s", row["id"], kind, ex)
                    break
                except Exception as ex:
                    logging.error("Unexpected error for id=%s clip=%s: %s", row["id"], kind, ex)
                    break

            if not success:
                failed += 1
                row_failed = True
                logging.error("Failed to generate id=%s clip=%s audio=%s", row["id"], kind, relative_path)
            time.sleep(max(args.delay, 0))

        complete = all(should_skip_existing(root / path, False) for _, path, _ in build_audio_variants(row))
        if row_failed:
            row["status"] = "failed"
        elif complete:
            row["status"] = "generated"
        elif row["status"].lower() != "failed":
            row["status"] = "pending"
        save_csv_rows(csv_path, rows)

    print("\nDone")
    print(f"Generated: {generated}")
    print(f"Skipped: {skipped}")
    print(f"Failed: {failed}")
    return 0 if failed == 0 else 2


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Generate Mandarin vocabulary MP3 files with ElevenLabs TTS."
    )
    parser.add_argument("--csv", default="vocabulary.csv", help="Vocabulary CSV file path.")

    parser.add_argument("--id", type=int, help="Generate only one ID, e.g. --id 23")
    parser.add_argument("--from", dest="from_id", type=int, help="Start ID (inclusive)")
    parser.add_argument("--to", dest="to_id", type=int, help="End ID (inclusive)")
    parser.add_argument("--category", type=str, help="Generate one category only")
    parser.add_argument(
        "--retry-failed",
        action="store_true",
        help="Generate only rows with status=failed",
    )

    parser.add_argument("--dry-run", action="store_true", help="Preview without API calls")
    parser.add_argument("--force", action="store_true", help="Overwrite existing MP3 files")
    parser.add_argument("--clips", choices=("all", "combined", "practice", "word", "sentence"), default="all", help="Audio types to generate (practice: word and sentence)")

    parser.add_argument(
        "--delay",
        type=float,
        default=0.8,
        help="Delay in seconds between requests (default: 0.8)",
    )
    parser.add_argument(
        "--max-retries",
        type=int,
        default=5,
        help="Maximum retries per item (default: 5)",
    )
    parser.add_argument(
        "--timeout",
        type=int,
        default=45,
        help="HTTP timeout seconds per request (default: 45)",
    )
    parser.add_argument(
        "--model-id",
        default=DEFAULT_MODEL_ID,
        help=f"ElevenLabs model ID (default: {DEFAULT_MODEL_ID})",
    )

    parser.add_argument(
        "--import-md",
        type=str,
        help="Import markdown bullet list into vocabulary.csv",
    )
    parser.add_argument(
        "--append-sentences",
        type=str,
        help="Append standalone sentences from a Markdown source to the existing CSV",
    )
    parser.add_argument(
        "--import-overwrite",
        action="store_true",
        help="Allow overwriting existing CSV during --import-md",
    )
    parser.add_argument(
        "--import-only",
        action="store_true",
        help="Run import and exit",
    )

    return parser


def configure_console_utf8() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")


def main() -> int:
    configure_console_utf8()
    parser = build_arg_parser()
    args = parser.parse_args()

    root = Path(__file__).resolve().parent
    ensure_project_dirs(root)

    if args.import_md:
        markdown_path = Path(args.import_md)
        if not markdown_path.is_absolute():
            markdown_path = root / markdown_path
        csv_path = root / args.csv

        try:
            imported = import_markdown_to_csv(
                markdown_path=markdown_path,
                csv_path=csv_path,
                overwrite=args.import_overwrite,
            )
            print(f"Imported {imported} entries into {csv_path.name}")
        except Exception as ex:
            print(f"Import failed: {ex}")
            return 1

        if args.import_only and not args.append_sentences:
            return 0

    if args.append_sentences:
        markdown_path = Path(args.append_sentences)
        if not markdown_path.is_absolute():
            markdown_path = root / markdown_path
        csv_path = root / args.csv
        try:
            rows = load_csv_rows(csv_path)
            added = append_standalone_sentences(markdown_path, rows)
            if added:
                save_csv_rows(csv_path, rows)
            print(f"Added {added} standalone sentences to {csv_path.name}")
        except Exception as ex:
            print(f"Sentence import failed: {ex}")
            return 1
        if args.import_only:
            return 0

    try:
        return generate_audio(args)
    except Exception as ex:
        print(f"Error: {ex}")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
