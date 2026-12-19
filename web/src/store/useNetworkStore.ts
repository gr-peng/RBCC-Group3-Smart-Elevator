import { create } from 'zustand';
import { demoParams, isHostedLive, isNotebook } from '../services/backend/notebook';
import type { InputMode } from '../types/contract';
import type { BackendAdapter, BackendConnectionStatus } from '../services/backend/BackendAdapter';
import { MockBackendAdapter } from '../services/backend/mockBackendAdapter';
import { LiveWebSocketAdapter } from '../services/backend/liveWebSocketAdapter';

interface NetworkStoreState {
  adapter: BackendAdapter;
  live?: LiveWebSocketAdapter;
  preferLiveBackend: boolean;
  connectionStatus: BackendConnectionStatus;
  problem?: string;
  inputMode: InputMode;
  lastSolverLatencyMs: number;
  sessionId: string;
  setPreferLiveBackend: (preferLive: boolean) => void;
  setInputMode: (mode: InputMode) => void;
  setLastLatency: (ms: number) => void;
}

export const params = demoParams;
const enabled = params.get('backend') === 'live' && ['/', '/vr'].includes(window.location.pathname);

export const useNetworkStore = create<NetworkStoreState>((set, get) => ({
  adapter: new MockBackendAdapter(),
  live: enabled ? new LiveWebSocketAdapter((connectionStatus, sessionId, problem) =>
    set({ connectionStatus, sessionId: sessionId ?? '', problem })) : undefined,
  preferLiveBackend: enabled,
  connectionStatus: enabled ? 'connecting' : 'local_engine',
  inputMode: 'sim',
  lastSolverLatencyMs: 0,
  sessionId: 'sm-' + Math.random().toString(36).slice(2, 8),

  // Always switch engines at a fresh round boundary.
  setPreferLiveBackend: (preferLive) => {
    const url = new URL(window.location.href);
    if (preferLive) url.searchParams.set('backend', 'live');
    else if (isNotebook || isHostedLive) url.searchParams.set('backend', 'local');
    else url.searchParams.delete('backend');
    window.location.assign(url);
  },
  setInputMode: (mode) => {
    if (get().live) return;
    set({ inputMode: mode });
    get().adapter.setCvMode(mode).catch(() => {});
  },
  setLastLatency: (ms) => set({ lastSolverLatencyMs: ms }),
}));
