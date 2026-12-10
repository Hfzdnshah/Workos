# AI Command Office — Local AI Engine (Phase 7–9)

Free, local-first. Runs on your PC; binds to `127.0.0.1` only; every `/api/*` call needs the bearer token printed at start-up (also stored in `%USERPROFILE%\.ai-command-office\engine-token`).

## Install (Windows 10/11)
1. Install Python 3.10+ and FFmpeg: `winget install -e --id Python.Python.3.12` and `winget install -e --id Gyan.FFmpeg`.
2. Double-click **Start-Engine.bat** (first run installs dependencies). Copy the token it prints.
3. Open **http://127.0.0.1:8765/office** (served by the engine; no browser permission issues) or your hosted Office → **Local AI Engine** → paste token → **Connect**. The page tells you exactly why if the browser cannot reach `127.0.0.1`.
4. Optional: Ollama (`ollama pull llama3.2:3b`) for highlight annotations and Content Factory; HyperFrames/Remotion via `Install-Video-Stack.ps1`.
5. Optional publishing: set `ZERNIO_API_KEY` in the environment before starting the engine.

## Hardware / cost disclosure
* Needs no paid API. CPU works; NVIDIA GPU speeds up Whisper (auto-detected, CPU fallback).
* Model choice by memory: <8 GB RAM → whisper tiny / llama3.2:1b · 8–16 GB → base / 3b · 16+ GB → small / qwen2.5:7b · GPU ≥5 GB VRAM → medium · ≥10 GB → large-v3.
* Whisper models (75 MB–3 GB) download from Hugging Face on first use. Ollama models are 1–9 GB.
* Optional paid: Zernio plan limits apply; Claude/Gemini APIs are never called by this engine.

## Honest limits
* Scores are heuristic *estimated editorial scores*, not predictions of performance.
* Speaker-aware reframing = face detection (OpenCV Haar) + mouth-region motion; it is not voice diarization. Works best on front-facing faces.
* Imported SRT/VTT have only cue-level timing; word timings are estimated (marked as such). Real word-aligned captions need Whisper transcription.
* Content Factory needs a running Ollama; it refuses otherwise. Product extraction only returns fields present on the page (respects robots.txt, blocks private addresses).
* Publishing: approval + typed `PUBLISH` per post; duplicates blocked; retries reuse one Idempotency-Key. Local video files are not uploaded to Zernio by the engine yet — a public `media_url` is required for TikTok/Instagram/YouTube.
* HyperFrames/Remotion/VoiceBox/ComfyUI/FilmCraft are detected and reported; only FFmpeg-based editing is wired into render jobs.

## Tests
`python tests/test_units.py` · `python tests/test_publish.py` (fake Zernio, no real posts) · `python tests/test_pipeline.py <video> <srt> <token>` (needs running engine).
