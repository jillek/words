import argparse
import json
from pathlib import Path
from typing import Dict, List, Optional

import librosa
import numpy as np

SAMPLE_RATE = 22050
HOP_LENGTH = 220
MIN_FREQUENCY = 65.0
MAX_FREQUENCY = 1000.0
MIN_VOICED_PROBABILITY = 0.1
MIN_VOICED_FRAMES = 5


def extract_contour(audio_path: Path) -> Optional[List[float]]:
    signal, sample_rate = librosa.load(audio_path, sr=SAMPLE_RATE, mono=True)
    if signal.size == 0:
        return None

    f0, voiced, voiced_probability = librosa.pyin(
        signal,
        fmin=MIN_FREQUENCY,
        fmax=MAX_FREQUENCY,
        sr=sample_rate,
        frame_length=1024,
        hop_length=HOP_LENGTH,
    )
    voiced_f0 = f0[
        voiced
        & (voiced_probability >= MIN_VOICED_PROBABILITY)
        & np.isfinite(f0)
        & (f0 > MIN_FREQUENCY * 1.1)
    ]
    if voiced_f0.size < MIN_VOICED_FRAMES:
        return None

    median_f0 = float(np.median(voiced_f0))
    semitones = 12.0 * np.log2(voiced_f0 / median_f0)
    return [round(float(value), 4) for value in semitones]


def parse_args() -> argparse.Namespace:
    project_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(
        description="Extract normalized voiced pitch contours from audio MP3s."
    )
    parser.add_argument(
        "--project-root",
        type=Path,
        default=project_root,
        help="Root used to create audio R2 keys (default: project directory).",
    )
    parser.add_argument(
        "--audio-dir",
        type=Path,
        default=project_root / "audio",
        help="Directory to scan recursively for MP3 files.",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=project_root / "audio" / "pitch_contours.json",
        help="Output JSON mapping R2 keys to normalized contours.",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    project_root = args.project_root.resolve()
    audio_dir = args.audio_dir.resolve()
    output_path = args.output.resolve()
    if not audio_dir.is_dir():
        raise FileNotFoundError(f"Audio directory not found: {audio_dir}")

    contours: Dict[str, Optional[List[float]]] = {}
    audio_files = sorted(audio_dir.rglob("*.mp3"))
    for audio_path in audio_files:
        try:
            r2_key = audio_path.relative_to(project_root).as_posix()
        except ValueError as error:
            raise ValueError(
                f"Audio file must be inside project root: {audio_path}"
            ) from error
        contours[r2_key] = extract_contour(audio_path)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(
        json.dumps(contours, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Wrote {len(contours)} pitch contours to {output_path}")


if __name__ == "__main__":
    main()
