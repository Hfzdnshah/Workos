CREATE TABLE IF NOT EXISTS faceless_idea_budget (
    user_id TEXT PRIMARY KEY NOT NULL,
    utc_day TEXT NOT NULL,
    attempts INTEGER NOT NULL,
    last_ms INTEGER NOT NULL
);
