import os
from pathlib import Path

from dotenv import load_dotenv
from elevenlabs import ElevenLabs


def create_elevenlabs_client() -> ElevenLabs:
    env_path = Path(__file__).resolve().parent / ".env"
    load_dotenv(env_path, override=True)

    api_key = (os.getenv("ELEVENLABS_API_KEY") or "").strip()
    if not api_key:
        raise ValueError("Missing ELEVENLABS_API_KEY. Add it to .env.")

    return ElevenLabs(api_key=api_key)
