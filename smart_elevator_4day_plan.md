# Smart Elevator Space Allocation — 4-Day Implementation Plan & Tech Stack

> [!TIP]
> **Verdict on your 3D Sim + Camera Testing approach:** This is the strongest possible architecture for a 4-day sprint without live elevator access. Pairing a **browser-based interactive 3D simulation** (so judges can test the UX themselves) with a **real overhead camera test** driving the **exact same space-allocation solver** proves both product desirability *and* real-world technical feasibility — without touching regulated elevator PLC wiring (GB 7588).

---

## 1. Core Architecture: "One Brain, Two Inputs"

The killer pitch hook is that your 3D demo is **not a scripted animation**. Both the **3D Simulator** and the **Real Overhead Camera** feed the exact same 2D occupancy grid and `<50 ms` path-shift solver:

```mermaid
flowchart LR
    subgraph Inputs["Dual Perception Inputs (Switchable Live)"]
        A["Live Overhead Camera\n(Floor-Tape Mock Lift / Tabletop Rig)"]
        B["3D Interactive Simulator\n(User Spawns Riders & Taps Hall Pad)"]
    end

    subgraph CV["Perception & Privacy Layer"]
        C["OpenCV 4-Point Homography\n+ YOLOv8n / ArUco Tracker\n(Zero RGB Faces Stored)"]
    end

    subgraph Brain["Shared Spatial Solver (<50 ms)"]
        D["2D Cabin Occupancy Grid\n(16 x 14 cells @ 10 cm)"]
        E["Continuous Corridor Check\n(Doorway -> Interior / Panel)"]
        F["Min-Cost Shift Optimizer\n(Hungarian <= 50 cm Step)"]
    end

    subgraph Demo["Interactive 3D Demo & Outputs"]
        G["3D Cabin Digital Twin\n(Yellow Stand Rings + Clear Lane)"]
        H["Anonymous Lobby UI\n(3-Icon Hall Pad + E-Ink Strip)"]
        I["A/B Backtest Dashboard\n(Baseline vs. Guided Metrics)"]
    end

    A --> C --> D
    B --> D
    D --> E --> F
    F --> G
    F --> H
    F --> I
```

---

## 2. Recommended Tech Stack (Built for 96-Hour Speed)

> [!WARNING]
> **Skip Unity, Unreal, and Isaac Sim.** Rigging crowd agents, exporting WebGL, and bridging live OpenCV camera feeds in heavy game engines will burn 2–3 days on build tooling. A web-native Three.js + Python FastAPI stack lets you ship in hours, runs smoothly in Chrome on any laptop, and works 100% offline during your pitch.

| Layer | Recommended Tech | Why It Wins in 4 Days |
| :--- | :--- | :--- |
| **3D Interactive Cabin & Demo UI** | **Vite + React 18 + TypeScript** + **Three.js (`@react-three/fiber`, `@react-three/drei`)** | Fast hot-reload, super easy to vibe-code, smooth 60 FPS cutaway + top-down 3D lift cabin in Chrome with zero install. |
| **UI Styling & Metrics** | **Tailwind CSS** + **Recharts** + **Zustand** | Matches your Neo-Brutalist `#FAF089` / `#F2F1EC` / `#000000` deck style cleanly; instant live Baseline vs. Guided charts. |
| **Live Camera & CV Backend** | **Python 3.11 + FastAPI (WebSockets)** + **OpenCV** + **Ultralytics YOLOv8n** | 15–30 FPS webcam/phone capture, 4-point perspective homography (handles angled mounting!), person + suitcase detection. |
| **Privacy-by-Design View** | **Depth Anything V2 Small** *(or synthetic top-down depth silhouette)* | Shows judges a real-time anonymized depth/blob view — proving zero facial imagery is stored or transmitted. |
| **Spatial Solver & Backtest** | **NumPy + SciPy (`linear_sum_assignment`)** *(+ mirrored `solver.ts` in browser)* | Solves `≤50 cm` minimal-discomfort stand-ring assignments in `<15 ms`. Mirroring in TS gives a **zero-backend offline fallback** on Demo Day. |
| **Physical Camera Test Kit** | **Smartphone (Continuity Camera / DroidCam)** + **Painter's Tape** + *(Optional)* **Foamcore + iPad Floor** | Total hardware cost **¥0–¥80** using gear your team already has. |

