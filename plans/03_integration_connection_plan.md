# Plan 03 — End-to-End Integration & Connection Plan (3D/VR ↔ CV + Solver + LLM)

**Project:** Space Matters — Smart Elevator Space Allocation (RBCC Group 3)  
**Scope:** Exact communication protocols, shared coordinate system, JSON schemas, live CV-to-3D/VR synchronization, HTTPS/WSS smartphone VR networking, latency budgets, offline failover, and 4-day integration milestones.  
**Companion Plans:**
- [01_backend_ai_plan.md](./01_backend_ai_plan.md) — Backend, CV, Spatial Solver & LLM Architecture
- [02_frontend_3d_vr_plan.md](./02_frontend_3d_vr_plan.md) — Interactive 3D Game & Smartphone VR Web App

---

## 1. End-to-End Connection Topology

All clients — **Desktop 3D Game**, **Smartphone Phone-VR App (`/vr`)**, and **Live Overhead Camera** — connect through a **single HTTPS/WSS reverse proxy** into the **FastAPI Orchestration Hub**.

Why one single HTTPS origin matters:
- **Zero CORS / Mixed-Content Errors:** Mobile Safari & Chrome block insecure `ws://` connections from `https://` pages, and block **iOS gyroscope (`DeviceOrientationEvent`)** and **Android WebXR** on plain `http://` LAN IPs.
- Proxying `/api/*` and `/ws/*` behind Vite's dev/preview HTTPS origin (exposed via **Cloudflare Tunnel `cloudflared`** or `ngrok`) gives you **one scannable QR code** that works on any judge's iPhone or Android over campus Wi-Fi or 5G.

```mermaid
sequenceDiagram
    participant VR as 3D Desktop / Phone VR Client
    participant HUB as FastAPI Hub (WSS + REST)
    participant CV as CV Tracker (YOLO / ArUco)
    participant SOL as Spatial Solver (<15ms)
    participant LLM as Async LLM / VLM (Gemini / Qwen)

    Note over VR,LLM: 1. Round Start (Async REST)
    VR->>HUB: POST /api/ai/scenario (seed random upper floor F8-F12)
    HUB->>LLM: Generate crowd story & mid-ride pickup events
    LLM-->>HUB: Structured ScenarioConfig JSON
    HUB-->>VR: Spawn player on Floor 10 + lobby companions

    Note over VR,SOL: 2. Real-Time Control Loop (WebSocket 15-20 Hz)
    VR->>HUB: WS hall_request {type: "wheelchair", floor: 10}
    opt Live Camera Mode Enabled
        CV->>HUB: Metric tracks [{id, x_cm, y_cm, cls}] + privacy blob
        opt Unusual bulky object crop
            HUB--)LLM: Async POST /api/ai/triage-object (non-blocking)
            LLM--)HUB: {extra_clearance_cm: 20, label: "Architecture Model"}
        end
    end
    HUB->>SOL: Solve 16x14 grid + corridor BFS + Hungarian <=50cm
    SOL-->>HUB: GuidanceFrame (yellow rings, YOUR SPOT, clear lane, status)
    HUB-->>VR: WS guidance_frame (<50ms total loop)
    VR->>VR: Render glowing #FAF089 floor rings + smoothly shift NPCs

    Note over VR,LLM: 3. Ride Complete (Async REST)
    VR->>HUB: POST /api/ai/debrief (run telemetry metrics)
    HUB->>LLM: Generate 2-sentence humanized spatial debrief
    LLM-->>VR: Show Space Score + AI explanation + Baseline comparison
```

---

## 2. Single Source of Truth: Coordinate System Mapping

Locking this mapping on Day 1 prevents 100% of flipped-axis bugs between OpenCV, the Python spatial solver, and Three.js!

### Cabin Reference Frame (`160 cm × 140 cm`)
- **Backend Metric Space (2D Top-Down):**
  - `x_cm ∈ [0, 160]`: Left wall = `0`, Cabin center = `80`, Right wall (Control Panel) = `160`.
  - `y_cm ∈ [0, 140]`: Door threshold = `0` (doorway span `x_cm ∈ [35, 125]`), Rear wall = `140`.
  - Button panel zone: `x_cm ∈ [145, 160], y_cm ∈ [15, 45]`.
