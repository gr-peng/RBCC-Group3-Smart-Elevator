"""Exercise the interactive Colab ride, with and without vision."""
import unittest
from game import Game
from schemas import Control, Hall, Pose
from solver.grid import swept
from itertools import combinations


class Showcase(unittest.TestCase):
    def ride(self, extra, seed=42):
        game = Game()
        game.handle(Control(event="control_config",compliance_rate=1))
        game.handle(Hall(event="hall_request",floor=10,seed=seed,showcase=True,
                         scenario_id=4,lift_type="large",pickup_extra_cm=extra))
        actions = set()
        prompted = False
        for _ in range(850):
            game.advance(1/15)
            f = game.frame()
            if f["phase"] == "boarding":
                x,y = f["lane_path_cm"][-1]
                self.assertEqual((x,y),(105,35))
                game.handle(Pose(event="player_state",in_cabin=True,x_cm=x,y_cm=y,pressed_floor=1))
            if f["phase"] == "exchange" and f["floor"] == 7 and not prompted:
                self.assertEqual([a["rider_id"] for a in f["shift_assignments"]], ["player"])
                self.assertIsNone(f["incoming_spot"])
                self.assertFalse(f["metrics"]["doorway_clear"])
                # Even a presenter who spends a minute explaining the radar
                # should return to the same open door and waiting traveler.
                before = {i:r.xy for i,r in game.people.items()}
                for _ in range(600):
                    game.advance(.1)
                held = game.frame()
                self.assertEqual(held["floor"], 7)
                self.assertEqual({i:r.xy for i,r in game.people.items()}, before)
                self.assertTrue(held["doors_open"])
                self.assertFalse(game.log)
                self.assertTrue(any(r["action"] == "wait" for r in held["riders"]))
                x,y = held["shift_assignments"][0]["to_xy"]
                self.assertEqual((x,y),(55,35))
                game.handle(Pose(event="player_state",in_cabin=True,x_cm=x,y_cm=y))
                prompted = True
            for a,b in combinations(game.people.values(), 2):
                self.assertFalse(swept(a.shape,a.xy,a.xy,b.shape,b.xy))
            for rider in f["riders"]:
                if rider["action"] in ("wait","exit","board"):
                    if rider["action"] != "wait":
                        self.assertTrue(f["doors_open"])
                    if rider["y_cm"] < -50:
                        actions.add((rider["id"],rider["action"]))
                if rider["id"] == "pickup_1":
                    self.assertEqual(extra, rider["extra_clearance_cm"])
                if rider["id"] == "player":
                    self.assertEqual(0, rider["extra_clearance_cm"])
            if f["phase"] == "arrived":
                break
        self.assertEqual((f["phase"],f["floor"]), ("arrived",1))
        self.assertTrue(prompted)
        self.assertEqual(actions,{("pickup_1","wait"),("pickup_1","board"),("pickup_1","exit"),
                                  ("pickup_2","wait"),("pickup_2","board")})
        self.assertEqual([(e["floor"],e["id"],e["kind"],e["result"]) for e in game.log], [
            (7,"pickup_1","luggage","boarded"),(4,"pickup_1","luggage","exited"),
            (4,"pickup_2","stroller","boarded")])
        return f["comparison"]

    def test_buffer_changes_first_stop(self):
        base = self.ride(0)
        result = self.ride(10)
        self.assertEqual(base["actual"],result["base"])
        self.assertEqual(result["base"],dict(lane_cm=75,player_cm=50,move_cm=0,status="SHIFTING"))
        self.assertEqual(result["actual"],dict(lane_cm=80,player_cm=50,move_cm=10,status="SHIFTING"))

    def test_unguided_arm_keeps_same_start(self):
        g = Game()
        g.handle(Control(event="control_config",compliance_rate=1,guidance_enabled=False))
        g.handle(Hall(event="hall_request",floor=10,seed=42,showcase=True,
                      scenario_id=4,lift_type="large",pickup_extra_cm=10))
        for _ in range(650):
            g.advance(.1)
            if g.phase == "boarding":
                x,y = g.plan["lane_path_cm"][-1]
                self.assertEqual((x,y),(105,35))
                g.handle(Pose(event="player_state",in_cabin=True,x_cm=x,y_cm=y,pressed_floor=1))
            if g.phase == "arrived":
                break
        self.assertEqual([e["result"] for e in g.log], ["blocked","blocked"])
        self.assertEqual(g.phase,"arrived")

    def test_replays(self):
        self.assertEqual(self.ride(10,1), self.ride(10,7))

    def test_failed_exit_does_not_drop_queue(self):
        game = Game()
        game.handle(Control(event="control_config",compliance_rate=1))
        game.handle(Hall(event="hall_request",floor=10,seed=42,scenario_id=4,
                         lift_type="standard",request_type="luggage",extra_clearance_cm=10))
        for _ in range(600):
            game.advance(.1)
            if game.phase == "boarding":
                x,y = game.plan["lane_path_cm"][-1]
                game.handle(Pose(event="player_state",in_cabin=True,x_cm=x,y_cm=y,pressed_floor=1))
            if game.phase == "arrived":
                break
        self.assertEqual(game.log[0]["result"], "blocked")
        self.assertEqual([e["kind"] for e in game.log if e["floor"] == 7],
                         ["comfort","comfort","stroller","comfort"])
