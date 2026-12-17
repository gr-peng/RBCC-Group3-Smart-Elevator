"""Exercise real solver frames, including manual steps and closed-door skips."""
import unittest

from game import Game
from milestones import bypass
from scenarios import scenario
from schemas import Control, Hall, Pose, Scenario
from solver.grid import layout_ok


def play(mission, extra=10):
    game = Game()
    preset = scenario(Scenario(mission=mission, compliance_rate=1))
    game.handle(Control(event="control_config", compliance_rate=1))
    game.handle(Hall(**preset["hall_request"], pickup_extra_cm=extra))
    steps, frames = [], []
    for _ in range(800):
        game.advance(.1)
        f = game.frame()
        frames.append(f)
        if not game.walk:
            assert layout_ok(game.cabin, list(game.people.values()))
        if f["phase"] == "boarding" and f["lobby_status"] == "CLEAR":
            x, y = f["lane_path_cm"][-1]
            game.handle(Pose(event="player_state", in_cabin=True, x_cm=x, y_cm=y, pressed_floor=1))
        if f["phase"] == "exchange" and game.player_cue():
            for _ in range(600):
                game.advance(.1)
            assert game.player_cue() and not game.walk
            cue = next(a for a in f["shift_assignments"] if a["rider_id"] == "player")
            steps.append(cue)
            x, y = cue["to_xy"]
            game.handle(Pose(event="player_state", in_cabin=True, x_cm=x, y_cm=y))
        if game.phase == "arrived":
            return game, frames, steps
    raise AssertionError((mission, game.phase, game.floor, game.plan))


class Milestones(unittest.TestCase):
    def test_door_held_until_user_moves(self):
        for extra in (0, 10, 30):
            g, frames, steps = play("vienna_door_hog", extra)
            self.assertEqual(len(steps), 1)
            self.assertEqual(steps[0]["from_xy"], (90, 35))
            self.assertEqual(steps[0]["shift_cm"], 45)
            self.assertTrue(any(f["floor"] == 10 and f["shift_assignments"] for f in frames))
            self.assertEqual([(a["floor"], a["kind"], a["result"]) for a in g.log],
                             [(8, "wheelchair", "boarded")])

    def test_standby(self):
        g, frames, steps = play("s1_no_intervention")
        for f in frames:
            self.assertEqual(f["intervention_mode"], "standby_no_intervention")
            self.assertFalse(f["shift_assignments"] or f["incoming_spot"] or f["clear_corridor_poly"])
        self.assertEqual(g.distance, 0)
        self.assertFalse(g.waited)

    def test_full_onboard(self):
        g, frames, _ = play("skip_full_onboard")
        self.assertEqual([s["kind"] for s in g.decisions], ["skip_full"])
        self.assertFalse(any(f["floor"] == 8 and f["doors_open"] for f in frames))
        self.assertEqual([(a["floor"], a["result"]) for a in g.log], [(5, "exited")])
        self.assertFalse(bypass(g, dict(kind="skip_full", exiting=["player"])))
        self.assertFalse(bypass(g, dict(kind="skip_full", exiting=[], boarding=["comfort"])))

    def test_next_car(self):
        g, frames, _ = play("truly_full_wait_next")
        self.assertTrue(g.waited)
        self.assertTrue(any(f["phase"] == "wait_next" for f in frames))
        self.assertFalse(frames[-1]["telemetry"]["boarded_first_car"])

    def test_cancel_empty(self):
        g, frames, _ = play("skip_empty_lobby")
        self.assertEqual({f["external_lobby"] for f in frames}, {"waiting", "departed_cancelled"})
        self.assertFalse(any(f["doors_open"] and f["floor"] > 1 for f in frames))
        self.assertEqual([s["kind"] for s in g.decisions], ["skip_empty_lobby"])

    def test_jev_tradeoff(self):
        g, frames, _ = play("jev_adaptive_75")
        self.assertEqual([s["kind"] for s in g.decisions], ["jev_skip", "jev_stop"])
        skip, stop = [s["jevDecision"] for s in g.decisions]
        self.assertEqual(skip["usableSpaceCm"], 48)
        self.assertLess(skip["jevScore"], 0)
        self.assertGreater(stop["jevScore"], 0)
        self.assertGreater(g.distance, 0)
        self.assertFalse(any(f["doors_open"] and f["floor"] == 8 for f in frames))
        self.assertEqual([(a["floor"], a["kind"], a["result"]) for a in g.log],
                         [(5, "wheelchair", "boarded")])
