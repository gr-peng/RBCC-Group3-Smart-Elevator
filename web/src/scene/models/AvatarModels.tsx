import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getContactShadowTexture } from '../textures/proceduralTextures';
import { ModelSlot } from './ModelSlot';
import {
  getHairGeo,
  getHeadGeo,
  getHumanGeos,
  type RealisticHairStyle,
} from './humanGeometry';

/**
 * Curated Neo-Brutalist Swiss Architectural Wardrobe Palette.
 * Realistic mineral, wool, cashmere, and tailored tones so #FAF089 floor cues
 * remain the clear visual anchor inside the elevator cabin.
 */
export const GARMENT_PALETTE = [
  '#2c2e33', // 0: charcoal wool overcoat
  '#425264', // 1: slate navy field jacket
  '#8c5a48', // 2: terracotta ribbed knit sweater
  '#556151', // 3: olive overshirt + tote
  '#9e988c', // 4: warm stone trench + curved scarf
  '#38424d', // 5: steel tailored blazer
];

export const SKIN_PALETTE = [
  '#eccfbe', // warm fair
  '#dfc0a4', // warm sand
  '#c99d7a', // golden ochre
  '#ab7959', // warm sienna
  '#84583f', // deep bronze
  '#e3c8b2', // light peach
];

export const HAIR_PALETTE = [
  '#1f1b18', // deep espresso
  '#3b2a20', // rich chestnut
  '#543927', // warm auburn-brown
  '#17181b', // natural jet black
  '#6b4f35', // golden walnut
  '#2e231c', // dark roast
];

export const TROUSER_PALETTE = [
  '#202226', // charcoal wool
  '#26303d', // slate navy
  '#2d2723', // espresso chino
  '#333733', // graphite olive
  '#2a2d33', // mineral slate
  '#1f242c', // dark denim
];

export const SHOE_PALETTE = [
  '#222326', // charcoal leather
  '#e5e0d5', // studio bone sneaker
  '#4d3629', // walnut leather
  '#293038', // slate suede
  '#ece7dc', // canvas trainer
  '#2d2825', // dark derby
];

const EYE_IRIS_PALETTE = ['#3a281d', '#2f3d33', '#2d3a4b', '#221c19', '#4a3522', '#354238'];

/* ============================================================================
 * Module-level Geometry & Material Caches (Low Draw Calls, Smooth Performance)
 * ============================================================================ */

const geometryCache = new Map<string, THREE.BufferGeometry>();
const materialCache = new Map<string, THREE.Material>();

function cachedGeo<T extends THREE.BufferGeometry>(key: string, factory: () => T): T {
  let g = geometryCache.get(key) as T | undefined;
  if (!g) {
    g = factory();
    geometryCache.set(key, g);
  }
  return g;
}

const k3 = (n: number) => Math.round(n * 1000) / 1000;

export const Geo = {
  box(w: number, h: number, d: number) {
    return cachedGeo(`box:${k3(w)}:${k3(h)}:${k3(d)}`, () => new THREE.BoxGeometry(w, h, d));
  },
  cyl(rTop: number, rBot: number, h: number, segs = 12, openEnded = false) {
    return cachedGeo(
      `cyl:${k3(rTop)}:${k3(rBot)}:${k3(h)}:${segs}:${openEnded ? 1 : 0}`,
      () => new THREE.CylinderGeometry(rTop, rBot, h, segs, 1, openEnded),
    );
  },
  cap(r: number, len: number, capSegs = 4, radialSegs = 10) {
    return cachedGeo(
      `cap:${k3(r)}:${k3(len)}:${capSegs}:${radialSegs}`,
      () => new THREE.CapsuleGeometry(r, len, capSegs, radialSegs),
    );
  },
  sph(
    r: number,
    wSegs = 12,
    hSegs = 10,
    phiStart = 0,
    phiLen = Math.PI * 2,
    thetaStart = 0,
    thetaLen = Math.PI,
  ) {
    return cachedGeo(
      `sph:${k3(r)}:${wSegs}:${hSegs}:${k3(phiStart)}:${k3(phiLen)}:${k3(thetaStart)}:${k3(thetaLen)}`,
      () => new THREE.SphereGeometry(r, wSegs, hSegs, phiStart, phiLen, thetaStart, thetaLen),
    );
  },
  torus(r: number, tube: number, rSegs = 8, tSegs = 18, arc = Math.PI * 2) {
    return cachedGeo(
      `tor:${k3(r)}:${k3(tube)}:${rSegs}:${tSegs}:${k3(arc)}`,
      () => new THREE.TorusGeometry(r, tube, rSegs, tSegs, arc),
    );
  },
  circle(r: number, segs = 20) {
    return cachedGeo(`cir:${k3(r)}:${segs}`, () => new THREE.CircleGeometry(r, segs));
  },
  plane(w: number, h: number) {
    return cachedGeo(`pln:${k3(w)}:${k3(h)}`, () => new THREE.PlaneGeometry(w, h));
  },
  lathe(id: string, pts: ReadonlyArray<readonly [number, number]>, segs = 18) {
    return cachedGeo(`lathe:${id}:${segs}`, () => {
      const vecs = pts.map(([r, y]) => new THREE.Vector2(r, y));
      const g = new THREE.LatheGeometry(vecs, segs);
      g.computeVertexNormals();
      return g;
    });
  },
};

export interface StdMatOptions {
  metalness?: number;
  side?: THREE.Side;
  transparent?: boolean;
  opacity?: number;
  depthWrite?: boolean;
  emissive?: string;
  emissiveIntensity?: number;
}

