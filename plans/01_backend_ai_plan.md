# Plan 01 — Backend, Computer Vision, Spatial Solver & LLM Architecture (4-Day Sprint)

**Project:** Space Matters — Smart Elevator Space Allocation (RBCC Group 3)  
**Scope:** Backend services, real overhead camera CV perception, `<50 ms` spatial optimization solver, asynchronous LLM/VLM intelligence layer, and offline backtesting engine.  
**Companion Plans:**

- [02_frontend_3d_vr_plan.md](./02_frontend_3d_vr_plan.md) — Interactive 3D Game & Smartphone VR Web App
- [03_integration_connection_plan.md](./03_integration_connection_plan.md) — 3D/VR ↔ Backend AI Integration & Networking

---

## 1. Design Philosophy: Dual-Speed AI Architecture

Elevator boarding happens in seconds, so **never put an LLM inside the real-time frame loop**. Split the backend into two clean speeds:

1. **Fast Path (`<50 ms` per tick — CV + Deterministic Spatial Solver):**
   - Processes overhead camera frames or 3D simulator coordinates into a metric `16 × 14` cabin floor grid (`10 cm/cell`), detects continuous doorway-to-interior clearance, and solves minimal-discomfort `≤50 cm` passenger step shifts in `<15 ms`.
2. **Smart Semantic Path (`300–900 ms` async, non-blocking — VLM + LLM):**
   - Runs **only on discrete events** (unusual bulky object detected, new game round initialized, floor-stop narrative, post-ride coaching debrief) using **Gemini Flash** or **Qwen-VL / Qwen-Plus** with strict JSON structured outputs and deterministic local fallbacks.

```mermaid
flowchart TB
    subgraph FastPath["Fast Path (<50 ms Real-Time Loop)"]
        CAM["Overhead Webcam / Phone Feed\n(Floor-Tape Lift or Tabletop Rig)"]
        SIM["3D/VR Game State Stream\n(Player + NPC Coordinates)"]
        HOM["OpenCV 4-Point Homography\n+ Cabin Mask (Mirror Filter)"]
        DET["YOLOv8n (Full-Scale)\nor ArUco Tracker (Tabletop)"]
        PRIV["Privacy Filter\n(Zero RGB Stored -> Depth/Blob Only)"]
        GRID["16x14 Metric Occupancy Grid\n(1.6m x 1.4m @ 10cm/cell)"]
        CORR["Continuous Corridor BFS\n(Door -> Interior & Button Panel)"]
        OPT["Hungarian Shift Optimizer\n(Min Move, Hard Cap <=50cm)"]
    end

    subgraph SmartPath["Async Semantic Path (Event-Driven LLM/VLM)"]
        VLM["VLM Object Triage\n(Gemini Flash / Qwen-VL)\nFragile Model, Stroller, Crutches"]
        DIR["LLM Scenario Director\nRandom Multi-Floor Events & Crowds"]
        EXP["LLM Micro-Cue & Debrief Engine\nQuiet UX Copy + Post-Run Analysis"]
    end

    CAM --> HOM --> DET --> PRIV --> GRID
    SIM --> GRID
    GRID --> CORR --> OPT
    DET -. "Unknown bulky crop" .-> VLM -. "Extra buffer cm" .-> GRID
    DIR -. "Round seed JSON" .-> SIM
    OPT -. "Run telemetry" .-> EXP
```

---

## 2. Complete Backend Tech Stack

