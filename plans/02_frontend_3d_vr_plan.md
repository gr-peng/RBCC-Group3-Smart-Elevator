# Plan 02 — Interactive 3D Elevator Game, Smartphone VR & Multi-Device Operator Dashboard

**Project:** Space Matters — Smart Elevator Space Allocation (RBCC Group 3)  
**Scope:** Browser-based interactive 3D elevator game (Desktop/Laptop), mobile-first Smartphone Web App with Phone VR headset & Bluetooth VR controller support (`/vr`), **multi-device live session sync + Backdoor Operator Dashboard (`/admin`)**, and clean **backend integration edges** with standalone sample data & browser-native spatial solver.  
**Companion Plans:**
- [01_backend_ai_plan.md](./01_backend_ai_plan.md) — Backend, CV, Spatial Solver & LLM Architecture
- [03_integration_connection_plan.md](./03_integration_connection_plan.md) — 3D/VR ↔ Backend AI Integration & Networking

---

## 1. Visual Direction, 3D Modeling Strategy & Three.js Asset Pipeline

Keep the 3D world intentionally matched to your Neo-Brutalist Swiss deck palette (`#F2F1EC` warm concrete/off-white lobby, matte brushed steel & dark slate `#161616` elevator floor, pure `#000000` fixtures, and luminous **`#FAF089` butter-yellow floor projection cues**).

Why this aesthetic wins twice:
1. **Looks like an industrial design showcase** (architectural maquette clarity — no uncanny-valley realistic human faces!).
2. **Hits locked 60 FPS on smartphones inside VR goggles** because clean geometric architectural meshes + stylized articulated avatars use `<15,000` triangles total with zero expensive real-time shadow maps.

### 1.1 How We Solve 3D Modeling in Three.js (Procedural CAD-First + Optional `.glb` Upgrade Slots)
Instead of blocking the sprint on external Blender modeling or shipping heavy 20 MB `.glb` files over campus Wi-Fi, we use a **Hybrid Two-Tier Three.js Modeling Pipeline** (`three` + `@react-three/fiber` + `@react-three/drei`):

1. **Tier 1 (Active Core) — Parametric Procedural 3D Modeling in Three.js (`1 unit = 1 meter`):**
   - Every architectural element, hardware fixture, avatar, and prop is built parametrically in TypeScript using Three.js geometry primitives (`BoxGeometry`, `CylinderGeometry`, `CapsuleGeometry`, `SphereGeometry`, `TorusGeometry`, `RoundedBoxGeometry`, `TubeGeometry`, `ExtrudeGeometry`, `ShapeGeometry`) paired with procedural `CanvasTexture` PBR maps (brushed steel roughness/bump, micro-grain concrete, live E-Ink & LED matrix displays, Swiss pictograms) and custom GLSL floor-projection shaders.
   - **Millimeter-Exact Solver Alignment:** Because models are generated directly in real metric meters, the `1.60 m × 1.40 m × 2.30 m` cabin, `0.90 m` doorway (`x ∈ [-0.45, +0.45]`), `0.75 m × 1.10 m` wheelchair chassis, button panel height (`0.95–1.45 m`), and eye heights (`1.62 m` standing vs. `1.15 m` wheelchair) match `localSolver.ts` and `Plan 03`'s `cmToThree()` coordinates with **zero scale or pivot mismatch**.
2. **Tier 2 (Optional Drop-In Edge) — `.glb` / `.gltf` Asset Upgrade Slots (`ModelSlot.tsx`):**
   - Every avatar and hero prop renders through a lightweight `ModelSlot` wrapper backed by a manifest (`src/scene/models/assetManifest.ts`).
   - If the team later exports custom models from **Blender**, **Tripo3D/Meshy**, or CC0 libraries into `web/public/models/*.glb`, toggling an entry in the manifest loads it via `useGLTF` (with automatic bounding-box metric scaling, `y = 0` floor-pivot grounding, and Draco support) while seamlessly falling back to the procedural Three.js model whenever no `.glb` is present.

### 1.2 Component-by-Component 3D Modeling Specification

