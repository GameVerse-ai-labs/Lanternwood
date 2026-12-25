import asyncio
import logging
import re
from contextlib import asynccontextmanager, suppress
from urllib.parse import urlsplit

from fastapi import FastAPI, HTTPException, Request, Response, WebSocket
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from . import accounts, db, feedback, version
from .config import CLIENT_IP_HEADER, HOSTED, LOCAL_DEV, SESSION_DAYS, WEB_DIR
from .realtime import hub

COOKIE = "__Host-lw" if HOSTED else "lw"
CSP = ("default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
       "font-src 'self' data:; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'none'; "
       "object-src 'none'; form-action 'self'")


async def cleanup_daily():
    from backend.tools import retention
    while True:
        try:
            await run_in_threadpool(retention.run, False)
        except Exception:
            logging.getLogger("lanternwood").exception("daily cleanup failed")
        await asyncio.sleep(86400)


@asynccontextmanager
async def lifespan(_: FastAPI):
    await run_in_threadpool(db.open_pool)
    hub.start()
    cleaner = asyncio.create_task(cleanup_daily()) if HOSTED else None
    yield
    if cleaner:
        cleaner.cancel()
        with suppress(asyncio.CancelledError):
            await cleaner
    await hub.stop()
    db.close_pool()


app = FastAPI(title="Lanternwood", lifespan=lifespan,
              docs_url="/api/docs" if LOCAL_DEV else None, redoc_url=None,
              openapi_url="/api/openapi.json" if LOCAL_DEV else None)
app.add_middleware(GZipMiddleware, minimum_size=1024)


def visitor_ip(request: Request) -> str:
    given = request.headers.get(CLIENT_IP_HEADER) if CLIENT_IP_HEADER else None
    return given or (request.client.host if request.client else "unknown")


def same_origin(headers) -> bool:
    origin = headers.get("origin")
    if not origin:
        return False
    parts = urlsplit(origin)
    return parts.netloc == headers.get("host") and (not HOSTED or parts.scheme == "https")


@app.middleware("http")
async def guard(request: Request, call_next):
    def need_player() -> dict:
        me = accounts.find(request.cookies.get(COOKIE))
        if not me:
            raise HTTPException(401, "No session")
        return me
    request.state.need_player = need_player
    path = request.url.path
    writes = request.method not in ("GET", "HEAD", "OPTIONS")
    # Reviewer calls carry a bearer token and no cookie; browser writes must be same-origin.
    if writes and "authorization" not in request.headers and not same_origin(request.headers):
        res: Response = JSONResponse({"detail": "Cross-site request refused"}, 403)
    else:
        res = await call_next(request)
    res.headers["X-Content-Type-Options"] = "nosniff"
    res.headers["X-Frame-Options"] = "DENY"
    res.headers["Referrer-Policy"] = "strict-origin"
    if not (LOCAL_DEV and path == "/api/docs"):
        res.headers["Content-Security-Policy"] = CSP
    if path.startswith("/api/"):
        res.headers["Cache-Control"] = "private, no-store"
    elif path.startswith("/assets/") and res.status_code == 200:
        res.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    else:
        res.headers["Cache-Control"] = "no-store"
    return res


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/ready")
def ready():
    return {"ok": True} if db.ready() else JSONResponse({"ok": False}, 503)


@app.get("/api/version")
def get_version():
    return version.info()


@app.get("/api/lobby")
async def lobby():
    return hub.counts()


@app.post("/api/session")
def session(request: Request, response: Response):
    me = accounts.find(request.cookies.get(COOKIE))
    if not me:
        if not db.within_limit(f"session:{visitor_ip(request)}", 30):
            raise HTTPException(429, "Too many new visitors from here. Try again in a minute.")
        token, me = accounts.create()
        response.set_cookie(COOKIE, token, max_age=SESSION_DAYS * 86400, httponly=True,
                            samesite="lax", secure=HOSTED, path="/")
    return accounts.public(me)


class Style(BaseModel):
    nameA: int = Field(ge=0, lt=len(accounts.FIRST))
    nameB: int = Field(ge=0, lt=len(accounts.LAST))
    hue: int = Field(ge=0, lt=len(accounts.HUES))


@app.put("/api/me")
def restyle(s: Style, request: Request):
    me = request.state.need_player()
    return accounts.public(accounts.restyle(me["id"], s.nameA, s.nameB, s.hue))


@app.delete("/api/me", status_code=204)
def forget(request: Request, response: Response):
    accounts.delete(request.state.need_player()["id"])
    response.delete_cookie(COOKIE, path="/", secure=HOSTED, httponly=True, samesite="lax")


@app.get("/api/dawns")
def dawns():
    return accounts.recent_dawns()


app.include_router(feedback.router)


@app.websocket("/api/play")
async def play(ws: WebSocket, grove: str = "", private: bool = False):
    me = None
    if same_origin(ws.headers):
        me = await run_in_threadpool(accounts.find, ws.cookies.get(COOKIE))
    code = grove.upper()
    if not me or (code and not re.fullmatch(r"~?[B-DF-HJ-NP-TV-XZ]{5}", code)):
        await ws.close(1008)
        return
    await hub.serve(ws, me, code, private)


@app.get("/{path:path}", include_in_schema=False)
def web(path: str):
    if path.startswith("api/"):
        raise HTTPException(404, "Not found")
    root = WEB_DIR.resolve()
    target = (root / path).resolve()
    if path and target.is_relative_to(root) and target.is_file():
        return FileResponse(target)
    if path and "." in path.rsplit("/", 1)[-1]:
        raise HTTPException(404, "Not found")
    if not (root / "index.html").is_file():
        raise HTTPException(503, "The web client has not been built. Run: npm run build")
    return FileResponse(root / "index.html")
