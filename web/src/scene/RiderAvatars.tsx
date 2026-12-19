import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { LiftClassSpec } from '../engine/liftSpecs';
import {
  cmToThree,
  personaToArchetype,
  type PlayerPersona,
  type RiderArchetype,
  type RiderEntity,
} from '../types/contract';
import { CommuterAvatar, Geo, matBasic } from './models/AvatarModels';
import { ElderlyModel } from './models/ElderlyModel';
import { FamilyModels } from './models/FamilyModels';
import { PropModels } from './models/PropModels';
import { WheelchairModel } from './models/WheelchairModel';

export interface RiderAvatarsProps {
  spec: LiftClassSpec;
  riders: RiderEntity[];
  showPlayerAvatar: boolean;
  playerPersona: PlayerPersona;
  playerXcm: number;
  playerYcm: number;
  playerYawRad: number;
}

const HALO_RING_GEO = new THREE.RingGeometry(0.28, 0.34, 28);

function hashSeed(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) * 0.0137;
}

function wrapAngleDelta(delta: number): number {
  return Math.atan2(Math.sin(delta), Math.cos(delta));
}

function renderArchetypeMesh(
  archetype: RiderArchetype,
  colorVariant: number,
  isMoving: boolean,
  speedRef: React.MutableRefObject<number>,
  hasBackpack?: boolean,
  staringPhone?: boolean,
  isPlayerGhost?: boolean,
  seedOffset?: number,
) {
  switch (archetype) {
    case 'wheelchair':
      return <WheelchairModel colorVariant={colorVariant} isMoving={isMoving} speedRef={speedRef} />;
    case 'elderly_cane':
      return <ElderlyModel variant="elderly_cane" isMoving={isMoving} speedRef={speedRef} />;
    case 'elderly_walker':
      return <ElderlyModel variant="elderly_walker" isMoving={isMoving} speedRef={speedRef} />;
    case 'parent_child':
      return (
        <FamilyModels
          variant="parent_child"
          colorVariant={colorVariant}
          isMoving={isMoving}
          speedRef={speedRef}
        />
      );
    case 'stroller':
      return (
        <FamilyModels
          variant="stroller"
          colorVariant={colorVariant}
          isMoving={isMoving}
          speedRef={speedRef}
        />
      );
    case 'luggage':
      return (
        <PropModels
          variant="luggage"
          colorVariant={colorVariant}
          isMoving={isMoving}
          speedRef={speedRef}
        />
      );
    case 'fragile_model':
      return (
        <PropModels
          variant="fragile_model"
          colorVariant={colorVariant}
          isMoving={isMoving}
          speedRef={speedRef}
        />
      );
    case 'delivery_cart':
      return (
        <PropModels
          variant="delivery_cart"
          colorVariant={colorVariant}
          isMoving={isMoving}
          speedRef={speedRef}
        />
      );
    case 'commuter':
    default:
      return (
        <CommuterAvatar
          colorVariant={colorVariant}
          hasBackpack={hasBackpack}
          staringPhone={staringPhone}
          isMoving={isMoving}
          isPlayerGhost={isPlayerGhost}
          speedRef={speedRef}
          seedOffset={seedOffset}
        />
      );
  }
}

interface InterpolatedRiderProps {
  rider: RiderEntity;
  spec: LiftClassSpec;
}

/**
 * Smoothly interpolates one NPC rider's visual position & yaw in useFrame and
 * computes real instantaneous ground speed (m/s) into `speedRef` so walking gait
 * cadence and wheel rotation stay organically locked to actual travel velocity.
 */
