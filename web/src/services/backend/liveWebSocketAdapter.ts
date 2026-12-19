import type { ClientEvent, GuidanceFrame, ServerEvent } from '../../../../shared/v1';
import type { GenerateScenarioOptions } from '../../engine/scenarioGenerator';
import type { PlayerPersona } from '../../types/contract';
import { missions, persona, scenarioBody, scenarioConfig, type Preset } from './liveContract';

import { aiDemo, showcaseRoute, trackStop, isNotebook, inspectProp, NotebookChannel, useVision } from './notebook';

type Status = 'connecting' | 'live_sim' | 'disconnected';

async function post<T>(path: string, body: unknown, signal: AbortSignal): Promise<T> {
  const result = await fetch('/api/ai/' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal,
  });
  if (!result.ok) throw new Error(path + ' HTTP ' + result.status);
  return result.json();
}

/** Exactly one WS room per ride. Old frames can never drive the next scenario. */
export class LiveWebSocketAdapter {
  private ws?: WebSocket | NotebookChannel;
  private fits?: Record<number, string[]>;
  allowed?: string[];
  private pending?: AbortController;
  private timer?: number;
  private reconnectTimer?: number;
  private reconnectAttempts = 0;
  private lastStartArgs?: { opts: GenerateScenarioOptions; seed: number | undefined; onFrame: (f: GuidanceFrame) => void; onReject: (message: string) => void };
  private preset?: Preset;
  private lastSeq = -1;
  private requestedStep?: { x: number; y: number; until: number; walking?: boolean };
  private nextWalk = 0;
  private walkDelta = { x: 0, y: 0, time: 0 };
  get walking() { return Boolean(this.requestedStep?.walking); }
  private samples = 0;
  private clear = 0;
  private spacing = 0;
  frame?: GuidanceFrame;
  pendingFloor?: number;
  awaitingPose = false;
  constructor(private status: (s: Status, session?: string, reason?: string) => void) {}

  disconnect() {
    this.pending?.abort();
    window.clearTimeout(this.timer);
    window.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = undefined;
    const socket = this.ws;
    this.ws = undefined;
    socket?.close();
    this.preset = this.frame = this.pendingFloor = undefined;
    this.awaitingPose = false;
    this.lastSeq = -1;
    this.requestedStep = undefined;
    this.nextWalk = 0;
    this.walkDelta = { x: 0, y: 0, time: 0 };
    this.samples = this.clear = this.spacing = 0;
  }

  private fail(message: string) {
    this.disconnect();
    this.status('disconnected', undefined, message);
  }