| 3D Asset Group | Module (`src/scene/models/`) | Exact Procedural Geometry & Materials | Detail & Animation Notes |
| :--- | :--- | :--- | :--- |
| **Elevator Cabin (`1.60 × 1.40 × 2.30 m`)** | `CabinArchitecture.tsx` | Brushed anodized steel panels (`metalness: 0.65`, `roughness: 0.35`, procedural horizontal grain `CanvasTexture`), `#161616` slate floor with `10 cm` `16 × 14` grid seams, black tubular steel handrail (`CylinderGeometry` + brackets at `y = 0.90 m`), recessed light cove ceiling, rear upper mirror strip (`roughness: 0.12`), bi-parting sliding doors (`0.90 m` clear opening), and centered **Ceiling ToF Sensor Puck**. | Front/ceiling walls automatically switch to translucent architectural wireframe/glass in `3/4 Cutaway` and `Overhead ToF` views so the audience sees inside unobstructed. |
| **Multi-Floor Lobby (`Z > +0.70 m`)** | `LobbyArchitecture.tsx` | Warm `#F2F1EC` procedural concrete floor & walls, dark steel hoistway portal frame, bench/column accents, live stenciled Swiss **Floor Supergraphic** (`01`–`12`) and overhead LED direction transom via dynamic `CanvasTexture`. | Updates floor number and direction chevron (`▼`/`▲`) dynamically at every stop (`F12 → F1`). |
| **Interactive Hardware Fixtures** | `HardwareFixtures.tsx` | **Lobby Hall Call Button** (`RoundedBoxGeometry` + `#FAF089` halo), **Anonymous 3-Icon Hall Pad** (angled black capacitive console with 3 raised backlit pictogram tiles), **Lobby E-Ink Strip** (matte zero-glare dynamic `CanvasTexture`), and **Interior COP (`F1–F12`, `Open`, `Close`)** at wheelchair-reachable height on the right front wall. | All interactive controls support desktop mouse raycast, keyboard `E`, Bluetooth VR trigger, touch tap, and `1.2 s` VR Gaze Dwell. |
| **Everyday Commuter Avatar (`r = 25 cm`)** | `AvatarModels.tsx` | Multi-part articulated architectural silhouette (bevelled torso, shoulder yoke, minimalist sphere head with directional gaze visor notch, swinging arms & legs, optional `RoundedBoxGeometry` backpack, muted Swiss garment tones). | Smooth idle breathing, walking stride bob, yaw turn toward movement, and a distinct **phone-staring head-down pose** (holding a subtle glowing phone tile) for non-compliant stubborn NPCs! |
| **Luggage & Fragile Architecture Model (`45 × 35 cm`)** | `PropModels.tsx` | **28" Hardshell Suitcase** (ribbed `RoundedBoxGeometry`, corner bumpers, dual telescopic chrome tubes, 4 caster wheels) AND **Fragile HKUST(GZ) Architectural Scale Model** (foamcore base tray with geometric white/balsa mini-towers, angled roofs, scale trees, and clear acrylic guard frame). | Visibly carried beside/in front of the rider; triggers the VLM `"Fragile Architectural Model (+20 cm)"` clearance tag. |
| **Wheelchair & Seated Rider (`75 × 110 cm`)** | `WheelchairModel.tsx` | Two spoked rear drive wheels (`TorusGeometry` tires + push rims + spokes), front swivel casters, matte-black tubular frame, seat/backrest cushions, armrests, footrests, rear handles, and seated rider rig (`1.15 m` eye height). | Unmistakable silhouette across First-Person, 3/4 Cutaway, and Overhead ToF views; wheels rotate smoothly with travel speed. |
| **Glowing `#FAF089` Floor Cues & Corridor** | `FloorProjection.tsx` | Custom GLSL `ShaderMaterial` + procedural `ShapeGeometry` (`y = 0.005 m`, `depthWrite: false`): concentric pulsing stand rings, rotating segmented `YOUR SPOT` halo + floor decal, animated scrolling step-shift chevrons (`30–50 cm`), and continuous clear entry lane wash. | Color-shifts cleanly between `CLEAR` (`#FAF089`), `SHIFTING` (pulsing warm amber), and `FULL` (caution hashed border). |

### 1.3 Lighting, Materials & 60 FPS WebGL Performance Budget
- **Zero-Network Studio Reflections:** Uses `@react-three/drei`'s `<Environment>` with procedural `<Lightformer>` strips (zero external `.hdr` fetches — works 100% offline!) plus balanced `hemisphereLight`, directional key light, and warm cabin ceiling light so brushed steel reads crisply.
- **Zero Shadow-Map Overhead in VR:** Every avatar, suitcase, and wheelchair renders a grounded soft radial-gradient **contact shadow decal** (`CircleGeometry` + `CanvasTexture`) instead of expensive real-time PCF shadow maps.
- **Strict Mobile Budget:** Total active scene stays between **`8,000 – 13,500` triangles** and **`<40` draw calls** via memoized shared geometries/materials, instanced buttons/louvers, proper `CanvasTexture` caching/disposal, and `dpr={[1, 1.5]}` clamping on mobile/VR.

---

## 2. Part 1 — Interactive 3D Elevator Game (Core Gameplay & Scenarios)

Instead of a passive animation, users **play inside a realistic multi-floor building** and experience the entire Space Matters closed loop from lobby request to multi-stop ride.

