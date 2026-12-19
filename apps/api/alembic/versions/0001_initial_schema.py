from pathlib import Path
from alembic import op
revision='0001'
down_revision=None
def upgrade():
    op.execute('CREATE EXTENSION IF NOT EXISTS vector')
    for stmt in (Path(__file__).resolve().parents[2] / 'app' / 'schema.sql').read_text().split(';'):
        if stmt.strip():
            op.execute(stmt)
def downgrade():
    raise RuntimeError('Restore a pre-migration backup')