| Module                                  | Recommended Tech                                                                                                                   | Exact Role & Performance Target                                                                                                                            |
| :-------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **API & Real-Time Server**        | **Python 3.11 + FastAPI + Uvicorn**                                                                                          | REST endpoints for calibration/LLM + `WebSocket` streaming at 15–20 Hz.                                                                                 |
| **Camera Calibration & Geometry** | **OpenCV (`opencv-python-headless`)**                                                                                      | 4-point perspective homography (`cv2.getPerspectiveTransform`), fixed cabin mask (filters rear-mirror glare), ArUco marker detection (`cv2.aruco`).    |
| **Full-Scale Object Detection**   | **Ultralytics `YOLOv8n`** *(or `YOLOv8n-seg`)*                                                                         | Detects `person`, `suitcase`, `backpack`, `handbag`, `chair` (wheelchair proxy) from high-angle webcam at 20–30 FPS on Apple Silicon MPS / CPU. |
| **Privacy Visualization**         | **Depth Anything V2 Small** *(optional ONNX)* or **2D Gaussian Silhouette Map**                                      | Converts live camera input into an anonymized top-down depth/blob feed so zero faces are stored or displayed.                                              |
| **Spatial Solver & Math**         | **NumPy + SciPy (`linear_sum_assignment`)**                                                                                | Occupancy grid rasterization, morphological clearance check, min-cost Hungarian assignment (`<15 ms`).                                                   |
| **LLM & VLM Engine**              | **Gemini 2.5 Flash** *(via `google-genai`)* or **Qwen-VL-Plus / Qwen-Turbo** *(DashScope OpenAI-compatible SDK)* | Structured JSON generation (Pydantic schemas) for semantic object triage, dynamic multi-floor game scenario generation, and post-run coaching.             |
| **Offline Backtest Harness**      | **Python + Pandas + Matplotlib / JSON Export**                                                                               | Runs 500+ Baseline vs. Guided boarding trials (with 50–100% human compliance) and exports chart JSON for the web UI and slides.                           |

---

## 3. Detailed Module Specifications

### 3.1 Computer Vision Pipeline (`/cv`)

Supports **three interchangeable input adapters** outputting the exact same metric coordinate list `[{id, x_cm, y_cm, radius_cm, cls, confidence}]`:

