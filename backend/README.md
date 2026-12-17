# Space Matters • v1 simulation backend

One FastAPI process owns each cabin, NPC decisions, repositioning, door timing, pickup and exit queues. No camera, physical controller, API key or fine-tuning is required. The player stays in control of their avatar.

## Run

In Colab open notebooks/Space_Matters_Backend_v1.ipynb and run the cells in order. It includes a snapshot of the source. A CPU runtime is enough for the simulation. To exercise local Qwen, select a GPU runtime and enable USE_QWEN. The first generation downloads the model and may take several minutes. No shared public tunnel starts.

For a laptop run these from the backend directory with Python 3.11 or 3.12.

```bash
python -m pip install -r requirements.txt
python -m unittest discover -s tests -v
python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

In a second terminal in the same directory run python smoke.py. It opens a real socket, watches a 40 cm step, waits for the doors, enters and presses floor 1. Open [Swagger](http://127.0.0.1:8000/docs) and see [the game contract](../shared/contract.md) and [TypeScript types](../shared/v1.ts). For local GPU inference install a compatible PyTorch and torchvision, install requirements-qwen.txt and set SM_QWEN=1 before starting. A single background worker bounds concurrency. Short defaults (850 ms for text, 1150 ms for vision) return labeled fallbacks on timeouts. Use SM_AI_TIMEOUT_S=30 for exploratory GPU testing after the model is warm.

## Scenario checks

For repeatable demos use seed 42 and compliance_rate 1 with the default lift for each case. Preset 9 still contains a fixed holdout. Repeat with guidance_enabled false on the same seed to see the baseline.

| ID | Trigger | Expected observation |
| --- | --- | --- |
| 1 | Light car | A landing pocket is available |
| 2 | Doorway cluster | Middle NPC steps from (80,45) to (80,85) |
| 3 | Rear rider exits at F6 | Blocker steps aside, elderly rider exits |
| 4 | Two-way exchange at F7 | Two exits, stroller boards, then commuter |
| 5 | Wheelchair pickup at F5 | NPC clears a lane to the panel in the large car |
| 6 | Handrail priority | Eight-second countdown, 20 cm elderly limit |
| 7 | Family | One linked footprint and group ID |
| 8 | Luggage | Wide lane and a side or rear pocket |
| 9 | Partial compliance | A stubborn rider holds position |
| 10 | Packed car | FULL, wait 12 s, then a fresh car |

## Scope and limits

- The 10 cm raster and Euclidean distance transform rank candidate pockets. BFS and swept shapes check the route. Hungarian assignment and a bounded candidate search enforce the 50 cm cap. Scores use spacing and wall preference. The search can miss valid layouts. It does not prove optimality or provide elevator safety guarantees.
- Fixed-orientation footprints stand in for turning, chair manoeuvres and a linked family. Panel reach is a geometric proxy. A narrow cabin, a different player pose or reduced compliance can change a successful pickup into a blocked stop. Trips descend only. The first floor ends the game.
- The rules select layouts and actions even with Qwen active. Qwen3-VL-2B-Instruct labels game props, writes short scene titles and chooses a debrief tip. The server validates the output and formats metrics itself. Check provider and fallback_reason for every request. No automatic uploads to a remote model.
- Run python -m backtest.run_benchmark to regenerate shared/backtest_v1.json. Its schema differs from the local-only frontend chart fixture. The same 500 synthetic snapshots are reused at each compliance rate. The baseline uses the first reachable landing with no shifts. Guided runs assume suggested moves are executed by compliant riders. Spacing uses matched successful stops only. The luggage denominator is initially blocked stops. Wheelchair fit and panel reach are separate. This experiment measures the rules under simulated assumptions. It contains no sensor readings, trained model comparisons or real passenger outcomes.
- This is a single-process development server. Sessions are ephemeral. Keep the service private. The notebook checks its own runtime. Connecting a separate phone or Vite server requires a reachable backend and appropriate secure proxy. The Vite app handles 3D rendering and the fleet relay separately. Production authentication and hardware control are outside the demo.

## Colab check on 17 December 2026

One T4 test with a synthetic suitcase sprite returned Suitcase with a 10 cm rule buffer. The measured warm requests took 4.20 s for the sprite, 0.74 s for the title and 0.47 s for the debrief. These single observations are not latency guarantees. The notebook gives inference a 30 s timeout and retries pending work after initial loading. For live play request prop triage before calling the lift, or accept the short-timeout fallback. Never wait for this response inside a render or movement tick.
