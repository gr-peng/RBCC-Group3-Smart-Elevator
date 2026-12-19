"""One-command launcher for Space Matters on Google Colab (T4 + Qwen3-VL-2B + cloudflared HTTPS).

Usage:
    python3 run_colab.py start     # Provision T4 (if needed), deploy, warm up Qwen, print HTTPS links
    python3 run_colab.py status    # Check Colab session, Qwen readiness, VRAM, and live HTTPS link
    python3 run_colab.py check     # Alias for status
    python3 run_colab.py stop      # Stop the Colab VM to stop compute billing
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import tarfile
import tempfile
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WEB_DIST = ROOT / "web" / "dist"
ARCHIVE_REMOTE = "/content/space-matters-deploy.tar.gz"
TUNNEL_RE = re.compile(r"https://[a-z0-9-]+\.trycloudflare\.com")

REMOTE_SETUP_SCRIPT = r"""
import base64
import io
import os
import re
import shutil
import subprocess
import sys
import tarfile
import time
from pathlib import Path

ROOT = Path("/content/space-matters")
BACKEND = ROOT / "backend"
ARCHIVE = Path("/content/space-matters-deploy.tar.gz")

print("[1/5] Extracting bundle...", flush=True)
if ROOT.exists():
    shutil.rmtree(ROOT)
ROOT.mkdir(parents=True, exist_ok=True)
with tarfile.open(ARCHIVE, "r:gz") as tf:
    if sys.version_info >= (3, 12):
        tf.extractall(ROOT, filter="data")
    else:
        tf.extractall(ROOT)

print("[2/5] Installing Python dependencies (backend + Qwen)...", flush=True)
subprocess.run(
    [
        sys.executable,
        "-m",
        "pip",
        "install",
        "-q",
        "-r",
        str(BACKEND / "requirements.txt"),
        "-r",
        str(BACKEND / "requirements-qwen.txt"),
    ],
    check=True,
)

print("[3/5] Ensuring cloudflared binary...", flush=True)
cf_bin = Path("/usr/local/bin/cloudflared")
if not cf_bin.exists():
    subprocess.run(
        [
            "curl",
            "-fsSL",
            "-o",
            str(cf_bin),
            "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64",
        ],
        check=True,
    )
    cf_bin.chmod(0o755)

print("[4/5] Starting FastAPI + Qwen3-VL-2B...", flush=True)
subprocess.run(["pkill", "-f", "uvicorn main:app"], check=False)
time.sleep(0.8)
env = dict(os.environ, SM_QWEN="1", SM_AI_TIMEOUT_S="30")
log_file = open("/content/uvicorn.log", "wb")
subprocess.Popen(
    [sys.executable, "-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", "8000"],
    cwd=str(BACKEND),
    env=env,
    stdin=subprocess.DEVNULL,
    stdout=log_file,
    stderr=log_file,
    start_new_session=True,
)

import httpx
from PIL import Image, ImageDraw

base = "http://127.0.0.1:8000"
for _ in range(60):
    try:
        if httpx.get(base + "/api/health", timeout=2, trust_env=False).status_code == 200:
            break
    except Exception:
        pass
    time.sleep(0.5)
else:
    raise RuntimeError("uvicorn failed to start:\n" + Path("/content/uvicorn.log").read_text()[-2000:])

print("[5/5] Warming up Qwen/Qwen3-VL-2B-Instruct on GPU...", flush=True)
im = Image.new("RGB", (336, 336), "white")
draw = ImageDraw.Draw(im)
draw.rounded_rectangle((134, 35, 202, 105), radius=8, outline="#233139", width=10)
draw.rounded_rectangle((73, 75, 263, 280), radius=22, fill="#314b76", outline="#233139", width=6)
for x in (96, 166, 236):
    draw.line((x, 104, x, 250), fill="#91b9ee", width=7)
for x in (96, 236):
    draw.ellipse((x - 12, 277, x + 12, 303), fill="#222222")
buf = io.BytesIO()
im.save(buf, format="PNG")
payload = {
    "width_cm": 45,
    "height_cm": 35,
    "sprite_png_base64": base64.b64encode(buf.getvalue()).decode(),
}

t0 = time.monotonic()
for attempt in range(45):
    try:
        ans = httpx.post(base + "/api/ai/triage-object", json=payload, timeout=45, trust_env=False).json()
    except Exception as exc:
        ans = {"error": str(exc)}
    h = httpx.get(base + "/api/health", timeout=5, trust_env=False).json()
    print(
        f"  warmup {attempt + 1} ({time.monotonic() - t0:.1f}s): "
        f"qwen_state={h['qwen_state']} provider={ans.get('provider')} bbox={ans.get('bbox_2d')}",
        flush=True,
    )
    if h["qwen_state"] == "ready" and ans.get("provider") == "qwen":
        break
    if h["qwen_state"] == "failed":
        raise RuntimeError("Qwen failed to load:\n" + Path("/content/uvicorn.log").read_text()[-2500:])
    time.sleep(4)

