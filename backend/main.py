"""Run one worker. The simulation lives in memory, keyed by WebSocket session."""
import asyncio
import contextlib
import json
import os
import re
import time
from pathlib import Path
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError
from PIL import Image
from ai.llm_service import (
    debrief,
    detect_cabin,
    get_recent_cabin_scans,
    get_recent_detections,
    make_scenario,
    qwen,
    triage,
)
from config import FPS, LIFTS, MODEL
from game import Game
from schemas import EVENT, CabinDetect, Hall, Scenario, Solve, Triage, Debrief
from solver.engine import solve
from scenarios import CASES, FITS

app = FastAPI(title="Space Matters / simulation", version="1.0.0")
rooms = {}
if os.getenv("SM_QWEN_DIR"):
    qwen.preload()


@app.get("/health")
@app.get("/api/health")
def health():
    return dict(ok=True,input_mode="sim",npc_policy="rules",sessions=len(rooms),
                model=MODEL,qwen_state=qwen.state,fps=FPS)


@app.get("/api/sessions")
def list_sessions():
    active = []
    for session_id, room in tuple(rooms.items()):
        frame = room.latest_frame
        if frame is None:
            continue
        rnd = room.game.round
        active.append(dict(
            session_id=session_id,
            clients=len(room.clients),
            has_driver=room.driver is not None,
            title=rnd["title"] if rnd else None,
            milestone_tag=rnd.get("milestone_tag") if rnd else None,
            frame=frame,
        ))
    return dict(sessions=active)


@app.get("/api/catalog")
def catalog():
    return dict(lifts={k:v._asdict() for k,v in LIFTS.items()},
                scenarios=[dict(scenario_id=i+1,title=s[0],persona=s[1],lifts=FITS[i]) for i,s in enumerate(CASES)])


@app.post("/api/cv/mode")
def mode(data:dict):
    if data != {"input_mode":"sim"}:
        raise HTTPException(422,"Only sim is enabled in v1")
    return data


@app.post("/api/guidance/solve")
def guidance(req:Solve):
    return solve(req)


@app.post("/api/ai/scenario")
async def new_run(req:Scenario):
    if req.lift_type and req.scenario_id and req.lift_type not in FITS[req.scenario_id-1]:
        raise HTTPException(422,"Choose a supported scenario and lift pair from /api/catalog")
    if req.showcase or req.mission:
        # Use an identical route on every replay. The model is used for vision.
        from scenarios import scenario
        try:
            scene = scenario(req)
        except ValueError as error:
            raise HTTPException(422, str(error)) from None
        return {**scene, "story": scene["title"] if req.mission else "Pick up a traveler at F7 and a stroller at F4.",
                "control_config": dict(event="control_config", input_mode="sim", compliance_rate=req.compliance_rate)}
    return await make_scenario(req)


@app.post("/api/ai/triage-object")
async def classify(req:Triage):
    try:
        return await triage(req)
    except (ValueError, OSError, Image.DecompressionBombError, SyntaxError):
        raise HTTPException(422,"Invalid game sprite") from None


@app.get("/api/ai/detections")
def recent_detections():
    return dict(detections=get_recent_detections())


@app.post("/api/ai/detect-cabin")
async def detect_cabin_view(req: CabinDetect):
    try:
        return await detect_cabin(req)
    except (ValueError, OSError, Image.DecompressionBombError, SyntaxError):
        raise HTTPException(422, "Invalid cabin image") from None


@app.get("/api/ai/cabin-scans")
def recent_cabin_scans():
    return dict(scans=get_recent_cabin_scans())


@app.post("/api/ai/debrief")
async def report(req:Debrief):
    return await debrief(req)


class Room:
    def __init__(self):
        self.game = Game()
        self.clients = set()
        self.lock = asyncio.Lock()
        self.driver = None
        self.latest_frame = None
        self.loop = asyncio.create_task(self.run())

    async def run(self):
        last = time.monotonic()
        while True:
            start = time.monotonic()
            async with self.lock:
                self.game.advance(min(.2,start-last))
                last = start
                frame = self.game.frame()
                self.latest_frame = frame
            for out in tuple(self.clients):
                if out.full():
                    out.get_nowait()
                out.put_nowait(frame)
            await asyncio.sleep(max(0,1/FPS-(time.monotonic()-start)))


async def send_frames(ws,out):
    while True:
        await ws.send_json(await out.get())


@app.websocket("/ws/session/{session_id}")
async def connect(ws:WebSocket, session_id:str):
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,48}",session_id):
        return await ws.close(1008)
    await ws.accept()
    if session_id not in rooms:
        rooms[session_id] = Room()
    room = rooms[session_id]
    out = asyncio.Queue(maxsize=4)
    room.clients.add(out)
    sender = asyncio.create_task(send_frames(ws,out))
    try:
        while True:
            raw = await ws.receive_text()
            try:
                if len(raw) > 4096:
                    raise ValueError("Event too long")
                event = EVENT.validate_json(raw)
                if isinstance(event,Hall) and event.session_id not in (None,session_id):
                    raise ValueError("Mismatched session")
                async with room.lock:
                    if ws.query_params.get("watch")=="1" or room.driver not in (None,out):
                        raise ValueError("Read-only client")
                    room.game.handle(event)
                    room.driver = out
            except (ValidationError,ValueError,json.JSONDecodeError) as exc:
                msg = "Invalid event" if isinstance(exc,ValidationError) else str(exc)
                await out.put({"event":"error","message":msg})
    except WebSocketDisconnect:
        pass
    finally:
        room.clients.discard(out)
        if room.driver is out:
            room.driver = None
        sender.cancel()
        if not room.clients:
            rooms.pop(session_id,None)
            room.loop.cancel()
        with contextlib.suppress(asyncio.CancelledError,WebSocketDisconnect,RuntimeError):
            await sender


