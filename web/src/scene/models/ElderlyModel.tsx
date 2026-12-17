import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  Geo,
  SculptedHead,
  SculptedShoe,
  dampVal,
  getSharedSculptGeos,
  matContactShadow,
  matStd,
} from './AvatarModels';
import { ModelSlot } from './ModelSlot';

export interface ElderlyModelProps {
  variant: 'elderly_cane' | 'elderly_walker';
  isMoving?: boolean;
  /** Optional continuous ground velocity ref (m/s) fed by RiderAvatars */
  speedRef?: React.MutableRefObject<number>;
}

/**
 * Sculpted Elderly Rider (~1.50 m eye height, calm slower stride).
 * Features a tailored oatmeal knit cardigan over a cream collared shirt,
 * draped warm wool scarf, silver-white sculpted coiffure with thin architectural
 * glasses, supportive dark walking shoes, articulated joints, and either:
 *  - `elderly_cane`: polished walnut curved J-handle cane planted in sync with right arm
 *  - `elderly_walker`: detailed 4-wheeled rollator walker with curved aluminum frame,
 *    loop brake levers, padded rest seat, wire/fabric basket, and rotating wheels.
 */
export const ElderlyModel: React.FC<ElderlyModelProps> = ({
  variant,
  isMoving = false,
  speedRef,
}) => {
  const isWalker = variant === 'elderly_walker';
  const figureScale = 0.93;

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

  const caneRef = useRef<THREE.Group>(null);
  const walkerWheelRefs = useRef<Array<THREE.Group | null>>([null, null, null, null]);

  const animRef = useRef({
    phase: Math.random() * Math.PI * 2,
    idleTime: Math.random() * 10,
    walkBlend: 0,
    glanceTimer: 2.2,
    glanceTargetY: 0,
    headYaw: 0,
    rng: isWalker ? 4139 : 7919,
  });

  const liveRef = useRef({ isMoving, isWalker, speedRef });
  liveRef.current = { isMoving, isWalker, speedRef };

  const geos = useMemo(() => getSharedSculptGeos(), []);

  // Curated warm muted palette
  const cardiganMat = matStd(isWalker ? '#8a8277' : '#7e786e', 0.84);
  const cardiganDoubleMat = matStd(isWalker ? '#8a8277' : '#7e786e', 0.84, { side: THREE.DoubleSide });
  const cardiganTrimMat = matStd('#686259', 0.88);
  const shirtMat = matStd('#efeae0', 0.78);
  const scarfMat = matStd(isWalker ? '#a89680' : '#b7a68e', 0.9);
  const trouserMat = matStd('#2b2d32', 0.8);
  const skinMat = matStd('#e8d7c7', 0.64);
  const buttonMat = matStd('#3a332b', 0.55);

  // Cane & Rollator materials
  const walnutMat = matStd('#4c3120', 0.42, { metalness: 0.08 });
  const brassMat = matStd('#bda06a', 0.3, { metalness: 0.8 });
  const rubberMat = matStd('#17181a', 0.88);
  const aluFrameMat = matStd('#b6bcc2', 0.32, { metalness: 0.76 });
  const darkAnodizedMat = matStd('#26282d', 0.42, { metalness: 0.58 });
  const seatPadMat = matStd('#2a2c31', 0.72);
  const basketMat = matStd('#3f434a', 0.82);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const st = animRef.current;
    const { isMoving: movingFlag, isWalker: walkerMode, speedRef: sRef } = liveRef.current;

    const liveSpeed = sRef ? sRef.current : movingFlag ? (walkerMode ? 0.56 : 0.64) : 0;
    const movingNow = sRef ? liveSpeed > 0.03 : movingFlag;
    const targetBlend = movingNow ? Math.min(1, Math.max(0.3, liveSpeed / 0.6)) : 0;
    st.walkBlend = dampVal(st.walkBlend, targetBlend, 7, dt);

    const w = st.walkBlend;
    st.idleTime += dt;
    if (w > 0.01) {
      const effSpeed = Math.max(0.35, Math.min(1.0, liveSpeed > 0.03 ? liveSpeed : 0.6));
      st.phase += dt * effSpeed * 6.8;
    }

    const t = st.phase;
    const idleT = st.idleTime;
    const sinT = Math.sin(t);

    // 1. Calm, steady shorter stride (subtle knee cushion so joints stay natural)
    const hipAmp = walkerMode ? 0.22 : 0.26;
    const kneeAmp = walkerMode ? 0.40 : 0.48;

    const leftHipX = -sinT * hipAmp * w;
    const rightHipX = sinT * hipAmp * w;

    const leftSwing = Math.max(0, Math.cos(t + 0.35));
    const rightSwing = Math.max(0, Math.cos(t + Math.PI + 0.35));
    const leftKneeX = 0.05 + leftSwing * kneeAmp * w;
    const rightKneeX = 0.05 + rightSwing * kneeAmp * w;

    if (leftThighRef.current) leftThighRef.current.rotation.x = leftHipX;
    if (rightThighRef.current) rightThighRef.current.rotation.x = rightHipX;
    if (leftKneeRef.current) leftKneeRef.current.rotation.x = leftKneeX;
    if (rightKneeRef.current) rightKneeRef.current.rotation.x = rightKneeX;
    if (leftFootRef.current) leftFootRef.current.rotation.x = -leftKneeX * 0.35 * w;
    if (rightFootRef.current) rightFootRef.current.rotation.x = -rightKneeX * 0.35 * w;

    // 2. Pelvis (gentle minimal bounce, steady calm center of gravity)
    const breath = Math.sin(idleT * 1.55) * 0.5 + 0.5;
    if (pelvisRef.current) {
      pelvisRef.current.position.y = 0.875 + Math.cos(2 * t) * 0.006 * w;
      pelvisRef.current.position.x = sinT * 0.009 * w + Math.sin(idleT * 0.55) * 0.005 * (1 - w);
    }

    // 3. Gently forward-poised calm spine with breathing
    const baseLean = walkerMode ? 0.11 : 0.08;
    if (spineRef.current) {
      spineRef.current.rotation.x = baseLean + breath * 0.012;
      spineRef.current.rotation.y = walkerMode ? 0 : sinT * 0.035 * w;
      spineRef.current.scale.y = 1 + breath * 0.008;
    }

    // 4. Arms & Cane / Walker Synchronization
    if (walkerMode) {
      const microSway = sinT * 0.018 * w;
      if (leftShoulderRef.current) {
        leftShoulderRef.current.rotation.set(-0.68 + microSway, -0.02, 0.04);
      }
      if (rightShoulderRef.current) {
        rightShoulderRef.current.rotation.set(-0.68 - microSway, 0.02, -0.04);
      }
      if (leftElbowRef.current) leftElbowRef.current.rotation.x = -0.30;
      if (rightElbowRef.current) rightElbowRef.current.rotation.x = -0.30;

      // Spin all 4 rollator caster wheels proportionally to real ground velocity
      if (movingNow) {
        const wheelSpin = (Math.max(0.2, liveSpeed) / 0.068) * dt;
        for (let i = 0; i < 4; i++) {
          const wh = walkerWheelRefs.current[i];
          if (wh) wh.rotation.x += wheelSpin;
        }
      }
    } else {
      // Cane variant: Left (+X) arm swings gently & naturally; Right (-X) arm plants & advances cane!
      const lSwing = sinT * 0.2 * w;
      if (leftShoulderRef.current) {
        leftShoulderRef.current.rotation.set(lSwing, 0, 0.06);
      }
      if (leftElbowRef.current) {
        leftElbowRef.current.rotation.x = -0.18 - Math.max(0, -lSwing) * 0.45;
      }

      // Cane advances smoothly during left-foot stance / right-side advance phase (sinT > 0)
      const caneAdvance = -sinT * 0.18 * w; // negative rotates arm forward (+Z)
      const caneLiftPhase = Math.max(0, Math.cos(t + 0.35)) * w;
      const rShX = -0.36 + caneAdvance;
      const rElX = -0.30 - caneLiftPhase * 0.16;

      if (rightShoulderRef.current) {
        rightShoulderRef.current.rotation.set(rShX, 0.02, -0.11);
      }
      if (rightElbowRef.current) {
        rightElbowRef.current.rotation.x = rElX;
      }

      // Compute exact right hand position in figure-world coordinates so cane handle never drifts
      if (caneRef.current) {
        const netUpper = rShX + baseLean;
        const netLower = netUpper + rElX;
        const shY = figureScale * (0.875 + 0.06 + 0.355 * Math.cos(baseLean));
        const shZ = figureScale * (0.355 * Math.sin(baseLean));
        const handY =
          shY + figureScale * (-0.275 * Math.cos(netUpper) - 0.245 * Math.cos(netLower));
        const handZ =
          shZ + figureScale * (-0.275 * Math.sin(netUpper) - 0.245 * Math.sin(netLower));
        const handX = -figureScale * (0.188 + 0.052);

        // Keep bottom tip grounded (>= 0) while pivoting smoothly during stride
        const caneLen = 0.775;
        const minHandleY = caneLen;
        const liftY = Math.max(minHandleY, handY) + caneLiftPhase * 0.016;
        caneRef.current.position.set(handX, liftY, handZ);
        caneRef.current.rotation.x = -caneAdvance * 0.55;
      }
    }

    // 5. Calm, Unhurried Head Glances
    if (headRef.current) {
      st.glanceTimer -= dt;
      if (st.glanceTimer <= 0) {
        st.rng = (Math.imul(st.rng, 1664525) + 1013904223) >>> 0;
        const u1 = (st.rng & 0xffff) / 0xffff;
        st.rng = (Math.imul(st.rng, 1664525) + 1013904223) >>> 0;
        const u2 = (st.rng & 0xffff) / 0xffff;
        st.glanceTimer = 3.0 + u1 * 3.5;
        st.glanceTargetY = w > 0.35 ? (u2 - 0.5) * 0.18 : (u2 - 0.5) * 0.68;
      }
      st.headYaw = dampVal(st.headYaw, st.glanceTargetY, 2.5, dt);
      headRef.current.rotation.y = st.headYaw;
      headRef.current.rotation.x = -baseLean * 0.55 + Math.sin(idleT * 0.8) * 0.02;
    }
  });

  const renderLeg = (
    sideX: number,
    thighRef: React.RefObject<THREE.Group>,
    kneeRef: React.RefObject<THREE.Group>,
    footRef: React.RefObject<THREE.Group>,
  ) => (
    <group ref={thighRef} position={[sideX, 0, 0]}>
      <mesh geometry={Geo.sph(0.063, 10, 8)} material={trouserMat} />
      <mesh position={[0, -0.21, 0]} scale={[0.96, 1, 1.05]} geometry={Geo.cyl(0.066, 0.054, 0.42, 10)} material={trouserMat} />
      <group ref={kneeRef} position={[0, -0.42, 0]}>
        <mesh geometry={Geo.sph(0.051, 8, 8)} material={trouserMat} />
        <mesh position={[0, -0.192, 0]} scale={[0.95, 1, 1.04]} geometry={Geo.cyl(0.052, 0.042, 0.385, 10)} material={trouserMat} />
        <mesh position={[0, -0.37, 0]} geometry={Geo.cyl(0.045, 0.045, 0.024, 10)} material={trouserMat} />
        <group ref={footRef} position={[0, -0.385, 0]}>
          <SculptedShoe upperColor="#262423" soleColor="#dfd9ce" />
        </group>
      </group>
    </group>
  );

  const renderArm = (
    sideX: number,
    shoulderRef: React.RefObject<THREE.Group>,
    elbowRef: React.RefObject<THREE.Group>,
  ) => (
    <group ref={shoulderRef} position={[sideX, 0.355, 0]}>
      <mesh geometry={Geo.sph(0.054, 10, 8)} material={cardiganMat} />
      <mesh position={[0, -0.137, 0]} geometry={Geo.cyl(0.049, 0.041, 0.275, 10)} material={cardiganMat} />
      <group ref={elbowRef} position={[0, -0.275, 0]}>
        <mesh geometry={Geo.sph(0.039, 8, 8)} material={cardiganMat} />
        <mesh position={[0, -0.11, 0]} geometry={Geo.cyl(0.04, 0.034, 0.22, 10)} material={cardiganMat} />
        <mesh position={[0, -0.215, 0]} geometry={Geo.cyl(0.036, 0.036, 0.022, 10)} material={cardiganTrimMat} />
        <mesh
          position={[0, -0.245, 0.005]}
          scale={[0.78, 1.12, 0.94]}
          geometry={Geo.sph(0.034, 8, 6)}
          material={skinMat}
        />
      </group>
    </group>
  );

  const renderRollatorWheel = (idx: number, pos: [number, number, number]) => (
    <group position={pos}>
      {/* Caster Fork Bracket */}
      <mesh position={[0, 0.048, 0]} geometry={Geo.box(0.034, 0.045, 0.024)} material={darkAnodizedMat} />
      {/* Rotating Wheel Assembly (r = 0.068 -> grounded at y = 0.000) */}
      <group
        ref={(el) => {
          walkerWheelRefs.current[idx] = el;
        }}
      >
        <mesh rotation={[0, Math.PI / 2, 0]} geometry={Geo.torus(0.056, 0.012, 8, 16)} material={rubberMat} />
        <mesh rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.046, 0.046, 0.016, 12)} material={aluFrameMat} />
        <mesh rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.014, 0.014, 0.024, 8)} material={darkAnodizedMat} />
      </group>
    </group>
  );

  const procedural = (
    <group>
      {/* Grounded Contact Shadow */}
      <mesh
        position={[0, 0.006, isWalker ? 0.16 : 0.02]}
        rotation={[-Math.PI / 2, 0, 0]}
        geometry={Geo.circle(isWalker ? 0.42 : 0.30, 20)}
        material={matContactShadow()}
      />

      {/* Sculpted Elderly Human Figure (~1.50 m eye level, grounded at y = 0) */}
      <group scale={figureScale}>
        <group ref={pelvisRef} position={[0, 0.875, 0]}>
          <mesh scale={[1.05, 1, 0.72]} geometry={geos.pelvis} material={trouserMat} />

          {/* Articulated Legs */}
          {renderLeg(0.082, leftThighRef, leftKneeRef, leftFootRef)}
          {renderLeg(-0.082, rightThighRef, rightKneeRef, rightFootRef)}

          {/* Calm Slightly Forward-Inclined Spine & Tailored Knit Cardigan */}
          <group ref={spineRef} position={[0, 0.06, 0]}>
            <mesh scale={[1.06, 1, 0.7]} geometry={geos.torso} material={cardiganMat} />
            {/* Mid-Hip Cardigan Skirt Hem */}
            <mesh
              position={[0, -0.02, 0]}
              scale={[1.07, 1, 0.73]}
              geometry={geos.trenchHem}
              material={cardiganDoubleMat}
            />
            {/* Cream Inner Collared Shirt & Cardigan Center Placket */}
            <mesh position={[0, 0.35, 0.062]} geometry={Geo.cyl(0.056, 0.066, 0.14, 12)} material={shirtMat} />
            <mesh position={[0, 0.14, 0.114]} geometry={Geo.box(0.028, 0.36, 0.014)} material={cardiganTrimMat} />
            {[0.24, 0.16, 0.08, 0.0].map((by, bi) => (
              <mesh key={bi} position={[0, by, 0.123]} geometry={Geo.sph(0.0085, 6, 6)} material={buttonMat} />
            ))}
            {/* Knit Patch Pockets */}
            <mesh position={[-0.085, 0.04, 0.105]} geometry={Geo.box(0.072, 0.078, 0.016)} material={cardiganTrimMat} />
            <mesh position={[0.085, 0.04, 0.105]} geometry={Geo.box(0.072, 0.078, 0.016)} material={cardiganTrimMat} />

            {/* Softly Draped Knitted Wool Scarf */}
            <mesh
              position={[0, 0.42, 0.006]}
              rotation={[Math.PI / 2 + 0.15, 0, 0]}
              scale={[1.06, 1.0, 1.16]}
              geometry={Geo.torus(0.09, 0.03, 8, 18)}
              material={scarfMat}
            />
            <mesh position={[-0.056, 0.25, 0.118]} rotation={[-0.05, 0, 0.06]} geometry={Geo.box(0.058, 0.24, 0.024)} material={scarfMat} />
            <mesh position={[0.052, 0.27, 0.116]} rotation={[-0.05, 0, -0.06]} geometry={Geo.box(0.054, 0.19, 0.022)} material={scarfMat} />

            {/* Articulated Arms */}
            {renderArm(0.188, leftShoulderRef, leftElbowRef)}
            {renderArm(-0.188, rightShoulderRef, rightElbowRef)}

            {/* Neck & Silver-Haired Head with Thin Architectural Glasses */}
            <mesh position={[0, 0.46, 0.005]} geometry={Geo.cyl(0.042, 0.049, 0.09, 12)} material={skinMat} />
            <group ref={headRef} position={[0, 0.505, 0.008]}>
              <group position={[0, 0.128, 0]}>
                <SculptedHead
                  skinColor="#e8d7c7"
                  hairColor="#d8dade"
                  hairStyle="silver_wave"
                  glasses
                  glassesColor="#4a4e56"
                />
              </group>
            </group>
          </group>
        </group>
      </group>

      {/* Variant A: Polished Walnut Curved-Handle Walking Cane (Synced to Right Arm) */}
      {!isWalker && (
        <group ref={caneRef} position={[-0.223, 0.775, 0.225]}>
          {/* Curved Wooden J-Handle */}
          <mesh
            position={[0, 0.01, -0.024]}
            rotation={[0, Math.PI / 2, 0]}
            geometry={Geo.torus(0.034, 0.0115, 8, 16, Math.PI * 1.12)}
            material={walnutMat}
          />
          {/* Handle End Cap */}
          <mesh position={[0, 0.005, -0.058]} geometry={Geo.sph(0.0115, 8, 6)} material={walnutMat} />
          {/* Tapered Polished Walnut Shaft (reaches y = -0.74) */}
          <mesh position={[0, -0.365, 0.01]} geometry={Geo.cyl(0.0115, 0.0095, 0.74, 10)} material={walnutMat} />
          {/* Brushed Brass Collar Ferrule */}
          <mesh position={[0, -0.73, 0.01]} geometry={Geo.cyl(0.011, 0.011, 0.024, 10)} material={brassMat} />
          {/* Grounded Flared Matte-Rubber Cane Tip (bottom at y = -0.775 -> world y = 0.000) */}
          <mesh position={[0, -0.757, 0.01]} geometry={Geo.cyl(0.012, 0.018, 0.036, 10)} material={rubberMat} />
        </group>
      )}

      {/* Variant B: Detailed 4-Wheeled Rollator Walker */}
      {isWalker && (
        <group position={[0, 0, 0.50]}>
          {/* Left & Right Curved Tubular Aluminum Side Frames */}
          {[-0.20, 0.20].map((sx, idx) => (
            <group key={idx} position={[sx, 0, 0]}>
              {/* Rear Vertical Upright Tube */}
              <mesh position={[0, 0.46, -0.14]} rotation={[0.05, 0, 0]} geometry={Geo.cyl(0.011, 0.011, 0.76, 10)} material={aluFrameMat} />
              {/* Front Angled Strut Tube */}
              <mesh position={[0, 0.36, 0.06]} rotation={[-0.36, 0, 0]} geometry={Geo.cyl(0.011, 0.011, 0.64, 10)} material={aluFrameMat} />
              {/* Horizontal Mid Side Rail supporting Seat */}
              <mesh position={[0, 0.51, 0.01]} rotation={[Math.PI / 2, 0, 0]} geometry={Geo.cyl(0.01, 0.01, 0.30, 8)} material={darkAnodizedMat} />
              {/* Ergonomic Contoured Hand Grip (world z = 0.50 - 0.16 = 0.34 m, y = 0.84 m) */}
              <mesh position={[0, 0.845, -0.155]} rotation={[Math.PI / 2, 0, 0]} geometry={Geo.cap(0.016, 0.095, 4, 8)} material={rubberMat} />
              {/* Loop Hand-Brake Lever tucked beneath Grip */}
              <mesh position={[0, 0.812, -0.145]} rotation={[0.15, 0, 0]} geometry={Geo.box(0.008, 0.01, 0.09)} material={darkAnodizedMat} />
              <mesh position={[0, 0.825, -0.105]} geometry={Geo.box(0.016, 0.026, 0.018)} material={darkAnodizedMat} />
              {/* Subtle Brake Cable Curve */}
              <mesh position={[sx > 0 ? 0.014 : -0.014, 0.62, -0.15]} geometry={Geo.cyl(0.003, 0.003, 0.38, 6)} material={rubberMat} />
            </group>
          ))}

          {/* Curved Rear Padded Backrest Strap */}
          <mesh position={[0, 0.74, -0.04]} geometry={Geo.box(0.40, 0.065, 0.024)} material={seatPadMat} />

          {/* Cross-Frame Support Bars */}
          <mesh position={[0, 0.49, -0.12]} rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.009, 0.009, 0.40, 8)} material={aluFrameMat} />
          <mesh position={[0, 0.49, 0.10]} rotation={[0, 0, Math.PI / 2]} geometry={Geo.cyl(0.009, 0.009, 0.40, 8)} material={aluFrameMat} />

          {/* Contoured Padded Rest Seat */}
          <mesh position={[0, 0.53, -0.01]} geometry={Geo.box(0.38, 0.036, 0.25)} material={seatPadMat} />
          <mesh
            position={[0, 0.53, 0.115]}
            rotation={[0, 0, Math.PI / 2]}
            geometry={Geo.cyl(0.018, 0.018, 0.38, 10)}
            material={seatPadMat}
          />

          {/* Structured Wire & Woven-Fabric Front Storage Basket */}
          <group position={[0, 0.36, 0.04]}>
            <mesh geometry={Geo.box(0.32, 0.17, 0.20)} material={basketMat} />
            {/* Crisp Metallic Top Basket Rim */}
            <mesh position={[0, 0.086, 0]} geometry={Geo.box(0.332, 0.012, 0.212)} material={aluFrameMat} />
            {/* Neat Folded Canvas Tote tucked inside Basket */}
            <mesh position={[0.03, 0.06, 0.01]} rotation={[0, 0.18, 0]} geometry={Geo.box(0.16, 0.10, 0.13)} material={shirtMat} />
          </group>

          {/* 4 Detailed Rotating Rollator Wheels (r = 0.068 grounded at y = 0.000) */}
          {renderRollatorWheel(0, [-0.20, 0.068, 0.18])}
          {renderRollatorWheel(1, [0.20, 0.068, 0.18])}
          {renderRollatorWheel(2, [-0.20, 0.068, -0.16])}
          {renderRollatorWheel(3, [0.20, 0.068, -0.16])}
        </group>
      )}
    </group>
  );

  return <ModelSlot slot={variant} fallback={procedural} />;
};
