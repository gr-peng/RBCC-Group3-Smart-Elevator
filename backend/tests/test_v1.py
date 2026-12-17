import asyncio
import base64
import io
import math
import os
import time
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image
from pydantic import ValidationError

from ai.llm_service import Item, LocalQwen, qwen
from config import LIFTS, body
from game import Game
from main import app
from scenarios import FITS, scenario
from schemas import Control, Hall, Pose, Rider, Scenario, Solve
from solver.engine import solve
from solver.grid import layout_ok, overlaps, raster, swept
from solver.optimizer import limit


def preset(n=2, lift=None):
    return scenario(Scenario(scenario_id=n,seed=42,lift_type=lift,compliance_rate=1))


def play(n, lift=None, rate=1):
    s = preset(n,lift)
    g = Game()
    g.handle(Control(event="control_config",compliance_rate=rate))
    g.handle(Hall(**s["hall_request"]))
    phases = set()
    for _ in range(1500):
        g.advance(1/15)
        f = g.frame()
        phases.add(g.phase)
        riders = list(g.people.values())
        for i,a in enumerate(riders):
            for other in riders[:i]:
                if overlaps(a.shape,a.xy,other.shape,other.xy):
                    raise AssertionError((n, a, other))
        if g.phase=="boarding":
            spot=f["incoming_spot"]
            g.handle(Pose(event="player_state",in_cabin=True,x_cm=spot["x_cm"],
                          y_cm=spot["y_cm"],pressed_floor=1))
        for step in f["shift_assignments"]:
            if step["rider_id"]=="player":
                x,y = step["to_xy"]
                g.handle(Pose(event="player_state",in_cabin=True,x_cm=x,y_cm=y))
        if g.phase in ("arrived","incompatible"):
            return g, phases
    raise AssertionError((n,g.phase))


