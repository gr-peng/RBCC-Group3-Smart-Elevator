import { create } from 'zustand';
import type { InputMode } from '../types/contract';
import {
  type BackendAdapter,
  type BackendConnectionStatus,
} from '../services/backend/BackendAdapter';
import { createBackendAdapter } from '../services/backend/liveWebSocketAdapter';

interface NetworkStoreState {
  adapter: BackendAdapter;
  preferLiveBackend: boolean;
  connectionStatus: BackendConnectionStatus;
  inputMode: InputMode;
  lastSolverLatencyMs: number;
  sessionId: string;

  setPreferLiveBackend: (preferLive: boolean) => void;
  setInputMode: (mode: InputMode) => void;
  setLastLatency: (ms: number) => void;
}

const initialAdapter = createBackendAdapter(false);

export const useNetworkStore = create<NetworkStoreState>((set, get) => ({
  adapter: initialAdapter,
  preferLiveBackend: false,
  connectionStatus: initialAdapter.getStatus(),
  inputMode: 'sim',
  lastSolverLatencyMs: 1.8,
  sessionId: `sm-${Math.random().toString(36).slice(2, 8)}`,

  setPreferLiveBackend: (preferLive) => {
    const prev = get().adapter;
    prev.disconnect();
    const next = createBackendAdapter(preferLive);
    next.onStatusChange((status) => set({ connectionStatus: status }));
    set({
      adapter: next,
      preferLiveBackend: preferLive,
      connectionStatus: next.getStatus(),
    });
    next.connectSession(get().sessionId).catch(() => {});
  },

  setInputMode: (mode) => {
    set({ inputMode: mode });
    get().adapter.setCvMode(mode).catch(() => {});
  },

  setLastLatency: (ms) => set({ lastSolverLatencyMs: ms }),
}));
