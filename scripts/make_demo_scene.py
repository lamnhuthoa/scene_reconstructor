#!/usr/bin/env python3
"""Build the demo scene: a pagoda on one stone pillar, above a lotus pond.

Everything is generated here from formulas and random numbers with a fixed
seed. No photo, scan or third-party model is used, so the result can be shared
with the project. The building is a free interpretation of Chùa Một Cột in
Hanoi, not a survey of it.

Usage:  python scripts/make_demo_scene.py            (needs only numpy)
Output: frontend/public/demo-scene/ with pagoda.splat for phones, the sharper
        pagoda-detailed.splat for larger screens, and scene_manifest.json
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

OUT = Path(__file__).resolve().parent.parent / "frontend" / "public" / "demo-scene"
RNG = np.random.default_rng(1049)  # the year the pagoda was first built
SUN = np.array([0.55, 0.72, 0.42])
SUN /= np.linalg.norm(SUN)

points, normals, colors, sizes, flats = [], [], [], [], []


IDENTITY = np.eye(3)
# How many splats to use, relative to the light version for phones.
AMOUNT = 1.0


def many(count: float) -> int:
    return max(4, int(count * AMOUNT))


def spread(count):
    """Evenly spread points in the unit square: fewer gaps than random ones."""
    index = np.arange(count)[:, None]
    steps = np.array([0.7548776662466927, 0.5698402909980532])
    return ((RNG.uniform(0, 1, 2) + index * steps) % 1).T


def rgb(value: str) -> np.ndarray:
    """Hex colour to linear light."""
    v = np.array([int(value[i : i + 2], 16) for i in (1, 3, 5)]) / 255
    return v**2.2


def add(p, n, color, area, flat=0.12, jitter=0.06, overlap=0.68):
    """Add one surface; splats grow with the area each one has to cover."""
    count = len(p)
    if not count:
        return
    color = np.broadcast_to(color, (count, 3)).astype(float)
    shade = 1 + jitter * RNG.standard_normal((count, 1))
    size = np.broadcast_to(np.sqrt(np.asarray(area) / count) * overlap, (count,))
    points.append(p)
    normals.append(n / np.linalg.norm(n, axis=1, keepdims=True))
    colors.append(np.clip(color * shade, 0, 1))
    sizes.append(size * RNG.uniform(0.85, 1.15, count))
    flats.append(np.full(count, flat))


def quad(center, u, v, count, color, **options):
    """Flat rectangle with half extents ``u`` and ``v``."""
    center, u, v = (np.asarray(x, float) for x in (center, u, v))
    st = spread(count).T * 2 - 1
    # Keep splats inside the edge so that corners stay crisp.
    half = np.array([np.linalg.norm(u), np.linalg.norm(v)])
    inset = np.minimum(np.sqrt(4 * half.prod() / count) * 0.45 / half, 0.6)
    shown, st = st, st * (1 - inset)
    p = center + st[:, :1] * u + st[:, 1:] * v
    n = np.broadcast_to(np.cross(u, v), p.shape)
    area = 4 * np.linalg.norm(np.cross(u, v))
    c = color(shown) if callable(color) else color
    add(p, n, c, area, **options)


def box(center, half, density, color, axes=IDENTITY, faces="xXyYzZ", **options):
    center, axes = np.asarray(center, float), np.asarray(axes, float)
    for i, name in enumerate("xyz"):
        j, k = (i + 1) % 3, (i + 2) % 3
        for sign, face in ((-1, name), (1, name.upper())):
            if face not in faces:
                continue
            u, v = axes[j] * half[j], axes[k] * half[k] * sign
            count = many(4 * half[j] * half[k] * density * 0.36)
            quad(center + sign * axes[i] * half[i], u, v, count, color, **options)


def beam(start, end, thickness, density, color):
    start, end = np.asarray(start, float), np.asarray(end, float)
    along = end - start
    length = np.linalg.norm(along)
    along /= length
    side = np.cross(along, [0, 1, 0])
    side = side / np.linalg.norm(side) if np.linalg.norm(side) > 1e-6 else np.array([1.0, 0, 0])
    axes = np.stack([along, side, np.cross(along, side)])
    box((start + end) / 2, (length / 2, thickness, thickness), density, color, axes)


def cylinder(center, radius, height, count, color, **options):
    a, h = spread(count)
    a, h = a * 2 * np.pi, h * height
    n = np.stack([np.cos(a), np.zeros(count), np.sin(a)], 1)
    p = np.asarray(center, float) + n * radius
    p[:, 1] += h
    c = color(a, h) if callable(color) else color
    add(p, n, c, 2 * np.pi * radius * height, **options)


def mix(a, b, t):
    t = np.asarray(t)[:, None]
    return a * (1 - t) + b * t


def noise(x, z, scale):
    """Cheap smooth variation in 0..1."""
    return 0.5 + 0.25 * (
        np.sin(x * scale + 1.7 * np.sin(z * scale * 0.7))
        + np.sin(z * scale * 1.3 + 1.3 * np.sin(x * scale * 0.9))
    )


STONE, MOSS = rgb("#a8a294"), rgb("#6f7f55")
WOOD, DARK_WOOD, RED = rgb("#7a3f22"), rgb("#4b2716"), rgb("#9c3423")
TILE_A, TILE_B = rgb("#b4583a"), rgb("#7d3526")
GOLD = rgb("#d8a441")
BRICK_A, BRICK_B = rgb("#b06a4a"), rgb("#8d4f38")
GRASS_A, GRASS_B = rgb("#7f9f4a"), rgb("#4f7a3a")
WATER_A, WATER_B = rgb("#1f5a52"), rgb("#4f8f80")
LEAF_A, LEAF_B = rgb("#4c8f4a"), rgb("#86b55e")
PETAL, PETAL_TIP = rgb("#fbe3ea"), rgb("#e0527f")

POND = 4.9  # half width of the square pond
GROUND = 7.6  # radius of the round base
DECK = 2.55  # height of the wooden deck


def ground():
    r, a = spread(many(34000))
    r, a = (GROUND - 0.06) * np.sqrt(r), a * 2 * np.pi
    x, z = r * np.cos(a), r * np.sin(a)
    keep = np.maximum(abs(x), abs(z)) > POND + 0.3
    x, z = x[keep], z[keep]
    path = (abs(x) < 0.95) & (z > 0)
    c = mix(GRASS_B, GRASS_A, noise(x, z, 1.9))
    tile = (np.floor(x / 0.45) + np.floor(z / 0.45)) % 2
    c[path] = mix(BRICK_A, BRICK_B, tile[path] * 0.6)
    y = 0.42 + np.where(path, 0.02, 0.05 * RNG.uniform(0, 1, len(x)))
    n = np.stack([0.25 * RNG.standard_normal(len(x)), np.ones(len(x)), 0.25 * RNG.standard_normal(len(x))], 1)
    n[path] = [0, 1, 0]
    area = np.pi * GROUND**2 - (2 * POND + 0.6) ** 2
    add(np.stack([x, y, z], 1), n, c, area, flat=0.3, overlap=0.8)
    cylinder((0, -0.35, 0), GROUND, 0.8, many(6000),
             lambda a, h: mix(rgb("#6b5140"), rgb("#8b7560"), noise(a * 9, h * 5, 1.6)), overlap=0.8)
    r, a = spread(many(3000))
    r, a = (GROUND - 0.55) * np.sqrt(r), a * 2 * np.pi
    under = np.stack([r * np.cos(a), np.full(len(r), -0.35), r * np.sin(a)], 1)
    add(under, np.tile([0.0, -1, 0], (len(r), 1)), rgb("#6b5140"), np.pi * GROUND**2, overlap=0.95)


def pond():
    x, z = (spread(many(9000)) * 2 - 1) * POND
    ripple = noise(x + 0.4 * z, z, 2.6)
    c = mix(WATER_A, WATER_B, ripple**2 * 0.6)
    n = np.stack([0.05 * np.cos(3 * x), np.ones(len(x)), 0.05 * np.sin(3 * z)], 1)
    add(np.stack([x, np.zeros(len(x)), z], 1), n, c, 4 * POND**2, flat=0.05, jitter=0.03, overlap=0.95)

    def bricks(st):
        row = np.floor((st[:, 1] + 1) * 3)
        joint = np.abs(((st[:, 0] * 16 + row * 0.5) % 1) - 0.5) > 0.44
        c = mix(BRICK_A, BRICK_B, noise(st[:, 0] * 30, row * 3, 1.1))
        c[joint] = STONE * 0.8
        return c

    for sign in (-1, 1):
        for axis in (0, 2):
            half = [POND + 0.3, 0.32, 0.13]
            center = [0, 0.3, 0]
            other = 2 - axis
            center[other] = sign * (POND + 0.16)
            axes = np.eye(3) if axis == 0 else np.array([[0, 0, 1.0], [0, 1, 0], [1, 0, 0]])
            box(center, half, 420, bricks, axes, faces="zZ")
            box([center[0], 0.66, center[2]], [half[0], 0.05, 0.19], 500, STONE, axes)
            for t in np.linspace(-1, 1, 9):
                post = [center[0], 0.95, center[2]]
                post[axis] = t * (POND + 0.16)
                if other == 2 and sign == 1 and abs(post[0]) < 0.8:
                    continue
                box(post, (0.09, 0.26, 0.09), 900, STONE)
                ball(post[0], 1.27, post[2], 0.11, 70, STONE)
            for lo, hi in ((-1, -0.24), (0.24, 1)) if (other == 2 and sign == 1) else ((-1, 1),):
                rail = [center[0], 1.05, center[2]]
                rail[axis] = (lo + hi) / 2 * (POND + 0.16)
                box(rail, ((hi - lo) / 2 * (POND + 0.16), 0.045, 0.05), 700, STONE, axes)


def ball(x, y, z, radius, count, color, squash=1.0, **options):
    n = RNG.standard_normal((count, 3))
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    p = np.array([x, y, z]) + n * [radius, radius * squash, radius]
    add(p, n, color, 4 * np.pi * radius**2, **options)


def pillar():
    cylinder((0, -0.1, 0), 0.62, DECK, many(5200),
             lambda a, h: mix(STONE, MOSS, np.clip(1.15 - h * 1.1 + 0.4 * noise(a * 4, h * 6, 1.5), 0, 0.85)))
    for i in range(8):
        a = i * np.pi / 4
        reach = 1.45 * (np.sqrt(2) if i % 2 else 1.0)
        d = np.array([np.cos(a), 0, np.sin(a)])
        beam(d * 0.55 + [0, 1.25, 0], d * reach + [0, DECK - 0.12, 0], 0.075, 900, WOOD)
        beam(d * 0.3 + [0, DECK - 0.16, 0], d * reach + [0, DECK - 0.16, 0], 0.06, 700, DARK_WOOD)


def hall():
    planks = lambda st: mix(WOOD, DARK_WOOD, (np.floor(st[:, 0] * 11) % 2) * 0.35)  # noqa: E731
    box((0, DECK, 0), (1.75, 0.09, 1.75), 900, planks)
    for sign in (-1, 1):
        for axis in (0, 2):
            gate = axis == 0 and sign == 1
            for lo, hi in ((-1, -0.4), (0.4, 1)) if gate else ((-1, 1),):
                a, b = [0, 0, 0], [0, 0, 0]
                a[axis], b[axis] = lo * 1.66, hi * 1.66
                a[2 - axis] = b[2 - axis] = sign * 1.66
                for y in (0.34, 0.58):
                    beam(np.add(a, [0, DECK + y, 0]), np.add(b, [0, DECK + y, 0]), 0.03, 1500, RED)
                for t in np.linspace(lo, hi, 5 if gate else 11):
                    foot = [0, DECK, 0]
                    foot[axis], foot[2 - axis] = t * 1.66, sign * 1.66
                    beam(foot, np.add(foot, [0, 0.62, 0]), 0.032, 1200, RED)

    def door(st):
        panel = np.abs(st[:, 0]) < 0.52
        c = mix(rgb("#c98a4b"), rgb("#b87a3f"), noise(st[:, 0] * 9, st[:, 1] * 3, 1.2))
        c[panel] = RED
        bars = panel & ((np.abs(st[:, 0]) % 0.26 < 0.03) | (np.abs(st[:, 1] - 0.1) < 0.04))
        c[bars] = GOLD
        return c

    wall = lambda st: mix(rgb("#c98a4b"), RED, (np.abs(st[:, 1]) > 0.86) * 0.9)  # noqa: E731
    for face, color in (("Z", door), ("z", wall), ("x", wall), ("X", wall)):
        box((0, DECK + 0.8, 0), (1.08, 0.75, 1.08), 1500, color, faces=face)
    for x in (-1.12, 1.12):
        for z in (-1.12, 1.12):
            cylinder((x, DECK + 0.05, z), 0.1, 1.55, many(400), RED)
    box((0, DECK + 1.36, 1.13), (0.42, 0.13, 0.03), 5000, lambda st: mix(RED, GOLD, (np.abs(st).max(1) > 0.82) * 1.0))


def roof():
    eave, base, rise = 2.35, DECK + 1.42, 1.75

    def height(u, v):
        d = np.maximum(abs(u), abs(v))
        lift = 0.55 * (abs(u) * abs(v)) ** 5
        return base + rise * np.clip(1 - d, 0, 1) ** 1.45 + lift

    def surface(count, offset, sign):
        u, v = spread(count) * 1.96 - 0.98
        e = 1e-3
        du = (height(u + e, v) - height(u - e, v)) / (2 * e * eave)
        dv = (height(u, v + e) - height(u, v - e)) / (2 * e * eave)
        n = np.stack([-du, np.ones(count), -dv], 1) * sign
        return u, v, np.stack([u * eave, height(u, v) + offset, v * eave], 1), n

    u, v, p, n = surface(many(20000), 0, 1)
    across = np.where(abs(u) > abs(v), v, u) * eave
    along = np.maximum(abs(u), abs(v)) * eave
    rib = 0.5 + 0.5 * np.cos(across * 2 * np.pi / 0.2)
    course = (along / 0.16) % 1
    c = mix(TILE_B * 0.75, TILE_A, np.clip(rib * 0.85 + 0.15 * course, 0, 1))
    c = mix(c, MOSS, 0.35 * noise(p[:, 0], p[:, 2], 3.1) ** 2)
    p[:, 1] += 0.045 * rib
    add(p, n, c, (2 * eave) ** 2 * 1.35, flat=0.15, jitter=0.1)
    _, _, p, n = surface(many(4000), -0.12, -1)
    add(p, n, DARK_WOOD, (2 * eave) ** 2 * 1.35, overlap=0.8)

    t = np.linspace(-1, 1, 380)
    for axis in (0, 1):  # upturned edges
        for sign in (-1, 1):
            u, v = (t, np.full(380, sign)) if axis == 0 else (np.full(380, sign), t)
            tube(np.stack([u * eave, height(u, v) - 0.05, v * eave], 1), 0.085, 5, RED)
    t = np.linspace(0.04, 1.03, 240)
    for sx in (-1, 1):  # hip ridges with curled ends
        for sz in (-1, 1):
            q = np.minimum(t, 1)
            y = height(q * sx, q * sz) + 0.07 + 0.5 * np.clip(t - 0.93, 0, 1) * 4
            tube(np.stack([t * sx * eave, y, t * sz * eave], 1), 0.075, 7, TILE_A * 0.9)
    top = base + rise
    for sign in (-1, 1):  # two dragons, reduced to an S curve
        t = np.linspace(0, 1, 420)
        x = sign * (0.95 - 0.68 * t)
        y = top + 0.1 + 0.1 * np.sin(t * 2.6 * np.pi - 0.6) * (1.2 - t) + 0.2 * t**2
        tube(np.stack([x, y, np.zeros(420)], 1), 0.075 * (0.55 + 0.6 * t), 6, mix(GOLD, STONE, 0.35 * np.ones(420)))
    beam((-0.95, top - 0.04, 0), (0.95, top - 0.04, 0), 0.08, 1500, TILE_A)
    ball(0, top + 0.33, 0, 0.17, 700, GOLD)


def tube(path, radius, around, color):
    count = len(path) * around
    p = np.repeat(path, around, 0)
    tangent = np.repeat(np.gradient(path, axis=0), around, 0)
    tangent /= np.linalg.norm(tangent, axis=1, keepdims=True)
    side = np.cross(tangent, [0, 1, 0.01])
    side /= np.linalg.norm(side, axis=1, keepdims=True)
    up = np.cross(side, tangent)
    a = RNG.uniform(0, 2 * np.pi, count)[:, None]
    n = np.cos(a) * side + np.sin(a) * up
    r = np.broadcast_to(radius, (len(path),)).repeat(around)[:, None]
    length = np.linalg.norm(np.diff(path, axis=0), axis=1).sum()
    c = np.repeat(np.broadcast_to(color, (len(path), 3)), around, 0)
    add(p + n * r, n, c, 2 * np.pi * float(np.mean(r)) * length, overlap=0.75)


def stairs():
    steps, start, end = 12, POND + 0.4, 1.78
    for i in range(steps):
        z = start + (end - start) * (i + 0.5) / steps
        y = 0.55 + (DECK + 0.05 - 0.55) * (i + 1) / steps
        box((0, y - 0.1, z), (0.62, 0.1, 0.16), 1100, mix(STONE, BRICK_A, np.array([0.25]))[0], faces="xXYZ")
    for sign in (-1, 1):
        lo = np.array([sign * 0.7, 0.62, start + 0.1])
        hi = np.array([sign * 0.7, DECK + 0.02, end])
        beam(lo, hi, 0.1, 1100, STONE)
        beam(lo + [0, 0.5, 0], hi + [0, 0.5, 0], 0.045, 1400, STONE)
        for t in np.linspace(0, 1, 7):
            foot = lo + (hi - lo) * t
            beam(foot, foot + [0, 0.52, 0], 0.045, 1200, STONE)


def lotus():
    placed = []
    while len(placed) < 62:
        x, z = RNG.uniform(-POND + 0.5, POND - 0.5, 2)
        r = RNG.uniform(0.26, 0.6)
        clear = np.hypot(x, z) > 1.35 and not (abs(x) < 0.95 + r and z > 0)
        if clear and all(np.hypot(x - a, z - b) > (r + c) * 0.86 for a, b, c in placed):
            placed.append((x, z, r))
    for i, (x, z, r) in enumerate(placed):
        raised = RNG.uniform(0.03, 0.12) if i % 3 else RNG.uniform(0.25, 0.6)
        count = many(560 * r)
        rad, a = spread(count)
        rad, a = np.sqrt(rad), 0.12 + a * (2 * np.pi - 0.24)
        turn = RNG.uniform(0, 2 * np.pi)
        wave = 0.05 * np.sin(5 * a + turn) * rad**2
        p = np.stack([x + r * rad * np.cos(a + turn), raised + 0.16 * r * rad**2 + wave, z + r * rad * np.sin(a + turn)], 1)
        n = np.stack([-0.3 * rad * np.cos(a + turn), np.ones(count), -0.3 * rad * np.sin(a + turn)], 1)
        vein = np.abs(((a * 9 / np.pi) % 1) - 0.5) > 0.42
        c = mix(LEAF_A, LEAF_B, np.clip(rad * 0.8 + 0.3 * vein, 0, 1)) * RNG.uniform(0.8, 1.15)
        add(p, n, c, np.pi * r * r, flat=0.1, overlap=0.75)
        if i % 4 == 1:
            flower(x + r * 0.7, raised + RNG.uniform(0.3, 0.62), z + r * 0.5, RNG.uniform(0.2, 0.32))


def flower(x, y, z, size):
    tube(np.stack([np.full(40, x), np.linspace(0, y, 40), np.full(40, z)], 1), 0.018, 3, LEAF_A)
    for ring, (petals, tilt) in enumerate(((8, 0.45), (7, 0.85), (5, 1.2))):
        for k in range(petals):
            a = 2 * np.pi * (k + ring * 0.5) / petals
            out = np.array([np.cos(a), 0, np.sin(a)])
            side = np.array([-np.sin(a), 0, np.cos(a)])
            s, t = spread(many(24))
            t = t * 2 - 1
            bend = tilt + 0.55 * s
            width = 0.34 * np.sin(np.pi * np.clip(s * 0.86 + 0.1, 0, 1))
            axis = np.cos(bend)[:, None] * out + np.sin(bend)[:, None] * [0, 1, 0]
            p = np.array([x, y, z]) + size * (s[:, None] * axis + (width * t)[:, None] * side)
            n = np.cross(axis, side)
            n *= np.sign(n[:, 1:2] + 1e-9)
            add(p, n, mix(PETAL, PETAL_TIP, s**1.6), 0.5 * size * size, flat=0.12, jitter=0.03, overlap=0.72)
    ball(x, y + size * 0.22, z, size * 0.2, 40, GOLD)


def tree(x, z, height, crown, tint):
    path = np.stack([
        x + 0.25 * np.sin(np.linspace(0, 2.4, 160)),
        np.linspace(0.4, height, 160),
        z + 0.2 * np.sin(np.linspace(0, 3.1, 160)),
    ], 1)
    tube(path, np.linspace(0.15, 0.06, 160), 9, rgb("#6d5846"))
    for _ in range(crown):
        d = RNG.standard_normal(3)
        d /= np.linalg.norm(d)
        c = np.array([x, height + 0.25, z]) + d * RNG.uniform(0.3, 1.0) * [1.05, 0.7, 1.05]
        count = many(210)
        n = RNG.standard_normal((count, 3))
        n /= np.linalg.norm(n, axis=1, keepdims=True)
        p = c + n * 0.46 * RNG.uniform(0.55, 1, (count, 1)) ** 0.5
        leaf = mix(tint * 0.75, tint * 1.25, np.clip(0.5 + n[:, 1] * 0.5, 0, 1))
        add(p, n + 0.7 * RNG.standard_normal((count, 3)), leaf, 2.6, flat=0.18, jitter=0.18, overlap=0.72)


def light(p, n):
    """Soft sky light plus one shadowed sun, from depth maps of the points."""

    def visible(direction, cell, bias):
        side = np.cross(direction, [0.3, 0.1, 1.0])
        side /= np.linalg.norm(side)
        up = np.cross(direction, side)
        start = p + n * 0.05
        grid = lambda q: tuple(np.floor((q @ np.stack([side, up], 1) + 14) / cell).astype(int).T)  # noqa: E731
        depth = np.full((int(28 / cell) + 2,) * 2, -np.inf)
        np.maximum.at(depth, grid(p), p @ direction)
        return (start @ direction) > depth[grid(start)] - bias

    sky = np.zeros(len(p))
    total = np.zeros(len(p))
    samples = 96
    for i in range(samples):
        y = (i + 0.5) / samples
        a = i * np.pi * (3 - np.sqrt(5))
        d = np.array([np.cos(a) * np.sqrt(1 - y * y), y, np.sin(a) * np.sqrt(1 - y * y)])
        weight = np.clip(n @ d, 0, None) + 0.08
        total += weight
        sky += weight * visible(d, 0.09, 0.14)
    sky /= total
    sun = np.clip(n @ SUN, 0, None) * np.mean(
        [visible(SUN + 0.02 * RNG.standard_normal(3), 0.055, 0.12) for _ in range(12)], 0
    )
    facing = 0.55 + 0.45 * (n[:, 1] * 0.5 + 0.5)
    return (
        np.outer(sky * facing, [0.62, 0.74, 0.86])
        + np.outer(sun, [1.45, 1.22, 0.92])
        + np.outer(1 - sky, [0.10, 0.085, 0.07])
    )


def rotation_to(n):
    """Quaternion (w, x, y, z) turning the local z axis onto ``n``."""
    q = np.stack([1 + n[:, 2], -n[:, 1], n[:, 0], np.zeros(len(n))], 1)
    q[n[:, 2] < -0.9999] = [0, 1, 0, 0]
    return q / np.linalg.norm(q, axis=1, keepdims=True)


def build_scene(name: str, amount: float) -> None:
    global AMOUNT, RNG
    AMOUNT, RNG = amount, np.random.default_rng(1049)
    for part in (points, normals, colors, sizes, flats):
        part.clear()
    for build in (ground, pond, pillar, hall, roof, stairs, lotus):
        build()
    tree(-5.9, -2.9, 2.9, 15, rgb("#5f8f3f"))
    tree(5.7, -3.5, 3.5, 16, rgb("#74984a"))
    tree(-5.6, 3.4, 1.9, 8, rgb("#86a552"))

    p, n, c = (np.concatenate(x) for x in (points, normals, colors))
    size, flat = np.concatenate(sizes), np.concatenate(flats)
    shaded = c * light(p, n)
    shaded = np.clip(shaded * 1.12, 0, None)
    shaded = np.clip(shaded / (1 + 0.18 * shaded), 0, 1) ** (1 / 2.2)

    out = np.zeros(len(p), dtype=[("p", "<f4", 3), ("s", "<f4", 3), ("c", "u1", 4), ("q", "u1", 4)])
    out["p"] = p
    out["s"] = np.stack([size, size, size * flat], 1)
    out["c"] = np.concatenate([shaded * 255, np.full((len(p), 1), 247)], 1).round()
    out["q"] = np.clip(rotation_to(n) * 128 + 128, 0, 255).round()
    order = np.argsort(-size)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"{name}.splat").write_bytes(out[order].tobytes())

    lo, hi = np.percentile(p, 1, 0), np.percentile(p, 99, 0)
    manifest = {
        "schema_version": 2,
        "type": "generated_scene",
        "format": "splat",
                "viewer": {
            "cameraUp": [0, 1, 0],
            "initialCameraPosition": [9.6, 7.0, 14.2],
            "initialCameraLookAt": [0, 1.75, 0],
            "splatAlphaRemovalThreshold": 1,
            "sceneBounds": {
                "min": lo.round(3).tolist(),
                "max": hi.round(3).tolist(),
                "center": ((lo + hi) / 2).round(3).tolist(),
                "radius": round(float(np.linalg.norm(hi - lo) / 2), 3),
                "numSplats": len(p),
            },
        },
    }
    (OUT / "scene_manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"{name}: {len(p):,} splats, {out.nbytes / 1e6:.1f} MB")


def main() -> None:
    build_scene("pagoda-detailed", 2.6)
    build_scene("pagoda", 1.0)


if __name__ == "__main__":
    main()
