import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { LiftClassSpec } from '../../engine/liftSpecs';
import type { ExternalLobbyState } from '../../types/contract';
import type { CameraMode } from '../../types/fleet';
import {
  getConcreteTexture,
  getContactShadowTexture,
  getEntranceMatTexture,
  getFloorSupergraphicTexture,
  getLedTransomTexture,
  getSconceWashTexture,
  getWarmOakTexture,
} from '../textures/proceduralTextures';

interface LobbyArchitectureProps {
  spec: LiftClassSpec;
  currentFloor: number;
  transomCarFloor?: number;
  isMoving: boolean;
  cameraMode: CameraMode;
  externalLobbyState?: ExternalLobbyState;
  shaftActive?: boolean;
}

interface LeafSpec {
  pos: [number, number, number];
  rot: [number, number, number];
  scale: [number, number, number];
  color: string;
}

const FICUS_LEAVES: LeafSpec[] = [
  { pos: [0.11, 0.86, 0.06], rot: [0.35, 0.4, -0.3], scale: [0.58, 0.13, 1.28], color: '#38553d' },
  { pos: [-0.12, 0.89, 0.07], rot: [0.32, -0.6, 0.35], scale: [0.55, 0.13, 1.22], color: '#45684b' },
  { pos: [0.02, 0.84, -0.13], rot: [-0.42, 0.1, 0.15], scale: [0.56, 0.13, 1.24], color: '#2f4934' },
  { pos: [-0.09, 0.94, -0.09], rot: [-0.3, -2.3, 0.2], scale: [0.52, 0.12, 1.15], color: '#3f5f44' },
  { pos: [0.14, 0.96, -0.05], rot: [-0.18, 1.9, -0.25], scale: [0.54, 0.12, 1.18], color: '#4f7354' },
  { pos: [0.09, 1.08, 0.11], rot: [0.48, 0.72, -0.22], scale: [0.54, 0.12, 1.24], color: '#486b4d' },
  { pos: [-0.13, 1.1, 0.04], rot: [0.22, -1.2, 0.38], scale: [0.55, 0.12, 1.2], color: '#37543c' },
  { pos: [0.13, 1.14, -0.07], rot: [-0.28, 1.65, -0.35], scale: [0.5, 0.11, 1.16], color: '#557a59' },
  { pos: [-0.05, 1.12, -0.12], rot: [-0.45, -2.6, 0.18], scale: [0.52, 0.12, 1.18], color: '#314c36' },
  { pos: [0.0, 1.04, 0.13], rot: [0.55, 0.08, 0.06], scale: [0.5, 0.12, 1.15], color: '#3d5d43' },
  { pos: [0.07, 1.24, 0.05], rot: [0.3, 0.85, -0.24], scale: [0.46, 0.11, 1.08], color: '#567c5b' },
  { pos: [-0.08, 1.27, 0.03], rot: [0.24, -1.0, 0.28], scale: [0.46, 0.11, 1.04], color: '#45684b' },
  { pos: [0.04, 1.26, -0.08], rot: [-0.36, 2.4, -0.18], scale: [0.44, 0.11, 1.02], color: '#3a583f' },
  { pos: [-0.02, 1.35, 0.01], rot: [0.18, 0.3, 0.12], scale: [0.42, 0.1, 0.96], color: '#5d8461' },
];

const BENCH_SLAT_XS = [-0.172, -0.086, 0, 0.086, 0.172];

/** Single InstancedMesh rendering all 14 ficus leaves in 1 draw call. */
const FicusCanopyInstances: React.FC = React.memo(() => {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const geo = useMemo(() => new THREE.OctahedronGeometry(0.12, 0), []);
  const mat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        roughness: 0.62,
        metalness: 0.04,
        flatShading: true,
      }),
    [],
  );

  useLayoutEffect(() => {
    const inst = meshRef.current;
    if (!inst) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    FICUS_LEAVES.forEach((leaf, idx) => {
      dummy.position.set(leaf.pos[0], leaf.pos[1], leaf.pos[2]);
      dummy.rotation.set(leaf.rot[0], leaf.rot[1], leaf.rot[2]);
      dummy.scale.set(leaf.scale[0], leaf.scale[1], leaf.scale[2]);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
      inst.setColorAt(idx, color.set(leaf.color));
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  }, []);

  useEffect(() => {
    return () => {
      geo.dispose();
      mat.dispose();
    };
  }, [geo, mat]);

  return <instancedMesh ref={meshRef} args={[geo, mat, FICUS_LEAVES.length]} />;
});

