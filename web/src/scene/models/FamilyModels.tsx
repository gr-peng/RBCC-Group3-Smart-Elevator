import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  CommuterFigure,
  Geo,
  HAIR_PALETTE,
  SKIN_PALETTE,
  SculptedDaypack,
  SculptedHead,
  SculptedShoe,
  dampVal,
  getSharedSculptGeos,
  matContactShadow,
  matStd,
} from './AvatarModels';
import { ModelSlot } from './ModelSlot';

export interface FamilyModelsProps {
  variant: 'parent_child' | 'stroller';
  colorVariant?: number;
  isMoving?: boolean;
  /** Optional continuous ground velocity ref (m/s) fed by RiderAvatars */
  speedRef?: React.MutableRefObject<number>;
}

const CHILD_HOODIE_PALETTE = [
  '#b57c4b', // warm ochre-terracotta
  '#5c7262', // muted sage green
  '#5b6d82', // dusty slate blue
  '#a56352', // brick clay
  '#8f8776', // warm oatmeal
];

interface ChildFigureProps {
  colorVariant: number;
  isMoving: boolean;
  speedRef?: React.MutableRefObject<number>;
}

/**
 * Charmingly proportioned young child (~1.05 m tall) with genuine child head-to-body ratio,
 * cozy architectural hoodie + folded hood, rolled joggers, chunky contrasting sneakers,
 * mini studio daypack, lively bouncy walk cycle, and curious glances up toward parent.
 */