### 2.1 Random Spawn & Realistic Top-Down Building Flow
Every time a user clicks **"New Run"** (or scans in on Mobile VR):
1. **Top-Half Random Floor Spawn:** The player spawns in an elevator lobby on a **random upper floor (`Floor 8 – Floor 12` of a 12-story campus/office building)** heading **DOWN** toward `Floor 1 (Lobby)`. Starting near the top ensures realistic multi-stop pickups along the descent!
2. **Random Player Persona Roll (or Manual Pick):** Player randomly spawns as:
   - **Everyday Commuter** (60% chance) — values personal space,
   - **Student with Bulky Suitcase / Architecture Model** (25% chance) — visible 3D suitcase or foamcore model carried beside the player,
   - **Wheelchair Rider** (15% chance) — seated lower eye height (`1.15 m` vs `1.65 m` standing!), wider `75 × 110 cm` chassis, needs button-panel access!
3. **Random Lobby Companions:** `0 – 3` NPCs spawn waiting alongside the player in the starting lobby (some with backpacks/suitcases).
4. **Random Arriving Elevator State (6 Realistic Scenarios):**

| Scenario | Trigger Weight | What Happens When the Lift Approaches | What the Player Sees & Experiences |
| :--- | :--- | :--- | :--- |
| **1. Empty / Light Car** | 15% | `0–1` NPC inside | Instant `CLEAR ACCESS`; player assigned a comfortable rear/side `#FAF089` ring with max personal spacing. |
| **2. Vienna 40%-Full Door-Hog Trap** | 25% | `3–4` NPCs clustered right in front of doors; back half empty | **Signature Space Matters moment!** 5–8s before arrival, Lobby E-Ink shows `MAKING ROOM (6s)`. Yellow rings pulse in the back; NPCs step `35–45 cm` inward, opening a glowing clear lane right before doors slide open! |
| **3. Mid-Ride Wheelchair Pickup** | 20% | Player is ALREADY riding down; Floor `F5` requests wheelchair room | 6s before `F5`, floor rings shift gently beneath the player's feet (`STEP 40 CM BACK-LEFT`). Player steps into their new yellow ring → doorway-to-panel corridor turns clear → wheelchair boards smoothly! |
| **4. Bulky Luggage / Fragile Model** | 20% | Player or lobby NPC carries a large suitcase / architecture model | VLM/Solver reserves a `75 cm` wide entry lane + protective corner pocket (`YOUR SPOT`) so bags never block the door sensor. |
| **5. Partial Compliance Stress Test** | 10% | 1 stubborn NPC stares at phone & refuses to move | Solver dynamically re-routes around the non-compliant rider in `<50 ms`, reassigning compliant riders & the player to a valid alternate spot! |
| **6. Truly Full Car (Wait Next)** | 10% | `6–7` NPCs densely packed, zero valid corridor | Lobby E-Ink Strip immediately flashes `FULL — NEXT CAR (12s)` *before* doors open awkwardly — player waits briefly and boards the next arriving lift. |

### 2.2 Step-by-Step Interactive Player Loop

```mermaid
stateDiagram-v2
    [*] --> LobbySpawn: Spawn on Random Floor (F8-F12) + Random Companions
    LobbySpawn --> CallLift: Press Hall Call Button / Anonymous 3-Icon Pad
    CallLift --> PreArrival: Lift Approaches (5-8s Countdown) & E-Ink Strip Updates
    PreArrival --> WaitNextCar: Status == FULL
    WaitNextCar --> PreArrival: Next Car Approaches
    PreArrival --> DoorsOpen: Status == CLEAR (Yellow Floor Rings + YOUR SPOT Lit)
    DoorsOpen --> Boarding: Player Walks/Moves Into Assigned Ring & Presses Floor Button
    Boarding --> RidingDown: Doors Close & Lift Descends Floor-by-Floor
    RidingDown --> MidRideEvent: Random Pickup at Lower Floor (F7..F2)
    MidRideEvent --> RidingDown: Player & NPCs Shift <=50cm Into New Rings -> New Riders Board
    RidingDown --> ArrivedLobby: Reach Floor 1 (Destination)
    ArrivedLobby --> DebriefScorecard: View Space Score + LLM Debrief + Baseline Comparison
    DebriefScorecard --> LobbySpawn: Play Again (New Random Floor & Crowd)
```

### 2.3 Interactive Controls & Inspection Views (Desktop / Laptop)
- **Playable First-Person Controls:** `WASD` / Arrow keys to walk + Mouse drag (or Pointer Lock) to look + Click / `E` to press **Hall Call Button**, **Anonymous 3-Icon Pad**, and **3D Interior Floor Buttons** (`F1–F12`, `Open`, `Close`).
- **One-Click "Snap to Assigned Ring" (`Space`):** Smoothly glides the player to their glowing `YOUR SPOT` ring (super handy when letting busy judges try it fast!).
- **Camera Mode Switcher (Top-Right Pill):**
  1. **`First-Person Game`** — immersive rider view (default for playing).
  2. **`3/4 Cutaway View`** — architectural cutaway of the shaft + cabin + lobby so an audience on a projector sees *both* inside and outside simultaneously!
  3. **`Ceiling ToF / Live CV View`** — top-down orthographic view overlaying the exact `16 × 14` occupancy grid, doorway corridor width (`cm`), and optional anonymized real-camera blob feed!