---

## 3. Two-Tier Camera Testing Strategy (Zero Lift Install)

Because you cannot mount sensors inside a campus elevator, split your camera proof into two complementary tests:

### Test A — Full-Scale Floor-Tape "Mock Lift" (Day 2: Real CV Validation)
- **Setup:** Tape a real `1.6 m × 1.4 m` elevator footprint on a classroom/studio floor (mark the `0.9 m` doorway and button-panel wall). Mount a phone or wide-angle USB webcam high on a tripod/pole (`~2.4–2.8 m`) aimed downward.
- **Calibration:** Click the 4 taped corners once in a 40-line OpenCV script (`cv2.getPerspectiveTransform`) to warp the angled camera feed into a true top-down metric floor grid (`cm`).
- **Scenarios to Capture & Score:**
  1. **Vienna Door-Hog Case:** 3–4 teammates stand near the taped doorway while the back is empty (≤40% full).
  2. **Bulky Luggage / Model Case:** 1 teammate rolls a 28" suitcase or holds a large box trying to board.
  3. **Wheelchair Access Proxy:** 1 teammate in a rolling office chair enters needing a clear `85 cm` path to the button-panel wall.
- **Outputs:** Recorded live-test clips + hard latency (`ms`) and doorway-block detection accuracy (`%`) numbers for your slides.

### Test B — Portable 1:10 Tabletop "Glowing Floor" Rig *(Optional Day 3 Wow-Factor for Demo Day)*
- **Setup:** Build a small open-top foamcore elevator box (`32 cm × 28 cm`) placed **directly on top of an iPad/tablet laid flat as the cabin floor**, with a small gooseneck phone/webcam clamped overhead looking down.
- **Tracking:** Stick tiny printed **ArUco markers** (OpenCV built-in, `<8 ms`, immune to bad venue lighting) on top of 5–6 small figurines/blocks (people, luggage, wheelchair).
- **Live Magic:** A judge physically moves figurines inside the mini box → the overhead camera detects them live → the **iPad floor literally lights up with glowing yellow `#FAF089` stand rings & a clear entry corridor right beneath the figurines**, while the 3D Digital Twin mirrors every move on the big screen!

---

## 4. What the Interactive 3D Demo Should Let Users Do

Design the web app as a single clean full-screen cockpit with three views:

1. **Left Control Panel — Anonymous Lobby & Scenario Controls:**
   - **3-Icon Anonymous Hall Pad** (no login, no identity): `Everyday Comfort` · `Bulky Luggage / Model` · `Wheelchair Access`.
   - **Live Lobby E-Ink Strip**: Shows `CLEAR ACCESS` / `MAKING ROOM (6s)` / `FULL — NEXT CAR`.
   - **Crowd Presets**: *40% Full Door-Hogs*, *Peak Class Rush*, *Wheelchair + Luggage*, or *Custom Drag-and-Drop*.
   - **Realism Slider — Passenger Compliance Rate (`50% – 100%`, default `75%`)**: Proves the algorithm still works even when 1 in 4 riders stares at their phone and ignores the floor cue!
2. **Center Canvas — Interactive 3D Elevator Cabin (Three.js):**
   - **Camera Toggle**: `3/4 Cutaway View` · `Ceiling ToF Depth View` · `Lobby Entry View`.
   - **Direct Manipulation**: Users can click inside the cabin to add/drag passengers or luggage blocks and immediately trigger a hall request.
   - **5–8s Pre-Arrival Animation**: Soft `#FAF089` yellow stand rings + dotted step arrows + clear doorway corridor illuminate on the floor → compliant 3D riders smoothly take a small `30–50 cm` step → doors slide open → waiting rider boards smoothly.
   - **Input Mode Switch**: `3D Simulation Mode` ↔ `Live Camera Feed Mode` (plus `Recorded Real-Camera Replay` as a Demo Day safety net).