const InterpolatedRider: React.FC<InterpolatedRiderProps> = React.memo(({ rider, spec }) => {
  const [tx, , tz] = cmToThree(rider.x_cm, rider.y_cm, spec);
  const targetYaw = rider.yaw_rad ?? (rider.in_cabin ? 0 : Math.PI);
  const hintMoving =
    Math.hypot((rider.target_x_cm ?? rider.x_cm) - rider.x_cm, (rider.target_y_cm ?? rider.y_cm) - rider.y_cm) >
    1.5;

  const groupRef = useRef<THREE.Group>(null);
  const speedRef = useRef(0);
  const seedOffset = useMemo(() => hashSeed(rider.id), [rider.id]);

  // Latest store targets mirrored into a ref so useFrame never relies on stale closures
  const targetRef = useRef({ x: tx, z: tz, yaw: targetYaw });
  targetRef.current.x = tx;
  targetRef.current.z = tz;
  targetRef.current.yaw = targetYaw;

  // Smoothed visual transform state
  const stateRef = useRef({ x: tx, z: tz, yaw: targetYaw });

  // Place cleanly on initial mount before first paint (zero frame-0 origin flash)
  useLayoutEffect(() => {
    if (groupRef.current) {
      groupRef.current.position.set(stateRef.current.x, 0, stateRef.current.z);
      groupRef.current.rotation.y = stateRef.current.yaw;
    }
  }, []);

  useFrame((_, rawDt) => {
    const grp = groupRef.current;
    if (!grp) return;

    const dt = Math.min(Math.max(rawDt, 0.0005), 0.05);
    const tgt = targetRef.current;
    const st = stateRef.current;

    const dxTotal = tgt.x - st.x;
    const dzTotal = tgt.z - st.z;
    const distTotal = Math.hypot(dxTotal, dzTotal);

    // Teleport guard (e.g. scenario reset or floor transition)
    if (distTotal > 1.6) {
      st.x = tgt.x;
      st.z = tgt.z;
      st.yaw = tgt.yaw;
      speedRef.current = 0;
      grp.position.set(st.x, 0, st.z);
      grp.rotation.y = st.yaw;
      return;
    }

    // Exponentially damped position & shortest-arc yaw glide
    const posAlpha = 1 - Math.exp(-13 * dt);
    const yawAlpha = 1 - Math.exp(-11 * dt);

    const stepX = dxTotal * posAlpha;
    const stepZ = dzTotal * posAlpha;
    st.x += stepX;
    st.z += stepZ;

    const yawDiff = wrapAngleDelta(tgt.yaw - st.yaw);
    st.yaw += yawDiff * yawAlpha;

    grp.position.set(st.x, 0, st.z);
    grp.rotation.y = st.yaw;

    // Instantaneous smoothed ground velocity (m/s), plus subtle pivot-step cadence when turning in place
    let instSpeed = Math.hypot(stepX, stepZ) / dt;
    if (instSpeed < 0.06 && Math.abs(yawDiff) > 0.22) {
      instSpeed = Math.min(0.32, Math.abs(yawDiff) * 0.45);
    }
    const clampedInst = Math.min(2.2, instSpeed);
    const rate = clampedInst > speedRef.current ? 14 : 10;
    const nextSpeed = speedRef.current + (clampedInst - speedRef.current) * (1 - Math.exp(-rate * dt));
    speedRef.current = nextSpeed < 0.015 ? 0 : nextSpeed;
  });

  return (
    <group ref={groupRef}>
      {renderArchetypeMesh(
        rider.archetype,
        rider.color_variant ?? 0,
        hintMoving,
        speedRef,
        rider.has_backpack,
        rider.staring_phone,
        false,
        seedOffset,
      )}
    </group>
  );
});

interface InterpolatedPlayerProps {
  archetype: RiderArchetype;
  px: number;
  pz: number;
  targetYaw: number;
}

/**
 * Smoothly interpolated Player Avatar shown in 3/4 Cutaway, Overhead ToF,
 * and /admin 3D Spectator views, complete with velocity-coupled walking/rolling
 * animation and crisp #FAF089 floor identifier halo.
 */
