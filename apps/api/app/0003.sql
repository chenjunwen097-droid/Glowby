-- Hardware bridge: metadata-only device alerts. The columns on doll_bindings
-- are added idempotently in db.py before this script runs, because a fresh DB
-- already creates the 3-column doll_bindings from schema.sql — a plain
-- "CREATE TABLE IF NOT EXISTS ... (11 cols)" would silently no-op and leave
-- the new columns missing. No audio / transcript columns by design (ADR-0005).
CREATE TABLE IF NOT EXISTS device_tentative_alerts(id text primary key,couple_id text references couples on delete cascade,user_id text not null,device_id text,slot text,event_id text unique,occurred_at bigint,duration_ms integer,confidence real,created_at bigint,dismissed_at bigint);
CREATE INDEX IF NOT EXISTS device_alerts_owner ON device_tentative_alerts(user_id,created_at);
CREATE UNIQUE INDEX IF NOT EXISTS doll_bindings_user ON doll_bindings(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS doll_bindings_slot ON doll_bindings(couple_id,slot);