3. **Right / Bottom Drawer — Live A/B Backtest Metrics:**
   - Instant side-by-side comparison of **Baseline (No Guidance)** vs. **Space Matters (AI-Guided)** across 300–500 simulated/replayed stops:
     - **Everyday riders:** Extra personal spacing gained (`cm²` / min clearance)
     - **Bulky luggage & models:** Blocked-to-clear doorway conversion rate (`%`)
     - **Wheelchairs:** First-car boarding fit rate (`%`) & unobstructed door-to-panel route (`%`)

---

## 5. The 4-Day Sprint Plan (Parallel Team Tracks)

Divide the team into three parallel tracks so nobody blocks anyone else:
- **Track A (Frontend & 3D):** Interactive Three.js cabin, Lobby Hall Pad UI, metrics dashboard.
- **Track B (CV & Spatial Brain):** Spatial occupancy grid, `<50 ms` shift solver, OpenCV + YOLO camera pipeline, backtest engine.
- **Track C (Testing, UX & Story):** Floor-tape & tabletop rig setup, real video dataset collection, campus user testing, final pitch metrics.

### Day 1 — Foundation, Solver & 3D Cabin Skeleton
- **Track B (Solver & Schema):**
  - Initialize GitHub monorepo (`/web`, `/cv`, `/backtest`).
  - Lock one clean WebSocket JSON contract (`{ riders: [{id, x, y, type}], request: "wheelchair"|"luggage"|"comfort"|null, rings: [...], clear_corridor: [...], status: "clear"|"shifting"|"full", latency_ms }`).
  - Implement the `16 × 14` (`10 cm/cell`) occupancy grid, continuous corridor BFS width check (`55 / 75 / 85 cm`), and Hungarian `≤50 cm` shift optimizer in Python (`solver.py`) + unit tests.
- **Track A (3D Cabin):**
  - Scaffold `Vite + React + TypeScript + React Three Fiber`.
  - Build the minimalist `1.6 m × 1.4 m` 3D cabin (brushed steel walls, sliding doors, button panel, simple stylized passenger/luggage/wheelchair meshes) and animated glowing `#FAF089` floor rings + doorway corridor shader.
- **Track C (Test Scenarios & UX Specs):**
  - Design the 3-icon Anonymous Hall Pad icons and Lobby E-Ink Strip layout; draft the 6 core crowd test cases (anchored to the Vienna `≤40%` full skipped-ride study).
- **End-of-Day-1 Milestone:** Click a test button in Chrome → 3D riders step 30–50 cm into glowing yellow floor rings and clear the doorway before doors open.

### Day 2 — Real Overhead Camera Testing & Privacy Pipeline
- **Track C + Track B (Physical Floor-Tape Test):**
  - Tape the `1.6 m × 1.4 m` mock elevator on a studio/dorm floor and mount an overhead/high-angle smartphone webcam.
  - Build `calibrate.py` (click 4 corners → metric homography transform) + run `YOLOv8n` person/suitcase detection + anonymized depth/silhouette visualization (zero RGB faces stored).
  - Record 10–15 short test clips covering everyday crowds, luggage, and wheelchair-proxy boarding; measure real detection accuracy and latency (`ms`).
- **Track A (Interactive Controls + Mirror Solver):**
  - Port `solver.py` logic to lightweight TypeScript (`solver.ts`) so the 3D simulator runs standalone at 60 FPS with zero backend dependency.
  - Connect WebSocket client (`ws://localhost:8000/stream`) so toggling `Live Camera Mode` immediately drives the 3D cabin from real camera detections!
- **End-of-Day-2 Milestone:** A teammate walks into the taped floor zone with a suitcase → the laptop live-maps their footprint onto the 3D cabin in `<50 ms` with anonymized depth view and illuminates shift rings.

### Day 3 — User Sandbox, Backtest Validation & Tabletop Rig
- **Track A (Full User-Interactive Demo):**
  - Finish the Anonymous 3-Icon Hall Pad, Lobby E-Ink Strip, click-to-place/drag passengers in 3D, **Compliance Rate slider (`50–100%`)**, and side-by-side **Baseline vs. Guided** mode toggle.
