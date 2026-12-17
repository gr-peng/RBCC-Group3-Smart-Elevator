"""Run from backend with python -m backtest.run_benchmark. Synthetic stop snapshots."""
from pathlib import Path
import argparse
import json
import random
from statistics import mean
from config import LIFTS, body
from schemas import Rider, Solve
from solver.engine import solve
from solver.grid import spacing, raster
from solver.corridor import check_corridor


def snapshots(n, seed):
    rng = random.Random(seed)
    for i in range(n):
        kind = ("comfort","luggage","wheelchair")[i%3]
        lift = rng.choice(["standard","standard","large","huge"])
        c = LIFTS[lift]
        front = rng.choice([25,35,45,55,65,75])
        columns = [c.width/2 + k*55 for k in range(-2,3) if 25 <= c.width/2+k*55 <= c.width-25]
        slots = [(x,y) for x in columns for y in range(front,c.depth-24,55)]
        rng.shuffle(slots)
        if rng.random() < .4:
            slots.sort(key=lambda xy:xy[1])
        k = rng.randint(1,min(6,len(slots)))
        yield lift,kind,[(f"n{j}",p,rng.random()) for j,p in enumerate(slots[:k])]


def evaluate(lift,kind,people,guided):
    f = solve(Solve(lift_type=lift,riders=people,request_type=kind,guidance_enabled=guided))
    targets = {s["rider_id"]:s["to_xy"] for s in f["shift_assignments"]}
    final = [a.at(targets.get(a.id,a.xy)) for a in people]
    path = f["lane_path_cm"]
    fit, panel, space = bool(path), bool(path), None
    if kind=="wheelchair" and not path:
        c = LIFTS[lift]
        fit = bool(check_corridor(c,final,kind,body(kind),raster(c,final)[1],panel=False))
    if path and kind=="comfort":
        x,y = path[-1]
        space = spacing(final+[Rider(id="incoming",x_cm=x,y_cm=y)])
    return fit,panel,space


def pct(values):
    return round(100*mean(values),2) if values else None


def run(n=500,seed=20261217):
    data = list(snapshots(n,seed))
    rows = []
    for compliance in (.5,.75,.9):
        spaces, bulky, wheel = [], [], []
        for lift,kind,layout in data:
            people = [Rider(id=i,x_cm=x,y_cm=y,compliant=u<compliance) for i,(x,y),u in layout]
            a,b = [evaluate(lift,kind,people,g) for g in (False,True)]
            if kind=="comfort" and a[0] and b[0]:
                spaces.append((a[2],b[2]))
            if kind=="luggage" and not a[0]:
                bulky.append(b[0])
            if kind=="wheelchair":
                wheel.append((a[0],b[0],a[1],b[1]))
        def summary(j):
            return dict(spacing_cm=round(mean(r[j] for r in spaces),2) if spaces else None,
                        luggage_conversion_pct=pct(bulky) if j else 0,
                        wheelchair_fit_pct=pct([r[j] for r in wheel]),
                        wheelchair_panel_pct=pct([r[2+j] for r in wheel]))
        rows.append(dict(compliance_rate=compliance, baseline=summary(0), guided=summary(1),
                         spacing_gain_cm=round(mean(b-a for a,b in spaces),2) if spaces else None,
                         n_comfort_paired=len(spaces),n_luggage_initially_blocked=len(bulky),
                         n_wheelchair=len(wheel)))
    return dict(is_sample=False, synthetic=True, seed=seed, trials_per_rate=n, results=rows,
                unit="paired synthetic boarding snapshots", source="rule engine v1, no camera data")


if __name__=="__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--trials",type=int,default=500)
    parser.add_argument("--output",type=Path,default=Path(__file__).resolve().parents[2]/"web/public/data/backtest_results.json")
    args = parser.parse_args()
    result = run(args.trials)
    args.output.parent.mkdir(exist_ok=True,parents=True)
    args.output.write_text(json.dumps(result,indent=2)+"\n")
    print(args.output, result["results"])
