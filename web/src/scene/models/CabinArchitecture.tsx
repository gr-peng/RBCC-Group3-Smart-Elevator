import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { LiftClassSpec } from '../../engine/liftSpecs';
import { useGameStore } from '../../store/useGameStore';
import type { CameraMode } from '../../types/fleet';
import {
  getBrushedSteelTexture,
  getLedTransomTexture,
  getSlateFloorTexture,
} from '../textures/proceduralTextures';

interface CabinArchitectureProps {
  spec: LiftClassSpec;
  doorOpenProgress?: number;
  cameraMode: CameraMode;
  currentFloor: number;
  isMoving: boolean;
}

interface CabinDoorsProps {
  doorStyle: LiftClassSpec['door_style'];
  doorOpenProgress?: number;
  doorCenterX: number;
  doorSeamX: number;
  halfD: number;
  doorH: number;
  leafW: number;
  slideDist: number;
  isMoving: boolean;
  isCutaway: boolean;
  steelMat: THREE.MeshStandardMaterial;
  astragalMat: THREE.MeshStandardMaterial;
  grooveMat: THREE.MeshStandardMaterial;
  scuffMat: THREE.MeshStandardMaterial;
}

/**
 * Imperatively driven sliding doors + shaft seam streak:
 * updates THREE.Group positions inside useFrame so animating doors causes zero React re-renders.
 */
