"""Generate extension icons (no dependencies). Run: python tools/make_icons.py"""
import math
import os
import struct
import zlib

OUT = os.path.join(os.path.dirname(__file__), "..", "extension", "icons")
SS = 4  # supersampling factor

# Trend line in unit coordinates (0..1), ending in an arrow head.
LINE = [(0.20, 0.70), (0.40, 0.50), (0.54, 0.62), (0.78, 0.34)]
HEAD = [(0.80, 0.24), (0.84, 0.44), (0.66, 0.30)]  # arrow-head triangle near the last point


def seg_dist(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def in_tri(px, py, tri):
    (x1, y1), (x2, y2), (x3, y3) = tri
    d1 = (px - x2) * (y1 - y2) - (x1 - x2) * (py - y2)
    d2 = (px - x3) * (y2 - y3) - (x2 - x3) * (py - y3)
    d3 = (px - x1) * (y3 - y1) - (x3 - x1) * (py - y1)
    neg = d1 < 0 or d2 < 0 or d3 < 0
    pos = d1 > 0 or d2 > 0 or d3 > 0
    return not (neg and pos)


def in_rrect(px, py, r):
    # rounded square covering 0.03..0.97
    lo, hi = 0.03, 0.97
    if px < lo or px > hi or py < lo or py > hi:
        return False
    cx = min(max(px, lo + r), hi - r)
    cy = min(max(py, lo + r), hi - r)
    return math.hypot(px - cx, py - cy) <= r


def pixel(u, v, size):
    width = 0.085 if size >= 48 else 0.11
    if not in_rrect(u, v, 0.22):
        return None
    # vertical gradient: indigo -> blue
    t = v
    bg = (int(37 + (29 - 37) * t), int(99 + (78 - 99) * t), int(235 + (216 - 235) * t))
    on_line = any(seg_dist(u, v, *LINE[i], *LINE[i + 1]) <= width / 2 for i in range(len(LINE) - 1))
    if on_line or in_tri(u, v, HEAD):
        return (255, 255, 255)
    return bg


def render(size):
    rows = []
    n = size * SS
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            r = g = b = a = 0
            for sy in range(SS):
                for sx in range(SS):
                    u = (x * SS + sx + 0.5) / n
                    v = (y * SS + sy + 0.5) / n
                    c = pixel(u, v, size)
                    if c:
                        r += c[0]; g += c[1]; b += c[2]; a += 1
            k = SS * SS
            row += bytes([r // a, g // a, b // a, 255 * a // k] if a else [0, 0, 0, 0])
        rows.append(bytes(row))
    return b"".join(rows)


def png(size, raw):
    def chunk(t, d):
        c = struct.pack(">I", len(d)) + t + d
        return c + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for s in (16, 32, 48, 128):
        with open(os.path.join(OUT, f"icon{s}.png"), "wb") as f:
            f.write(png(s, render(s)))
        print("wrote", f"icon{s}.png")
