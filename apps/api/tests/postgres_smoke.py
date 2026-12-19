"""Run from apps/api with TEST_DATABASE_URL set to an isolated pgvector test DB."""
import os
import secrets
import subprocess
import sys
from pathlib import Path


def main():
    import psycopg
    from psycopg import sql
    url = os.environ["TEST_DATABASE_URL"]
    schema = "tm_test_" + secrets.token_hex(10)
    ident = sql.Identifier(schema)
    with psycopg.connect(url, autocommit=True) as admin:
        if not admin.execute("select 1 from pg_extension where extname='vector'").fetchone():
            raise RuntimeError("Enable pgvector in the test database first")
        if admin.execute("select to_regclass('public.alembic_version') is not null or to_regclass('public.users') is not null").fetchone()[0]:
            raise RuntimeError("Use a dedicated empty test database")
        admin.execute(sql.SQL("create schema {}").format(ident))
        try:
            env = dict(os.environ, DATABASE_URL=url, ENVIRONMENT="test",
                       DEV_CODES="1", SMTP_HOST="", JWT_SECRET=secrets.token_hex(32),
                       PGOPTIONS="-c search_path="+schema+",public")
            cwd = Path(__file__).resolve().parents[1]
            for args in (["-m","alembic","upgrade","head"],["-c",PROBE]):
                subprocess.run([sys.executable,*args],env=env,cwd=cwd,check=True)
        finally:
            admin.execute(sql.SQL("drop schema {} cascade").format(ident))


PROBE = """
from app.main import app
from app.db import pool, session, one
from starlette.testclient import TestClient
from concurrent.futures import ThreadPoolExecutor
with session():
    assert one('select version_num from alembic_version')['version_num']=='0002'
with TestClient(app) as client:
    def post(route, **data):
        return client.post('/api/v1/auth/'+route,json=data)
    email='integration@example.test'
    code=post('register',email=email,password='localtest').json()['dev_code']
    token=post('verify',email=email,code=code).json()['refresh_token']
    with ThreadPoolExecutor(2) as executor:
        codes=list(executor.map(lambda _:post('refresh',refresh_token=token).status_code,range(2)))
        assert sorted(codes)==[200,409], codes
pool.close()
"""
if __name__ == "__main__":
    main()
