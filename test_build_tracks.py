import csv
import tempfile
import unittest
from pathlib import Path

from scripts.build_tracks import (
    CSV_FIELDS,
    HSK_FALLBACKS,
    HSK_LEVELS,
    build_tracks,
    lookup_or_segment,
    numbered_pinyin_to_marks,
    parse_hsk_tsv,
)


class CurriculumBuilderTests(unittest.TestCase):
    def test_pinyin_number_tones_convert_to_marks(self):
        self.assertEqual(numbered_pinyin_to_marks("ni3 hao3 liu2 lü4 ma5"), "nǐ hǎo liú lǜ ma")

    def test_hsk_tsv_parser_extracts_word_pinyin_and_translation(self):
        source = (
            "爱\t愛\t<span class='pinYinWrapper'><span class='t4'>ài</span></span>"
            "\t[sound:cmn-爱.mp3]\t<div class='meaning'><ul><li>love</li>"
            "<li>affection</li></ul></div>"
        )
        self.assertEqual(parse_hsk_tsv(source), [("爱", "ài", "love; affection")])

    def test_dictionary_segmentation_enriches_compounds_missing_as_full_entries(self):
        self.assertEqual(
            lookup_or_segment(
                "项目目标",
                {"项目": ("xiàngmù", "project"), "目标": ("mùbiāo", "goal")},
            ),
            ("xiàngmù mùbiāo", "project; goal", True),
        )

    def test_offline_build_writes_all_fallback_levels_and_exact_headers(self):
        root = Path(__file__).resolve().parent
        with tempfile.TemporaryDirectory() as temporary_directory:
            output = Path(temporary_directory)
            manifest = build_tracks(output, root / "vocabulary.csv", download=False)

            self.assertEqual(len(manifest["tracks"]), 4)
            for key, level, _title, source_level in HSK_LEVELS:
                self.assertEqual(len(HSK_FALLBACKS[source_level]), 15)
                path = output / "mandarin" / f"{key.replace('-', '_')}.csv"
                with path.open(encoding="utf-8", newline="") as source:
                    reader = csv.DictReader(source)
                    self.assertEqual(reader.fieldnames, list(CSV_FIELDS))
                    rows = list(reader)
                self.assertEqual(len(rows), 15)
                self.assertEqual({row["level"] for row in rows}, {level})

            business_path = output / "mandarin" / "grooming_beauty.csv"
            with business_path.open(encoding="utf-8", newline="") as source:
                business_rows = list(csv.DictReader(source))
            self.assertEqual(len(business_rows), 394)
            self.assertEqual(
                manifest["tracks"][-1]["title"],
                "Mandarin Project, Engineering & Grooming Vocabulary",
            )
            self.assertEqual(manifest["tracks"][-1]["levels"][0]["title"], "Full Vocabulary")


if __name__ == "__main__":
    unittest.main()
