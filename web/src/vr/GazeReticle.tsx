import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { getLiftSpec, type LiftClassId } from '../engine/liftSpecs';
import { useGameStore } from '../store/useGameStore';
import { threeToCm } from '../types/contract';

export interface GazeState {
  targetLabel: string | null;
  progress: number; // 0..1
}

interface GazeReticleProps {
  enabled: boolean;
  dwellSeconds?: number;
  liftType?: LiftClassId;
  onFloorMove?: (xCm: number, yCm: number) => void;
  onGazeStateChange?: (state: GazeState) => void;
}

const RETICLE_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Crisp 3D camera-mounted reticle + radial dwell progress ring rendered INSIDE the stereo
// barrel-distortion pass (matching VR_Video_Streamer_Mac so both eyes fuse cleanly!).
const RETICLE_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  uniform float uProgress;
  uniform float uHovering;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);

    // Tiny center dot
    float dotMask = smoothstep(0.18, 0.12, r);
    // Outer ring border
    float ringBand = smoothstep(0.86, 0.78, r) * smoothstep(0.48, 0.56, r);

    // Clockwise sweep from 12 o'clock
    float angle = atan(p.x, p.y); // -PI..PI, 0 at top
    float normAngle = mod(angle, 6.2831853) / 6.2831853;
    float sweep = step(normAngle, uProgress);

    vec3 yellow = vec3(0.98, 0.94, 0.54); // #FAF089
    vec3 dark = vec3(0.08, 0.08, 0.09);

    float activeRing = ringBand * sweep * step(0.01, uProgress);
    float subtleRing = ringBand * 0.28 * uHovering;
    float alpha = clamp(dotMask * 0.92 + activeRing * 0.95 + subtleRing, 0.0, 1.0);
    if (alpha < 0.02) discard;

    vec3 col = mix(dark, yellow, clamp(dotMask + activeRing, 0.0, 1.0));
    gl_FragColor = vec4(col, alpha);
  }
`;

// Crisp 3D floor gaze-move marker: outer pulsing ring + clockwise dwell fill sweep
const FLOOR_MARKER_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  uniform float uProgress;
  uniform float uTime;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float pulse = 0.85 + 0.15 * sin(uTime * 4.5);

    float outerRing = smoothstep(0.96, 0.90, r) * smoothstep(0.76, 0.82, r);
    float innerDot = smoothstep(0.24, 0.16, r);
    float fillDisc = smoothstep(0.78, 0.72, r) * 0.22;

    float angle = atan(p.x, p.y);
    float normAngle = mod(angle, 6.2831853) / 6.2831853;
    float sweep = step(normAngle, uProgress) * step(0.01, uProgress);
    float sweepRing = smoothstep(0.78, 0.73, r) * smoothstep(0.45, 0.50, r) * sweep;

    vec3 yellow = vec3(0.98, 0.94, 0.54);
    vec3 white = vec3(1.0, 1.0, 0.92);
    float alpha = clamp(outerRing * 0.88 * pulse + innerDot * 0.85 + fillDisc + sweepRing * 0.95, 0.0, 1.0);
    if (alpha < 0.02) discard;

    vec3 col = mix(yellow, white, clamp(sweepRing * 0.5 + innerDot * 0.35, 0.0, 1.0));
    gl_FragColor = vec4(col, alpha);
  }
`;

const GAZE_DIR = new THREE.Vector3();
const FLOOR_ANCHOR_TMP = new THREE.Vector3();

/**
 * Tier-2 Hands-Free VR Gaze Dwell Raycaster + 3D Camera Reticle + Live Floor Teleport Circle.
 * Staring at buttons, YOUR SPOT, or player shift rings triggers them immediately;
 * staring anywhere on a valid lobby or open-cabin floor spawns a live circle and moves there.
 */
