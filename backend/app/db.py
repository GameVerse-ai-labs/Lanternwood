"""Postgres access. Schema changes must be additive so a rollback stays compatible."""
import os
from contextlib import contextmanager

from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

SCHEMA = """
CREATE TABLE IF NOT EXISTS players (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name_a SMALLINT NOT NULL, name_b SMALLINT NOT NULL, hue SMALLINT NOT NULL,
  embers INT NOT NULL DEFAULT 0, shrines INT NOT NULL DEFAULT 0, dawns INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  player_id BIGINT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS dawns (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  seconds INT NOT NULL, party TEXT[] NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS feedback (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  player_id BIGINT REFERENCES players(id) ON DELETE CASCADE,
  category TEXT NOT NULL, priority TEXT NOT NULL DEFAULT 'P2', body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  client_build TEXT NOT NULL, server_build TEXT NOT NULL,
  pr_url TEXT, note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), closed_at TIMESTAMPTZ
);
ALTER TABLE feedback ADD COLUMN IF NOT EXISTS context TEXT;
CREATE TABLE IF NOT EXISTS rate_hits (
  bucket TEXT NOT NULL, window_start TIMESTAMPTZ NOT NULL, hits INT NOT NULL,
  PRIMARY KEY (bucket, window_start)
);
"""

_pool: ConnectionPool | None = None


def open_pool() -> None:
    global _pool
    _pool = ConnectionPool(
        os.environ["DATABASE_URL"], min_size=1, max_size=8, timeout=10, open=False,
        check=ConnectionPool.check_connection,  # serverless Postgres drops idle connections when it sleeps
        kwargs={"row_factory": dict_row},
    )
    _pool.open()
    _pool.wait(timeout=60)  # retries until the database accepts connections
    with connect() as c:
        c.execute("SELECT pg_advisory_xact_lock(734101)")
        c.execute(SCHEMA)


def close_pool() -> None:
    global _pool
    if _pool:
        _pool.close()
    _pool = None


@contextmanager
def connect():
    if _pool is None:
        raise RuntimeError("database pool is not open")
    with _pool.connection() as c:
        yield c


def ready() -> bool:
    try:
        with _pool.connection(timeout=2) as c:  # type: ignore[union-attr]
            c.execute("SET LOCAL statement_timeout = '1500ms'")
            c.execute("SELECT 1")
        return True
    except Exception:
        return False


def within_limit(bucket: str, limit: int) -> bool:
    """Count one hit in the current minute; False once over the limit."""
    with connect() as c:
        row = c.execute(
            """INSERT INTO rate_hits VALUES (%s, date_trunc('minute', now()), 1)
               ON CONFLICT (bucket, window_start) DO UPDATE SET hits = rate_hits.hits + 1
               RETURNING hits""", (bucket,)).fetchone()
    return row["hits"] <= limit
