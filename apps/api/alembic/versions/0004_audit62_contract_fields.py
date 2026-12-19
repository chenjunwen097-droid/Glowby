from alembic import op

revision = "0004"
down_revision = "0003"

# AUDIT-03 (#62): capsule emotion/original-voice/transcript, status-card
# emotion/photo, room print author/note/created_at. Guarded because 0001
# replays the current schema.sql, so a fresh database may already have
# these columns when 0004 runs.
COLUMNS = [
    ("messages", "capsule_emotion", "text"),
    ("messages", "capsule_audio_object_key", "text"),
    ("messages", "capsule_audio_duration_sec", "int"),
    ("messages", "capsule_transcript", "text"),
    ("status_cards", "emotion", "text"),
    ("status_cards", "photo_object_key", "text"),
    ("room_darkroom_prints", "author_id", "text"),
    ("room_darkroom_prints", "note", "text"),
    ("room_darkroom_prints", "created_at", "bigint"),
]


def upgrade():
    for table, column, kind in COLUMNS:
        op.execute(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {column} {kind}")


def downgrade():
    # Dropping would destroy capsule/status-card content already stored.
    raise RuntimeError("Restore a pre-migration backup")
