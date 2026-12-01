python3 -m venv .venv
.venv/bin/python -m pip install requests python-dotenv
.venv/bin/python generate_audio.py --dry-run
.venv/bin/python generate_audio.py --from 1 --to 5

.venv/bin/python generate_audio.py

.venv/bin/python generate_audio.py --id 1

/Users/jillekuipers/Documents/GitHub/mandarin_audio/.venv/lib/python3.9/site-packages/urllib3/__init__.py:35: NotOpenSSLWarning: urllib3 v2 only supports OpenSSL 1.1.1+, currently the 'ssl' module is compiled with 'LibreSSL 2.8.3'. See: https://github.com/urllib3/urllib3/issues/3020
  warnings.warn(
[1/1] 需要
2026-12-01 13:23:17,585 | ERROR | TTS error for id=001: HTTP 400: {"detail":{"type":"authentication_error","code":"invalid_api_key","message":"API key ID used as API key - only valid API keys can be used. API keys start with 'sk_' and are shown when the key is created or rotated.","status":"api_key_id_used_as_api_key","request_id":"a130ff12668b077b4fb532023d599e4b
2026-12-01 13:23:17,587 | ERROR | Failed to generate id=001 word=需要 audio=audio/001_需要.mp3

Done
Generated: 0
Skipped: 0
Failed: 1
(.venv) jillekuipers@Jilles-MacBook-Pro mandarin_audio % 