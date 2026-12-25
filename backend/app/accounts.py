"""Anonymous guest accounts. Names are picked from fixed word lists, never typed."""
import hashlib
import secrets

from .config import LAYOUT, SESSION_DAYS
from .db import connect

FIRST, LAST, HUES = LAYOUT["names"]["first"], LAYOUT["names"]["last"], LAYOUT["hues"]


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def display_name(p: dict) -> str:
    return f"{FIRST[p['name_a'] % len(FIRST)]} {LAST[p['name_b'] % len(LAST)]}"


def public(p: dict) -> dict:
    return {"name": display_name(p), "nameA": p["name_a"], "nameB": p["name_b"], "hue": p["hue"],
            "embers": p["embers"], "shrines": p["shrines"], "dawns": p["dawns"]}


def create() -> tuple[str, dict]:
    token = secrets.token_urlsafe(32)
    with connect() as c:
        p = c.execute(
            "INSERT INTO players (name_a, name_b, hue) VALUES (%s,%s,%s) RETURNING *",
            (secrets.randbelow(len(FIRST)), secrets.randbelow(len(LAST)), secrets.randbelow(len(HUES))),
        ).fetchone()
        c.execute("INSERT INTO sessions VALUES (%s,%s, now() + make_interval(days => %s))",
                  (_hash(token), p["id"], SESSION_DAYS))
    return token, p


def find(token: str | None) -> dict | None:
    if not token:
        return None
    with connect() as c:
        return c.execute(
            """SELECT p.* FROM sessions s JOIN players p ON p.id = s.player_id
               WHERE s.token_hash = %s AND s.expires_at > now()""", (_hash(token),)).fetchone()


def restyle(player_id: int, a: int, b: int, hue: int) -> dict:
    with connect() as c:
        return c.execute("UPDATE players SET name_a=%s, name_b=%s, hue=%s WHERE id=%s RETURNING *",
                         (a, b, hue, player_id)).fetchone()


def delete(player_id: int) -> None:
    with connect() as c:
        c.execute("DELETE FROM players WHERE id=%s", (player_id,))


def credit(player_id: int, column: str) -> None:
    if column not in ("embers", "shrines", "dawns"):
        raise ValueError(column)
    with connect() as c:
        c.execute(f"UPDATE players SET {column} = {column} + 1 WHERE id=%s", (player_id,))


def record_dawn(seconds: int, party: list[str]) -> None:
    with connect() as c:
        c.execute("INSERT INTO dawns (seconds, party) VALUES (%s,%s)", (seconds, party))


def recent_dawns() -> list[dict]:
    with connect() as c:
        rows = c.execute("SELECT seconds, party, created_at FROM dawns ORDER BY id DESC LIMIT 10").fetchall()
    return [{"seconds": r["seconds"], "party": r["party"], "at": r["created_at"].isoformat()} for r in rows]
