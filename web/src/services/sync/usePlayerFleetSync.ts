import { useCallback, useEffect, useRef, useState } from 'react';
import { LocalRelayAdapter } from './localRelayAdapter';
import type { ClientDeviceMode, DeviceTelemetry, GapCommand } from '../../types/fleet';
import { useGameStore } from '../../store/useGameStore';

/**
 * Connects any player page (`/` or `/vr`) to the Multi-Device Fleet Relay:
 * - Publishes telemetry at 5 Hz, or 12.5 Hz for a VR headset
 * - Publishes throttled compressed POV snapshots ONLY while an operator is viewing `/admin`
 * - Receives and executes live remote `admin_command` messages (scenario push, guidance override, injections, toasts)
 */
export function usePlayerFleetSync(mode: ClientDeviceMode, vr?: DeviceTelemetry['vr'], gap?: {
  status: DeviceTelemetry['screenGap'];
  onCommand: (action: GapCommand) => void;
}) {
  const gapControl = useRef(gap);
  gapControl.current = gap;
  const overlay = useRef(vr);
  overlay.current = vr;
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
        if (cmd.action.kind === 'adjust_vr_gap' || cmd.action.kind === 'restore_vr_gap') {
          if (cmd.targetDeviceId === deviceId) gapControl.current?.onCommand(cmd.action);
          return;
        }
        useGameStore.getState().applyAdminCommand(cmd.action);
      },
      onAdminPresence: (activeAdmins) => {
        setAdminWatching(activeAdmins > 0);
      },
    });

    // Keep the same relay connection when changing modes or rides.
    let timer: number;
    const pushNow = () => {
      const snap = useGameStore.getState().buildTelemetrySnapshot();
      snap.vr = overlay.current;
      snap.screenGap = gapControl.current?.status;
      relay.publishTelemetry(snap);
      timer = window.setTimeout(pushNow, snap.vr && !document.hidden ? 80 : 200);
    };
    pushNow();

    return () => {
      window.clearTimeout(timer);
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
