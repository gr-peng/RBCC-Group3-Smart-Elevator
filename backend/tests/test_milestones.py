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

    def test_admin_health_sessions_and_all_scenario_routes(self):
        from fastapi.testclient import TestClient
        import main
        from milestones import ROUTES

        with TestClient(main.app) as client:
            health = client.get("/api/health")
            self.assertEqual(health.status_code, 200)
            self.assertTrue(health.json()["ok"])

            empty = client.get("/api/sessions")
            self.assertEqual(empty.status_code, 200)
            self.assertEqual(empty.json()["sessions"], [])

            for case_id in range(1, 11):
                resp = client.post("/api/ai/scenario", json={"scenario_id": case_id, "seed": 42, "floor": 10})
                self.assertEqual(resp.status_code, 200, (case_id, resp.text))

            for mission in ROUTES:
                resp = client.post("/api/ai/scenario", json={"mission": mission, "seed": 42, "compliance_rate": 1})
                self.assertEqual(resp.status_code, 200, (mission, resp.text))
                data = resp.json()
                self.assertEqual(data["mission"], mission)

            preset = scenario(Scenario(mission="jev_adaptive_75", compliance_rate=1))
            with client.websocket_connect("/ws/session/admin-test-room") as ws:
                ws.send_json({"event": "control_config", "input_mode": "sim", "guidance_enabled": True, "compliance_rate": 1})
                ws.send_json(preset["hall_request"])
                # Wait for at least one active frame to populate Room.latest_frame
                for _ in range(20):
                    msg = ws.receive_json()
                    if msg.get("mission") == "jev_adaptive_75":
                        break
                sessions = client.get("/api/sessions").json()["sessions"]
                self.assertEqual(len(sessions), 1)
                self.assertEqual(sessions[0]["session_id"], "admin-test-room")
                self.assertEqual(sessions[0]["milestone_tag"], "S3")
                self.assertEqual(sessions[0]["frame"]["mission"], "jev_adaptive_75")
                self.assertTrue(sessions[0]["has_driver"])

    def test_ws_relay_and_spa_routes(self):
        from fastapi.testclient import TestClient
        from pathlib import Path
        import main

        with TestClient(main.app) as client:
            if (Path(main.WEB_DIST) / "index.html").is_file():
                for route in ("/", "/vr", "/admin"):
                    r = client.get(route)
                    self.assertEqual(r.status_code, 200, route)
                    self.assertIn("text/html", r.headers.get("content-type", ""))

            with client.websocket_connect("/ws/relay") as player_ws, client.websocket_connect("/ws/relay") as admin_ws:
                player_ws.send_json({"type": "register", "role": "player", "deviceId": "DEV-1"})
                self.assertEqual(player_ws.receive_json()["type"], "admin_presence")

                telemetry = {"deviceId": "DEV-1", "deviceName": "Test Phone", "scenarioId": "vienna_door_hog"}
                player_ws.send_json({"type": "device_telemetry", "telemetry": telemetry})

                admin_ws.send_json({"type": "register", "role": "admin", "deviceId": "ADM-1"})
                snap = admin_ws.receive_json()
                self.assertEqual(snap["type"], "fleet_snapshot")
                self.assertEqual(len(snap["devices"]), 1)
                self.assertEqual(snap["devices"][0]["telemetry"]["deviceId"], "DEV-1")

                # Drain admin_presence update on player side
                presence = player_ws.receive_json()
                self.assertEqual(presence, {"type": "admin_presence", "activeAdmins": 1})

                cmd = {
                    "type": "admin_command",
                    "commandId": "cmd-1",
                    "targetDeviceId": "DEV-1",
                    "action": {"kind": "set_guidance", "enabled": False},
                }
                admin_ws.send_json(cmd)
                self.assertEqual(player_ws.receive_json(), cmd)

    def test_qwen_bbox_and_detections_endpoint(self):
        import base64
        import io
        from unittest.mock import patch
        from PIL import Image, ImageDraw
        from fastapi.testclient import TestClient
        from ai.llm_service import RECENT_DETECTIONS, qwen
        import main

        RECENT_DETECTIONS.clear()
        im = Image.new("RGB", (200, 200), "white")
        draw = ImageDraw.Draw(im)
        draw.rectangle((40, 20, 160, 180), fill="#314b76")
        buf = io.BytesIO()
        im.save(buf, format="PNG")
        b64 = base64.b64encode(buf.getvalue()).decode()

        with TestClient(main.app) as client:
            with patch.object(qwen, "enabled", True), patch.object(
                qwen,
                "generate",
                return_value='{"item":"suitcase","bbox_2d":[195,95,805,905],"confidence":0.96}',
            ):
                r1 = client.post("/api/ai/triage-object", json={"width_cm": 45, "height_cm": 35, "sprite_png_base64": b64})
                self.assertEqual(r1.status_code, 200)
                d1 = r1.json()
                self.assertEqual(d1["provider"], "qwen")
                self.assertEqual(d1["bbox_2d"], [195, 95, 805, 905])
                self.assertEqual(d1["bbox_source"], "qwen")
                self.assertAlmostEqual(d1["confidence"], 0.96, places=2)
                self.assertTrue(d1["image_data_url"].startswith("data:image/png;base64,"))

            # Fallback contour box when Qwen returns item without bbox_2d
            with patch.object(qwen, "enabled", True), patch.object(
                qwen,
                "generate",
                return_value='{"item":"stroller"}',
            ):
                r2 = client.post("/api/ai/triage-object", json={"width_cm": 60, "height_cm": 95, "sprite_png_base64": b64})
                d2 = r2.json()
                self.assertEqual(d2["bbox_source"], "sprite_contour")
                self.assertEqual(d2["object_label"], "Stroller")
                self.assertEqual(d2["bbox_2d"], [200, 100, 805, 905])

            hist = client.get("/api/ai/detections").json()["detections"]
            self.assertEqual(len(hist), 2)
            self.assertEqual(hist[0]["id"], d2["id"])
            self.assertEqual(hist[1]["id"], d1["id"])

    def test_compact_gpu_box_rows(self):
        from ai.llm_service import CabinDetectionResult
        scan = CabinDetectionResult.model_validate_json(
            '{"objects":[["person",110,120,350,450,0.92]],"doorway_clear":false}')
        self.assertEqual(scan.objects[0].bbox_2d, [110,120,350,450])
        self.assertEqual(scan.objects[0].category, 'person')
        self.assertEqual(scan.objects[0].confidence, .92)
        self.assertFalse(scan.doorway_clear)
        flat = CabinDetectionResult.model_validate_json(
            '{"objects":[{"category":"person","x1":150,"y1":150,"x2":300,"y2":300,"confidence":0.95}]}')
        self.assertEqual(flat.objects[0].bbox_2d, [150,150,300,300])
        self.assertEqual(flat.objects[0].label, "person")
        with self.assertRaises(ValueError):
            CabinDetectionResult.model_validate_json('{"objects":[["person",2]]}')

    def test_overhead_cabin_detection_and_history(self):
        import base64
        import io
        from unittest.mock import patch
        from PIL import Image, ImageDraw
        from fastapi.testclient import TestClient
        from ai.llm_service import RECENT_CABIN_SCANS, qwen
        import main

        RECENT_CABIN_SCANS.clear()
        im = Image.new("RGB", (320, 320), "#191a1d")
        draw = ImageDraw.Draw(im)
        draw.ellipse((60, 80, 120, 140), fill="#4ade80")
        draw.rectangle((180, 140, 260, 230), fill="#fb923c")
        buf = io.BytesIO()
        im.save(buf, format="PNG")
        b64 = base64.b64encode(buf.getvalue()).decode()

        mock_json = (
            '{"objects":['
            '{"label":"Wheelchair rider","category":"wheelchair","bbox_2d":[180,250,380,450],"confidence":0.94},'
            '{"label":"Rolling suitcase","category":"luggage","bbox_2d":[560,440,810,720],"confidence":0.89},'
            '{"label":"Noise dot","category":"unknown","bbox_2d":[10,10,12,12],"confidence":0.2}'
            '],"doorway_clear":true,"summary":"Wheelchair left, suitcase right, doorway clear."}'
        )

        with TestClient(main.app) as client:
            with patch.object(qwen, "enabled", True), patch.object(qwen, "generate", return_value=mock_json):
                resp = client.post("/api/ai/detect-cabin", json={
                    "image_png_base64": b64,
                    "lift_type": "large",
                    "device_id": "DESK-1",
                    "scenario_id": "two_way_exchange",
                    "floor": 7,
                })
                self.assertEqual(resp.status_code, 200, resp.text)
                data = resp.json()
                self.assertEqual(data["provider"], "qwen")
                self.assertTrue(data["doorway_clear"])
                self.assertEqual(len(data["objects"]), 2)
                self.assertEqual(data["objects"][0]["extra_clearance_cm"], 15)
                self.assertEqual(data["objects"][1]["extra_clearance_cm"], 10)
                self.assertTrue(data["image_data_url"].startswith("data:image/png;base64,"))

            # Disabled fallback still returns valid preview + empty objects
            with patch.object(qwen, "enabled", False):
                fb = client.post("/api/ai/detect-cabin", json={
                    "image_png_base64": b64,
                    "lift_type": "standard",
                    "floor": 10,
                })
                self.assertEqual(fb.status_code, 200)
                self.assertEqual(fb.json()["provider"], "fallback")
                self.assertEqual(fb.json()["objects"], [])

            scans = client.get("/api/ai/cabin-scans").json()["scans"]
            self.assertEqual(len(scans), 2)
            self.assertEqual(scans[0]["provider"], "fallback")
            self.assertEqual(scans[1]["provider"], "qwen")
