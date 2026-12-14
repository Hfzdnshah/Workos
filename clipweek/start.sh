#!/usr/bin/env bash
# One-step launcher: installs what's missing the first time, then starts ClipWeek and opens the browser.
set -e
cd "$(dirname "$0")"

if ! command -v ffmpeg >/dev/null; then
  if command -v brew >/dev/null; then echo "Installing ffmpeg..."; brew install ffmpeg
  elif command -v apt-get >/dev/null; then echo "Installing ffmpeg..."; sudo apt-get install -y ffmpeg
  else echo "Please install ffmpeg first: https://ffmpeg.org/download.html"; exit 1; fi
fi

if [ ! -x .venv/bin/python ]; then
  echo "First run: setting up (takes a few minutes)..."
  python3 -m venv .venv
  .venv/bin/pip install -q -r requirements.txt
fi

URL="http://localhost:${PORT:-8787}"
( sleep 3; (command -v open >/dev/null && open "$URL") || (command -v xdg-open >/dev/null && xdg-open "$URL") || true ) &
echo "ClipWeek running at $URL. Close this window to stop it."
exec .venv/bin/python app.py
