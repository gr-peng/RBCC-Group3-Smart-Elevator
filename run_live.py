"""Start the Space Matters desktop demo with the v1 simulation and the existing Vite relay."""
import argparse
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import time
import venv
import webbrowser
from urllib.request import ProxyHandler, build_opener

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
ENV = ROOT / ".sm-venv"
PYTHON = ENV / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
VITE = WEB / "node_modules/vite/bin/vite.js"
BASE = "http://127.0.0.1:5173"
URL = BASE + "/?backend=live&case=2&seed=42&view=cutaway"
opener = build_opener(ProxyHandler({}))


def wait_for(url, processes):
    for _ in range(200):
        if any(p.poll() is not None for p in processes):
            raise SystemExit("A server stopped during startup. Check the logs above.")
        try:
            with opener.open(url, timeout=1) as response:
                if response.status == 200:
                    return
        except OSError:
            pass
        time.sleep(.15)
    raise SystemExit("Timeout waiting for " + url)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--setup", action="store_true", help="install Python dependencies in .sm-venv and run npm ci")
    parser.add_argument("--no-open", action="store_true", help="print the URL without opening a tab")
    args = parser.parse_args()
    node = shutil.which("node")
    npm = shutil.which("npm.cmd" if os.name == "nt" else "npm")
    if not node or not npm:
        raise SystemExit("Install Node.js including npm, then try again.")
    if args.setup:
        if not PYTHON.exists():
            venv.create(ENV, with_pip=True)
        subprocess.run([str(PYTHON), "-m", "pip", "install", "-r", "backend/requirements.txt"],
                       cwd=ROOT, check=True)
        subprocess.run([npm, "ci", "--ignore-scripts", "--no-audit", "--no-fund"], cwd=WEB, check=True)
    if not VITE.is_file():
        raise SystemExit("First run: python run_live.py --setup")
    python = str(PYTHON) if PYTHON.is_file() else sys.executable
    for port in (8000, 5173):
        with socket.socket() as sock:
            if sock.connect_ex(("127.0.0.1", port)) == 0:
                raise SystemExit(f"Port {port} is already in use. Stop that server before launching.")
    processes = []
    try:
        processes.append(subprocess.Popen(
            [python, "-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", "8000"],
            cwd=ROOT / "backend"))
        wait_for("http://127.0.0.1:8000/health", processes)
        processes.append(subprocess.Popen(
            [node, str(VITE), "--host", "127.0.0.1", "--strictPort"],
            cwd=WEB, env=dict(os.environ, HTTP_ONLY="1")))
        wait_for(BASE + "/api/catalog", processes)
        print(f"\n3D: {URL}\nControl: {URL}&guidance=0\nOperator: {BASE}/admin\nCtrl+C stops both servers.", flush=True)
        if not args.no_open:
            webbrowser.open(URL)
        while all(p.poll() is None for p in processes):
            time.sleep(.5)
        raise SystemExit("One server stopped. Check the logs above.")
    except KeyboardInterrupt:
        pass
    finally:
        for process in reversed(processes):
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()


if __name__ == "__main__":
    main()
