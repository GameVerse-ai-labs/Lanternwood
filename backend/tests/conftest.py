import os

import pytest

from backend.app import testdb

TEST_URL = testdb.check(os.environ.get("TEST_DATABASE_URL", ""))
for key in [k for k in os.environ if k.startswith("PG") or k == "APP_ENV"]:
    del os.environ[key]  # libpq settings could redirect the connection
os.environ["DATABASE_URL"] = TEST_URL
os.environ["FEEDBACK_REVIEW_TOKEN"] = "review-for-tests"
os.environ["FEEDBACK_READ_TOKEN"] = "read-for-tests"

from fastapi.testclient import TestClient  # noqa: E402

from backend.app import db  # noqa: E402
from backend.app.main import app  # noqa: E402

ORIGIN = {"Origin": "http://testserver"}


@pytest.fixture
def web():
    with TestClient(app) as c:
        with db.connect() as conn:
            assert conn.execute("SELECT current_database() AS d").fetchone()["d"].endswith("_test")
            conn.execute("TRUNCATE players, sessions, dawns, feedback, rate_hits RESTART IDENTITY CASCADE")
        yield c


@pytest.fixture
def player(web):
    assert web.post("/api/session", headers=ORIGIN).status_code == 200
    return web