- **Toggleable Baseline vs. Guided Mode:** Flip **`Guidance: ON / OFF`** to immediately feel the difference when NPCs stay glued to the doorway in an unguided lift.

---

## 3. Part 2 — Smartphone Web App & Phone VR Controller Mode (`/vr`)

Your second requirement is huge for Demo Day engagement: **a web app anyone can open on their smartphone, drop into a phone VR headset, and play with a Bluetooth VR controller!**

### 3.1 Cross-Platform Mobile VR Strategy (Solving the iPhone Safari Trap!)

> [!IMPORTANT]
> **Critical Hardware Reality:** Android Chrome supports **WebXR (`immersive-vr`)**, whereas **iOS Safari does NOT natively support WebXR**. If you only code `@react-three/xr`, every iPhone judge at your booth gets a broken screen.

**Solution — Unified Dual-Engine Mobile VR (`/vr`):**
1. **Engine A — Native WebXR (`@react-three/xr`):** Automatically used on Android Chrome / Meta Quest / Pico browsers when `navigator.xr.isSessionSupported('immersive-vr')` returns `true`.
2. **Engine B — Universal Cardboard Stereoscopic Mode (`Three.js StereoEffect` + `DeviceOrientationEvent`):** Works on **iOS Safari AND Android Chrome** inside any ¥30–¥80 smartphone VR goggles (Shinecon, BoboVR, Google Cardboard)!
   - Renders crisp left-eye / right-eye stereo viewports side-by-side with configurable IPD (`64 mm` default).
   - Requests iOS 13+ gyroscope permission cleanly via a single bold yellow **`ENTER PHONE VR`** button tap (required by Apple WebKit security rules).
   - Requests `Screen Wake Lock` + Fullscreen + Landscape orientation lock.

### 3.2 Three-Layer VR Controller & Fallback Input System

Mobile VR Bluetooth controllers vary wildly in button mappings (generic ¥25 mini joysticks, Xbox/PS controllers, Cardboard magnet/touch button). Handle all of them seamlessly:

| Input Tier | Hardware | Exact Controls Inside the Lift |
| :--- | :--- | :--- |
| **Tier 1 — Bluetooth VR Controller (Primary)** | Any Bluetooth mini VR controller or gamepad (`navigator.getGamepads()`) | **Thumbstick:** Smooth forward/back/strafe locomotion (`1.2 m/s`) relative to head look direction + optional `30°` snap-turn.<br>**Trigger / Button A:** Click whatever the center reticle aims at (Hall Pad icon, Lift Call button, `F1–F12` floor buttons, or teleport-step into your glowing `#FAF089` floor ring!).<br>**Button B:** Toggle `Guidance ON/OFF` or reset floor. |
| **Tier 2 — Hands-Free Gaze Dwell (Zero-Controller Fail-Safe!)** | Phone headset alone (if Bluetooth unpairs at Demo Day!) | A subtle center dot reticle turns into an animated `#FAF089` ring whenever you look at an interactive button, Hall Pad icon, or your assigned floor ring. Holding gaze for **`1.2 seconds`** triggers the press/walk-to-spot automatically! |
| **Tier 3 — Smartphone Touch Mode (No Headset)** | Plain phone screen (QR code scan by audience!) | Bottom-left virtual thumbstick + drag-screen to look + direct tap on Hall Pad / floor buttons / assigned yellow ring. |

### 3.3 Mobile VR Comfort & 60 FPS Guardrails
- **Eye Height Realism:** Standing rider `y = 1.62 m`; Wheelchair persona `y = 1.15 m` (viscerally teaches judges what doorway-blocking feels like from wheelchair eye level!).
- **Anti-Motion-Sickness Design:**
  - Keep elevator floor acceleration subtle (smooth ease-in/out + soft audio hum + animated floor-number display above doors — zero violent vertical camera jolts!).
  - Render crisp subtle floor grid seams as a stable spatial horizon reference.
  - Lock pixel ratio on mobile VR (`dpr={[1, 1.5]}`), disable real-time PCF shadows in `/vr` (use pre-baked ambient occlusion gradients + emissive floor ring shaders), and keep draw calls `<40`.

---

## 4. Part 3 — Multi-Device Support & Backdoor Operator Dashboard (`/admin`)

