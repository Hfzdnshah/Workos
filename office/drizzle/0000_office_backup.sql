CREATE TABLE office_backups (
  user_id TEXT PRIMARY KEY NOT NULL,
  data_json TEXT NOT NULL,
  version INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);
