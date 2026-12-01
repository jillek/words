python3 -m venv .venv
.venv/bin/python -m pip install requests python-dotenv
.venv/bin/python generate_audio.py --dry-run
.venv/bin/python generate_audio.py --from 1 --to 5

.venv/bin/python generate_audio.py


Collecting requests
  Downloading requests-2.32.5-py3-none-any.whl (64 kB)
     |████████████████████████████████| 64 kB 5.2 MB/s 
Collecting python-dotenv
  Downloading python_dotenv-1.2.1-py3-none-any.whl (21 kB)
Collecting idna<4,>=2.5
  Downloading idna-3.20-py3-none-any.whl (69 kB)
     |████████████████████████████████| 69 kB 11.1 MB/s 
Collecting charset_normalizer<4,>=2
  Downloading charset_normalizer-3.5.3-cp39-cp39-macosx_10_9_universal2.whl (412 kB)
     |████████████████████████████████| 412 kB 11.1 MB/s 
Collecting urllib3<3,>=1.21.1
  Downloading urllib3-2.6.3-py3-none-any.whl (131 kB)
     |████████████████████████████████| 131 kB 10.1 MB/s 
Collecting certifi>=2017.4.17
  Downloading certifi-2026.11.20-py3-none-any.whl (127 kB)
     |████████████████████████████████| 127 kB 11.2 MB/s 
Installing collected packages: urllib3, idna, charset-normalizer, certifi, requests, python-dotenv
Successfully installed certifi-2026.11.20 charset-normalizer-3.5.3 idna-3.20 python-dotenv-1.2.1 requests-2.32.5 urllib3-2.6.3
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
2026-12-01 12:54:04,399 | ERROR | TTS error for id=001: HTTP 402: {"detail":{"type":"payment_required","code":"paid_plan_required","message":"Free users cannot uselibrary voices via the API. Please upgrade your subscription to use this voice.","status":"payment_required","request_id":"5f887e2159c77df127bd2b0764704495"}}
2026-12-01 12:54:04,400 | ERROR | Failed to generate id=001 word=需要 audio=audio/001_需要.mp3
[2/5] 想
2026-12-01 12:54:05,323 | ERROR | TTS error for id=002: HTTP 402: {"detail":{"type":"payment_required","code":"paid_plan_required","message":"Free users cannot uselibrary voices via the API. Please upgrade your subscription to use this voice.","status":"payment_required","request_id":"ecdedcd050988e0402601a38dd138ce1"}}
2026-12-01 12:54:05,325 | ERROR | Failed to generate id=002 word=想 audio=audio/002_想.mp3
[3/5] 可以
2026-12-01 12:54:06,269 | ERROR | TTS error for id=003: HTTP 402: {"detail":{"type":"payment_required","code":"paid_plan_required","message":"Free users cannot uselibrary voices via the API. Please upgrade your subscription to use this voice.","status":"payment_required","request_id":"04c41346e819fca0c44cdf32fa89c10c"}}
2026-12-01 12:54:06,270 | ERROR | Failed to generate id=003 word=可以 audio=audio/003_可以.mp3
[4/5] 能够
2026-12-01 12:54:07,251 | ERROR | TTS error for id=004: HTTP 402: {"detail":{"type":"payment_required","code":"paid_plan_required","message":"Free users cannot uselibrary voices via the API. Please upgrade your subscription to use this voice.","status":"payment_required","request_id":"f77c724fbd6165df86c49449e6df1188"}}
2026-12-01 12:54:07,253 | ERROR | Failed to generate id=004 word=能够 audio=audio/004_能够.mp3
[5/5] 应该
2026-12-01 12:54:08,175 | ERROR | TTS error for id=005: HTTP 402: {"detail":{"type":"payment_required","code":"paid_plan_required","message":"Free users cannot uselibrary voices via the API. Please upgrade your subscription to use this voice.","status":"payment_required","request_id":"a86a0c70ec1fb72b3c69498dca1f0893"}}
2026-12-01 12:54:08,176 | ERROR | Failed to generate id=005 word=应该 audio=audio/005_应该.mp3

Done
Generated: 0
Skipped: 0
Failed: 5
jillekuipers@Jilles-MacBook-Pro mandarin_audio % 