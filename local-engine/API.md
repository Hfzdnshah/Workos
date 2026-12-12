# Local engine HTTP API

Stdlib only. Start: `python -m engine.server` (run from `local-engine/`).

| Env | Default | Meaning |
|---|---|---|
| `ENGINE_PORT` | `8766` | port, bound to `127.0.0.1` only |
| `ENGINE_JOBS_DIR` | `./jobs` | persisted jobs: `jobs/<id>/{plan.json,job.json,scene*.wav,narration.wav,timings.json,video.mp4}` |
| `ENGINE_ALLOW_ORIGIN` | empty | extra CORS origin(s), comma separated (e.g. the Office add-in origin) |
| `ENGINE_LOG` | unset | set to log requests to stderr |

CORS: `Access-Control-Allow-Origin` is echoed only for `http://localhost[:port]` and origins listed in `ENGINE_ALLOW_ORIGIN`.
Requests carrying any other `Origin` get 403 on POST and no CORS headers on GET. Requests without `Origin` (curl, tests) work.

## Endpoints

`GET /api/health` -> `{"ok":true,"speech":bool,"ffmpeg":bool}` (speech = espeak-ng on PATH).

`POST /api/jobs` body = storyboard plan JSON (`{"title","scenes":[{subject,action,assets:[{name,motion}],camera,line}]}`; 3-6 scenes;
aliases such as `shots`/`narration`/`layers` accepted, see `engine/storyboard.py`).
- `202 {"id":"<24 hex>","existing":false}`. `id` = first 24 hex of sha1 over the canonical *validated* plan, so equal plans
  (even spelled with aliases) share an id.
- Duplicate of a queued/running/completed job -> `202 {"id":..., "existing":true}`, no new render. A failed/cancelled job is re-queued by resubmitting.
- `400 {"error_type":"invalid_plan","message"}` bad JSON or plan; `413` body > 256 KB; `429 {"error_type":"queue_full"}` (queue max 5, one worker).

`GET /api/jobs/{id}` -> `{"id","status","stage","error_type","message","progress"}`
- `status`: `queued | running | completed | failed`; `stage`: `queued, validate, speech, timing, render, done` (or `cancelled`); `progress` 0..1 while rendering.
- `error_type` when failed: `invalid_plan`, `speech_unavailable`, `encode_failed`, plus `cancelled` (client cancel) and `queue_full` (restart overflow).

`GET /api/jobs/{id}/file` -> `video/mp4`, `Accept-Ranges: bytes`; supports `Range: bytes=a-b | a- | -n` (206, 416 when unsatisfiable). `409 not_ready` until completed.

`POST /api/jobs/{id}/cancel` -> current status JSON. Queued jobs fail at once; a running render is stopped at the next frame
(ffmpeg and render pool killed, partial file removed) and ends `failed / cancelled`. Completed jobs are unaffected.

Unknown or malformed ids -> `404 not_found`.

## Persistence and restart
Each job dir caches stages (scene WAVs keyed by line text, narration, timings, final MP4 keyed by plan + renderer version).
On start the server reloads `jobs/`: completed jobs with a video are served as-is; jobs left `queued`/`running` are re-queued and
reuse every cached stage (the video render itself restarts from frame 0).

## Example
```
curl -s -X POST localhost:8766/api/jobs -d @pen_plan.json     # {"id":"...","existing":false}
curl -s localhost:8766/api/jobs/<id>
curl -s -o out.mp4 localhost:8766/api/jobs/<id>/file
```
