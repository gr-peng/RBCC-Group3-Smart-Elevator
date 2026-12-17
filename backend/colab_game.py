"""Same-origin game window for a user's private Colab runtime.

Keep the running GPU worker for inference. Use the game code in the same
build as the UI, batching its Room frames for the notebook HTTPS proxy.
"""
import asyncio
import json
import re
import time
from collections import deque
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
from main import Room, new_run
from schemas import EVENT, Hall, Scenario
from pydantic import ValidationError
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, Response
from fastapi.staticfiles import StaticFiles

DIST = Path(__file__).resolve().parents[1] / "web/dist"
ORIGIN = "http://127.0.0.1:8000"
sessions = {}


class Bridge:
    def __init__(self, name):
        self.name = name
        self.received = deque(maxlen=24)
        self.changed = asyncio.Event()
        self.touched = time.monotonic()
        self.lock = asyncio.Lock()
        self.seq = 0
        self.room = Room()
        self.task = asyncio.create_task(self.read())

    async def read(self):
        out = asyncio.Queue(maxsize=4)
        self.room.clients.add(out)
        try:
            while time.monotonic() - self.touched <= 90:
                self.received.append(await out.get())
                self.changed.set()
        finally:
            self.room.clients.discard(out)
            self.room.loop.cancel()
            self.changed.set()
            sessions.pop(self.name, None)

    async def exchange(self, packet):
        self.touched = time.monotonic()
        async with self.lock:
            if self.task.done():
                raise HTTPException(503, "Session ended")
            number = packet["n"]
            if number > self.seq:
                async with self.room.lock:
                    for command in packet["commands"]:
                        try:
                            event = EVENT.validate_python(command)
                            if isinstance(event, Hall) and event.session_id not in (None, self.name):
                                raise ValueError("Mismatched session")
                            self.room.game.handle(event)
                        except ValueError as exc:
                            msg = "Invalid event" if isinstance(exc, ValidationError) else str(exc)
                            self.received.append({"event":"error", "message":msg})
                self.seq = number
            if not self.received:
                await asyncio.wait_for(self.changed.wait(), 4)
            frames = list(self.received)
            self.received.clear()
            self.changed.clear()
            if not frames:
                raise HTTPException(503, "No game frames")
            return {"frames": frames, "n": self.seq}


@asynccontextmanager
async def lifespan(app):
    async with httpx.AsyncClient(base_url=ORIGIN, timeout=40, trust_env=False) as api:
        app.state.api = api
        yield
        tasks = [s.task for s in sessions.values()]
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware("http")
async def private(request, call_next):
    if request.method == "POST" and request.headers.get("content-type","").split(";")[0] != "application/json":
        return Response(status_code=415)
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/")
@app.get("/vr")
@app.get("/admin")
async def game():
    html = (DIST / "index.html").read_text()
    return HTMLResponse(html.replace('<html lang="en"', '<html data-colab="true" lang="en"'))


@app.get("/api/catalog")
@app.get("/api/status")
async def info(request: Request):
    path = "/health" if request.url.path == "/api/status" else "/api/catalog"
    res = await app.state.api.get(path)
    return Response(res.content, res.status_code, media_type="application/json")


@app.post("/api/ai/{kind}")
async def ask(kind: str, request: Request):
    if kind not in {"triage-object", "scenario", "debrief"}:
        raise HTTPException(404)
    raw = await request.body()
    if len(raw) > 410000:
        raise HTTPException(413)
    if kind == "scenario":
        try:
            options = Scenario.model_validate_json(raw)
        except ValidationError:
            raise HTTPException(422, "Invalid scenario") from None
        if options.showcase or options.mission:
            return await new_run(options)
    res = await app.state.api.post("/api/ai/" + kind, content=raw,
                                   headers={"Content-Type":"application/json"})
    return Response(res.content, res.status_code, media_type="application/json")


@app.post("/api/play/{name}")
async def play(name: str, request: Request):
    raw = await request.body()
    if not re.fullmatch(r"sm-[a-z0-9-]{5,40}", name) or len(raw) > 32768:
        raise HTTPException(400)
    try:
        data = json.loads(raw)
        if not (type(data["n"]) is int and data["n"] >= 1 and
                isinstance(data["commands"], list) and len(data["commands"]) <= 32):
            raise ValueError()
    except (KeyError, ValueError, TypeError):
        raise HTTPException(400)
    if name not in sessions:
        if data["n"] != 1:
            raise HTTPException(410, "Please start a new ride")
        if len(sessions) >= 12:
            raise HTTPException(429)
        sessions[name] = Bridge(name)
    return await sessions[name].exchange(data)


app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")
app.mount("/data", StaticFiles(directory=DIST / "data"), name="data")
