import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { doorFacingYaw, getLiftSpec } from '../engine/liftSpecs';
import { useGameStore } from '../store/useGameStore';
import type { stereoLayout } from './screenFit';

export interface VrOpticsConfig {
  ipdMm: number;        // 56..72 mm (default 64)
  lensStrength: number; // -0.8..1.6 (default 0.45, 0 = flat SBS)
  vrFov: number;        // Vertical field of view, 78..128 degrees
  eyeSepPct: number;    // -10..16 (%) horizontal screen separation of the two eyeballs (default 4)
}

interface CardboardStereoRigProps {
  /** True = dual "fish eyeballs" stereo with barrel lens correction; False = single undistorted view */
  stereoActive: boolean;
  /** True = drive head look from phone gyroscope (works in BOTH VR Headset & Handheld Magic Window!) */
  gyroActive: boolean;
  optics: VrOpticsConfig & ReturnType<typeof stereoLayout>;
  /** Increment to trigger an immediate forward yaw recenter */
  recenterNonce: number;
  onGyroStateChange?: (receivingGyro: boolean) => void;
}

const LENS_K1 = 0.34;
const LENS_K2 = 0.55;

const ZEE = new THREE.Vector3(0, 0, 1);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const FWD_TMP = new THREE.Vector3();
const BASE_POS = new THREE.Vector3();
const EYE_SHIFT = new THREE.Vector3();
const EULER = new THREE.Euler();
const EULER_SYNC = new THREE.Euler(0, 0, 0, 'YXZ');
const Q0 = new THREE.Quaternion();
const Q_SCREEN = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // -PI/2 around X

