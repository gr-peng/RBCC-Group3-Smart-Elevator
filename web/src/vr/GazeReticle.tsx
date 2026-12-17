import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

export interface GazeState {
  targetLabel: string | null;
  progress: number; // 0..1
}

interface GazeReticleProps {
  enabled: boolean;
  dwellSeconds?: number;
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

const GAZE_DIR = new THREE.Vector3();

/**
 * Tier-2 Hands-Free VR Gaze Dwell Raycaster (`1.2 s` default) + 3D Camera-Parented Reticle.
 * Parented directly to the Three.js camera (with `scene.add(camera)`) so BOTH eyes render
 * the reticle cleanly through the Cardboard barrel-lens distortion pass with zero stereo mismatch!
 */
export const GazeReticle: React.FC<GazeReticleProps> = ({
  enabled,
  dwellSeconds = 1.2,
  onGazeStateChange,
}) => {
  const { camera, scene } = useThree();
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const currentTargetRef = useRef<THREE.Object3D | null>(null);
  const dwellRef = useRef(0);
  const firedRef = useRef(false);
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

  // Attach reticle to camera and ensure camera is in scene graph (same trick as VR_Video_Streamer_Mac)
  useEffect(() => {
    if (!enabled) {
      camera.remove(reticleMesh);
      return;
    }
    const cameraWasInScene = scene.children.includes(camera);
    if (!cameraWasInScene) scene.add(camera);
    camera.add(reticleMesh);

    return () => {
      camera.remove(reticleMesh);
      if (!cameraWasInScene) scene.remove(camera);
    };
  }, [enabled, camera, scene, reticleMesh]);

  useEffect(() => {
    return () => {
      reticleMesh.geometry.dispose();
      (reticleMesh.material as THREE.ShaderMaterial).dispose();
    };
  }, [reticleMesh]);

  useFrame((_, dt) => {
    if (!enabled) return;

    // Throttle expensive scene-wide raycasts to ~15 Hz while advancing dwell smoothly at 60 Hz
    rayAccumRef.current += dt;
    let interactObj = currentTargetRef.current;

    if (rayAccumRef.current >= 0.066) {
      rayAccumRef.current = 0;
      GAZE_DIR.set(0, 0, -1).applyQuaternion(camera.quaternion);
      raycaster.set(camera.position, GAZE_DIR);
      raycaster.far = 5.5;
      const hits = raycaster.intersectObjects(scene.children, true);

      interactObj = null;
      for (let i = 0; i < hits.length; i++) {
        if (hits[i].object === reticleMesh) continue;
        let cur: THREE.Object3D | null = hits[i].object;
        while (cur) {
          if (cur.userData?.vrInteract) {
            interactObj = cur;
            break;
          }
          cur = cur.parent;
        }
        if (interactObj) break;
      }
    }

    const mat = reticleMesh.material as THREE.ShaderMaterial;

    if (interactObj && interactObj === currentTargetRef.current) {
      mat.uniforms.uHovering.value = 1.0;
      if (!firedRef.current) {
        dwellRef.current = Math.min(dwellSeconds, dwellRef.current + dt);
        const progress = dwellRef.current / dwellSeconds;
        mat.uniforms.uProgress.value = progress;
        if (progress >= 1) {
          firedRef.current = true;
          mat.uniforms.uProgress.value = 0;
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
      mat.uniforms.uHovering.value = interactObj ? 1.0 : 0.0;
      mat.uniforms.uProgress.value = 0;
      const nextLabel = interactObj?.userData?.vrInteract?.label ?? null;
      if (lastReportRef.current.targetLabel !== nextLabel || lastReportRef.current.progress !== 0) {
        lastReportRef.current = { targetLabel: nextLabel, progress: 0 };
        onGazeStateChange?.(lastReportRef.current);
      }
    }
  });

  return null;
};