cf_log_path = Path("/content/cloudflared.log")
cf_alive = subprocess.run(["pgrep", "-f", "cloudflared tunnel"], capture_output=True).returncode == 0
if not cf_alive:
    if cf_log_path.exists():
        cf_log_path.unlink()
    cf_log = open(cf_log_path, "wb")
    subprocess.Popen(
        [str(cf_bin), "tunnel", "--url", "http://127.0.0.1:8000", "--no-autoupdate"],
        stdin=subprocess.DEVNULL,
        stdout=cf_log,
        stderr=cf_log,
        start_new_session=True,
    )

url = None
for _ in range(30):
    if cf_log_path.exists():
        txt = cf_log_path.read_text(errors="replace")
        m = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com", txt)
        if m:
            url = m.group(0)
            break
    time.sleep(1)
if not url:
    raise RuntimeError("cloudflared failed to yield a URL:\n" + (cf_log_path.read_text(errors="replace")[-1500:] if cf_log_path.exists() else ""))

vram = subprocess.check_output(
    ["nvidia-smi", "--query-gpu=name,memory.used,memory.total", "--format=csv,noheader"]
).decode().strip()
print("GPU_VRAM=" + vram, flush=True)
print("TUNNEL_URL=" + url, flush=True)
"""

REMOTE_STATUS_SCRIPT = r"""
import json
import re
import subprocess
from pathlib import Path
import httpx

def pgrep(pat):
    res = subprocess.run(["pgrep", "-f", pat], capture_output=True, text=True)
    return res.stdout.strip().splitlines() if res.returncode == 0 else []

uv_pids = pgrep("uvicorn main:app")
cf_pids = pgrep("cloudflared tunnel")
url = None
cf_log = Path("/content/cloudflared.log")
if cf_log.exists():
    m = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com", cf_log.read_text(errors="replace"))
    if m:
        url = m.group(0)

health = None
try:
    r = httpx.get("http://127.0.0.1:8000/api/health", timeout=3, trust_env=False)
    if r.status_code == 200:
        health = r.json()
except Exception as exc:
    health = {"error": str(exc)}

vram = None
try:
    vram = subprocess.check_output(
        ["nvidia-smi", "--query-gpu=name,memory.used,memory.total", "--format=csv,noheader"]
    ).decode().strip()
except Exception:
    pass

