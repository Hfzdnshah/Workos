"""Paths, auth token and settings. Everything lives under ENGINE_HOME."""
import os, secrets
from pathlib import Path

HOME = Path(os.environ.get("ENGINE_HOME", Path.home() / ".ai-command-office")).expanduser()
WORK = HOME / "workspace"
MEDIA, OUT, TMP = WORK / "media", WORK / "outputs", WORK / "tmp"
DB_PATH = HOME / "engine.db"
TOKEN_FILE = HOME / "engine-token"
HOST = "127.0.0.1"  # never bind publicly
PORT = int(os.environ.get("ENGINE_PORT", "8765"))
OLLAMA_URL = os.environ.get("OLLAMA_URL", "http://127.0.0.1:11434")
COMFYUI_URL = os.environ.get("COMFYUI_URL", "http://127.0.0.1:8188")
VOICEBOX_URL = os.environ.get("VOICEBOX_URL", "")
REMOTION_DIR = os.environ.get("REMOTION_DIR", str(Path.home() / "video-stack" / "remotion-starter"))
HYPERFRAMES_CMD = os.environ.get("HYPERFRAMES_CMD", "npx -y hyperframes@0.10.29")
ALLOWED_ORIGINS = [o for o in os.environ.get(
    "ENGINE_ALLOWED_ORIGINS",
    "https://hafiz-ai-command-office.peachycream16384.chatgpt.site").split(",") if o]
MEDIA_EXT = {".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v", ".mp3", ".wav", ".m4a", ".png", ".jpg", ".jpeg", ".srt", ".vtt"}


def ensure_dirs():
    for d in (HOME, MEDIA, OUT, TMP):
        d.mkdir(parents=True, exist_ok=True)


def get_token() -> str:
    ensure_dirs()
    if not TOKEN_FILE.exists():
        TOKEN_FILE.write_text(secrets.token_urlsafe(32))
        try: TOKEN_FILE.chmod(0o600)
        except OSError: pass
    return TOKEN_FILE.read_text().strip()