  async start(opts: GenerateScenarioOptions, seed: number | undefined,
    onFrame: (f: GuidanceFrame) => void, onReject: (message: string) => void,
    isReconnect = false) {
    this.disconnect();
    this.lastStartArgs = { opts, seed, onFrame, onReject };
    if (!isReconnect) this.reconnectAttempts = 0;
    const controller = this.pending = new AbortController();
    const id = 'sm-' + Array.from(crypto.getRandomValues(new Uint32Array(2)), x => x.toString(36)).join('-');
    this.status('connecting', id);
    this.timer = window.setTimeout(() => this.fail('No scenario or session response'), isNotebook ? 85000 : 30000);
    try {
      if (!this.fits) {
        const response = await fetch('/api/catalog', { signal: controller.signal });
        if (!response.ok) throw new Error('Cannot reach the simulation catalog');
        const catalog: { scenarios: { scenario_id: number; lifts: string[] }[] } = await response.json();
        this.fits = Object.fromEntries(catalog.scenarios.map(sc => [sc.scenario_id, sc.lifts]));
      }
      const body = scenarioBody(opts, seed);
      // A desktop operator may send the browser engine's broader lift selection.
      if (body.scenario_id && body.lift_type && !this.fits[body.scenario_id]?.includes(body.lift_type)) {
        delete body.lift_type;
      }
      const showcase = showcaseRoute && body.scenario_id === 4 && body.lift_type === 'large' &&
        body.persona === 'comfort' && (body.floor ?? 10) >= 8;
      const selected = missions.find(m => m.id === opts.scenarioId);
      const mission = (aiDemo || opts.preferMission || body.scenario_id === 0) ? selected?.id : undefined;
      useVision.setState({ mission, showcase: showcase || !!mission, comparison: null, events: [],
        action: '', decisions: [], applied: 0, result: undefined, reason: undefined, busy: false });
      if (aiDemo && (!mission || mission === 'vienna_door_hog' || mission === 'jev_adaptive_75') && !useVision.getState().result) {
        // Warm Qwen vision triage in the background so two users never stall session startup behind the GPU
        void inspectProp(controller.signal);
      }
      if (controller.signal.aborted) return;
      const request = mission ? { mission, seed, compliance_rate: body.compliance_rate } : showcase ? { ...body, showcase } : body;
      const data = await post<Preset>('scenario', request, controller.signal);
      if (controller.signal.aborted) return;
      const config = scenarioConfig(data);
      this.preset = data;
      this.allowed = this.fits[data.scenario_id];
      const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = this.ws = isNotebook ? new NotebookChannel(id) : new WebSocket(protocol + '//' + location.host + '/ws/session/' + id);
      socket.onmessage = (evt: { data: string }) => {
        if (this.ws !== socket) return;
        let msg: ServerEvent;
        try { msg = JSON.parse(evt.data); }
        catch { this.fail('Invalid session JSON'); return; }
        if (msg?.event === 'error') {
          const collision = this.walking && /Player footprint|Player path|boarding or exiting NPC/.test(msg.message);
          this.requestedStep = undefined;
          if (collision) {
            // A rejected footstep leaves the last authoritative pose in place.
            this.nextWalk = performance.now() + 130;
            return;
          }
          this.awaitingPose = false;
          this.pendingFloor = undefined;
          onReject(msg.message);
          return;
        }
        if (msg?.event !== 'guidance_frame' || !Number.isInteger(msg.seq) ||
          !Array.isArray(msg.riders) || !msg.metrics || !Array.isArray(msg.lane_path_cm)) {
          this.fail('Incompatible server frame');
          return;
        }
        if (msg.seq <= this.lastSeq) return;
        window.clearTimeout(this.timer);
        this.timer = window.setTimeout(() => this.fail('Session stopped sending frames'), isNotebook ? 75000 : 25000);
        if (this.lastSeq < 0) {
          this.reconnectAttempts = 0;
          this.status('live_sim', id);
        }
        this.lastSeq = msg.seq;
        if (msg.phase === 'idle') return;
        if (msg.mission !== data.mission || msg.scenario_id !== data.scenario_id || msg.lift_type !== data.lift_type) {
          this.fail('Session does not match the loaded preset');
          return;
        }
        if (msg.phase === 'incompatible') {
          this.fail('This rider needs a wider doorway. Choose a larger lift.');
          return;
        }
        // A batch may still contain positions from before the button press.
        // Do not pull the player back to the door while awaiting confirmation.
        const pending = this.requestedStep;
        if (pending) {
          const me = msg.riders.find(r => r.id === 'player');
          if (performance.now() < pending.until && me && (me.x_cm !== pending.x || me.y_cm !== pending.y)) return;
          this.requestedStep = undefined;
        }
        this.frame = msg;
        if ((showcase || mission) && !msg.ride_task) trackStop(msg);
        if (typeof msg.metrics.doorway_clear === 'boolean') {
          this.samples++;
          this.clear += Number(msg.metrics.doorway_clear);
          this.spacing += msg.metrics.avg_spacing_cm;
        }
        onFrame(msg);
      };
      socket.onclose = socket.onerror = () => {
        if (this.ws !== socket) return;
        if (this.lastStartArgs && this.reconnectAttempts < 2) {
          this.reconnectAttempts += 1;
          const args = this.lastStartArgs;
          this.disconnect();
          this.status('connecting', undefined, `Reconnecting (${this.reconnectAttempts}/2)…`);
          this.reconnectTimer = window.setTimeout(() => {
            void this.start(args.opts, args.seed, args.onFrame, args.onReject, true);
          }, 1200);
          return;
        }
        this.fail('FastAPI socket unavailable');
      };
      return config;
    } catch (e) {
      if (!controller.signal.aborted) this.fail(e instanceof Error ? e.message : 'Scenario unavailable');
    }
  }