print("STATUS_JSON=" + json.dumps({
    "uvicorn_pids": uv_pids,
    "cloudflared_pids": cf_pids,
    "tunnel_url": url,
    "health": health,
    "gpu_vram": vram,
}))
"""


def run_colab(auth: str, args: list[str], capture: bool = False) -> subprocess.CompletedProcess[str]:
    cmd = ["colab", f"--auth={auth}", *args]
    return subprocess.run(
        cmd,
        stdin=subprocess.DEVNULL,
        text=True,
        capture_output=capture,
        check=False,
    )


def session_active(auth: str, session: str) -> bool:
    res = run_colab(auth, ["sessions"], capture=True)
    out = (res.stdout or "") + (res.stderr or "")
    if "No active sessions" in out:
        return False
    return bool(re.search(rf"\b{re.escape(session)}\b", out))


def run_remote_script(auth: str, session: str, script: str, timeout: int = 180) -> str:
    with tempfile.NamedTemporaryFile("w", suffix=".py", delete=False, encoding="utf-8") as tmp:
        tmp.write(script)
        tmp_path = Path(tmp.name)
    try:
        res = subprocess.run(
            ["colab", f"--auth={auth}", "exec", "-s", session, "--timeout", str(timeout), "-f", str(tmp_path)],
            stdin=subprocess.DEVNULL,
            text=True,
            capture_output=True,
            check=False,
        )
        output = (res.stdout or "") + (res.stderr or "")
        if res.stdout:
            print(res.stdout, end="")
        if res.returncode != 0:
            if res.stderr:
                print(res.stderr, end="", file=sys.stderr)
            raise RuntimeError(f"Remote command exited with status {res.returncode}")
        return output
    finally:
        tmp_path.unlink(missing_ok=True)


def check_external_health(url: str) -> dict | None:
    try:
        with urllib.request.urlopen(f"{url}/api/health", timeout=10) as resp:
            if resp.status == 200:
                return json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
        return None
    return None


def print_links(url: str) -> None:
    print()
    print("Live HTTPS Links (FastAPI + Qwen3-VL-2B):")
    print(f"  Desktop 3D: {url}/")
    print(f"  Phone VR:   {url}/vr")
    print(f"  Admin:      {url}/admin")
    print(f"  Health:     {url}/api/health")


def build_tarball() -> Path:
    fd, path = tempfile.mkstemp(prefix="space-matters-deploy-", suffix=".tar.gz")
    os.close(fd)
    tar_path = Path(path)

    def _filter(info: tarfile.TarInfo) -> tarfile.TarInfo | None:
        parts = Path(info.name).parts
        if "__pycache__" in parts or info.name.endswith(".pyc") or any(p.startswith("._") for p in parts):
            return None
        return info

    with tarfile.open(tar_path, "w:gz") as tf:
        for rel in ("backend", "shared", "web/dist"):
            src = ROOT / rel
            if not src.exists():
                tar_path.unlink(missing_ok=True)
                raise FileNotFoundError(f"Missing required path: {src}")
            tf.add(src, arcname=rel, filter=_filter)
    return tar_path


def cmd_start(args: argparse.Namespace) -> int:
    if args.rebuild or not (WEB_DIST / "index.html").is_file():
        print("Building frontend (web/dist)...")
        subprocess.run(["npm", "run", "build"], cwd=str(ROOT / "web"), check=True)

    if session_active(args.auth, args.session):
        print(f"Reusing active Colab session '{args.session}'.")
    else:
        print(f"Provisioning Colab {args.gpu} session '{args.session}'...")
        res = run_colab(args.auth, ["new", "-s", args.session, "--gpu", args.gpu])
        if res.returncode != 0:
            return res.returncode

    print("Packaging backend/, shared/, and web/dist/...")
    tar_path = build_tarball()
    try:
        print(f"Uploading bundle ({tar_path.stat().st_size / (1024 * 1024):.1f} MB)...")
        res = run_colab(args.auth, ["upload", "-s", args.session, str(tar_path), ARCHIVE_REMOTE])
        if res.returncode != 0:
            return res.returncode
    finally:
        tar_path.unlink(missing_ok=True)

    out = run_remote_script(args.auth, args.session, REMOTE_SETUP_SCRIPT, timeout=300)
    m = TUNNEL_RE.search(out)
    if not m:
        print("Could not locate trycloudflare.com URL in setup output.", file=sys.stderr)
        return 1
    url = m.group(0)
    ext = check_external_health(url)
    print(f"\nExternal /api/health: {ext if ext else 'UNREACHABLE'}")
    print_links(url)
    print(f"\nTo check later: python3 run_colab.py status")
    print(f"To stop VM:     python3 run_colab.py stop")
    return 0 if (ext and ext.get("ok")) else 1


def cmd_status(args: argparse.Namespace) -> int:
    if not session_active(args.auth, args.session):
        print(f"NOT RUNNING: Colab session '{args.session}' is not active.")
        print(f"Start it with: python3 run_colab.py start")
        return 1

    out = run_remote_script(args.auth, args.session, REMOTE_STATUS_SCRIPT, timeout=60)
    marker = "STATUS_JSON="
    data = None
    for line in out.splitlines():
        if line.startswith(marker):
            data = json.loads(line[len(marker):])
            break
    if not data:
        print("Unable to parse status from Colab session.", file=sys.stderr)
        return 1

    print(f"\nSession:     {args.session} (ACTIVE)")
    print(f"GPU/VRAM:    {data.get('gpu_vram') or 'unknown'}")
    print(f"uvicorn PID: {', '.join(data['uvicorn_pids']) or 'NOT RUNNING'}")
    print(f"tunnel PID:  {', '.join(data['cloudflared_pids']) or 'NOT RUNNING'}")
    print(f"Local API:   {data.get('health')}")
    url = data.get("tunnel_url")
    if url:
        ext = check_external_health(url)
        print(f"Public API:  {ext if ext else 'UNREACHABLE'}")
        print_links(url)
    else:
        print("Tunnel URL:  not found in /content/cloudflared.log")
    return 0 if (data.get("uvicorn_pids") and url) else 1


def cmd_stop(args: argparse.Namespace) -> int:
    res = run_colab(args.auth, ["stop", "-s", args.session])
    return res.returncode


def main() -> int:
    parser = argparse.ArgumentParser(description="Space Matters Colab T4 + Qwen3-VL-2B launcher")
    parser.add_argument("action", nargs="?", default="start", choices=("start", "status", "check", "stop"))
    parser.add_argument("--session", default="space-matters", help="Colab session name (default: space-matters)")
    parser.add_argument("--gpu", default="T4", help="Colab GPU type (default: T4)")
    parser.add_argument("--auth", default="adc", choices=("adc", "oauth2"), help="colab CLI auth mode (default: adc)")
    parser.add_argument("--rebuild", action="store_true", help="Force rebuild web/dist before uploading")
    args = parser.parse_args()

    if args.action == "start":
        return cmd_start(args)
    if args.action in ("status", "check"):
        return cmd_status(args)
    return cmd_stop(args)


if __name__ == "__main__":
    raise SystemExit(main())
