# ClipWeek local API (contract)

Base: same origin, `http://localhost:8787`. JSON everywhere unless noted. Media served at `/media/...`.
Times are ISO-8601 UTC strings (`2026-12-15T09:00:00Z`). Frontend shows local time.

## Videos
- `POST /api/videos` multipart `file` → `{id}`. Pipeline runs in background.
- `GET /api/videos` → `[Video]`
- `GET /api/videos/{id}` → `Video & {segments:[{start,end,text}], clips:[Clip]}`
- `POST /api/videos/{id}/find` `{count?:int=6, min_len?:int=15, max_len?:int=60}` → `{ok}` re-runs moment finding + rendering (background)
- `DELETE /api/videos/{id}`

`Video = {id, name, status, progress (0-100), duration, error, created_at, clip_count, source_url}`
status: `queued | transcribing | finding | rendering | ready | error`

## Clips
- `GET /api/clips?video_id=` → `[Clip]`
- `POST /api/clips` `{video_id, start, end, title?}` → `Clip` (manual clip; renders in background)
- `PATCH /api/clips/{id}` `{title?, start?, end?, caption_style?, aspect?}` → `Clip` (re-renders)
- `DELETE /api/clips/{id}`
- `POST /api/clips/{id}/drafts` `{platforms:[platformKey], start_at?:iso}` → `[Post]` one draft per platform, auto-slotted on the calendar

`Clip = {id, video_id, title, start, end, score, reason, transcript, caption_style, aspect, status, file_url, thumb_url}`
caption_style: `normal | box | highlight | none`; aspect: `9:16 | 1:1 | 16:9`; status: `rendering | ready | error`

## Posts
- `GET /api/posts?from=iso&to=iso` → `[Post]` (no params = all)
- `POST /api/posts` `{platform, text, scheduled_at?, clip_id?, media_path?, title?}` → `Post`
- `PATCH /api/posts/{id}` `{text?, title?, scheduled_at?, platform?, account_id?}` → `Post`
- `POST /api/posts/{id}/approve` → `Post` (status → `scheduled`; refused with 400 if `issues` non-empty)
- `POST /api/posts/{id}/unapprove` → `Post` (→ `draft`)
- `POST /api/posts/{id}/publish_now` → `Post`
- `DELETE /api/posts/{id}`

`Post = {id, clip_id, platform, account_id, title, text, status, scheduled_at, published_at, error, media_url, thumb_url, issues:[string], external_url}`
status: `draft | scheduled | publishing | published | failed`. Nothing publishes unless status is `scheduled` and time is due.
`issues` = platform-rule violations (over char limit, missing media for video-only platforms, missing title for YouTube).

## Other
- `POST /api/uploads` multipart `file` → `{media_path, url}` (own image/video for Compose)
- `GET /api/platforms` → `{key: {name, limit, title_limit|null, needs_media:bool, color}}`
  keys: `youtube, tiktok, instagram, facebook, linkedin, x, threads`
- `GET /api/settings` → `{llm:"ollama:<model>"|"heuristic", publisher:"zernio"|"manual", accounts:[{id,platform,name}], timezone}`