To support Demo Day booths, classroom user testing, and simultaneous multi-player playtesting across laptops, tablets, and smartphone VR headsets, the frontend includes a **real-time multi-device fleet layer** and a hidden **Backdoor Operator Dashboard (`/admin`)**.

### 4.1 Zero-Backend Multi-Device Sync Architecture (With Clean Backend Edge)
- **Built-in Vite WebSocket Relay (`vite-plugin-relay.ts` at `/ws/relay`):** Runs directly inside the Vite dev/preview server on the same port (`5173`), so any smartphone, tablet, or laptop on the same LAN or behind one `cloudflared` HTTPS tunnel connects automatically with zero CORS issues and zero Python backend required.
- **Same-Browser Multi-Tab Fallback (`BroadcastChannel`):** Opening multiple tabs (`/` or `/vr`) alongside `/admin` on a single computer still syncs in real time even when served statically without a relay server.
- **Clean Backend Integration Edge (`SessionSyncAdapter`):** All sync events (`device_hello`, `device_telemetry`, `device_preview`, `admin_command`, `fleet_snapshot`) use a strict TypeScript contract in `src/types/fleet.ts` that can point directly at FastAPI `/ws/relay` later with a one-line transport swap.

### 4.2 Seeing Every Player's Gameplay & Live POV ("What They're Seeing")
Every connected player (`/`, `/vr`) automatically registers with a unique `deviceId`, friendly label (e.g. `VR-01`, `DESK-02`), mode (`desktop-3d` / `mobile-touch` / `mobile-vr-stereo` / `mobile-webxr`), and streams two lightweight visual layers:
1. **Live Grid Wall — Dual Preview Modes per Device Card:**
   - **Live Screen POV Stream (`1–2 FPS`, `320×180` compressed JPEG, active only when an operator has `/admin` open):** Captures each player's actual WebGL viewport so operators see literally what is on every participant's screen without hurting their 60 FPS gameplay.
   - **Real-Time 2D Cabin Floorplan Radar (`5–10 Hz`):** Renders each device's live `16 × 14` cabin state — player dot + directional FOV look cone, NPCs, bulky props, `#FAF089` stand rings, clear entry corridor, and doorway clearance.
2. **Full-Screen 60 FPS Synchronized 3D Spectator Mirror (Click "Inspect POV"):**
   - Opens an interactive 3D inspector inside `/admin` driven by the selected player's live coordinates, head look (`yaw_rad`, `pitch_rad`), eye height, doors, NPCs, and floor rings — letting operators toggle seamlessly between the player's **exact First-Person POV**, **3/4 Architectural Cutaway**, and **Overhead ToF Grid** at 60 FPS.

### 4.3 Remote Fleet Management & Live Orchestration
From `/admin` (accessible via `/admin` route or subtle `Shift+Alt+A` shortcut with optional Demo Day PIN lock), operators can control **any individual player** or **broadcast to all connected devices**:
- **Scenario & Persona Push:** Force any of the 6 scenarios (*Empty*, *Vienna Door-Hog*, *Mid-Ride Wheelchair*, *Bulky Luggage/Model*, *Partial Compliance*, *Truly Full*), starting floor (`F8–F12`), persona (`Commuter` / `Luggage` / `Wheelchair`), or trigger a remote `"New Run"` reset (ideal when judges are already wearing Phone VR goggles).
- **Live Guidance & Compliance Overrides:** Toggle `Guidance: ON / OFF` or slide `Compliance Rate (50%–100%)` mid-run so players feel the instant contrast between unguided door-hugging and Space Matters guidance.
- **Real-Time Event / Obstacle Injection:** Trigger a mid-ride wheelchair pickup, inject a fragile architecture model, or drop a stubborn phone-staring NPC into an active cabin.
- **Session Management & Operator Messaging:** Rename devices (e.g., `"Judge #1 Headset"`), pause/resume runs, switch camera views remotely, send non-intrusive HUD hints/toasts, display a **1-Click QR Join Modal** for instant mobile onboarding, and **export fleet telemetry logs (JSON/CSV)** for user-testing metrics.
- **Built-In Simulated Fleet Testing (`+ Spawn Sim Player` / `Launch 4-Device Demo Fleet`):** Lets you test the entire multi-device wall, live 3D POV spectator, and remote management commands immediately on a single laptop before connecting physical phones.

---

## 5. Standalone Frontend Edges & Sample Data (Pre-Backend Integration)

Because the frontend is built and tested **before** integrating the Python FastAPI/YOLO/LLM backend (`Plan 01` & `Plan 03`), every backend touchpoint is isolated behind typed adapter boundaries and backed by realistic sample data & browser-native logic:

