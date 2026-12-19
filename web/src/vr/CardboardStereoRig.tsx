import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { doorFacingYaw, getLiftSpec } from '../engine/liftSpecs';
import { useGameStore } from '../store/useGameStore';

export interface VrOpticsConfig {
  ipdMm: number;        // 56..72 mm (default 64)
  lensStrength: number; // -0.8..1.6 (default 0.28, 0 = flat SBS)
  vrFov: number;        // Vertical field of view, 78..128 degrees
}

interface CardboardStereoRigProps {
  /** True = dual "fish eyeballs" stereo with barrel lens correction; False = single undistorted view */
  stereoActive: boolean;
  /** True = drive head look from phone gyroscope (works in BOTH VR Headset & Handheld Magic Window!) */
  gyroActive: boolean;
  optics: VrOpticsConfig;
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

  void main() {
    vec2 uv = vUv * 2.0 - 1.0;
    float r2 = dot(uv, uv);
    float f = (1.0 + uK1 * r2 + uK2 * r2 * r2) / uNorm;
    vec2 suv = uv * f * 0.5 + 0.5;
    if (suv.x <= 0.001 || suv.x >= 0.999 || suv.y <= 0.001 || suv.y >= 0.999) {
      gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
      return;
    }
    float vig = mix(1.0, 1.0 - smoothstep(0.98, 1.12, length(uv)), uVignette);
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
  optics: VrOpticsConfig;
  distPipeline: {
    distScene: THREE.Scene;
    distCam: THREE.OrthographicCamera;
    distMat: THREE.ShaderMaterial;
  };
  targetsRef: React.MutableRefObject<{
    rtL: THREE.WebGLRenderTarget;
    rtR: THREE.WebGLRenderTarget;
  } | null>;
}

const StereoRenderPass: React.FC<StereoRenderPassProps> = ({
  gyroActive,
  gotGyroRef,
  yawOffsetRef,
  deviceQuatRef,
  optics,
  distPipeline,
  targetsRef,
}) => {
  const { gl, scene, camera, size } = useThree();

  useFrame(() => {
    // Re-apply latest gyro orientation immediately before rendering Left/Right eyes
    if (gyroActive && gotGyroRef.current) {
      camera.quaternion.multiplyQuaternions(yawOffsetRef.current, deviceQuatRef.current);
    }
    if (!targetsRef.current) return;

    const { rtL, rtR } = targetsRef.current;
    const persp = camera as THREE.PerspectiveCamera;
    const w = size.width;
    const h = size.height;
    const halfW = Math.floor(w / 2);

    BASE_POS.copy(camera.position);
    const halfIpd = (optics.ipdMm / 1000) * 0.5;

    persp.fov = optics.vrFov;
    persp.aspect = halfW / Math.max(1, h);
    persp.updateProjectionMatrix();

    EYE_SHIFT.set(-halfIpd, 0, 0).applyQuaternion(camera.quaternion);
    camera.position.copy(BASE_POS).add(EYE_SHIFT);
    camera.updateMatrixWorld();
    gl.setScissorTest(false);
    gl.setRenderTarget(rtL);
    gl.clear();
    gl.render(scene, camera);

    EYE_SHIFT.set(halfIpd, 0, 0).applyQuaternion(camera.quaternion);
    camera.position.copy(BASE_POS).add(EYE_SHIFT);
    camera.updateMatrixWorld();
    gl.setRenderTarget(rtR);
    gl.clear();
    gl.render(scene, camera);

    camera.position.copy(BASE_POS);
    camera.updateMatrixWorld();

    gl.setRenderTarget(null);
    gl.setScissorTest(true);
    gl.autoClear = false;
    gl.setClearColor('#000000', 1);
    gl.clear();

    distPipeline.distMat.uniforms.uTex.value = rtL.texture;
    gl.setViewport(0, 0, halfW, h);
    gl.setScissor(0, 0, halfW, h);
    gl.render(distPipeline.distScene, distPipeline.distCam);

    distPipeline.distMat.uniforms.uTex.value = rtR.texture;
    gl.setViewport(halfW, 0, w - halfW, h);
    gl.setScissor(halfW, 0, w - halfW, h);
    gl.render(distPipeline.distScene, distPipeline.distCam);

    gl.setScissorTest(false);
    gl.autoClear = true;
  }, 1);

  return null;
};

/**
 * Battle-tested Cardboard VR Optical & Gyroscope Rig (iOS Safari + Android Chrome).
 * Caps stereo render targets at 1.5x DPR, skips R3F default pass via priority-1 StereoRenderPass,
 * and throttles telemetry pose sync to 10 Hz.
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

  // Allocate supersampled offscreen eye render targets (1.15x so barrel center stays sharp)
  const targetsRef = useRef<{ rtL: THREE.WebGLRenderTarget; rtR: THREE.WebGLRenderTarget } | null>(
    null,
  );

  useEffect(() => {
    if (!stereoActive) {
      if (targetsRef.current) {
        targetsRef.current.rtL.dispose();
        targetsRef.current.rtR.dispose();
        targetsRef.current = null;
      }
      gl.setRenderTarget(null);
      gl.setScissorTest(false);
      gl.setViewport(0, 0, size.width, size.height);
      const persp = camera as THREE.PerspectiveCamera;
      persp.fov = 72;
      persp.aspect = size.width / Math.max(1, size.height);
      persp.updateProjectionMatrix();
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const tw = Math.max(64, Math.floor((size.width / 2) * dpr));
    const th = Math.max(64, Math.floor(size.height * dpr));
    if (targetsRef.current) {
      targetsRef.current.rtL.dispose();
      targetsRef.current.rtR.dispose();
    }
    const opts: THREE.RenderTargetOptions = {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      samples: 0,
    };
    targetsRef.current = {
      rtL: new THREE.WebGLRenderTarget(tw, th, opts),
      rtR: new THREE.WebGLRenderTarget(tw, th, opts),
    };

    return () => {
      if (targetsRef.current) {
        targetsRef.current.rtL.dispose();
        targetsRef.current.rtR.dispose();
        targetsRef.current = null;
      }
    };
  }, [stereoActive, size.width, size.height, gl, camera]);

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
    // Cover more of the lens before the corner fade begins.
    const radiusSquared = 1.16;
    distPipeline.distMat.uniforms.uNorm.value = Math.max(1, 1 + k1 * radiusSquared + k2 * radiusSquared ** 2);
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

      // Sync exact head yaw & pitch back into game store at ~10 Hz for `/admin` spectator
      poseSyncAccumRef.current += dt;
      if (poseSyncAccumRef.current >= 0.1) {
        poseSyncAccumRef.current = 0;
        EULER_SYNC.setFromQuaternion(camera.quaternion, 'YXZ');
        const st = useGameStore.getState();
        st.setPlayerPose(st.playerXcm, st.playerYcm, EULER_SYNC.y, EULER_SYNC.x);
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
      targetsRef={targetsRef}
    />
  );
};
