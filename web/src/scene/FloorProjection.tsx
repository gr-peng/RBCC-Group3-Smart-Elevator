import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { LiftClassSpec } from '../engine/liftSpecs';
import {
  cmToThree,
  type IncomingSpot,
  type LobbyStatus,
  type ShiftAssignment,
} from '../types/contract';
import type { CameraMode, GamePhase } from '../types/fleet';
import { getSpotDecalTexture } from './textures/proceduralTextures';

interface FloorProjectionProps {
  spec: LiftClassSpec;
  guidanceEnabled: boolean;
  lobbyStatus: LobbyStatus;
  shiftAssignments: ShiftAssignment[];
  incomingSpot: IncomingSpot | null;
  clearCorridorPoly: [number, number][];
  exitCorridorPoly?: [number, number][];
  privacyBlobGrid?: number[][] | null;
  cameraMode: CameraMode;
  standbyQuiet?: boolean;
  vrGazeActive?: boolean;
  phase?: GamePhase;
  playerInCabin?: boolean;
  onClickSpot?: () => void;
}

const SHARED_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/** Target shift ring for inside riders stepping 30–50 cm */
const SHIFT_RING_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  varying vec2 vUv;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float outerHairline = smoothstep(0.97, 0.945, r) * smoothstep(0.895, 0.92, r);
    float innerDashRing = smoothstep(0.75, 0.72, r) * smoothstep(0.62, 0.65, r);
    float coreGlow = smoothstep(0.86, 0.05, r) * 0.22;

    float angle = atan(p.y, p.x);
    float dashes = smoothstep(-0.15, 0.2, sin(angle * 8.0 + uTime * 2.4));
    float pulse = 0.8 + 0.2 * sin(uTime * 3.2);

    float alpha = (outerHairline * 0.92 + innerDashRing * (0.28 + 0.68 * dashes) + coreGlow) * pulse;
    if (alpha < 0.015) discard;
    vec3 col = mix(uColor, vec3(1.0, 0.99, 0.84), outerHairline * 0.35);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
  }
`;

/** Hero YOUR SPOT halo: crisp outer hairline ring, rotating segmented arc, Swiss ticks, gentle breathing core glow */
const SPOT_HALO_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  varying vec2 vUv;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float angle = atan(p.y, p.x);

    // 1. Crisp outer hairline precision ring
    float outerHairline = smoothstep(0.985, 0.965, r) * smoothstep(0.925, 0.945, r);

    // 2. Rotating 4-segment architectural arc
    float segBand = smoothstep(0.87, 0.845, r) * smoothstep(0.755, 0.78, r);
    float segAngle = sin(angle * 2.0 - uTime * 1.45);
    float segArc = smoothstep(0.08, 0.22, abs(segAngle));

    // 3. Subtle inner reference hairline + 4 cardinal Swiss crosshair ticks
    float innerRing = smoothstep(0.66, 0.642, r) * smoothstep(0.612, 0.63, r) * 0.55;
    float cardinal = smoothstep(0.96, 0.992, abs(cos(angle * 2.0)));
    float ticks = cardinal * smoothstep(0.93, 0.91, r) * smoothstep(0.74, 0.76, r) * 0.85;

    // 4. Gentle breathing luminous core glow
    float breathe = 0.78 + 0.22 * sin(uTime * 2.8);
    float coreGlow = smoothstep(0.84, 0.0, r) * 0.28 * breathe;

    float ringAlpha = outerHairline * 0.95 + segBand * segArc * 0.88 + innerRing + ticks;
    float alpha = ringAlpha * (0.88 + 0.12 * breathe) + coreGlow;
    if (alpha < 0.015) discard;

    vec3 highlight = vec3(1.0, 0.99, 0.85);
    vec3 col = mix(uColor, highlight, clamp(outerHairline * 0.45 + segBand * segArc * 0.25, 0.0, 0.6));
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
  }
`;

