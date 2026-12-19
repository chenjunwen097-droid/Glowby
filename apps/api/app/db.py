import os
import sqlite3
import threading
from contextlib import contextmanager
from pathlib import Path

url = os.getenv('DATABASE_URL')
local_lock = threading.RLock()
if url:
    from psycopg.rows import dict_row
    from psycopg_pool import ConnectionPool

    pool = ConnectionPool(url, min_size=1, max_size=10, timeout=5,
                          check=ConnectionPool.check_connection,
                          kwargs={"row_factory":dict_row, "connect_timeout":3})

    class Session(threading.local):
        connection = None

        def execute(self, sql, args):
            if self.connection is None:
                self.connection = pool.getconn()
            return self.connection.execute(sql, args)

        def finish(self, commit):
            conn, self.connection = self.connection, None
            if conn is not None:
                try:
                    conn.commit() if commit else conn.rollback()
                finally:
                    pool.putconn(conn)

        def commit(self):
            self.finish(True)

        def rollback(self):
            self.finish(False)

    db = Session()
else:
    db = sqlite3.connect(os.getenv("LOCAL_DB","draft.sqlite"), check_same_thread=False)
    db.row_factory = sqlite3.Row
    db.execute("pragma foreign_keys=on")
    if not db.execute("select 1 from sqlite_master where name='users'").fetchone():
        db.executescript(Path(__file__).with_name("schema.sql").read_text())
    # BUG-009: upgrade a pre-history status_cards table in place, preserving rows.
    cols = [r[1] for r in db.execute("pragma table_info(status_cards)")]
    if cols and "id" not in cols:
        db.execute("pragma foreign_keys=off")
        db.executescript("""
            CREATE TABLE status_cards_new(id text primary key,
                couple_id text references couples on delete cascade,user_id text,
                note text check(length(note)<=120),created_at bigint,expires_at bigint,
                superseded_at bigint,removed_at bigint);
            INSERT INTO status_cards_new(id,couple_id,user_id,note,created_at,expires_at)
                SELECT user_id||'-'||coalesce(created_at,0),couple_id,user_id,note,
                       created_at,expires_at FROM status_cards;
            DROP TABLE status_cards;
            ALTER TABLE status_cards_new RENAME TO status_cards;
        """)
        db.execute("pragma foreign_keys=on")
    db.execute("CREATE INDEX IF NOT EXISTS status_cards_history "
               "ON status_cards(couple_id,created_at,id)")
    db.execute("CREATE INDEX IF NOT EXISTS status_cards_active "
               "ON status_cards(user_id,superseded_at,removed_at,expires_at)")
    # AUDIT-03 (#62): add contract columns to a pre-existing local database.
    for table, column, kind in [
            ("messages", "capsule_emotion", "text"),
            ("messages", "capsule_audio_object_key", "text"),
            ("messages", "capsule_audio_duration_sec", "int"),
            ("messages", "capsule_transcript", "text"),
            ("status_cards", "emotion", "text"),
            ("status_cards", "photo_object_key", "text"),
            ("room_darkroom_prints", "author_id", "text"),
            ("room_darkroom_prints", "note", "text"),
            ("room_darkroom_prints", "created_at", "bigint")]:
        existing = [r[1] for r in db.execute(f"pragma table_info({table})")]
        if existing and column not in existing:
            db.execute(f"alter table {table} add column {column} {kind}")
    db.executescript(Path(__file__).with_name("0002.sql").read_text())
    # Hardware bridge: add binding/state columns to an existing doll_bindings
    # table, then create the metadata-only alert table. Done as ALTER (not a
    # CREATE TABLE IF NOT EXISTS with extra columns) so a fresh DB that already
    # has the 3-column table from schema.sql still gets all new columns.
    if not db.execute("select 1 from sqlite_master where name='doll_bindings'").fetchone():
        db.execute("CREATE TABLE doll_bindings(couple_id text references couples on delete cascade,user_id text,device_id text)")
    bind_cols = [r[1] for r in db.execute("pragma table_info(doll_bindings)")]
    for column, ddl in (
        ("device_label", "text"),
        ("slot", "text"),
        ("online", "int default 0"),
        ("breathing", "int default 0"),
        ("dnd", "int default 0"),
        ("last_seen_at", "bigint"),
        ("bound_at", "bigint"),
    ):
        if bind_cols and column not in bind_cols:
            db.execute(f"alter table doll_bindings add column {column} {ddl}")
    db.executescript(Path(__file__).with_name("0003.sql").read_text())


def run(sql,*args):
    return db.execute(sql.replace('?','%s') if url else sql,args)


def rows(sql,*args):
    return [dict(r) for r in run(sql,*args)]


def one(sql,*args):
    return next(iter(rows(sql,*args)),None)


@contextmanager
def session(write=False):
    if not url:
        with local_lock:
            try:
                yield
            finally:
                db.rollback()
        return
    try:
        if write:
            # Serialize short state transitions across API and cleanup workers.
            run("select pg_advisory_xact_lock(845014)")
        yield
    finally:
        db.rollback()
