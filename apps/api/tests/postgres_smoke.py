"""Real-PostgreSQL migration smoke test.

Run from apps/api with TEST_DATABASE_URL set to a dedicated, empty pgvector
test database (never a business database). Migrations run in a random
throwaway schema that is dropped afterwards. CI runs this in the
"postgres migration smoke" job of .github/workflows/api-ci.yml.

Exits 2 without TEST_DATABASE_URL so a mis-wired CI job fails loudly
instead of silently passing.
"""
import os
import secrets
import subprocess
import sys
from pathlib import Path


def main():
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        print(
            "TEST_DATABASE_URL is not set; refusing to skip the PostgreSQL "
            "migration smoke test. Point it at a dedicated empty pgvector "
            "test database, e.g. postgresql://timemate:timemate@127.0.0.1:5432/timemate_test",
            file=sys.stderr,
        )
        return 2
    import psycopg
    from psycopg import sql

    schema = "tm_test_" + secrets.token_hex(10)
    ident = sql.Identifier(schema)
    with psycopg.connect(url, autocommit=True) as admin:
        # The pgvector image ships the extension files but does not create
        # the extension; schema.sql needs the vector type.
        admin.execute("create extension if not exists vector")
        if admin.execute(
            "select to_regclass('public.alembic_version') is not null "
            "or to_regclass('public.users') is not null"
        ).fetchone()[0]:
            raise RuntimeError("Use a dedicated empty test database")
        admin.execute(sql.SQL("create schema {}").format(ident))
        try:
            env = dict(os.environ, DATABASE_URL=url, ENVIRONMENT="test",
                       DEV_CODES="1", SMTP_HOST="", JWT_SECRET=secrets.token_hex(32),
                       PGOPTIONS="-c search_path="+schema+",public")
            cwd = Path(__file__).resolve().parents[1]
            # Upgrade twice: the second run must be a clean no-op at head.
            for args in (["-m", "alembic", "upgrade", "head"],
                         ["-m", "alembic", "upgrade", "head"]):
                subprocess.run([sys.executable, *args], env=env, cwd=cwd, check=True)
            # Simulate a pre-0006 production database: it passed 0002 before
            # the conflict-review tables were appended to 0002.sql, so it is
            # at 0005 without the five tables. 0006 must recreate them.
            with psycopg.connect(url, autocommit=True) as conn:
                conn.execute(sql.SQL("set search_path to {}").format(ident))
                conn.execute(
                    "drop table conflict_review_deletions, "
                    "conflict_review_feedbacks, conflict_review_shares, "
                    "conflict_review_points, conflict_reviews cascade")
                conn.execute(
                    "update alembic_version set version_num = '0005'")
            subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"],
                           env=env, cwd=cwd, check=True)
            subprocess.run([sys.executable, "-c", PROBE],
                           env=env, cwd=cwd, check=True)
        finally:
            admin.execute(sql.SQL("drop schema {} cascade").format(ident))
    print("postgres migration smoke: OK")
    return 0


PROBE = """
from alembic.config import Config
from alembic.script import ScriptDirectory
from app.main import app
from app.db import pool, rows, session, one
from starlette.testclient import TestClient
from concurrent.futures import ThreadPoolExecutor

heads = ScriptDirectory.from_config(Config('alembic.ini')).get_heads()
assert len(heads) == 1, heads
with session():
    version = one('select version_num from alembic_version')['version_num']
    assert version == heads[0], (version, heads)
    columns = {(r['table_name'], r['column_name']) for r in rows(
        "select table_name, column_name from information_schema.columns "
        "where table_schema = current_schema()")}
    # 0003 status-card history, 0004 audit-62 contract fields,
    # 0005 doll bridge binding columns.
    for expected in [
        ('status_cards', 'superseded_at'), ('status_cards', 'removed_at'),
        ('messages', 'capsule_emotion'), ('messages', 'capsule_transcript'),
        ('status_cards', 'emotion'), ('status_cards', 'photo_object_key'),
        ('doll_bindings', 'device_label'), ('doll_bindings', 'slot'),
        ('doll_bindings', 'online'), ('doll_bindings', 'breathing'),
        ('doll_bindings', 'dnd'), ('doll_bindings', 'last_seen_at'),
        ('doll_bindings', 'bound_at'),
        ('device_tentative_alerts', 'event_id'),
        ('device_tentative_alerts', 'dismissed_at'),
        # 0006 conflict-review tables (recreated after the drop above).
        ('conflict_reviews', 'summary_text'),
        ('conflict_reviews', 'archived_memory_id'),
        ('conflict_review_points', 'pin_type'),
        ('conflict_review_shares', 'status'),
        ('conflict_review_feedbacks', 'rating'),
        ('conflict_review_deletions', 'deleted_at'),
    ]:
        assert expected in columns, expected
    indexes = {r['indexname'] for r in rows(
        "select indexname from pg_indexes where schemaname = current_schema()")}
    for expected in ['doll_bindings_user', 'doll_bindings_slot', 'device_alerts_owner',
                     'ix_conflict_reviews_couple_owner',
                     'ix_conflict_review_points_review']:
        assert expected in indexes, expected
with TestClient(app) as client:
    def post(route, **data):
        return client.post('/api/v1/auth/'+route, json=data)
    email = 'integration@example.test'
    code = post('register', email=email, password='localtest').json()['dev_code']
    token = post('verify', email=email, code=code).json()['refresh_token']
    with ThreadPoolExecutor(2) as executor:
        codes = list(executor.map(
            lambda _: post('refresh', refresh_token=token).status_code, range(2)))
        assert sorted(codes) == [200, 409], codes
pool.close()
print('probe: migrated to head', heads[0])
"""
if __name__ == "__main__":
    sys.exit(main())
