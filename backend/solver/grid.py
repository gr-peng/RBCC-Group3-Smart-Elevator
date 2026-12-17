"""Analytic footprints plus a 10 cm raster for occupancy and clearance ranking."""
from functools import lru_cache
import math
import numpy as np
from scipy.ndimage import distance_transform_edt


def within(c, b, p):
    x, y = p
    return b.hx <= x <= c.width-b.hx and b.hy <= y <= c.depth-b.hy


def overlaps(a, p, b, q):
    r = a.corner + b.corner
    dx = abs(p[0]-q[0]) - (a.hx+b.hx-r)
    dy = abs(p[1]-q[1]) - (a.hy+b.hy-r)
    if not r:
        return max(dx, dy) < -1e-7
    return max(dx, 0)**2 + max(dy, 0)**2 < r*r - 1e-7


def layout_ok(c, people):
    for i, a in enumerate(people):
        if not within(c, a.shape, a.xy):
            return False
        if any(overlaps(a.shape, a.xy, b.shape, b.xy) for b in people[:i]):
            return False
    return True


def swept(a, p, end, b, q, other_end=None):
    """Exact linearly interpolated overlap using relative motion and a rounded box."""
    other_end = other_end or q
    x, y = p[0]-q[0], p[1]-q[1]
    u, v = end[0]-other_end[0]-x, end[1]-other_end[1]-y
    r = a.corner+b.corner
    w, h = a.hx+b.hx-r, a.hy+b.hy-r
    if abs(x) > w+r+abs(u) or abs(y) > h+r+abs(v):
        return False
    # The squared distance to the core rectangle is piecewise quadratic.
    cuts = [0., 1.]
    for z, d, s in ((x,u,w), (y,v,h)):
        if d:
            cuts.extend(t for t in ((-s-z)/d, (s-z)/d) if 0 < t < 1)
    cuts.sort()
    for lo, hi in zip(cuts, cuts[1:]):
        t = (lo+hi)/2
        if not r:
            if abs(x+t*u) < w-1e-7 and abs(y+t*v) < h-1e-7:
                return True
            continue
        A = B = C = 0.
        for z, d, s in ((x,u,w), (y,v,h)):
            if abs(z+d*t) > s:
                off = z - math.copysign(s, z+d*t)
                A += d*d
                B += d*off
                C += off*off
        t = max(lo, min(hi, -B/A)) if A else lo
        if (A*t+2*B)*t+C < r*r-1e-7:
            return True
    return False


@lru_cache(maxsize=4)
def centers(c):
    return np.meshgrid(np.arange(5, c.width, 10), np.arange(5, c.depth, 10))


def mask(b, x, y, p):
    dx = np.abs(x-p[0]) - (b.hx-b.corner)
    dy = np.abs(y-p[1]) - (b.hy-b.corner)
    if b.corner:
        return np.maximum(dx, 0)**2 + np.maximum(dy, 0)**2 <= b.corner**2
    return (dx <= 0) & (dy <= 0)


def raster(c, people):
    x, y = centers(c)
    occ = np.zeros_like(x, dtype=bool)
    for a in people:
        occ |= mask(a.shape, x, y, a.xy)
    return occ, distance_transform_edt(np.pad(~occ, 1))[1:-1, 1:-1]*10


def spacing(people):
    if len(people) < 2:
        return 0.
    return sum(min(math.dist(a.xy, b.xy) for b in people if b.id != a.id)
               for a in people) / len(people)
