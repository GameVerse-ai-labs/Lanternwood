"""Daily cleanup. Usage: python -m backend.tools.retention [--dry-run]"""
import sys

from backend.app import db
from backend.app.config import RETENTION_DAYS

RULES = {
    "sessions": ("expires_at < now()", ()),
    "feedback": ("status='closed' AND closed_at < now() - make_interval(days => %s)", (RETENTION_DAYS,)),
    "rate_hits": ("window_start < now() - interval '1 day'", ()),
    # A guest whose last session expired can never sign in again.
    "players": ("created_at < now() - interval '1 day' AND NOT EXISTS "
                "(SELECT 1 FROM sessions s WHERE s.player_id = players.id)", ()),
}


def run(dry: bool) -> dict[str, int] | None:
    out = {}
    with db.connect() as c:
        if not c.execute("SELECT pg_try_advisory_xact_lock(734102) AS ok").fetchone()["ok"]:
            return None
        for table, (where, args) in RULES.items():
            if dry:
                out[table] = c.execute(f"SELECT count(*) AS n FROM {table} WHERE {where}", args).fetchone()["n"]
            else:
                out[table] = c.execute(f"DELETE FROM {table} WHERE {where}", args).rowcount
    return out


if __name__ == "__main__":
    db.open_pool()
    result = run("--dry-run" in sys.argv)
    print("Another cleanup is running." if result is None else result)
    db.close_pool()
