from alembic import op

revision = "0003"
down_revision = "0002"


def upgrade():
    # BUG-009: status_cards becomes append-only history. Existing rows are
    # preserved as snapshots; already-deleted history cannot be recovered.
    # Guarded because 0001 replays the current schema.sql, so a fresh database
    # may already have the new shape when 0003 runs.
    op.execute(
        """
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_name = 'status_cards' AND column_name = 'id'
            ) THEN
                ALTER TABLE status_cards ADD COLUMN id text;
                ALTER TABLE status_cards ADD COLUMN superseded_at bigint;
                ALTER TABLE status_cards ADD COLUMN removed_at bigint;
                UPDATE status_cards
                   SET id = user_id || '-' || coalesce(created_at, 0);
                ALTER TABLE status_cards ALTER COLUMN id SET NOT NULL;
                ALTER TABLE status_cards DROP CONSTRAINT status_cards_pkey;
                ALTER TABLE status_cards ADD PRIMARY KEY (id);
            END IF;
        END $$;
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS status_cards_history "
        "ON status_cards(couple_id, created_at, id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS status_cards_active "
        "ON status_cards(user_id, superseded_at, removed_at, expires_at)"
    )


def downgrade():
    # History rows would be destroyed by reverting to one-row-per-user.
    raise RuntimeError("Restore a pre-migration backup")