- **Three.js Local Cabin Group Space (`<group ref={cabinRef}>`, meters):**
  - **CRITICAL RULE:** Mount all interior riders, luggage, button panels, and glowing floor projection rings as **children of the moving `cabinRef` group**! That way their vertical local `Y` is **always `0.0 m`** regardless of whether the lift is on Floor 12 or Floor 1.
  - Exact conversion formulas:
    ```ts
    // Backend (cm) -> Three.js local cabin coordinates (m)
    export const cmToThree = (x_cm: number, y_cm: number): [number, number, number] => [
      (x_cm - 80) / 100,   // X: -0.80m (left) to +0.80m (right/panel)
      0,                   // Y: floor level inside moving cabin group
      (70 - y_cm) / 100,   // Z: +0.70m (front doors) to -0.70m (rear wall)
    ];

    // Three.js local cabin coordinates (m) -> Backend (cm)
    export const threeToCm = (x_m: number, z_m: number): [number, number] => [
      Math.round(x_m * 100 + 80),
      Math.round(70 - z_m * 100),
    ];
    ```
  - Lobby hall extends outside the doors at `Z > +0.70 m` (`y_cm < 0`).

---

## 3. Shared Data Contracts (Copy-Paste Ready JSON / TS / Pydantic)

Both teams commit this contract into `/shared/contract.md` (and `backend/schemas.py` + `web/src/types/contract.ts`) on Day 1 morning.

### 3.1 Channel A — Real-Time WebSocket (`/ws/session/{session_id}`)

#### Client → Server Events (Sent on action + player pose throttled to `15 Hz`)
```json
{
  "event": "hall_request",
  "session_id": "demo-01",
  "floor": 10,
  "direction": "down",
  "request_type": "wheelchair",
  "timestamp_ms": 1797401200100
}
```
```json
{
  "event": "player_state",
  "in_cabin": true,
  "x_cm": 54,
  "y_cm": 92,
  "yaw_rad": 0.12,
  "persona": "luggage",
  "pressed_floor": 1
}
```
```json
{
  "event": "control_config",
  "input_mode": "sim",
  "guidance_enabled": true,
  "compliance_rate": 0.75
}
```
*(Valid `input_mode` values: `"sim"` | `"cv_fullscale"` | `"cv_tabletop"` | `"cv_replay"` | `"hybrid"`)*

#### Server → Client Broadcast (`guidance_frame` pushed at `15–20 Hz` or on state change)
```json
{
  "event": "guidance_frame",
  "source": "sim",
  "timestamp_ms": 1797401200118,
  "solver_latency_ms": 11.4,
  "lobby_status": "SHIFTING",
  "pre_arrival_sec": 6,
  "riders": [
    {
      "id": "npc_1",
      "cls": "person",
      "x_cm": 62,
      "y_cm": 34,
      "radius_cm": 25,
      "compliant": true,
      "source": "sim"
    },
    {
      "id": "cv_obj_2",
      "cls": "luggage",
      "label": "Fragile Architectural Model",
      "x_cm": 118,
      "y_cm": 102,
      "radius_cm": 42,
      "extra_clearance_cm": 20,
      "source": "cv_tabletop"
    }
  ],
  "shift_assignments": [
    {
      "rider_id": "npc_1",
      "from_xy": [62, 34],
      "to_xy": [38, 68],
      "shift_cm": 41.6
    }
  ],
  "incoming_spot": {
    "x_cm": 110,
    "y_cm": 48,
    "radius_cm": 38,
    "label": "YOUR SPOT",
    "corridor_width_cm": 88
  },
  "clear_corridor_poly": [
    [40, 0], [125, 0], [135, 58], [72, 58]
  ],
  "metrics": {
    "occupancy_pct": 38,
    "doorway_clear": true,
    "avg_spacing_cm": 64.2
  },
  "privacy_blob_grid": null
}
```
*(Note: When `source` is a live CV mode, `privacy_blob_grid` sends a compact `16×14` array of normalized `0–255` occupancy intensities — `<300 bytes` per frame — so the 3D frontend can draw a live anonymized ToF heatmap without ever transmitting RGB camera images!)*