const InterpolatedPlayer: React.FC<InterpolatedPlayerProps> = React.memo(({
  archetype,
  px,
  pz,
  targetYaw,
}) => {
  const groupRef = useRef<THREE.Group>(null);
  const speedRef = useRef(0);

  const targetRef = useRef({ x: px, z: pz, yaw: targetYaw });
  targetRef.current.x = px;
  targetRef.current.z = pz;
  targetRef.current.yaw = targetYaw;

  const stateRef = useRef({ x: px, z: pz, yaw: targetYaw });

  useLayoutEffect(() => {
    if (groupRef.current) {
      groupRef.current.position.set(stateRef.current.x, 0, stateRef.current.z);
      groupRef.current.rotation.y = stateRef.current.yaw;
    }
  }, []);

  useFrame((_, rawDt) => {
    const grp = groupRef.current;
    if (!grp) return;

    const dt = Math.min(Math.max(rawDt, 0.0005), 0.05);
    const tgt = targetRef.current;
    const st = stateRef.current;

    const dxTotal = tgt.x - st.x;
    const dzTotal = tgt.z - st.z;
    const distTotal = Math.hypot(dxTotal, dzTotal);

    if (distTotal > 1.8) {
      st.x = tgt.x;
      st.z = tgt.z;
      st.yaw = tgt.yaw;
      speedRef.current = 0;
      grp.position.set(st.x, 0, st.z);
      grp.rotation.y = st.yaw;
      return;
    }

    const posAlpha = 1 - Math.exp(-18 * dt);
    const yawAlpha = 1 - Math.exp(-18 * dt);

    const stepX = dxTotal * posAlpha;
    const stepZ = dzTotal * posAlpha;
    st.x += stepX;
    st.z += stepZ;

    const yawDiff = wrapAngleDelta(tgt.yaw - st.yaw);
    st.yaw += yawDiff * yawAlpha;

    grp.position.set(st.x, 0, st.z);
    grp.rotation.y = st.yaw;

    const instSpeed = Math.min(2.4, Math.hypot(stepX, stepZ) / dt);
    const rate = instSpeed > speedRef.current ? 16 : 11;
    const nextSpeed = speedRef.current + (instSpeed - speedRef.current) * (1 - Math.exp(-rate * dt));
    speedRef.current = nextSpeed < 0.018 ? 0 : nextSpeed;
  });

  return (
    <group ref={groupRef}>
      {renderArchetypeMesh(archetype, 0, false, speedRef, false, false, true, 0.42)}
      {/* Crisp #FAF089 Player Identifier Halo at Feet */}
      <mesh
        position={[0, 0.014, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        geometry={HALO_RING_GEO}
        material={matBasic('#faf089')}
      />
      {/* Subtle Inner Indicator Dot toward Facing Direction (+Z) */}
      <mesh
        position={[0, 0.015, 0.36]}
        rotation={[-Math.PI / 2, 0, 0]}
        geometry={Geo.circle(0.032, 12)}
        material={matBasic('#faf089')}
      />
    </group>
  );
});

export const RiderAvatars: React.FC<RiderAvatarsProps> = React.memo(({
  spec,
  riders,
  showPlayerAvatar,
  playerPersona,
  playerXcm,
  playerYcm,
  playerYawRad,
}) => {
  const playerArchetype = playerPersona === 'luggage' && document.documentElement.dataset.colab === 'true' ? 'luggage' : personaToArchetype(playerPersona);
  const [px, , pz] = cmToThree(playerXcm, playerYcm, spec);

  return (
    <group name="rider-avatars">
      {riders.map((r) => (
        <InterpolatedRider key={r.id} rider={r} spec={spec} />
      ))}

      {/* Player Avatar Figurine (shown in 3/4 Cutaway, Overhead ToF, and /admin 3D Spectator!) */}
      {showPlayerAvatar && (
        <InterpolatedPlayer
          archetype={playerArchetype}
          px={px}
          pz={pz}
          targetYaw={playerYawRad + Math.PI}
        />
      )}
    </group>
  );
});