export const GazeReticle: React.FC<GazeReticleProps> = ({
  enabled,
  dwellSeconds = 0.95,
  liftType,
  onFloorMove,
  onGazeStateChange,
}) => {
  const { camera, scene } = useThree();
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const currentTargetRef = useRef<THREE.Object3D | null>(null);
  const floorAnchorRef = useRef<THREE.Vector3 | null>(null);
  const floorPointCmRef = useRef<[number, number] | null>(null);
  const floorLabelRef = useRef<string>('Move Here');
  const dwellRef = useRef(0);
  const firedRef = useRef(false);
  const floorCooldownRef = useRef(0);
  const lastReportRef = useRef<GazeState>({ targetLabel: null, progress: 0 });
  const rayAccumRef = useRef(0);

  // Build 3D camera-mounted reticle plane
  const reticleMesh = useMemo(() => {
    const geo = new THREE.PlaneGeometry(0.085, 0.085);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uProgress: { value: 0 },
        uHovering: { value: 0 },
      },
      vertexShader: RETICLE_VERTEX,
      fragmentShader: RETICLE_FRAGMENT,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, 0, -1.35);
    mesh.renderOrder = 999;
    mesh.frustumCulled = false;
    return mesh;
  }, []);

  // Build 3D floor gaze-teleport circle added to the world scene
  const floorMarkerMesh = useMemo(() => {
    const geo = new THREE.PlaneGeometry(0.54, 0.54);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uProgress: { value: 0 },
        uTime: { value: 0 },
      },
      vertexShader: RETICLE_VERTEX,
      fragmentShader: FLOOR_MARKER_FRAGMENT,
      transparent: true,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.visible = false;
    mesh.renderOrder = 40;
    return mesh;
  }, []);

  // Attach reticle to camera and floor marker to scene
  useEffect(() => {
    if (!enabled) {
      camera.remove(reticleMesh);
      scene.remove(floorMarkerMesh);
      floorMarkerMesh.visible = false;
      return;
    }
    const cameraWasInScene = scene.children.includes(camera);
    if (!cameraWasInScene) scene.add(camera);
    camera.add(reticleMesh);
    scene.add(floorMarkerMesh);

    return () => {
      camera.remove(reticleMesh);
      scene.remove(floorMarkerMesh);
      if (!cameraWasInScene) scene.remove(camera);
    };
  }, [enabled, camera, scene, reticleMesh, floorMarkerMesh]);

  useEffect(() => {
    return () => {
      reticleMesh.geometry.dispose();
      (reticleMesh.material as THREE.ShaderMaterial).dispose();
      floorMarkerMesh.geometry.dispose();
      (floorMarkerMesh.material as THREE.ShaderMaterial).dispose();
    };
  }, [reticleMesh, floorMarkerMesh]);

  useFrame((state, dt) => {
    if (!enabled) return;

    const floorMat = floorMarkerMesh.material as THREE.ShaderMaterial;
    floorMat.uniforms.uTime.value = state.clock.getElapsedTime();

    if (floorCooldownRef.current > 0) {
      floorCooldownRef.current = Math.max(0, floorCooldownRef.current - dt);
    }

    // Throttle scene-wide raycasts to ~15 Hz while advancing dwell smoothly at 60 Hz
    rayAccumRef.current += dt;
    let interactObj = currentTargetRef.current;

    if (rayAccumRef.current >= 0.066) {
      rayAccumRef.current = 0;
      GAZE_DIR.set(0, 0, -1).applyQuaternion(camera.quaternion);
      raycaster.set(camera.position, GAZE_DIR);
      raycaster.far = 5.5;
      const hits = raycaster.intersectObjects(scene.children, true);

      interactObj = null;
      let floorHit: { point: THREE.Vector3; kind: 'cabin' | 'lobby' } | null = null;

      for (let i = 0; i < hits.length; i++) {
        const hit = hits[i];
        if (hit.object === reticleMesh || hit.object === floorMarkerMesh) continue;
        let cur: THREE.Object3D | null = hit.object;
        while (cur) {
          if (cur.userData?.vrInteract) {
            interactObj = cur;
            break;
          }
          if (
            !floorHit &&
            onFloorMove &&
            liftType &&
            hit.distance >= 0.55 &&
            hit.distance <= 4.2 &&
            (cur.userData?.vrWalkableFloor === 'cabin' || cur.userData?.vrWalkableFloor === 'lobby')
          ) {
            floorHit = { point: hit.point, kind: cur.userData.vrWalkableFloor };
          }
          cur = cur.parent;
        }
        if (interactObj) break;
      }

      // If no interactive button/ring is targeted, check walkable floor teleport validity
      if (!interactObj && floorHit && liftType && onFloorMove && floorCooldownRef.current <= 0) {
        const gs = useGameStore.getState();
        const spec = getLiftSpec(liftType);
        const [xCm, yCm] = threeToCm(floorHit.point.x, floorHit.point.z, spec);
        const lobbyStatus = gs.guidanceFrame?.lobby_status ?? 'CLEAR';
        const canMoveLobby = !gs.playerInCabin && floorHit.kind === 'lobby' && yCm <= -18;
        const canMoveCabin =
          floorHit.kind === 'cabin' &&
          (gs.playerInCabin ||
            (gs.phase === 'doors_open' && gs.doorOpenProgress > 0.5 && lobbyStatus !== 'FULL'));

        if (gs.phase !== 'debrief' && !gs.paused && (canMoveLobby || canMoveCabin)) {
          FLOOR_ANCHOR_TMP.set(floorHit.point.x, 0.014, floorHit.point.z);
          floorMarkerMesh.position.copy(FLOOR_ANCHOR_TMP);
          floorMarkerMesh.visible = true;
          floorLabelRef.current =
            floorHit.kind === 'cabin' && !gs.playerInCabin ? 'Move Into Lift' : 'Move Here';

          if (
            !floorAnchorRef.current ||
            floorAnchorRef.current.distanceTo(FLOOR_ANCHOR_TMP) > 0.34
          ) {
            floorAnchorRef.current = FLOOR_ANCHOR_TMP.clone();
            dwellRef.current = 0;
            firedRef.current = false;
          }
          floorPointCmRef.current = [xCm, yCm];
        } else {
          floorMarkerMesh.visible = false;
          floorAnchorRef.current = null;
          floorPointCmRef.current = null;
        }
      } else {
        floorMarkerMesh.visible = false;
        floorAnchorRef.current = null;
        floorPointCmRef.current = null;
      }
    }

    const mat = reticleMesh.material as THREE.ShaderMaterial;

    // Priority 1: interactive 3D target (buttons, YOUR SPOT, shift ring, board-lift circle)
    if (interactObj) {
      floorMarkerMesh.visible = false;
      floorMat.uniforms.uProgress.value = 0;
      if (interactObj === currentTargetRef.current) {
        mat.uniforms.uHovering.value = 1.0;
        if (!firedRef.current) {
          dwellRef.current = Math.min(dwellSeconds, dwellRef.current + dt);
          const progress = dwellRef.current / dwellSeconds;
          mat.uniforms.uProgress.value = progress;
          if (progress >= 1) {
            firedRef.current = true;
            mat.uniforms.uProgress.value = 0;
            floorCooldownRef.current = 0.7;
            try {
              interactObj.userData.vrInteract.onTrigger?.();
            } catch {
              // ignore
            }
          }
          const label = interactObj.userData.vrInteract.label ?? 'Interact';
          if (
            Math.abs(progress - lastReportRef.current.progress) > 0.05 ||
            label !== lastReportRef.current.targetLabel
          ) {
            lastReportRef.current = { targetLabel: label, progress };
            onGazeStateChange?.(lastReportRef.current);
          }
        }
      } else {
        currentTargetRef.current = interactObj;
        dwellRef.current = 0;
        firedRef.current = false;
        mat.uniforms.uHovering.value = 1.0;
        mat.uniforms.uProgress.value = 0;
        const nextLabel = interactObj.userData?.vrInteract?.label ?? null;
        if (lastReportRef.current.targetLabel !== nextLabel || lastReportRef.current.progress !== 0) {
          lastReportRef.current = { targetLabel: nextLabel, progress: 0 };
          onGazeStateChange?.(lastReportRef.current);
        }
      }
      return;
    }

    // Priority 2: walkable floor gaze-teleport circle
    currentTargetRef.current = null;
    if (floorAnchorRef.current && floorPointCmRef.current && onFloorMove) {
      mat.uniforms.uHovering.value = 1.0;
      if (!firedRef.current) {
        dwellRef.current = Math.min(dwellSeconds, dwellRef.current + dt);
        const progress = dwellRef.current / dwellSeconds;
        mat.uniforms.uProgress.value = progress;
        floorMat.uniforms.uProgress.value = progress;
        if (progress >= 1) {
          firedRef.current = true;
          floorCooldownRef.current = 0.85;
          mat.uniforms.uProgress.value = 0;
          floorMat.uniforms.uProgress.value = 0;
          floorMarkerMesh.visible = false;
          const [tx, ty] = floorPointCmRef.current;
          floorAnchorRef.current = null;
          floorPointCmRef.current = null;
          try {
            onFloorMove(tx, ty);
          } catch {
            // ignore
          }
        }
        const label = floorLabelRef.current;
        if (
          Math.abs(progress - lastReportRef.current.progress) > 0.05 ||
          label !== lastReportRef.current.targetLabel
        ) {
          lastReportRef.current = { targetLabel: label, progress };
          onGazeStateChange?.(lastReportRef.current);
        }
      }
      return;
    }

    // Idle
    dwellRef.current = 0;
    firedRef.current = false;
    mat.uniforms.uHovering.value = 0.0;
    mat.uniforms.uProgress.value = 0;
    floorMat.uniforms.uProgress.value = 0;
    if (lastReportRef.current.targetLabel !== null || lastReportRef.current.progress !== 0) {
      lastReportRef.current = { targetLabel: null, progress: 0 };
      onGazeStateChange?.(lastReportRef.current);
    }
  });

  return null;
};
