"""Optional black-box integration test. Start run_live.py first. Uses a real WebGL browser."""
import json
import os
import time
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get("SM_BASE", "http://127.0.0.1:5173")
QUERY = "?backend=live&case=2&seed=42&assist=0&loop=0"


def drive(browser, guided=True, touch=False):
    page = browser.new_page(viewport={"width": 960, "height": 600}, has_touch=touch)
    frames, sent, errors, rooms, reports = [], [], [], [], []

    def opened(ws):
        if "/ws/session/" in ws.url:
            rooms.append(ws.url)
            ws.on("framereceived", lambda data: frames.append(json.loads(data)))
            ws.on("framesent", lambda data: sent.append(json.loads(data)))

    def wait_phase(phase, timeout=35):
        until = time.monotonic() + timeout
        while time.monotonic() < until:
            assert not errors, errors
            if frames:
                assert frames[-1]["event"] != "error", frames[-1]
                if frames[-1]["phase"] == phase:
                    print(" ", phase, frames[-1]["floor"], frames[-1]["lobby_status"], flush=True)
                    return frames[-1]
            page.wait_for_timeout(80)
        raise AssertionError((phase, page.locator("body").inner_text(), frames[-1:]))

    def press(label):
        button = page.get_by_role("button", name=label)
        if touch:
            button.tap()
        else:
            button.click()

    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("websocket", opened)
    page.on("response", lambda resp: reports.append(resp.status) if resp.url.endswith("/api/ai/debrief") else None)
    query = QUERY if guided else QUERY + "&guidance=0"
    page.goto(BASE + ("/vr" if touch else "/") + query, wait_until="domcontentloaded")
    print("Testing", page.url, flush=True)
    wait_phase("idle")
    if touch:
        press("NORMAL HANDHELD MODE")
        press("Call lift")
    else:
        page.get_by_test_id("server-status").wait_for()
        press("Standard")
    assert page.locator("canvas").count() > 0
    if guided:
        wait_phase("pre_arrival")
    else:
        full = wait_phase("wait_next")
        assert full["lobby_status"] == "FULL" and not full["shift_assignments"]
        assert full["wait_next_sec"] > 0
    boarding = wait_phase("boarding")
    hall = next(d for d in sent if d["event"] == "hall_request")
    assert hall["seed"] == 42 and hall["scenario_id"] == 2 and hall["floor"] == 10
    assert boarding["guidance_enabled"] is guided
    if guided:
        assert any(f["lobby_status"] == "SHIFTING" for f in frames)
        assert boarding["telemetry"]["npc_shift_cm"] == 40
        assert next(p for p in boarding["riders"] if p["id"] == "npc_2")["y_cm"] == 85
    else:
        assert boarding["telemetry"]["npc_shift_cm"] == 0 and not boarding["riders"]
    press("Step into your spot")
    selected = wait_phase("select_floor")
    assert selected["telemetry"]["boarded_first_car"] is guided
    assert [p["id"] for p in selected["riders"]].count("player") == 1
    if guided:
        p = next(r for r in selected["riders"] if r["id"] == "player")
        assert (p["x_cm"], p["y_cm"]) == (80, 25)
    press("Press 1" if touch else "Depart to F01")
    wait_phase("travel")
    arrived = wait_phase("arrived", 55)
    assert arrived["floor"] == 1
    expect(page.get_by_role("dialog")).to_contain_text(
        "Boarded the first car" if guided else "Boarded the next car", timeout=15000)
    expect(page.get_by_role("dialog")).to_contain_text("The doorway was clear", timeout=15000)
    assert reports == [200] and not errors, (reports, errors)
    assert len(rooms) == 1 and not any(d["event"] == "error" for d in frames)
    print("PASS", len(frames), "frames", arrived["telemetry"], flush=True)
    page.close()


if __name__ == "__main__":
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"),
                                    args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"])
        drive(browser)
        drive(browser, guided=False)
        drive(browser, touch=True)
        browser.close()