/**
 * Neo-Brutalist Swiss Concrete Elevator Lobby (`Z > +depth/2`).
 * Uses shared materials & InstancedMesh foliage for low draw-call count.
 */
export const LobbyArchitecture: React.FC<LobbyArchitectureProps> = React.memo(({
  spec,
  currentFloor,
  transomCarFloor,
  isMoving,
  cameraMode,
  externalLobbyState = 'idle',
  shaftActive = false,
}) => {
  const W = spec.width_cm / 100;
  const D = spec.depth_cm / 100;
  const H = Math.max(2.75, spec.height_cm / 100 + 0.35);
  const halfD = D / 2;

  const lobbyW = Math.max(5.0, W + 2.8);
  const lobbyD = 3.2;
  const doorMinX = (spec.door_x_min_cm - spec.width_cm / 2) / 100;
  const doorMaxX = (spec.door_x_max_cm - spec.width_cm / 2) / 100;
  const doorW = spec.door_width_cm / 100;
  const doorH = 2.08;
  const doorCenterX = (doorMinX + doorMaxX) / 2;

  const isOverhead = cameraMode === 'overhead_tof';
  const isCutaway = cameraMode === 'cutaway';

  const concreteTex = useMemo(() => getConcreteTexture(), []);
  const warmOakTex = useMemo(() => getWarmOakTexture(), []);
  const matTex = useMemo(() => getEntranceMatTexture(), []);
  const sconceWashTex = useMemo(() => getSconceWashTexture(), []);
  const shadowTex = useMemo(() => getContactShadowTexture(), []);
  const supergraphicTex = useMemo(
    () => getFloorSupergraphicTexture(currentFloor, spec.shortLabel),
    [currentFloor, spec.shortLabel],
  );
  const displayTransomFloor = transomCarFloor ?? currentFloor;
  const ledTex = useMemo(
    () => getLedTransomTexture(displayTransomFloor, isMoving ? 'down' : 'idle'),
    [displayTransomFloor, isMoving],
  );

  const mats = useMemo(() => {
    const concrete = new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.88 });
    const concreteCutaway = new THREE.MeshStandardMaterial({
      map: concreteTex,
      roughness: 0.88,
      transparent: isCutaway,
      opacity: isCutaway ? 0.34 : 1,
    });
    const darkSteel = new THREE.MeshStandardMaterial({
      color: '#151518',
      metalness: 0.58,
      roughness: 0.38,
    });
    const darkSteelCutaway = new THREE.MeshStandardMaterial({
      color: '#151518',
      metalness: 0.42,
      roughness: 0.48,
      transparent: isCutaway,
      opacity: isCutaway ? 0.4 : 1,
    });
    const alumFrame = new THREE.MeshStandardMaterial({
      color: '#969ca4',
      metalness: 0.82,
      roughness: 0.28,
    });
    const entranceMat = new THREE.MeshStandardMaterial({
      map: matTex,
      roughness: 0.92,
      metalness: 0.05,
    });
    const oak = new THREE.MeshStandardMaterial({
      map: warmOakTex,
      color: '#d2b187',
      roughness: 0.58,
      metalness: 0.04,
    });
    const sconceGlow = new THREE.MeshStandardMaterial({
      color: '#fffdf2',
      emissive: '#fff3c8',
      emissiveIntensity: 1.35,
      roughness: 0.22,
    });
    const sconceWash = new THREE.MeshBasicMaterial({
      map: sconceWashTex,
      transparent: true,
      opacity: isCutaway ? 0.35 : 0.72,
      depthWrite: false,
    });
    const shadow = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    const ceramicPot = new THREE.MeshStandardMaterial({
      color: '#e5e2d9',
      roughness: 0.78,
      metalness: 0.04,
    });
    const trunk = new THREE.MeshStandardMaterial({ color: '#3c2f24', roughness: 0.86 });
    const ceiling = new THREE.MeshStandardMaterial({ color: '#e8e6df', roughness: 0.92 });
    const ceilingLight = new THREE.MeshStandardMaterial({
      color: '#fffef8',
      emissive: '#fffdf2',
      emissiveIntensity: 0.8,
    });

    return {
      concrete,
      concreteCutaway,
      darkSteel,
      darkSteelCutaway,
      alumFrame,
      entranceMat,
      oak,
      sconceGlow,
      sconceWash,
      shadow,
      ceramicPot,
      trunk,
      ceiling,
      ceilingLight,
    };
  }, [concreteTex, matTex, warmOakTex, sconceWashTex, shadowTex, isCutaway]);

  useEffect(() => {
    return () => {
      Object.values(mats).forEach((m) => m.dispose());
    };
  }, [mats]);

  const leftWallSpan = Math.max(0.4, doorMinX - -lobbyW / 2);
  const rightWallSpan = Math.max(0.4, lobbyW / 2 - doorMaxX);

  const supergraphicX = -lobbyW / 2 + Math.min(0.84, leftWallSpan * 0.45);
  const leftSconceX = (supergraphicX + 0.52 + (doorMinX - 0.08)) / 2;
  const rightSconceX = (doorMaxX + 0.62 + (lobbyW / 2 - 0.54)) / 2;

  const matW = doorW + 0.16;
  const matD = 0.56;
  const matZ = halfD + 0.41;

  const renderWallSconce = (key: string, position: [number, number, number], rotationY: number) => (
    <group key={key} position={position} rotation={[0, rotationY, 0]}>
      <mesh position={[0, 0, 0.004]} material={mats.sconceWash}>
        <planeGeometry args={[0.42, 1.12]} />
      </mesh>
      <mesh position={[0, 0, 0.022]} material={mats.darkSteel}>
        <boxGeometry args={[0.048, 0.34, 0.036]} />
      </mesh>
      <mesh position={[0, 0, 0.008]} material={mats.sconceGlow}>
        <boxGeometry args={[0.056, 0.31, 0.012]} />
      </mesh>
    </group>
  );

  return (
    <group name="lobby-architecture">
      {/* Warm #F2F1EC Concrete / Terrazzo Lobby Floor */}
      <mesh
        position={[0, -0.04, halfD + lobbyD / 2 + 0.04]}
        material={mats.concrete}
        userData={{ vrWalkableFloor: 'lobby' }}
      >
        <boxGeometry args={[lobbyW, 0.08, lobbyD]} />
      </mesh>

      {/* Recessed Dark Entrance Threshold Mat */}
      <group position={[doorCenterX, 0.002, matZ]}>
        <mesh position={[0, -0.0005, 0]} rotation={[-Math.PI / 2, 0, 0]} material={mats.alumFrame}>
          <planeGeometry args={[matW + 0.032, matD + 0.032]} />
        </mesh>
        <mesh
          position={[0, 0.0008, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          material={mats.entranceMat}
          userData={{ vrWalkableFloor: 'lobby' }}
        >
          <planeGeometry args={[matW, matD]} />
        </mesh>
      </group>

      {/* Floor waiting-zone line outside mat */}
      <mesh position={[doorCenterX, 0.0025, matZ + matD / 2 + 0.14]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[doorW + 0.28, 0.022]} />
        <meshBasicMaterial color="#161618" transparent opacity={0.34} />
      </mesh>

      {/* External Lobby Camera (EXT·CAM) Floor Sensing Footprint in Cutaway / ToF views */}
      {(isCutaway || isOverhead) && externalLobbyState !== 'idle' && (
        <group position={[doorCenterX, 0.005, halfD + 0.85]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[doorW + 0.8, 1.38]} />
            <meshBasicMaterial
              color={externalLobbyState === 'departed_cancelled' ? '#10b981' : '#f59e0b'}
              transparent
              opacity={externalLobbyState === 'departed_cancelled' ? 0.16 : 0.22}
              depthWrite={false}
            />
          </mesh>
          <mesh position={[0, 0.001, -0.69]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[doorW + 0.8, 0.022]} />
            <meshBasicMaterial
              color={externalLobbyState === 'departed_cancelled' ? '#10b981' : '#f59e0b'}
              transparent
              opacity={0.78}
              depthWrite={false}
            />
          </mesh>
          <mesh position={[0, 0.001, 0.69]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[doorW + 0.8, 0.022]} />
            <meshBasicMaterial
              color={externalLobbyState === 'departed_cancelled' ? '#10b981' : '#f59e0b'}
              transparent
              opacity={0.78}
              depthWrite={false}
            />
          </mesh>
        </group>
      )}

      {!isOverhead && (
        <>
          <mesh position={[-lobbyW / 2 + leftWallSpan / 2, H / 2, halfD + 0.08]} material={mats.concreteCutaway}>
            <boxGeometry args={[leftWallSpan, H, 0.08]} />
          </mesh>
          <mesh position={[lobbyW / 2 - rightWallSpan / 2, H / 2, halfD + 0.08]} material={mats.concreteCutaway}>
            <boxGeometry args={[rightWallSpan, H, 0.08]} />
          </mesh>
          <mesh position={[doorCenterX, doorH + (H - doorH) / 2, halfD + 0.08]} material={mats.concreteCutaway}>
            <boxGeometry args={[doorW + 0.08, H - doorH, 0.08]} />
          </mesh>

          <mesh position={[-lobbyW / 2 + (leftWallSpan - 0.04) / 2, 0.048, halfD + 0.126]} material={mats.darkSteelCutaway}>
            <boxGeometry args={[Math.max(0.1, leftWallSpan - 0.04), 0.095, 0.016]} />
          </mesh>
          <mesh position={[lobbyW / 2 - (rightWallSpan - 0.04) / 2, 0.048, halfD + 0.126]} material={mats.darkSteelCutaway}>
            <boxGeometry args={[Math.max(0.1, rightWallSpan - 0.04), 0.095, 0.016]} />
          </mesh>

          {/* Matte-Black Steel Elevator Portal Frame + Recessed Transom */}
          <group position={[doorCenterX, 0, halfD + 0.13]}>
            <mesh position={[-doorW / 2 - 0.032, doorH / 2, 0]} material={mats.darkSteel}>
              <boxGeometry args={[0.064, doorH + 0.064, 0.068]} />
            </mesh>
            <mesh position={[doorW / 2 + 0.032, doorH / 2, 0]} material={mats.darkSteel}>
              <boxGeometry args={[0.064, doorH + 0.064, 0.068]} />
            </mesh>
            <mesh position={[0, doorH + 0.032, 0]} material={mats.darkSteel}>
              <boxGeometry args={[doorW + 0.128, 0.064, 0.068]} />
            </mesh>
            <group position={[0, doorH + 0.15, 0.016]}>
              <mesh position={[0, 0, -0.006]} material={mats.darkSteel}>
                <boxGeometry args={[0.45, 0.162, 0.018]} />
              </mesh>
              <mesh position={[0, 0, 0.005]}>
                <planeGeometry args={[0.42, 0.14]} />
                <meshBasicMaterial map={ledTex} />
              </mesh>
            </group>
          </group>

          {/* Architectural External Lobby Camera (EXT·CAM) above lobby E-Ink transom */}
          <group position={[doorCenterX, doorH + 0.56, halfD + 0.175]} rotation={[0.38, 0, 0]}>
            <mesh material={mats.alumFrame}>
              <boxGeometry args={[0.13, 0.048, 0.058]} />
            </mesh>
            <mesh position={[0, -0.002, 0.032]} rotation={[Math.PI / 2, 0, 0]} material={mats.darkSteel}>
              <cylinderGeometry args={[0.016, 0.018, 0.024, 14]} />
            </mesh>
            {/* Status LED: Amber = scanning waiting caller, Emerald = empty lobby / stop cancelled, Slate = idle */}
            <mesh position={[0.044, 0.012, 0.03]}>
              <sphereGeometry args={[0.007, 10, 10]} />
              <meshBasicMaterial
                color={
                  externalLobbyState === 'waiting'
                    ? '#f59e0b'
                    : externalLobbyState === 'departed_cancelled'
                      ? '#10b981'
                      : '#64748b'
                }
              />
            </mesh>
          </group>

          {/* Hoistway Guide Rails & Translucent Outer Landing Doors when Car Moves Vertically in Shaft */}
          {shaftActive && (
            <>
              <mesh position={[doorCenterX, doorH / 2, halfD + 0.095]}>
                <planeGeometry args={[doorW, doorH]} />
                <meshStandardMaterial
                  color="#94a3b8"
                  transparent
                  opacity={isCutaway ? 0.16 : 0.28}
                  roughness={0.18}
                  metalness={0.28}
                  depthWrite={false}
                />
              </mesh>
              <mesh position={[doorCenterX, doorH / 2, halfD + 0.097]}>
                <boxGeometry args={[0.016, doorH, 0.01]} />
                <meshStandardMaterial color="#18191e" metalness={0.7} roughness={0.35} />
              </mesh>
              {isCutaway && (
                <>
                  <mesh position={[-W / 2 - 0.03, 0.9, -halfD + 0.08]} material={mats.darkSteel}>
                    <boxGeometry args={[0.03, 9.2, 0.03]} />
                  </mesh>
                  <mesh position={[W / 2 + 0.03, 0.9, -halfD + 0.08]} material={mats.darkSteel}>
                    <boxGeometry args={[0.03, 9.2, 0.03]} />
                  </mesh>
                  <mesh position={[-W / 2 - 0.03, 0.9, halfD - 0.06]} material={mats.darkSteel}>
                    <boxGeometry args={[0.03, 9.2, 0.03]} />
                  </mesh>
                  <mesh position={[W / 2 + 0.03, 0.9, halfD - 0.06]} material={mats.darkSteel}>
                    <boxGeometry args={[0.03, 9.2, 0.03]} />
                  </mesh>
                </>
              )}
            </>
          )}

          {/* Bold Swiss Floor Supergraphic Plaque */}
          <group position={[supergraphicX, 1.48, halfD + 0.124]}>
            <mesh position={[0, 0, -0.004]} material={mats.darkSteelCutaway}>
              <boxGeometry args={[1.04, 1.04, 0.01]} />
            </mesh>
            <mesh position={[0, 0, 0.003]}>
              <planeGeometry args={[1.02, 1.02]} />
              <meshStandardMaterial
                map={supergraphicTex}
                roughness={0.88}
                transparent={isCutaway}
                opacity={isCutaway ? 0.65 : 1}
              />
            </mesh>
          </group>

          {renderWallSconce('sconce_hoist_left', [leftSconceX, 1.88, halfD + 0.122], 0)}
          {renderWallSconce('sconce_hoist_right', [rightSconceX, 1.88, halfD + 0.122], 0)}

          {!isCutaway && (
            <>
              <mesh position={[-lobbyW / 2, H / 2, halfD + lobbyD / 2 + 0.04]} material={mats.concrete}>
                <boxGeometry args={[0.08, H, lobbyD]} />
              </mesh>
              <mesh position={[lobbyW / 2, H / 2, halfD + lobbyD / 2 + 0.04]} material={mats.concrete}>
                <boxGeometry args={[0.08, H, lobbyD]} />
              </mesh>
              <mesh position={[0, H / 2, halfD + lobbyD + 0.04]} material={mats.concrete}>
                <boxGeometry args={[lobbyW, H, 0.08]} />
              </mesh>

              <mesh position={[-lobbyW / 2 + 0.048, 0.048, halfD + lobbyD / 2 + 0.04]} material={mats.darkSteel}>
                <boxGeometry args={[0.016, 0.095, lobbyD - 0.08]} />
              </mesh>
              <mesh position={[lobbyW / 2 - 0.048, 0.048, halfD + lobbyD / 2 + 0.04]} material={mats.darkSteel}>
                <boxGeometry args={[0.016, 0.095, lobbyD - 0.08]} />
              </mesh>
              <mesh position={[0, 0.048, halfD + lobbyD - 0.008]} material={mats.darkSteel}>
                <boxGeometry args={[lobbyW - 0.08, 0.095, 0.016]} />
              </mesh>

              {renderWallSconce('sconce_wall_left', [-lobbyW / 2 + 0.044, 1.88, halfD + 1.92], Math.PI / 2)}
              {renderWallSconce('sconce_wall_right', [lobbyW / 2 - 0.044, 1.88, halfD + 1.92], -Math.PI / 2)}

              <mesh position={[0, H, halfD + lobbyD / 2 + 0.04]} material={mats.ceiling}>
                <boxGeometry args={[lobbyW, 0.08, lobbyD]} />
              </mesh>
              <mesh position={[0, H - 0.044, halfD + 0.95]} rotation={[Math.PI / 2, 0, 0]} material={mats.ceilingLight}>
                <planeGeometry args={[lobbyW * 0.72, 0.14]} />
              </mesh>
              <mesh position={[0, H - 0.044, halfD + 2.25]} rotation={[Math.PI / 2, 0, 0]} material={mats.ceilingLight}>
                <planeGeometry args={[lobbyW * 0.52, 0.1]} />
              </mesh>
            </>
          )}

          {/* Slatted Warm Oak Lobby Bench */}
          <group position={[-lobbyW / 2 + 0.4, 0, halfD + 1.92]}>
            <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]} material={mats.shadow}>
              <planeGeometry args={[0.72, 1.72]} />
            </mesh>
            {BENCH_SLAT_XS.map((sx, idx) => (
              <mesh key={`slat_${idx}`} position={[sx, 0.435, 0]} material={mats.oak}>
                <boxGeometry args={[0.072, 0.03, 1.44]} />
              </mesh>
            ))}
            <mesh position={[0, 0.398, 0]} material={mats.darkSteel}>
              <boxGeometry args={[0.34, 0.036, 1.24]} />
            </mesh>
            {[-0.54, 0.54].map((lz, i) => (
              <group key={`leg_${i}`} position={[0, 0, lz]}>
                <mesh position={[0.175, 0.2, 0]} material={mats.darkSteel}>
                  <boxGeometry args={[0.034, 0.4, 0.044]} />
                </mesh>
                <mesh position={[-0.175, 0.2, 0]} material={mats.darkSteel}>
                  <boxGeometry args={[0.034, 0.4, 0.044]} />
                </mesh>
                <mesh position={[0, 0.016, 0]} material={mats.darkSteel}>
                  <boxGeometry args={[0.384, 0.028, 0.044]} />
                </mesh>
                <mesh position={[0, 0.402, 0]} material={mats.darkSteel}>
                  <boxGeometry args={[0.41, 0.028, 0.044]} />
                </mesh>
              </group>
            ))}
          </group>

          {/* Ceramic Planter with Instanced Architectural Ficus Canopy */}
          <group position={[lobbyW / 2 - 0.44, 0, halfD + 0.52]}>
            <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]} material={mats.shadow}>
              <planeGeometry args={[0.62, 0.62]} />
            </mesh>
            <mesh position={[0, 0.23, 0]} material={mats.ceramicPot}>
              <cylinderGeometry args={[0.21, 0.175, 0.46, 16]} />
            </mesh>
            <mesh position={[0, 0.455, 0]} material={mats.ceramicPot}>
              <cylinderGeometry args={[0.218, 0.212, 0.032, 16]} />
            </mesh>
            <mesh position={[0, 0.014, 0]} material={mats.darkSteel}>
              <cylinderGeometry args={[0.165, 0.165, 0.028, 14]} />
            </mesh>
            <mesh position={[0, 0.445, 0]} material={mats.trunk}>
              <cylinderGeometry args={[0.188, 0.188, 0.016, 14]} />
            </mesh>
            <mesh position={[0, 0.72, 0]} rotation={[0.04, 0, -0.05]} material={mats.trunk}>
              <cylinderGeometry args={[0.016, 0.024, 0.58, 6]} />
            </mesh>
            <mesh position={[0.055, 0.96, 0.03]} rotation={[0.22, 0, -0.42]} material={mats.trunk}>
              <cylinderGeometry args={[0.009, 0.014, 0.34, 6]} />
            </mesh>
            <mesh position={[-0.06, 0.99, -0.02]} rotation={[-0.18, 0, 0.45]} material={mats.trunk}>
              <cylinderGeometry args={[0.009, 0.014, 0.34, 6]} />
            </mesh>
            <mesh position={[0.01, 1.12, -0.04]} rotation={[-0.26, 0, -0.08]} material={mats.trunk}>
              <cylinderGeometry args={[0.008, 0.012, 0.3, 6]} />
            </mesh>
            <FicusCanopyInstances />
          </group>
        </>
      )}
    </group>
  );
});
