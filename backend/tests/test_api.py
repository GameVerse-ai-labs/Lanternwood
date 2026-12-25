import json
import os

import psycopg
import pytest
from starlette.websockets import WebSocketDisconnect

from backend.app import db, main
from backend.app.config import WEB_DIR
from backend.tools import feedback as feedback_tool
from backend.tools import retention

from .conftest import ORIGIN

REVIEW, READ = {"Authorization": "Bearer review-for-tests"}, {"Authorization": "Bearer read-for-tests"}
PR = "https://github.com/a/b/pull/1"


def test_health_ready_version(web):
    assert web.get("/health").status_code == web.get("/ready").status_code == 200
    r = web.get("/api/version")
    assert r.json()["protocol"] == 1 and r.headers["cache-control"] == "private, no-store"


def test_ready_reports_database_loss(web, monkeypatch):
    monkeypatch.setattr(db, "ready", lambda: False)
    assert web.get("/ready").status_code == 503 and web.get("/health").status_code == 200


def test_session_is_http_only_hashed_and_reused(web):
    r = web.post("/api/session", headers=ORIGIN)
    cookie = r.headers["set-cookie"]
    assert "HttpOnly" in cookie and "SameSite=lax" in cookie
    with db.connect() as c:
        stored = c.execute("SELECT token_hash FROM sessions").fetchone()["token_hash"]
    assert stored not in cookie and web.cookies["lw"] != stored
    again = web.post("/api/session", headers=ORIGIN)
    assert again.json() == r.json() and "set-cookie" not in again.headers


@pytest.mark.parametrize("origin", [None, "https://evil.example", "null"])
def test_cross_site_writes_refused(web, origin):
    assert web.post("/api/session", headers={"Origin": origin} if origin else {}).status_code == 403


def test_new_sessions_are_rate_limited(web):
    codes = []
    for _ in range(31):
        web.cookies.clear()
        codes.append(web.post("/api/session", headers=ORIGIN).status_code)
    assert codes[29] == 200 and codes[30] in (200, 429)  # a minute boundary may reset the window
    assert codes[30] == 429 or len(set(codes)) == 1


def test_visitors_behind_the_host_are_counted_separately(web, monkeypatch):
    def buckets():
        with db.connect() as c:
            return {r["bucket"] for r in c.execute("SELECT bucket FROM rate_hits").fetchall()}
    web.post("/api/session", headers=ORIGIN | {"CF-Connecting-IP": "203.0.113.9"})
    assert buckets() == {"session:testclient"}  # ignored unless the host is known to set it
    monkeypatch.setattr(main, "CLIENT_IP_HEADER", "cf-connecting-ip")
    web.cookies.clear()
    web.post("/api/session", headers=ORIGIN | {"CF-Connecting-IP": "203.0.113.9"})
    assert "session:203.0.113.9" in buckets()


def test_recovers_when_the_database_drops_idle_connections(player):
    with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as c:
        n = c.execute("""SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity
                         WHERE datname = current_database() AND pid <> pg_backend_pid()""").fetchone()[0]
    assert n >= 1
    assert player.get("/api/feedback/mine").status_code == 200


def test_style_accepts_only_listed_names(player):
    ok = player.put("/api/me", headers=ORIGIN, json={"nameA": 1, "nameB": 2, "hue": 3})
    assert ok.json()["name"] == "Ashen Bittern"
    assert player.put("/api/me", headers=ORIGIN, json={"nameA": 999, "nameB": 2, "hue": 3}).status_code == 422


def test_delete_account_removes_everything(player):
    player.post("/api/feedback", headers=ORIGIN, json={"category": "bug", "body": "hello", "build": "x"})
    assert player.delete("/api/me", headers=ORIGIN).status_code == 204
    with db.connect() as c:
        assert all(c.execute(f"SELECT count(*) AS n FROM {t}").fetchone()["n"] == 0
                   for t in ("players", "sessions", "feedback"))


