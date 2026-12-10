# AI Command Office — Local AI Engine (Phase 7–9)

Free, local-first. Runs on your PC; binds to `127.0.0.1` only; every `/api/*` call needs the bearer token printed at start-up (also stored in `%USERPROFILE%\.ai-command-office\engine-token`).

## Start Office on Windows 10/11
1. Install Python 3.10+ and FFmpeg once. The launcher uses Git for Windows if present, or downloads portable Git for your user profile. Install Ollama once if you use Content Factory.
2. Download [Start-Office.cmd](../Start-Office.cmd) once and double-click it as your normal user. It finds or clones the Workos Git checkout, pulls updates, installs changed Python dependencies, and opens the local Office when the engine is ready. If an older engine is already running, close its console window before retrying.
3. On the first browser connection, use **Local AI Engine → Connect** with the token printed by the engine. Select **remember on this device** if you want the same browser to reuse it.
4. The launcher starts Ollama if needed, uses any installed model, and downloads `llama3.2:3b` only if the local model list is empty. Office opens while that first download runs. The engine window stays open while Office is running.
5. For publishing, set `ZERNIO_API_KEY` in the engine environment. HyperFrames, Remotion and other optional services have their own setup.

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
