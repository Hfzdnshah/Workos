# Local engine (free) render route

Additive route in the Video Generation tab. Existing Toolkit, Gemini and offline-preset flows are unchanged.

## Changed files
- `worker/studio-local-engine.js` (new; registered in `worker/build.mjs` before `studio-one-tap.js`)
- `worker/studio-ui.html` (new `#leBox` block inside the custom-prompt fields `#brCustomFields`)
- `worker/studio-ui.css` (`.vg-local-engine` rules, wrap-safe, 44px touch targets)
- `worker/studio-one-tap.js` (only adds `leMake`, `leCheck` to the `otLocks` disable list)
- `tests/local-engine-route.mjs` (new, MOCKED engine)
- `dist/server/index.js` (rebuilt)

## UI contract for Codex
- Element ids: `leMake` (Make with Local Engine, `leRun()`), `leCheck` (Check local result, `leCheck()`), `leCancel` (Cancel, `leCancel()`, enabled only while a job is active), `leStatus` (role=status; also mirrored to `otStatus`).
- Visible only for Build & Reveal -> Custom Prompt. The storyboard still comes from the existing `/api/faceless/build-reveal` call (Gemini consent required) unless `brCache` already holds the plan for the same inputs. Only rendering is local and free.
- Engine base is `leCfg.base` = `http://127.0.0.1:8766` (CORS on the engine must allow the Office origin; browsers that block https->http loopback fetches, e.g. Safari, will show "engine not running").
- Office plan -> contract plan: `leToContractPlan(plan,camera)`. subject = scene label or title; action = verb from the largest moving layer; assets = up to 6 largest layers (`name` derived from subject+shape, `motion` = layer action); camera = macro->push_in, dolly->pan, turntable->orbit, otherwise cycles push_in/pan/orbit/pull_out; line = scene voice. The asset naming is a best-effort heuristic; adjust if the engine wants real asset names.
- Flow: GET /api/health (blocks on speech/ffmpeg false) -> POST /api/jobs once -> record `{id,subject,planKey}` in sessionStorage `office-local-engine-recent` -> poll every 2s up to 10 min -> GET file -> `aeProbe` (1080x1920, video+audio) -> `otSaveResult`.
- Never auto-resubmits. Same plan with a stored job resumes that job. Failures from the engine clear the record; timeout and lost contact keep it, and the message says to use Check local result.
- Messages are distinct for: engine not running, speech unavailable, invalid plan, encode failed, timeout, media check failure.

## Verified vs not
- Verified: `node worker/build.mjs`, `git diff --check`, all 40 `tests/*.mjs` pass, including the new test.
- MOCKED: `tests/local-engine-route.mjs` runs the real module in a vm against a fixture HTTP server (success, engine down, invalid_plan incl. HTTP 400, speech_unavailable incl. health preflight, encode_failed, bad media, concurrent/duplicate submit, timeout then Check, cancel). `aeProbe`, `otSaveResult`, DOM are stubs.
- Unverified: the real engine on 8766, real browser/Playwright UI smoke test (not done), mobile layout visually, CORS/mixed-content in real browsers, and that the engine accepts the derived asset names.

## Build note
`worker/build.mjs` copies `.openai/hosting.json`, which is absent from this source tree (only `dist/.openai/hosting.json` exists). I created a temporary `.openai/` from the dist copy to build, then removed it; recreate it the same way to rebuild.