/** A world-fixed lobby target shared by the headset and its spectator view. */
export function PracticeRing({ spec, spot, onMove }: {
  spec: LiftClassSpec;
  spot: [number, number];
  onMove?: (x: number, y: number) => void;
}) {
  const uniforms = useMemo(() => ({
    uTime: {value: 0},
    uColor: {value: new THREE.Color('#ffdd32')},
  }), []);
  useFrame(({clock}) => { uniforms.uTime.value = clock.elapsedTime; });
  const [x,,z] = cmToThree(...spot, spec);
  return (
    <group position={[x, .016, z]} rotation={[-Math.PI / 2, 0, 0]}
      userData={onMove ? {vrInteract: {
        rideAction: 'practice', label: 'Move Here', onTrigger: () => onMove(...spot),
      }} : {}}>
      <mesh>
        <circleGeometry args={[.36, 64]} />
        <meshBasicMaterial color="#161616" transparent opacity={.76} depthWrite={false} />
      </mesh>
      <mesh position={[0,0,.002]} renderOrder={1}>
        <planeGeometry args={[.7,.7]} />
        <shaderMaterial vertexShader={SHARED_VERTEX} fragmentShader={SPOT_HALO_FRAGMENT}
          uniforms={uniforms} transparent depthWrite={false} />
      </mesh>
    </group>
  );
}

/** Animated flowing GLSL chevron ribbon gliding smoothly from_xy -> to_xy along +vUv.y */
const CHEVRON_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uRepeats;
  varying vec2 vUv;

  void main() {
    float px = abs(vUv.x * 2.0 - 1.0);
    // Chevron tip points along +vUv.y and glides forward as uTime increases
    float flow = fract(vUv.y * uRepeats + px * 0.64 - uTime * 2.4);

    float chevronBody = smoothstep(0.16, 0.34, flow) * smoothstep(0.66, 0.48, flow);
    float chevronCore = smoothstep(0.32, 0.43, flow) * smoothstep(0.56, 0.46, flow);
    float sideFade = smoothstep(1.0, 0.72, px);
    float endFade = smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.84, vUv.y);
    float centerSpine = smoothstep(0.14, 0.0, px) * 0.16 * endFade;

    float alpha = (chevronBody * 0.82 + chevronCore * 0.22) * sideFade * endFade + centerSpine;
    if (alpha < 0.015) discard;

    vec3 col = mix(uColor, vec3(1.0, 0.99, 0.86), chevronCore * 0.5);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
  }