### 3.2 Channel B — Async REST Endpoints (LLM, VLM & CV Setup)

| Endpoint | Direction / Trigger | Latency Budget | Purpose & Fallback |
| :--- | :--- | :--- | :--- |
| `POST /api/ai/scenario` | On **"New Run"** click | `<900 ms` (async) | LLM generates realistic top-floor spawn (`F8–F12`), crowd composition, and 1–2 mid-ride pickup events. *Fallback: Instant local preset bank.* |
| `POST /api/ai/triage-object` | Async when CV sees large non-person box | `<1200 ms` (non-blocking) | VLM classifies fragile/bulky items (e.g., architecture model, stroller) and injects `extra_clearance_cm` into the live solver without stalling FPS. *Fallback: Default `+15 cm` bulky buffer.* |
| `POST /api/ai/debrief` | On reaching `Floor 1` | `<900 ms` (async) | LLM turns exact run metrics into a 2-sentence explanation of why spots were assigned and how much doorway/spacing improved. *Fallback: Deterministic metric template.* |
| `POST /api/guidance/solve` | Stateless debug / single test | `<20 ms` | Direct REST access to `solver.py` for unit tests and quick calibration checks. |
| `POST /api/cv/mode` | Toggle `Sim ↔ Live Camera` | `<50 ms` | Switches FastAPI tracker source (`sim` / `cv_fullscale` / `cv_tabletop` / `cv_replay` / `hybrid`). |
| `POST /api/cv/calibrate` | Floor-tape setup | `<100 ms` | Saves 4 clicked corner coordinates into `calibration.json` for perspective homography. |

---

## 4. Four Live Operating Modes (Supported Over the Exact Same Bridge)

1. **Mode 1 — Pure 3D / Phone VR Game + Live Backend AI (`input_mode: "sim"`):**
   - Player spawns on a random upper floor (`F8–F12`) via `/api/ai/scenario`, presses Hall Pad & floor buttons via keyboard or **Bluetooth VR Controller**, backend solves `≤50 cm` yellow rings over WebSocket, and `/api/ai/debrief` scores the trip at `Floor 1`.
2. **Mode 2 — Live Overhead Camera → 3D/VR Digital Twin (`input_mode: "cv_fullscale"` or `"cv_tabletop"`):**
   - Real overhead webcam tracks teammates on the taped floor box (or ArUco figurines on the tabletop mini-lift). FastAPI broadcasts live metric positions + anonymized `16×14` blob grid → **both the Desktop 3D view and the Smartphone VR headset update live in `<50 ms`!**
3. **Mode 3 — Hybrid Co-Op ("Real Physical Objects + VR Player", `input_mode: "hybrid"`):**
   - **Showstopper Demo Mode:** A judge wears the **Phone VR headset** inside the virtual elevator while a teammate physically moves a suitcase/figurine under the **real overhead camera** — the physical object appears in real time inside the judge's VR elevator and triggers a live yellow floor-ring shift!
4. **Mode 4 — Zero-Crash Offline Failover (`automatic`):**
   - Frontend watches WebSocket heartbeat. If disconnected or ping `>1500 ms`, `useNetworkStore.ts` seamlessly switches to `localSolver.ts` + cached scenario presets + recorded real-camera replay clips. A tiny subtle status badge flips from `LIVE AI` (yellow) to `LOCAL ENGINE` (white) — the demo never freezes or throws an error modal!

---

## 5. Smartphone VR Networking Setup (Campus Wi-Fi & 5G Ready)