export function matStd(
  color: string,
  roughness = 0.72,
  opts: StdMatOptions = {},
): THREE.MeshStandardMaterial {
  const key = `std:${color}:${k3(roughness)}:${k3(opts.metalness ?? 0)}:${opts.side ?? 0}:${
    opts.transparent ? 1 : 0
  }:${k3(opts.opacity ?? 1)}:${opts.depthWrite === false ? 0 : 1}:${opts.emissive ?? ''}:${k3(
    opts.emissiveIntensity ?? 0,
  )}`;
  let m = materialCache.get(key) as THREE.MeshStandardMaterial | undefined;
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness: opts.metalness ?? 0,
      side: opts.side ?? THREE.FrontSide,
      transparent: opts.transparent ?? false,
      opacity: opts.opacity ?? 1,
      depthWrite: opts.depthWrite ?? true,
      emissive: opts.emissive ? new THREE.Color(opts.emissive) : new THREE.Color(0x000000),
      emissiveIntensity: opts.emissiveIntensity ?? 0,
    });
    materialCache.set(key, m);
  }
  return m;
}

export function matBasic(
  color: string,
  opts: { transparent?: boolean; opacity?: number; depthWrite?: boolean } = {},
): THREE.MeshBasicMaterial {
  const key = `bas:${color}:${opts.transparent ? 1 : 0}:${k3(opts.opacity ?? 1)}:${
    opts.depthWrite === false ? 0 : 1
  }`;
  let m = materialCache.get(key) as THREE.MeshBasicMaterial | undefined;
  if (!m) {
    m = new THREE.MeshBasicMaterial({
      color,
      transparent: opts.transparent ?? false,
      opacity: opts.opacity ?? 1,
      depthWrite: opts.depthWrite ?? true,
    });
    materialCache.set(key, m);
  }
  return m;
}

export function matContactShadow(): THREE.MeshBasicMaterial {
  const key = 'shared:contact_shadow';
  let m = materialCache.get(key) as THREE.MeshBasicMaterial | undefined;
  if (!m) {
    m = new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      depthWrite: false,
    });
    materialCache.set(key, m);
  }
  return m;
}

