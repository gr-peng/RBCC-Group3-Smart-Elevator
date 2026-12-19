import React, { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { getLiftSpec } from '../engine/liftSpecs';
import { ARCHETYPE_SPECS, cmToThree, personaToArchetype } from '../types/contract';
import { useGameStore } from '../store/useGameStore';
import { pollBluetoothGamepad } from '../vr/GamepadController';

interface CameraRigProps {
  /** The phone setup screen and SC-B03 mode own input exclusively. */
  inputEnabled?: boolean;
  remoteMoveRef?: React.MutableRefObject<{ x: number; y: number }>;
  /** External virtual joystick vector (for Mobile Touch Mode) */
  touchMoveRef?: React.MutableRefObject<{ x: number; y: number }>;
  /** When true, CardboardStereoRig controls camera rotation via gyro */
  gyroEnabled?: boolean;
  /** Optional callback to publish throttled low-res POV preview frame to `/admin` */
  onCapturePreview?: (dataUrl: string) => void;
  /** Only capture thumbnails while an operator is actively viewing `/admin` */
  capturePreviewActive?: boolean;
}

const CAM_POS_TMP = new THREE.Vector3();
const EULER_TMP = new THREE.Euler(0, 0, 0, 'YXZ');

/**
 * Multi-Mode Camera & Locomotion Rig:
 * - First-Person Game: WASD / Arrows + Mouse Drag Look + E/Space/Enter = the one next action + Gamepad + Touch
 *   (G toggles guidance, C cycles camera views)
 * - 3/4 Cutaway View: OrbitControls architectural framing scaled to Compact -> Huge lifts
 * - Overhead ToF / Live CV View: Straight-down orthographic-feel metric view
 * - Also drives `tickSimulation(dt)`, live FPS counter, and throttled POV thumbnail snapshots for `/admin`!
 */
export const CameraRig: React.FC<CameraRigProps> = ({
  inputEnabled = true,
  remoteMoveRef,
  touchMoveRef,
  gyroEnabled = false,
  onCapturePreview,
  capturePreviewActive = false,
}) => {
  const { camera, gl, scene } = useThree();
  const keysRef = useRef<Set<string>>(new Set());
  const draggingRef = useRef(false);
  const lastPointerRef = useRef({ x: 0, y: 0 });
  const fpsFramesRef = useRef(0);
  const fpsTimeRef = useRef(0);
  const previewTimerRef = useRef(0);
  const offscreenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevCameraModeRef = useRef<string>('');
  const prevLiftTypeRef = useRef<string>('');
  const cameraRun = useRef<number>();

  // Keyboard & mouse drag listeners for effortless desktop play (no intrusive pointer-lock trap!)
  useEffect(() => {
    if (!inputEnabled || remoteMoveRef) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const t = e.target;
      if (
        t instanceof HTMLInputElement ||
        t instanceof HTMLTextAreaElement ||
        t instanceof HTMLSelectElement ||
        (t instanceof HTMLElement && t.isContentEditable)
      ) {
        return;
      }
      // Focused HUD buttons own Space/Enter (native click) — don't double-fire the game action
      if (t instanceof HTMLButtonElement && (e.code === 'Space' || e.code === 'Enter')) return;
      const code = e.code;
      keysRef.current.add(code);

      const store = useGameStore.getState();
      // One key does the ONE next thing (call → step into spot → press 1 → ride again)
      if (code === 'Space' || code === 'KeyE' || code === 'Enter') {
        if (e.repeat) return;
        e.preventDefault();
        store.performNextAction();
      } else if (code === 'KeyG') {
        store.setGuidanceEnabled(!store.guidanceEnabled);
      } else if (code === 'KeyC') {
        const order = ['first_person', 'cutaway', 'overhead_tof'] as const;
        const idx = order.indexOf(store.cameraMode);
        store.setCameraMode(order[(idx + 1) % order.length]);
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        // Any other key means a person is here: drop out of attract mode
        store.notePlayerActivity('presence');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    const dom = gl.domElement;
    const onPointerDown = (e: PointerEvent) => {
      useGameStore.getState().notePlayerActivity('presence');
      if (useGameStore.getState().cameraMode !== 'first_person') return;
      draggingRef.current = true;
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!draggingRef.current) return;
      if (useGameStore.getState().cameraMode !== 'first_person') return;
      const dx = e.clientX - lastPointerRef.current.x;
      const dy = e.clientY - lastPointerRef.current.y;
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      useGameStore.getState().rotatePlayerLook(-dx * 0.0042, -dy * 0.0036);
    };
    const onPointerUp = () => {
      draggingRef.current = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    return () => {
      keysRef.current.clear();
      draggingRef.current = false;
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [gl.domElement, inputEnabled, remoteMoveRef]);

  useFrame((_, dt) => {
    const store = useGameStore.getState();

    // 1. Advance game simulation state machine & NPC steering
    store.tickSimulation(dt);

    // 2. FPS telemetry update once per second
    fpsFramesRef.current += 1;
    fpsTimeRef.current += dt;
    if (fpsTimeRef.current >= 1.0) {
      store.setFps(Math.min(120, Math.round(fpsFramesRef.current / fpsTimeRef.current)));
      fpsFramesRef.current = 0;
      fpsTimeRef.current = 0;
    }

    const spec = getLiftSpec(store.liftType);
    const mode = store.cameraMode;

    // 3. Position & orient camera based on mode
    if (mode === 'first_person') {
      // Read keyboard + virtual touch + Bluetooth VR gamepad
      let fwd = 0;
      let strafe = 0;
      const keys = keysRef.current;
      if (keys.has('KeyW') || keys.has('ArrowUp')) fwd += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) fwd -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) strafe += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) strafe -= 1;

      if (inputEnabled && touchMoveRef?.current) {
        fwd += touchMoveRef.current.y;
        strafe += touchMoveRef.current.x;
      }

      if (remoteMoveRef) {
        // Let a requested glide finish even if the stick is still deflected.
        fwd = store.snapTarget ? 0 : remoteMoveRef.current.y;
        strafe = store.snapTarget ? 0 : remoteMoveRef.current.x;
      } else if (inputEnabled) {
        const gp = pollBluetoothGamepad(dt);
        fwd += gp.moveForward;
        strafe += gp.moveStrafe;
        if (gp.snapTurnRad !== 0) {
          store.rotatePlayerLook(gp.snapTurnRad, 0);
        }
        if (gp.buttonAPressed) {
          store.performNextAction();
        }
        if (gp.buttonBPressed) {
          store.setGuidanceEnabled(!store.guidanceEnabled);
        }
      }

      if (Math.abs(fwd) > 0.05 || Math.abs(strafe) > 0.05) {
        const arch = ARCHETYPE_SPECS[personaToArchetype(store.playerPersona)];
        const speedCm = arch.walk_speed_mps * 100 * Math.min(0.06, dt);
        // Use this frame's horizontal head direction, not the 10 Hz spectator pose.
        const yaw = gyroEnabled
          ? EULER_TMP.setFromQuaternion(camera.quaternion, 'YXZ').y
          : useGameStore.getState().playerYawRad;
        // Three.js camera forward at yaw=0 is -Z (which corresponds to +y_cm into cabin!)
        const sinY = Math.sin(yaw);
        const cosY = Math.cos(yaw);
        const dxCm = (-sinY * fwd + cosY * strafe) * speedCm;
        const dyCm = (cosY * fwd + sinY * strafe) * speedCm;
        store.movePlayer(dxCm, dyCm);
      }

      const sNow = useGameStore.getState();
      const [px, , pz] = cmToThree(sNow.playerXcm, sNow.playerYcm, spec);
      const eyeH = ARCHETYPE_SPECS[personaToArchetype(sNow.playerPersona)].eye_height_m;
      CAM_POS_TMP.set(px, eyeH, pz);
      if (cameraRun.current !== sNow.runNumber) {
        cameraRun.current = sNow.runNumber;
        camera.position.copy(CAM_POS_TMP);
      } else {
        camera.position.lerp(CAM_POS_TMP, Math.min(1, dt * 16));
      }

      if (!gyroEnabled && !sNow.gyroActive) {
        EULER_TMP.set(sNow.playerPitchRad, sNow.playerYawRad, 0, 'YXZ');
        camera.quaternion.setFromEuler(EULER_TMP);
      }
    } else if (
      prevCameraModeRef.current !== mode ||
      prevLiftTypeRef.current !== store.liftType
    ) {
      const span = Math.max(spec.width_cm, spec.depth_cm) / 100;
      if (mode === 'cutaway') {
        if (document.documentElement.dataset.colab && store.scenario.id === 'two_way_exchange' && store.liftType === 'large')
          camera.position.set(-span * .65, span * 1.6 + .5, span * 1.92);
        else camera.position.set(-span * 1.45, span * 1.45 + 0.5, span * 1.55);
        camera.lookAt(0, 0.75, document.documentElement.dataset.colab ? .48 : .2);
      } else if (mode === 'overhead_tof') {
        camera.position.set(0, span * 1.95 + 1.15, 0.01);
        camera.lookAt(0, 0, 0);
      }
    }

    prevCameraModeRef.current = mode;
    prevLiftTypeRef.current = store.liftType;

    // 4. Throttled on-demand POV thumbnail capture for `/admin` (~1.25 FPS, zero gameplay FPS drop!)
    if (capturePreviewActive && onCapturePreview) {
      previewTimerRef.current += dt;
      if (previewTimerRef.current >= 0.85) {
        previewTimerRef.current = 0;
        try {
          if (!offscreenCanvasRef.current) {
            offscreenCanvasRef.current = document.createElement('canvas');
            offscreenCanvasRef.current.width = 280;
            offscreenCanvasRef.current.height = 158;
          }
          const ctx = offscreenCanvasRef.current.getContext('2d');
          if (ctx) {
            gl.render(scene, camera);
            ctx.drawImage(gl.domElement, 0, 0, 280, 158);
            const dataUrl = offscreenCanvasRef.current.toDataURL('image/jpeg', 0.58);
            if (dataUrl.length > 200) {
              onCapturePreview(dataUrl);
            }
          }
        } catch {
          // Ignore canvas readback errors on restricted contexts
        }
      }
    }
  });

  const cameraMode = useGameStore((s) => s.cameraMode);
  if (cameraMode === 'cutaway' || cameraMode === 'overhead_tof') {
    return (
      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.08}
        maxPolarAngle={cameraMode === 'overhead_tof' ? 0.25 : Math.PI / 2 - 0.04}
        target={[0, cameraMode === 'overhead_tof' ? 0 : 0.75, cameraMode === 'overhead_tof' ? 0 : 0.18]}
      />
    );
  }
  return null;
};
