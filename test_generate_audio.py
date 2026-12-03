import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from generate_audio import append_standalone_sentences, build_arg_parser, build_audio_variants, generate_audio, load_csv_rows, parse_markdown_vocabulary, save_csv_rows
from generate_audio_multilang import (
    DEFAULT_MODEL_ID,
    build_tts_text,
    get_voice_id_for_lang,
    process_track_csv,
    request_tts_audio,
)


class AudioVariantsTests(unittest.TestCase):
    def test_variants_keep_combined_and_add_separate_references(self):
        row = {"id": "001", "word": "需要", "example": "我们需要更多数据。", "audio_file": "audio/001_需要.mp3"}
        self.assertEqual(
            build_audio_variants(row),
            [
                ("combined", "audio/001_需要.mp3", "需要。\n需要。\n我们需要更多数据。"),
                ("word", "audio/001_需要_word.mp3", "需要。"),
                ("sentence", "audio/001_需要_sentence.mp3", "我们需要更多数据。"),
            ],
        )

    def test_all_csv_entries_match_mandarin_source(self):
        root = Path(__file__).resolve().parent
        rows = load_csv_rows(root / "vocabulary.csv")
        source = parse_markdown_vocabulary(root / "Download the updated Mandarin vocabulary file.md")
        words = [row for row in rows if row["example"]]
        self.assertEqual(len(words), 317)
        self.assertEqual([(row["word"], row["example"]) for row in words], [(row["word"], row["example"]) for row in source])
        self.assertTrue(all(len(build_audio_variants(row)) == 3 for row in words))
        expected = list(words)
        append_standalone_sentences(root / "Download the updated Mandarin vocabulary file.md", expected)
        self.assertEqual([(row["category"], row["word"]) for row in rows if not row["example"]], [(row["category"], row["word"]) for row in expected if not row["example"]])

    def test_standalone_sentences_are_complete_and_idempotent(self):
        root = Path(__file__).resolve().parent
        rows = [row for row in load_csv_rows(root / "vocabulary.csv") if row["example"]]
        source = root / "Download the updated Mandarin vocabulary file.md"
        self.assertEqual(append_standalone_sentences(source, rows), 77)
        self.assertEqual(append_standalone_sentences(source, rows), 0)
        self.assertEqual(len(rows), 394)
        self.assertEqual(build_audio_variants(rows[-1])[0][0], "sentence")

    def test_import_ignores_english_notes(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "vocabulary.md"
            source.write_text("# Words\n- **需要** — 我们需要更多数据。\n# Notes\n- 200 project - management sentences\n", encoding="utf-8")
            rows = parse_markdown_vocabulary(source)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["word"], "需要")

    def test_existing_combined_audio_is_preserved_when_generating_references(self):
        root = Path(__file__).resolve().parent
        row = load_csv_rows(root / "vocabulary.csv")[0]
        with tempfile.TemporaryDirectory() as directory:
            project = Path(directory)
            save_csv_rows(project / "vocabulary.csv", [row])
            combined = project / row["audio_file"]
            combined.parent.mkdir(parents=True)
            combined.write_bytes(b"existing")
            args = build_arg_parser().parse_args(["--delay", "0"])
            with patch("generate_audio.__file__", str(project / "generate_audio.py")), patch("generate_audio.setup_logging"), patch("generate_audio.get_credentials", return_value=("key", "voice")), patch("generate_audio.request_tts_audio", return_value=b"new") as request:
                self.assertEqual(generate_audio(args), 0)
            self.assertEqual(combined.read_bytes(), b"existing")
            self.assertEqual(request.call_count, 2)
            self.assertEqual(load_csv_rows(project / "vocabulary.csv")[0]["status"], "generated")
            self.assertTrue(all((project / path).exists() for _, path, _ in build_audio_variants(row)))

    def test_partial_clip_run_keeps_failed_status_for_missing_clips(self):
        root = Path(__file__).resolve().parent
        row = load_csv_rows(root / "vocabulary.csv")[0]
        row["status"] = "failed"
        with tempfile.TemporaryDirectory() as directory:
            project = Path(directory)
            save_csv_rows(project / "vocabulary.csv", [row])
            args = build_arg_parser().parse_args(["--clips", "word", "--delay", "0"])
            with patch("generate_audio.__file__", str(project / "generate_audio.py")), patch("generate_audio.setup_logging"), patch("generate_audio.get_credentials", return_value=("key", "voice")), patch("generate_audio.request_tts_audio", return_value=b"new"):
                self.assertEqual(generate_audio(args), 0)
            self.assertEqual(load_csv_rows(project / "vocabulary.csv")[0]["status"], "failed")

    def test_multilang_dry_run_uses_repo_root_and_needs_no_credentials(self):
        with tempfile.TemporaryDirectory() as directory:
            project = Path(directory)
            csv_path = project / "public" / "tracks" / "hsk1_starter.csv"
            csv_path.parent.mkdir(parents=True)
            csv_path.write_text(
                "id,track,level,word,phonetic,translation,example,icon,audio_file\n"
                "001,hsk,1,水,shuǐ,water,我想喝水。,droplet,audio/zh/001_水.mp3\n",
                encoding="utf-8",
            )
            with patch("generate_audio_multilang.__file__", str(project / "generate_audio_multilang.py")), \
                 patch("generate_audio_multilang.get_voice_id_for_lang", side_effect=AssertionError("dry run read credentials")):
                process_track_csv(Path("public/tracks/hsk1_starter.csv"), "zh", dry_run=True)

            self.assertFalse((project / "audio" / "zh" / "001_水.mp3").exists())

    def test_multilang_request_forces_dutch_language_and_uses_neutral_style(self):
        response = type("Response", (), {"ok": True, "content": b"audio"})()
        with patch("generate_audio_multilang.requests.post", return_value=response) as post:
            audio = request_tts_audio("api-key", "voice-id", "appel", "nl")

        self.assertEqual(audio, b"audio")
        self.assertEqual(post.call_args.kwargs["json"]["model_id"], DEFAULT_MODEL_ID)
        self.assertEqual(post.call_args.kwargs["json"]["language_code"], "nl")
        self.assertEqual(post.call_args.kwargs["json"]["voice_settings"]["style"], 0.0)

    def test_multilang_cantonese_passes_yue_language_code_to_v4(self):
        response = type("Response", (), {"ok": True, "content": b"audio"})()
        with patch("generate_audio_multilang.requests.post", return_value=response) as post:
            request_tts_audio("api-key", "voice-id", "我", "yue")

        self.assertEqual(post.call_args.kwargs["json"]["model_id"], "eleven_v4")
        self.assertEqual(post.call_args.kwargs["json"]["language_code"], "yue")

    def test_multilang_prompt_repeats_word_then_speaks_example(self):
        self.assertEqual(
            build_tts_text("boom", "De vogel zit in de boom.", "nl"),
            "boom.\nboom.\nDe vogel zit in de boom.",
        )
        self.assertEqual(
            build_tts_text("需要", "我们需要更多数据。", "zh"),
            "需要。\n需要。\n我们需要更多数据。",
        )

    def test_multilang_prompt_without_example_repeats_word_only(self):
        self.assertEqual(build_tts_text("boom", "", "nl"), "boom.\nboom.")

    def test_multilang_requires_language_specific_voice_id(self):
        with patch("generate_audio_multilang.load_dotenv"), patch.dict(
            "generate_audio_multilang.os.environ",
            {
                "ELEVENLABS_API_KEY": "test-key",
                "ELEVENLABS_VOICE_ID": "generic-voice",
            },
            clear=True,
        ):
            with self.assertRaisesRegex(ValueError, "ELEVENLABS_VOICE_ID_DUTCH"):
                get_voice_id_for_lang("nl", Path("."))

    def test_multilang_prefers_only_language_specific_voice_id(self):
        with patch("generate_audio_multilang.load_dotenv"), patch.dict(
            "generate_audio_multilang.os.environ",
            {
                "ELEVENLABS_API_KEY": "test-key",
                "ELEVENLABS_VOICE_ID": "generic-voice",
                "ELEVENLABS_VOICE_ID_DUTCH": "dutch-voice",
            },
            clear=True,
        ):
            self.assertEqual(
                get_voice_id_for_lang("nl", Path(".")),
                ("test-key", "dutch-voice"),
            )

    def test_multilang_generation_passes_selected_language_to_request(self):
        with tempfile.TemporaryDirectory() as directory:
            project = Path(directory)
            csv_path = project / "sample.csv"
            csv_path.write_text(
                "id,word,example,audio_file\n"
                "001,appel,Ik eet een appel.,audio/dutch/sample.mp3\n",
                encoding="utf-8",
            )
            destination = project / "audio/dutch/sample.mp3"
            destination.parent.mkdir(parents=True)
            destination.write_bytes(b"old audio")
            with patch("generate_audio_multilang.__file__", str(project / "generator.py")), \
                 patch("generate_audio_multilang.setup_logging"), \
                 patch("generate_audio_multilang.get_voice_id_for_lang", return_value=("key", "voice")), \
                 patch("generate_audio_multilang.request_tts_audio", return_value=b"mp3") as request, \
                 patch("generate_audio_multilang.time.sleep"):
                process_track_csv(csv_path, "nl", force=True)

            self.assertEqual(
                request.call_args.args,
                ("key", "voice", "appel.\nappel.\nIk eet een appel.", "nl"),
            )
            self.assertEqual((project / "audio/dutch/sample.mp3").read_bytes(), b"mp3")


if __name__ == "__main__":
    unittest.main()