`;

/** Clean architectural corridor wash using meter-space vUv.y (full width, no left-half clipping!) */
const CORRIDOR_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uDir;
  varying vec2 vUv;

  void main() {
    // ShapeGeometry UVs are raw shape coords in meters: vUv.y increases from door -> rear wall
    float phase = fract(vUv.y * 3.4 - uTime * 0.95 * uDir);
    float band = smoothstep(0.15, 0.48, phase) * smoothstep(0.82, 0.52, phase);
    float baseWash = 0.13;
    float alpha = baseWash + band * 0.16;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

function createPolygonShape(poly: [number, number][], spec: LiftClassSpec): THREE.ShapeGeometry | null {
  if (!poly || poly.length < 3) return null;
  const shape = new THREE.Shape();
  poly.forEach(([x_cm, y_cm], idx) => {
    const [tx, , tz] = cmToThree(x_cm, y_cm, spec);
    // Shape sits in XY then rotated -PI/2 around X -> (x, -z) maps to (x, 0, z)
    if (idx === 0) shape.moveTo(tx, -tz);
    else shape.lineTo(tx, -tz);
  });
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

function createPolygonOutline(
  poly: [number, number][],
  spec: LiftClassSpec,
  yOffset: number,
): THREE.BufferGeometry | null {
  if (!poly || poly.length < 3) return null;
  const pts: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const [tx, , tz] = cmToThree(poly[i][0], poly[i][1], spec);
    pts.push(tx, yOffset, tz);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return geo;
}

interface ShiftChevronRibbonProps {
  fx: number;
  fz: number;
  tx: number;
  tz: number;
  color: string;
}

/**
 * Animated GLSL flowing chevron ribbon from `from_xy` -> `to_xy`.
 */
const ShiftChevronRibbon: React.FC<ShiftChevronRibbonProps> = ({ fx, fz, tx, tz, color }) => {
  const matRef = useRef<THREE.ShaderMaterial>(null);

  const dx = tx - fx;
  const dz = tz - fz;
  const len = Math.hypot(dx, dz);

  const trimStart = Math.min(0.06, len * 0.12);
  const trimEnd = Math.min(0.16, len * 0.28);
  const ribbonLen = Math.max(0.08, len - trimStart - trimEnd);
  const repeats = Math.max(2.0, ribbonLen * 7.2);

  const ux = len > 0.0001 ? dx / len : 0;
  const uz = len > 0.0001 ? dz / len : -1;
  const mx = fx + ux * (trimStart + ribbonLen / 2);
  const mz = fz + uz * (trimStart + ribbonLen / 2);
  // Rx(-PI/2) * Rz(atan2(-dx, -dz)) maps local +Y (vUv.y: 0->1) exactly onto world (dx, 0, dz)
  const rotZ = Math.atan2(-dx, -dz);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uRepeats: { value: repeats },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useFrame((state) => {
    if (!matRef.current) return;
    matRef.current.uniforms.uTime.value = state.clock.getElapsedTime();
    matRef.current.uniforms.uRepeats.value = repeats;
    matRef.current.uniforms.uColor.value.set(color);
  });

  if (len <= 0.08) return null;

  return (
    <mesh position={[mx, 0.0075, mz]} rotation={[-Math.PI / 2, 0, rotZ]}>
      <planeGeometry args={[0.17, ribbonLen]} />
      <shaderMaterial
        ref={matRef}
        vertexShader={SHARED_VERTEX}
        fragmentShader={CHEVRON_FRAGMENT}
        uniforms={uniforms}
        transparent
        depthWrite={false}
      />
    </mesh>
  );
};

/**
 * Custom GLSL Luminous `#FAF089` Floor Projection Cues:
 * - Animated pulsing target stand rings for shifting inside riders (`<=50 cm`)
 * - Animated flowing GLSL chevron ribbons (`from_xy -> to_xy`)
 * - Precision `YOUR SPOT` halo with outer hairline ring, rotating segmented arc & crisp decal text
 * - Entry Corridor wash + crisp edge border lines (`CLEAR` / `SHIFTING`) & Exit-First Parting Corridor (`EXITING`)
 * - Anonymized ToF Privacy Blob Grid overlay in `Overhead ToF / Live CV View`
 */
