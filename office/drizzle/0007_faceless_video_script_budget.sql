CREATE TABLE IF NOT EXISTS faceless_video_script_budget (
 user_id TEXT PRIMARY KEY,
 utc_day TEXT NOT NULL,
 attempts INTEGER NOT NULL,
 last_ms INTEGER NOT NULL
);