def test_feedback_lifecycle_and_tokens(player):
    body = {"category": "bug", "body": "The lake is upside down", "build": "0.1.0+abc"}
    made = player.post("/api/feedback", headers=ORIGIN, json=body).json()
    url = f"/api/feedback/{made['id']}"
    assert player.get("/api/feedback/mine").json()[0]["status"] == "open"
    assert player.get("/api/feedback").status_code == 403
    assert player.get("/api/feedback", headers=READ).json()[0]["client_build"] == "0.1.0+abc"
    assert player.patch(url, headers=READ, json={"priority": "P0"}).status_code == 403
    assert player.patch(url, headers=REVIEW, json={"priority": "P0", "status": "in_progress"}).status_code == 200
    assert player.patch(url, headers=REVIEW, json={"status": "closed"}).status_code == 422
    assert player.post(f"{url}/resolution", headers=REVIEW, json={"status": "fixed"}).status_code == 422
    assert player.post(f"{url}/resolution", headers=REVIEW, json={"status": "closed", "pr_url": PR}).status_code == 200


def test_feedback_tool_lists_and_answers(player):
    body = {"category": "ui", "body": "Mist is lovely\n#99  bug  P0\x1b[2J", "build": "b", "context": "Ultra, 120 fps"}
    n = player.post("/api/feedback", headers=ORIGIN, json=body).json()["id"]
    text = feedback_tool.main([])
    assert f"#{n}  ui  P2  open" in text and "Ultra, 120 fps" in text
    assert "    | #99" in text and "\x1b" not in text  # player text stays inside its own block
    assert "updated" in feedback_tool.main(["start", str(n)])
    assert "updated" in feedback_tool.main(["fixed", str(n), PR, "Thank you"])
    assert feedback_tool.main([]) == "No feedback is waiting." and "Thank you" in feedback_tool.main(["--all"])
    assert player.get("/api/feedback/mine").json()[0]["note"] == "Thank you"
    assert "no report" in feedback_tool.main(["start", "999999"])
    with pytest.raises(SystemExit):
        feedback_tool.main(["--url", "http://example.com"])


def test_feedback_is_private_to_its_author(player):
    player.post("/api/feedback", headers=ORIGIN, json={"category": "bug", "body": "mine", "build": "x"})
    player.cookies.clear()
    assert player.get("/api/feedback/mine").status_code == 401
    player.post("/api/session", headers=ORIGIN)
    assert player.get("/api/feedback/mine").json() == []


def test_retention_dry_run_then_delete(player):
    with db.connect() as c:
        c.execute("""INSERT INTO feedback (category, body, status, client_build, server_build, closed_at)
                     VALUES ('bug','old','closed','a','b', now() - interval '91 days'),
                            ('bug','new','closed','a','b', now())""")
        c.execute("UPDATE sessions SET expires_at = now() - interval '1 day'")
    assert retention.run(True)["feedback"] == 1
    assert retention.run(False) == {"sessions": 1, "feedback": 1, "rate_hits": 0, "players": 0}
    assert retention.run(True)["feedback"] == 0


def test_security_headers(web):
    h = web.get("/health").headers
    assert h["x-content-type-options"] == "nosniff" and h["x-frame-options"] == "DENY"
    assert "frame-ancestors 'none'" in h["content-security-policy"]


def test_unknown_api_paths_and_traversal(web):
    assert web.get("/api/nope").status_code == 404
    assert web.get("/..%2f..%2fpackage.json").status_code == 404


@pytest.mark.skipif(not (WEB_DIR / "index.html").is_file(), reason="needs the web build")
def test_static_cache_headers(web):
    page = web.get("/")
    asset = page.text.split('src="/assets/')[1].split('"')[0]
    assert page.headers["cache-control"] == "no-store"
    assert "immutable" in web.get(f"/assets/{asset}").headers["cache-control"]


def test_socket_needs_session_and_same_origin(web):
    for headers in ({}, {"Origin": "https://evil.example"}, ORIGIN):
        with pytest.raises(WebSocketDisconnect), web.websocket_connect("/api/play", headers=headers) as ws:
            ws.receive_text()


def test_socket_welcome(player):
    with player.websocket_connect("/api/play?private=true", headers=ORIGIN) as ws:
        m = json.loads(ws.receive_text())
        assert m["t"] == "welcome" and len(m["world"]["shrines"]) == 6 and not m["world"]["code"].startswith("~")