const ChildFigure: React.FC<ChildFigureProps> = ({ colorVariant, isMoving, speedRef }) => {
  const cIdx = Math.abs(colorVariant) % CHILD_HOODIE_PALETTE.length;
  const geos = useMemo(() => getSharedSculptGeos(), []);

  const pelvisRef = useRef<THREE.Group>(null);
  const spineRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);

  const leftThighRef = useRef<THREE.Group>(null);
  const rightThighRef = useRef<THREE.Group>(null);
  const leftKneeRef = useRef<THREE.Group>(null);
  const rightKneeRef = useRef<THREE.Group>(null);
  const leftFootRef = useRef<THREE.Group>(null);
  const rightFootRef = useRef<THREE.Group>(null);

  const leftShoulderRef = useRef<THREE.Group>(null);
  const rightShoulderRef = useRef<THREE.Group>(null);
  const leftElbowRef = useRef<THREE.Group>(null);
  const rightElbowRef = useRef<THREE.Group>(null);

  const animRef = useRef({
    phase: Math.random() * Math.PI * 2,
    idleTime: Math.random() * 10,
    walkBlend: 0,
    glanceTimer: 1.6,
    glanceYaw: -0.25,
    glancePitch: -0.18,
    headYaw: 0,
    headPitch: 0,
    rng: (colorVariant + 3) * 6151,
  });

  const liveRef = useRef({ isMoving, speedRef });
  liveRef.current = { isMoving, speedRef };

  const hoodieMat = matStd(CHILD_HOODIE_PALETTE[cIdx], 0.8);
  const hoodieTrimMat = matStd('#2d2f34', 0.82);
  const joggerMat = matStd('#272c35', 0.8);
  const skinColor = SKIN_PALETTE[cIdx];
  const skinMat = matStd(skinColor, 0.62);
  const hairColor = HAIR_PALETTE[cIdx];

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const st = animRef.current;
    const { isMoving: movingFlag, speedRef: sRef } = liveRef.current;

    const liveSpeed = sRef ? sRef.current : movingFlag ? 0.92 : 0;
    const movingNow = sRef ? liveSpeed > 0.04 : movingFlag;
    const targetBlend = movingNow ? Math.min(1, Math.max(0.3, liveSpeed / 0.85)) : 0;
    st.walkBlend = dampVal(st.walkBlend, targetBlend, 10, dt);

    const w = st.walkBlend;
    st.idleTime += dt;
    if (w > 0.01) {
      // Lively higher-cadence child steps (shorter legs -> quicker joyful cadence)
      const effSpeed = Math.max(0.45, Math.min(1.5, liveSpeed > 0.04 ? liveSpeed : 0.92));
      st.phase += dt * effSpeed * 9.2;
    }

    const t = st.phase;
    const idleT = st.idleTime;
    const sinT = Math.sin(t);

    // 1. Lively Bouncy Child Walk Cycle
    const hipAmp = 0.48;
    const kneeAmp = 0.92;
    const leftHipX = -sinT * hipAmp * w;
    const rightHipX = sinT * hipAmp * w;
    const leftSwing = Math.max(0, Math.cos(t + 0.35));
    const rightSwing = Math.max(0, Math.cos(t + Math.PI + 0.35));
    const leftKneeX = leftSwing * kneeAmp * w;
    const rightKneeX = rightSwing * kneeAmp * w;

    if (leftThighRef.current) leftThighRef.current.rotation.x = leftHipX;
    if (rightThighRef.current) rightThighRef.current.rotation.x = rightHipX;
    if (leftKneeRef.current) leftKneeRef.current.rotation.x = leftKneeX;
    if (rightKneeRef.current) rightKneeRef.current.rotation.x = rightKneeX;
    if (leftFootRef.current) leftFootRef.current.rotation.x = -leftKneeX * 0.35 * w;
    if (rightFootRef.current) rightFootRef.current.rotation.x = -rightKneeX * 0.35 * w;

    // 2. Bouncy Pelvis + Playful Idle Sway
    if (pelvisRef.current) {
      const bounce = Math.cos(2 * t) * 0.018 * w;
      const idleBob = Math.sin(idleT * 2.2) * 0.005 * (1 - w);
      pelvisRef.current.position.y = 0.50 + bounce + idleBob;
      pelvisRef.current.position.x = sinT * 0.01 * w + Math.sin(idleT * 1.15) * 0.009 * (1 - w);
      pelvisRef.current.rotation.z = -sinT * 0.03 * w;
    }

    // 3. Spine Breathing & Lively Twist
    const breath = Math.sin(idleT * 2.4) * 0.5 + 0.5;
    if (spineRef.current) {
      spineRef.current.rotation.x = 0.03 * w + breath * 0.012;
      spineRef.current.rotation.y = sinT * 0.06 * w;
    }

    // 4. Arms: Right (-X) arm reaches up & forward toward parent's left hand; Left (+X) swings playfully!
    const lSwing = sinT * 0.52 * w;
    if (leftShoulderRef.current) {
      leftShoulderRef.current.rotation.set(lSwing, 0, 0.08 + Math.sin(idleT * 1.5) * 0.03 * (1 - w));
    }
    if (leftElbowRef.current) {
      leftElbowRef.current.rotation.x = -0.18 - Math.max(0, -lSwing) * 0.65;
    }

    // Right arm holding parent's hand (gentle sway in sync with parent stride)
    if (rightShoulderRef.current) {
      rightShoulderRef.current.rotation.set(-0.46 + sinT * 0.06 * w, 0.32, -0.22);
    }
    if (rightElbowRef.current) {
      rightElbowRef.current.rotation.x = -1.78;
    }

    // 5. Curious Child Head Glances (frequently looking up toward parent at -X or inspecting cabin!)
    if (headRef.current) {
      st.glanceTimer -= dt;
      if (st.glanceTimer <= 0) {
        st.rng = (Math.imul(st.rng, 1664525) + 1013904223) >>> 0;
        const u1 = (st.rng & 0xffff) / 0xffff;
        st.rng = (Math.imul(st.rng, 1664525) + 1013904223) >>> 0;
        const u2 = (st.rng & 0xffff) / 0xffff;
        st.glanceTimer = 1.6 + u1 * 2.4;
        if (u2 < 0.45) {
          // Curious glance upward toward parent (-X side)
          st.glanceYaw = -0.45 - u1 * 0.25;
          st.glancePitch = -0.24;
        } else {
          // Looking around the elevator
          st.glanceYaw = (u2 - 0.65) * 1.1;
          st.glancePitch = (u1 - 0.5) * 0.16;
        }
      }
      st.headYaw = dampVal(st.headYaw, st.glanceYaw, 4.8, dt);
      st.headPitch = dampVal(st.headPitch, st.glancePitch, 4.8, dt);
      headRef.current.rotation.y = st.headYaw;
      headRef.current.rotation.x = st.headPitch;
    }
  });

  const renderChildLeg = (
    sideX: number,
    thighRef: React.RefObject<THREE.Group>,
    kneeRef: React.RefObject<THREE.Group>,
    footRef: React.RefObject<THREE.Group>,
  ) => (
    <group ref={thighRef} position={[sideX, 0, 0]}>
      <mesh geometry={Geo.sph(0.044, 8, 8)} material={joggerMat} />
      <mesh position={[0, -0.115, 0]} geometry={Geo.cyl(0.046, 0.037, 0.23, 10)} material={joggerMat} />
      <group ref={kneeRef} position={[0, -0.23, 0]}>
        <mesh geometry={Geo.sph(0.036, 8, 6)} material={joggerMat} />
        <mesh position={[0, -0.109, 0]} geometry={Geo.cyl(0.037, 0.030, 0.218, 10)} material={joggerMat} />
        <mesh position={[0, -0.205, 0]} geometry={Geo.cyl(0.033, 0.033, 0.018, 8)} material={hoodieTrimMat} />
        {/* Ankle at y = 0.50 - 0.23 - 0.218 = 0.052; shoe scale 0.69 -> bottom exactly y = 0.000 */}
        <group ref={footRef} position={[0, -0.218, 0]}>
          <SculptedShoe upperColor={cIdx % 2 === 0 ? '#e8e3d9' : '#2d3744'} soleColor="#f2eee6" scale={0.69} />
        </group>
      </group>
    </group>
  );

  const renderChildArm = (
    sideX: number,
    shoulderRef: React.RefObject<THREE.Group>,
    elbowRef: React.RefObject<THREE.Group>,
  ) => (
    <group ref={shoulderRef} position={[sideX, 0.225, 0]}>
      <mesh geometry={Geo.sph(0.038, 8, 6)} material={hoodieMat} />
      <mesh position={[0, -0.088, 0]} geometry={Geo.cyl(0.035, 0.030, 0.175, 8)} material={hoodieMat} />
      <group ref={elbowRef} position={[0, -0.175, 0]}>
        <mesh geometry={Geo.sph(0.029, 8, 6)} material={hoodieMat} />
        <mesh position={[0, -0.072, 0]} geometry={Geo.cyl(0.029, 0.025, 0.145, 8)} material={hoodieMat} />
        <mesh position={[0, -0.142, 0]} geometry={Geo.cyl(0.027, 0.027, 0.016, 8)} material={hoodieTrimMat} />
        <mesh position={[0, -0.165, 0.004]} geometry={Geo.sph(0.026, 8, 6)} material={skinMat} />
      </group>
    </group>
  );

  return (
    <group>
      <mesh
        position={[0, 0.006, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        geometry={Geo.circle(0.19, 18)}
        material={matContactShadow()}
      />

      {/* Pelvis at y = 0.50 (legs + shoes reach y = 0.000) */}
      <group ref={pelvisRef} position={[0, 0.50, 0]}>
        <mesh scale={[0.72, 0.65, 0.56]} geometry={geos.pelvis} material={joggerMat} />

        {renderChildLeg(0.056, leftThighRef, leftKneeRef, leftFootRef)}
        {renderChildLeg(-0.056, rightThighRef, rightKneeRef, rightFootRef)}

        {/* Compact Cozy Hoodie Torso */}
        <group ref={spineRef} position={[0, 0.042, 0]}>
          <mesh scale={[0.72, 0.62, 0.54]} geometry={geos.torso} material={hoodieMat} />
          {/* Hoodie Ribbed Hem */}
          <mesh position={[0, -0.012, 0]} scale={[0.74, 1, 0.56]} geometry={Geo.cyl(0.132, 0.132, 0.032, 12)} material={hoodieTrimMat} />
          {/* Front Kangaroo Pocket */}
          <mesh position={[0, 0.06, 0.088]} geometry={Geo.box(0.13, 0.068, 0.018)} material={hoodieMat} />
          {/* Sculpted Folded Hood draped around Back of Neck */}
          <mesh
            position={[0, 0.258, -0.018]}
            rotation={[Math.PI / 2 + 0.35, 0, 0]}
            geometry={Geo.torus(0.064, 0.024, 8, 16)}
            material={hoodieMat}
          />
          <mesh
            position={[0, 0.228, -0.068]}
            scale={[1.0, 0.68, 0.72]}
            geometry={Geo.sph(0.068, 10, 8)}
            material={hoodieMat}
          />

          {/* Mini Ochre / Charcoal Studio Daypack */}
          <group position={[0, 0.02, 0.01]}>
            <SculptedDaypack color={cIdx === 0 ? '#30363f' : '#c69948'} scale={0.62} />
          </group>

          {/* Child Articulated Arms */}
          {renderChildArm(0.125, leftShoulderRef, leftElbowRef)}
          {renderChildArm(-0.125, rightShoulderRef, rightElbowRef)}

          {/* Neck & Proportionally Larger Charming Child Head (crown ≈ 1.05 m) */}
          <mesh position={[0, 0.285, 0.004]} geometry={Geo.cyl(0.032, 0.038, 0.06, 10)} material={skinMat} />
          <group ref={headRef} position={[0, 0.31, 0.004]}>
            <group position={[0, 0.105, 0]}>
              <SculptedHead
                skinColor={skinColor}
                hairColor={hairColor}
                hairStyle={cIdx % 2 === 0 ? 'bob' : 'fade'}
                scale={0.86}
              />
            </group>
          </group>
        </group>
      </group>
    </group>
  );
};

/**
 * Sleek Modern Urban Baby Stroller / Pram with rotating suspended 4-wheel chassis,
 * cognac leather-wrapped curved push handlebar, quilted bassinet rim, collapsible
 * multi-rib fabric sun canopy, cozy tucked baby silhouette peek, and under-basket.
 */
const UrbanStroller: React.FC<{ isMoving: boolean; speedRef?: React.MutableRefObject<number> }> = ({
  isMoving,
  speedRef,
}) => {
  const wheelRefs = useRef<Array<THREE.Group | null>>([null, null, null, null]);
  const liveRef = useRef({ isMoving, speedRef });
  liveRef.current = { isMoving, speedRef };

  const frameMat = matStd('#1c1e22', 0.36, { metalness: 0.72 });
  const alloyMat = matStd('#b8bec6', 0.28, { metalness: 0.82 });
  const rubberMat = matStd('#141517', 0.88);
  const leatherMat = matStd('#7d4e31', 0.56);
  const fabricOuterMat = matStd('#3a424c', 0.82);
  const fabricCanopyMat = matStd('#2a3038', 0.84, { side: THREE.DoubleSide });
  const quiltedRimMat = matStd('#262b33', 0.78);
  const linerMat = matStd('#ede8de', 0.88);
  const blanketMat = matStd('#cfc3af', 0.9);
  const babySkinMat = matStd('#ebd7c5', 0.62);
  const babyBeanieMat = matStd('#a6b0a0', 0.88);
  const basketMat = matStd('#222429', 0.88);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const { isMoving: movingFlag, speedRef: sRef } = liveRef.current;
    const speed = sRef ? sRef.current : movingFlag ? 0.85 : 0;
    if (speed <= 0.03) return;

    // Front wheels radius 0.075 m, Rear wheels radius 0.105 m
    const frontSpin = (speed / 0.075) * dt;
    const rearSpin = (speed / 0.105) * dt;
    if (wheelRefs.current[0]) wheelRefs.current[0].rotation.x += frontSpin;
    if (wheelRefs.current[1]) wheelRefs.current[1].rotation.x += frontSpin;
    if (wheelRefs.current[2]) wheelRefs.current[2].rotation.x += rearSpin;
    if (wheelRefs.current[3]) wheelRefs.current[3].rotation.x += rearSpin;
  });

  const renderWheel = (idx: number, pos: [number, number, number], radius: number) => (
    <group position={pos}>
      {/* Suspension Fork */}
      <mesh position={[0, radius * 0.72, 0]} geometry={Geo.box(0.036, radius * 0.9, 0.026)} material={frameMat} />
      <group
        ref={(el) => {
          wheelRefs.current[idx] = el;
        }}
      >
        <mesh rotation={[0, Math.PI / 2, 0]} geometry={Geo.torus(radius - 0.014, 0.015, 8, 18)} material={rubberMat} />
        <mesh rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(radius * 0.74, radius * 0.74, 0.016, 14)} material={alloyMat} />
        {/* Clean Architectural Wheel Spokes */}
        {[0, 1, 2].map((sp) => (
          <mesh key={sp} rotation={[(sp * Math.PI) / 3, 0, 0]} geometry={Geo.box(0.02, radius * 1.4, 0.01)} material={frameMat} />
        ))}
        <mesh rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.016, 0.016, 0.028, 10)} material={frameMat} />
      </group>
    </group>
  );

  return (
    <group position={[0, 0, 0.28]}>
      {/* Contact Shadow under Stroller */}
      <mesh
        position={[0, 0.006, 0.02]}
        rotation={[-Math.PI / 2, 0, 0]}
        geometry={Geo.circle(0.40, 20)}
        material={matContactShadow()}
      />

      {/* 4 Suspended Rotating Wheels (grounded exactly at y = 0.000) */}
      {renderWheel(0, [-0.20, 0.075, 0.25], 0.075)}
      {renderWheel(1, [0.20, 0.075, 0.25], 0.075)}
      {renderWheel(2, [-0.22, 0.105, -0.19], 0.105)}
      {renderWheel(3, [0.22, 0.105, -0.19], 0.105)}

      {/* Rear Axle & Foot Brake Bar */}
      <mesh position={[0, 0.105, -0.19]} rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.01, 0.01, 0.44, 8)} material={frameMat} />
      <mesh position={[0.10, 0.115, -0.215]} geometry={Geo.box(0.055, 0.016, 0.036)} material={matStd('#9c4438', 0.65)} />

      {/* Sleek Swept Matte-Black Aluminum Chassis Struts */}
      {[-0.21, 0.21].map((sx, idx) => (
        <group key={idx} position={[sx, 0, 0]}>
          {/* Front Diagonal Strut */}
          <mesh position={[0, 0.34, 0.06]} rotation={[0.68, 0, 0]} geometry={Geo.cyl(0.012, 0.012, 0.62, 8)} material={frameMat} />
          {/* Rear Diagonal Strut */}
          <mesh position={[0, 0.33, -0.15]} rotation={[-0.22, 0, 0]} geometry={Geo.cyl(0.012, 0.012, 0.48, 8)} material={frameMat} />
          {/* Machined Alloy Folding Hinge Joint */}
          <mesh position={[0, 0.56, -0.11]} rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.024, 0.024, 0.028, 12)} material={alloyMat} />
          {/* Telescopic Handlebar Upright sweeping back to z_local = -0.213 (world z = +0.067 m!) */}
          <mesh position={[0, 0.74, -0.16]} rotation={[-0.29, 0, 0]} geometry={Geo.cyl(0.012, 0.012, 0.39, 8)} material={frameMat} />
          {/* Lower Basket Rail */}
          <mesh position={[0, 0.19, 0.03]} rotation={[Math.PI / 2, 0, 0]} geometry={Geo.cyl(0.009, 0.009, 0.42, 8)} material={frameMat} />
        </group>
      ))}

      {/* Cognac Saddle-Leather Curved Push Handlebar (y = 0.91 m, world z = +0.067 m -> exact parent grip!) */}
      <group position={[0, 0.91, -0.213]}>
        <mesh rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.016, 0.016, 0.40, 12)} material={leatherMat} />
        <mesh position={[-0.205, 0, 0]} geometry={Geo.sph(0.017, 8, 8)} material={alloyMat} />
        <mesh position={[0.205, 0, 0]} geometry={Geo.sph(0.017, 8, 8)} material={alloyMat} />
      </group>

      {/* Suspended Under-Carriage Fabric Storage Basket + Folded Diaper Tote */}
      <group position={[0, 0.22, 0.03]}>
        <mesh geometry={Geo.box(0.36, 0.10, 0.36)} material={basketMat} />
        <mesh position={[-0.04, 0.04, 0.02]} rotation={[0, 0.15, 0]} geometry={Geo.box(0.18, 0.10, 0.16)} material={blanketMat} />
      </group>

      {/* Structured Bassinet / Pram Cradle with Quilted Rim & Cream Liner */}
      <group position={[0, 0.56, 0.06]}>
        {/* Main Tapered Fabric Bassinet Shell */}
        <mesh geometry={Geo.box(0.40, 0.21, 0.56)} material={fabricOuterMat} />
        {/* Rounded Front & Rear Bassinet Ends */}
        <mesh position={[0, 0, 0.28]} rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.105, 0.105, 0.40, 12)} material={fabricOuterMat} />
        <mesh position={[0, 0, -0.28]} rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.105, 0.105, 0.40, 12)} material={fabricOuterMat} />

        {/* Quilted Padded Rim Collar around Top Lip */}
        <mesh position={[-0.20, 0.11, 0]} rotation={[Math.PI / 2, 0, 0]} geometry={Geo.cyl(0.02, 0.02, 0.56, 8)} material={quiltedRimMat} />
        <mesh position={[0.20, 0.11, 0]} rotation={[Math.PI / 2, 0, 0]} geometry={Geo.cyl(0.02, 0.02, 0.56, 8)} material={quiltedRimMat} />
        <mesh position={[0, 0.11, 0.28]} rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.02, 0.02, 0.40, 8)} material={quiltedRimMat} />

        {/* Soft Cream Interior Linen Bed */}
        <mesh position={[0, 0.088, 0]} geometry={Geo.box(0.36, 0.04, 0.52)} material={linerMat} />

        {/* Cozy Tucked Knit Blanket + Sleeping Baby Silhouette Peek Inside! */}
        <mesh position={[0, 0.12, 0.09]} rotation={[0.06, 0, 0]} geometry={Geo.box(0.35, 0.06, 0.34)} material={blanketMat} />
        <mesh position={[0, 0.135, -0.07]} rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.032, 0.032, 0.34, 10)} material={blanketMat} />
        {/* Tiny Sleeping Baby Head & Cozy Sage Knit Beanie */}
        <group position={[0, 0.152, -0.11]}>
          <mesh scale={[0.95, 0.88, 1.0]} geometry={Geo.sph(0.062, 12, 10)} material={babySkinMat} />
          <mesh
            position={[0, 0.012, -0.012]}
            rotation={[-0.4, 0, 0]}
            geometry={Geo.sph(0.066, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58)}
            material={babyBeanieMat}
          />
          {/* Tiny Knit Pom */}
          <mesh position={[0, 0.045, -0.062]} geometry={Geo.sph(0.018, 8, 6)} material={babyBeanieMat} />
        </group>

        {/* Curved Collapsible Multi-Rib Sun Canopy Arch (open toward +Z so baby peeks cleanly!) */}
        <group position={[0, 0.11, -0.06]} rotation={[0.06, 0, 0]}>
          <mesh
            scale={[0.98, 1.04, 1.12]}
            geometry={Geo.sph(0.215, 16, 10, Math.PI, Math.PI, 0, Math.PI * 0.52)}
            material={fabricCanopyMat}
          />
          {/* Structural Canopy Arch Ribs */}
          <mesh rotation={[0, 0, 0]} geometry={Geo.torus(0.213, 0.008, 6, 18, Math.PI)} material={frameMat} />
          <mesh rotation={[-0.52, 0, 0]} geometry={Geo.torus(0.213, 0.007, 6, 18, Math.PI)} material={frameMat} />
          <mesh rotation={[-1.04, 0, 0]} geometry={Geo.torus(0.213, 0.007, 6, 18, Math.PI)} material={frameMat} />
        </group>
        {/* Curved Cognac-Leather Safety Bumper Bar across Front of Bassinet */}
        <mesh position={[0, 0.165, 0.14]} rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.011, 0.011, 0.38, 8)} material={leatherMat} />
      </group>
    </group>
  );
};

