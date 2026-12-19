import React, { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  CommuterFigure,
  Geo,
  dampVal,
  matContactShadow,
  matStd,
} from './AvatarModels';
import { ModelSlot } from './ModelSlot';

export interface PropModelsProps {
  variant: 'luggage' | 'fragile_model' | 'delivery_cart';
  colorVariant?: number;
  isMoving?: boolean;
  /** Optional continuous ground velocity ref (m/s) fed by RiderAvatars */
  speedRef?: React.MutableRefObject<number>;
}

/**
 * Detailed 28" Ribbed Polycarbonate Check-In / Carry-On Suitcase with recessed
 * zipper track, reinforced corner bumpers, #FAF089 luggage tag, dual chrome
 * telescopic rods, 4 rotating dual-spinner casters, and dynamic tilt when moving.
 */
const PolycarbonateSuitcase: React.FC<{
  isMoving: boolean;
  speedRef?: React.MutableRefObject<number>;
}> = ({ isMoving, speedRef }) => {
  const casePivotRef = useRef<THREE.Group>(null);
  const tagRef = useRef<THREE.Group>(null);
  const wheelRefs = useRef<Array<THREE.Group | null>>([null, null, null, null]);
  const liveRef = useRef({ isMoving, speedRef });
  liveRef.current = { isMoving, speedRef };
  const tiltRef = useRef(0);
  const phaseRef = useRef(0);

  const shellMat = matStd('#38404a', 0.36, { metalness: 0.38 });
  const ribMat = matStd('#2b323b', 0.42, { metalness: 0.42 });
  const bumperMat = matStd('#191b1f', 0.72);
  const zipperMat = matStd('#141518', 0.82);
  const chromeMat = matStd('#d4d8de', 0.18, { metalness: 0.88 });
  const handleGripMat = matStd('#16171a', 0.74);
  const yellowTagMat = matStd('#faf089', 0.48);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const { isMoving: movingFlag, speedRef: sRef } = liveRef.current;
    const speed = sRef ? sRef.current : movingFlag ? 1.0 : 0;
    const movingNow = sRef ? speed > 0.04 : movingFlag;

    const targetTilt = movingNow ? -0.075 : 0;
    tiltRef.current = dampVal(tiltRef.current, targetTilt, 8, dt);

    if (movingNow) {
      phaseRef.current += dt * Math.max(0.5, speed) * 8.5;
      const wheelSpin = (Math.max(0.25, speed) / 0.028) * dt;
      for (let i = 0; i < 4; i++) {
        const w = wheelRefs.current[i];
        if (w) w.rotation.x += wheelSpin;
      }
    }

    if (casePivotRef.current) {
      casePivotRef.current.rotation.x = tiltRef.current;
      casePivotRef.current.rotation.z = movingNow ? Math.sin(phaseRef.current) * 0.012 : 0;
    }
    if (tagRef.current) {
      tagRef.current.rotation.x = movingNow ? 0.24 + Math.sin(phaseRef.current * 1.4) * 0.14 : 0.04;
      tagRef.current.rotation.z = movingNow ? Math.cos(phaseRef.current) * 0.08 : 0;
    }
  });

  const casterOffsets: Array<[number, number, number]> = [
    [-0.095, 0.028, -0.155],
    [0.095, 0.028, -0.155],
    [-0.095, 0.028, 0.155],
    [0.095, 0.028, 0.155],
  ];

  const cornerOffsets: Array<[number, number, number]> = [
    [-0.125, 0.65, -0.205],
    [0.125, 0.65, -0.205],
    [-0.125, 0.65, 0.205],
    [0.125, 0.65, 0.205],
    [-0.125, 0.075, -0.205],
    [0.125, 0.075, -0.205],
    [-0.125, 0.075, 0.205],
    [0.125, 0.075, 0.205],
  ];

  return (
    <group position={[0.24, 0, 0.11]}>
      <mesh
        position={[0, 0.006, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        geometry={Geo.circle(0.25, 18)}
        material={matContactShadow()}
      />

      <group ref={casePivotRef}>
        {/* 4 Dual-Spinner Caster Assemblies (bottom at y = 0.000) */}
        {casterOffsets.map(([cx, cy, cz], idx) => (
          <group key={idx} position={[cx, cy, cz]}>
            {/* Caster Fork Housing */}
            <mesh position={[0, 0.022, 0]} geometry={Geo.cyl(0.015, 0.018, 0.028, 8)} material={bumperMat} />
            {/* Dual Twin-Spinner Wheel Discs */}
            <group
              ref={(el) => {
                wheelRefs.current[idx] = el;
              }}
            >
              <mesh position={[-0.011, 0, 0]} rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.027, 0.027, 0.01, 12)} material={bumperMat} />
              <mesh position={[0.011, 0, 0]} rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.027, 0.027, 0.01, 12)} material={bumperMat} />
              <mesh rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.01, 0.01, 0.028, 8)} material={chromeMat} />
            </group>
          </group>
        ))}

        {/* Main 28" Polycarbonate Shell (y = 0.056 to 0.676) */}
        <mesh position={[0, 0.366, 0]} geometry={Geo.box(0.256, 0.612, 0.416)} material={shellMat} />

        {/* Architectural Horizontal Rimowa-Style Ribs */}
        {[0.15, 0.24, 0.33, 0.42, 0.51, 0.60].map((ry, ri) => (
          <mesh key={ri} position={[0, ry, 0]} geometry={Geo.box(0.266, 0.018, 0.426)} material={ribMat} />
        ))}

        {/* Continuous Recessed Matte Zipper Track around Center Clamshell Seam */}
        <mesh position={[0, 0.366, 0]} geometry={Geo.box(0.018, 0.622, 0.424)} material={zipperMat} />

        {/* Flush TSA Lock Plate on Front Edge */}
        <mesh position={[0, 0.43, 0.212]} geometry={Geo.box(0.044, 0.072, 0.01)} material={bumperMat} />
        <mesh position={[0, 0.43, 0.218]} geometry={Geo.box(0.018, 0.022, 0.006)} material={chromeMat} />

        {/* 8 Reinforced Matte Polymer Corner Bumpers */}
        {cornerOffsets.map(([bx, by, bz], bi) => (
          <mesh key={bi} position={[bx, by, bz]} geometry={Geo.box(0.036, 0.052, 0.036)} material={bumperMat} />
        ))}

        {/* Flush Top & Side Carry Handles */}
        <mesh position={[0, 0.684, 0.075]} geometry={Geo.box(0.034, 0.022, 0.145)} material={handleGripMat} />
        <mesh position={[0, 0.366, 0.216]} geometry={Geo.box(0.028, 0.15, 0.02)} material={handleGripMat} />

        {/* Iconic #FAF089 Butter-Yellow Luggage Tag Dangling from Top Handle */}
        <group ref={tagRef} position={[0.045, 0.672, 0.115]}>
          <mesh position={[0, -0.022, 0]} geometry={Geo.cyl(0.003, 0.003, 0.044, 6)} material={handleGripMat} />
          <mesh position={[0, -0.068, 0]} rotation={[0, 0.25, 0]} geometry={Geo.box(0.044, 0.066, 0.008)} material={yellowTagMat} />
          <mesh position={[0, -0.068, 0.005]} rotation={[0, 0.25, 0]} geometry={Geo.box(0.028, 0.038, 0.002)} material={matStd('#18181a', 0.6)} />
        </group>

        {/* Dual Brushed-Chrome Telescopic Rods & Ergonomic Grip (top at y = 0.84 m -> exact hand contact!) */}
        <mesh position={[0, 0.678, -0.065]} geometry={Geo.cyl(0.015, 0.015, 0.022, 8)} material={bumperMat} />
        <mesh position={[0, 0.678, 0.065]} geometry={Geo.cyl(0.015, 0.015, 0.022, 8)} material={bumperMat} />
        <mesh position={[0, 0.76, -0.065]} geometry={Geo.cyl(0.0075, 0.0075, 0.165, 8)} material={chromeMat} />
        <mesh position={[0, 0.76, 0.065]} geometry={Geo.cyl(0.0075, 0.0075, 0.165, 8)} material={chromeMat} />
        {/* Contoured Top Telescopic Grip */}
        <mesh position={[0, 0.842, 0]} rotation={[Math.PI / 2, 0, 0]} geometry={Geo.cap(0.014, 0.135, 4, 8)} material={handleGripMat} />
      </group>
    </group>
  );
};