# Multi-device /ws/relay matching web/vite-plugin-relay.ts so a single FastAPI
# server (e.g. behind cloudflared on Colab) powers /, /vr, and /admin together.
relay_clients = {}


async def _relay_send(ws: WebSocket, payload: dict):
    with contextlib.suppress(Exception):
        await ws.send_json(payload)


def _count_relay_admins() -> int:
    return sum(1 for meta in relay_clients.values() if meta["role"] == "admin")


async def _broadcast_relay_admins(payload: dict):
    for peer_ws, meta in tuple(relay_clients.items()):
        if meta["role"] == "admin":
            await _relay_send(peer_ws, payload)


async def _notify_relay_admin_presence():
    msg = {"type": "admin_presence", "activeAdmins": _count_relay_admins()}
    for peer_ws, meta in tuple(relay_clients.items()):
        if meta["role"] == "player":
            await _relay_send(peer_ws, msg)


def _build_fleet_snapshot() -> dict:
    devices = []
    for meta in tuple(relay_clients.values()):
        if meta["role"] == "player" and meta["lastTelemetry"] is not None:
            devices.append({
                "telemetry": meta["lastTelemetry"],
                "preview": meta["lastPreview"],
            })
    return {"type": "fleet_snapshot", "devices": devices, "serverTime": int(time.time() * 1000)}


@app.websocket("/ws/relay")
async def relay_connect(ws: WebSocket):
    await ws.accept()
    relay_clients[ws] = {
        "role": "player",
        "deviceId": "",
        "lastTelemetry": None,
        "lastPreview": None,
        "lastSeen": time.time(),
    }
    try:
        while True:
            raw = await ws.receive_text()
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                continue
            if not isinstance(msg, dict):
                continue
            meta = relay_clients.get(ws)
            if meta is None:
                continue
            meta["lastSeen"] = time.time()
            mtype = msg.get("type")

            if mtype == "register":
                meta["role"] = "admin" if msg.get("role") == "admin" else "player"
                did = msg.get("deviceId")
                meta["deviceId"] = did if isinstance(did, str) else ""
                if meta["role"] == "admin":
                    await _relay_send(ws, _build_fleet_snapshot())
                    await _notify_relay_admin_presence()
                else:
                    await _relay_send(ws, {"type": "admin_presence", "activeAdmins": _count_relay_admins()})
            elif mtype == "device_telemetry":
                meta["role"] = "player"
                telemetry = msg.get("telemetry")
                if isinstance(telemetry, dict) and isinstance(telemetry.get("deviceId"), str):
                    meta["deviceId"] = telemetry["deviceId"]
                    meta["lastTelemetry"] = telemetry
                    await _broadcast_relay_admins({"type": "device_telemetry", "telemetry": telemetry})
            elif mtype == "device_preview":
                did = msg.get("deviceId") if isinstance(msg.get("deviceId"), str) else meta["deviceId"]
                img = msg.get("imageDataUrl")
                if did and isinstance(img, str) and img:
                    updated_at = int(time.time() * 1000)
                    meta["lastPreview"] = {"imageDataUrl": img, "updatedAt": updated_at}
                    await _broadcast_relay_admins({
                        "type": "device_preview",
                        "deviceId": did,
                        "imageDataUrl": img,
                        "updatedAt": updated_at,
                    })
            elif mtype == "admin_command":
                target = msg.get("targetDeviceId") if isinstance(msg.get("targetDeviceId"), str) else "ALL"
                for peer_ws, peer_meta in tuple(relay_clients.items()):
                    if peer_meta["role"] != "player":
                        continue
                    if target == "ALL" or peer_meta["deviceId"] == target:
                        await _relay_send(peer_ws, msg)
            elif mtype == "request_snapshot":
                await _relay_send(ws, _build_fleet_snapshot())
            elif mtype == "ping":
                continue
    except WebSocketDisconnect:
        pass
    finally:
        meta = relay_clients.pop(ws, None)
        if meta and meta["role"] == "player" and meta["deviceId"]:
            await _broadcast_relay_admins({"type": "device_disconnected", "deviceId": meta["deviceId"]})
        elif meta and meta["role"] == "admin":
            await _notify_relay_admin_presence()


# Serve built frontend SPA when web/dist is present (single-origin Colab / cloudflared deploy).
WEB_DIST = Path(__file__).resolve().parents[1] / "web" / "dist"
if (WEB_DIST / "index.html").is_file():
    if (WEB_DIST / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=WEB_DIST / "assets"), name="assets")
    if (WEB_DIST / "data").is_dir():
        app.mount("/data", StaticFiles(directory=WEB_DIST / "data"), name="data")

    @app.get("/", include_in_schema=False)
    @app.get("/vr", include_in_schema=False)
    @app.get("/admin", include_in_schema=False)
    def serve_spa():
        html = (WEB_DIST / "index.html").read_text(encoding="utf-8")
        html = html.replace('<html lang="en"', '<html data-live="true" lang="en"', 1)
        return HTMLResponse(html, headers={"Cache-Control": "no-store"})
