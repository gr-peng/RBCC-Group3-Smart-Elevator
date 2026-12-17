import { useCallback, useEffect, useRef, useState } from 'react';
import { LocalRelayAdapter } from './localRelayAdapter';
import type { ClientDeviceMode } from '../../types/fleet';
import { useGameStore } from '../../store/useGameStore';

/**
 * Connects any player page (`/` or `/vr`) to the Multi-Device Fleet Relay:
 * - Publishes live gameplay telemetry at ~5 Hz
 * - Publishes throttled compressed POV snapshots ONLY while an operator is viewing `/admin`
 * - Receives and executes live remote `admin_command` messages (scenario push, guidance override, injections, toasts)
 */
export function usePlayerFleetSync(mode: ClientDeviceMode) {
  const relayRef = useRef<LocalRelayAdapter | null>(null);
  const [adminWatching, setAdminWatching] = useState(false);

  useEffect(() => {
    useGameStore.getState().setDeviceMode(mode);
  }, [mode]);

  useEffect(() => {
    const relay = new LocalRelayAdapter();
    relayRef.current = relay;
    const deviceId = useGameStore.getState().deviceId;

    relay.connect('player', deviceId, {
      onAdminCommand: (cmd) => {
        useGameStore.getState().applyAdminCommand(cmd.action);
      },
      onAdminPresence: (activeAdmins) => {
        setAdminWatching(activeAdmins > 0);
      },
    });

    // Publish initial snapshot right away and at 5 Hz
    const pushNow = () => {
      const snap = useGameStore.getState().buildTelemetrySnapshot();
      relay.publishTelemetry(snap);
    };
    pushNow();
    const timer = window.setInterval(pushNow, 200);

    return () => {
      window.clearInterval(timer);
      relay.disconnect();
      relayRef.current = null;
    };
  }, []);

  const publishPreview = useCallback((imageDataUrl: string) => {
    const deviceId = useGameStore.getState().deviceId;
    relayRef.current?.publishPreview(deviceId, imageDataUrl);
  }, []);

  return { adminWatching, publishPreview };
}
