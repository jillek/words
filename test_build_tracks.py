import csv
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts.build_tracks import (
    CSV_FIELDS,
    KENNISNET_LISTS,
    CANTONESE_FALLBACKS,
    DUTCH_BAK_FALLBACKS,
    HSK_FALLBACKS,
    HSK_LEVELS,
    _kennisnet_rows,
    build_tracks,
    load_dutch_bak_sources,
    lookup_or_segment,
    numbered_pinyin_to_marks,
    parse_hsk_tsv,
    parse_kennisnet_themes,
    parse_kennisnet_word_list,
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

    def test_all_cantonese_and_dutch_fallback_words_have_examples(self):
        self.assertTrue(
            all(
                example
                for levels in (CANTONESE_FALLBACKS, DUTCH_BAK_FALLBACKS)
                for words in levels.values()
                for _word, _phonetic, _translation, example, _icon in words
            )
        )
        boom = next(
            row
            for row in DUTCH_BAK_FALLBACKS["groep1_basis"]
            if row[0] == "boom"
        )
        self.assertEqual(boom[3], "De vogel zit in de boom.")

    def test_kennisnet_word_parser_reads_letter_groups_and_skips_toc(self):
        source = """<div id="mw-content-text">
<div id="toc"><h2>Inhoud</h2><p>Niet meenemen</p></div>
<h2><span>A</span></h2><p><a>appel</a>, aap, <b>aardbei</b></p>
<h2>B</h2><p>boom, bal</p>
</div>"""
        self.assertEqual(
            parse_kennisnet_word_list(source),
            ["appel", "aap", "aardbei", "boom", "bal"],
        )

    def test_kennisnet_theme_parser_uses_most_specific_heading(self):
        source = """<div id="mw-content-text">
<h2>Natuur</h2><h3>Fruit</h3><p>appel, peer</p>
<h2>Sociaal</h2><h3>Gevoelens</h3><p>blij, verdrietig</p>
</div>"""
        self.assertEqual(
            parse_kennisnet_themes(source),
            {
                "appel": "Fruit",
                "peer": "Fruit",
                "blij": "Gevoelens",
                "verdrietig": "Gevoelens",
            },
        )

    def test_kennisnet_rows_add_examples_and_theme_icons(self):
        rows, themed_count = _kennisnet_rows(
            ["appel (rood fruit)", "brandweer", "onbekend"],
            {"appel": "Fruit", "brandweer": "Brandweer"},
            "groep1_basis",
            "Groep 1 Basis",
        )
        self.assertEqual([row["icon"] for row in rows], ["🍎", "🚒", ""])
        self.assertEqual(rows[0]["example"], "Kijk, dit is appel.")
        self.assertEqual(rows[0]["word"], "appel (rood fruit)")
        self.assertEqual(themed_count, 2)

    def test_kennisnet_download_failure_falls_back_to_starter_data(self):
        with patch(
            "scripts.build_tracks.fetch_url", side_effect=OSError("offline")
        ):
            words, themes, warnings = load_dutch_bak_sources(download=True)
        self.assertEqual((words, themes), ({}, {}))
        self.assertTrue(warnings)
        self.assertIn("using starter lists", warnings[0])

    def test_build_uses_unified_dutch_csv_without_rewriting_it(self):
        root = Path(__file__).resolve().parent
        with tempfile.TemporaryDirectory() as temporary_directory:
            output = Path(temporary_directory)
            combined_path = output / "dutch_bak" / "peuters_kleuters.csv"
            combined_path.parent.mkdir(parents=True)
            with combined_path.open("w", encoding="utf-8", newline="") as target:
                writer = csv.DictWriter(target, fieldnames=CSV_FIELDS)
                writer.writeheader()
                for index, (key, title, _slug, _count) in enumerate(KENNISNET_LISTS):
                    writer.writerow({
                        "id": f"nl-{key}-001",
                        "word": f"word-{index}",
                        "phonetic": "",
                        "translation": "meaning",
                        "example": "Example sentence.",
                        "level": title,
                        "category": "toddler",
                        "icon": "🌳" if index % 2 == 0 else "",
                        "audio_file": f"audio/dutch_bak/{key}/001.mp3",
                    })
            original_content = combined_path.read_bytes()

            manifest = build_tracks(output, root / "vocabulary.csv", download=False)

            dutch_track = next(
                track for track in manifest["tracks"] if track["id"] == "dutch-bak"
            )
            self.assertEqual(
                {level["file"] for level in dutch_track["levels"]},
                {"dutch_bak/peuters_kleuters.csv"},
            )
            self.assertEqual(combined_path.read_bytes(), original_content)
            self.assertTrue(manifest["build"]["dutchUsesUnifiedCsv"])
            self.assertFalse(manifest["build"]["dutchUsesOriginalStarterLists"])
            self.assertEqual(
                manifest["build"]["dutchWordCounts"],
                {key: 1 for key, _title, _slug, _count in KENNISNET_LISTS},
            )

    def test_offline_build_writes_all_fallback_levels_and_exact_headers(self):
        root = Path(__file__).resolve().parent
        with tempfile.TemporaryDirectory() as temporary_directory:
            output = Path(temporary_directory)
            manifest = build_tracks(output, root / "vocabulary.csv", download=False)

            self.assertEqual(len(manifest["tracks"]), 4)
            for path in output.rglob("*.csv"):
                with path.open(encoding="utf-8", newline="") as source:
                    self.assertEqual(csv.DictReader(source).fieldnames, list(CSV_FIELDS), path)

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
            with (root / "vocabulary.csv").open(
                encoding="utf-8-sig", newline=""
            ) as source:
                source_examples = {
                    row["id"]: row["example"] or ""
                    for row in csv.DictReader(source)
                }
            self.assertEqual(
                {
                    row["id"].removeprefix("business-"): row["example"]
                    for row in business_rows
                },
                source_examples,
            )
            for track_directory in ("cantonese", "dutch_bak"):
                for path in (output / track_directory).glob("*.csv"):
                    with path.open(encoding="utf-8", newline="") as source:
                        rows = list(csv.DictReader(source))
                    self.assertTrue(all(row["example"] for row in rows), path)
            dutch_track = next(
                        track for track in manifest["tracks"] if track["id"] == "dutch-bak"
            )
            self.assertEqual(
                        [level["id"] for level in dutch_track["levels"]],
                        [key for key, _title, _slug, _count in KENNISNET_LISTS],
            )
            self.assertTrue(manifest["build"]["dutchUsesOriginalStarterLists"])
            for key, _title, _slug, _count in KENNISNET_LISTS:
                        dutch_path = output / "dutch_bak" / f"{key}.csv"
                        with dutch_path.open(encoding="utf-8", newline="") as source:
                            self.assertEqual(len(list(csv.DictReader(source))), 15)
            self.assertEqual(
                manifest["tracks"][-1]["title"],
                "Mandarin Project, Engineering & Grooming Vocabulary",
            )
            self.assertEqual(manifest["tracks"][-1]["levels"][0]["title"], "Full Vocabulary")


if __name__ == "__main__":
    unittest.main()