/**
 * Museum-Grade HKUST(GZ) Architectural Scale Model carried in both forearms.
 * Features stepped foamcore contour base, miniature multi-tower campus geometry,
 * elevated skybridge, warm illuminated atrium strip, tiny geometric scale trees,
 * and a crisp corner-framed clear acrylic showcase cover.
 */
export const HkustScaleModel: React.FC<{
  isMoving: boolean;
  speedRef?: React.MutableRefObject<number>;
}> = ({ isMoving, speedRef }) => {
  const trayRef = useRef<THREE.Group>(null);
  const phaseRef = useRef(0);
  const liveRef = useRef({ isMoving, speedRef });
  liveRef.current = { isMoving, speedRef };

  const baseTrayMat = matStd('#3a332b', 0.72);
  const foamLayer1Mat = matStd('#efece3', 0.84);
  const foamLayer2Mat = matStd('#e5e1d5', 0.86);
  const museumWhiteMat = matStd('#f8f7f3', 0.62);
  const balsaWoodMat = matStd('#d9c2a0', 0.74);
  const balsaDarkMat = matStd('#bda27e', 0.76);
  const atriumGlowMat = matStd('#fff0a8', 0.35, {
    emissive: '#ffe07d',
    emissiveIntensity: 0.72,
  });
  const treeFoliageMat = matStd('#7e8e78', 0.84);
  const treeTrunkMat = matStd('#4e3e32', 0.8);
  const acrylicGlassMat = matStd('#ffffff', 0.06, {
    metalness: 0.12,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  });
  const frameEdgeMat = matStd('#1c1e22', 0.42, { metalness: 0.65 });

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const { isMoving: movingFlag, speedRef: sRef } = liveRef.current;
    const speed = sRef ? sRef.current : movingFlag ? 0.9 : 0;
    const movingNow = sRef ? speed > 0.04 : movingFlag;
    if (movingNow) {
      phaseRef.current += dt * Math.max(0.45, speed) * 5.6;
    }
    if (trayRef.current) {
      trayRef.current.position.y = 1.042 + (movingNow ? Math.cos(2 * phaseRef.current) * 0.006 : 0);
      trayRef.current.rotation.z = movingNow ? Math.sin(phaseRef.current) * 0.015 : 0;
    }
  });

  // Vitrine dimensions: W=0.47, H=0.30, D=0.35 (centered at y = 0.162 above base)
  const vW = 0.47;
  const vH = 0.30;
  const vD = 0.35;
  const mT = 0.006;

  return (
    <group ref={trayRef} position={[0, 1.042, 0.17]}>
      {/* Dark Walnut Presentation Plinth Base (bottom rests on student's forearms at y ≈ 1.03 m) */}
      <mesh position={[0, 0, 0]} geometry={Geo.box(0.49, 0.018, 0.37)} material={baseTrayMat} />

      {/* Stepped Topographic Foamcore Site Contours */}
      <mesh position={[0, 0.016, 0]} geometry={Geo.box(0.46, 0.014, 0.34)} material={foamLayer1Mat} />
      <mesh position={[-0.04, 0.028, -0.02]} geometry={Geo.box(0.35, 0.012, 0.25)} material={foamLayer2Mat} />
      <mesh position={[-0.08, 0.038, -0.04]} geometry={Geo.box(0.22, 0.01, 0.16)} material={foamLayer1Mat} />

      {/* Subtle Warm Illuminated Central Atrium Concourse Strip */}
      <mesh position={[0.01, 0.035, 0.065]} geometry={Geo.box(0.24, 0.008, 0.034)} material={atriumGlowMat} />
      <mesh position={[-0.01, 0.045, -0.01]} geometry={Geo.box(0.042, 0.012, 0.12)} material={atriumGlowMat} />

      {/* Miniature HKUST(GZ) Multi-Tower Architectural Blocks */}
      {/* West Museum-White Academic Tower */}
      <mesh position={[-0.125, 0.135, -0.045]} geometry={Geo.box(0.105, 0.19, 0.095)} material={museumWhiteMat} />
      <mesh position={[-0.125, 0.236, -0.045]} geometry={Geo.box(0.112, 0.012, 0.102)} material={balsaDarkMat} />

      {/* Central Tall Balsa-Wood Cantilevered Hub Tower */}
      <mesh position={[0.045, 0.168, -0.03]} geometry={Geo.box(0.11, 0.265, 0.088)} material={balsaWoodMat} />
      {/* Iconic Cantilevered Upper Studio Wing */}
      <mesh position={[0.085, 0.245, 0.015]} geometry={Geo.box(0.135, 0.052, 0.085)} material={museumWhiteMat} />

      {/* Elevated Miniature Pedestrian Skybridge linking West & Central Towers */}
      <mesh position={[-0.04, 0.145, -0.035]} geometry={Geo.box(0.09, 0.022, 0.034)} material={museumWhiteMat} />

      {/* East Angled Sculptural Pavilion Block */}
      <mesh position={[0.155, 0.092, -0.065]} rotation={[0, 0.28, 0]} geometry={Geo.box(0.08, 0.12, 0.105)} material={museumWhiteMat} />
      <mesh position={[0.14, 0.062, 0.075]} rotation={[0, -0.15, 0]} geometry={Geo.box(0.085, 0.065, 0.068)} material={balsaWoodMat} />

      {/* Tiny Geometric Scale-Model Trees along Stepped Courtyard */}
      {[
        [-0.16, 0.025, 0.09],
        [-0.12, 0.025, 0.115],
        [-0.075, 0.025, 0.095],
        [0.085, 0.025, 0.11],
        [0.185, 0.025, 0.02],
      ].map(([tx, ty, tz], ti) => (
        <group key={ti} position={[tx, ty, tz]}>
          <mesh position={[0, 0.018, 0]} geometry={Geo.cyl(0.0025, 0.003, 0.034, 6)} material={treeTrunkMat} />
          <mesh position={[0, 0.044, 0]} geometry={Geo.sph(0.016 + (ti % 2) * 0.004, 8, 6)} material={treeFoliageMat} />
        </group>
      ))}

      {/* Crisp Corner-Framed Clear Acrylic Showcase Cover */}
      <group position={[0, vH / 2 + 0.01, 0]}>
        {/* Translucent Acrylic Box */}
        <mesh geometry={Geo.box(vW, vH, vD)} material={acrylicGlassMat} />

        {/* 4 Vertical Corner Mullions */}
        {[
          [-vW / 2, 0, -vD / 2],
          [vW / 2, 0, -vD / 2],
          [-vW / 2, 0, vD / 2],
          [vW / 2, 0, vD / 2],
        ].map(([mx, my, mz], i) => (
          <mesh key={`v${i}`} position={[mx, my, mz]} geometry={Geo.box(mT, vH, mT)} material={frameEdgeMat} />
        ))}

        {/* Top Perimeter Crisp Edge Frame */}
        <mesh position={[0, vH / 2, -vD / 2]} geometry={Geo.box(vW, mT, mT)} material={frameEdgeMat} />
        <mesh position={[0, vH / 2, vD / 2]} geometry={Geo.box(vW, mT, mT)} material={frameEdgeMat} />
        <mesh position={[-vW / 2, vH / 2, 0]} geometry={Geo.box(mT, mT, vD)} material={frameEdgeMat} />
        <mesh position={[vW / 2, vH / 2, 0]} geometry={Geo.box(mT, mT, vD)} material={frameEdgeMat} />
      </group>
    </group>
  );
};