export const FloorProjection: React.FC<FloorProjectionProps> = React.memo(({
  spec,
  guidanceEnabled,
  lobbyStatus,
  shiftAssignments,
  incomingSpot,
  clearCorridorPoly,
  exitCorridorPoly,
  privacyBlobGrid,
  cameraMode,
  standbyQuiet = false,
  vrGazeActive = false,
  phase,
  playerInCabin = false,
  onClickSpot,
}) => {
  const fullBarMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const ringUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#faf089') },
    }),
    [],
  );

  // Single shared ShaderMaterial + PlaneGeometry across all shift stand rings
  const sharedRingMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SHARED_VERTEX,
        fragmentShader: SHIFT_RING_FRAGMENT,
        uniforms: ringUniforms,
        transparent: true,
        depthWrite: false,
      }),
    [ringUniforms],
  );
  const sharedRingGeo = useMemo(() => new THREE.PlaneGeometry(0.56, 0.56), []);

  // Single reusable DataTexture for Overhead ToF heatmap (replaces up to 528 meshes with 1 draw call)
  const blobTex = useMemo(() => {
    const rows = privacyBlobGrid?.length || spec.rows;
    const cols = privacyBlobGrid?.[0]?.length || spec.cols;
    const data = new Uint8Array(cols * rows * 4);
    const tex = new THREE.DataTexture(data, cols, rows, THREE.RGBAFormat);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.flipY = false;
    tex.needsUpdate = true;
    return { tex, data, cols, rows };
  }, [privacyBlobGrid?.length, privacyBlobGrid?.[0]?.length, spec.cols, spec.rows]);

  useEffect(() => {
    if (cameraMode !== 'overhead_tof' || !privacyBlobGrid) return;
    const { tex, data, cols, rows } = blobTex;
    for (let r = 0; r < rows; r++) {
      const row = privacyBlobGrid[r];
      for (let c = 0; c < cols; c++) {
        const idx = (r * cols + c) * 4;
        const intensity = row?.[c] ?? 0;
        if (intensity < 28) {
          data[idx + 3] = 0;
        } else {
          const norm = intensity / 255;
          if (norm > 0.65) {
            data[idx] = 250;
            data[idx + 1] = 240;
            data[idx + 2] = 137;
          } else {
            data[idx] = 110;
            data[idx + 1] = 231;
            data[idx + 2] = 183;
          }
          data[idx + 3] = Math.min(255, Math.round((0.18 + norm * 0.52) * 255));
        }
      }
    }
    tex.needsUpdate = true;
  }, [cameraMode, privacyBlobGrid, blobTex]);

  useEffect(() => {
    return () => {
      sharedRingMat.dispose();
      sharedRingGeo.dispose();
      blobTex.tex.dispose();
    };
  }, [sharedRingMat, sharedRingGeo, blobTex]);

  const spotUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#faf089') },
    }),
    [],
  );

  const corridorUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#faf089') },
      uDir: { value: 1.0 },
    }),
    [],
  );

  const exitUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#fde047') },
      uDir: { value: -1.0 },
    }),
    [],
  );

  useFrame((state) => {
    const t = state.clock.getElapsedTime();
    ringUniforms.uTime.value = t;
    spotUniforms.uTime.value = t;
    corridorUniforms.uTime.value = t;
    corridorUniforms.uColor.value.set(lobbyStatus === 'SHIFTING' ? '#f6d55c' : '#faf089');
    exitUniforms.uTime.value = t;
    if (fullBarMatRef.current) {
      fullBarMatRef.current.opacity = 0.45 + 0.2 * (0.5 + 0.5 * Math.sin(t * 3.2));
    }
  });

  const entryCorridorGeo = useMemo(
    () => createPolygonShape(clearCorridorPoly, spec),
    [clearCorridorPoly, spec],
  );
  const entryOutlineGeo = useMemo(
    () => createPolygonOutline(clearCorridorPoly, spec, 0.0068),
    [clearCorridorPoly, spec],
  );

  const exitCorridorGeo = useMemo(
    () => (exitCorridorPoly ? createPolygonShape(exitCorridorPoly, spec) : null),
    [exitCorridorPoly, spec],
  );
  const exitOutlineGeo = useMemo(
    () => (exitCorridorPoly ? createPolygonOutline(exitCorridorPoly, spec, 0.0078) : null),
    [exitCorridorPoly, spec],
  );

  useEffect(() => {
    return () => {
      entryCorridorGeo?.dispose();
      entryOutlineGeo?.dispose();
      exitCorridorGeo?.dispose();
      exitOutlineGeo?.dispose();
    };
  }, [entryCorridorGeo, entryOutlineGeo, exitCorridorGeo, exitOutlineGeo]);

  const spotDecalTex = useMemo(
    () => (incomingSpot ? getSpotDecalTexture(incomingSpot.label) : null),
    [incomingSpot?.label],
  );

  const doorCenterX = ((spec.door_x_min_cm + spec.door_x_max_cm) / 2 - spec.width_cm / 2) / 100;
  const doorW = spec.door_width_cm / 100;
  const showVrBoardFallback =
    vrGazeActive &&
    phase === 'doors_open' &&
    !playerInCabin &&
    lobbyStatus !== 'FULL' &&
    (!guidanceEnabled || standbyQuiet || !incomingSpot);
  const [fallbackX, , fallbackZ] = cmToThree(
    Math.round((spec.door_x_min_cm + spec.door_x_max_cm) / 2),
    Math.round(spec.depth_cm * 0.45),
    spec,
  );

  return (
    <group name="floor-projection-cues">
      {/* Overhead ToF / Anonymized Privacy Blob Heatmap (Single DataTexture quad = 1 draw call) */}
      {cameraMode === 'overhead_tof' && privacyBlobGrid && (
        <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[spec.width_cm / 100, spec.depth_cm / 100]} />
          <meshBasicMaterial map={blobTex.tex} transparent depthWrite={false} />
        </mesh>
      )}

      {guidanceEnabled && !standbyQuiet && (
        <>
          {/* Continuous Clear Entry Corridor Wash + Subtle Architectural Edge Border Lines */}
          {entryCorridorGeo && lobbyStatus !== 'FULL' && (
            <group>
              <mesh
                geometry={entryCorridorGeo}
                position={[0, 0.005, 0]}
                rotation={[-Math.PI / 2, 0, 0]}
              >
                <shaderMaterial
                  vertexShader={SHARED_VERTEX}
                  fragmentShader={CORRIDOR_FRAGMENT}
                  uniforms={corridorUniforms}
                  transparent
                  depthWrite={false}
                  side={THREE.DoubleSide}
                />
              </mesh>
              {entryOutlineGeo && (
                <lineLoop geometry={entryOutlineGeo}>
                  <lineBasicMaterial
                    color={lobbyStatus === 'SHIFTING' ? '#f6d55c' : '#faf089'}
                    transparent
                    opacity={0.74}
                  />
                </lineLoop>
              )}
            </group>
          )}

          {/* Exit-First Parting Corridor Wash + Crisp Perimeter Border (`EXITING`) */}
          {exitCorridorGeo && lobbyStatus === 'EXITING' && (
            <group>
              <mesh
                geometry={exitCorridorGeo}
                position={[0, 0.006, 0]}
                rotation={[-Math.PI / 2, 0, 0]}
              >
                <shaderMaterial
                  vertexShader={SHARED_VERTEX}
                  fragmentShader={CORRIDOR_FRAGMENT}
                  uniforms={exitUniforms}
                  transparent
                  depthWrite={false}
                  side={THREE.DoubleSide}
                />
              </mesh>
              {exitOutlineGeo && (
                <lineLoop geometry={exitOutlineGeo}>
                  <lineBasicMaterial color="#fde047" transparent opacity={0.86} />
                </lineLoop>
              )}
            </group>
          )}

          {/* Caution Threshold Bar when Car is Honestly FULL */}
          {lobbyStatus === 'FULL' && (
            <group position={[doorCenterX, 0.007, spec.depth_cm / 200 - 0.09]}>
              <mesh rotation={[-Math.PI / 2, 0, 0]}>
                <planeGeometry args={[doorW, 0.14]} />
                <meshBasicMaterial
                  ref={fullBarMatRef}
                  color="#ef4444"
                  transparent
                  opacity={0.55}
                  depthWrite={false}
                />
              </mesh>
              <mesh position={[0, 0.001, 0.072]} rotation={[-Math.PI / 2, 0, 0]}>
                <planeGeometry args={[doorW, 0.012]} />
                <meshBasicMaterial color="#fca5a5" transparent opacity={0.85} depthWrite={false} />
              </mesh>
              <mesh position={[0, 0.001, -0.072]} rotation={[-Math.PI / 2, 0, 0]}>
                <planeGeometry args={[doorW, 0.012]} />
                <meshBasicMaterial color="#fca5a5" transparent opacity={0.85} depthWrite={false} />
              </mesh>
            </group>
          )}

          {/* Target Shift Rings & Animated Flowing GLSL Chevron Ribbons for Inside Riders */}
          {shiftAssignments.map((sh) => {
            const [fx, , fz] = cmToThree(sh.from_xy[0], sh.from_xy[1], spec);
            const [tx, , tz] = cmToThree(sh.to_xy[0], sh.to_xy[1], spec);
            const isPlayerShift = sh.rider_id === 'player';

            return (
              <group key={sh.rider_id}>
                {/* Target Stand Ring (shared Geo & ShaderMaterial across all shifting riders) */}
                <group
                  position={[tx, 0, tz]}
                  userData={
                    isPlayerShift
                      ? {
                          vrInteract: {
                            rideAction: 'shift',
                            label: 'Move to Ring',
                            onTrigger: () => onClickSpot?.(),
                          },
                        }
                      : undefined
                  }
                >
                  <mesh
                    position={[0, 0.0085, 0]}
                    rotation={[-Math.PI / 2, 0, 0]}
                    onClick={isPlayerShift ? (e) => {
                      e.stopPropagation();
                      onClickSpot?.();
                    } : undefined}
                    geometry={sharedRingGeo}
                    material={sharedRingMat}
                  />
                  {/* Generous invisible vertical gaze column so looking near the ring locks smoothly in VR */}
                  {isPlayerShift && (
                    <mesh position={[0, 0.42, 0]}>
                      <cylinderGeometry args={[0.38, 0.38, 0.85, 12]} />
                      <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
                    </mesh>
                  )}
                </group>

                {/* Animated Flowing GLSL Chevron Ribbon (`from_xy -> to_xy`) */}
                <ShiftChevronRibbon
                  fx={fx}
                  fz={fz}
                  tx={tx}
                  tz={tz}
                  color={sh.reason === 'exit_part' ? '#fde047' : '#faf089'}
                />
              </group>
            );
          })}

          {/* Hero Incoming `YOUR SPOT` Pulsing Halo (Clickable / Gaze-Dwellable!) */}
          {incomingSpot && lobbyStatus !== 'FULL' && (
            <group
              position={[
                cmToThree(incomingSpot.x_cm, incomingSpot.y_cm, spec)[0],
                0.0095,
                cmToThree(incomingSpot.x_cm, incomingSpot.y_cm, spec)[2],
              ]}
              userData={{
                vrInteract: {
                  rideAction: 'move',
                  label: `Step Into ${incomingSpot.label}`,
                  onTrigger: () => onClickSpot?.(),
                },
              }}
            >
              <mesh
                rotation={[-Math.PI / 2, 0, 0]}
                onClick={(e) => {
                  e.stopPropagation();
                  onClickSpot?.();
                }}
                onPointerOver={() => {
                  document.body.style.cursor = 'pointer';
                }}
                onPointerOut={() => {
                  document.body.style.cursor = 'default';
                }}
              >
                <planeGeometry
                  args={[
                    (incomingSpot.radius_cm * 2.25) / 100,
                    (incomingSpot.radius_cm * 2.25) / 100,
                  ]}
                />
                <shaderMaterial
                  vertexShader={SHARED_VERTEX}
                  fragmentShader={SPOT_HALO_FRAGMENT}
                  uniforms={spotUniforms}
                  transparent
                  depthWrite={false}
                />
              </mesh>
              {/* Invisible vertical gaze hit column so the decal or grazing eye angles never block dwell */}
              <mesh position={[0, 0.45, 0]}>
                <cylinderGeometry args={[0.42, 0.42, 0.9, 12]} />
                <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
              </mesh>
              {spotDecalTex && (
                <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                  <planeGeometry args={[0.46, 0.46]} />
                  <meshBasicMaterial map={spotDecalTex} transparent depthWrite={false} />
                </mesh>
              )}
            </group>
          )}
        </>
      )}

      {/* VR Board-Lift Fallback Circle when guidance is off/standby and doors are open */}
      {showVrBoardFallback && (
        <group
          position={[fallbackX, 0.0095, fallbackZ]}
          userData={{
            vrInteract: {
              rideAction: 'move',
              label: 'Board Lift',
              onTrigger: () => onClickSpot?.(),
            },
          }}
        >
          <mesh
            rotation={[-Math.PI / 2, 0, 0]}
            onClick={(e) => {
              e.stopPropagation();
              onClickSpot?.();
            }}
          >
            <planeGeometry args={[0.62, 0.62]} />
            <shaderMaterial
              vertexShader={SHARED_VERTEX}
              fragmentShader={SPOT_HALO_FRAGMENT}
              uniforms={spotUniforms}
              transparent
              depthWrite={false}
            />
          </mesh>
          <mesh position={[0, 0.45, 0]}>
            <cylinderGeometry args={[0.42, 0.42, 0.9, 12]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
          </mesh>
        </group>
      )}
    </group>
  );
});