const DISTORT_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Proven Cardboard v2 barrel distortion shader ("fish eyeballs") adapted from VR_Video_Streamer_Mac
// with proper Three.js r169 tone-mapping & sRGB colorspace output so colors match normal view 1:1.
const DISTORT_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D uTex;
  uniform float uK1;
  uniform float uK2;
  uniform float uNorm;
  uniform float uVignette;
  uniform float uEyeAspect;
  uniform float uEyeScale;
  uniform float uOffsetX;

  void main() {
    vec2 p = (vUv * 2.0 - 1.0) - vec2(uOffsetX, 0.0);
    vec2 circ = vec2(
      p.x * max(1.0, uEyeAspect),
      p.y * max(1.0, 1.0 / max(0.001, uEyeAspect))
    ) / max(0.2, uEyeScale);
    float r = length(circ);
    if (r >= 1.0) {
      gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
      return;
    }
    float r2 = r * r;
    float f = (1.0 + uK1 * r2 + uK2 * r2 * r2) / uNorm;
    vec2 suv = circ * f * 0.5 + 0.5;
    if (suv.x <= 0.001 || suv.x >= 0.999 || suv.y <= 0.001 || suv.y >= 0.999) {
      gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
      return;
    }
    float vig = mix(1.0, smoothstep(1.0, 0.88, r), uVignette);
    vec4 texel = texture2D(uTex, suv);
    gl_FragColor = vec4(texel.rgb * vig, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function getScreenAngleDeg(): number {
  if (typeof window === 'undefined') return 0;
  if (window.screen?.orientation && typeof window.screen.orientation.angle === 'number') {
    return window.screen.orientation.angle;
  }
  const legacy = (window as unknown as { orientation?: number }).orientation;
  return typeof legacy === 'number' ? legacy : 0;
}

/**
 * Dedicated stereo render loop mounted only while `stereoActive === true`.
 * Registering `useFrame(..., 1)` on mount tells R3F to skip its redundant default
 * full-screen render pass, saving 1 full 3D pass per frame.
 */
/**
 * Requests iOS Safari Motion & Orientation permission (no-op returning granted: true
 * on Android Chrome / desktop browsers that don't require an explicit prompt).
 */
export async function requestGyroPermission(): Promise<{ granted: boolean; reason?: string }> {
  if (typeof window === 'undefined') return { granted: false, reason: 'SSR' };
  if (!window.isSecureContext || typeof DeviceOrientationEvent === 'undefined')
    return { granted: false, reason: 'Head tracking requires HTTPS and a motion sensor.' };
  const DOE =
    typeof DeviceOrientationEvent !== 'undefined'
      ? (DeviceOrientationEvent as unknown as {
          requestPermission?: () => Promise<'granted' | 'denied'>;
        })
      : null;
  if (DOE && typeof DOE.requestPermission === 'function') {
    try {
      const res = await DOE.requestPermission();
      if (res === 'granted') return { granted: true };
      return {
        granted: false,
        reason: 'Motion permission denied in Safari. Allow Motion & Orientation Access or open via HTTPS.',
      };
    } catch {
      return {
        granted: false,
        reason: window.isSecureContext
          ? 'Could not enable iOS gyroscope permission.'
          : 'iPhone Safari requires trusted HTTPS (https://...:5173/vr) for gyroscope access.',
      };
    }
  }
  return { granted: true };
}

interface StereoRenderPassProps {
  gyroActive: boolean;
  gotGyroRef: React.MutableRefObject<boolean>;
  yawOffsetRef: React.MutableRefObject<THREE.Quaternion>;
  deviceQuatRef: React.MutableRefObject<THREE.Quaternion>;
  optics: CardboardStereoRigProps['optics'];
  distPipeline: {
    distScene: THREE.Scene;
    distCam: THREE.OrthographicCamera;
    distMat: THREE.ShaderMaterial;
  };
  targetRef: React.MutableRefObject<THREE.WebGLRenderTarget | null>;
}

const StereoRenderPass: React.FC<StereoRenderPassProps> = ({
  gyroActive,
  gotGyroRef,
  yawOffsetRef,
  deviceQuatRef,
  optics,
  distPipeline,
  targetRef,
}) => {
  const { gl, scene, camera, size } = useThree();

  useFrame(() => {
    // Re-apply latest gyro orientation immediately before rendering Left/Right eyes
    if (gyroActive && gotGyroRef.current) {
      camera.quaternion.multiplyQuaternions(yawOffsetRef.current, deviceQuatRef.current);
    }
    if (gl.getContext().isContextLost()) return;
    const target = targetRef.current;
    const persp = camera as THREE.PerspectiveCamera;
    const w = size.width;
    const h = size.height;
    const halfW = Math.floor(w / 2);

    BASE_POS.copy(camera.position);
    const halfIpd = (optics.ipdMm / 1000) * 0.5;

    persp.fov = optics.vrFov;
    persp.aspect = target ? 1.0 : halfW / Math.max(1, h);
    persp.updateProjectionMatrix();

    const { offsetNdc, eyeScale } = optics;
    distPipeline.distMat.uniforms.uEyeScale.value = eyeScale;

    // Composite each eye before drawing the next. Reuse the color/depth
    // buffers, and keep a direct stereo path during resize and recovery.
    const autoClear = gl.autoClear;
    try {
      for (let eye = 0; eye < 2; eye++) {
        const x = eye === 0 ? 0 : halfW;
        const width = eye === 0 ? halfW : w - halfW;
        EYE_SHIFT.set(eye === 0 ? -halfIpd : halfIpd, 0, 0).applyQuaternion(camera.quaternion);
        camera.position.copy(BASE_POS).add(EYE_SHIFT);
        camera.updateMatrixWorld();
        if (target) {
          gl.setScissorTest(false);
          gl.setRenderTarget(target);
          gl.autoClear = true;
          gl.render(scene, camera);
          distPipeline.distMat.uniforms.uTex.value = target.texture;
          distPipeline.distMat.uniforms.uEyeAspect.value = width / Math.max(1, h);
          distPipeline.distMat.uniforms.uOffsetX.value = eye === 0 ? -offsetNdc : offsetNdc;
          // Force the shared sampler to refresh for the second pass.
          distPipeline.distMat.uniformsNeedUpdate = true;
        }
        gl.setRenderTarget(null);
        gl.setViewport(x, 0, width, h);
        gl.setScissor(x, 0, width, h);
        gl.setScissorTest(true);
        gl.autoClear = true;
        if (target) gl.render(distPipeline.distScene, distPipeline.distCam);
        else gl.render(scene, camera);
      }
    } finally {
      camera.position.copy(BASE_POS);
      camera.updateMatrixWorld();
      gl.setRenderTarget(null);
      gl.setScissorTest(false);
      gl.setViewport(0, 0, w, h);
      gl.autoClear = autoClear;
    }
  }, 1);

  return null;
};

/**
 * Battle-tested Cardboard VR Optical & Gyroscope Rig (iOS Safari + Android Chrome).
 * Caps stereo render targets at 1.5x DPR, skips R3F default pass via priority-1 StereoRenderPass,
 * and samples head orientation for the desktop spectator.
 */
export const CardboardStereoRig: React.FC<CardboardStereoRigProps> = ({
  stereoActive,
  gyroActive,
  optics,
  recenterNonce,
  onGyroStateChange,
}) => {
  const { gl, camera, size } = useThree();

  const deviceQuatRef = useRef(new THREE.Quaternion());
  const yawOffsetRef = useRef(new THREE.Quaternion());
  const gotGyroRef = useRef(false);
  const calibratedRun = useRef<number>();
  const lastRecenterNonceRef = useRef(recenterNonce);
  const poseSyncAccumRef = useRef(0);

  const recenterNow = () => {
    if (!gotGyroRef.current) return;
    FWD_TMP.set(0, 0, -1).applyQuaternion(deviceQuatRef.current);
    // A phone lying flat has no stable horizontal heading. Retry once upright.
    if (Math.hypot(FWD_TMP.x, FWD_TMP.z) < 0.02) {
      calibratedRun.current = undefined;
      return;
    }
    const s = useGameStore.getState();
    const target = doorFacingYaw(getLiftSpec(s.liftType), s.playerXcm, s.playerYcm);
    const heading = Math.atan2(-FWD_TMP.x, -FWD_TMP.z);
    yawOffsetRef.current.setFromAxisAngle(Y_AXIS, target - heading);
    calibratedRun.current = s.runNumber;
  };

  // Trigger recenter whenever user taps Recenter button
  useEffect(() => {
    if (recenterNonce !== lastRecenterNonceRef.current) {
      lastRecenterNonceRef.current = recenterNonce;
      recenterNow();
    }
  }, [recenterNonce]);

  // Listen to DeviceOrientationEvent (+ Android `deviceorientationabsolute` fallback)
  useEffect(() => {
    if (!gyroActive) {
      gotGyroRef.current = false;
      calibratedRun.current = undefined;
      useGameStore.getState().setGyroActive(false);
      onGyroStateChange?.(false);
      return;
    }

    let gotStandardEvent = false;
    let orientTimer: number | null = null;

    const handleOrientation = (e: DeviceOrientationEvent, isAbsolute: boolean) => {
      const hasAlpha = typeof e.alpha === 'number' && Number.isFinite(e.alpha);
      const hasBeta = typeof e.beta === 'number' && Number.isFinite(e.beta);
      const hasGamma = typeof e.gamma === 'number' && Number.isFinite(e.gamma);
      if (!hasAlpha && !hasBeta && !hasGamma) return;

      if (!isAbsolute) {
        gotStandardEvent = true;
      } else if (gotStandardEvent) {
        // Avoid mixing duplicate `deviceorientation` + `deviceorientationabsolute` streams
        return;
      }

      const alpha = THREE.MathUtils.degToRad(hasAlpha ? e.alpha! : 0);
      const beta = THREE.MathUtils.degToRad(hasBeta ? e.beta! : 0);
      const gamma = THREE.MathUtils.degToRad(hasGamma ? e.gamma! : 0);
      const orient = THREE.MathUtils.degToRad(getScreenAngleDeg());

      EULER.set(beta, alpha, -gamma, 'YXZ');
      deviceQuatRef.current.setFromEuler(EULER);
      deviceQuatRef.current.multiply(Q_SCREEN);
      deviceQuatRef.current.multiply(Q0.setFromAxisAngle(ZEE, -orient));

      if (!gotGyroRef.current) {
        gotGyroRef.current = true;
        useGameStore.getState().setGyroActive(true);
        onGyroStateChange?.(true);
      }
    };

    const onStd = (e: Event) => handleOrientation(e as DeviceOrientationEvent, false);
    const onAbs = (e: Event) => handleOrientation(e as DeviceOrientationEvent, true);
    const onScreenRotate = () => {
      if (orientTimer !== null) window.clearTimeout(orientTimer);
      orientTimer = window.setTimeout(() => {
        recenterNow();
      }, 250);
    };

    window.addEventListener('deviceorientation', onStd, true);
    window.addEventListener('deviceorientationabsolute', onAbs, true);
    window.addEventListener('orientationchange', onScreenRotate);
    window.screen?.orientation?.addEventListener?.('change', onScreenRotate);

    return () => {
      window.removeEventListener('deviceorientation', onStd, true);
      window.removeEventListener('deviceorientationabsolute', onAbs, true);
      window.removeEventListener('orientationchange', onScreenRotate);
      window.screen?.orientation?.removeEventListener?.('change', onScreenRotate);
      if (orientTimer !== null) window.clearTimeout(orientTimer);
    };
  }, [gyroActive, onGyroStateChange]);

  // Post-processing barrel-distortion quad scene
  const distPipeline = useMemo(() => {
    const distScene = new THREE.Scene();
    const distCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const distMat = new THREE.ShaderMaterial({
      uniforms: {
        uTex: { value: null },
        uK1: { value: LENS_K1 * 0.5 },
        uK2: { value: LENS_K2 * 0.5 },
        uNorm: { value: 1 + (LENS_K1 + LENS_K2) * 0.5 },
        uVignette: { value: 1.0 },
        uEyeAspect: { value: 1.0 },
        uEyeScale: { value: 0.84 },
        uOffsetX: { value: 0.0 },
      },
      vertexShader: DISTORT_VERTEX,
      fragmentShader: DISTORT_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), distMat);
    distScene.add(quad);
    return { distScene, distCam, distMat, quad };
  }, []);

  const targetRef = useRef<THREE.WebGLRenderTarget | null>(null);
  useEffect(() => {
    if (!stereoActive) {
      gl.setRenderTarget(null);
      gl.setScissorTest(false);
      gl.setViewport(0, 0, size.width, size.height);
      const persp = camera as THREE.PerspectiveCamera;
      persp.fov = 72;
      persp.aspect = size.width / Math.max(1, size.height);
      persp.updateProjectionMatrix();
      return;
    }

    const dpr = gl.getPixelRatio();
    const side = Math.max(64, Math.floor(Math.min(size.width / 2, size.height) * dpr * 1.15));
    const target = new THREE.WebGLRenderTarget(side, side, {
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, samples: 0,
    });
    targetRef.current = target;
    return () => {
      targetRef.current = null;
      distPipeline.distMat.uniforms.uTex.value = null;
      target.dispose();
    };
  }, [stereoActive, size.width, size.height, gl, camera, distPipeline]);

  // Dispose distortion pipeline on unmount
  useEffect(() => {
    return () => {
      distPipeline.quad.geometry.dispose();
      distPipeline.distMat.dispose();
    };
  }, [distPipeline]);

  // Update lens distortion uniforms whenever optics change
  useEffect(() => {
    const k1 = LENS_K1 * optics.lensStrength;
    const k2 = LENS_K2 * optics.lensStrength;
    distPipeline.distMat.uniforms.uK1.value = k1;
    distPipeline.distMat.uniforms.uK2.value = k2;
    distPipeline.distMat.uniforms.uNorm.value = Math.max(1, 1 + k1 + k2);
    // Keep soft circular "fish eyeball" vignette whenever lens correction is enabled
    distPipeline.distMat.uniforms.uVignette.value = Math.abs(optics.lensStrength) > 0.02 ? 1.0 : 0.0;
  }, [optics.lensStrength, distPipeline]);

  useFrame((_, dt) => {
    // 1. Apply recentered gyroscope quaternion when live sensor data is arriving
    if (gyroActive && gotGyroRef.current) {
      // A replay can reuse the same scenario and the same sensor sample.
      // Calibrate once per new spawn, before walking, gaze and stereo rendering.
      if (calibratedRun.current !== useGameStore.getState().runNumber) recenterNow();
      camera.quaternion.multiplyQuaternions(yawOffsetRef.current, deviceQuatRef.current);

      // Include roll so that tilting the headset also tilts the spectator view.
      poseSyncAccumRef.current += dt;
      if (poseSyncAccumRef.current >= 0.05) {
        poseSyncAccumRef.current = 0;
        EULER_SYNC.setFromQuaternion(camera.quaternion, 'YXZ');
        const st = useGameStore.getState();
        st.setPlayerPose(st.playerXcm, st.playerYcm, EULER_SYNC.y, EULER_SYNC.x, EULER_SYNC.z);
      }
    }
  }, -1); // Set head direction before CameraRig computes this frame's walking vector.

  if (!stereoActive) return null;
  return (
    <StereoRenderPass
      gyroActive={gyroActive}
      gotGyroRef={gotGyroRef}
      yawOffsetRef={yawOffsetRef}
      deviceQuatRef={deviceQuatRef}
      optics={optics}
      distPipeline={distPipeline}
      targetRef={targetRef}
    />
  );
};
