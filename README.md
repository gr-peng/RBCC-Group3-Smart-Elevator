# RBCC Group 3 — Smart Elevator Space Allocation ("Space Matters")

**Phone VR** · [SHINECON SC-B03 setup and controls](./web/SC-B03.md) · Pair directly at `/vr` or scan the QR on `/controller` to use a laptop.

Zero-touch, privacy-by-design smart elevator space guidance prototype (4-Day Sprint): combining an interactive **3D Elevator Game & Smartphone Phone-VR Web App** with a **Real Overhead Camera CV + `<50 ms` Spatial Solver + Async LLM/VLM Backend**.

## Implementation Plans

| Document | Owner / Track | What It Covers |
| :--- | :--- | :--- |
| **[01_backend_ai_plan.md](./plans/01_backend_ai_plan.md)** | Backend, CV & AI | Overhead camera homography + YOLOv8n / ArUco tracking, privacy blob filter, `16×14` occupancy grid & Hungarian `≤50 cm` shift solver, async Gemini/Qwen LLM & VLM triage/director/debrief, 500-trial backtesting, 4-day backend sprint. |
| **[02_frontend_3d_vr_plan.md](./plans/02_frontend_3d_vr_plan.md)** | 3D Frontend, Mobile VR & Multi-Device Ops | Parametric Three.js 3D modeling (with `.glb` upgrade slots) across **4 lift classes (Compact → Huge)**, **7 rider archetypes** (commuters, luggage, parents+children, strollers, elderly, wheelchairs, carts), **10 boarding/exit/two-way exchange scenarios**, dual **WebXR / iOS Stereo VR (`/vr`)**, **multi-device Backdoor Operator Dashboard (`/admin`)**, and standalone backend edges + sample data. |
| **[03_integration_connection_plan.md](./plans/03_integration_connection_plan.md)** | Full-Stack Integration | Shared metric-to-Three.js coordinate mapping, WebSocket (`15–20 Hz`) & async REST JSON contracts, 4 operating modes (including Hybrid Camera + VR Co-Op & Offline Failover), HTTPS/WSS smartphone VR tunneling, latency budget, 4-day integration milestones. |
| **[smart_elevator_4day_plan.md](./smart_elevator_4day_plan.md)** | Master Overview | High-level 4-day sprint summary, two-tier camera testing rigs, and 90-second live pitch flow. |
