"""WebSocket transport: connections, groves and the shared tick.

Groves live in this process, so run exactly one instance (one uvicorn worker) until
grove routing is added. See docs/architecture.md.
"""
import asyncio
import json
import logging
import secrets
import time

from fastapi import WebSocket, WebSocketDisconnect

from . import accounts
from .grove import MAX_PLAYERS, Grove

log = logging.getLogger("lanternwood")
TICK = 1 / 12
CODE_CHARS = "BCDFGHJKLMNPQRSTVWXZ"  # no vowels: codes cannot spell words
MAX_GROVES = 200


class Client:
    def __init__(self, ws: WebSocket):
        self.ws, self.queue = ws, asyncio.Queue(maxsize=90)
        self.player = None
        self.dead = False

    def send(self, text: str) -> None:
        try:
            self.queue.put_nowait(text)
        except asyncio.QueueFull:
            self.dead = True  # too slow to keep up; the reader loop closes it

    async def pump(self) -> None:
        while True:
            await self.ws.send_text(await self.queue.get())


class Hub:
    def __init__(self):
        self.groves: dict[str, Grove] = {}
        self.clients: dict[str, dict[int, Client]] = {}
        self.task: asyncio.Task | None = None
        self.jobs: set[asyncio.Task] = set()

    def start(self):
        self.task = asyncio.create_task(self._run())

    async def stop(self):
        if self.task:
            self.task.cancel()
        if self.jobs:
            await asyncio.gather(*self.jobs, return_exceptions=True)

    def counts(self) -> dict:
        return {"players": sum(len(g.players) for g in self.groves.values()), "groves": len(self.groves)}

    def find(self, wanted: str, private: bool) -> Grove | None:
        now = time.monotonic()
        if wanted:
            g = self.groves.get(wanted)
            if g:
                return g if len(g.players) < MAX_PLAYERS else None
            if wanted.startswith("~"):
                wanted = ""  # that public grove has emptied; fall through to any open one
            else:
                private = True  # reopen a private invite link whose grove has emptied
        if not private:
            open_ = [g for g in self.groves.values() if g.code.startswith("~") and len(g.players) < MAX_PLAYERS]
            if open_:
                return max(open_, key=lambda g: len(g.players))
        if len(self.groves) >= MAX_GROVES:
            return None
        code = wanted or ("" if private else "~") + "".join(secrets.choice(CODE_CHARS) for _ in range(5))
        g = self.groves[code] = Grove(code, now)
        self.clients[code] = {}
        return g

    def _later(self, fn, *args):
        async def run():
            try:
                await asyncio.to_thread(fn, *args)
            except Exception:
                log.exception("could not save progress")
        t = asyncio.create_task(run())
        self.jobs.add(t)
        t.add_done_callback(self.jobs.discard)

    def flush(self, g: Grove) -> None:
        events, g.events = g.events, []
        credits, g.credits = g.credits, []
        for e in events:
            text = json.dumps(e, separators=(",", ":"))
            for c in self.clients[g.code].values():
                c.send(text)
        for kind, *rest in credits:
            self._later(accounts.record_dawn if kind == "dawn" else accounts.credit,
                        *(rest if kind == "dawn" else (rest[0], kind)))

    async def _run(self):
        while True:
            began = time.monotonic()
            for code, g in list(self.groves.items()):
                try:
                    g.tick(began)
                    self.flush(g)
                    text = json.dumps({"t": "s", "p": g.state()}, separators=(",", ":"))
                    for c in list(self.clients[code].values()):
                        c.send(text)
                        if c.dead:
                            self._later_close(c)
                except Exception:
                    log.exception("grove tick failed")
            await asyncio.sleep(max(0.005, TICK - (time.monotonic() - began)))

    def _later_close(self, c: Client):
        async def close():
            try:
                await c.ws.close(1013)
            except Exception:
                pass
        t = asyncio.create_task(close())
        self.jobs.add(t)
        t.add_done_callback(self.jobs.discard)

    async def serve(self, ws: WebSocket, account: dict, wanted: str, private: bool) -> None:
        await ws.accept()
        g = self.find(wanted, private)
        if g is None:
            await ws.send_text('{"t":"full"}')
            await ws.close(1000)
            return
        now = time.monotonic()
        c = Client(ws)
        p = c.player = g.join(account["id"], accounts.display_name(account), account["hue"], now)
        self.flush(g)
        self.clients[g.code][p.id] = c
        c.send(json.dumps({"t": "welcome", "you": p.id, "x": p.x, "z": p.z, "world": g.snapshot(now)}))
        pump = asyncio.create_task(c.pump())
        budget, stamp = 60.0, now
        try:
            while not c.dead:
                raw = await ws.receive_text()
                now = time.monotonic()
                budget, stamp = min(60.0, budget + (now - stamp) * 40), now
                budget -= 1
                if budget < 0 or len(raw) > 300:
                    await ws.close(1008)
                    break
                self._handle(g, c, p, raw, now)
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            pump.cancel()
            self.clients[g.code].pop(p.id, None)
            g.leave(p.id)
            self.flush(g)
            if not g.players:
                self.groves.pop(g.code, None)
                self.clients.pop(g.code, None)

    def _handle(self, g: Grove, c: Client, p, raw: str, now: float) -> None:
        try:
            m = json.loads(raw)
            t = m["t"]
            if t == "m":
                if not g.move(p, float(m["x"]), float(m["z"]), float(m["y"]), float(m["r"]), now):
                    c.send(json.dumps({"t": "fix", "x": p.x, "z": p.z}))
            elif t == "act":
                g.act(p, now)
            elif t == "sing":
                g.sing(p, int(m["n"]), now)
            elif t == "emote":
                g.emote(p, str(m["e"]))
        except (ValueError, KeyError, TypeError, OverflowError):
            return  # malformed input is ignored
        self.flush(g)


hub = Hub()