const CabinDoors: React.FC<CabinDoorsProps> = React.memo(({
  doorStyle,
  doorOpenProgress,
  doorCenterX,
  doorSeamX,
  halfD,
  doorH,
  leafW,
  slideDist,
  isMoving,
  isCutaway,
  steelMat,
  astragalMat,
  grooveMat,
  scuffMat,
}) => {
  const singleLeafRef = useRef<THREE.Group>(null);
  const leftLeafRef = useRef<THREE.Group>(null);
  const rightLeafRef = useRef<THREE.Group>(null);
  const shaftLightMeshRef = useRef<THREE.Mesh>(null);
  const shaftLightMatRef = useRef<THREE.MeshBasicMaterial>(null);

  useFrame((state) => {
    const progress = doorOpenProgress ?? useGameStore.getState().doorOpenProgress;
    if (doorStyle === 'side_telescopic') {
      if (singleLeafRef.current) {
        singleLeafRef.current.position.x = doorCenterX - progress * slideDist;
      }
    } else {
      if (leftLeafRef.current) {
        leftLeafRef.current.position.x = doorCenterX - leafW / 2 - progress * slideDist;
      }
      if (rightLeafRef.current) {
        rightLeafRef.current.position.x = doorCenterX + leafW / 2 + progress * slideDist;
      }
    }

    if (shaftLightMeshRef.current && shaftLightMatRef.current) {
      if (isMoving && progress < 0.08) {
        const t = state.clock.getElapsedTime();
        const cycle = (t * 0.95) % 1.0;
        shaftLightMeshRef.current.position.y = -(doorH / 2 - 0.28) + cycle * (doorH - 0.56);
        shaftLightMatRef.current.opacity = Math.sin(cycle * Math.PI) * 0.24;
      } else if (shaftLightMatRef.current.opacity !== 0) {
        shaftLightMatRef.current.opacity = 0;
      }
    }
  });

  const initOpen = doorOpenProgress ?? 0;

  return (
    <group position={[0, doorH / 2, halfD - 0.015]}>
      {doorStyle === 'side_telescopic' ? (
        <group ref={singleLeafRef} position={[doorCenterX - initOpen * slideDist, 0, 0]}>
          <mesh material={steelMat}>
            <boxGeometry args={[leafW - 0.01, doorH - 0.02, 0.026]} />
          </mesh>
          <mesh position={[(leafW - 0.01) / 2 - 0.008, 0, 0]} material={astragalMat}>
            <boxGeometry args={[0.02, doorH - 0.02, 0.032]} />
          </mesh>
          <mesh position={[0, 0, -0.014]} material={grooveMat}>
            <boxGeometry args={[0.006, doorH - 0.04, 0.003]} />
          </mesh>
          <mesh position={[0, 0, 0.014]} material={grooveMat}>
            <boxGeometry args={[0.006, doorH - 0.04, 0.003]} />
          </mesh>
          <mesh position={[0, -doorH / 2 + 0.08, -0.014]} material={scuffMat}>
            <boxGeometry args={[leafW - 0.03, 0.12, 0.003]} />
          </mesh>
        </group>
      ) : (
        <>
          <group ref={leftLeafRef} position={[doorCenterX - leafW / 2 - initOpen * slideDist, 0, 0]}>
            <mesh material={steelMat}>
              <boxGeometry args={[leafW - 0.008, doorH - 0.02, 0.026]} />
            </mesh>
            <mesh position={[(leafW - 0.008) / 2 - 0.008, 0, 0]} material={astragalMat}>
              <boxGeometry args={[0.018, doorH - 0.02, 0.032]} />
            </mesh>
            <mesh position={[-leafW * 0.14, 0, -0.014]} material={grooveMat}>
              <boxGeometry args={[0.005, doorH - 0.04, 0.003]} />
            </mesh>
            <mesh position={[-leafW * 0.14, 0, 0.014]} material={grooveMat}>
              <boxGeometry args={[0.005, doorH - 0.04, 0.003]} />
            </mesh>
            <mesh position={[-0.008, -doorH / 2 + 0.08, -0.014]} material={scuffMat}>
              <boxGeometry args={[leafW - 0.03, 0.12, 0.003]} />
            </mesh>
          </group>

          <group ref={rightLeafRef} position={[doorCenterX + leafW / 2 + initOpen * slideDist, 0, 0]}>
            <mesh material={steelMat}>
              <boxGeometry args={[leafW - 0.008, doorH - 0.02, 0.026]} />
            </mesh>
            <mesh position={[-(leafW - 0.008) / 2 + 0.008, 0, 0]} material={astragalMat}>
              <boxGeometry args={[0.018, doorH - 0.02, 0.032]} />
            </mesh>
            <mesh position={[leafW * 0.14, 0, -0.014]} material={grooveMat}>
              <boxGeometry args={[0.005, doorH - 0.04, 0.003]} />
            </mesh>
            <mesh position={[leafW * 0.14, 0, 0.014]} material={grooveMat}>
              <boxGeometry args={[0.005, doorH - 0.04, 0.003]} />
            </mesh>
            <mesh position={[0.008, -doorH / 2 + 0.08, -0.014]} material={scuffMat}>
              <boxGeometry args={[leafW - 0.03, 0.12, 0.003]} />
            </mesh>
          </group>
        </>
      )}

      {!isCutaway && (
        <mesh ref={shaftLightMeshRef} position={[doorSeamX, 0, -0.018]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[0.022, 0.42]} />
          <meshBasicMaterial
            ref={shaftLightMatRef}
            color="#fff8d6"
            transparent
            opacity={0}
            depthWrite={false}
          />
        </mesh>
      )}
    </group>
  );
});

/**
 * Parametric Neo-Brutalist Swiss Elevator Cabin.
 * Shares materials via useMemo and animates doors imperatively via CabinDoors.
 */
