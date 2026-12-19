"""Integration probe. Run with the backend on 8000 and the notebook window on 8765."""
import base64
from pathlib import Path
import re
import time
import httpx

client = httpx.Client(base_url="http://127.0.0.1:8765", trust_env=False, timeout=45)
root = Path(__file__).resolve().parents[1]
assert "data-colab" in client.get("/").text
assert len(client.get("/api/catalog").json()["scenarios"]) == 10
png = re.search(r'suitcase = "([^"]+)"', (root / "web/src/services/backend/suitcase.ts").read_text())[1]
assert base64.b64decode(png).startswith(b"\x89PNG")
result = client.post("/api/ai/triage-object", json=dict(
    width_cm=45, height_cm=35, sprite_png_base64=png)).raise_for_status().json()
print("vision", result, flush=True)
scene = client.post("/api/ai/scenario", json=dict(
    scenario_id=4, seed=42, floor=10, persona="luggage", lift_type="standard", compliance_rate=1
)).raise_for_status().json()
for extra in (0, 10):
    url = "/api/play/sm-test-" + str(time.time_ns())
    first = client.post(url, json={"n": 1, "commands": []}).raise_for_status().json()
    assert first["frames"][-1]["phase"] == "idle"
    packet = [scene["control_config"], dict(scene["hall_request"], extra_clearance_cm=extra)]
    peak = 0
    for n in range(2, 80):
        batch = client.post(url, json=dict(n=n, commands=packet)).raise_for_status().json()
        assert n == batch["n"]
        packet = []
        for frame in batch["frames"]:
            assert frame["event"] == "guidance_frame"
            peak = max([peak] + [a["shift_cm"] for a in frame["shift_assignments"]])
        if frame["phase"] == "pre_arrival" and frame["lobby_status"] == "CLEAR":
            break
        time.sleep(.08)
    assert peak == 35 + extra, (peak, extra)
    assert frame["incoming_spot"]["corridor_width_cm"] == 75 + extra/2
    print("PASS", extra, peak, frame["incoming_spot"], flush=True)

# Drive the actual two-stop route over batched HTTPS, including the manual F7 move.
options = dict(scenario_id=4, seed=42, floor=10, persona="comfort", lift_type="large",
               compliance_rate=1, showcase=True)
route = client.post("/api/ai/scenario", json=options).raise_for_status().json()
assert [s["floor"] for s in route["stops"]] == [7, 4]
packet = [route["control_config"], dict(route["hall_request"], pickup_extra_cm=10)]
url = "/api/play/sm-test-" + str(time.time_ns())
sent = moved = False
for n in range(1, 410):
    batch = client.post(url, json=dict(n=n, commands=packet)).raise_for_status().json()
    packet = []
    f = batch["frames"][-1]
    if not sent and f["phase"] == "boarding":
        x, y = f["lane_path_cm"][-1]
        assert (x,y) == (105,35)
        packet = [dict(event="player_state",in_cabin=True,x_cm=x,y_cm=y,pressed_floor=1)]
        sent = True
    if not moved and f["phase"] == "exchange" and f["floor"] == 7:
        assert f["shift_assignments"][0]["rider_id"] == "player"
        assert any(r["action"] == "wait" for r in f["riders"])
        x,y = f["shift_assignments"][0]["to_xy"]
        assert (x,y) == (55,35)
        packet = [dict(event="player_state",in_cabin=True,x_cm=x,y_cm=y)]
        moved = True
    if f["phase"] == "arrived":
        break
    time.sleep(.15)
assert f["phase"] == "arrived" and f["floor"] == 1
assert [e["result"] for e in f["telemetry"]["events"]] == ["boarded","exited","boarded"]
assert moved and f["comparison"]["actual"]["player_cm"] == 50
assert f["comparison"]["actual"]["move_cm"] == 10
print("PASS", f["comparison"], f["telemetry"]["events"])
