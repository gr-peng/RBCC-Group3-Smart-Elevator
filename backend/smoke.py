"""A real HTTP + WebSocket client. Sends only player events, never NPC positions."""
import json
import sys
import time
import httpx
from websockets.sync.client import connect


def run(port=8000):
    base = f"127.0.0.1:{port}"
    with httpx.Client(base_url="http://"+base,trust_env=False) as http:
        print(http.get("/health").raise_for_status().json(),flush=True)
        s = http.post("/api/ai/scenario",json={"scenario_id":2,"seed":42,"floor":10,
                      "compliance_rate":1},timeout=130).raise_for_status().json()
        print("Scenario provider",s["provider"],s["story"],flush=True)
    with connect("ws://"+base+"/ws/session/smoke-42") as ws:
        for key in ("control_config","hall_request"):
            ws.send(json.dumps(s[key]))
        first = last = None
        seen = []
        poses = []
        started = time.monotonic()
        while time.monotonic()-started < 12:
            f = json.loads(ws.recv(timeout=3))
            if f["event"]=="error":
                raise RuntimeError(f)
            if f["phase"]=="idle":
                continue
            state = (f["phase"],f["lobby_status"])
            if state != last:
                print(f["floor"],*state, f["shift_assignments"],flush=True)
                last = state
                seen.append(state)
            poses.append(f["riders"][1]["y_cm"])
            if f["phase"]=="boarding" and first is None:
                first=f["incoming_spot"]
                ws.send(json.dumps(dict(event="player_state",in_cabin=True,persona="comfort",
                                        x_cm=first["x_cm"],y_cm=first["y_cm"],pressed_floor=1)))
            elif f["phase"]=="travel":
                break
        assert ("pre_arrival","SHIFTING") in seen and ("boarding","CLEAR") in seen
        assert last[0]=="travel" and min(poses)<85 and max(poses)==85
        print(f"PASS • {len(poses)} frames • NPC 2 moved to y=85 cm • player boarded",flush=True)


if __name__=="__main__":
    run(int(sys.argv[1]) if len(sys.argv)>1 else 8000)
