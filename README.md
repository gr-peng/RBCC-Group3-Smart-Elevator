# RBCC Group 3 — Smart Elevator Space Allocation ("Space Matters")

## Play the integrated demo

Use Python 3.11 or 3.12 and Node.js 22 or 24. From the repository root run `python run_live.py --setup` once, then `python run_live.py` for later sessions. The launcher opens the 3D cutaway. Press **E** to call, board and choose floor 1. The **FastAPI · SIM** indicator appears when a server frame arrives.

[中文启动与演示说明](LIVE_DEMO.md) · [Guided](http://127.0.0.1:5173/?backend=live&case=2&seed=42&view=cutaway) · [Same layout without guidance](http://127.0.0.1:5173/?backend=live&case=2&seed=42&view=cutaway&guidance=0) · [Phone UI](http://127.0.0.1:5173/vr?backend=live) · [Operator](http://127.0.0.1:5173/admin)

This branch connects the 3D client and the v1 [simulation server](backend/README.md). FastAPI owns the simulated riders and boarding decisions. The browser renders the cabin, collects input and relays telemetry. Use the root URL without a query for local play. The plans below include future work such as camera input and field testing.

## Implementation Plans

| Document | Owner / Track | What It Covers |
| :--- | :--- | :--- |
| **[01_backend_ai_plan.md](./plans/01_backend_ai_plan.md)** | Backend, CV & AI | Overhead camera homography + YOLOv8n / ArUco tracking, privacy blob filter, `16×14` occupancy grid & Hungarian `≤50 cm` shift solver, async Gemini/Qwen LLM & VLM triage/director/debrief, 500-trial backtesting, 4-day backend sprint. |
| **[02_frontend_3d_vr_plan.md](./plans/02_frontend_3d_vr_plan.md)** | 3D Frontend, Mobile VR & Multi-Device Ops | Parametric Three.js 3D modeling (with `.glb` upgrade slots) across **4 lift classes (Compact → Huge)**, **7 rider archetypes** (commuters, luggage, parents+children, strollers, elderly, wheelchairs, carts), **10 boarding/exit/two-way exchange scenarios**, dual **WebXR / iOS Stereo VR (`/vr`)**, **multi-device Backdoor Operator Dashboard (`/admin`)**, and standalone backend edges + sample data. |
| **[03_integration_connection_plan.md](./plans/03_integration_connection_plan.md)** | Full-Stack Integration | Shared metric-to-Three.js coordinate mapping, WebSocket (`15–20 Hz`) & async REST JSON contracts, 4 operating modes (including Hybrid Camera + VR Co-Op & Offline Failover), HTTPS/WSS smartphone VR tunneling, latency budget, 4-day integration milestones. |
| **[smart_elevator_4day_plan.md](./smart_elevator_4day_plan.md)** | Master Overview | High-level 4-day sprint summary, two-tier camera testing rigs, and 90-second live pitch flow. |
