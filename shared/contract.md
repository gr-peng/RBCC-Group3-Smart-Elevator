# Space Matters v1 • game ↔ simulation

The server owns the NPC list, consent, motion, stop order and boarding decisions. The game owns player input, rendering, sound and interpolation. Use one Uvicorn worker. The session only exists while at least one socket is connected. There are no camera routes beyond a sim-only mode check.

## Starting a ride

1. Fetch GET /api/catalog for supported lifts, scenario IDs and pairings. POST /api/ai/scenario with {"scenario_id":2,"seed":42,"floor":10,"compliance_rate":1}. Optional random fields can be omitted.
2. Open /ws/session/demo-01 through the Vite proxy. Send the response's control_config then hall_request as separate JSON messages. A new hall_request restarts the ride. Use the same session URL with ?watch=1 for a read-only dashboard. The first writer controls the session.
3. Read guidance_frame at 15 Hz. Ignore idle frames. While SHIFTING draw shift_assignments as targets. Draw avatars at riders[].x_cm and y_cm, never jump to to_xy. Disable local NPC steering during live sessions. Only render an entry invitation when phase is boarding and lobby_status is CLEAR. A planned lane can be visible earlier. lane_path_cm is the authoritative centreline for turns. The polygon is a simple floor overlay.
4. Send player_state at up to 15 Hz. Mark in_cabin true once the full player footprint fits. On entry into the highlighted spot send a pressed_floor of 1 in the same event or later. During an exchange a shift for player is a suggested pose, never an automatic move. The server rejects overlap, early entry, spectator writes and arbitrary NPC uploads. Errors use {"event":"error","message":"..."}.
5. Render events in telemetry.events as assistance outcomes. At arrived, call /api/ai/debrief with measured telemetry. Compute doorway_clear_pct using only frames where metrics.doorway_clear is boolean. A baseline is optional. Missing comparison data yields a null difference.

## Coordinates and sample events

Centimetres, origin at the front left, positive x right, positive y toward the back. Convert relative to the moving cabin group. Lift dimensions are returned by the catalog in cm. The default lift is 160 × 140. The examples below are individual messages.

```json
{"event":"control_config","input_mode":"sim","guidance_enabled":true,"compliance_rate":1}
```
```json
{"event":"hall_request","session_id":"demo-01","scenario_id":2,"seed":42,"floor":10,"direction":"down","request_type":"comfort","lift_type":"standard"}
```
```json
{"event":"player_state","in_cabin":true,"x_cm":80,"y_cm":25,"yaw_rad":0.12,"persona":"comfort","pressed_floor":1}
```

Use the scenario response to reproduce initial layouts. Changes to seed, scenario_id or lift_type in control_config take effect on the next hall_request. Changes to compliance and guidance are live. In baseline mode no rings are sent. FULL means that no feasible route was found within the search budget. wait_next schedules another car in 12 s. incompatible requires a new request with a suitable cabin. During an exchange exit_id takes precedence over incoming riders. An unresolved exit blocks boarding for that stop. A blocked character remains inside for the rest of the ride.

## Optional AI

For /api/ai/triage-object pass width_cm, height_cm and optionally a small base64-encoded PNG game sprite in sprite_png_base64. No data URL prefix. Copy extra_clearance_cm from the response into the hall_request before boarding. Qwen labels props. The server maps labels to bounded buffer sizes. The optional item hint accepts model, suitcase, cart, stroller or unknown. Family is one compound footprint with group_id. No camera images are needed.

The Vite proxy should forward /api and /ws to the backend with WebSocket upgrades enabled. The admin fleet relay remains on the frontend. There is no public internet endpoint or authentication in the demo. Use a private connection or an authenticated reverse proxy. The Colab kernel's localhost is separate from a phone's localhost.