- **Track B (Offline Backtest Benchmark):**
  - Run `500` randomized + real-camera-seeded boarding scenarios comparing **Baseline (Door-Clustering)** vs. **Space Matters Guided (at 75% compliance)** across all 3 rider groups.
  - Export clean summary JSON & Recharts visuals straight into the web dashboard and slides.
- **Track C (Optional Tabletop Glowing-Floor Rig + Video Fallback):**
  - Assemble the foamcore mini-lift box over an iPad floor with ArUco-tagged figurines (takes ~2 hours, huge pitch differentiator!), and save 2 clean recorded camera-test clips inside the app for instant replay if live lighting acts up.
- **End-of-Day-3 Milestone:** Feature-complete interactive 3D web demo + live camera bridge + verified backtest metrics for all 3 user groups.

### Day 4 — Campus User Testing, Polish & Demo Hardening
- **Track C (Rapid User Validation):**
  - Put the interactive 3D demo (and/or tabletop rig) in front of 8–10 HKUST(GZ) students outside a busy elevator bank.
  - Test two concrete hypotheses: (1) Can users understand the 3-icon anonymous hall pad in `<5 seconds` without instructions? (2) Do inside riders prefer quiet floor-light rings over voice announcements? Log quick stats/quotes!
- **Track A + Track B (Bug Bash & Demo Fail-Safes):**
  - Lock a **1-click "Demo Reset"** button and keyboard shortcuts (`1/2/3` for scenarios, `Space` to trigger pre-arrival guidance, `C` to switch Sim ↔ Camera).
  - Verify everything works **100% offline** (local bundled fonts/models, zero external API dependency during pitch!).
  - Capture a clean 20-second screen recording backup GIF/MP4 in case of projector glitches.
- **End-of-Day-4 Milestone:** Rehearsed 90-second hands-on demo ready for judges.

---

## 6. Recommended 90-Second Live Demo Script

1. **0:00–0:15 — The Problem (Baseline 3D):** Show a 40%-full 3D elevator where 4 riders cluster near the doors. A wheelchair arrives — blocked, forced to skip the lift even though the back half is empty.
2. **0:15–0:40 — Let the Judge Try It (Interactive 3D):** Hand the mouse/iPad to a judge. They tap the **Anonymous Wheelchair Icon** on the Hall Pad → soft yellow rings appear 5–8s before arrival → inside riders shift 40 cm → Lobby strip flips to `CLEAR ACCESS` → wheelchair boards effortlessly.
3. **0:40–1:10 — Prove It's Real (Live Camera Toggle):** Switch to **Live Camera Mode** (using the tabletop rig or live overhead webcam + anonymized depth mask). Move a figurine/person — show the exact same `<50 ms` solver dynamically re-routing floor cues with **zero RGB faces captured**.
4. **1:10–1:30 — Backtest Proof & Zero-Touch Advantage:** Flash the live Backtest Panel (500 trials at 75% compliance) showing gains across all 3 rider groups — proving a `0 → 1` closed-loop retrofit with zero elevator safety-PLC wiring.

---

## 7. Key Risks & Practical Guardrails

| Risk | Simple 4-Day Guardrail |
| :--- | :--- |
| **Angled webcam distorts floor coordinates** | Use a 4-corner `cv2.getPerspectiveTransform` homography calibrated to the taped floor box; detect **feet/base contact points** (bottom-center of YOLO bounding boxes), not heads! |
| **Harsh venue lighting breaks live CV during pitch** | Use **ArUco markers** on the tabletop rig (nearly lighting-proof) AND keep a **Recorded Real-Camera Replay** toggle built right into the app. |
| **Scope creep in 3D character art** | Use clean minimalist geometric capsule/architectural avatars (looks intentionally Swiss/Neo-Brutalist and stays ultra-fast to animate!). |
| **"What if people ignore the lights?"** | Include the live **Compliance Rate slider (e.g., 75%)** right in the demo — showing the system still clears paths even when some riders don't move. |
