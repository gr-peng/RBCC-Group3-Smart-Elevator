import type { GuidanceFrame, Mission } from '../../../../shared/v1';
import { create } from 'zustand';
import { suitcase } from './suitcase';

export const isNotebook = typeof document !== 'undefined' && document.documentElement.dataset.colab === 'true';
export const isHostedLive = typeof document !== 'undefined' && document.documentElement.dataset.live === 'true';
export const demoParams = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);
if (isNotebook) {
  for (const [key, value] of Object.entries({
    backend: 'live', ai: '1', case: '2', view: 'cutaway', loop: '0', assist: '0',
  })) if (!demoParams.has(key)) demoParams.set(key, value);
} else if (isHostedLive) {
  for (const [key, value] of Object.entries({
    backend: 'live', ai: '1',
  })) if (!demoParams.has(key)) demoParams.set(key, value);
}
export const aiDemo = demoParams.get('ai') === '1' && demoParams.get('backend') === 'live';

export const showcaseRoute = aiDemo && demoParams.get('showcase') !== '0';

type Result = {
  id?: string;
  timestamp_ms?: number;
  provider: string;
  model?: string | null;
  item?: string;
  footprint_class?: string;
  object_label: string;
  extra_clearance_cm: number;
  preferred_zone?: string;
  quiet_lobby_cue?: string;
  bbox_2d?: [number, number, number, number];
  bbox_source?: 'qwen' | 'sprite_contour' | 'estimated';
  confidence?: number;
  latency_ms?: number;
  width_cm?: number;
  height_cm?: number;
  image_data_url?: string | null;
  fallback_reason?: string | null;
};
type Vision = {
  showcase?: boolean;
  mission?: Mission;
  decisions?: GuidanceFrame['decisions'];
  comparison?: GuidanceFrame['comparison'];
  events?: GuidanceFrame['telemetry']['events'];
  action?: string;
  result?: Result; active: boolean; applied: number; busy: boolean; elapsed: number; reason?: string };
export const useVision = create<Vision>(() => ({ active: true, applied: 0, busy: false, elapsed: 0 }));

export function trackStop(f: GuidanceFrame) {
  const walking = f.riders.find(r => r.action === 'exit' || r.action === 'board');
  const last = f.telemetry.events[f.telemetry.events.length - 1];
  const waiting = f.riders.find(r => r.action === 'wait');
  const rider = walking || waiting;
  const label = (p?: string) => p === 'wheelchair' ? 'Wheelchair user' : p === 'stroller' ? 'Stroller' : 'Traveler';
  const name = label(rider?.persona);
  const action = walking ? name + (walking.action === 'exit' ? ' leaving the lift' : ' boarding')
    : f.lobby_status === 'FULL' ? 'No clear route'
    : f.shift_assignments.some(a => a.rider_id === 'player') ? 'Your move · ' + name.toLowerCase() + ' waiting'
    : f.lobby_status === 'SHIFTING' ? 'Making room for the ' + name.toLowerCase()
    : f.exit_id ? 'Let the traveler exit first'
    : waiting ? name + ' waiting · lane clear'
    : last ? label(last.kind) + ' ' + last.result : '';
  const state = useVision.getState();
  if (state.decisions?.length !== f.decisions?.length || state.action !== action || !state.comparison && f.comparison || state.events?.length !== f.telemetry.events.length) {
    useVision.setState({ decisions: f.decisions, comparison: f.comparison, events: f.telemetry.events, action });
  }
}

export async function inspectProp(signal: AbortSignal) {
  const started = performance.now();
  useVision.setState({ busy: true, applied: 0, result: undefined, reason: undefined });
  try {
    const res = await fetch('/api/ai/triage-object', {
      method: 'POST', headers: {'Content-Type':'application/json'}, signal,
      body: JSON.stringify({ width_cm: 45, height_cm: 35, sprite_png_base64: suitcase }),
    });
    if (!res.ok) throw new Error('Vision request failed');
    const result: Result = await res.json();
    if (signal.aborted) return;
    if (!result.object_label || !Number.isInteger(result.extra_clearance_cm) ||
        result.extra_clearance_cm < 0 || result.extra_clearance_cm > 30) throw new Error('Invalid model result');
    useVision.setState({ result, elapsed: (performance.now() - started) / 1000,
      reason: result.provider === 'qwen' ? undefined : (result.fallback_reason || 'rules') });
  } catch {
    if (!signal.aborted) useVision.setState({ reason: 'vision unavailable' });
  } finally {
    if (!signal.aborted) useVision.setState({ busy: false });
  }
}

// Colab window URLs support ordinary HTTPS. Keep one ordered stream and at most one
// request in flight. The bridge uses the same FastAPI room as the WebSocket endpoint.
export class NotebookChannel {
  readyState: number = 0;
  onmessage?: (evt: { data: string }) => void;
  onerror?: () => void;
  onclose?: () => void;
  private controller = new AbortController();
  private queue: string[] = [];
  private wake?: () => void;

  constructor(private id: string) { void this.pump(); }
  send(value: string) {
    this.queue.push(value);
    this.wake?.();
  }
  close() {
    this.readyState = 3;
    this.controller.abort();
    this.wake?.();
  }
  private async pump() {
    const signal = this.controller.signal;
    try {
      for (let n = 1; !signal.aborted; n++) {
        const commands = this.queue.splice(0, 32).map(s => JSON.parse(s));
        const body = JSON.stringify({ n, commands });
        const res = await fetch('/api/play/' + this.id, {
          method: 'POST', headers: { 'Content-Type':'application/json' }, body, signal,
        });
        if (!res.ok) throw new Error('Bridge HTTP ' + res.status);
        const result = await res.json();
        if (signal.aborted) return;
        if (result.n !== n || !result.frames?.length) throw new Error('Missing frames');
        this.readyState = 1;
        for (const frame of result.frames) {
          if (signal.aborted) return;
          this.onmessage?.({ data: JSON.stringify(frame) });
        }
        const last = result.frames[result.frames.length - 1].phase;
        if (!this.queue.length) await new Promise<void>(resolve => {
          const timeout = window.setTimeout(resolve, ['idle', 'arrived', 'select_floor'].includes(last) ? 1350 : 70);
          this.wake = () => { window.clearTimeout(timeout); resolve(); };
        });
        this.wake = undefined;
      }
    } catch {
      if (!signal.aborted) this.onerror?.();
    }
  }
}
