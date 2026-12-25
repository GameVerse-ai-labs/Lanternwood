"""Decides whether a URL may be used by tests, which truncate every table."""
import re
from urllib.parse import urlsplit


def check(url: str) -> str:
    u = urlsplit(url)
    name = u.path.removeprefix("/")
    if u.scheme not in ("postgres", "postgresql"):
        raise ValueError("tests need a postgres:// URL")
    if u.query or u.fragment:
        raise ValueError("query parameters can redirect the connection")
    if u.hostname != "127.0.0.1":
        raise ValueError("tests only run against 127.0.0.1")
    if not re.fullmatch(r"[a-z_]+_test", name):
        raise ValueError("the database name must end in _test")
    return url