export function dampVal(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export function getSharedSculptGeos() {
  const h = getHumanGeos();
  return {
    torso: h.torsoMale,
    torsoMale: h.torsoMale,
    torsoFemale: h.torsoFemale,
    pelvis: h.pelvis,
    neck: h.neck,
    upperArm: h.upperArm,
    forearm: h.forearm,
    handLeft: h.handLeft,
    handRight: h.handRight,
    thigh: h.thigh,
    shin: h.shin,
    coatHem: h.coatSkirt,
    trenchHem: h.trenchSkirt,
    curvedScarf: h.curvedScarf,
    shoeSole: h.shoeSole,
    shoeUpper: h.shoeUpper,
    head: getHeadGeo(),
  };
}

/* ============================================================================
 * Hair Variants & Facial Helpers
 * ============================================================================ */

export type HairVariant =
  | RealisticHairStyle
  | 'fade'
  | 'bob'
  | 'bun'
  | 'beanie'
  | 'cap'
  | 'silver_wave';

export const HAIR_ORDER: HairVariant[] = [
  'textured_quiff',
  'layered_bob',
  'side_part',
  'shoulder_waves',
  'curly_crop',
  'high_bun',
];

function resolveHairStyle(style: HairVariant): RealisticHairStyle {
  switch (style) {
    case 'fade':
      return 'textured_quiff';
    case 'bob':
      return 'layered_bob';
    case 'bun':
      return 'high_bun';
    case 'beanie':
      return 'curly_crop';
    case 'cap':
      return 'side_part';
    case 'silver_wave':
      return 'silver_coiffure';
    default:
      return style;
  }
}

export interface SculptedShoeProps {
  upperColor: string;
  soleColor?: string;
  scale?: number;
}

/**
 * Realistic sculpted mid-poly sneaker / leather shoe (sole bottom cleanly at y = -0.075).
 */
export const SculptedShoe: React.FC<SculptedShoeProps> = ({
  upperColor,
  soleColor = '#ebe7de',
  scale = 1,
}) => {
  const { shoeSole, shoeUpper } = useMemo(() => getHumanGeos(), []);
  const upperMat = matStd(upperColor, 0.56);
  const soleMat = matStd(soleColor, 0.78);

  return (
    <group scale={scale}>
      <mesh geometry={shoeSole} material={soleMat} />
      <mesh geometry={shoeUpper} material={upperMat} />
    </group>
  );
};

export interface SculptedHeadProps {
  skinColor: string;
  hairColor: string;
  hairStyle: HairVariant;
  glasses?: boolean;
  glassesColor?: string;
  eyeColor?: string;
  seedOffset?: number;
  beanieColor?: string;
  capColor?: string;
  scale?: number;
}

/**
 * Realistic mid-poly human head with sculpted nose/orbit/jawline, lively eyes with
 * smooth natural blinking eyelids, eyebrows, warm lips, optional eyeglasses, and
 * volumetric layered hair strands.
 */
export const SculptedHead: React.FC<SculptedHeadProps> = ({
  skinColor,
  hairColor,
  hairStyle,
  glasses = false,
  glassesColor = '#282a30',
  eyeColor = '#3a281d',
  seedOffset = 0,
  scale = 1,
}) => {
  const headGeo = useMemo(() => getHeadGeo(), []);
  const resolvedStyle = resolveHairStyle(hairStyle);
  const hairGeo = useMemo(() => getHairGeo(resolvedStyle), [resolvedStyle]);

  const leftLidRef = useRef<THREE.Mesh>(null);
  const rightLidRef = useRef<THREE.Mesh>(null);
  const blinkTimerRef = useRef(1.2 + (seedOffset % 3.5));
  const blinkProgressRef = useRef(-1);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    if (blinkProgressRef.current < 0) {
      blinkTimerRef.current -= dt;
      if (blinkTimerRef.current <= 0) {
        blinkProgressRef.current = 0;
        blinkTimerRef.current = 3.1 + ((Math.sin(seedOffset * 17.3 + blinkTimerRef.current) * 0.5 + 0.5) * 2.8);
      }
    } else {
      blinkProgressRef.current += dt / 0.14;
      const p = blinkProgressRef.current;
      // Triangle close/open curve: 0 -> 1 -> 0 (resting upper eyelid at 0.36 for calm natural look)
      const closeAmt = p <= 0.5 ? p * 2 : Math.max(0, 1 - (p - 0.5) * 2);
      const scaleY = 0.36 + closeAmt * 0.72;
      if (leftLidRef.current) leftLidRef.current.scale.y = scaleY;
      if (rightLidRef.current) rightLidRef.current.scale.y = scaleY;
      if (p >= 1) {
        blinkProgressRef.current = -1;
        if (leftLidRef.current) leftLidRef.current.scale.y = 0.36;
        if (rightLidRef.current) rightLidRef.current.scale.y = 0.36;
      }
    }
  });

  const skinMat = matStd(skinColor, 0.60, { emissive: skinColor, emissiveIntensity: 0.08 });
  const lidMat = matStd(skinColor, 0.62, { emissive: skinColor, emissiveIntensity: 0.06 });
  const hairMat = matStd(hairColor, 0.48, { metalness: 0.06 });
  const browMat = matStd(hairColor, 0.72);
  const scleraMat = matStd('#f6f4ef', 0.28);
  const irisMat = matStd(eyeColor, 0.25);
  const pupilMat = matBasic('#111114');
  const glintMat = matBasic('#ffffff');
  const lipMat = matStd('#9f685c', 0.62);
  const frameMat = matStd(glassesColor, 0.28, { metalness: 0.72 });

  return (
    <group scale={scale}>
      {/* Smooth Anatomical Head & Ears */}
      <mesh geometry={headGeo} material={skinMat} />

      {/* Expressive Calm Eyes Seated in Orbital Sockets */}
      {[-0.031, 0.031].map((ex, idx) => (
        <group key={idx} position={[ex, 0.008, 0.089]}>
          {/* Sclera */}
          <mesh scale={[1.15, 0.78, 0.68]} geometry={Geo.sph(0.0092, 12, 10)} material={scleraMat} />
          {/* Iris */}
          <mesh position={[0, -0.0005, 0.0044]} scale={[1, 1, 0.52]} geometry={Geo.sph(0.0054, 10, 8)} material={irisMat} />
          {/* Pupil */}
          <mesh position={[0, -0.0005, 0.0064]} geometry={Geo.sph(0.0028, 8, 6)} material={pupilMat} />
          {/* Tiny Specular Catchlight */}
          <mesh position={[0.0018, 0.0018, 0.0074]} geometry={Geo.sph(0.0011, 6, 6)} material={glintMat} />
          {/* Animated Blinking Upper Eyelid (natural relaxed resting drape at scaleY = 0.36) */}
          <mesh
            ref={idx === 0 ? leftLidRef : rightLidRef}
            position={[0, 0.0038, 0.0016]}
            scale={[1.22, 0.36, 0.86]}
            geometry={Geo.sph(0.0096, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55)}
            material={lidMat}
          />
          {/* Natural Arched Eyebrow */}
          <mesh
            position={[0, 0.019, 0.006]}
            rotation={[0.08, idx === 0 ? 0.14 : -0.14, idx === 0 ? 0.10 : -0.10]}
            scale={[1.3, 0.32, 0.45]}
            geometry={Geo.cap(0.0034, 0.017, 3, 6)}
            material={browMat}
          />
        </group>
      ))}

      {/* Subtle Natural Lips */}
      <mesh
        position={[0, -0.047, 0.092]}
        rotation={[0.1, 0, Math.PI / 2]}
        scale={[0.42, 1.0, 0.62]}
        geometry={Geo.cap(0.0046, 0.020, 3, 8)}
        material={lipMat}
      />

      {/* Optional Thin Architectural Glasses Seated on Nose Bridge */}
      {glasses && (
        <group position={[0, 0.009, 0.103]}>
          <mesh position={[-0.031, 0, 0]} geometry={Geo.torus(0.018, 0.0020, 6, 18)} material={frameMat} />
          <mesh position={[0.031, 0, 0]} geometry={Geo.torus(0.018, 0.0020, 6, 18)} material={frameMat} />
          <mesh position={[0, 0.003, 0]} geometry={Geo.box(0.020, 0.0026, 0.0026)} material={frameMat} />
          <mesh position={[-0.068, 0.002, -0.046]} rotation={[0, 0.22, 0]} geometry={Geo.box(0.0026, 0.0026, 0.090)} material={frameMat} />
          <mesh position={[0.068, 0.002, -0.046]} rotation={[0, -0.22, 0]} geometry={Geo.box(0.0026, 0.0026, 0.090)} material={frameMat} />
        </group>
      )}

      {/* Lush Volumetric Sculpted Hair Mesh (Zero Scalp Clipping) */}
      <mesh geometry={hairGeo} material={hairMat} />
    </group>
  );
};

