from pathlib import Path
from alembic import op

revision = "0002"
down_revision = "0001"


def upgrade():
    for sql in (Path(__file__).resolve().parents[2]/"app"/"0002.sql").read_text().split(";"):
        if sql.strip():
            op.execute(sql)
    for table, column in [("messages","sender_id"), ("refresh_tokens","user_id"),
                          ("couple_invitations","user_id"), ("assistant_messages","user_id"),
                          ("user_private_memories","user_id"), ("message_reads","user_id")]:
        op.execute(f"ALTER TABLE {table} ALTER COLUMN {column} SET NOT NULL")
        op.execute(f"ALTER TABLE {table} ADD FOREIGN KEY ({column}) REFERENCES users(id)")
    for table,column in [("users","email"), ("messages","couple_id"), ("messages","created_at")]:
        op.execute(f"ALTER TABLE {table} ALTER COLUMN {column} SET NOT NULL")


def downgrade():
    raise RuntimeError("Restore a pre-migration backup")
