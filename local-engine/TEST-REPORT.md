# Local engine test report (pen-click sample, v2)
Environment: Linux container (4 cores), espeak-ng voice, PIL+numpy frames, ffmpeg. NOT the Windows PC / Ollama / Remotion path.
Mocked: none. Hand-authored storyboard (pen_plan.json) used instead of an LLM; the LLM step is untested here.

## ffprobe facts (samples/pen-click.mp4)
| Check | Result |
|---|---|
| Streams | H.264 yuv420p 1080x1920 24 fps (rendered natively, no upscale) + AAC mono 22.05 kHz, MP4 faststart |
| Duration | video 22.750 s, audio 22.709 s, 4.16 MB |
| Audible speech | volumedetect mean -20.9 dB, max -1.2 dB |
| Silence (silencedetect -45 dB, >=0.3 s) | 4 gaps of 0.61-0.79 s, all at scene joins (0.35 s pad + TTS tail); none inside speech |
| Caption timing | per-word start/end from the audio energy envelope: speech span and internal pauses measured per scene, words spread by syllable-ish weight over voiced time; commas pinned to measured pauses (e.g. scene 1: speech 0-1.75 s, pause, 1.94-4.13 s). Current word highlighted gold. Estimate, not forced alignment. |

## Timings
Full pipeline for the 4-scene sample (TTS + timing + render + encode), 4 cores: 41 s (target < 3 min). Previous version: not measured.
Speedups: cached per-scene backgrounds/bokeh/pen sprite layers, no per-frame full-frame blur, 3-worker spawn pool feeding one ffmpeg.
Pytest suite (19 tests, real server + real espeak + real renders): ~48 s.

## Tests
`pytest tests`: validator (6), render (4: pen-vs-generic selection, both frame paths at 1080x1920 and moving, click-state sequence, caption timing vs measured audio) and
server (9: health, invalid plan 400, 404s, CORS, render + duplicate + alias-dedupe + Range + ffprobe, 409 before ready, cancel running,
bounded queue 429, restart reuse of completed job and of cached stages after simulated crash). No mocks.

## What the pen video now shows
One translucent barrel (cutaway) containing plunger head/shaft, ratchet cam with rotating ridges, ink refill, spring and nib. A shared
click state drives them: press -> plunger down, cam turns one notch, refill and tip extend, spring compresses; release latches with the tip
out; second press retracts. Highlight brackets and labels follow each scene's named assets. Depth: warm-left/cool-right rim lights,
glass gloss, drop shadow, internal shadows, 3 parallax layers (grid background, pen, foreground bokeh), slow camera drift/zoom.

## Honest quality verdict
Clearly better than the previous side-by-side parts: a coherent, synchronised mechanism diagram with captions that follow the voice.
It is still a 2D procedural illustration with layered shading, not a 3D render: no real perspective, materials, reflections or
physically accurate geometry (the cam/ratchet teeth are stylised), and the voice is robotic espeak. Not cinematic and not parity with
Remotion/3D or a human-made explainer. The cutaway is hard-coded to pen parts; any other topic falls back to the generic flat renderer.

## Not done / unknown
- Ollama storyboard step, Windows speech (SAPI), Remotion path, GPU: untested here.
- Live Gemini custom prompt: unverified. Captions are energy-based estimates; no forced alignment.
- A restart resumes cached stages but re-renders video frames from frame 0.
- Server auth is localhost + origin check only; no token.