/**
 * Rounded sculpted studio daypack mounted on spine (follows breathing & torso counter-twist).
 */
export const SculptedDaypack: React.FC<{ color?: string; scale?: number }> = ({
  color = '#1e2024',
  scale = 1,
}) => {
  const packMat = matStd(color, 0.78);
  const trimMat = matStd('#141518', 0.68);
  const zipMat = matStd('#b8bec6', 0.3, { metalness: 0.75 });

  return (
    <group scale={scale}>
      <mesh position={[0, 0.21, -0.155]} geometry={Geo.box(0.24, 0.28, 0.115)} material={packMat} />
      <mesh
        position={[0, 0.35, -0.155]}
        rotation={[0, 0, Math.PI / 2]}
        scale={[0.92, 1, 0.88]}
        geometry={Geo.cyl(0.064, 0.064, 0.236, 12)}
        material={packMat}
      />
      <mesh
        position={[0, 0.07, -0.155]}
        rotation={[0, 0, Math.PI / 2]}
        scale={[0.85, 1, 0.88]}
        geometry={Geo.cyl(0.056, 0.056, 0.236, 10)}
        material={trimMat}
      />
      <mesh position={[0, 0.145, -0.22]} geometry={Geo.box(0.195, 0.15, 0.036)} material={packMat} />
      <mesh position={[0, 0.222, -0.236]} geometry={Geo.box(0.175, 0.008, 0.008)} material={zipMat} />
      <mesh position={[0, 0.425, -0.155]} geometry={Geo.torus(0.032, 0.007, 6, 12, Math.PI)} material={trimMat} />
      {[-0.118, 0.118].map((sx, idx) => (
        <group key={idx} position={[sx, 0, 0]}>
          <mesh position={[0, 0.376, -0.035]} rotation={[0.42, 0, 0]} geometry={Geo.box(0.026, 0.014, 0.18)} material={trimMat} />
          <mesh position={[0, 0.215, 0.108]} rotation={[-0.04, 0, 0]} geometry={Geo.box(0.024, 0.27, 0.014)} material={trimMat} />
        </group>
      ))}
    </group>
  );
};

/* ============================================================================
 * CommuterAvatar / CommuterFigure (Realistic Mid-Poly Articulated Human)
 * ============================================================================ */

export type ArmPoseMode = 'natural' | 'push_bar' | 'carry_tray' | 'hold_luggage' | 'hold_child';

export interface CommuterAvatarProps {
  colorVariant?: number;
  hasBackpack?: boolean;
  staringPhone?: boolean;
  isMoving?: boolean;
  scale?: number;
  isPlayerGhost?: boolean;
  speedRef?: React.MutableRefObject<number>;
  armPose?: ArmPoseMode;
  carefulWalk?: boolean;
  showShadow?: boolean;
  seedOffset?: number;
}

