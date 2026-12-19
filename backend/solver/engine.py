import math
import time
from config import LIFTS, body
from solver.corridor import check_corridor, polygon
from solver.grid import raster, spacing
from solver.optimizer import solve_shifts


def solve(req, *, entry_spot=None):
    t = time.perf_counter()
    c, riders = LIFTS[req.lift_type], req.riders
    leaving = next((a for a in riders if a.id == req.exit_id), None)
    others = [a for a in riders if a.id != req.exit_id]
    end = leaving.xy if leaving else None
    kind = leaving.persona if leaving else req.request_type
    b = leaving.shape if leaving else body(kind, req.extra_clearance_cm)
    occ, edt = raster(c, riders)
    # A staged door position still needs the same swept-path and landing checks.
    path = check_corridor(c, others, kind, b, edt, end or entry_spot, req.guidance_enabled)
    clear_now = bool(path)
    shifts = []
    if not path and req.guidance_enabled:
        plan = solve_shifts(c, others, kind, b, end or entry_spot, leaving)
        if plan:
            targets = {a.id:q for a,q in plan}
            projected = [a.at(targets.get(a.id, a.xy)) for a in others]
            path = check_corridor(c, projected, kind, b, raster(c,projected)[1], end or entry_spot)
            if path:
                shifts = [dict(rider_id=a.id, from_xy=a.xy, to_xy=q,
                               shift_cm=round(math.dist(a.xy,q),2), priority=i+1)
                          for i,(a,q) in enumerate(plan)]
    spot = None
    if path and not end and req.guidance_enabled:
        x,y = path[-1]
        spot = dict(x_cm=x, y_cm=y, radius_cm=round(b.hx), label="YOUR SPOT",
                    corridor_width_cm=b.lane)
    ms = round((time.perf_counter()-t)*1000,3)
    return dict(event="guidance_frame", source="sim", lift_type=req.lift_type,
                timestamp_ms=time.time_ns()//1000000, solver_latency_ms=ms,
                lobby_status="SHIFTING" if shifts else "CLEAR" if path else "FULL",
                pre_arrival_sec=8 if kind=="elderly" else 6,
                riders=[a.wire() for a in riders], shift_assignments=shifts,
                incoming_spot=spot, clear_corridor_poly=polygon(path,b) if req.guidance_enabled else [],
                lane_path_cm=path or [], lane_width_cm=b.lane,
                metrics=dict(occupancy_pct=round(100*occ.mean(),1), doorway_clear=clear_now,
                             avg_spacing_cm=round(spacing(riders),1), solver_ms=ms),
                privacy_blob_grid=None)
