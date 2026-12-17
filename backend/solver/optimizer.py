"""Bounded search for displacement slots, followed by exact assignment and replay."""
from itertools import product
from math import dist
import numpy as np
from scipy.optimize import linear_sum_assignment
from solver.grid import overlaps, swept, within
from solver.corridor import blocked


def limit(a):
    if a.stubborn or not a.compliant:
        return 0
    return 20 if a.persona == "elderly" else 50


def disjoint(a, dest, others):
    return all(not swept(a.shape, a.xy, dest, b.shape, b.xy, q) for b, q in others)


def assign(movers, destinations, fixed, b, path):
    costs = np.full((len(movers),len(movers)), 1e9)
    for i,a in enumerate(movers):
        for j,q in enumerate(destinations):
            d = dist(a.xy,q)
            if d <= limit(a) and not blocked(b,path,a.at(q)):
                costs[i,j] = d*d
    rows, cols = linear_sum_assignment(costs)
    chosen = [(a,a.xy) for a in fixed]
    result = []
    for i,j in zip(rows,cols):
        a, q = movers[i], destinations[j]
        if costs[i,j] >= 1e9 or not disjoint(a,q,chosen):
            return None
        chosen.append((a,q))
        result.append((a,q))
    return result


def slots(a, c, b, path, fixed):
    step = limit(a)
    if not step:
        return []
    xs = {a.x_cm, *range(25,c.width-24,10), a.shape.hx, c.width-a.shape.hx}
    ys = {a.y_cm, *range(25,c.depth-24,10), a.shape.hy, c.depth-a.shape.hy}
    candidates = [p for p in product(xs,ys)
                  if 0 < dist(p,a.xy) <= step and within(c,a.shape,p)]
    # Prefer shorter steps, keeping soon-to-exit riders forward on ties.
    candidates.sort(key=lambda p: (dist(a.xy,p), p[1] if a.destination > 1 else -p[1], p[0]))
    result = []
    for q in candidates:
        if any(overlaps(a.shape,q,r.shape,r.xy) for r in fixed):
            continue
        if blocked(b,path,a.at(q)):
            continue
        if disjoint(a,q,[(r,r.xy) for r in fixed]):
            result.append(q)
            if len(result) == 10:
                break
    return result


def solve_shifts(c, people, kind, b, end=None, leaving=None):
    if b.lane > c.door:
        return None
    centre = c.width/2
    offset = (c.door-b.lane)/2
    best, cost = None, float("inf")
    for x in dict.fromkeys((centre, centre-offset, centre+offset)):
        y = end[1] if end else b.hy
        path = [(x,0), (x,y)]
        if end and end[0] != x:
            path.append(end)
        elif not end and kind == "wheelchair" and c.width-x > 62.5:
            path.append((c.width-55,y))
        movers, fixed = [], []
        for a in people:
            (movers if blocked(b,path,a) else fixed).append(a)
        if not movers or len(movers) > 5 or any(not limit(a) for a in movers):
            continue
        if leaving:
            fixed.append(leaving)
        choices = []
        for a in movers:
            opts = slots(a,c,b,path,fixed)
            if not opts:
                break
            choices.append(opts)
        if len(choices) != len(movers):
            continue
        # Explore only consistent combinations. The search is deliberately bounded.
        attempts = 0
        def search(picked):
            nonlocal attempts, best, cost
            if attempts > 100:
                return
            i = len(picked)
            if i == len(movers):
                plan = assign(movers, [q for _,q in picked], fixed, b, path)
                if plan:
                    loss = 500*len(plan) + sum(dist(a.xy,q)**2 for a,q in plan)
                    if loss < cost:
                        best, cost = plan, loss
                return
            a = movers[i]
            for q in choices[i]:
                attempts += 1
                if attempts > 100:
                    return
                if disjoint(a,q,picked):
                    search(picked+[(a,q)])
                    if best:
                        return
        search([])
    return best
