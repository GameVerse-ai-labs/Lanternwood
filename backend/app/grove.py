"""Authoritative rules for one shared forest. Pure: no I/O, clock and randomness are injected."""
import math
import random
from dataclasses import dataclass, field

from .config import LAYOUT

R = LAYOUT["worldRadius"]
LAKE, HEART, SHRINES = LAYOUT["lake"], LAYOUT["heart"], LAYOUT["shrines"]
MAX_PLAYERS = 16
EMBER_COUNT = 30
MAX_CARRY = LAYOUT["maxEmbers"]
SPEED_CAP = LAYOUT["runSpeed"] * 1.3
STONE_SECONDS = 11.0
DAWN_SECONDS = 80.0
EMOTES = ("wave", "bow", "sit", "cheer")


def dist(ax, az, bx, bz) -> float:
    return math.hypot(ax - bx, az - bz)


def stone_pos(s: dict, i: int) -> tuple[float, float]:
    a = i * math.tau / 3 + s["id"]
    return s["x"] + math.cos(a) * LAYOUT["stoneRadius"], s["z"] + math.sin(a) * LAYOUT["stoneRadius"]


@dataclass
class Player:
    id: int
    account: int
    name: str
    hue: int
    x: float = 0.0
    z: float = 7.0
    y: float = 0.0
    r: float = 0.0
    light: float = 1.0
    embers: int = 0
    slack: float = 4.0
    moved_at: float = 0.0
    sang_at: float = -9.0


@dataclass
class Shrine:
    spec: dict
    progress: int = 0
    lit: bool = False
    melody: list[int] = field(default_factory=list)
    stones: list[float] = field(default_factory=lambda: [0.0, 0.0, 0.0])  # expiry times

    def view(self, now: float) -> dict:
        return {"id": self.spec["id"], "progress": self.progress, "lit": self.lit,
                "stones": [round(max(0.0, t - now), 1) for t in self.stones]}


