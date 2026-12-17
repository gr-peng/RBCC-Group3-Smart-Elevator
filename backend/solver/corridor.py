"""Continuous clearance on short, axis-aligned BFS edges. All distances in cm."""
from collections import deque
import math
import numpy as np
from config import Body
from solver.grid import swept


def lane(b):
    r = b.lane/2
    return Body(r, r, r, b.lane, 0)


def blocked(b, path, a):
    return any(swept(shape, p, q, a.shape, a.xy)
               for p, q in zip(path, path[1:]) for shape in (lane(b), b))


def free_nodes(c, b, people, end):
    # Include exact door centre, edges of landing pockets and any exit anchor.
    R = b.lane/2
    xs = sorted({*range(0, c.width+1, 10), c.width/2, b.hx, c.width-b.hx,
                 R, c.width-R, (c.width-c.door)/2+R, (c.width+c.door)/2-R, *([end[0]] if end else [])})
    ys = sorted({*range(0, c.depth+1, 10), b.hy, c.depth-b.hy,
                 *([end[1]] if end else [])})
    X, Y = np.meshgrid(xs, ys)
    ok = (X >= b.hx) & (X <= c.width-b.hx) & (Y <= c.depth-b.hy)
    ok &= (Y >= b.hy) | (np.abs(X-c.width/2) <= (c.door-b.lane)/2)
    # Keep the full lane clear up to the landing.
    ok &= (X >= R) & (X <= c.width-R)
    for a in people:
        t = a.shape
        for s in (b, lane(b)):
            r = s.corner + t.corner
            dx = np.abs(X-a.x_cm)-(s.hx+t.hx-r)
            dy = np.abs(Y-a.y_cm)-(s.hy+t.hy-r)
            if r:
                ok &= np.maximum(0, dx)**2 + np.maximum(0, dy)**2 >= r*r-1e-7
            else:
                ok &= (dx >= 0) | (dy >= 0)
    return xs, ys, ok


def check_corridor(c, people, kind, b, edt, end=None, guided=True, panel=True):
    if b.lane > c.door:
        return None
    xs, ys, ok = free_nodes(c, b, people, end)
    parents, queue = {}, deque()
    for i, x in sorted(enumerate(xs), key=lambda pair: abs(pair[1]-c.width/2)):
        if ok[0,i]:
            parents[i,0] = None
            queue.append((i,0))
    best, score = None, -math.inf
    while queue:
        i, j = queue.popleft()
        x, y = xs[i], ys[j]
        landing = y >= b.hy
        if end is not None:
            landing = (x, y) == end
        elif kind == "wheelchair" and panel:
            landing &= c.width-x <= 62.5 and y <= 75
        if landing:
            if end or not guided:
                best = (i,j)
                break
            wall = min(x, c.width-x)
            near = min((math.hypot(a.x_cm-x, a.y_cm-y) for a in people), default=0)
            dist = edt[int(y//10), int(x//10)]
            margin = min(wall-b.hx, y-b.hy, c.depth-y-b.hy)
            if kind == "wheelchair":
                value = x-y
            elif kind == "elderly":
                value = -wall + .05*y
            elif kind in ("luggage", "cart", "stroller", "family"):
                value = y - .4*wall + .05*near
            else:
                value = near + .18*y + .06*dist + .35*min(10, margin)
            if value > score:
                score, best = value, (i,j)
        for k, m in ((i,j+1),(i-1,j),(i+1,j),(i,j-1)):
            if 0 <= k < len(xs) and 0 <= m < len(ys) and ok[m,k] and (k,m) not in parents:
                parents[k,m] = (i,j)
                queue.append((k,m))
    if best is None:
        return None
    path = []
    while best is not None:
        i,j = best
        if len(path) >= 2 and (path[-1][0] == path[-2][0] == xs[i] or
                               path[-1][1] == path[-2][1] == ys[j]):
            path.pop()
        path.append((xs[i],ys[j]))
        best = parents[best]
    path.reverse()
    # Grid neighbours alone do not guarantee clearance between nodes.
    if any(blocked(b,path,a) for a in people):
        return None
    return path


def polygon(path, b):
    # A corridor ribbon. At bends use the centreline plus width for precise rendering.
    if not path:
        return []
    r = b.lane / 2
    return [[x-r,y] for x,y in path] + [[x+r,y] for x,y in reversed(path)]
