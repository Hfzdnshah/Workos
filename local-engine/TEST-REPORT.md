# Local engine test report (pen-click sample)
Environment: Linux container, espeak-ng voice, PIL frames, ffmpeg. NOT the Windows PC / Ollama / Remotion path.
Mocked: none. Hand-authored storyboard (pen_plan.json) used instead of an LLM; LLM step untested here.

| Check | Result |
|---|---|
| Container/codec | H.264 + AAC, MP4 faststart |
| Size / fps | 1080x1920, 24 fps |
| Runtime | 22.75 s (audio 22.71 s) |
| Audible speech | mean -20.9 dB, peak -1.2 dB |
| Silence | only ~0.6-0.8 s gaps at scene joins (pad + TTS tail) |
| Caption sync | proportional to measured per-scene audio length, 4-word chunks. NOT word-level aligned (espeak gives no word times). |
| Motion | spring, plunger, tip, gears move in every scene (frames at 4 timepoints reviewed) |
| Validator | 6 pytest cases pass (fenced JSON, trailing comma, aliases, empty, caption-only, too few scenes) |

## Honest quality verdict
Technically valid, visually basic. Parts sit side by side, not assembled inside one pen body; no real cutaway, lighting
or depth. Robotic espeak voice. This is a flat animated diagram, not the cinematic benchmark.

## Not done / unknown
- Ollama storyboard step, Windows speech, Remotion path, GPU: untested here.
- Live Gemini custom prompt: unverified.
- Word-level caption alignment, real pen assembly, better voice (Windows SAPI on PC): next.