class Grove:
    def __init__(self, code: str, now: float, rng: random.Random | None = None):
        self.code, self.rng = code, rng or random.Random()
        self.players: dict[int, Player] = {}
        self.events: list[dict] = []   # broadcast to everyone
        self.credits: list[tuple] = []  # drained by the realtime layer into Postgres
        self.next_id = self.next_ember = 1
        self.night = 0
        self.last = now
        self._new_night(now)

    # ---- world ----
    def _new_night(self, now: float) -> None:
        self.night += 1
        self.phase, self.began, self.phase_ends = "night", now, 0.0
        self.shrines = [Shrine(s) for s in SHRINES]
        for s in self.shrines:
            if s.spec["kind"] == "song":
                s.melody = self._melody(s.spec["need"])
        self.embers: dict[int, tuple[float, float]] = {}
        self.regrow: list[float] = []
        for _ in range(EMBER_COUNT):
            self._spawn_ember()

    def _melody(self, n: int) -> list[int]:
        notes = [self.rng.randrange(5)]
        while len(notes) < n:
            k = self.rng.randrange(5)
            if k != notes[-1]:
                notes.append(k)
        return notes

    def _spawn_ember(self) -> tuple[int, float, float]:
        while True:
            a, d = self.rng.random() * math.tau, math.sqrt(self.rng.random()) * (R - 22)
            x, z = math.cos(a) * d, math.sin(a) * d
            if d < HEART["clear"] or dist(x, z, LAKE["x"], LAKE["z"]) < LAKE["r"] + 8:
                continue
            if any(dist(x, z, s["x"], s["z"]) < 9 for s in SHRINES):
                continue
            if any(dist(x, z, *e) < 9 for e in self.embers.values()):
                continue
            i = self.next_ember
            self.next_ember += 1
            self.embers[i] = (round(x, 2), round(z, 2))
            return i, *self.embers[i]

    def snapshot(self, now: float) -> dict:
        return {"code": self.code, "night": self.night, "phase": self.phase,
                "dawnLeft": round(max(0.0, self.phase_ends - now), 1),
                "embers": [[i, *p] for i, p in self.embers.items()],
                "shrines": [s.view(now) for s in self.shrines],
                "people": [self.person(p) for p in self.players.values()]}

    @staticmethod
    def person(p: Player) -> dict:
        return {"id": p.id, "name": p.name, "hue": p.hue}

    def state(self) -> list[list]:
        return [[p.id, round(p.x, 2), round(p.z, 2), round(p.y, 2), round(p.r, 2), round(p.light, 2), p.embers]
                for p in self.players.values()]

    # ---- people ----
    def join(self, account: int, name: str, hue: int, now: float) -> Player:
        a = self.rng.random() * math.tau
        p = Player(self.next_id, account, name, hue, x=math.cos(a) * 9, z=math.sin(a) * 9, moved_at=now)
        self.next_id += 1
        self.players[p.id] = p
        self.events.append({"t": "joined", "who": self.person(p)})
        return p

    def leave(self, pid: int) -> None:
        if self.players.pop(pid, None):
            self.events.append({"t": "left", "id": pid})

    # ---- actions ----
    def move(self, p: Player, x: float, z: float, y: float, r: float, now: float) -> bool:
        """Accept a position if reachable since the last one. False means 'send a correction'."""
        if not all(math.isfinite(v) for v in (x, z, y, r)):
            return False
        p.slack = min(6.0, p.slack + (now - p.moved_at) * SPEED_CAP)
        p.moved_at = now
        d = dist(x, z, p.x, p.z)
        if d > p.slack or math.hypot(x, z) > R + 1:
            return False
        p.slack -= d
        p.x, p.z, p.y, p.r = x, z, min(4.0, max(0.0, y)), r % math.tau
        self._gather(p, now)
        return True

    def _gather(self, p: Player, now: float) -> None:
        if p.embers >= MAX_CARRY:
            return
        for i, (x, z) in self.embers.items():
            if dist(p.x, p.z, x, z) < 1.9:
                del self.embers[i]
                self.regrow.append(now + 30)
                p.embers += 1
                p.light = min(1.0, p.light + 0.35)
                self.events.append({"t": "ember", "id": i, "by": p.id})
                self.credits.append(("embers", p.account))
                return

    def act(self, p: Player, now: float) -> None:
        for s in self.shrines:
            if s.lit or self.phase != "night":
                continue
            d = dist(p.x, p.z, s.spec["x"], s.spec["z"])
            kind = s.spec["kind"]
            if kind == "ember" and d < 5.5 and p.embers:
                p.embers -= 1
                s.progress += 1
                self.events.append({"t": "offer", "shrine": s.spec["id"], "by": p.id, "progress": s.progress})
                if s.progress >= s.spec["need"]:
                    self._kindle(s, p, now)
                return
            if kind == "song" and d < 12:
                s.progress = 0
                self.events.append({"t": "melody", "shrine": s.spec["id"], "notes": s.melody})
                return
            if kind == "circle" and d < 24:
                for i in range(3):
                    if dist(p.x, p.z, *stone_pos(s.spec, i)) < 3:
                        s.stones[i] = now + STONE_SECONDS
                        s.progress = sum(t > now for t in s.stones)
                        self.events.append({"t": "stone", "shrine": s.spec["id"], "stone": i, "by": p.id,
                                            "secs": STONE_SECONDS, "progress": s.progress})
                        if s.progress == 3:
                            self._kindle(s, p, now)
                        return

    def sing(self, p: Player, note: int, now: float) -> None:
        if not 0 <= note < 5 or now - p.sang_at < 0.12:
            return
        p.sang_at = now
        self.events.append({"t": "sing", "id": p.id, "n": note})
        for s in self.shrines:
            if (s.lit or s.spec["kind"] != "song" or self.phase != "night"
                    or dist(p.x, p.z, s.spec["x"], s.spec["z"]) >= 12):
                continue
            if note == s.melody[s.progress]:
                s.progress += 1
            else:
                s.progress = 1 if note == s.melody[0] else 0
            self.events.append({"t": "song", "shrine": s.spec["id"], "progress": s.progress})
            if s.progress == len(s.melody):
                self._kindle(s, p, now)

    def emote(self, p: Player, name: str) -> None:
        if name in EMOTES:
            self.events.append({"t": "emote", "id": p.id, "e": name})

    def _kindle(self, s: Shrine, by: Player, now: float) -> None:
        s.lit = True
        near = [p for p in self.players.values() if dist(p.x, p.z, s.spec["x"], s.spec["z"]) < 26 or p is by]
        self.credits += [("shrines", p.account) for p in near]
        self.events.append({"t": "kindled", "shrine": s.spec["id"], "by": [p.id for p in near]})
        if all(x.lit for x in self.shrines):
            self.phase, self.phase_ends = "dawn", now + DAWN_SECONDS
            secs = int(now - self.began)
            self.events.append({"t": "dawn", "secs": DAWN_SECONDS, "took": secs})
            self.credits += [("dawns", p.account) for p in self.players.values()]
            self.credits.append(("dawn", secs, [p.name for p in self.players.values()]))

    # ---- time ----
    def tick(self, now: float) -> None:
        dt, self.last = min(0.5, max(0.0, now - self.last)), now
        while self.regrow and self.regrow[0] <= now:
            self.regrow.pop(0)
            i, x, z = self._spawn_ember()
            self.events.append({"t": "grew", "ember": [i, x, z]})
        for s in self.shrines:
            if s.spec["kind"] == "circle" and not s.lit:
                s.progress = sum(t > now for t in s.stones)
        if self.phase == "dawn" and now >= self.phase_ends:
            self._new_night(now)
            self.events.append({"t": "night", "world": self.snapshot(now)})
        people = list(self.players.values())
        for p in people:
            rate = -1 / 210
            if self.phase == "dawn" or dist(p.x, p.z, 0, 0) < 14 or any(
                    s.lit and dist(p.x, p.z, s.spec["x"], s.spec["z"]) < 13 for s in self.shrines):
                rate = 0.3
            elif any(q is not p and q.light > p.light and dist(p.x, p.z, q.x, q.z) < 4.5 for q in people):
                rate = 0.08  # a brighter friend shares their flame
            p.light = min(1.0, max(0.0, p.light + rate * dt))
