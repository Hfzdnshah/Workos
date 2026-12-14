"""ClipWeek MCP server: lets Claude (Code or Desktop) act as the 'AI' for free.
Needs the app running (python app.py). Register with:
  claude mcp add clipweek -- /path/to/clipweek/.venv/bin/python /path/to/clipweek/mcp_server.py
Nothing publishes from here: posts are created as drafts; approve_post only schedules them.
"""
import os

import httpx
from mcp.server.fastmcp import FastMCP

BASE = os.environ.get("CLIPWEEK_URL", "http://127.0.0.1:8787")
mcp = FastMCP("clipweek")


def _call(method: str, path: str, **kw):
    r = httpx.request(method, BASE + path, timeout=60, **kw)
    if r.status_code >= 400:
        raise RuntimeError(f"{r.status_code}: {r.text[:400]}")
    return r.json()


@mcp.tool()
def list_videos() -> list:
    """List uploaded videos with status and clip count."""
    return _call("GET", "/api/videos")


@mcp.tool()
def get_transcript(video_id: str) -> dict:
    """Timestamped transcript of a video, plus its current clips. Read this to choose the best moments."""
    v = _call("GET", f"/api/videos/{video_id}")
    lines = "\n".join(f"[{s['start']:.1f}-{s['end']:.1f}] {s['text']}" for s in v["segments"])
    return {"name": v["name"], "duration": v["duration"], "transcript": lines,
            "clips": [{k: c[k] for k in ("id", "title", "start", "end", "status")} for c in v["clips"]]}


@mcp.tool()
def create_clip(video_id: str, start: float, end: float, title: str) -> dict:
    """Cut a captioned vertical clip from start to end seconds. Ends on a full sentence work best."""
    return _call("POST", "/api/clips", json={"video_id": video_id, "start": start, "end": end, "title": title})


@mcp.tool()
def edit_clip(clip_id: str, title: str | None = None, start: float | None = None, end: float | None = None,
              caption_style: str | None = None, aspect: str | None = None) -> dict:
    """Change a clip. caption_style: normal|box|highlight|none. aspect: 9:16|1:1|16:9. Re-renders the clip."""
    body = {k: v for k, v in dict(title=title, start=start, end=end, caption_style=caption_style, aspect=aspect).items() if v is not None}
    return _call("PATCH", f"/api/clips/{clip_id}", json=body)


@mcp.tool()
def delete_clip(clip_id: str) -> dict:
    """Delete a clip (and its unapproved drafts)."""
    return _call("DELETE", f"/api/clips/{clip_id}")


@mcp.tool()
def platform_rules() -> dict:
    """Character limits and media requirements per platform."""
    return _call("GET", "/api/platforms")


@mcp.tool()
def create_post(platform: str, text: str, scheduled_at: str, clip_id: str | None = None, title: str | None = None) -> dict:
    """Create a DRAFT post. platform: youtube|tiktok|instagram|facebook|linkedin|x|threads.
    scheduled_at: ISO time, e.g. 2026-12-16T09:00:00+08:00. YouTube needs a title. Returns issues if rules are broken."""
    return _call("POST", "/api/posts", json={"platform": platform, "text": text, "scheduled_at": scheduled_at,
                                              "clip_id": clip_id, "title": title})


@mcp.tool()
def list_posts(from_iso: str | None = None, to_iso: str | None = None) -> list:
    """Posts on the calendar, optionally between two ISO times."""
    params = {"from": from_iso, "to": to_iso} if from_iso and to_iso else {}
    return _call("GET", "/api/posts", params=params)


@mcp.tool()
def edit_post(post_id: str, text: str | None = None, title: str | None = None, scheduled_at: str | None = None) -> dict:
    """Edit a post's text, title or time (moving a post never changes its approval)."""
    body = {k: v for k, v in dict(text=text, title=title, scheduled_at=scheduled_at).items() if v is not None}
    return _call("PATCH", f"/api/posts/{post_id}", json=body)


@mcp.tool()
def approve_post(post_id: str) -> dict:
    """Approve a draft so it publishes at its time. Only do this when the user explicitly asks."""
    return _call("POST", f"/api/posts/{post_id}/approve")


if __name__ == "__main__":
    mcp.run()
