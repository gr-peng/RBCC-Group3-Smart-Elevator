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