  // Coalesce render frames into small, collision-checked moves. Never queue
  // a timer to move after the stick has been released.
  walk(dx: number, dy: number, width: number, depth: number, yaw: number, pitch: number) {
    const f = this.frame;
    const me = f?.riders.find(r => r.id === 'player');
    if (!f || !me || this.awaitingPose || this.pendingFloor !== undefined ||
        f.riders.some(r => r.action === 'exit' || r.action === 'board')) return;
    const now = performance.now();
    const delta = this.walkDelta;
    if (now - delta.time > 100 || dx * delta.x + dy * delta.y <= 0) delta.x = delta.y = 0;
    delta.time = now;
    delta.x += dx;
    delta.y += dy;
    if (this.requestedStep || now < this.nextWalk) return;
    const scale = Math.min(1, 7 / Math.hypot(delta.x, delta.y));
    this.moveTo(me.x_cm + delta.x * scale, me.y_cm + delta.y * scale, width, depth, yaw, pitch);
  }

  // A gaze destination is a single requested position. The simulation checks
  // the entire route and the avatar footprint before the camera moves.
  moveTo(xCm: number, yCm: number, width: number, depth: number, yaw: number, pitch: number) {
    const f = this.frame;
    const me = f?.riders.find(r => r.id === 'player');
    if (!me || !f || this.awaitingPose || this.requestedStep || this.pendingFloor !== undefined ||
        f.riders.some(r => r.action === 'exit' || r.action === 'board')) return;
    const x = Math.max(me.width_cm / 2, Math.min(width - me.width_cm / 2, Math.round(xCm)));
    const y = Math.max(me.depth_cm / 2, Math.min(depth - me.depth_cm / 2, Math.round(yCm)));
    if (x === me.x_cm && y === me.y_cm) return;
    const now = performance.now();
    this.walkDelta.x = this.walkDelta.y = 0;
    this.nextWalk = now + 55;
    if (this.send({ event: 'player_state', in_cabin: true, x_cm: x, y_cm: y, yaw_rad: yaw, pitch_rad: pitch })) {
      this.requestedStep = { x, y, until: now + 400, walking: true };
    }
  }

  send(event: ClientEvent) {
    // An onboard ride queues its call before the first idle frame arrives.
    if (!this.ws) return false;
    if (this.ws.readyState !== WebSocket.OPEN && !(this.ws instanceof NotebookChannel)) {
      if (this.ws.readyState !== WebSocket.CONNECTING) return false;
      const socket = this.ws;
      socket.addEventListener('open', () => {
        if (this.ws === socket) socket.send(JSON.stringify(event));
      }, { once: true });
      return true;
    }
    if (event.event === 'player_state' && this.frame?.shift_assignments.some(a => a.rider_id === 'player')) {
      this.requestedStep = { x: event.x_cm, y: event.y_cm, until: performance.now() + 4000 };
    }
    this.ws.send(JSON.stringify(event));
    return true;
  }

  call(player: PlayerPersona, enabled: boolean, rate: number) {
    if (!this.preset) return false;
    this.send({ event: 'control_config', input_mode: 'sim', guidance_enabled: enabled, compliance_rate: rate });
    const { active, result } = useVision.getState();
    const pickup = (this.preset.hall_request.showcase || this.preset.mission === 'vienna_door_hog' ||
      this.preset.mission === 'jev_adaptive_75') && player === 'commuter';
    const extra = aiDemo && active && (pickup || player === 'luggage') && result?.provider === 'qwen'
      ? result.extra_clearance_cm : 0;
    useVision.setState({ applied: extra });
    const { showcase, ...hall } = this.preset.hall_request;
    return this.send({ ...hall, request_type: persona(player),
      ...(pickup ? { showcase, pickup_extra_cm: extra } : { extra_clearance_cm: extra }) });
  }

  async report() {
    const f = this.frame;
    if (!f || !this.pending || !this.samples) return;
    const { telemetry } = f;
    const pct = Math.round(1000 * this.clear / this.samples) / 10;
    const spacing = Math.round(10 * this.spacing / this.samples) / 10;
    const body = {
      avg_spacing_cm: spacing, doorway_clear_pct: pct, shift_cm: telemetry.npc_shift_cm,
      boarded_first_car: telemetry.boarded_first_car === true, compliance_rate: f.compliance_rate,
    };
    const result = await post<{ text: string; provider: string }>('debrief', body, this.pending.signal);
    return { ...result, spacing };
  }
}