/**
 * Sleek Stainless / Matte-Black Tiered Service Cart with rubber corner bumpers,
 * curved stainless push handle, 4 rotating swivel casters, and stacked kraft parcels
 * + labeled medical/studio crates.
 */
const TieredServiceCart: React.FC<{
  isMoving: boolean;
  speedRef?: React.MutableRefObject<number>;
}> = ({ isMoving, speedRef }) => {
  const casterRefs = useRef<Array<THREE.Group | null>>([null, null, null, null]);
  const liveRef = useRef({ isMoving, speedRef });
  liveRef.current = { isMoving, speedRef };

  const steelMat = matStd('#aeb4bc', 0.3, { metalness: 0.78 });
  const frameBlackMat = matStd('#202226', 0.44, { metalness: 0.55 });
  const rubberMat = matStd('#141517', 0.9);
  const chromeMat = matStd('#d5dae0', 0.2, { metalness: 0.88 });
  const kraftMat = matStd('#c4a47a', 0.86);
  const tapeMat = matStd('#a6875f', 0.72);
  const whiteCrateMat = matStd('#eceae2', 0.68);
  const labelMat = matStd('#f4f2ec', 0.82);
  const slateCrossMat = matStd('#4a5968', 0.62);
  const flightCaseMat = matStd('#25272b', 0.58, { metalness: 0.25 });
  const priorityStickerMat = matStd('#faf089', 0.48);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const { isMoving: movingFlag, speedRef: sRef } = liveRef.current;
    const speed = sRef ? sRef.current : movingFlag ? 0.8 : 0;
    if (speed <= 0.03) return;
    const spin = (speed / 0.058) * dt;
    for (let i = 0; i < 4; i++) {
      const c = casterRefs.current[i];
      if (c) c.rotation.x += spin;
    }
  });

  const renderShelf = (y: number) => (
    <group position={[0, y, 0]}>
      {/* Brushed Stainless Shelf Deck */}
      <mesh geometry={Geo.box(0.54, 0.024, 0.62)} material={steelMat} />
      {/* Raised Perimeter Containment Guard Rails */}
      <mesh position={[0, 0.02, -0.304]} geometry={Geo.box(0.54, 0.022, 0.012)} material={steelMat} />
      <mesh position={[0, 0.02, 0.304]} geometry={Geo.box(0.54, 0.022, 0.012)} material={steelMat} />
      <mesh position={[-0.264, 0.02, 0]} geometry={Geo.box(0.012, 0.022, 0.62)} material={steelMat} />
      <mesh position={[0.264, 0.02, 0]} geometry={Geo.box(0.012, 0.022, 0.62)} material={steelMat} />
    </group>
  );

  const casterCoords: Array<[number, number, number]> = [
    [-0.23, 0.058, -0.26],
    [0.23, 0.058, -0.26],
    [-0.23, 0.058, 0.26],
    [0.23, 0.058, 0.26],
  ];

  return (
    <group position={[0, 0, 0.30]}>
      <mesh
        position={[0, 0.006, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        geometry={Geo.circle(0.45, 20)}
        material={matContactShadow()}
      />

      {/* 3 Lipped Brushed Stainless Shelves */}
      {renderShelf(0.165)}
      {renderShelf(0.525)}
      {renderShelf(0.865)}

      {/* 4 Corner Matte-Black Tubular Upright Posts */}
      {[
        [-0.258, 0.515, -0.298],
        [0.258, 0.515, -0.298],
        [-0.258, 0.515, 0.298],
        [0.258, 0.515, 0.298],
      ].map(([px, py, pz], i) => (
        <mesh key={i} position={[px, py, pz]} geometry={Geo.cyl(0.014, 0.014, 0.78, 10)} material={frameBlackMat} />
      ))}

      {/* 4 Heavy Matte-Rubber Corner Donut Bumpers (elevator-wall protection!) */}
      {[
        [-0.265, 0.13, -0.305],
        [0.265, 0.13, -0.305],
        [-0.265, 0.13, 0.305],
        [0.265, 0.13, 0.305],
      ].map(([bx, by, bz], i) => (
        <mesh
          key={`bmp${i}`}
          position={[bx, by, bz]}
          rotation={[Math.PI / 2, 0, 0]}
          geometry={Geo.torus(0.026, 0.011, 6, 14)}
          material={rubberMat}
        />
      ))}

      {/* Curved Stainless Push Handle sweeping to z_local = -0.313 (world z = -0.013, y = 0.91 m!) */}
      <group position={[0, 0.91, -0.313]}>
        <mesh rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.014, 0.014, 0.51, 12)} material={chromeMat} />
        <mesh position={[-0.256, -0.02, 0.015]} rotation={[0.4, 0, 0]} geometry={Geo.cyl(0.013, 0.013, 0.065, 8)} material={chromeMat} />
        <mesh position={[0.256, -0.02, 0.015]} rotation={[0.4, 0, 0]} geometry={Geo.cyl(0.013, 0.013, 0.065, 8)} material={chromeMat} />
        <mesh position={[-0.256, 0, 0]} geometry={Geo.sph(0.014, 8, 8)} material={chromeMat} />
        <mesh position={[0.256, 0, 0]} geometry={Geo.sph(0.014, 8, 8)} material={chromeMat} />
      </group>

      {/* 4 Heavy Rotating Swivel Casters (r = 0.058 -> bottom exactly y = 0.000) */}
      {casterCoords.map(([cx, cy, cz], idx) => (
        <group key={idx} position={[cx, cy, cz]}>
          <mesh position={[0, 0.052, 0]} geometry={Geo.box(0.044, 0.058, 0.036)} material={steelMat} />
          <group
            ref={(el) => {
              casterRefs.current[idx] = el;
            }}
          >
            <mesh rotation={[0, Math.PI / 2, 0]} geometry={Geo.torus(0.046, 0.012, 8, 16)} material={rubberMat} />
            <mesh rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.036, 0.036, 0.022, 12)} material={steelMat} />
          </group>
        </group>
      ))}

      {/* Bottom Shelf: Heavy Kraft Parcel Box with Packing Tape & Shipping Label */}
      <group position={[0.02, 0.315, 0.02]}>
        <mesh geometry={Geo.box(0.38, 0.27, 0.42)} material={kraftMat} />
        <mesh position={[0, 0.136, 0]} geometry={Geo.box(0.055, 0.004, 0.422)} material={tapeMat} />
        <mesh position={[0.192, 0.04, 0.08]} geometry={Geo.box(0.004, 0.075, 0.105)} material={labelMat} />
      </group>

      {/* Middle Shelf: Kraft Parcel + Labeled Cleanroom / Medical Supply Crate */}
      <group position={[-0.09, 0.665, 0.08]}>
        <mesh geometry={Geo.box(0.26, 0.25, 0.30)} material={kraftMat} />
        <mesh position={[0, 0.126, 0]} geometry={Geo.box(0.042, 0.004, 0.302)} material={tapeMat} />
        <mesh position={[0, 0.03, 0.152]} geometry={Geo.box(0.095, 0.062, 0.004)} material={labelMat} />
      </group>
      <group position={[0.13, 0.635, -0.10]}>
        <mesh geometry={Geo.box(0.20, 0.19, 0.28)} material={whiteCrateMat} />
        <mesh position={[0, 0.096, 0]} geometry={Geo.box(0.208, 0.016, 0.288)} material={slateCrossMat} />
        {/* Crisp Architectural Medical/Supply Band */}
        <mesh position={[0.102, 0.01, 0]} geometry={Geo.box(0.004, 0.055, 0.018)} material={slateCrossMat} />
        <mesh position={[0.102, 0.01, 0]} geometry={Geo.box(0.004, 0.018, 0.055)} material={slateCrossMat} />
      </group>

      {/* Top Shelf: Matte-Charcoal Studio Equipment Case + #FAF089 Priority Sticker */}
      <group position={[0.01, 0.985, 0.04]}>
        <mesh geometry={Geo.box(0.38, 0.20, 0.34)} material={flightCaseMat} />
        <mesh position={[0, 0.05, 0]} geometry={Geo.box(0.388, 0.012, 0.348)} material={chromeMat} />
        <mesh position={[-0.10, 0.05, 0.174]} geometry={Geo.box(0.028, 0.042, 0.01)} material={chromeMat} />
        <mesh position={[0.10, 0.05, 0.174]} geometry={Geo.box(0.028, 0.042, 0.01)} material={chromeMat} />
        <mesh position={[0, 0.108, 0]} geometry={Geo.box(0.11, 0.016, 0.024)} material={rubberMat} />
        {/* Crisp #FAF089 Priority Handling Label */}
        <mesh position={[0.11, 0.102, 0.06]} geometry={Geo.box(0.085, 0.004, 0.055)} material={priorityStickerMat} />
      </group>
    </group>
  );
};