1. **Adapter A — Full-Scale Floor-Tape Overhead Camera (`cv/fullscale_tracker.py`):**

   - **Physical Setup:** Tape a `160 cm × 140 cm` rectangle on a classroom/lab floor (standard campus lift size; `y = 0` is the `90 cm` doorway centered at `x ∈ [35, 125]`; button panel is at `x = 160, y ∈ [15, 45]`). Mount a smartphone (Continuity Camera / DroidCam) or wide-angle USB webcam at `~2.4–2.8 m` height.
   - **Calibration (`cv/calibrate.py`):** Click the 4 taped floor corners once → computes `3×3` homography matrix `H` saved to `calibration.json`.
   - **Footprint Projection (Critical Accuracy Fix):** Never project the center of a YOLO bounding box (high-angle perspective skews heads!). Project the **bottom-center point** `(cx, y_max)` of each detected person/luggage box through `H` to get true floor contact `(x_cm, y_cm)`.
   - **Stabilization:** Run simple ByteTrack / IoU + Exponential Moving Average (`α = 0.35`) so 3D avatars and yellow floor rings never jitter.
   - **Mirror Glare Rejection:** Drop any detections projecting outside `x ∈ [0, 160], y ∈ [0, 140]` via a fixed polygon cabin mask (directly addressing Slide 03's rear-mirror risk).
   - **Privacy-by-Design Guarantee:** Raw RGB frames live strictly in volatile RAM and are discarded after projection. Only anonymized metric centroids + an optional blurred depth/blob heatmap are broadcast over WebSocket.
2. **Adapter B — Portable 1:10 Tabletop Rig (`cv/aruco_tracker.py`):**

   - **Physical Setup:** Open-top foamcore box (`32 cm × 28 cm`) with a gooseneck webcam clamped above, optionally sitting directly over a flat iPad/tablet acting as a glowing elevator floor.
   - **Tracking:** Print `2.5 cm × 2.5 cm` `DICT_4X4_50` ArUco markers on top of miniature figurines/blocks:
     - IDs `0–3`: Calibration corner anchors (auto-calibrates homography every frame — zero manual setup at the demo booth!).
     - IDs `10–19`: Everyday passengers.
     - IDs `20–24`: Bulky luggage / architecture models.
     - IDs `30–31`: Wheelchair user.
   - **Latency:** `<8 ms` per frame on any laptop CPU; rock-solid under harsh venue lights.
3. **Adapter C — Recorded Real-Camera Replay (`cv/replay_adapter.py`):**

   - Replays pre-recorded JSON track logs + anonymized depth video clips captured during Day 2's full-scale floor-tape test. Guarantees a 100% crash-proof backup if venue lighting or webcam cables fail on Demo Day.

---

### 3.2 Spatial Occupancy & Shift Optimization Solver (`/solver/engine.py`)

This is the core `0 → 1` algorithmic IP. Everything operates in real metric centimeters on a `16 × 14` grid (`10 cm` per cell):

#### Step 1: Footprint & Clearance Requirements

| Rider / Request Type                          | Personal Footprint          | Required Entry Corridor Width (`W_req`) | Target Anchor Zone                                  |
| :-------------------------------------------- | :-------------------------- | :---------------------------------------- | :-------------------------------------------------- |
| **Everyday Rider (`comfort`)**        | Circle `r = 25 cm`        | `55 cm` continuous lane                 | Maximizes distance from nearest neighbor            |
| **Bulky Luggage / Model (`luggage`)** | Rider + `45 × 35 cm` box | `75 cm` continuous lane                 | Back/side corner away from door swing               |
| **Wheelchair (`wheelchair`)**         | `75 × 110 cm` envelope   | `85 cm` continuous lane                 | Clear reach to button panel (`x ≈ 135, y ≈ 35`) |

#### Step 2: Continuous Doorway Accessibility Check (`check_corridor`)

- Build binary obstacle grid `G` (`0 = free`, `1 = occupied` by inflated rider/object footprints + `10 cm` wall buffer).
- Compute Euclidean Distance Transform (`scipy.ndimage.distance_transform_edt`) on `G` to measure clearance radius at every free cell.
- Run BFS starting from the doorway threshold cells (`y = 0, x ∈ [35, 125]`) traversing only cells with clearance `≥ W_req / 2`.
- **Verdict:**
  - If BFS reaches a valid landing pocket (and button-panel reach zone for wheelchairs) → **`STATUS: CLEAR`** (no shifts needed; highlight the optimal entry spot for the incoming rider!).
  - If blocked AND total free area ≥ required footprint → trigger **Step 3 (Shift Optimizer)**.
  - If total free area < required footprint → **`STATUS: FULL_WAIT_NEXT`** (Lobby E-Ink strip tells waiting rider immediately so doors don't open pointlessly).

#### Step 3: Minimal-Discomfort Shift Optimizer (`solve_shifts`)

- Generate a clean candidate target grid inside the cabin (excluding the reserved doorway-to-landing corridor for the incoming request + the incoming rider's assigned spot).
- Select `N` candidate stand spots for the `N` current inside riders prioritizing:
  1. Unblocking the continuous entry corridor first,
  2. Maximizing minimum pairwise personal-space spacing,
  3. Keeping riders whose destination floor is next closer to the front edge.
- Solve **Hungarian Min-Cost Assignment** (`scipy.optimize.linear_sum_assignment`) where edge cost `C[i, j] = dist(rider_i, spot_j)^2` (adding a massive penalty if `dist > 55 cm`, enforcing the humane **`30–50 cm` single-step rule**!).
- Return:
  - `assignments`: `[{rider_id, from_xy, to_xy, shift_cm, priority}]`
  - `incoming_spot`: `{x_cm, y_cm, label: "YOUR SPOT"}` (directly used in the 3D/VR game to assign where the player stands!)
  - `clear_lane_polygon`: ordered metric polygon for rendering the glowing yellow entry lane
  - `lobby_status`: `"CLEAR" | "SHIFTING" | "FULL"`
  - `metrics`: `{doorway_clearance_cm, avg_spacing_cm, solver_ms}`

---

### 3.3 Asynchronous LLM & VLM Intelligence Layer (`/ai/llm_service.py`)

Uses **Gemini Flash** (or **Qwen-VL / Qwen-Plus**) via clean async calls with **Pydantic JSON validation** and **instant local template fallback**:

1. **VLM Semantic Object Triage (`POST /api/ai/triage-object`):**

   - **Trigger:** Fired asynchronously when the overhead camera detects a large non-person object OR when a player spawns with a special item in the 3D game.
   - **Prompt Input:** Cropped anonymized object silhouette / photo + bounding-box dimensions (`w × h cm`).
   - **Structured JSON Output:**
     ```json
     {
       "object_label": "Fragile Architectural Model",
       "footprint_class": "bulky_fragile",
       "extra_clearance_cm": 20,
       "preferred_zone": "back_corner",
       "quiet_lobby_cue": "Clearing wide back-left pocket (6s)"
     }
     ```
   - **Why Judges Love It:** Pure YOLO treats a cardboard shipping box and a fragile HKUST(GZ) architecture model identically; VLM adds semantic spatial awareness (`extra_clearance_cm`) without slowing down the `<50 ms` CV loop.
2. **LLM Scenario Director (`POST /api/ai/scenario`):**

   - **Trigger:** When the user starts a new game round in the 3D/VR app (spawning on a random upper floor).
   - **Role:** Combines randomized physical parameters (starting floor `F8–F12`, cabin occupancy `0–6`, waiting riders, compliance rate) with a grounded realistic campus/building micro-story (e.g., *"12:05 PM Cafeteria Rush at Floor 10 — 3 riders clustered by buttons, wheelchair waiting at Floor 6"*) and dynamic mid-ride floor-stop events so every playthrough feels alive and realistic.
3. **LLM Post-Ride Spatial Debrief & Quiet Micro-Cues (`POST /api/ai/debrief`):**

   - **Trigger:** When the player reaches their destination floor (e.g., Floor 1 Lobby) or finishes a test stop.
   - **Input:** Actual numeric run telemetry (player's compliance, shift distance, doorway clearance %, whether wheelchair/luggage boarded on first car).
   - **Output:** A crisp 2-sentence humanized explanation of *why* the system assigned that exact floor ring and the real space/time saved vs. an unguided weight-sensor lift.

---

### 3.4 Offline Backtesting & Metrics Engine (`/backtest/run_benchmark.py`)

- Simulates `500` realistic multi-floor elevator stops seeded from both **Vienna study statistics** (`≤40%` full door-clustering bias) and **real Day 2 floor-tape camera recordings**.
- Sweeps **Passenger Compliance Rate** (`50%`, `75%`, `90%`) so results are scientifically honest.
- Compares **Baseline (Unguided)** vs. **Space Matters (Guided)** across all 3 required metrics:
  1. **Everyday Riders:** Mean personal spacing gained (`+cm` nearest-neighbor distance).
  2. **Luggage & Architecture Models:** Blocked-to-clear doorway conversion rate (`%`).
  3. **Wheelchair Users:** First-car boarding fit rate (`%`) & unobstructed door-to-panel reach (`%`).
- Outputs `/web/public/data/backtest_results.json` for instant rendering in the 3D frontend dashboard.

---

## 4. Backend Directory Structure

```text
RBCC-Group3-smart-elevator/
└── backend/
    ├── main.py                  # FastAPI entrypoint (REST + WebSocket hub)
    ├── config.py                # Cabin dimensions (160x140), API keys, feature flags
    ├── schemas.py               # Shared Pydantic models (synced with Frontend TS)
    ├── solver/
    │   ├── grid.py              # 16x14 occupancy rasterizer & distance transform
    │   ├── corridor.py          # BFS continuous lane & button-panel access checker
    │   └── optimizer.py         # Hungarian <=50cm shift solver + incoming spot picker
    ├── cv/
    │   ├── calibrate.py         # Interactive 4-point floor homography calibrator
    │   ├── fullscale_tracker.py # YOLOv8n bottom-center projection + mirror mask
    │   ├── aruco_tracker.py     # Tabletop 1:10 rig ArUco tracker (<8ms)
    │   ├── privacy.py           # Depth Anything V2 / anonymized blob renderer
    │   └── replay_adapter.py    # Pre-recorded real camera track player (Demo fallback)
    ├── ai/
    │   ├── llm_service.py       # Async Gemini Flash / Qwen structured JSON client
    │   └── fallback_bank.py     # Offline deterministic scenarios & debrief templates
    ├── backtest/
    │   └── run_benchmark.py     # 500-trial Baseline vs. Guided Monte Carlo + real seeds
    └── requirements.txt
```

---

## 5. Backend 4-Day Sprint Plan

### Day 1 — Core Solver & FastAPI Skeleton

- Set up Python `venv`, install `fastapi`, `uvicorn`, `numpy`, `scipy`, `opencv-python`, `ultralytics`, `google-genai` (or `openai` for Qwen).
- Implement `schemas.py` and lock the JSON contract with the 3D Frontend team by noon.
- Implement `solver/grid.py`, `solver/corridor.py`, and `solver/optimizer.py` with pytest unit tests covering 5 canonical cases (empty car, Vienna 40%-full door-hog, bulky luggage, wheelchair door-to-panel, truly full car).
- Stand up `main.py` with `/api/guidance/solve` and `/ws/session/{id}` running on mock/simulated inputs.
- **Day 1 Exit Check:** Solver computes valid `≤50 cm` shift plans in `<15 ms` across all 5 test cases.

### Day 2 — Real Overhead Camera Pipeline & Privacy Proof

- Tape the `160 cm × 140 cm` mock elevator on a campus floor; mount phone/webcam overhead; run `cv/calibrate.py` and verify `<5 cm` positional error at all 4 corners and center.
- Wire `cv/fullscale_tracker.py` (`YOLOv8n` + bottom-center projection + mirror rejection + EMA smoothing) and `cv/privacy.py` (discard RGB, stream anonymized blob/depth view).
- Record 10–15 real test clips with teammates (everyday crowd, 28" suitcase / box, rolling chair proxy); save track logs for `replay_adapter.py`.
- Log real benchmark table: FPS, end-to-end latency (`camera → homography → YOLO → solver → WS`), and doorway-block detection accuracy.
- **Day 2 Exit Check:** Walking into the taped floor box live updates the WebSocket occupancy grid and target yellow stand rings in `<50 ms`.

### Day 3 — LLM/VLM Layer, ArUco Tabletop Tracker & 500-Trial Backtest

- Implement `ai/llm_service.py` + `fallback_bank.py`:
  - `POST /api/ai/scenario` (random top-floor start, realistic crowd & mid-ride stop events).
  - `POST /api/ai/triage-object` (VLM fragile/bulky clearance buffer tagging).
  - `POST /api/ai/debrief` (2-sentence post-ride coaching summary).
- Implement `cv/aruco_tracker.py` (auto-calibrating 4-corner ArUco detection) for the optional Demo Day tabletop rig.
- Run `backtest/run_benchmark.py` (500 trials × 3 compliance rates) and export `backtest_results.json`.
- **Day 3 Exit Check:** Full backend running live: CV tracking + `<15 ms` solver + async LLM scenario/debrief + exported backtest dataset.

### Day 4 — Stress Testing, Offline Resilience & Packaging

- Test camera disconnect, Wi-Fi disconnect (LLM timeout → instant local fallback), and rapid floor-button spamming.
- Pre-download YOLOv8n weights locally so startup requires zero internet.
- Record 1-minute clean verification video of the full-scale floor-tape camera test + anonymized depth feed for slide/pitch backup.
- Freeze `v1.0-demo` Git tag and verify single-command startup (`uvicorn main:app --host 0.0.0.0 --port 8000`).
