import os
import sqlite3
import threading
from contextlib import contextmanager
from pathlib import Path
from . import config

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
    db.executescript(Path(__file__).with_name("0002.sql").read_text())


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