export const CommuterFigure: React.FC<CommuterAvatarProps> = ({
  colorVariant = 0,
  hasBackpack = false,
  staringPhone = false,
  isMoving = false,
  scale = 1,
  isPlayerGhost = false,
  speedRef,
  armPose = 'natural',
  carefulWalk = false,
  showShadow = true,
  seedOffset,
}) => {
  const variantIdx = Math.abs(colorVariant) % GARMENT_PALETTE.length;
  const isSlimBuild = !isPlayerGhost && (variantIdx === 1 || variantIdx === 3 || variantIdx === 5);

  const pelvisRef = useRef<THREE.Group>(null);
  const spineRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const coatHemRef = useRef<THREE.Mesh>(null);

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
  const phoneGroupRef = useRef<THREE.Group>(null);

  const animRef = useRef<{
    phase: number;
    idleTime: number;
    walkBlend: number;
    glanceTimer: number;
    glanceTargetY: number;
    glanceTargetX: number;
    glanceTargetZ: number;
    headYaw: number;
    headPitch: number;
    headRoll: number;
    scrollPhase: number;
    rng: number;
  } | null>(null);

  if (!animRef.current) {
    const baseSeed = seedOffset ?? (colorVariant + 1) * 1.37 + Math.random() * 6.28;
    animRef.current = {
      phase: baseSeed,
      idleTime: baseSeed * 1.7,
      walkBlend: 0,
      glanceTimer: 1.4 + (baseSeed % 2.6),
      glanceTargetY: 0,
      glanceTargetX: 0,
      glanceTargetZ: 0,
      headYaw: 0,
      headPitch: 0,
      headRoll: 0,
      scrollPhase: baseSeed,
      rng: Math.floor(baseSeed * 10007) | 1,
    };
  }

  const geos = useMemo(() => getHumanGeos(), []);

  const coatColor = isPlayerGhost ? '#faf089' : GARMENT_PALETTE[variantIdx];
  const trouserColor = isPlayerGhost ? '#222429' : TROUSER_PALETTE[variantIdx];
  const skinColor = isPlayerGhost ? '#e6d3be' : SKIN_PALETTE[variantIdx];
  const hairColor = isPlayerGhost ? '#221c18' : HAIR_PALETTE[variantIdx];
  const hairStyle: HairVariant = isPlayerGhost
    ? 'textured_quiff'
    : HAIR_ORDER[variantIdx % HAIR_ORDER.length];
  const shoeColor = isPlayerGhost ? '#202124' : SHOE_PALETTE[variantIdx];
  const soleColor = variantIdx === 2 || variantIdx === 5 ? '#231f1d' : '#ece8df';
  const eyeColor = EYE_IRIS_PALETTE[variantIdx % EYE_IRIS_PALETTE.length];
  const hasGlasses = !isPlayerGhost && (variantIdx === 1 || variantIdx === 4);

  // Subtle natural height diversity across commuters (0.97..1.03)
  const heightMult = isPlayerGhost ? 1 : isSlimBuild ? 0.975 : 1.015;
  const finalScale = scale * heightMult;

  // Tucked shoulder anchor sits INSIDE torso shoulder yoke (zero exposed ball joint)
  const shoulderX = isSlimBuild ? 0.148 : 0.162;
  const armThickScale: [number, number, number] = isSlimBuild ? [0.88, 1, 0.88] : [1, 1, 1];

  const coatMat = matStd(coatColor, 0.68, { metalness: 0.04 });
  const coatDoubleMat = matStd(coatColor, 0.72, { metalness: 0.04, side: THREE.DoubleSide });
  const trouserMat = matStd(trouserColor, 0.76);
  const skinMat = matStd(skinColor, 0.60, { emissive: skinColor, emissiveIntensity: 0.08 });
  const innerShirtMat = matStd(isPlayerGhost ? '#24262b' : '#ebe7de', 0.76);
  const trimDarkMat = matStd('#1c1e22', 0.62);
  const scarfMat = matStd('#32363d', 0.84);
  const buttonMat = matStd('#191a1c', 0.45);

  const liveRef = useRef({ isMoving, staringPhone, armPose, carefulWalk, speedRef });
  liveRef.current = { isMoving, staringPhone, armPose, carefulWalk, speedRef };

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const st = animRef.current!;
    const {
      isMoving: movingFlag,
      staringPhone: phone,
      armPose: pose,
      carefulWalk: careful,
      speedRef: sRef,
    } = liveRef.current;

    const liveSpeed = sRef ? sRef.current : movingFlag ? 1.05 : 0;
    const isActuallyMoving = sRef ? liveSpeed > 0.04 : movingFlag;
    const targetBlend = isActuallyMoving ? Math.min(1, Math.max(0.25, liveSpeed / 1.0)) : 0;
    st.walkBlend = dampVal(st.walkBlend, targetBlend, 9, dt);

    const w = st.walkBlend;
    const idleW = 1 - w;
    st.idleTime += dt;
    if (w > 0.01) {
      const cadenceSpeed = Math.max(0.45, Math.min(1.65, liveSpeed > 0.04 ? liveSpeed : 1.0));
      st.phase += dt * cadenceSpeed * (careful ? 5.6 : 6.4);
    }

    const t = st.phase;
    const idleT = st.idleTime;
    const sinT = Math.sin(t);
    const cosT = Math.cos(t);

    // 1. Expressive Leg Stride + Subtle Idle Weight Shift (unlocked resting knee!)
    const hipAmp = careful ? 0.28 : 0.41;
    const kneeAmp = careful ? 0.54 : 0.80;

    // Gentle weight shift onto right or left leg while standing in elevator
    const weightShift = Math.sin(idleT * 0.55) * idleW;
    const idleLeftKnee = Math.max(0, weightShift) * 0.14;
    const idleRightKnee = Math.max(0, -weightShift) * 0.14;

    const leftHipX = -sinT * hipAmp * w - idleLeftKnee * 0.5;
    const rightHipX = sinT * hipAmp * w - idleRightKnee * 0.5;

    const leftSwing = Math.max(0, Math.cos(t + 0.35));
    const rightSwing = Math.max(0, Math.cos(t + Math.PI + 0.35));
    const leftKneeX = (leftSwing * kneeAmp + 0.04) * w + idleLeftKnee;
    const rightKneeX = (rightSwing * kneeAmp + 0.04) * w + idleRightKnee;

    if (leftThighRef.current) leftThighRef.current.rotation.x = leftHipX;
    if (rightThighRef.current) rightThighRef.current.rotation.x = rightHipX;
    if (leftKneeRef.current) leftKneeRef.current.rotation.x = leftKneeX;
    if (rightKneeRef.current) rightKneeRef.current.rotation.x = rightKneeX;

    // Realistic heel-strike -> flat -> toe-off ankle roll
    if (leftFootRef.current) {
      leftFootRef.current.rotation.x = (-leftKneeX * 0.34 + cosT * 0.14 * w) * w;
    }
    if (rightFootRef.current) {
      rightFootRef.current.rotation.x = (-rightKneeX * 0.34 - cosT * 0.14 * w) * w;
    }

    // 2. Pelvis Figure-8 Sway, Vertical Stride Bounce & Standing Weight Shift
    if (pelvisRef.current) {
      const walkBounce = Math.cos(2 * t) * (careful ? 0.007 : 0.015) * w;
      const walkSwayX = sinT * 0.012 * w;
      const idleShiftX = weightShift * 0.016;
      pelvisRef.current.position.y = 0.88 + walkBounce - Math.abs(weightShift) * 0.006;
      pelvisRef.current.position.x = walkSwayX + idleShiftX;
      pelvisRef.current.rotation.z = -sinT * 0.028 * w - weightShift * 0.032;
      pelvisRef.current.rotation.y = -sinT * 0.06 * w;
    }

    if (coatHemRef.current) {
      coatHemRef.current.rotation.x = Math.abs(sinT) * 0.042 * w;
    }

    // 3. Spine Breathing, Forward Posture & Counter-Twist
    const breath = Math.sin(idleT * 1.85) * 0.5 + 0.5;
    if (spineRef.current) {
      const forwardLean =
        (phone ? 0.07 : pose === 'push_bar' ? 0.07 : pose === 'carry_tray' ? -0.02 : 0.035 * w) +
        breath * 0.014 * idleW;
      const counterTwist =
        pose === 'push_bar' || pose === 'carry_tray' || phone
          ? 0
          : sinT * 0.085 * w + weightShift * 0.025;
      spineRef.current.rotation.x = dampVal(spineRef.current.rotation.x, forwardLean, 10, dt);
      spineRef.current.rotation.y = dampVal(spineRef.current.rotation.y, counterTwist, 10, dt);
      spineRef.current.rotation.z = dampVal(spineRef.current.rotation.z, weightShift * 0.024, 6, dt);
      spineRef.current.scale.y = 1 + breath * 0.009;
    }

    // 4. Relaxed Natural Idle Arms & Delayed Follow-Through Arm Swing
    let lShX = 0.03;
    let lShY = 0;
    let lShZ = 0.045;
    let lElX = -0.22;

    let rShX = 0.03;
    let rShY = 0;
    let rShZ = -0.045;
    let rElX = -0.22;

    if (phone) {
      st.scrollPhase += dt * 3.1;
      const thumbFlick = Math.pow(Math.max(0, Math.sin(st.scrollPhase)), 6) * 0.055;
      const walkBob = sinT * 0.025 * w;
      lShX = -0.44 + walkBob;
      lShY = -0.42;
      lShZ = -0.05;
      lElX = -1.48;

      rShX = -0.44 - walkBob;
      rShY = 0.42;
      rShZ = 0.05;
      rElX = -1.48 - thumbFlick;

      if (phoneGroupRef.current) {
        phoneGroupRef.current.rotation.x = 0.62 + thumbFlick * 0.3;
        phoneGroupRef.current.position.y = 0.2 + Math.cos(2 * t) * 0.004 * w;
      }
    } else if (pose === 'push_bar') {
      const pushSway = sinT * 0.025 * w;
      lShX = -0.74 + pushSway;
      lShY = -0.04;
      lShZ = 0.01;
      lElX = -0.34 - pushSway * 0.4;

      rShX = -0.74 - pushSway;
      rShY = 0.04;
      rShZ = -0.01;
      rElX = -0.34 + pushSway * 0.4;
    } else if (pose === 'carry_tray') {
      const steady = Math.cos(2 * t) * 0.012 * w;
      lShX = -0.22 + steady;
      lShY = 0.06;
      lShZ = 0.04;
      lElX = -1.32;

      rShX = -0.22 + steady;
      rShY = -0.06;
      rShZ = -0.04;
      rElX = -1.32;
    } else if (pose === 'hold_luggage') {
      lShX = -0.18 + sinT * 0.04 * w;
      lShY = 0.04;
      lShZ = 0.34;
      lElX = -0.16;

      const rSwing = -sinT * 0.36 * w;
      rShX = rSwing + 0.03 * idleW;
      rShZ = -0.045;
      rElX = -0.22 - Math.max(0, -rSwing) * 0.6;
    } else if (pose === 'hold_child') {
      lShX = -0.08 + sinT * 0.04 * w;
      lShZ = 0.20;
      lElX = -0.12;

      const rSwing = -sinT * 0.32 * w;
      rShX = rSwing + 0.03 * idleW;
      rShZ = -0.045;
      rElX = -0.22 - Math.max(0, -rSwing) * 0.58;
    } else {
      // Natural relaxed arm swing with delayed forearm pendulum & inward wrist arc
      const armAmp = 0.39;
      const lSwing = sinT * armAmp * w;
      const rSwing = -sinT * armAmp * w;
      const lFollow = Math.sin(t - 0.38);
      const rFollow = -Math.sin(t - 0.38);
      const idleArm = Math.sin(idleT * 1.05) * 0.025 * idleW;

      lShX = lSwing + idleArm + 0.03 * idleW;
      lShY = -Math.max(0, -lSwing) * 0.14 * w;
      lShZ = 0.042 + breath * 0.012;
      lElX = -0.22 * idleW - (0.14 + Math.max(0, -lFollow) * 0.68) * w;

      rShX = rSwing - idleArm + 0.03 * idleW;
      rShY = Math.max(0, -rSwing) * 0.14 * w;
      rShZ = -0.042 - breath * 0.012;
      rElX = -0.22 * idleW - (0.14 + Math.max(0, -rFollow) * 0.68) * w;
    }

    if (leftShoulderRef.current) {
      leftShoulderRef.current.rotation.x = dampVal(leftShoulderRef.current.rotation.x, lShX, 12, dt);
      leftShoulderRef.current.rotation.y = dampVal(leftShoulderRef.current.rotation.y, lShY, 12, dt);
      leftShoulderRef.current.rotation.z = dampVal(leftShoulderRef.current.rotation.z, lShZ, 12, dt);
    }
    if (rightShoulderRef.current) {
      rightShoulderRef.current.rotation.x = dampVal(rightShoulderRef.current.rotation.x, rShX, 12, dt);
      rightShoulderRef.current.rotation.y = dampVal(rightShoulderRef.current.rotation.y, rShY, 12, dt);
      rightShoulderRef.current.rotation.z = dampVal(rightShoulderRef.current.rotation.z, rShZ, 12, dt);
    }
    if (leftElbowRef.current) {
      leftElbowRef.current.rotation.x = dampVal(leftElbowRef.current.rotation.x, lElX, 12, dt);
    }
    if (rightElbowRef.current) {
      rightElbowRef.current.rotation.x = dampVal(rightElbowRef.current.rotation.x, rElX, 12, dt);
    }

    // 5. Expressive Head Glances + Subtle Head Tilt Roll
    if (headRef.current) {
      if (phone) {
        const targetPitch = 0.44 + Math.sin(idleT * 1.2) * 0.025;
        const targetYaw = Math.sin(idleT * 0.5) * 0.04;
        st.headPitch = dampVal(st.headPitch, targetPitch, 7, dt);
        st.headYaw = dampVal(st.headYaw, targetYaw, 7, dt);
        st.headRoll = dampVal(st.headRoll, 0.03, 5, dt);
      } else {
        st.glanceTimer -= dt;
        if (st.glanceTimer <= 0) {
          st.rng = (Math.imul(st.rng, 1664525) + 1013904223) >>> 0;
          const u1 = (st.rng & 0xffff) / 0xffff;
          st.rng = (Math.imul(st.rng, 1664525) + 1013904223) >>> 0;
          const u2 = (st.rng & 0xffff) / 0xffff;
          st.glanceTimer = 2.4 + u1 * 3.4;
          if (w > 0.45) {
            st.glanceTargetY = (u2 - 0.5) * 0.24;
            st.glanceTargetX = 0.02;
            st.glanceTargetZ = -st.glanceTargetY * 0.14;
          } else {
            st.glanceTargetY = u2 < 0.35 ? 0 : (u2 - 0.675) * 0.95;
            st.glanceTargetX = (u1 - 0.5) * 0.09;
            st.glanceTargetZ = (u2 - 0.5) * 0.06;
          }
        }
        st.headYaw = dampVal(st.headYaw, st.glanceTargetY, 3.6, dt);
        st.headPitch = dampVal(st.headPitch, st.glanceTargetX, 3.6, dt);
        st.headRoll = dampVal(st.headRoll, st.glanceTargetZ, 3.2, dt);
      }
      headRef.current.rotation.y = st.headYaw;
      headRef.current.rotation.x = st.headPitch;
      headRef.current.rotation.z = st.headRoll;
    }
  });

  const renderGarmentDetails = () => {
    if (isPlayerGhost) {
      return (
        <group>
          <mesh position={[0, 0.415, 0.004]} rotation={[0.12, 0, 0]} geometry={Geo.cyl(0.080, 0.092, 0.052, 16)} material={trimDarkMat} />
          <mesh position={[0, 0.19, 0.116]} geometry={Geo.box(0.015, 0.40, 0.012)} material={trimDarkMat} />
          <mesh position={[0, -0.015, 0]} scale={[1.08, 1, 0.74]} geometry={Geo.cyl(0.132, 0.135, 0.045, 16)} material={trimDarkMat} />
        </group>
      );
    }

    switch (variantIdx) {
      case 0: // Charcoal tailored long overcoat + ivory turtleneck
        return (
          <group>
            <mesh ref={coatHemRef} position={[0, -0.01, 0]} geometry={geos.coatSkirt} material={coatDoubleMat} />
            <mesh position={[0, 0.41, 0.024]} geometry={Geo.cyl(0.054, 0.068, 0.09, 14)} material={innerShirtMat} />
            <mesh position={[-0.052, 0.315, 0.114]} rotation={[0.08, -0.18, 0.24]} geometry={Geo.box(0.048, 0.19, 0.020)} material={coatMat} />
            <mesh position={[0.052, 0.315, 0.114]} rotation={[0.08, 0.18, -0.24]} geometry={Geo.box(0.048, 0.19, 0.020)} material={coatMat} />
            <mesh position={[0, 0.16, 0.120]} geometry={Geo.sph(0.0085, 8, 6)} material={buttonMat} />
            <mesh position={[0, 0.07, 0.114]} geometry={Geo.sph(0.0085, 8, 6)} material={buttonMat} />
          </group>
        );

      case 1: // Slate blue field jacket (clean fitted collar & waist trim)
        return (
          <group>
            <mesh position={[0, 0.420, 0.004]} geometry={Geo.cyl(0.060, 0.072, 0.056, 18)} material={coatMat} />
            <mesh position={[0, -0.025, 0]} scale={[1.0, 1, 0.72]} geometry={Geo.cyl(0.138, 0.142, 0.038, 18)} material={coatMat} />
            {!hasBackpack && (
              <mesh position={[-0.145, -0.02, -0.01]} rotation={[0, 0.12, 0]} geometry={Geo.box(0.050, 0.15, 0.14)} material={trimDarkMat} />
            )}
          </group>
        );

      case 2: // Terracotta ribbed knit mock-neck sweater
        return (
          <group>
            <mesh position={[0, 0.435, 0.004]} rotation={[Math.PI / 2, 0, 0]} geometry={Geo.torus(0.062, 0.022, 8, 18)} material={coatMat} />
            <mesh position={[0, -0.025, 0]} scale={[1.02, 1, 0.74]} geometry={Geo.cyl(0.134, 0.130, 0.05, 16)} material={matStd('#784c3c', 0.85)} />
          </group>
        );

      case 3: // Olive overshirt + bone tee collar + tote bag
        return (
          <group>
            <mesh position={[0, 0.415, 0.005]} geometry={Geo.cyl(0.056, 0.068, 0.054, 16)} material={innerShirtMat} />
            <mesh position={[0, -0.042, 0]} scale={[0.96, 1, 0.70]} geometry={Geo.cyl(0.13, 0.132, 0.032, 16)} material={innerShirtMat} />
            {!hasBackpack && (
              <group>
                <mesh position={[-0.132, 0.24, 0.0]} rotation={[0, 0, -0.05]} geometry={Geo.box(0.022, 0.34, 0.15)} material={innerShirtMat} />
                <mesh position={[-0.168, -0.02, -0.01]} geometry={Geo.box(0.062, 0.24, 0.22)} material={innerShirtMat} />
              </group>
            )}
          </group>
        );

      case 4: // Warm stone belted trench + curved wool scarf
      default:
        return (
          <group>
            <mesh ref={coatHemRef} position={[0, -0.01, 0]} scale={[0.98, 1, 1]} geometry={geos.trenchSkirt} material={coatDoubleMat} />
            <mesh position={[0, 0.02, 0]} scale={[1.10, 1, 0.78]} geometry={Geo.cyl(0.136, 0.136, 0.034, 18)} material={matStd('#7f796e', 0.78)} />
            {/* Organic TubeGeometry Curved Wool Scarf */}
            <mesh geometry={geos.curvedScarf} material={scarfMat} />
          </group>
        );
    }
  };

  const renderLeg = (
    sideX: number,
    thighRef: React.RefObject<THREE.Group>,
    kneeRef: React.RefObject<THREE.Group>,
    footRef: React.RefObject<THREE.Group>,
  ) => (
    <group ref={thighRef} position={[sideX, 0, 0]}>
      <mesh geometry={geos.thigh} material={trouserMat} />
      <group ref={kneeRef} position={[0, -0.42, 0]}>
        <mesh geometry={geos.shin} material={trouserMat} />
        <group ref={footRef} position={[0, -0.385, 0]}>
          <SculptedShoe upperColor={shoeColor} soleColor={soleColor} />
        </group>
      </group>
    </group>
  );

  const renderArm = (
    sideX: number,
    isLeft: boolean,
    shoulderRef: React.RefObject<THREE.Group>,
    elbowRef: React.RefObject<THREE.Group>,
  ) => (
    <group ref={shoulderRef} position={[sideX, 0.362, 0]}>
      <mesh scale={armThickScale} geometry={geos.upperArm} material={coatMat} />
      <group ref={elbowRef} position={[0, -0.275, 0]}>
        <mesh scale={armThickScale} geometry={geos.forearm} material={coatMat} />
        <mesh
          position={[0, -0.222, 0.002]}
          geometry={isLeft ? geos.handLeft : geos.handRight}
          material={skinMat}
        />
      </group>
    </group>
  );

  return (
    <group scale={finalScale}>
      {showShadow && (
        <mesh
          position={[0, 0.006, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          geometry={Geo.circle(0.28, 20)}
          material={matContactShadow()}
        />
      )}

      {/* Pelvis Root (y = 0.88 -> legs + shoes grounded at y = 0.000) */}
      <group ref={pelvisRef} position={[0, 0.88, 0]}>
        <mesh geometry={geos.pelvis} material={trouserMat} />

        {renderLeg(0.086, leftThighRef, leftKneeRef, leftFootRef)}
        {renderLeg(-0.086, rightThighRef, rightKneeRef, rightFootRef)}

        {/* Spine / Sculpted Torso */}
        <group ref={spineRef} position={[0, 0.06, 0]}>
          <mesh
            geometry={isSlimBuild ? geos.torsoFemale : geos.torsoMale}
            material={coatMat}
          />

          {renderGarmentDetails()}

          {hasBackpack && (
            <SculptedDaypack color={variantIdx === 0 ? '#3a3d42' : '#1d1f24'} />
          )}

          {/* Seamless Shoulder-Tucked Arms + Sculpted Fingers/Thumbs */}
          {renderArm(shoulderX, true, leftShoulderRef, leftElbowRef)}
          {renderArm(-shoulderX, false, rightShoulderRef, rightElbowRef)}

          {/* Continuous Anatomical Neck Overlapping Head Base (Zero Gap!) */}
          <mesh geometry={geos.neck} material={skinMat} />

          {/* Articulated Head Pivot (neck extends up to y = 0.59, head center at +0.112 -> seamless) */}
          <group ref={headRef} position={[0, 0.505, 0.006]}>
            <group position={[0, 0.112, 0.008]}>
              <SculptedHead
                skinColor={skinColor}
                hairColor={hairColor}
                hairStyle={hairStyle}
                glasses={hasGlasses}
                eyeColor={eyeColor}
                seedOffset={seedOffset ?? variantIdx * 1.7}
              />
            </group>
          </group>

          {staringPhone && (
            <group ref={phoneGroupRef} position={[0, 0.2, 0.305]} rotation={[0.62, 0, 0]}>
              <mesh geometry={Geo.box(0.076, 0.146, 0.009)} material={matStd('#18191c', 0.3, { metalness: 0.6 })} />
              <mesh position={[0, 0, -0.0055]} rotation={[0, Math.PI, 0]} geometry={Geo.plane(0.068, 0.134)} material={matBasic('#cbe6ff')} />
              <mesh position={[0, 0.025, -0.006]} rotation={[0, Math.PI, 0]} geometry={Geo.plane(0.052, 0.036)} material={matBasic('#94c2ee')} />
              <mesh position={[0, -0.025, -0.006]} rotation={[0, Math.PI, 0]} geometry={Geo.plane(0.052, 0.014)} material={matBasic('#7ca8d6')} />
            </group>
          )}
        </group>
      </group>
    </group>
  );
};

export const CommuterAvatar: React.FC<CommuterAvatarProps> = (props) => {
  return <ModelSlot slot="commuter" fallback={<CommuterFigure {...props} />} />;
};
