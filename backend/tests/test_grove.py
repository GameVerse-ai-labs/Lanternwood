"""Rules of the forest, with a controlled clock and seeded randomness."""
import random

from backend.app.grove import DAWN_SECONDS, EMBER_COUNT, SHRINES, Grove, stone_pos


def make(n=1):
    g = Grove("TEST", 0.0, random.Random(5))
    return g, [g.join(i, f"P{i}", 0, 0.0) for i in range(n)]


def put(p, x, z):
    p.x, p.z = x, z


def light_all(g, p, now=1.0):
    for s in g.shrines:
        g._kindle(s, p, now)


def test_movement_is_speed_limited():
    g, [p] = make()
    x = p.x
    assert not g.move(p, x + 50, p.z, 0, 0, 0.1) and p.x == x
    assert not g.move(p, float("nan"), 0, 0, 0, 0.2)
    assert g.move(p, x + 1, p.z, 99, 0, 0.3) and p.y == 4.0


def test_speed_allowance_cannot_be_saved_up():
    g, [p] = make()
    assert not g.move(p, p.x + 20, p.z, 0, 0, 1000.0)


def test_ember_shrine_takes_one_at_a_time():
    g, [p] = make()
    s = g.shrines[0]
    put(p, s.spec["x"], s.spec["z"] + 3)
    g.act(p, 1)
    assert s.progress == 0
    p.embers = 5
    for _ in range(s.spec["need"]):
        g.act(p, 1)
    assert s.lit and p.embers == 0


def test_song_resets_on_a_wrong_note():
    g, [p] = make()
    s = g.shrines[1]
    put(p, s.spec["x"], s.spec["z"])
    s.melody = [0, 1, 2, 3]
    for i, n in enumerate([0, 1, 4]):
        g.sing(p, n, i)
    assert s.progress == 0
    for i, n in enumerate([0, 0, 1, 2, 3]):  # repeating the first note restarts from it
        g.sing(p, n, 10 + i)
    assert s.lit


def test_song_is_ignored_from_far_away():
    g, [p] = make()
    put(p, 0, 0)
    g.sing(p, g.shrines[1].melody[0], 1)
    assert g.shrines[1].progress == 0


def test_circle_needs_all_stones_at_once():
    g, [p] = make()
    s = g.shrines[2]
    for i, now in enumerate([1, 5, 13]):  # the first has gone out by the third
        put(p, *stone_pos(s.spec, i))
        g.act(p, now)
    assert not s.lit and s.progress == 2
    put(p, *stone_pos(s.spec, 0))
    g.act(p, 14)
    assert s.lit


def test_all_shrines_bring_dawn_then_a_new_night():
    g, [p, q] = make(2)
    light_all(g, p)
    assert g.phase == "dawn"
    assert {c for c in g.credits if c[0] == "dawns"} == {("dawns", 0), ("dawns", 1)}
    g.tick(1 + DAWN_SECONDS + 1)
    assert g.phase == "night" and g.night == 2 and not any(s.lit for s in g.shrines)
    assert len(g.embers) == EMBER_COUNT


def test_lantern_fades_and_a_brighter_friend_shares():
    g, [p, q] = make(2)
    put(p, 60, 0), put(q, 62, 0)
    p.light = 0.2
    g.tick(0.5)
    assert p.light > 0.2 and q.light < 1


def test_embers_regrow_and_avoid_shrines():
    g, [p] = make()
    i, (x, z) = next(iter(g.embers.items()))
    put(p, x, z)
    g._gather(p, 0)
    assert i not in g.embers and p.embers == 1
    g.tick(31)
    assert len(g.embers) == EMBER_COUNT
    assert all((x - s["x"]) ** 2 + (z - s["z"]) ** 2 > 80 for x, z in g.embers.values() for s in SHRINES)
