from alembic import op

revision = "0004"
down_revision = "0003"


def upgrade():
    # Hardware bridge: binding/state columns on doll_bindings plus the
    # metadata-only device_tentative_alerts table. Guarded because 0001
    # replays the current schema.sql, so a fresh database may already have the
    # new shape when 0004 runs.
    op.execute(
        """
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_name = 'doll_bindings' AND column_name = 'slot'
            ) THEN
                ALTER TABLE doll_bindings ADD COLUMN device_label text;
                ALTER TABLE doll_bindings ADD COLUMN slot text;
                ALTER TABLE doll_bindings ADD COLUMN online int DEFAULT 0;
                ALTER TABLE doll_bindings ADD COLUMN breathing int DEFAULT 0;
                ALTER TABLE doll_bindings ADD COLUMN dnd int DEFAULT 0;
                ALTER TABLE doll_bindings ADD COLUMN last_seen_at bigint;
                ALTER TABLE doll_bindings ADD COLUMN bound_at bigint;
            END IF;
        END $$;
        """
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS device_tentative_alerts(
            id text PRIMARY KEY,
            couple_id text REFERENCES couples(id) ON DELETE CASCADE,
            user_id text NOT NULL,
            device_id text,
            slot text,
            event_id text UNIQUE,
            occurred_at bigint,
            duration_ms integer,
            confidence real,
            created_at bigint,
            dismissed_at bigint
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS device_alerts_owner "
        "ON device_tentative_alerts(user_id, created_at)"
    )
    op.execute("CREATE UNIQUE INDEX IF NOT EXISTS doll_bindings_user ON doll_bindings(user_id)")
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS doll_bindings_slot ON doll_bindings(couple_id, slot)"
    )


def downgrade():
    raise RuntimeError("Restore a pre-migration backup")
