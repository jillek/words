python3 -m venv .venv
.venv/bin/python -m pip install requests python-dotenv
.venv/bin/python generate_audio.py --dry-run
.venv/bin/python generate_audio.py --from 1 --to 5

.venv/bin/python generate_audio.py


Done
Generated: 0
Skipped: 0
Failed: 5
(.venv) jillekuipers@Jilles-MacBook-Pro mandarin_audio % python3 -m venv .venv
.venv/bin/python -m pip install requests python-dotenv
.venv/bin/python generate_audio.py --dry-run
.venv/bin/python generate_audio.py --from 1 --to 5
Requirement already satisfied: requests in ./.venv/lib/python3.9/site-packages (2.32.5)
Requirement already satisfied: python-dotenv in ./.venv/lib/python3.9/site-packages (1.2.1)
Requirement already satisfied: certifi>=2017.4.17 in ./.venv/lib/python3.9/site-packages (from requests) (2026.11.20)
Requirement already satisfied: charset_normalizer<4,>=2 in ./.venv/lib/python3.9/site-packages (from requests) (3.5.3)
Requirement already satisfied: idna<4,>=2.5 in ./.venv/lib/python3.9/site-packages (from requests) (3.20)
Requirement already satisfied: urllib3<3,>=1.21.1 in ./.venv/lib/python3.9/site-packages (from requests) (2.6.3)
WARNING: You are using pip version 21.2.4; however, version 26.0.1 is available.
You should consider upgrading via the '/Users/jillekuipers/Documents/GitHub/mandarin_audio/.venv/bin/python -m pip install --upgrade pip' command.
/Users/jillekuipers/Documents/GitHub/mandarin_audio/.venv/lib/python3.9/site-packages/urllib3/__init__.py:35: NotOpenSSLWarning: urllib3 v2 only supports OpenSSL 1.1.1+, currently the 'ssl' module is compiled with 'LibreSSL 2.8.3'. See: https://github.com/urllib3/urllib3/issues/3020
  warnings.warn(
Dry run summary
Selected entries: 317
Would generate: 317
Already existing (would skip): 0
Total TTS characters to submit: 6272

Example output files:
- audio/001_需要.mp3
- audio/002_想.mp3
- audio/003_可以.mp3
- audio/004_能够.mp3
- audio/005_应该.mp3

TTS text preview (first 3 entries):

[1] 需要
需要。
需要。
我们需要更多数据。

[2] 想
想。
想。
我想了解这个方案。

[3] 可以
可以。
可以。
我们可以明天讨论。
/Users/jillekuipers/Documents/GitHub/mandarin_audio/.venv/lib/python3.9/site-packages/urllib3/__init__.py:35: NotOpenSSLWarning: urllib3 v2 only supports OpenSSL 1.1.1+, currently the 'ssl' module is compiled with 'LibreSSL 2.8.3'. See: https://github.com/urllib3/urllib3/issues/3020
  warnings.warn(
[1/5] 需要
2026-12-01 13:19:49,455 | ERROR | TTS error for id=001: HTTP 400: {"detail":{"type":"authentication_error","code":"invalid_api_key","message":"API key ID used as API key - only valid API keys can be used. API keys start with 'sk_' and are shown when the key is created or rotated.","status":"api_key_id_used_as_api_key","request_id":"187ccc2520b47a6549078027659e4dd6
2026-12-01 13:19:49,460 | ERROR | Failed to generate id=001 word=需要 audio=audio/001_需要.mp3