| Integration Edge | Contract / Interface | Active Standalone Implementation (Testable Now) | Future Backend Drop-In (`Plan 01` / `Plan 03`) |
| :--- | :--- | :--- | :--- |
| **Coordinate & Schema Contract** | `src/types/contract.ts` (`cmToThree`, `threeToCm`, `GuidanceFrame`, `HallRequestEvent`, etc.) | Exact 1:1 mirror of `03_integration_connection_plan.md` | Directly matches `backend/schemas.py` |
| **Real-Time Solver & Guidance Loop** | `BackendAdapter` (`src/services/backend/BackendAdapter.ts`) | `MockBackendAdapter` running browser-native `localSolver.ts` (`16×14` grid, BFS doorway clearance, `≤50 cm` Hungarian assignment) | Swap/enable `LiveWebSocketAdapter` pointing to `/ws/session/{id}` (auto-falls back to `localSolver.ts` on disconnect) |
| **LLM Scenario Director, VLM Triage & Debrief** | `AiServiceEdge` (`fetchScenario`, `triageObject`, `fetchDebrief`) | `mockAiService.ts` with rich sample campus stories, VLM object buffer tags (e.g., `"Fragile Architectural Model" +20 cm`), and telemetry-driven coaching summaries | Wire to `POST /api/ai/scenario`, `/api/ai/triage-object`, `/api/ai/debrief` |
| **Live Overhead CV / Privacy Blob Feed** | `InputMode` (`sim` / `cv_replay` / `cv_fullscale` / `cv_tabletop` / `hybrid`) + `privacy_blob_grid` | Synthetic `16×14` Gaussian depth/blob heatmap + pre-authored sample `cv_replay` movement tracks (`mockCvReplay.ts`) | Stream real YOLO/ArUco tracks & `privacy_blob_grid` from FastAPI |
| **500-Trial Backtest Charts** | `public/data/backtest_results.json` | Sample placeholder dataset (`is_sample: true`) across 50%/75%/90% compliance for Everyday, Luggage, and Wheelchair metrics | Overwritten directly by `backend/backtest/run_benchmark.py` |
| **Multi-Device Fleet Relay** | `SessionSyncAdapter` (`src/services/sync/`) | Vite `/ws/relay` plugin + `BroadcastChannel` fallback | Optionally point to FastAPI `/ws/relay` |

---

## 6. Complete Frontend Tech Stack & Directory Structure

| Library | Purpose |
| :--- | :--- |
| **Vite + React 18 + TypeScript + React Router** | Instant HMR, clean routing for `/` (Desktop 3D), `/vr` (Phone VR/Touch), and `/admin` (Backdoor Operator Dashboard). |
| **`three` + `@react-three/fiber` + `@react-three/drei`** | Declarative 3D scene graph, stylized architectural avatars, smooth spring/lerp movement, camera switcher, and live 3D POV spectator mirror. |
| **`@react-three/xr` + Custom `StereoEffect` Hook** | Native WebXR (Android/Quest) + Universal iOS/Android Cardboard stereo split-screen + gyroscope camera rig. |
| **Zustand** | Ultra-fast mutable store syncing 3D positions, solver frames, floor states, VR controller inputs, and multi-device fleet telemetry without React re-render lag. |
| **Tailwind CSS + Recharts + `lucide-react` + `qrcode.react`** | Neo-Brutalist Swiss HUD overlays, Lobby E-Ink Strip, Backtest charts, and instant QR Join cards. |
| **`ws` (Vite Server Relay Plugin) + `BroadcastChannel`** | Zero-backend multi-device LAN/tunnel WebSocket relay + same-browser multi-tab fallback. |
| **Local `localSolver.ts` + Mock AI/CV Edges** | 100% browser-native `16×14` solver, sample scenarios/debriefs, and synthetic ToF replay feeds so the entire app is immediately playable and fail-safe offline. |