/**
 * Procedural Bulky Props paired with their Sculpted Carrier:
 * 1. `luggage`: Commuter gripping a detailed 28" ribbed polycarbonate suitcase with #FAF089 tag.
 * 2. `fragile_model`: Architecture student carefully cradling a museum-grade HKUST(GZ) scale model.
 * 3. `delivery_cart`: Operator pushing a tiered stainless/black service cart with rotating casters.
 */
export const PropModels: React.FC<PropModelsProps> = ({
  variant,
  colorVariant = 2,
  isMoving = false,
  speedRef,
}) => {
  if (variant === 'luggage') {
    const procedural = (
      <group>
        <group position={[-0.13, 0, 0]}>
          <CommuterFigure
            colorVariant={colorVariant}
            isMoving={isMoving}
            speedRef={speedRef}
            armPose="hold_luggage"
          />
        </group>
        <PolycarbonateSuitcase isMoving={isMoving} speedRef={speedRef} />
      </group>
    );
    return <ModelSlot slot="suitcase" fallback={procedural} />;
  }

  if (variant === 'fragile_model') {
    const procedural = (
      <group>
        <group position={[0, 0, -0.17]}>
          <CommuterFigure
            colorVariant={colorVariant}
            isMoving={isMoving}
            speedRef={speedRef}
            armPose="carry_tray"
            carefulWalk
          />
        </group>
        <HkustScaleModel isMoving={isMoving} speedRef={speedRef} />
      </group>
    );
    return <ModelSlot slot="fragile_model" fallback={procedural} />;
  }

  // Tiered Stainless / Matte-Black Utility Service Cart
  const proceduralCart = (
    <group>
      <group position={[0, 0, -0.40]}>
        <CommuterFigure
          colorVariant={0}
          isMoving={isMoving}
          speedRef={speedRef}
          armPose="push_bar"
          scale={0.96}
        />
      </group>
      <TieredServiceCart isMoving={isMoving} speedRef={speedRef} />
    </group>
  );

  return <ModelSlot slot="delivery_cart" fallback={proceduralCart} />;
};