class Geometry(unittest.TestCase):
    def test_empty_and_panel(self):
        f=solve(Solve(request_type="wheelchair"))
        self.assertEqual(f["lobby_status"],"CLEAR")
        self.assertEqual(f["lane_width_cm"],85)
        self.assertGreaterEqual(f["incoming_spot"]["x_cm"],97.5)
        self.assertEqual(f["lane_path_cm"][0][1],0)
        self.assertEqual(solve(Solve(lift_type="compact",request_type="wheelchair"))["lobby_status"],"FULL")

    def test_lift_grids(self):
        for c in LIFTS.values():
            self.assertEqual(raster(c,[])[0].shape,(c.depth//10,c.width//10))

    def test_swept(self):
        b=body("comfort")
        self.assertTrue(swept(b,(25,30),(135,30),b,(135,30),(25,30)))
        self.assertFalse(swept(b,(25,30),(135,30),b,(80,80)))
        self.assertTrue(swept(body("luggage"),(30,50),(125,50),body("cart"),(80,50)))

    def test_shift_and_recheck(self):
        req=Solve(riders=preset()["riders"])
        f=solve(req)
        self.assertEqual(f["lobby_status"],"SHIFTING")
        self.assertFalse(f["metrics"]["doorway_clear"])
        self.assertEqual([s["shift_cm"] for s in f["shift_assignments"]],[40])
        self.assertEqual(solve(req.model_copy(update={"guidance_enabled":False}))["lobby_status"],"FULL")
        req.riders[1].compliant=False
        self.assertEqual(solve(req)["lobby_status"],"FULL")
        req.riders[1].compliant=True
        req.riders[1]=req.riders[1].at(f["shift_assignments"][0]["to_xy"])
        self.assertTrue(solve(req)["metrics"]["doorway_clear"])

    def test_validation(self):
        for p in ((0,0),(81,41),(float("nan"),60)):
            with self.assertRaises(ValidationError):
                Solve(riders=[Rider(id="a",x_cm=80,y_cm=40),Rider(id="b",x_cm=p[0],y_cm=p[1])])

    def test_all_layouts_and_caps(self):
        for n,lifts in enumerate(FITS,1):
            for lift in lifts:
                s=preset(n,lift)
                req=Solve(riders=s["riders"],lift_type=lift,request_type=s["persona"])
                f=solve(req)
                targets={a.id:a.xy for a in req.riders}
                for step in f["shift_assignments"]:
                    a=next(a for a in req.riders if a.id==step["rider_id"])
                    self.assertLessEqual(math.dist(a.xy,step["to_xy"]),limit(a))
                    targets[a.id]=step["to_xy"]
                self.assertTrue(layout_ok(LIFTS[lift],[a.at(targets[a.id]) for a in req.riders]))
        self.assertEqual(limit(Rider(id="e",x_cm=25,y_cm=30,persona="elderly")),20)


class Ride(unittest.TestCase):
    def test_ten_rounds(self):
        for n in range(1,11):
            with self.subTest(case=n):
                g,phases=play(n)
                self.assertEqual((g.floor,g.phase),(1,"arrived"))
                if n==3:
                    self.assertEqual(g.log[0]["result"],"exited")
                if n==4:
                    self.assertEqual([a["result"] for a in g.log[:4]],["exited","exited","boarded","boarded"])
                    self.assertEqual(g.log[2]["kind"],"stroller")
                if n==5:
                    self.assertEqual((g.log[0]["kind"],g.log[0]["result"]),("wheelchair","boarded"))
                if n==7:
                    self.assertIsNotNone(g.people["player"].group_id)
                if n==10:
                    self.assertIn("wait_next",phases)

    def test_npc_authority(self):
        g=Game()
        g.handle(Hall(**preset(9)["hall_request"]))
        g.advance(0)
        p=g.people["npc_1"].xy
        self.assertTrue(g.people["npc_1"].stubborn)
        for _ in range(15):
            g.advance(1/15)
        self.assertEqual(g.people["npc_1"].xy,p)
        self.assertEqual(g.people["npc_2"].xy,(80,85))
        self.assertEqual(g.frame()["lobby_status"],"CLEAR")
        with self.assertRaises(ValueError):
            g.handle(Pose(event="player_state",in_cabin=True,x_cm=80,y_cm=25))

    def test_incompatible(self):
        g=Game()
        g.handle(Hall(event="hall_request",floor=8,lift_type="compact",request_type="wheelchair"))
        g.advance(99)
        self.assertEqual(g.phase,"incompatible")
        self.assertEqual(g.frame()["lobby_status"],"FULL")

    def test_replay(self):
        self.assertEqual(preset(5),preset(5))
        g,phases=play(2,rate=0)
        self.assertIn("wait_next",phases)
        self.assertFalse(g.frame()["telemetry"]["boarded_first_car"])


class Api(unittest.TestCase):
    def setUp(self):
        self.client=TestClient(app)
        self.patch=patch.object(qwen,"enabled",False)
        self.patch.start()
        self.addCleanup(self.patch.stop)

    def test_routes(self):
        c=self.client
        self.assertEqual(c.get("/health").json()["input_mode"],"sim")
        self.assertEqual(len(c.get("/api/catalog").json()["scenarios"]),10)
        self.assertEqual(c.post("/api/cv/mode",json={"input_mode":"cv_fullscale"}).status_code,422)
        self.assertEqual(c.post("/api/guidance/solve",json={}).json()["source"],"sim")
        r=c.post("/api/ai/scenario",json={"seed":42,"scenario_id":2}).json()
        self.assertEqual(r["hall_request"]["seed"],42)
        self.assertEqual(r["provider"],"fallback")
        r=c.post("/api/ai/debrief",json=dict(avg_spacing_cm=76,doorway_clear_pct=90,
                          boarded_first_car=True,baseline_spacing_cm=65)).json()
        self.assertEqual(r["spacing_gain_cm"],11)
        self.assertIn("76 cm",r["text"])

    def test_sprite_and_validated_model_branch(self):
        data=dict(width_cm=45,height_cm=35)
        post=lambda: self.client.post("/api/ai/triage-object",json=data)
        self.assertEqual(post().json()["extra_clearance_cm"],15)
        data.update(sprite_png_base64="broken")
        self.assertEqual(post().status_code,422)
        buf=io.BytesIO()
        Image.new("RGB",(64,64)).save(buf,"PNG")
        data.update(sprite_png_base64=base64.b64encode(buf.getvalue()).decode())
        with patch.object(qwen,"enabled",True),patch.object(qwen,"generate",return_value='{"item":"model"}'):
            answer=post().json()
            self.assertEqual((answer["provider"],answer["extra_clearance_cm"]),("qwen",20))
        with patch.object(qwen,"enabled",True),patch.object(qwen,"generate",return_value="unsafe text"):
            self.assertEqual(post().json()["fallback_reason"],"invalid_output")

    def test_qwen_colab_formats(self):
        data = dict(scenario_id=2,seed=42,floor=10)
        with patch.object(qwen,"enabled",True),patch.object(qwen,"generate",return_value='{"text":"Comfort on the 10th floor"}'):
            self.assertEqual(self.client.post("/api/ai/scenario",json=data).json()["provider"],"qwen")
            data["floor"] = 11
            self.assertEqual(self.client.post("/api/ai/scenario",json=data).json()["fallback_reason"],"ungrounded_floor")
        model = LocalQwen()
        model.enabled = True
        model.generate = lambda *args: '```json\n{"item":"suitcase"}\n```'
        item,reason = asyncio.run(model.ask(Item,"test"))
        self.assertIsNone(reason)
        self.assertEqual(item.item, "suitcase")

    def test_timeout(self):
        model=LocalQwen()
        model.enabled=True
        model.generate=lambda *args:time.sleep(.05)
        with patch.dict(os.environ,SM_AI_TIMEOUT_S=".005"):
            self.assertEqual(asyncio.run(model.ask(Item,"test"))[1],"timeout")

    def test_ws(self):
        with self.client.websocket_connect("/ws/session/test") as ws:
            def until(key,value):
                for _ in range(30):
                    f=ws.receive_json()
                    if f.get(key)==value:
                        return f
                self.fail(key)
            ws.send_json(dict(event="control_config",input_mode="cv_replay"))
            until("event","error")
            ws.send_json(dict(event="player_state",in_cabin=True,x_cm=80,y_cm=25,riders=[]))
            until("event","error")
            ws.send_json(preset()["hall_request"])
            moving=until("lobby_status","SHIFTING")
            clear=until("lobby_status","CLEAR")
            self.assertGreater(clear["seq"],moving["seq"])
            self.assertEqual(clear["riders"][1]["y_cm"],85)