```text
RBCC-Group3-Smart-Elevator/
└── web/
    ├── vite.config.ts                       # Proxy stubs (/api, /ws/session) + built-in /ws/relay plugin
    ├── vite-plugin-relay.ts                 # Lightweight in-memory WebSocket relay for multi-device fleet sync
    ├── public/
    │   └── data/backtest_results.json       # Sample 500-trial benchmark dataset (flagged is_sample: true)
    └── src/
        ├── types/
        │   ├── contract.ts                  # Shared Plan 03 JSON/TS contract + cmToThree / threeToCm
        │   └── fleet.ts                     # Multi-device telemetry, POV snapshot & admin command schemas
        ├── services/
        │   ├── backend/
        │   │   ├── BackendAdapter.ts        # Clean edge interface for real backend plug-in
        │   │   ├── mockBackendAdapter.ts    # Active standalone adapter (localSolver + mock AI + synthetic ToF)
        │   │   ├── liveWebSocketAdapter.ts  # Ready-to-wire FastAPI WS/REST edge stub with auto-failover
        │   │   ├── mockAiService.ts         # Sample scenarios, VLM triage tags & telemetry debrief generator
        │   │   └── mockCvReplay.ts          # Sample recorded camera tracks & synthetic 16x14 privacy blob grid
        │   └── sync/
        │       ├── SessionSyncAdapter.ts    # Clean multi-device sync interface
        │       └── localRelayAdapter.ts     # Vite /ws/relay client + BroadcastChannel multi-tab fallback
        ├── store/
        │   ├── useGameStore.ts              # Floor state, player persona, NPCs, scenario seed, score telemetry
        │   ├── useNetworkStore.ts           # Adapter mode (LOCAL ENGINE / LIVE AI stub), CV mode, latency
        │   └── useFleetStore.ts             # Connected devices, POV previews, simulated bots, event log
        ├── engine/
        │   ├── localSolver.ts               # Browser-native 16x14 grid, BFS doorway clearance & <=50cm Hungarian solver
        │   ├── scenarioGenerator.ts         # Random top-floor spawn (F8-F12), 6 weighted scenarios & mid-ride stops
        │   ├── npcSteering.ts               # Smooth 30-50cm step-shift, boarding/alighting & collision avoidance
        │   └── soundEngine.ts               # Subtle Web Audio synthesized chimes, door slide & spot confirm cues
        ├── scene/
        │   ├── textures/
        │   │   └── proceduralTextures.ts    # Cached CanvasTextures (brushed steel, concrete, E-Ink, LED, icons)
        │   ├── models/
        │   │   ├── assetManifest.ts         # Optional .glb/.gltf upgrade slots (useGLTF + auto-scale fallback)
        │   │   ├── ModelSlot.tsx            # Renders custom .glb if configured, else procedural Three.js model
        │   │   ├── CabinArchitecture.tsx    # 1.6x1.4x2.3m steel cabin, 10cm floor seams, handrail, ToF puck, doors
        │   │   ├── LobbyArchitecture.tsx    # Concrete lobby hall, portal frame, dynamic floor supergraphic
        │   │   ├── HardwareFixtures.tsx     # Hall Call, Anonymous 3-Icon Pad, E-Ink Strip, interior F1-F12 COP
        │   │   ├── AvatarModels.tsx         # Articulated geometric commuters + phone-staring non-compliant pose
        │   │   ├── PropModels.tsx           # 28" rolling suitcase + fragile HKUST(GZ) architecture scale model
        │   │   └── WheelchairModel.tsx      # Detailed procedural wheelchair + seated rider (1.15m eye height)
        │   ├── ElevatorWorld.tsx            # Assembles building lobby, moving cabin group, lighting & <Environment>
        │   ├── FloorProjection.tsx          # Custom GLSL #FAF089 rings, YOUR SPOT halo, arrows & clear corridor
        │   ├── InteractivePanels.tsx        # Raycast, keyboard E, VR trigger & gaze-dwell interaction bindings
        │   ├── RiderAvatars.tsx             # Driven by live NPC/player state + smooth steering & wheel rotation
        │   └── CameraRig.tsx                # First-Person (WASD/Mouse), 3/4 Cutaway, Overhead ToF + Mobile VR
        ├── vr/
        │   ├── CardboardStereoRig.tsx       # iOS/Android split-screen stereo + DeviceOrientation gyro rig
        │   ├── GamepadController.ts         # Bluetooth VR controller polling & action bindings
        │   └── GazeReticle.tsx              # 1.2s dwell-to-click animated #FAF089 reticle
        ├── ui/
        │   ├── DesktopHUD.tsx               # Camera switcher, guidance/compliance controls, ToF mini-map, QR & edge status
        │   ├── MobileEntryOverlay.tsx       # Big "ENTER PHONE VR" / "TOUCH MODE" launch screen + iOS gyro button
        │   ├── TouchControls.tsx            # On-screen virtual thumbstick & look/interact touch controls
        │   └── DebriefModal.tsx             # Post-ride Space Score, sample AI debrief & Recharts Backtest charts
        ├── admin/
        │   ├── AdminDashboard.tsx           # Backdoor Operator Dashboard (/admin) with KPI header & live device grid
        │   ├── DeviceCard.tsx               # Dual-view card (Live Screen POV thumbnail <-> Live 2D Cabin Radar)
        │   ├── SpectatorModal.tsx           # Synchronized 60 FPS 3D Live POV / Cutaway / ToF Inspector
        │   ├── FleetControlsDrawer.tsx      # Single-device & Broadcast remote overrides, scenario push & chaos injector
        │   ├── FleetSimulator.ts            # Built-in mock multi-device bot runner for solo testing
        │   └── QrJoinModal.tsx              # Printable/scannable QR modal for onboarding phones into `/vr` & `/`
        └── App.tsx                          # Routes: `/` (Desktop 3D Game), `/vr` (Phone VR), `/admin` (Backdoor Dashboard)
```

---