export const CabinArchitecture: React.FC<CabinArchitectureProps> = React.memo(({
  spec,
  doorOpenProgress,
  cameraMode,
  currentFloor,
  isMoving,
}) => {
  const W = spec.width_cm / 100;
  const D = spec.depth_cm / 100;
  const H = spec.height_cm / 100;
  const halfW = W / 2;
  const halfD = D / 2;

  const doorMinX = (spec.door_x_min_cm - spec.width_cm / 2) / 100;
  const doorMaxX = (spec.door_x_max_cm - spec.width_cm / 2) / 100;
  const doorW = spec.door_width_cm / 100;
  const doorH = 2.08;
  const doorCenterX = (doorMinX + doorMaxX) / 2;

  const leftJambW = Math.max(0.04, doorMinX - -halfW);
  const rightJambW = Math.max(0.04, halfW - doorMaxX);

  const isCutaway = cameraMode === 'cutaway';
  const isOverhead = cameraMode === 'overhead_tof';

  const steelTex = useMemo(() => getBrushedSteelTexture(), []);
  const slateTex = useMemo(() => getSlateFloorTexture(), []);
  const ledTex = useMemo(
    () => getLedTransomTexture(currentFloor, isMoving ? 'down' : 'idle'),
    [currentFloor, isMoving],
  );

  // Shared materials per camera transparency state (disposed on change/unmount)
  const mats = useMemo(() => {
    const slateFloor = new THREE.MeshStandardMaterial({
      map: slateTex,
      roughness: 0.82,
      metalness: 0.08,
    });
    const steelWall = new THREE.MeshStandardMaterial({
      map: steelTex,
      color: '#cfd4d9',
      metalness: 0.64,
      roughness: 0.34,
    });
    const steelSideCutaway = new THREE.MeshStandardMaterial({
      map: steelTex,
      color: '#c8cdd2',
      metalness: 0.64,
      roughness: 0.34,
      transparent: isCutaway,
      opacity: isCutaway ? 0.14 : 1,
    });
    const steelDoor = new THREE.MeshStandardMaterial({
      map: steelTex,
      color: '#bcc2c8',
      metalness: 0.74,
      roughness: 0.3,
      transparent: isCutaway,
      opacity: isCutaway ? 0.32 : 1,
    });
    const kickplate = new THREE.MeshStandardMaterial({
      color: '#adb3ba',
      metalness: 0.82,
      roughness: 0.28,
    });
    const kickplateCutaway = new THREE.MeshStandardMaterial({
      color: '#adb3ba',
      metalness: 0.82,
      roughness: 0.28,
      transparent: isCutaway,
      opacity: isCutaway ? 0.18 : 1,
    });
    const sill = new THREE.MeshStandardMaterial({
      color: '#969ca3',
      metalness: 0.86,
      roughness: 0.26,
    });
    const darkReveal = new THREE.MeshStandardMaterial({ color: '#0b0b0d', roughness: 0.6 });
    const ledBaseboard = new THREE.MeshStandardMaterial({
      color: '#fffdf2',
      emissive: '#fff6d6',
      emissiveIntensity: 0.85,
      roughness: 0.25,
    });
    const mirrorGlass = new THREE.MeshStandardMaterial({
      color: '#dce4ec',
      metalness: 0.95,
      roughness: 0.07,
    });
    const mirrorBezel = new THREE.MeshStandardMaterial({
      color: '#141418',
      metalness: 0.72,
      roughness: 0.28,
    });
    const handrailBar = new THREE.MeshStandardMaterial({
      color: '#141417',
      metalness: 0.58,
      roughness: 0.36,
    });
    const handrailCutaway = new THREE.MeshStandardMaterial({
      color: '#141417',
      metalness: 0.58,
      roughness: 0.36,
      transparent: isCutaway,
      opacity: isCutaway ? 0.25 : 1,
    });
    const bracketPost = new THREE.MeshStandardMaterial({
      color: '#969ca4',
      metalness: 0.85,
      roughness: 0.25,
    });
    const bracketFlange = new THREE.MeshStandardMaterial({
      color: '#1a1b1f',
      metalness: 0.65,
      roughness: 0.32,
    });
    const frontJamb = new THREE.MeshStandardMaterial({
      color: '#19191d',
      metalness: 0.48,
      roughness: 0.42,
      transparent: isCutaway,
      opacity: isCutaway ? 0.24 : 1,
    });
    const frontHeader = new THREE.MeshStandardMaterial({
      color: '#131316',
      metalness: 0.48,
      roughness: 0.42,
      transparent: isCutaway,
      opacity: isCutaway ? 0.26 : 1,
    });
    const astragal = new THREE.MeshStandardMaterial({
      color: '#111113',
      roughness: 0.85,
      metalness: 0.05,
      transparent: isCutaway,
      opacity: isCutaway ? 0.32 : 1,
    });
    const doorGroove = new THREE.MeshStandardMaterial({
      color: '#16171a',
      roughness: 0.5,
      transparent: isCutaway,
      opacity: isCutaway ? 0.25 : 0.9,
    });
    const doorScuff = new THREE.MeshStandardMaterial({
      color: '#a5abb2',
      metalness: 0.85,
      roughness: 0.25,
      transparent: isCutaway,
      opacity: isCutaway ? 0.28 : 1,
    });
    const ceilingSlab = new THREE.MeshStandardMaterial({ color: '#17171a', roughness: 0.62 });
    const ceilingRaft = new THREE.MeshStandardMaterial({
      color: '#232429',
      metalness: 0.35,
      roughness: 0.52,
    });
    const ceilingPanel = new THREE.MeshStandardMaterial({
      color: '#faf8f0',
      emissive: '#fffdf4',
      emissiveIntensity: 0.62,
      roughness: 0.3,
    });
    const coveStrip = new THREE.MeshStandardMaterial({
      color: '#fffdf4',
      emissive: '#fffdf4',
      emissiveIntensity: 1.2,
      roughness: 0.2,
    });
    const tofCollar = new THREE.MeshStandardMaterial({
      color: '#8f959e',
      metalness: 0.82,
      roughness: 0.28,
    });
    const tofBody = new THREE.MeshStandardMaterial({
      color: '#121215',
      roughness: 0.32,
      metalness: 0.55,
    });
    const tofLens = new THREE.MeshStandardMaterial({
      color: '#161822',
      metalness: 0.95,
      roughness: 0.05,
    });
    const tofIr = new THREE.MeshStandardMaterial({
      color: '#301820',
      metalness: 0.85,
      roughness: 0.12,
    });

    return {
      slateFloor,
      steelWall,
      steelSideCutaway,
      steelDoor,
      kickplate,
      kickplateCutaway,
      sill,
      darkReveal,
      ledBaseboard,
      mirrorGlass,
      mirrorBezel,
      handrailBar,
      handrailCutaway,
      bracketPost,
      bracketFlange,
      frontJamb,
      frontHeader,
      astragal,
      doorGroove,
      doorScuff,
      ceilingSlab,
      ceilingRaft,
      ceilingPanel,
      coveStrip,
      tofCollar,
      tofBody,
      tofLens,
      tofIr,
    };
  }, [steelTex, slateTex, isCutaway]);

  useEffect(() => {
    return () => {
      Object.values(mats).forEach((m) => m.dispose());
    };
  }, [mats]);

  // Refs for lightweight ToF pulse & transom indicator
  const tofPulseMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const transomGlowMatRef = useRef<THREE.MeshBasicMaterial>(null);

  useFrame((state) => {
    const t = state.clock.getElapsedTime();
    if (tofPulseMatRef.current) {
      tofPulseMatRef.current.opacity = 0.62 + 0.35 * (0.5 + 0.5 * Math.sin(t * 2.4));
    }
    if (transomGlowMatRef.current) {
      transomGlowMatRef.current.opacity = isMoving
        ? 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(t * 5.2))
        : 0.12;
    }
  });

  // Exact 10 cm architectural floor grid seams matching `localSolver.ts`
  const gridGeometry = useMemo(() => {
    const pts: number[] = [];
    const y = 0.0025;
    for (let c = 0; c <= spec.cols; c++) {
      const x = -halfW + (c * spec.cell_cm) / 100;
      pts.push(x, y, -halfD, x, y, halfD);
    }
    for (let r = 0; r <= spec.rows; r++) {
      const z = halfD - (r * spec.cell_cm) / 100;
      pts.push(-halfW, y, z, halfW, y, z);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return geo;
  }, [spec.cols, spec.rows, spec.cell_cm, halfW, halfD]);

  const frameEdgesGeo = useMemo(() => {
    const box = new THREE.BoxGeometry(W, H, D);
    const edges = new THREE.EdgesGeometry(box);
    box.dispose();
    return edges;
  }, [W, H, D]);

  useEffect(() => {
    return () => {
      gridGeometry.dispose();
      frameEdgesGeo.dispose();
    };
  }, [gridGeometry, frameEdgesGeo]);

  const leafW = spec.door_style === 'side_telescopic' ? doorW : doorW / 2;
  const slideDist = spec.door_style === 'side_telescopic' ? doorW * 0.92 : (doorW / 2) * 0.94;

  const rearRailLen = Math.max(0.5, W - 0.16);
  const rearBracketXs =
    W >= 1.95
      ? [-rearRailLen * 0.38, 0, rearRailLen * 0.38]
      : [-rearRailLen * 0.34, rearRailLen * 0.34];

  const rightRailLen = Math.max(0.36, D - 0.62);
  const rightRailCenterZ = -0.2;
  const rightBracketZs = [
    rightRailCenterZ - rightRailLen * 0.33,
    rightRailCenterZ + rightRailLen * 0.33,
  ];

  const leftRailLen = spec.dual_cop ? rightRailLen : Math.max(0.5, D - 0.28);
  const leftRailCenterZ = spec.dual_cop ? rightRailCenterZ : -0.05;
  const leftBracketZs = [
    leftRailCenterZ - leftRailLen * 0.34,
    leftRailCenterZ + leftRailLen * 0.34,
  ];

  const mirrorW = W - 0.18;
  const mirrorH = H * 0.42;
  const mirrorY = 0.34;
  const bezelThick = 0.022;
  const doorSeamX = spec.door_style === 'side_telescopic' ? doorMaxX - 0.01 : doorCenterX;

  return (
    <group name="cabin-architecture">
      {/* Dark Architectural Basalt / Slate Floor Slab (#161618) */}
      <mesh position={[0, -0.04, 0]} material={mats.slateFloor} userData={{ vrWalkableFloor: 'cabin' }}>
        <boxGeometry args={[W + 0.08, 0.08, D + 0.08]} />
      </mesh>

      {/* Subtle 10 cm Solver Grid Floor Seams */}
      <lineSegments geometry={gridGeometry}>
        <lineBasicMaterial color="#34353c" transparent opacity={isOverhead ? 0.85 : 0.38} />
      </lineSegments>

      {/* Extruded Metallic Door Threshold Sill with Center Track Groove */}
      <group position={[doorCenterX, 0.004, halfD - 0.015]}>
        <mesh material={mats.sill}>
          <boxGeometry args={[doorW + 0.08, 0.008, 0.06]} />
        </mesh>
        <mesh position={[0, 0.0045, 0.002]} material={mats.darkReveal}>
          <boxGeometry args={[doorW + 0.04, 0.002, 0.012]} />
        </mesh>
      </group>

      {/* Rear Wall (-Z) */}
      <group position={[0, H / 2, -halfD - 0.025]}>
        <mesh material={mats.steelWall}>
          <boxGeometry args={[W + 0.06, H, 0.05]} />
        </mesh>
        <mesh position={[0, -H / 2 + 0.075, 0.029]} material={mats.kickplate}>
          <boxGeometry args={[W - 0.004, 0.13, 0.01]} />
        </mesh>
        <mesh position={[0, -H / 2 + 0.145, 0.027]} material={mats.darkReveal}>
          <boxGeometry args={[W - 0.004, 0.012, 0.006]} />
        </mesh>
        {!isOverhead && (
          <mesh position={[0, -H / 2 + 0.012, 0.029]} material={mats.ledBaseboard}>
            <boxGeometry args={[W - 0.06, 0.012, 0.008]} />
          </mesh>
        )}

        {!isOverhead && (
          <group position={[0, mirrorY, 0.028]}>
            <mesh position={[0, 0, 0.002]} material={mats.mirrorGlass}>
              <planeGeometry args={[mirrorW, mirrorH]} />
            </mesh>
            <mesh position={[0, mirrorH / 2 + bezelThick / 2, 0.006]} material={mats.mirrorBezel}>
              <boxGeometry args={[mirrorW + bezelThick * 2, bezelThick, 0.014]} />
            </mesh>
            <mesh position={[0, -mirrorH / 2 - bezelThick / 2, 0.006]} material={mats.mirrorBezel}>
              <boxGeometry args={[mirrorW + bezelThick * 2, bezelThick, 0.014]} />
            </mesh>
            <mesh position={[-mirrorW / 2 - bezelThick / 2, 0, 0.006]} material={mats.mirrorBezel}>
              <boxGeometry args={[bezelThick, mirrorH, 0.014]} />
            </mesh>
            <mesh position={[mirrorW / 2 + bezelThick / 2, 0, 0.006]} material={mats.mirrorBezel}>
              <boxGeometry args={[bezelThick, mirrorH, 0.014]} />
            </mesh>
            <mesh position={[0, -mirrorH / 2 - 0.002, 0.014]} material={mats.kickplate}>
              <boxGeometry args={[mirrorW, 0.005, 0.003]} />
            </mesh>
          </group>
        )}

        <mesh position={[0, -0.14, 0.028]} material={mats.darkReveal}>
          <boxGeometry args={[W - 0.02, 0.016, 0.008]} />
        </mesh>
      </group>

      {/* Left Wall (-X) */}
      <group position={[-halfW - 0.025, H / 2, 0]}>
        <mesh material={mats.steelSideCutaway}>
          <boxGeometry args={[0.05, H, D + 0.04]} />
        </mesh>
        <mesh position={[0.029, -H / 2 + 0.075, 0]} material={mats.kickplateCutaway}>
          <boxGeometry args={[0.01, 0.13, D - 0.02]} />
        </mesh>
        {!isOverhead && !isCutaway && (
          <mesh position={[0.029, -H / 2 + 0.012, 0]} material={mats.ledBaseboard}>
            <boxGeometry args={[0.008, 0.012, D - 0.08]} />
          </mesh>
        )}
      </group>

      {/* Right Wall (+X) */}
      <group position={[halfW + 0.025, H / 2, 0]}>
        <mesh material={mats.steelWall}>
          <boxGeometry args={[0.05, H, D + 0.04]} />
        </mesh>
        <mesh position={[-0.029, -H / 2 + 0.075, 0]} material={mats.kickplate}>
          <boxGeometry args={[0.01, 0.13, D - 0.02]} />
        </mesh>
        <mesh position={[-0.027, -H / 2 + 0.145, 0]} material={mats.darkReveal}>
          <boxGeometry args={[0.006, 0.012, D - 0.02]} />
        </mesh>
        {!isOverhead && (
          <mesh position={[-0.029, -H / 2 + 0.012, 0]} material={mats.ledBaseboard}>
            <boxGeometry args={[0.008, 0.012, D - 0.08]} />
          </mesh>
        )}
      </group>

      {/* Matte-Black Perimeter Handrail */}
      <group position={[0, 0.9, 0]}>
        <mesh position={[0, 0, -halfD + 0.058]} rotation={[0, 0, Math.PI / 2]} material={mats.handrailBar}>
          <cylinderGeometry args={[0.018, 0.018, rearRailLen, 10]} />
        </mesh>
        {[-rearRailLen / 2, rearRailLen / 2].map((ex, i) => (
          <mesh key={`rear_cap_${i}`} position={[ex, 0, -halfD + 0.058]} material={mats.handrailBar}>
            <sphereGeometry args={[0.018, 8, 8]} />
          </mesh>
        ))}
        {rearBracketXs.map((bx, i) => (
          <group key={`rear_st_${i}`} position={[bx, 0, -halfD]}>
            <mesh position={[0, 0, 0.03]} rotation={[Math.PI / 2, 0, 0]} material={mats.bracketPost}>
              <cylinderGeometry args={[0.009, 0.009, 0.056, 8]} />
            </mesh>
            <mesh position={[0, 0, 0.005]} rotation={[Math.PI / 2, 0, 0]} material={mats.bracketFlange}>
              <cylinderGeometry args={[0.022, 0.024, 0.008, 10]} />
            </mesh>
          </group>
        ))}

        <mesh position={[-halfW + 0.058, 0, leftRailCenterZ]} rotation={[Math.PI / 2, 0, 0]} material={mats.handrailCutaway}>
          <cylinderGeometry args={[0.018, 0.018, leftRailLen, 10]} />
        </mesh>
        {!isCutaway &&
          leftBracketZs.map((bz, i) => (
            <group key={`left_st_${i}`} position={[-halfW, 0, bz]}>
              <mesh position={[0.03, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={mats.bracketPost}>
                <cylinderGeometry args={[0.009, 0.009, 0.056, 8]} />
              </mesh>
              <mesh position={[0.005, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={mats.bracketFlange}>
                <cylinderGeometry args={[0.022, 0.024, 0.008, 10]} />
              </mesh>
            </group>
          ))}

        <mesh position={[halfW - 0.058, 0, rightRailCenterZ]} rotation={[Math.PI / 2, 0, 0]} material={mats.handrailBar}>
          <cylinderGeometry args={[0.018, 0.018, rightRailLen, 10]} />
        </mesh>
        {[rightRailCenterZ - rightRailLen / 2, rightRailCenterZ + rightRailLen / 2].map((ez, i) => (
          <mesh key={`right_cap_${i}`} position={[halfW - 0.058, 0, ez]} material={mats.handrailBar}>
            <sphereGeometry args={[0.018, 8, 8]} />
          </mesh>
        ))}
        {rightBracketZs.map((bz, i) => (
          <group key={`right_st_${i}`} position={[halfW, 0, bz]}>
            <mesh position={[-0.03, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={mats.bracketPost}>
              <cylinderGeometry args={[0.009, 0.009, 0.056, 8]} />
            </mesh>
            <mesh position={[-0.005, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={mats.bracketFlange}>
              <cylinderGeometry args={[0.022, 0.024, 0.008, 10]} />
            </mesh>
          </group>
        ))}
      </group>

      {/* Front Wall Jambs, Header & Interior LED Floor Transom (+Z) */}
      {!isOverhead && (
        <group position={[0, 0, halfD + 0.02]}>
          <mesh position={[-halfW + leftJambW / 2, H / 2, 0]} material={mats.frontJamb}>
            <boxGeometry args={[leftJambW, H, 0.05]} />
          </mesh>
          <mesh position={[halfW - rightJambW / 2, H / 2, 0]} material={mats.frontJamb}>
            <boxGeometry args={[rightJambW, H, 0.05]} />
          </mesh>
          <mesh position={[0, doorH + (H - doorH) / 2, 0]} material={mats.frontHeader}>
            <boxGeometry args={[W + 0.06, H - doorH, 0.06]} />
          </mesh>

          <group position={[doorCenterX, doorH + (H - doorH) / 2, -0.032]} rotation={[0, Math.PI, 0]}>
            <mesh position={[0, 0, -0.004]} material={mats.mirrorBezel}>
              <boxGeometry args={[0.45, 0.165, 0.012]} />
            </mesh>
            <mesh position={[0, 0, 0.004]}>
              <planeGeometry args={[0.42, 0.14]} />
              <meshBasicMaterial map={ledTex} />
            </mesh>
            <mesh position={[0, -0.078, 0.005]}>
              <planeGeometry args={[0.42, 0.012]} />
              <meshBasicMaterial
                ref={transomGlowMatRef}
                color="#faf089"
                transparent
                opacity={0.12}
              />
            </mesh>
          </group>
        </group>
      )}

      {/* Imperatively Animated Sliding Cabin Doors */}
      {!isOverhead && (
        <CabinDoors
          doorStyle={spec.door_style}
          doorOpenProgress={doorOpenProgress}
          doorCenterX={doorCenterX}
          doorSeamX={doorSeamX}
          halfD={halfD}
          doorH={doorH}
          leafW={leafW}
          slideDist={slideDist}
          isMoving={isMoving}
          isCutaway={isCutaway}
          steelMat={mats.steelDoor}
          astragalMat={mats.astragal}
          grooveMat={mats.doorGroove}
          scuffMat={mats.doorScuff}
        />
      )}

      {/* Recessed Architectural Ceiling Perimeter Cove Lighting + ToF Sensor Puck */}
      {!isCutaway && !isOverhead && (
        <group position={[0, H, 0]}>
          <mesh position={[0, 0.03, 0]} material={mats.ceilingSlab}>
            <boxGeometry args={[W + 0.08, 0.06, D + 0.08]} />
          </mesh>
          <mesh position={[0, -0.016, 0]} material={mats.ceilingRaft}>
            <boxGeometry args={[W - 0.16, 0.022, D - 0.16]} />
          </mesh>
          <mesh position={[0, -0.028, 0]} rotation={[Math.PI / 2, 0, 0]} material={mats.ceilingPanel}>
            <planeGeometry args={[W - 0.3, D - 0.3]} />
          </mesh>
          <mesh position={[0, -0.006, -halfD + 0.04]} rotation={[Math.PI / 2, 0, 0]} material={mats.coveStrip}>
            <planeGeometry args={[W - 0.04, 0.045]} />
          </mesh>
          <mesh position={[0, -0.006, halfD - 0.04]} rotation={[Math.PI / 2, 0, 0]} material={mats.coveStrip}>
            <planeGeometry args={[W - 0.04, 0.045]} />
          </mesh>
          <mesh position={[-halfW + 0.04, -0.006, 0]} rotation={[Math.PI / 2, 0, 0]} material={mats.coveStrip}>
            <planeGeometry args={[0.045, D - 0.08]} />
          </mesh>
          <mesh position={[halfW - 0.04, -0.006, 0]} rotation={[Math.PI / 2, 0, 0]} material={mats.coveStrip}>
            <planeGeometry args={[0.045, D - 0.08]} />
          </mesh>

          <group position={[0, -0.036, 0]}>
            <mesh position={[0, 0.008, 0]} material={mats.tofCollar}>
              <cylinderGeometry args={[0.092, 0.088, 0.01, 16]} />
            </mesh>
            <mesh position={[0, -0.008, 0]} material={mats.tofBody}>
              <cylinderGeometry args={[0.082, 0.074, 0.028, 16]} />
            </mesh>
            <mesh position={[0, -0.023, 0]} material={mats.tofLens}>
              <cylinderGeometry args={[0.036, 0.032, 0.008, 14]} />
            </mesh>
            {[-0.022, 0.022].map((ox, i) => (
              <mesh key={`ir_${i}`} position={[ox, -0.023, 0.045]} material={mats.tofIr}>
                <cylinderGeometry args={[0.005, 0.005, 0.006, 8]} />
              </mesh>
            ))}
            <mesh position={[0, -0.023, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.048, 0.058, 20]} />
              <meshBasicMaterial ref={tofPulseMatRef} color="#faf089" transparent opacity={0.88} />
            </mesh>
          </group>
        </group>
      )}

      {isCutaway && (
        <group position={[0, H - 0.02, 0]}>
          <mesh position={[0, 0, -halfD + 0.02]} material={mats.coveStrip}>
            <boxGeometry args={[W - 0.04, 0.016, 0.016]} />
          </mesh>
          <mesh position={[halfW - 0.02, 0, 0]} material={mats.coveStrip}>
            <boxGeometry args={[0.016, 0.016, D - 0.04]} />
          </mesh>
        </group>
      )}

      <lineSegments position={[0, H / 2, 0]} geometry={frameEdgesGeo}>
        <lineBasicMaterial color="#000000" transparent opacity={isCutaway || isOverhead ? 0.55 : 0.12} />
      </lineSegments>
    </group>
  );
});
