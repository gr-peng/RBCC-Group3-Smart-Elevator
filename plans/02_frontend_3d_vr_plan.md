# Plan 02 — Interactive 3D Elevator Game & Smartphone VR Web App (4-Day Sprint)

**Project:** Space Matters — Smart Elevator Space Allocation (RBCC Group 3)  
**Scope:** Browser-based interactive 3D elevator game (Desktop/Laptop) + mobile-first Smartphone Web App with Phone VR headset & Bluetooth VR controller support.  
**Companion Plans:**
- [01_backend_ai_plan.md](./01_backend_ai_plan.md) — Backend, CV, Spatial Solver & LLM Architecture
- [03_integration_connection_plan.md](./03_integration_connection_plan.md) — 3D/VR ↔ Backend AI Integration & Networking

---

## 1. Visual Direction & Architectural Feel

Keep the 3D world intentionally matched to your Neo-Brutalist Swiss deck palette (`#F2F1EC` warm concrete/off-white lobby, matte brushed steel & dark slate `#161616` elevator floor, pure `#000000` fixtures, and luminous **`#FAF089` butter-yellow floor projection cues**).

Why this aesthetic wins twice:
1. **Looks like an industrial design showcase** (architectural clarity — no uncanny-valley realistic human faces!).
2. **Hits locked 60 FPS on smartphones inside VR goggles** because clean geometric architectural meshes + stylized capsule avatars use `<15,000` triangles total with zero expensive real-time shadow maps.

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

## 4. Complete Frontend Tech Stack & Directory Structure

| Library | Purpose |
| :--- | :--- |
| **Vite + React 18 + TypeScript** | Instant HMR, lightweight static bundle, clean modular components. |
| **`three` + `@react-three/fiber` + `@react-three/drei`** | Declarative 3D scene graph, instanced NPCs, smooth spring/lerp movement, camera switcher, HUD HTML overlays. |
| **`@react-three/xr` + Custom `StereoEffect` Hook** | Native WebXR (Android/Quest) + Universal iOS/Android Cardboard stereo split-screen + gyroscope camera rig. |
| **Zustand** | Ultra-fast mutable store syncing 3D positions, WebSocket backend frames, floor states, and VR controller inputs without React re-render lag. |
| **Tailwind CSS + Recharts** | Neo-Brutalist HUD overlays, Lobby E-Ink Strip, and live Baseline-vs-Guided backtest bar charts. |
| **Local `solver.ts` (Mirrored from Python)** | 100% browser-native failover solver so the 3D & Phone VR app never crashes even if backend Wi-Fi drops. |

```text
RBCC-Group3-smart-elevator/
└── web/
    ├── public/
    │   ├── data/backtest_results.json   # Exported 500-trial benchmark charts
    │   └── audio/                       # Soft elevator chime, door slide, quiet step cue
    └── src/
        ├── store/
        │   ├── useGameStore.ts          # Floor state, player persona, NPCs, scenario seed
        │   └── useNetworkStore.ts       # WebSocket connection, CV mode, latency telemetry
        ├── engine/
        │   ├── localSolver.ts           # Lightweight TS mirror of backend Hungarian solver
        │   ├── scenarioGenerator.ts     # Random top-floor spawn & crowd event state machine
        │   └── npcSteering.ts           # Smooth 30-50cm step-shift & collision avoidance
        ├── scene/
        │   ├── ElevatorWorld.tsx        # Building lobby + moving 1.6m x 1.4m cabin + doors
        │   ├── FloorProjection.tsx      # Glowing #FAF089 stand rings, arrows & clear corridor
        │   ├── InteractivePanels.tsx    # 3D Lobby Hall Pad, E-Ink Strip & Interior F1-F12 Panel
        │   ├── RiderAvatars.tsx         # Stylized commuters, luggage/model props & wheelchair
        │   └── CameraRig.tsx            # First-person, 3/4 Cutaway, Overhead ToF + Mobile VR
        ├── vr/
        │   ├── CardboardStereoRig.tsx   # iOS/Android split-screen stereo + gyro orientation
        │   ├── GamepadController.ts     # Bluetooth VR controller polling & action bindings
        │   └── GazeReticle.tsx          # 1.2s dwell-to-click reticle for hands-free VR
        ├── ui/
        │   ├── DesktopHUD.tsx           # Mode switcher, compliance slider, live CV mini-feed
        │   ├── MobileEntryOverlay.tsx   # Big "ENTER PHONE VR" / "TOUCH MODE" launch screen
        │   └── DebriefModal.tsx         # Post-ride Space Score, LLM debrief & Backtest charts
        └── App.tsx                      # Routes: `/` (Desktop 3D Game) and `/vr` (Phone VR)
```