/**
 * Procedural Family Models:
 * 1. `parent_child`: Sculpted parent holding hands with a charmingly proportioned ~1.05 m child.
 * 2. `stroller`: Sculpted parent pushing a sleek modern urban stroller/pram with rotating wheels,
 *    collapsible canopy, quilted bassinet, and cozy baby peek inside.
 */
export const FamilyModels: React.FC<FamilyModelsProps> = ({
  variant,
  colorVariant = 1,
  isMoving = false,
  speedRef,
}) => {
  if (variant === 'parent_child') {
    const procedural = (
      <group>
        {/* Sculpted Parent reaching gently toward child's hand */}
        <group position={[-0.16, 0, 0]}>
          <CommuterFigure
            colorVariant={colorVariant}
            isMoving={isMoving}
            speedRef={speedRef}
            armPose="hold_child"
            scale={0.98}
          />
        </group>
        {/* Bonded Young Child (~1.05 m) holding parent's left hand */}
        <group position={[0.25, 0, -0.02]}>
          <ChildFigure colorVariant={(colorVariant + 2) % 5} isMoving={isMoving} speedRef={speedRef} />
        </group>
      </group>
    );
    return <ModelSlot slot="parent_child" fallback={procedural} />;
  }

  // Modern Urban Stroller / Pram pushed by Sculpted Parent
  const proceduralStroller = (
    <group>
      {/* Parent positioned directly behind leather push bar */}
      <group position={[0, 0, -0.32]}>
        <CommuterFigure
          colorVariant={colorVariant}
          isMoving={isMoving}
          speedRef={speedRef}
          armPose="push_bar"
          scale={0.96}
        />
      </group>
      {/* Detailed Modern Urban Stroller */}
      <UrbanStroller isMoving={isMoving} speedRef={speedRef} />
    </group>
  );

  return <ModelSlot slot="stroller" fallback={proceduralStroller} />;
};