## 7. Frontend Implementation Phases (Standalone + Multi-Device Ready)

### Phase 1 — Project Scaffold, Shared Contracts, Local Spatial Solver & Backend Edges
- Scaffold Vite + React 18 + TypeScript + R3F + Drei + Tailwind + Zustand + Recharts + React Router inside `/web`.
- Implement `src/types/contract.ts` (strict Plan 03 schemas + `cmToThree` / `threeToCm`), `src/types/fleet.ts`, and `vite-plugin-relay.ts` (`/ws/relay`).
- Implement browser-native `localSolver.ts` (`16×14` occupancy grid, BFS continuous corridor clearance for `55 / 75 / 85 cm`, and `≤50 cm` Hungarian min-cost shift optimizer) + unit tests verifying all canonical cases.
- Implement `BackendAdapter` interface, active `mockBackendAdapter.ts` (`mockAiService.ts` + `mockCvReplay.ts`), stubbed `liveWebSocketAdapter.ts` edge, and sample `public/data/backtest_results.json`.

### Phase 2 — Procedural Three.js 3D Models, Glowing Floor Cues & Full Interactive Game Loop (`/`)
- Build procedural PBR textures (`proceduralTextures.ts`: brushed steel, concrete grain, floor supergraphics, dynamic E-Ink/LED canvases, contact shadow decals) and `ModelSlot.tsx` + `assetManifest.ts` for optional future `.glb` drop-ins.
- Build procedural Three.js architectural & character models inside `src/scene/models/`: `CabinArchitecture.tsx` (`1.60 × 1.40 × 2.30 m` cabin, `10 cm` floor seams, handrail, ceiling ToF sensor puck, bi-parting sliding doors), `LobbyArchitecture.tsx`, `HardwareFixtures.tsx`, `AvatarModels.tsx` (including phone-staring non-compliant pose), `PropModels.tsx` (28" suitcase & fragile architecture scale model), and `WheelchairModel.tsx`.
- Build `ElevatorWorld.tsx` (with offline `<Environment>` `<Lightformer>` studio lighting), custom-shader `FloorProjection.tsx` (`#FAF089` rings, pulsing `YOUR SPOT`, scrolling shift chevrons, clear entry corridor), `RiderAvatars.tsx`, and `npcSteering.ts`.
- Wire `InteractivePanels.tsx` (3D Lobby Call Button, Anonymous 3-Icon Hall Pad, live Lobby E-Ink Strip, interior `F1–F12`/`Open`/`Close` panel), `scenarioGenerator.ts` (random `F8–F12` spawn, 6 weighted scenarios, multi-floor descent with mid-ride pickups), `CameraRig.tsx` (`First-Person` WASD/Mouse + `Space` glide + `3/4 Cutaway` + `Overhead ToF`), `DesktopHUD.tsx`, `DebriefModal.tsx`, and subtle Web Audio `soundEngine.ts`.

### Phase 3 — Smartphone Web App, Dual-Engine Phone VR & Three-Layer Controls (`/vr`)
- Build `MobileEntryOverlay.tsx` (iOS 13+ gyroscope permission tap, Wake Lock, Fullscreen Landscape, Stereo VR vs. Touch Mode).
- Build `CardboardStereoRig.tsx` (`StereoEffect` + `DeviceOrientationEvent` + IPD slider) alongside `@react-three/xr` auto-detection.
- Build `GamepadController.ts` (Bluetooth mini VR controller joystick + trigger), `GazeReticle.tsx` (`1.2 s` dwell-to-click), and `TouchControls.tsx` (virtual thumbstick + touch look).

### Phase 4 — Multi-Device Telemetry Sync & Backdoor Operator Dashboard (`/admin`)
- Wire `localRelayAdapter.ts` (Vite `/ws/relay` + `BroadcastChannel` fallback) so all `/` and `/vr` sessions stream live telemetry + throttled on-demand POV preview thumbnails and accept live remote `admin_command` messages.
- Build `/admin` (`AdminDashboard.tsx`, `DeviceCard.tsx` with Screen POV ↔ 2D Cabin Radar toggle, `SpectatorModal.tsx` synchronized 3D Live POV Inspector, `FleetControlsDrawer.tsx` per-device & broadcast controls, `QrJoinModal.tsx`, telemetry JSON/CSV export, and `FleetSimulator.ts` mock bot spawner).

### Phase 5 — Verification, Multi-Device Testing & Polish
- Verify TypeScript build (`tsc --noEmit` + `vite build`) and solver unit tests.
- Interactive end-to-end verification in browser: play through a complete `F10 → F1` descent (all 6 scenarios + Guidance ON/OFF + camera views + Debrief charts), verify `/vr` mobile layout & stereo/gaze/touch controls, and verify `/admin` monitoring multiple live tabs + simulated fleet devices with live POV inspection and remote command overrides.
