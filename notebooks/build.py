"""Refresh the self-contained Colab notebook from the checked-in simulation."""
from pathlib import Path
from hashlib import sha256
import base64
import io
import json
import zipfile

ROOT = Path(__file__).resolve().parents[1]
cells = []


def cell(kind, source, **metadata):
    n = len(cells)
    row = dict(cell_type=kind,id=f"space-{n:02}",metadata=dict(id=f"space-{n:02}",**metadata),
               source=source.strip().splitlines(keepends=True))
    if kind=="code":
        row.update(execution_count=None,outputs=[])
    cells.append(row)


buf = io.BytesIO()
with zipfile.ZipFile(buf,"w") as z:
    paths = list((ROOT/"backend").rglob("*.py"))+list((ROOT/"backend").glob("requirements*.txt"))
    paths += [ROOT/f for f in ("backend/README.md","shared/contract.md","shared/doorway.json",
              "web/public/data/backtest_results.json","web/src/types/contract.ts")]
    for p in sorted(paths):
        info = zipfile.ZipInfo(p.relative_to(ROOT).as_posix())
        z.writestr(info, p.read_bytes(),compress_type=zipfile.ZIP_DEFLATED)
blob = buf.getvalue()
cell("markdown", """
# Space Matters | Simulation backend v1

**RBCC Group 3** · Run all cells in order. This notebook requests a T4 GPU for Qwen3-VL-2B-Instruct. To conserve GPU credits, select a CPU runtime for the rules and WebSocket demo. No training, camera, credentials or public URL are required.

The backend moves NPCs. The game supplies player poses. The demonstration follows a commuter as a doorway clears, then checks a wheelchair pickup and a two-way exchange through the automated tests. This notebook includes the source so it also works with a private GitHub repository.
""")
cell("code",'''
#@title 1 · Set up the project
USE_QWEN = True #@param {type:"boolean"}
PORT = 8000 #@param {type:"integer"}
import base64, hashlib, io, json, os, subprocess, sys, tempfile, time, zipfile
from pathlib import Path

if "space_server" in globals() and space_server.poll() is None:
    space_server.terminate()
    space_server.wait(timeout=15)
ROOT = Path(tempfile.mkdtemp(prefix="space-matters-"))
BACKEND = ROOT / "backend"
bundle = base64.b64decode("__PAYLOAD__")
assert hashlib.sha256(bundle).hexdigest() == "__DIGEST__"
with zipfile.ZipFile(io.BytesIO(bundle)) as archive:
    archive.extractall(ROOT)
def run_python(*args):
    process = subprocess.run([sys.executable,*args],cwd=BACKEND,text=True,capture_output=True)
    if "pip" not in args or process.returncode:
        print((process.stdout+process.stderr)[-3200:])
    process.check_returncode()
run_python("-m","pip","install","-q","-r","requirements.txt")
print("Project",ROOT)
print("Source",sorted(p.name for p in BACKEND.glob("*.py")))
'''.replace("__PAYLOAD__",base64.b64encode(blob).decode()).replace("__DIGEST__",sha256(blob).hexdigest()))
cell("code",'''
#@title 2 · Run regression tests
run_python("-m","unittest","discover","-s","tests","-v")
''')
cell("code",'''
#@title 3 · Launch the private API
import httpx
BASE = f"http://127.0.0.1:{PORT}"
def launch(enable_model=False):
    global space_server
    if "space_server" in globals() and space_server.poll() is None:
        space_server.terminate()
        space_server.wait(timeout=15)
    env = dict(os.environ, SM_QWEN=str(int(enable_model)), SM_AI_TIMEOUT_S="30" if enable_model else "0.85")
    with (ROOT/"server.log").open("ab") as log:
        space_server = subprocess.Popen([sys.executable,"-m","uvicorn","main:app","--host",
            "127.0.0.1","--port",str(PORT)],cwd=BACKEND,env=env,stdout=log,stderr=log)
    for _ in range(120):
        time.sleep(.25)
        if space_server.poll() is not None:
            break
        try:
            h = httpx.get(BASE+"/health",timeout=2,trust_env=False).raise_for_status().json()
            if h.get("npc_policy")=="rules":
                print(h)
                return
        except httpx.HTTPError:
            pass
    raise RuntimeError((ROOT/"server.log").read_text()[-1500:])
def post(route, data):
    return httpx.post(BASE+route,json=data,timeout=45,trust_env=False).raise_for_status().json()
launch()
''')
cell("code",'''
#@title 4 · Watch the server clear the door • about 7 seconds
run_python("smoke.py",str(PORT))
''')
cell("code",'''
#@title 5 · Inspect a scenario and compare guidance
CASE = 2 #@param {type:"slider", min:1, max:10, step:1}
RATE = 1.0 #@param {type:"slider", min:0, max:1, step:0.05}
scene = post("/api/ai/scenario",dict(scenario_id=CASE,seed=42,compliance_rate=RATE,floor=10))
print(scene["title"],scene["lift_type"],scene["persona"],scene["stops"])
for guided in (False,True):
    f = post("/api/guidance/solve",dict(lift_type=scene["lift_type"],request_type=scene["persona"],
          riders=scene["riders"],guidance_enabled=guided))
    print("Guided" if guided else "Baseline", f["lobby_status"], f["solver_latency_ms"],"ms")
    print("Steps",f["shift_assignments"],"Target",f["incoming_spot"])
print("Only the first stop is shown here. Tests above replay all ten full trips.")
''')
cell("code",'''
#@title 6 · Paired simulation results
RECOMPUTE = False #@param {type:"boolean"}
if RECOMPUTE:
    run_python("-m","backtest.run_benchmark")
stats = json.loads((ROOT/"web/public/data/backtest_results.json").read_text())
print(stats["trials_per_rate"],stats["unit"],"per rate")
for row in stats["results"]:
    print("Compliance",row["compliance_rate"],"• luggage conversion",row["guided"]["luggage_conversion_pct"],
          "% • wheelchair panel access",row["guided"]["wheelchair_panel_pct"],"%")
''')
cell("markdown", """
### Optional GPU inference

The model sees a programmatically drawn game prop. No camera is used. A cold start downloads several GB of public weights. The simulation remains functional while the model loads. Model responses show **provider = qwen** only for validated output. **fallback** identifies a rule or template. The GPU test uses an extended timeout for inspection. Hardware and download times vary.
""")
cell("code",'''
#@title 7 · Load Qwen on a GPU and inspect one synthetic game prop
try:
    import torch
    available = torch.cuda.is_available()
except ImportError:
    available = False
if USE_QWEN and available:
    try:
        run_python("-m","pip","install","-q","-r","requirements-qwen.txt")
        launch(True)
    except Exception as exc:
        print("Model setup unavailable",type(exc).__name__)
        launch(False)
else:
    print("CPU or Qwen disabled. Running the labeled fallback.")
from PIL import Image,ImageDraw
im = Image.new("RGB",(336,336),"white")
draw = ImageDraw.Draw(im)
draw.rounded_rectangle((134,35,202,105),radius=8,outline="#233139",width=10)
draw.rounded_rectangle((73,75,263,280),radius=22,fill="#314b76",outline="#233139",width=6)
for x in (96,166,236):
    draw.line((x,104,x,250),fill="#91b9ee",width=7)
for x in (96,236):
    draw.ellipse((x-12,277,x+12,303),fill="#222222")
buf=io.BytesIO()
im.save(buf,format="PNG")
prop=dict(width_cm=45,height_cm=35,sprite_png_base64=base64.b64encode(buf.getvalue()).decode())
answer=post("/api/ai/triage-object",prop)
if USE_QWEN and available and answer.get("fallback_reason") in ("timeout","busy"):
    for _ in range(90):
        time.sleep(3)
        state=httpx.get(BASE+"/health",trust_env=False).json()["qwen_state"]
        if state in ("ready","failed"):
            break
    for _ in range(30):
        answer=post("/api/ai/triage-object",prop)
        if answer.get("fallback_reason") != "busy":
            break
        time.sleep(1)
print(answer)
print("Use this clearance in a luggage hall_request",answer["extra_clearance_cm"])
print("API health",httpx.get(BASE+"/health",trust_env=False).json())
''')
cell("code",'''
#@title 8 · Check warm inference on three samples
def query_warm(route, data):
    for _ in range(30):
        t0 = time.perf_counter()
        result = post(route, data)
        if result.get("fallback_reason") != "busy":
            break
        time.sleep(1)
    print(route, result["provider"], round(time.perf_counter()-t0, 2), "s")
    return result

answer = query_warm("/api/ai/triage-object", prop)
print(answer)
story = query_warm("/api/ai/scenario", dict(scenario_id=2, seed=42, floor=10))
print(story["story"])
print("Example debrief with synthetic telemetry")
print(query_warm("/api/ai/debrief", dict(avg_spacing_cm=76, doorway_clear_pct=90, boarded_first_car=True)))
''')
cell("markdown", """
### Connecting the game

The server stays on the kernel loopback interface until the runtime stops. A phone or another laptop cannot use that same localhost address. For VR integration, run the same backend next to Vite or use a secured proxy. Read the generated shared/contract.md and web/src/types/contract.ts in the project folder. To stop the server manually, execute `space_server.terminate()`. Save any new experiment results before disconnecting.
""")
book = dict(nbformat=4,nbformat_minor=5,metadata={"kernelspec":{"name":"python3","display_name":"Python 3","language":"python"},
      "accelerator":"GPU","colab":{"gpuType":"T4","name":"Space_Matters_Backend_v1.ipynb","provenance":[]}},cells=cells)
(ROOT/"notebooks/Space_Matters_Backend_v1.ipynb").write_text(json.dumps(book,indent=1,ensure_ascii=False)+"\n")
