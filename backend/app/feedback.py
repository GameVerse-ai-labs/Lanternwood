import hmac
from typing import Literal

from fastapi import APIRouter, Header, HTTPException, Request
from pydantic import BaseModel, Field

from . import version
from .config import READ_TOKEN, REVIEW_TOKEN
from .db import connect, within_limit

router = APIRouter(prefix="/api/feedback")
Category = Literal["bug", "feature", "ui", "gameplay", "accessibility", "performance", "security",
                   "privacy", "compliance", "operations"]
Priority = Literal["P0", "P1", "P2", "P3"]


class Report(BaseModel):
    category: Category
    body: str = Field(min_length=3, max_length=1000)
    build: str = Field(max_length=80)
    context: str | None = Field(default=None, max_length=300)


class Triage(BaseModel):
    priority: Priority | None = None
    status: Literal["open", "in_progress", "deployed"] | None = None


class Resolution(BaseModel):
    status: Literal["fixed", "closed"]
    pr_url: str = Field(pattern=r"^https://github\.com/[\w.-]+/[\w.-]+/pull/\d+$")
    note: str | None = Field(default=None, max_length=800)


def _allow(authorization: str, *tokens: str) -> None:
    given = authorization.removeprefix("Bearer ").encode()
    if not any(t and hmac.compare_digest(given, t.encode()) for t in tokens):
        raise HTTPException(403, "Not allowed")


@router.post("", status_code=201)
def submit(r: Report, request: Request):
    me = request.state.need_player()
    if not within_limit(f"feedback:{me['id']}", 10):
        raise HTTPException(429, "Too many reports. Try again in a minute.")
    with connect() as c:
        return c.execute(
            """INSERT INTO feedback (player_id, category, body, client_build, server_build, context)
               VALUES (%s,%s,%s,%s,%s,%s) RETURNING id, status""",
            (me["id"], r.category, r.body.strip(), r.build, version.label(), r.context)).fetchone()


@router.get("/mine")
def mine(request: Request):
    me = request.state.need_player()
    with connect() as c:
        return c.execute("""SELECT id, category, body, status, note, created_at FROM feedback
                            WHERE player_id=%s ORDER BY id DESC LIMIT 50""", (me["id"],)).fetchall()


@router.get("")
def backlog(authorization: str = Header("")):
    _allow(authorization, REVIEW_TOKEN, READ_TOKEN)
    return every()


def every() -> list[dict]:
    with connect() as c:
        return c.execute("""SELECT id, category, priority, body, status, client_build, server_build, context, pr_url,
                            note, created_at FROM feedback
                            ORDER BY status IN ('fixed','deployed','closed'), priority, id LIMIT 500""").fetchall()


@router.patch("/{fid}")
def triage(fid: int, t: Triage, authorization: str = Header("")):
    _allow(authorization, REVIEW_TOKEN)
    with connect() as c:
        row = c.execute("""UPDATE feedback SET priority=COALESCE(%s,priority), status=COALESCE(%s,status)
                           WHERE id=%s RETURNING id, priority, status""", (t.priority, t.status, fid)).fetchone()
    if not row:
        raise HTTPException(404, "No such report")
    return row


@router.post("/{fid}/resolution")
def resolve(fid: int, r: Resolution, authorization: str = Header("")):
    _allow(authorization, REVIEW_TOKEN)
    with connect() as c:
        row = c.execute("""UPDATE feedback SET status=%s, pr_url=%s, note=%s,
                           closed_at = CASE WHEN %s='closed' THEN now() END
                           WHERE id=%s RETURNING id, status""",
                        (r.status, r.pr_url, r.note, r.status, fid)).fetchone()
    if not row:
        raise HTTPException(404, "No such report")
    return row