### Vite Proxy Configuration (`web/vite.config.ts`)
Route everything through ONE port so the phone only talks to ONE HTTPS URL:
```ts
server: {
  host: true,
  port: 5173,
  proxy: {
    '/api': { target: 'http://127.0.0.1:8000', changeOrigin: true },
    '/ws':  { target: 'ws://127.0.0.1:8000', ws: true },
  },
}
```

### Exposing Instant HTTPS + WSS to Any Smartphone (Zero Certificate Warnings!)
Run two terminals on your demo laptop:
```bash
# Terminal 1: Start Backend (FastAPI + CV + Solver + LLM)
cd backend && uvicorn main:app --host 127.0.0.1 --port 8000

# Terminal 2: Start Frontend (Vite 3D + Mobile VR App)
cd web && npm run dev

# Terminal 3: Instant Public HTTPS/WSS Tunnel (works on iPhone Safari + Android Chrome)
cloudflared tunnel --url http://127.0.0.1:5173
```
- Copy the generated `https://xxxx.trycloudflare.com/vr` link into the Desktop HUD's built-in **QR Code widget** (`qrcode.react`) so any judge can scan and immediately enter Phone VR!
- **Campus Offline Hotspot Backup:** If campus Wi-Fi blocks tunnels, run a local phone hotspot + `vite-plugin-mkcert` local HTTPS LAN IP (`https://192.168.x.x:5173/vr`).

---

## 6. End-to-End Latency Budget

| Stage | Target Latency | Notes |
| :--- | :--- | :--- |
| Overhead Camera Capture + Homography + Tracker | `12–22 ms` | ArUco `<8 ms`; YOLOv8n on Apple Silicon MPS `~15 ms`. |
| Spatial Grid + Corridor BFS + Hungarian Solver | `5–14 ms` | Pure NumPy/SciPy (`16×14` grid = tiny matrix!). |
| WebSocket Serialization + Local/Tunnel Hop | `5–15 ms` | Compact `<1 KB` JSON payload + `16×14` byte array. |
| Three.js / Mobile VR Render Frame | `16.6 ms` (60 FPS) | Smooth client-side `lerp` between server ticks. |
| **Total Real-Time Closed Loop** | **`~35–50 ms`** | **Hits your slide's `<50 ms` on-device spec!** |
| Async LLM / VLM Enrichment | `400–900 ms` | Runs strictly off the critical frame path — never drops FPS. |

---

## 7. 4-Day Integration Milestones & Verification Matrix

| Day | Integration Milestone | Verification Test ("Pass" Criteria) |
| :--- | :--- | :--- |
| **Day 1 (Evening)** | **Contract Freeze & Hello-World WS** | Lock `schemas.py` & `contract.ts`. Frontend connects to `ws://localhost:8000/ws/session/test`, sends one mock `hall_request`, and renders returned `#FAF089` floor rings at exact `cmToThree()` coordinates (verify left/right wall and doorway alignment visually!). |
| **Day 2 (Evening)** | **Live Overhead Camera → 3D Mirror** | Walk across the taped `160×140 cm` floor box under the overhead camera → avatar moves smoothly inside the 3D cabin in `<50 ms`, rear-mirror area stays filtered, and yellow stand rings dynamically reposition around your real steps. |
| **Day 3 (Afternoon)** | **Full AI Loop + Mobile HTTPS Phone VR** | Spin up `cloudflared` HTTPS tunnel → scan QR code on **1 iPhone + 1 Android** → drop into Phone VR goggles → press lift button with Bluetooth VR controller (and test Gaze Dwell backup) → verify LLM scenario spawns random upper floor (`F8–F12`), solver assigns `YOUR SPOT`, mid-ride wheelchair shift works, and LLM debrief displays on reaching Floor 1. |
| **Day 4 (Morning)** | **Chaos & Failover Dry Run** | (1) Unplug webcam mid-run → switches cleanly to `cv_replay` with zero crash. (2) Kill Wi-Fi mid-run → falls back to `localSolver.ts` + offline debrief in `<2s`. (3) Test **Hybrid Mode** (move physical tabletop figurine while someone wears Phone VR) and time full 90-second live pitch end-to-end. |
