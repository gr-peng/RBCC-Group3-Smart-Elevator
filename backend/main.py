"""Run one worker. The simulation lives in memory, keyed by WebSocket session."""
import asyncio
import contextlib
import json
import re
import time
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import ValidationError
from PIL import Image
from ai.llm_service import debrief, make_scenario, qwen, triage
from config import FPS, LIFTS, MODEL
from game import Game
from schemas import EVENT, Hall, Scenario, Solve, Triage, Debrief
from solver.engine import solve
from scenarios import CASES, FITS

app = FastAPI(title="Space Matters / simulation", version="1.0.0")
rooms = {}


@app.get("/health")
def health():
    return dict(ok=True,input_mode="sim",npc_policy="rules",sessions=len(rooms),
                model=MODEL,qwen_state=qwen.state,fps=FPS)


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


@app.post("/api/ai/debrief")
async def report(req:Debrief):
    return await debrief(req)


class Room:
    def __init__(self):
        self.game = Game()
        self.clients = set()
        self.lock = asyncio.Lock()
        self.driver = None
        self.loop = asyncio.create_task(self.run())

    async def run(self):
        last = time.monotonic()
        while True:
            start = time.monotonic()
            async with self.lock:
                self.game.advance(min(.2,start-last))
                last = start
                frame = self.game.frame()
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