---

## 5. Frontend 3D & Mobile VR 4-Day Sprint Plan

### Day 1 — 3D Cabin Architecture, Doors & Glowing Floor Cues
- Scaffold Vite + React + TypeScript + R3F + Tailwind + Zustand inside `/web`.
- Build `ElevatorWorld.tsx` (`1.6 m × 1.4 m × 2.3 m` cabin + lobby hall + animated sliding doors + interior floor counter display).
- Build `FloorProjection.tsx` rendering crisp glowing `#FAF089` stand rings, `YOUR SPOT` pulsing halo, directional shift arrows, and the continuous clear entry corridor polygon from mock JSON coordinates.
- Build stylized `RiderAvatars.tsx` (standing commuters, suitcase/architecture-model carrier, and wheelchair rider) + smooth `npcSteering.ts` step-shift interpolation.
- **Day 1 Exit Check:** Open Chrome → watch animated 3D elevator doors open, yellow stand rings illuminate, and NPCs smoothly shift `40 cm` to clear a doorway lane.

### Day 2 — Full Interactive Game Loop & Random Top-Floor Scenarios
- Implement `scenarioGenerator.ts`: random spawn on Floors `8–12`, random lobby companions (`0–3`), random arriving cabin crowd (`0–6` across the 6 scenarios: empty, 40%-full door-hog, luggage, wheelchair, partial compliance, truly full).
- Build `InteractivePanels.tsx`: clickable 3D **Lobby Call Button**, **Anonymous 3-Icon Hall Pad**, **Live Lobby E-Ink Strip**, and **Interior `F1–F12` Button Panel**.
- Build first-person WASD/mouse controls + one-click `Space` glide-to-assigned-spot + `3/4 Cutaway` and `Overhead ToF` camera switcher.
- Wire mid-ride descent stops (`F10 → F7 → F4 → F1`) where new floor requests trigger dynamic `5–8s` pre-arrival re-allocation while the player is inside the cabin!
- **Day 2 Exit Check:** Play a complete random multi-floor descent from Floor 10 to Floor 1 — press buttons, stand in assigned yellow rings, shift mid-ride for a wheelchair rider, and view the round summary.

### Day 3 — Smartphone Web App, Phone VR Split-Screen & Controller Support
- Build `/vr` mobile-first landing overlay (`MobileEntryOverlay.tsx`) with iOS gyroscope permission trigger, fullscreen landscape lock, and choice of **Phone VR Headset (Stereo)** vs **Touch Mode**.
- Build `CardboardStereoRig.tsx` (`StereoEffect` + `DeviceOrientationEvent`) + `@react-three/xr` auto-detection so **both iPhone Safari and Android Chrome** work smoothly inside phone VR headsets.
- Implement `GamepadController.ts` (Bluetooth mini VR controller joystick + trigger) AND `GazeReticle.tsx` (`1.2s` dwell-to-click backup) so pressing elevator buttons and stepping into your assigned floor ring feels effortless in VR!
- Connect `useNetworkStore.ts` to Backend WebSocket (live CV mode + LLM Scenario Director + Post-Ride Debrief Modal + Recharts Backtest tab).
- **Day 3 Exit Check:** Open HTTPS URL on a real smartphone, slip into phone VR goggles, press the lift button with the Bluetooth VR controller (or gaze), board at a random floor, and move into your glowing assigned spot at 60 FPS!

### Day 4 — Usability Polish, Sound Design & Offline Hardening
- Add subtle non-intrusive audio feedback (soft arrival chime, sliding doors, quiet confirmation tone when stepping into your assigned yellow ring — strictly zero embarrassing voice alerts!).
- Test on **at least 1 iPhone + 1 Android phone** inside your physical phone VR headset + Bluetooth controller; tune IPD, reticle size, and movement speed so nobody gets motion sick.
- Verify automatic `localSolver.ts` offline fallback if backend connection drops mid-demo.
- Generate printable **QR Code cards** pointing directly to the `/vr` HTTPS URL so judges can scan and try it on their own phones instantly!
