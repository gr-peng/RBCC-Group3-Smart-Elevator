"""One authoritative ride. Wall time is supplied by the WS hub for deterministic replay."""
import math
from milestones import bypass
from interactive_rides import InteractiveRide, RIDES
import time
from config import LIFTS, body
from schemas import Control, Hall, Rider, Scenario, Solve
from scenarios import scenario, compliance, FITS
from solver.engine import solve
from solver.grid import layout_ok, swept, spacing, raster


class Game:
    def __init__(self):
        self.guidance = True
        self.rate = .75
        self.lift = None
        self.case = None
        self.seed = None
        self.phase = "idle"
        self.plan = None
        self.seq = 0
        self.people = {}
        self.log = []
        self.yaw = 0
        self.pitch = 0
        self.moves = {}
        self.walk = None
        self.remaining = 0
        self.floor = 1
        self.target_floor = 1
        self.extra = 0
        self.kind = "comfort"
        self.exiting = []
        self.queue = []
        self.distance = 0
        self.waited = False
        self.round = None
        self.showcase = self.demo = False
        self.mission = None
        self.interactive = None
        self.decisions = []
        self.external_lobby = "idle"
        self.pickup_extra = 0
        self.comparison = None
        self.hold = 0.

    def handle(self, event):
        if isinstance(event, Control):
            if event.guidance_enabled is not None:
                self.guidance = event.guidance_enabled
            if event.compliance_rate is not None:
                self.rate = event.compliance_rate
            for field, attr in (("lift_type","lift"),("seed","seed"),("scenario_id","case")):
                if getattr(event,field) is not None:
                    setattr(self,attr,getattr(event,field))
            if self.round:
                for a in self.people.values():
                    if a.id != "player":
                        a.compliant = compliance(self.round["seed"],a,self.rate)
                if self.phase in ("pre_arrival","boarding","exchange") and not self.walk:
                    self.invalidate()
            return
        if isinstance(event, Hall):
            opts = Scenario(seed=event.seed if event.seed is not None else self.seed,
                            scenario_id=event.scenario_id or self.case or 1,
                            lift_type=event.lift_type or self.lift,
                            persona=event.request_type, compliance_rate=self.rate, showcase=event.showcase, mission=event.mission)
            if opts.lift_type and opts.lift_type not in FITS[opts.scenario_id-1]:
                raise ValueError("Unsupported lift and scenario pair")
            # Direct calls can also start from lower floors.
            spec = scenario(opts.model_copy(update={"floor":event.floor}))
            self.round = spec
            self.showcase = event.showcase
            self.mission = event.mission
            self.demo = bool(self.showcase or self.mission)
            self.decisions = []
            self.external_lobby = "waiting" if self.mission == "skip_empty_lobby" else "idle"
            self.pickup_extra = event.pickup_extra_cm if self.demo else 0
            self.comparison = None
            self.hold = 0.
            self.cabin = LIFTS[spec["lift_type"]]
            self.floor, self.target_floor = event.floor, 1
            self.kind, self.extra = event.request_type, event.extra_clearance_cm
            self.people = {a["id"]:Rider(**a) for a in spec["riders"]}
            if self.mission == "vienna_door_hog":
                self.people["npc_1"].extra_clearance_cm = self.pickup_extra
            if self.mission:
                for rider in self.people.values():
                    rider.compliant = compliance(spec["seed"], rider, self.rate)
            self.stops = list(spec["stops"])
            self.waited = False
            self.distance, self.log, self.serial = 0., [], 0
            self.yaw = self.pitch = 0
            self.walk = None
            self.interactive = None
            if self.mission in RIDES:
                self.plan, self.moves, self.queue, self.exiting = None, {}, [], []
                self.interactive = InteractiveRide(self)
                return
            if spec.get("spawn"):
                x, y = spec["spawn"]
                self.people["player"] = Rider(id="player", x_cm=x, y_cm=y)
                self.queue, self.exiting = [], []
                self.yaw = math.pi
                self.travel()
                self.remaining = 2.5
                return
            self.prepare([], ["player"])
            if body(self.kind,self.extra).lane > self.cabin.door:
                self.replan()
                self.phase = "incompatible"
                self.remaining = 0
            return
        if not self.round:
            return
        if self.interactive:
            return self.interactive.handle(event)
        self.yaw, self.pitch = event.yaw_rad, event.pitch_rad
        if not event.in_cabin:
            return
        old = self.people.get("player")
        if not old and (self.phase != "boarding" or not self.plan or self.plan["lobby_status"] != "CLEAR"):
            raise ValueError("Wait for open doors and a clear lane")
        if event.pressed_floor is not None and not old and event.pressed_floor >= self.floor:
            raise ValueError("Choose a lower floor")
        new = Rider(id="player",x_cm=event.x_cm,y_cm=event.y_cm,persona=self.kind,
                    extra_clearance_cm=self.extra, group_id="family_player" if self.kind=="family" else None)
        if old is None or old.xy != new.xy:
            others = [a for a in self.people.values() if a.id!="player"]
            if not layout_ok(self.cabin, others+[new]):
                raise ValueError("Player footprint outside cabin or occupied")
            if old and any(swept(old.shape,old.xy,new.xy,a.shape,a.xy) for a in others):
                raise ValueError("Player path obstructed")
            if self.walk:
                raise ValueError("Wait until the boarding or exiting NPC finishes")
            self.people["player"] = new
            if old and self.phase in ("pre_arrival","exchange"):
                self.invalidate()
            if not old:
                self.queue.clear()
                self.phase = "select_floor"
                self.invalidate()
        if event.pressed_floor is not None and self.phase == "select_floor":
            if event.pressed_floor >= self.floor:
                raise ValueError("Choose a lower floor")
            self.target_floor = event.pressed_floor
            self.stops = [s for s in self.stops if self.target_floor < s["floor"] < self.floor]
            self.travel()

    def invalidate(self):
        self.plan, self.moves = None, {}

    def prepare(self, exiting, queue):
        self.exiting = [i for i in exiting if i in self.people]
        self.queue = list(queue)
        self.phase = "pre_arrival"
        self.remaining = 8. if self.current_kind() == "elderly" else 6.
        if self.demo:
            self.remaining = 3.5 if self.mission else 2.5
        self.start_task()

    def start_task(self):
        self.origins = {a.id:a.xy for a in self.people.values()}
        self.invalidate()

    def current_kind(self):
        if self.exiting:
            return self.people[self.exiting[0]].persona
        if self.queue and self.queue[0]!="player":
            return self.queue[0]
        return self.kind

    def travel(self):
        self.phase = "travel"
        self.remaining = 1.
        self.invalidate()

    def buffer(self):
        if self.exiting:
            return self.people[self.exiting[0]].extra_clearance_cm
        if self.queue == ["player"]:
            return self.extra
        return self.pickup_extra if self.current_kind() == "luggage" else 0

    def trip_plan(self, req):
        if self.mission == "vienna_door_hog" and self.queue == ["player"]:
            return solve(req, entry_spot=(90, 35))
        if self.showcase and self.queue == ["player"]:
            # Both experimental arms enter at the same place, just inside the sill.
            return solve(req, entry_spot=(self.cabin.width / 2, 35))
        plan = solve(req)
        if not self.showcase or self.floor != 7 or self.queue != ["luggage"]:
            return plan
        # The person playing moves first. Check which NPC moves would actually
        # remain necessary after that single step, before advertising a cue.
        cue = next((s for s in plan["shift_assignments"] if s["rider_id"] == "player"), None)
        if not cue:
            return plan
        me = self.people["player"]
        dest = cue["to_xy"]
        if any(swept(me.shape, me.xy, dest, a.shape, a.xy) for a in req.riders if a.id != me.id):
            return plan
        after = [a.at(dest) if a.id == me.id else a for a in req.riders]
        follow = solve(req.model_copy(update={"riders": after}))
        if follow["lobby_status"] != "FULL" and all(s["rider_id"] != me.id for s in follow["shift_assignments"]):
            plan.update(shift_assignments=[cue, *follow["shift_assignments"]],
                        lane_path_cm=follow["lane_path_cm"], clear_corridor_poly=follow["clear_corridor_poly"],
                        incoming_spot=follow["incoming_spot"])
        return plan

    def player_cue(self):
        return self.demo and self.plan and any(
            s["rider_id"] == "player" for s in self.plan["shift_assignments"])

    def replan(self):
        riders = list(self.people.values())
        req = Solve(lift_type=self.round["lift_type"], riders=riders,
                    request_type=self.current_kind(), guidance_enabled=self.guidance,
                    exit_id=self.exiting[0] if self.exiting else None,
                    extra_clearance_cm=self.buffer())
        self.plan = self.trip_plan(req)
        # Compare the exact same snapshot before anybody moves, not two different rides.
        if self.showcase and self.floor == 7 and self.comparison is None and self.queue == ["luggage"]:
            base = self.trip_plan(req.model_copy(update={"extra_clearance_cm":0}))
            def measure(p):
                return dict(lane_cm=p["lane_width_cm"], status=p["lobby_status"],
                            player_cm=sum(a["shift_cm"] for a in p["shift_assignments"] if a["rider_id"]=="player"),
                            move_cm=sum(a["shift_cm"] for a in p["shift_assignments"] if a["rider_id"]!="player"))
            self.comparison = dict(base=measure(base), actual=measure(self.plan))
        shifts = self.plan["shift_assignments"]
        for s in shifts:
            a = self.people[s["rider_id"]]
            if a.id != "player" and math.dist(self.origins[a.id],s["to_xy"]) > (20 if a.persona=="elderly" else 50):
                self.plan.update(lobby_status="FULL",shift_assignments=[],incoming_spot=None,
                                 lane_path_cm=[],clear_corridor_poly=[])
                return
        self.moves = {s["rider_id"]:s for s in shifts if s["rider_id"]!="player"}
        self.duration = max([s["shift_cm"]/self.people[i].shape.speed for i,s in self.moves.items()] or [.01])
        if self.demo and self.moves:
            self.duration = max(self.duration, 1.5)
        self.progress = 0.

    def move(self, dt):
        # A player must physically follow their cue before NPCs commit a joint move.
        if any(s["rider_id"]=="player" for s in self.plan["shift_assignments"]):
            return
        self.progress = min(1., self.progress+dt/self.duration)
        for i,s in self.moves.items():
            a = self.people[i]
            xy = tuple(p+(q-p)*self.progress for p,q in zip(s["from_xy"],s["to_xy"]))
            self.distance += math.dist(a.xy,xy)
            self.people[i] = a.at(xy)
        if self.progress >= 1.:
            self.invalidate()
            self.replan()

    def approaching(self):
        # Keep the waiting parent to the side of the exiting traveler.
        x = self.cabin.width/2 if self.mission or self.floor == 7 else self.cabin.width-15
        return Rider(id=f"pickup_{self.serial+1}", persona=self.queue[0], x_cm=x, y_cm=-115,
                     destination=4 if self.floor == 7 else 1,
                     extra_clearance_cm=self.pickup_extra if self.queue[0] == "luggage" else 0)

    def begin_walk(self):
        path = list(self.plan["lane_path_cm"])
        if self.exiting:
            i = self.exiting[0]
            path.reverse()
            if self.demo:
                path.append((path[-1][0],-140))
        elif self.demo:
            a = self.approaching()
            self.serial += 1
            i = a.id
            a.compliant = compliance(self.round["seed"],a,self.rate)
            self.people[i] = a
            path = [a.xy, (path[0][0],a.y_cm), *path]
        else:
            self.serial += 1
            i = f"pickup_{self.serial}"
            kind = self.queue[0]
            self.people[i] = Rider(id=i,persona=kind,x_cm=path[0][0],y_cm=0,
                                   group_id=i if kind=="family" else None)
            self.people[i].compliant = compliance(self.round["seed"],self.people[i],self.rate)
        self.walk = (i,path[1:])

    def walk_step(self, dt):
        i, path = self.walk
        a = self.people[i]
        budget = dt*(58 if self.demo else a.shape.speed)
        while path and budget > 0:
            p,q = a.xy,path[0]
            d = math.dist(p,q)
            if d <= budget:
                budget -= d
                a = a.at(path.pop(0))
            else:
                a = a.at([x+(y-x)*budget/d for x,y in zip(p,q)])
                break
        self.people[i] = a
        if not path:
            if self.exiting:
                del self.people[self.exiting.pop(0)]
                outcome = "exited"
            else:
                self.queue.pop(0)
                outcome = "boarded"
            self.log.append(dict(floor=self.floor, id=i, kind=a.persona, result=outcome))
            self.walk = None
            if self.demo:
                self.hold = .6 if self.queue else 1.4
            self.start_task()

    def advance(self, dt):
        if self.interactive:
            return self.interactive.advance(dt)
        if self.phase in ("idle","arrived","select_floor","incompatible"):
            return
        if self.phase in ("travel","wait_next","pre_arrival"):
            self.remaining = max(0., self.remaining-dt)
        if self.phase == "travel":
            if not self.remaining:
                self.floor -= 1
                if self.floor == self.target_floor:
                    self.phase = "arrived"
                elif self.stops and self.floor == self.stops[0]["floor"]:
                    stop = self.stops.pop(0)
                    if self.mission and bypass(self, stop):
                        return
                    self.prepare(stop["exiting"],stop["boarding"])
                    if self.queue or self.exiting:
                        self.replan()
                else:
                    self.remaining = 1.
            return
        if self.phase == "wait_next":
            if not self.remaining:
                self.people.clear()
                self.prepare([],["player"])
                self.replan()
            return
        if self.hold > 0:
            self.hold -= dt
            return
        if self.walk:
            self.walk_step(dt)
            if not self.walk and (self.queue or self.exiting):
                self.replan()
            return
        if not self.exiting and not self.queue:
            self.travel()
            return
        if self.plan is None:
            self.replan()
        if self.moves and not (self.showcase and self.remaining > 3.5):
            self.move(dt)
        status = self.plan["lobby_status"]
        if self.phase == "pre_arrival":
            if status=="FULL" and "player" not in self.people:
                self.waited = True
                self.phase, self.remaining = "wait_next", 12.
                return
            if self.remaining:
                return
            self.phase = "exchange" if "player" in self.people else "boarding"
            self.grace = 5.
            if self.demo and self.phase == "exchange":
                self.hold = 1.1  # let the doors finish opening
                return
        if self.phase == "boarding" and status == "FULL":
            self.waited = True
            self.phase, self.remaining = "wait_next", 12.
        if self.phase == "exchange":
            # No timeout on a manual demonstration. Only a new player pose or
            # switching off guidance can release the outstanding player cue.
            if self.player_cue():
                return
            if status == "CLEAR":
                self.begin_walk()
            elif status == "FULL" or self.grace <= 0:
                self.log.append(dict(floor=self.floor,kind=self.current_kind(),result="blocked"))
                if self.exiting:
                    # A failed exit used to erase the whole stop. Try the next
                    # exit and re-solve queued entries with the blocked rider
                    # still occupying their real position.
                    self.exiting.pop(0)
                else:
                    self.queue.pop(0)
                self.start_task()
            else:
                self.grace -= dt

    def frame(self):
        self.seq += 1
        f = dict(self.plan or {})
        if not f:
            occ = raster(self.cabin,list(self.people.values()))[0] if self.round else None
            f.update(lobby_status="CLEAR", shift_assignments=[],incoming_spot=None,
                     clear_corridor_poly=[],lane_path_cm=[],solver_latency_ms=0,
                     metrics=dict(occupancy_pct=round(100*occ.mean(),1) if self.round else 0,
                                  doorway_clear=None,avg_spacing_cm=round(spacing(list(self.people.values())),1)))
        if self.moves or self.walk:
            people = list(self.people.values())
            f["metrics"] = dict(f["metrics"],avg_spacing_cm=round(spacing(people),1),
                                occupancy_pct=round(100*raster(self.cabin,people)[0].mean(),1))
        if self.phase=="wait_next":
            f["lobby_status"] = "FULL"
        def action(a):
            if a.id=="player":
                return "player"
            if self.walk and self.walk[0]==a.id:
                return "exit" if self.exiting else "board"
            if a.id in self.moves:
                return "step"
            return "idle" if a.compliant else "refuse"
        f.update(event="guidance_frame",source="sim",privacy_blob_grid=None,
                 timestamp_ms=time.time_ns()//1000000, seq=self.seq, phase=self.phase,
                 floor=self.floor, lift_type=self.round["lift_type"] if self.round else self.lift or "standard",
                 scenario_id=self.round["scenario_id"] if self.round else None,
                 pre_arrival_sec=math.ceil(self.remaining) if self.phase=="pre_arrival" else 0,
                 wait_next_sec=math.ceil(self.remaining) if self.phase=="wait_next" else 0,
                 doors_open=self.phase in ("boarding","exchange","select_floor","arrived"),
                 guidance_enabled=self.guidance, compliance_rate=self.rate,
                 request_type=self.current_kind(), exit_id=self.exiting[0] if self.exiting else None,
                 riders=[a.wire(action(a)) for a in self.people.values()],
                 player_view=dict(yaw_rad=self.yaw,pitch_rad=self.pitch),
                 telemetry=dict(npc_shift_cm=round(self.distance,1), boarded_first_car=(
                     not self.waited if "player" in self.people else None), events=list(self.log)))
        if self.mission:
            f.update(mission=self.mission, decisions=list(self.decisions), external_lobby=self.external_lobby)
            if self.mission == "s1_no_intervention" and not f["shift_assignments"] and f["lobby_status"] == "CLEAR":
                f.update(intervention_mode="standby_no_intervention", incoming_spot=None, clear_corridor_poly=[])
            if self.external_lobby == "waiting":
                # Walk out of the simulated waiting zone before the F8 decision.
                x = 80 if self.floor == 10 else 80 + 240 * (1 - self.remaining)
                if x < 300:
                    f["riders"].append(Rider(id="caller", x_cm=x, y_cm=-100).wire("wait"))
        if self.demo:
            f["comparison"] = self.comparison
            if self.player_cue():
                # Do not show the incoming rider's target over the player's ring.
                f["incoming_spot"] = None
                f["shift_assignments"] = [s for s in f["shift_assignments"] if s["rider_id"] == "player"]
                for rider in f["riders"]:
                    if rider["action"] == "step":
                        rider["action"] = "idle"
            if self.queue and self.queue[0] != "player" and (not self.walk or self.exiting):
                f["riders"].append(self.approaching().wire("wait"))
        if self.interactive:
            self.interactive.update_frame(f)
        return f
