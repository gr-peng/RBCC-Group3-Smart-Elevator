import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  GARMENT_PALETTE,
  Geo,
  HAIR_ORDER,
  HAIR_PALETTE,
  SHOE_PALETTE,
  SKIN_PALETTE,
  SculptedHead,
  SculptedShoe,
  TROUSER_PALETTE,
  dampVal,
  getSharedSculptGeos,
  matContactShadow,
  matStd,
} from './AvatarModels';
import { ModelSlot } from './ModelSlot';

export interface WheelchairModelProps {
  colorVariant?: number;
  isMoving?: boolean;
  /** Optional continuous ground velocity ref (m/s) fed by RiderAvatars */
  speedRef?: React.MutableRefObject<number>;
}

/**
 * Sleek Modern Architectural Wheelchair & Sculpted Seated Rider (`75 × 110 cm`, `1.15 m` eye height).
 * Features spoked rear drive wheels with brushed chrome push rims, front fork swivel casters,
 * cross-braced matte-black tubular chassis, contoured seat & lumbar backrest cushions,
 * ergonomic armrests, folding footrests, rear push handles, and an articulated seated
 * figurine with realistic wheel-pushing arm strokes, breathing, and calm head glances.
 */
export const WheelchairModel: React.FC<WheelchairModelProps> = ({
  colorVariant = 1,
  isMoving = false,
  speedRef,
}) => {
  const vIdx = Math.abs(colorVariant) % GARMENT_PALETTE.length;
  const geos = useMemo(() => getSharedSculptGeos(), []);

  const leftRearWheelRef = useRef<THREE.Group>(null);
  const rightRearWheelRef = useRef<THREE.Group>(null);
  const leftFrontWheelRef = useRef<THREE.Group>(null);
  const rightFrontWheelRef = useRef<THREE.Group>(null);

  const spineRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const leftShoulderRef = useRef<THREE.Group>(null);
  const rightShoulderRef = useRef<THREE.Group>(null);
  const leftElbowRef = useRef<THREE.Group>(null);
  const rightElbowRef = useRef<THREE.Group>(null);

  const animRef = useRef({
    pushPhase: Math.random() * Math.PI * 2,
    idleTime: Math.random() * 10,
    moveBlend: 0,
    glanceTimer: 2.0,
    glanceTargetY: 0,
    headYaw: 0,
    rng: (vIdx + 5) * 8191,
  });

  const liveRef = useRef({ isMoving, speedRef });
  liveRef.current = { isMoving, speedRef };

  // Materials
  const coatColor = GARMENT_PALETTE[vIdx];
  const trouserColor = TROUSER_PALETTE[vIdx];
  const skinColor = SKIN_PALETTE[vIdx];
  const hairColor = HAIR_PALETTE[vIdx];
  const hairStyle = HAIR_ORDER[vIdx];
  const shoeColor = SHOE_PALETTE[vIdx];

  const coatMat = matStd(coatColor, 0.72, { metalness: 0.04 });
  const shirtMat = matStd('#ebe7de', 0.78);
  const trouserMat = matStd(trouserColor, 0.78);
  const skinMat = matStd(skinColor, 0.62);

  // Wheelchair Hardware Materials
  const frameMat = matStd('#191a1e', 0.4, { metalness: 0.62 });
  const alloyMat = matStd('#aeb4bc', 0.28, { metalness: 0.82 });
  const chromeMat = matStd('#d5dae0', 0.18, { metalness: 0.9 });
  const tireMat = matStd('#151618', 0.88);
  const cushionMat = matStd('#25272d', 0.78);
  const bolsterMat = matStd('#1c1e22', 0.72);
  const sideGuardMat = matStd('#202227', 0.45, { metalness: 0.45 });
  const gripMat = matStd('#121315', 0.82);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const st = animRef.current;
    const { isMoving: movingFlag, speedRef: sRef } = liveRef.current;

    const liveSpeed = sRef ? sRef.current : movingFlag ? 0.9 : 0;
    const movingNow = sRef ? liveSpeed > 0.03 : movingFlag;
    const targetBlend = movingNow ? Math.min(1, Math.max(0.3, liveSpeed / 0.85)) : 0;
    st.moveBlend = dampVal(st.moveBlend, targetBlend, 8, dt);

    const m = st.moveBlend;
    st.idleTime += dt;

    // 1. Accurate Wheel Rotation (Rear r = 0.295 m, Front caster r = 0.08 m)
    if (movingNow) {
      const effSpeed = Math.max(0.2, liveSpeed);
      const rearSpin = (effSpeed / 0.295) * dt;
      const frontSpin = (effSpeed / 0.08) * dt;
      if (leftRearWheelRef.current) leftRearWheelRef.current.rotation.x += rearSpin;
      if (rightRearWheelRef.current) rightRearWheelRef.current.rotation.x += rearSpin;
      if (leftFrontWheelRef.current) leftFrontWheelRef.current.rotation.x += frontSpin;
      if (rightFrontWheelRef.current) rightFrontWheelRef.current.rotation.x += frontSpin;

      st.pushPhase += dt * Math.max(0.5, effSpeed) * 4.6;
    }

    const p = st.pushPhase;
    const idleT = st.idleTime;
    const breath = Math.sin(idleT * 1.7) * 0.5 + 0.5;

    // 2. Realistic Wheel-Pushing Stroke (both arms grip push rims, push forward/down, recover)
    const sinP = Math.sin(p);
    const cosP = Math.cos(p);
    // Forward push sweep on shoulder X + elbow extension during push, flex on recovery
    const pushShX = -0.04 - sinP * 0.28 * m;
    const pushShZ = 0.31 + Math.max(0, cosP) * 0.05 * m; // slight outward clearance on recovery
    const pushElX = -0.44 + sinP * 0.28 * m - Math.max(0, cosP) * 0.14 * m;

    if (leftShoulderRef.current) {
      leftShoulderRef.current.rotation.x = dampVal(leftShoulderRef.current.rotation.x, pushShX, 12, dt);
      leftShoulderRef.current.rotation.z = dampVal(leftShoulderRef.current.rotation.z, pushShZ, 12, dt);
    }
    if (rightShoulderRef.current) {
      rightShoulderRef.current.rotation.x = dampVal(rightShoulderRef.current.rotation.x, pushShX, 12, dt);
      rightShoulderRef.current.rotation.z = dampVal(rightShoulderRef.current.rotation.z, -pushShZ, 12, dt);
    }
    if (leftElbowRef.current) {
      leftElbowRef.current.rotation.x = dampVal(leftElbowRef.current.rotation.x, pushElX, 12, dt);
    }
    if (rightElbowRef.current) {
      rightElbowRef.current.rotation.x = dampVal(rightElbowRef.current.rotation.x, pushElX, 12, dt);
    }

    // 3. Natural Torso Breathing & Subtle Forward Propulsion Lean
    if (spineRef.current) {
      const leanTarget = 0.03 + (0.06 + Math.max(0, sinP) * 0.055) * m + breath * 0.012 * (1 - m);
      spineRef.current.rotation.x = dampVal(spineRef.current.rotation.x, leanTarget, 9, dt);
      spineRef.current.scale.y = 1 + breath * 0.009;
    }

    // 4. Calm Head Glances Looking Around the Lift
    if (headRef.current) {
      st.glanceTimer -= dt;
      if (st.glanceTimer <= 0) {
        st.rng = (Math.imul(st.rng, 1664525) + 1013904223) >>> 0;
        const u1 = (st.rng & 0xffff) / 0xffff;
        st.rng = (Math.imul(st.rng, 1664525) + 1013904223) >>> 0;
        const u2 = (st.rng & 0xffff) / 0xffff;
        st.glanceTimer = 2.4 + u1 * 3.2;
        st.glanceTargetY = m > 0.35 ? (u2 - 0.5) * 0.22 : u2 < 0.35 ? 0 : (u2 - 0.675) * 0.95;
      }
      st.headYaw = dampVal(st.headYaw, st.glanceTargetY, 3.4, dt);
      headRef.current.rotation.y = st.headYaw;
      headRef.current.rotation.x = -0.04 * m + Math.sin(idleT * 0.9) * 0.02;
    }
  });

  const renderRearWheel = (ref: React.RefObject<THREE.Group>, sideX: number) => (
    <group ref={ref} position={[sideX, 0.295, -0.07]}>
      {/* Sculpted Pneumatic Rubber Tire (outer r = 0.273 + 0.022 = 0.295 -> grounded at y = 0.000) */}
      <mesh rotation={[0, Math.PI / 2, 0]} geometry={Geo.torus(0.273, 0.022, 10, 24)} material={tireMat} />
      {/* Machined Inner Alloy Rim */}
      <mesh rotation={[0, Math.PI / 2, 0]} geometry={Geo.torus(0.252, 0.008, 6, 22)} material={alloyMat} />
      {/* Brushed Chrome Push Handrim offset outward */}
      <mesh
        position={[sideX > 0 ? 0.028 : -0.028, 0, 0]}
        rotation={[0, Math.PI / 2, 0]}
        geometry={Geo.torus(0.236, 0.0085, 8, 22)}
        material={chromeMat}
      />
      {/* 4 Handrim Mounting Tabs */}
      {[0, 1, 2, 3].map((ti) => {
        const ang = (ti * Math.PI) / 2;
        return (
          <mesh
            key={`tab${ti}`}
            position={[sideX > 0 ? 0.015 : -0.015, Math.sin(ang) * 0.238, Math.cos(ang) * 0.238]}
            geometry={Geo.box(0.026, 0.008, 0.008)}
            material={frameMat}
          />
        );
      })}
      {/* Precision Axle Hub */}
      <mesh rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.032, 0.032, 0.044, 12)} material={frameMat} />
      <mesh
        position={[sideX > 0 ? 0.024 : -0.024, 0, 0]}
        rotation={[0, 0, Math.PI / 2]}
        geometry={Geo.cyl(0.014, 0.014, 0.012, 10)}
        material={chromeMat}
      />
      {/* 8 Radial Architectural Spokes */}
      {[0, 1, 2, 3, 4, 5, 6, 7].map((si) => (
        <mesh key={si} rotation={[(si * Math.PI) / 8, 0, 0]} geometry={Geo.cyl(0.0035, 0.0035, 0.50, 6)} material={alloyMat} />
      ))}
    </group>
  );

  const renderFrontCaster = (ref: React.RefObject<THREE.Group>, sideX: number) => (
    <group position={[sideX, 0.08, 0.30]}>
      {/* Swivel Stem & Angled Alloy Caster Fork */}
      <mesh position={[0, 0.085, 0.015]} geometry={Geo.cyl(0.013, 0.013, 0.08, 8)} material={frameMat} />
      <mesh position={[-0.018, 0.035, 0.008]} rotation={[0.2, 0, 0]} geometry={Geo.box(0.008, 0.09, 0.024)} material={alloyMat} />
      <mesh position={[0.018, 0.035, 0.008]} rotation={[0.2, 0, 0]} geometry={Geo.box(0.008, 0.09, 0.024)} material={alloyMat} />
      {/* Rotating Front Wheel (r = 0.08 -> grounded at y = 0.000) */}
      <group ref={ref}>
        <mesh rotation={[0, Math.PI / 2, 0]} geometry={Geo.torus(0.068, 0.012, 8, 16)} material={tireMat} />
        <mesh rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.056, 0.056, 0.018, 12)} material={alloyMat} />
        <mesh rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.014, 0.014, 0.03, 8)} material={frameMat} />
      </group>
    </group>
  );

  const renderSeatedArm = (
    sideX: number,
    shoulderRef: React.RefObject<THREE.Group>,
    elbowRef: React.RefObject<THREE.Group>,
  ) => (
    <group ref={shoulderRef} position={[sideX, 0.355, 0]}>
      <mesh geometry={Geo.sph(0.053, 10, 8)} material={coatMat} />
      <mesh position={[0, -0.135, 0]} geometry={Geo.cyl(0.047, 0.04, 0.27, 10)} material={coatMat} />
      <group ref={elbowRef} position={[0, -0.27, 0]}>
        <mesh geometry={Geo.sph(0.038, 8, 8)} material={coatMat} />
        <mesh position={[0, -0.108, 0]} geometry={Geo.cyl(0.039, 0.032, 0.215, 10)} material={coatMat} />
        <mesh position={[0, -0.21, 0]} geometry={Geo.cyl(0.034, 0.034, 0.02, 10)} material={coatMat} />
        <mesh
          position={[0, -0.24, 0.006]}
          scale={[0.8, 1.12, 0.94]}
          geometry={Geo.sph(0.034, 8, 6)}
          material={skinMat}
        />
      </group>
    </group>
  );

  const procedural = (
    <group>
      {/* Grounded Contact Shadow */}
      <mesh
        position={[0, 0.006, 0.06]}
        rotation={[-Math.PI / 2, 0, 0]}
        geometry={Geo.circle(0.50, 22)}
        material={matContactShadow()}
      />

      {/* ================= SLEEK MODERN ARCHITECTURAL WHEELCHAIR ================= */}

      {/* Spoked Rear Drive Wheels with Chrome Handrims */}
      {renderRearWheel(leftRearWheelRef, 0.315)}
      {renderRearWheel(rightRearWheelRef, -0.315)}

      {/* Front Fork Swivel Casters */}
      {renderFrontCaster(leftFrontWheelRef, 0.23)}
      {renderFrontCaster(rightFrontWheelRef, -0.23)}

      {/* Under-Seat X Cross-Brace Structure (Signature Architectural Folding Frame) */}
      <mesh position={[0, 0.31, 0.08]} rotation={[0, 0, 0.62]} geometry={Geo.cyl(0.011, 0.011, 0.56, 8)} material={frameMat} />
      <mesh position={[0, 0.31, 0.08]} rotation={[0, 0, -0.62]} geometry={Geo.cyl(0.011, 0.011, 0.56, 8)} material={frameMat} />
      <mesh position={[0, 0.31, 0.08]} rotation={[Math.PI / 2, 0, 0]} geometry={Geo.cyl(0.016, 0.016, 0.04, 10)} material={alloyMat} />
      {/* Rear Axle Cross Tube */}
      <mesh position={[0, 0.295, -0.07]} rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.012, 0.012, 0.62, 8)} material={frameMat} />

      {/* Left & Right Tubular Chassis Rails, Side Guards, Armrests, Push Handles & Folding Footrests */}
      {[-0.26, 0.26].map((sx, idx) => (
        <group key={idx} position={[sx, 0, 0]}>
          {/* Horizontal Seat Rail */}
          <mesh position={[0, 0.46, 0.04]} rotation={[Math.PI / 2, 0, 0]} geometry={Geo.cyl(0.012, 0.012, 0.52, 8)} material={frameMat} />
          {/* Lower Frame Rail */}
          <mesh position={[0, 0.21, 0.08]} rotation={[Math.PI / 2, 0, 0]} geometry={Geo.cyl(0.011, 0.011, 0.44, 8)} material={frameMat} />
          {/* Front Caster Down-Tube */}
          <mesh position={[sx > 0 ? -0.02 : 0.02, 0.32, 0.29]} rotation={[0.14, 0, 0]} geometry={Geo.cyl(0.012, 0.012, 0.34, 8)} material={frameMat} />
          {/* Backrest Cane Upright sweeping into Push Handle */}
          <mesh position={[0, 0.68, -0.21]} rotation={[-0.08, 0, 0]} geometry={Geo.cyl(0.012, 0.012, 0.54, 8)} material={frameMat} />
          {/* Ergonomic Rear Push Handle Grip */}
          <mesh position={[0, 0.94, -0.285]} rotation={[Math.PI / 2, 0, 0]} geometry={Geo.cap(0.015, 0.11, 4, 8)} material={gripMat} />
          {/* Wheel Parking Brake Lever */}
          <mesh position={[sx > 0 ? 0.022 : -0.022, 0.48, 0.18]} rotation={[0.35, 0, 0]} geometry={Geo.cyl(0.006, 0.006, 0.11, 6)} material={alloyMat} />

          {/* Contoured Side Clothing Guard Panel */}
          <mesh position={[sx > 0 ? 0.01 : -0.01, 0.57, -0.03]} geometry={Geo.box(0.012, 0.19, 0.38)} material={sideGuardMat} />

          {/* Ergonomic Padded Armrest & Support Stanchions */}
          <mesh position={[0, 0.695, 0.01]} geometry={Geo.box(0.048, 0.034, 0.36)} material={bolsterMat} />
          <mesh position={[0, 0.58, 0.14]} geometry={Geo.cyl(0.01, 0.01, 0.22, 8)} material={frameMat} />
          <mesh position={[0, 0.58, -0.14]} geometry={Geo.cyl(0.01, 0.01, 0.22, 8)} material={frameMat} />

          {/* Folding Footrest Hanger Strut & Textured Footplate (top at y = 0.115 m) */}
          <mesh position={[sx > 0 ? -0.03 : 0.03, 0.28, 0.35]} rotation={[-0.30, 0, 0]} geometry={Geo.cyl(0.011, 0.011, 0.36, 8)} material={frameMat} />
          <mesh position={[sx > 0 ? -0.11 : 0.11, 0.106, 0.415]} geometry={Geo.box(0.16, 0.018, 0.145)} material={bolsterMat} />
          {/* Heel Loop Strap */}
          <mesh position={[sx > 0 ? -0.11 : 0.11, 0.135, 0.348]} geometry={Geo.box(0.15, 0.032, 0.008)} material={gripMat} />
        </group>
      ))}

      {/* Sculpted Contoured Seat Cushion (top at y = 0.515) */}
      <group position={[0, 0.485, 0.04]}>
        <mesh geometry={Geo.box(0.49, 0.06, 0.45)} material={cushionMat} />
        <mesh position={[0, 0, 0.225]} rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.03, 0.03, 0.49, 10)} material={cushionMat} />
      </group>

      {/* Ergonomic Contoured Lumbar Backrest Cushion + Rear Storage Pouch */}
      <group position={[0, 0.75, -0.205]} rotation={[-0.08, 0, 0]}>
        <mesh geometry={Geo.box(0.48, 0.44, 0.052)} material={cushionMat} />
        <mesh position={[0, 0.22, 0]} rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.026, 0.026, 0.48, 10)} material={cushionMat} />
        {/* Subtle Rear Utility Pouch */}
        <mesh position={[0, -0.05, -0.038]} geometry={Geo.box(0.32, 0.20, 0.028)} material={bolsterMat} />
      </group>

      {/* ================= SCULPTED ARTICULATED SEATED HUMAN RIDER ================= */}
      {/* Seated Pelvis at y = 0.54, z = -0.06 (eye height ≈ 1.16 m!) */}
      <group position={[0, 0.54, -0.06]}>
        {/* Seated Pelvis Block */}
        <mesh scale={[1.06, 0.9, 0.78]} geometry={geos.pelvis} material={trouserMat} />

        {/* Left (+X) & Right (-X) Seated Legs with Bent Knees & Shoes Resting on Footplates */}
        {[0.092, -0.092].map((lx, idx) => (
          <group key={idx} position={[lx, 0.03, 0.02]}>
            {/* Hip Cap */}
            <mesh geometry={Geo.sph(0.063, 8, 8)} material={trouserMat} />
            {/* Horizontal Seated Thigh extending cleanly to front seat edge (z_local = +0.37) */}
            <mesh
              position={[0, -0.008, 0.185]}
              rotation={[Math.PI / 2 + 0.04, 0, 0]}
              scale={[0.96, 1, 1.05]}
              geometry={Geo.cyl(0.055, 0.067, 0.37, 10)}
              material={trouserMat}
            />
            {/* Bent Knee Joint at [0, -0.015, 0.37] */}
            <group position={[0, -0.015, 0.37]}>
              <mesh geometry={Geo.sph(0.052, 8, 8)} material={trouserMat} />
              {/* Lower Leg / Shin descending smoothly to folding footplate */}
              <group rotation={[-0.14, 0, 0]}>
                <mesh
                  position={[0, -0.185, 0]}
                  scale={[0.95, 1, 1.04]}
                  geometry={Geo.cyl(0.052, 0.041, 0.37, 10)}
                  material={trouserMat}
                />
                <mesh position={[0, -0.358, 0]} geometry={Geo.cyl(0.044, 0.044, 0.024, 10)} material={trouserMat} />
                {/* Sculpted Sneaker Resting Solidly on Footplate (world y_sole ≈ 0.115 m!) */}
                <group position={[0, -0.372, 0]} rotation={[0.14, 0, 0]}>
                  <SculptedShoe upperColor={shoeColor} soleColor="#eae6dd" scale={0.94} />
                </group>
              </group>
            </group>
          </group>
        ))}

        {/* Articulated Seated Spine, Tailored Jacket, Arms & Sculpted Head */}
        <group ref={spineRef} position={[0, 0.04, -0.015]}>
          {/* Sculpted Tapered Garment Torso */}
          <mesh scale={[1.04, 0.96, 0.68]} geometry={geos.torso} material={coatMat} />
          {/* Crisp Collar & Inner Shirt Detail */}
          <mesh position={[0, 0.38, 0.032]} geometry={Geo.cyl(0.058, 0.072, 0.085, 12)} material={shirtMat} />
          <mesh position={[-0.052, 0.31, 0.104]} rotation={[0.08, -0.18, 0.24]} geometry={Geo.box(0.044, 0.17, 0.02)} material={coatMat} />
          <mesh position={[0.052, 0.31, 0.104]} rotation={[0.08, 0.18, -0.24]} geometry={Geo.box(0.044, 0.17, 0.02)} material={coatMat} />

          {/* Articulated Wheel-Pushing Arms */}
          {renderSeatedArm(0.186, leftShoulderRef, leftElbowRef)}
          {renderSeatedArm(-0.186, rightShoulderRef, rightElbowRef)}

          {/* Smooth Neck & Sculpted Head (world eye level ≈ 1.16–1.18 m!) */}
          <mesh position={[0, 0.445, 0.004]} geometry={Geo.cyl(0.042, 0.049, 0.088, 12)} material={skinMat} />
          <group ref={headRef} position={[0, 0.49, 0.006]}>
            <group position={[0, 0.125, 0]}>
              <SculptedHead
                skinColor={skinColor}
                hairColor={hairColor}
                hairStyle={hairStyle}
                glasses={vIdx === 1 || vIdx === 3}
              />
            </group>
          </group>
        </group>
      </group>
    </group>
  );

  return <ModelSlot slot="wheelchair" fallback={procedural} />;
};
