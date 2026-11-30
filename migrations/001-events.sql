CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  time INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('page_view','single_export','batch_export','responsive_export','login_start','login_success')),
  visitor TEXT,
  session TEXT,
  device TEXT,
  referrer TEXT,
  provider TEXT,
  images INTEGER NOT NULL DEFAULT 0,
  saved INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX IF NOT EXISTS events_time ON events(time DESC);
CREATE INDEX IF NOT EXISTS events_kind_time ON events(kind,time);
