import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getContactShadowTexture } from '../textures/proceduralTextures';
import { ModelSlot } from './ModelSlot';

/**
 * Curated Neo-Brutalist Swiss Architectural Palette.
 * Muted mineral, wool, and concrete tones so #FAF089 butter-yellow floor cues
 * remain the clear focal hierarchy throughout the elevator cabin.
 */
export const GARMENT_PALETTE = [
  '#2c2e33', // 0: architectural charcoal (tailored long coat)
  '#4a5968', // 1: swiss slate blue (field jacket + crossbody)
  '#8c5a48', // 2: matte terracotta (ribbed mock-neck sweater)
  '#566152', // 3: muted olive (chore overshirt + studio tote strap)
  '#9e988c', // 4: warm stone (minimalist belted trench + charcoal scarf)
];

export const SKIN_PALETTE = [
  '#ece0d3', // warm porcelain bisque
  '#e0c5ad', // warm sand
  '#cca484', // golden ochre
  '#ad7d5e', // warm sienna
  '#885c43', // deep bronze
];

export const HAIR_PALETTE = [
  '#1f1d1b', // espresso charcoal
  '#32261f', // dark chestnut
  '#463326', // warm umber
  '#2a2c2b', // deep ink-slate
  '#5c4433', // walnut brown
];

export const TROUSER_PALETTE = [
  '#202226', // charcoal wool
  '#28303c', // slate navy
  '#2e2824', // dark espresso
  '#353835', // graphite olive
  '#2b2d32', // mineral slate
];

export const SHOE_PALETTE = [
  '#222326', // charcoal leather
  '#d8d3c8', // warm bone sneaker
  '#4a362a', // walnut loafer
  '#2a3038', // slate suede
  '#e4dfd5', // studio canvas
];

/* ============================================================================
 * Module-level Geometry & Material Caches (Locked 60 FPS Desktop & Mobile VR)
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
  cyl(rTop: number, rBot: number, h: number, segs = 8, openEnded = false) {
    return cachedGeo(
      `cyl:${k3(rTop)}:${k3(rBot)}:${k3(h)}:${segs}:${openEnded ? 1 : 0}`,
      () => new THREE.CylinderGeometry(rTop, rBot, h, segs, 1, openEnded),
    );
  },
  cap(r: number, len: number, capSegs = 3, radialSegs = 8) {
    return cachedGeo(
      `cap:${k3(r)}:${k3(len)}:${capSegs}:${radialSegs}`,
      () => new THREE.CapsuleGeometry(r, len, capSegs, radialSegs),
    );
  },
  sph(
    r: number,
    wSegs = 10,
    hSegs = 8,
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
  lathe(id: string, pts: ReadonlyArray<readonly [number, number]>, segs = 14) {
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

/* ============================================================================
 * Sculpted Lathe Silhouettes (1 unit = 1 meter, strictly ascending Y)
 * ============================================================================ */

const TORSO_PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0.001, -0.035],
  [0.126, -0.03],
  [0.136, 0.045],
  [0.151, 0.145],
  [0.165, 0.255],
  [0.171, 0.34],
  [0.150, 0.40],
  [0.098, 0.432],
  [0.052, 0.445],
  [0.001, 0.445],
];

const PELVIS_PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0.001, -0.088],
  [0.095, -0.076],
  [0.140, -0.035],
  [0.150, 0.015],
  [0.142, 0.065],
  [0.132, 0.095],
  [0.001, 0.095],
];

const COAT_HEM_PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0.184, -0.33],
  [0.174, -0.21],
  [0.162, -0.09],
  [0.149, 0.01],
  [0.139, 0.07],
];

const TRENCH_HEM_PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0.178, -0.26],
  [0.167, -0.15],
  [0.154, -0.04],
  [0.141, 0.05],
];

const HEAD_PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0.001, -0.114],
  [0.048, -0.104],
  [0.078, -0.074],
  [0.094, -0.030],
  [0.102, 0.018],
  [0.100, 0.065],
  [0.080, 0.102],
  [0.042, 0.118],
  [0.001, 0.122],
];

export function getSharedSculptGeos() {
  return {
    torso: Geo.lathe('sculpt_torso', TORSO_PROFILE, 10),
    pelvis: Geo.lathe('sculpt_pelvis', PELVIS_PROFILE, 10),
    coatHem: Geo.lathe('sculpt_coat_hem', COAT_HEM_PROFILE, 10),
    trenchHem: Geo.lathe('sculpt_trench_hem', TRENCH_HEM_PROFILE, 10),
    head: Geo.lathe('sculpt_head', HEAD_PROFILE, 12),
  };
}

/* ============================================================================
 * Shared Sculpted Building Blocks (Shoes, Head + Hair, Garment Details, Pack)
 * ============================================================================ */

export type HairVariant = 'fade' | 'bob' | 'bun' | 'beanie' | 'cap' | 'silver_wave';

export const HAIR_ORDER: HairVariant[] = ['fade', 'bob', 'bun', 'beanie', 'cap'];

export interface SculptedShoeProps {
  upperColor: string;
  soleColor?: string;
  scale?: number;
}

/**
 * Low-profile architectural sneaker / loafer.
 * Origin sits at the ankle pivot (y = 0); sole bottom sits at exactly y = -0.075
 * so placing the ankle at y = 0.075 grounds the shoe cleanly at y = 0.000.
 */
export const SculptedShoe: React.FC<SculptedShoeProps> = ({
  upperColor,
  soleColor = '#ebe7de',
  scale = 1,
}) => {
  const upperMat = matStd(upperColor, 0.62);
  const soleMat = matStd(soleColor, 0.78);
  const accentMat = matStd('#191a1d', 0.65);

  return (
    <group scale={scale}>
      {/* Grounded Outsole (bottom at y = -0.075) */}
      <mesh position={[0, -0.065, 0.036]} geometry={Geo.box(0.08, 0.02, 0.205)} material={soleMat} />
      {/* Sculpted Tapered Upper */}
      <mesh
        position={[0, -0.038, 0.036]}
        scale={[0.92, 0.62, 1.85]}
        geometry={Geo.sph(0.044, 8, 6)}
        material={upperMat}
      />
      {/* Ankle Collar Bridge */}
      <mesh position={[0, -0.008, 0.004]} geometry={Geo.cyl(0.034, 0.036, 0.032, 8)} material={accentMat} />
    </group>
  );
};

export interface SculptedHeadProps {
  skinColor: string;
  hairColor: string;
  hairStyle: HairVariant;
  glasses?: boolean;
  glassesColor?: string;
  beanieColor?: string;
  capColor?: string;
  scale?: number;
}

/**
 * Clean minimalist architectural figurine head (no uncanny valley eyes/mouths):
 * tapered sculptural cranium & jaw, tiny geometric nose bridge & ears for instant
 * directional readability, optional thin architectural glasses, and 6 distinct
 * sculpted hairstyles.
 */
export const SculptedHead: React.FC<SculptedHeadProps> = ({
  skinColor,
  hairColor,
  hairStyle,
  glasses = false,
  glassesColor = '#26282c',
  beanieColor = '#3a3f3a',
  capColor = '#2e3742',
  scale = 1,
}) => {
  const { head } = useMemo(() => getSharedSculptGeos(), []);
  const skinMat = matStd(skinColor, 0.62);
  const hairMat = matStd(hairColor, 0.78);
  const frameMat = matStd(glassesColor, 0.32, { metalness: 0.65 });

  return (
    <group scale={scale}>
      {/* Sculpted Tapered Cranium + Jaw */}
      <mesh scale={[0.93, 1, 1.02]} geometry={head} material={skinMat} />

      {/* Subtle Sculpted Nose Bridge (clean facing direction cue) */}
      <mesh
        position={[0, -0.008, 0.104]}
        rotation={[0.2, 0, 0]}
        geometry={Geo.box(0.016, 0.034, 0.02)}
        material={skinMat}
      />

      {/* Minimalist Sculpted Ears */}
      <mesh
        position={[-0.094, -0.004, -0.008]}
        scale={[0.45, 0.95, 0.65]}
        geometry={Geo.sph(0.022, 8, 6)}
        material={skinMat}
      />
      <mesh
        position={[0.094, -0.004, -0.008]}
        scale={[0.45, 0.95, 0.65]}
        geometry={Geo.sph(0.022, 8, 6)}
        material={skinMat}
      />

      {/* Optional Minimalist Thin Architectural Spectacles */}
      {glasses && (
        <group position={[0, 0.012, 0.098]}>
          {/* Left & Right Circular Rims */}
          <mesh position={[-0.036, 0, 0]} geometry={Geo.torus(0.024, 0.0032, 6, 16)} material={frameMat} />
          <mesh position={[0.036, 0, 0]} geometry={Geo.torus(0.024, 0.0032, 6, 16)} material={frameMat} />
          {/* Nose Bridge */}
          <mesh position={[0, 0.004, 0]} geometry={Geo.box(0.022, 0.004, 0.004)} material={frameMat} />
          {/* Temple Arms */}
          <mesh position={[-0.082, 0.002, -0.048]} rotation={[0, 0.22, 0]} geometry={Geo.box(0.004, 0.004, 0.095)} material={frameMat} />
          <mesh position={[0.082, 0.002, -0.048]} rotation={[0, -0.22, 0]} geometry={Geo.box(0.004, 0.004, 0.095)} material={frameMat} />
        </group>
      )}

      {/* Distinct Sculpted Hairstyles */}
      {hairStyle === 'fade' && (
        <group>
          <mesh
            position={[0, 0.022, -0.006]}
            scale={[0.97, 0.98, 1.05]}
            geometry={Geo.sph(0.104, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56)}
            material={hairMat}
          />
          {/* Slightly fuller textured top volume */}
          <mesh
            position={[0, 0.096, 0.012]}
            scale={[0.95, 0.42, 1.05]}
            geometry={Geo.sph(0.088, 12, 8)}
            material={hairMat}
          />
          {/* Clean tapered nape */}
          <mesh
            position={[0, 0.002, -0.056]}
            scale={[0.92, 0.72, 0.65]}
            geometry={Geo.sph(0.088, 10, 8)}
            material={hairMat}
          />
        </group>
      )}

      {hairStyle === 'bob' && (
        <group>
          {/* Smooth Crown Dome */}
          <mesh
            position={[0, 0.022, -0.008]}
            scale={[1.02, 1.02, 1.08]}
            geometry={Geo.sph(0.106, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58)}
            material={hairMat}
          />
          {/* Sculpted Curved Chin-Length Side Curtain & Back */}
          <mesh
            position={[0, -0.022, -0.024]}
            rotation={[0.06, 0, 0]}
            geometry={Geo.cyl(0.105, 0.114, 0.125, 14)}
            material={hairMat}
          />
          {/* Soft Front Side-Swept Fringe */}
          <mesh
            position={[0.026, 0.072, 0.062]}
            rotation={[0.25, 0.2, -0.28]}
            scale={[1.15, 0.45, 0.55]}
            geometry={Geo.sph(0.055, 10, 8)}
            material={hairMat}
          />
        </group>
      )}

      {hairStyle === 'bun' && (
        <group>
          {/* Swept-Back Hair Cap */}
          <mesh
            position={[0, 0.018, -0.012]}
            scale={[0.99, 1.0, 1.06]}
            geometry={Geo.sph(0.104, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62)}
            material={hairMat}
          />
          {/* Sculpted High-Back Chignon Bun */}
          <mesh
            position={[0, 0.068, -0.108]}
            scale={[1.05, 0.92, 0.92]}
            geometry={Geo.sph(0.052, 12, 10)}
            material={hairMat}
          />
          {/* Matte Studio Hair Tie */}
          <mesh
            position={[0, 0.058, -0.088]}
            rotation={[0.45, 0, 0]}
            geometry={Geo.torus(0.036, 0.008, 6, 14)}
            material={matStd('#c8b89d', 0.8)}
          />
        </group>
      )}

      {hairStyle === 'beanie' && (
        <group>
          {/* Subtle Hair Peeking at Nape/Temples */}
          <mesh
            position={[0, -0.005, -0.038]}
            scale={[0.95, 0.72, 0.8]}
            geometry={Geo.sph(0.094, 10, 8)}
            material={hairMat}
          />
          {/* Sculpted Ribbed Knit Beanie perched slightly back */}
          <group position={[0, 0.028, -0.01]} rotation={[-0.2, 0, 0]}>
            <mesh
              scale={[1.02, 1.08, 1.06]}
              geometry={Geo.sph(0.106, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56)}
              material={matStd(beanieColor, 0.88)}
            />
            {/* Folded Knit Cuff */}
            <mesh
              position={[0, 0.008, 0]}
              rotation={[Math.PI / 2, 0, 0]}
              scale={[1.01, 1.04, 1.2]}
              geometry={Geo.torus(0.102, 0.02, 8, 18)}
              material={matStd(beanieColor, 0.92)}
            />
          </group>
        </group>
      )}

      {hairStyle === 'cap' && (
        <group>
          {/* Cropped Hair at Nape */}
          <mesh
            position={[0, -0.004, -0.04]}
            scale={[0.95, 0.72, 0.76]}
            geometry={Geo.sph(0.094, 10, 8)}
            material={hairMat}
          />
          {/* Minimalist 6-Panel Architectural Cap */}
          <group position={[0, 0.032, 0]} rotation={[-0.08, 0, 0]}>
            <mesh
              scale={[1.01, 0.92, 1.06]}
              geometry={Geo.sph(0.106, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52)}
              material={matStd(capColor, 0.75)}
            />
            {/* Top Button */}
            <mesh position={[0, 0.098, 0]} geometry={Geo.sph(0.011, 8, 6)} material={matStd(capColor, 0.7)} />
            {/* Curved Visor Brim Facing +Z */}
            <mesh
              position={[0, 0.008, 0.115]}
              rotation={[0.14, 0, 0]}
              scale={[1.0, 0.16, 1.25]}
              geometry={Geo.cyl(0.086, 0.09, 0.055, 14)}
              material={matStd(capColor, 0.72)}
            />
          </group>
        </group>
      )}

      {hairStyle === 'silver_wave' && (
        <group>
          {/* Soft Swept Silver Coiffure */}
          <mesh
            position={[0, 0.022, -0.008]}
            scale={[1.02, 1.0, 1.07]}
            geometry={Geo.sph(0.105, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58)}
            material={hairMat}
          />
          {/* Gentle Side Waves */}
          <mesh
            position={[-0.072, 0.024, -0.022]}
            scale={[0.55, 0.82, 0.95]}
            geometry={Geo.sph(0.068, 10, 8)}
            material={hairMat}
          />
          <mesh
            position={[0.072, 0.024, -0.022]}
            scale={[0.55, 0.82, 0.95]}
            geometry={Geo.sph(0.068, 10, 8)}
            material={hairMat}
          />
          {/* Soft Back Tuck */}
          <mesh
            position={[0, -0.01, -0.064]}
            scale={[0.95, 0.75, 0.65]}
            geometry={Geo.sph(0.085, 10, 8)}
            material={hairMat}
          />
        </group>
      )}
    </group>
  );
};

/**
 * Rounded sculpted studio daypack mounted on the spine group (so it breathes & twists with torso).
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
      {/* Main Contoured Pack Body */}
      <mesh position={[0, 0.21, -0.155]} geometry={Geo.box(0.24, 0.28, 0.115)} material={packMat} />
      {/* Rounded Top Arch */}
      <mesh
        position={[0, 0.35, -0.155]}
        rotation={[0, 0, Math.PI / 2]}
        scale={[0.92, 1, 0.88]}
        geometry={Geo.cyl(0.064, 0.064, 0.236, 12)}
        material={packMat}
      />
      {/* Rounded Bottom Base */}
      <mesh
        position={[0, 0.07, -0.155]}
        rotation={[0, 0, Math.PI / 2]}
        scale={[0.85, 1, 0.88]}
        geometry={Geo.cyl(0.056, 0.056, 0.236, 10)}
        material={trimMat}
      />
      {/* Front Zippered Studio Pocket */}
      <mesh position={[0, 0.145, -0.22]} geometry={Geo.box(0.195, 0.15, 0.036)} material={packMat} />
      {/* Crisp Metallic Zipper Accent Line */}
      <mesh position={[0, 0.222, -0.236]} geometry={Geo.box(0.175, 0.008, 0.008)} material={zipMat} />
      {/* Top Grab Loop Handle */}
      <mesh position={[0, 0.425, -0.155]} geometry={Geo.torus(0.032, 0.007, 6, 12, Math.PI)} material={trimMat} />
      {/* Left & Right Contoured Shoulder Straps Wrapping Over Torso */}
      {[-0.115, 0.115].map((sx, idx) => (
        <group key={idx} position={[sx, 0, 0]}>
          <mesh position={[0, 0.385, -0.035]} rotation={[0.35, 0, 0]} geometry={Geo.box(0.036, 0.018, 0.19)} material={trimMat} />
          <mesh position={[0, 0.22, 0.088]} rotation={[0.16, 0, 0]} geometry={Geo.box(0.034, 0.31, 0.016)} material={trimMat} />
        </group>
      ))}
    </group>
  );
};

/* ============================================================================
 * CommuterAvatar / CommuterFigure (Articulated Architectural Maquette Human)
 * ============================================================================ */

export type ArmPoseMode = 'natural' | 'push_bar' | 'carry_tray' | 'hold_luggage' | 'hold_child';

export interface CommuterAvatarProps {
  colorVariant?: number;
  hasBackpack?: boolean;
  staringPhone?: boolean;
  isMoving?: boolean;
  scale?: number;
  isPlayerGhost?: boolean;
  /** Optional continuous ground velocity ref (m/s) fed by RiderAvatars for glide-locked gait */
  speedRef?: React.MutableRefObject<number>;
  /** Purpose-built upper-body pose when interacting with stroller, cart, luggage, model, or child */
  armPose?: ArmPoseMode;
  /** Reduced vertical bounce & careful steps (e.g. carrying fragile architecture model) */
  carefulWalk?: boolean;
  /** Render the grounded contact shadow decal (defaults to true) */
  showShadow?: boolean;
  /** Deterministic phase/glance offset seed */
  seedOffset?: number;
}

/**
 * Core sculpted, articulated architectural commuter figure (no outer ModelSlot wrapper).
 * Reused directly by CommuterAvatar, FamilyModels, and PropModels for cohesive craft.
 */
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

  // Per-instance animation state (zero allocations in useFrame)
  const animRef = useRef<{
    phase: number;
    idleTime: number;
    walkBlend: number;
    glanceTimer: number;
    glanceTargetY: number;
    glanceTargetX: number;
    headYaw: number;
    headPitch: number;
    scrollPhase: number;
    rng: number;
  } | null>(null);

  if (!animRef.current) {
    const baseSeed = seedOffset ?? (colorVariant + 1) * 1.37 + Math.random() * 6.28;
    animRef.current = {
      phase: baseSeed,
      idleTime: baseSeed * 1.7,
      walkBlend: 0,
      glanceTimer: 1.4 + (baseSeed % 2.8),
      glanceTargetY: 0,
      glanceTargetX: 0,
      headYaw: 0,
      headPitch: 0,
      scrollPhase: baseSeed,
      rng: Math.floor(baseSeed * 10007) | 1,
    };
  }

  const geos = useMemo(() => getSharedSculptGeos(), []);

  // Deterministic palette & style per variant
  const coatColor = isPlayerGhost ? '#faf089' : GARMENT_PALETTE[variantIdx];
  const trouserColor = isPlayerGhost ? '#222429' : TROUSER_PALETTE[variantIdx];
  const skinColor = isPlayerGhost ? '#e6d3be' : SKIN_PALETTE[variantIdx];
  const hairColor = HAIR_PALETTE[variantIdx];
  const hairStyle: HairVariant = isPlayerGhost ? 'fade' : HAIR_ORDER[variantIdx];
  const shoeColor = isPlayerGhost ? '#202124' : SHOE_PALETTE[variantIdx];
  const soleColor = variantIdx === 2 ? '#231f1d' : '#ece8df';
  const hasGlasses = !isPlayerGhost && (variantIdx === 1 || variantIdx === 4);

  // Shared materials
  const coatMat = matStd(coatColor, 0.72, { metalness: 0.04 });
  const coatDoubleMat = matStd(coatColor, 0.74, { metalness: 0.04, side: THREE.DoubleSide });
  const trouserMat = matStd(trouserColor, 0.78);
  const skinMat = matStd(skinColor, 0.62);
  const innerShirtMat = matStd(isPlayerGhost ? '#24262b' : '#ebe7de', 0.78);
  const trimDarkMat = matStd('#1c1e22', 0.65);
  const scarfMat = matStd('#2f3238', 0.86);
  const buttonMat = matStd('#191a1c', 0.45);

  // Live prop mirror so useFrame always reads latest props
  const liveRef = useRef({ isMoving, staringPhone, armPose, carefulWalk, speedRef });
  liveRef.current = { isMoving, staringPhone, armPose, carefulWalk, speedRef };

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const st = animRef.current!;
    const { isMoving: movingFlag, staringPhone: phone, armPose: pose, carefulWalk: careful, speedRef: sRef } =
      liveRef.current;

    // Resolve ground speed (m/s) from continuous velocity ref when available, else fallback boolean
    const liveSpeed = sRef ? sRef.current : movingFlag ? 1.05 : 0;
    const isActuallyMoving = sRef ? liveSpeed > 0.04 : movingFlag;
    const targetBlend = isActuallyMoving ? Math.min(1, Math.max(0.25, liveSpeed / 1.0)) : 0;
    st.walkBlend = dampVal(st.walkBlend, targetBlend, 9, dt);

    const w = st.walkBlend;
    st.idleTime += dt;
    if (w > 0.01) {
      const cadenceSpeed = Math.max(0.45, Math.min(1.65, liveSpeed > 0.04 ? liveSpeed : 1.0));
      st.phase += dt * cadenceSpeed * (careful ? 5.6 : 6.4);
    }

    const t = st.phase;
    const idleT = st.idleTime;
    const sinT = Math.sin(t);

    // 1. Articulated Leg Stride (Hip → Knee → Ankle)
    const hipAmp = careful ? 0.28 : 0.40;
    const kneeAmp = careful ? 0.52 : 0.78;

    const leftHipX = -sinT * hipAmp * w;
    const rightHipX = sinT * hipAmp * w;

    // Knee bends positively (backward) during leg swing phase to lift heel cleanly
    const leftSwing = Math.max(0, Math.cos(t + 0.35));
    const rightSwing = Math.max(0, Math.cos(t + Math.PI + 0.35));
    const leftKneeX = (leftSwing * kneeAmp + 0.04) * w;
    const rightKneeX = (rightSwing * kneeAmp + 0.04) * w;

    if (leftThighRef.current) leftThighRef.current.rotation.x = leftHipX;
    if (rightThighRef.current) rightThighRef.current.rotation.x = rightHipX;
    if (leftKneeRef.current) leftKneeRef.current.rotation.x = leftKneeX;
    if (rightKneeRef.current) rightKneeRef.current.rotation.x = rightKneeX;

    // Natural ankle roll / toe clearance
    if (leftFootRef.current) {
      leftFootRef.current.rotation.x = (-leftKneeX * 0.36 + sinT * 0.1 * w) * w;
    }
    if (rightFootRef.current) {
      rightFootRef.current.rotation.x = (-rightKneeX * 0.36 - sinT * 0.1 * w) * w;
    }

    // 2. Pelvis Vertical Bounce & Subtle Weight Shift
    if (pelvisRef.current) {
      const walkBounce = Math.cos(2 * t) * (careful ? 0.007 : 0.014) * w;
      const idleShiftX = Math.sin(idleT * 0.65) * 0.008 * (1 - w);
      const walkSwayX = sinT * 0.011 * w;
      pelvisRef.current.position.y = 0.88 + walkBounce;
      pelvisRef.current.position.x = walkSwayX + idleShiftX;
      pelvisRef.current.rotation.z = (-sinT * 0.025 * w) + Math.sin(idleT * 0.65) * 0.012 * (1 - w);
    }

    // Subtle coat hem flare/tilt when striding
    if (coatHemRef.current) {
      coatHemRef.current.rotation.x = Math.abs(sinT) * 0.045 * w;
    }

    // 3. Spine Breathing, Forward Posture & Counter-Twist
    const breath = Math.sin(idleT * 1.85) * 0.5 + 0.5;
    if (spineRef.current) {
      const forwardLean =
        (phone ? 0.08 : pose === 'push_bar' ? 0.07 : pose === 'carry_tray' ? -0.02 : 0.03 * w) +
        breath * 0.012 * (1 - w);
      const counterTwist =
        pose === 'push_bar' || pose === 'carry_tray' || phone ? 0 : sinT * 0.075 * w;
      spineRef.current.rotation.x = dampVal(spineRef.current.rotation.x, forwardLean, 10, dt);
      spineRef.current.rotation.y = dampVal(spineRef.current.rotation.y, counterTwist, 10, dt);
      spineRef.current.scale.y = 1 + breath * 0.009;
    }

    // 4. Articulated Arms (Natural Swing, Phone-Staring, or Prop Interaction Pose)
    let lShX = 0;
    let lShY = 0;
    let lShZ = 0.045;
    let lElX = -0.14;

    let rShX = 0;
    let rShY = 0;
    let rShZ = -0.045;
    let rElX = -0.14;

    if (phone) {
      // Bowed oblivious smartphone pose: both arms cradle phone at chest height, right thumb micro-scrolls
      st.scrollPhase += dt * 3.1;
      const thumbFlick = Math.pow(Math.max(0, Math.sin(st.scrollPhase)), 6) * 0.055;
      const walkBob = sinT * 0.025 * w;
      lShX = -0.44 + walkBob;
      lShY = -0.42;
      lShZ = -0.06;
      lElX = -1.48;

      rShX = -0.44 - walkBob;
      rShY = 0.42;
      rShZ = 0.06;
      rElX = -1.48 - thumbFlick;

      if (phoneGroupRef.current) {
        phoneGroupRef.current.rotation.x = 0.62 + thumbFlick * 0.3;
        phoneGroupRef.current.position.y = 0.2 + Math.cos(2 * t) * 0.004 * w;
      }
    } else if (pose === 'push_bar') {
      // Stroller or service cart: both arms extend cleanly forward gripping the push bar (y ≈ 0.91 m)
      const pushSway = sinT * 0.025 * w;
      lShX = -0.74 + pushSway;
      lShY = -0.03;
      lShZ = 0.02;
      lElX = -0.34 - pushSway * 0.4;

      rShX = -0.74 - pushSway;
      rShY = 0.03;
      rShZ = -0.02;
      rElX = -0.34 + pushSway * 0.4;
    } else if (pose === 'carry_tray') {
      // Fragile HKUST(GZ) architecture model: both forearms horizontal supporting tray base (y ≈ 1.025 m)
      const steady = Math.cos(2 * t) * 0.012 * w;
      lShX = -0.22 + steady;
      lShY = 0.06;
      lShZ = 0.05;
      lElX = -1.32;

      rShX = -0.22 + steady;
      rShY = -0.06;
      rShZ = -0.05;
      rElX = -1.32;
    } else if (pose === 'hold_luggage') {
      // Left (+X) arm grips suitcase telescopic handle (y ≈ 0.84 m); right (-X) arm swings naturally
      lShX = -0.18 + sinT * 0.04 * w;
      lShY = 0.04;
      lShZ = 0.34;
      lElX = -0.16;

      const rSwing = -sinT * 0.36 * w;
      rShX = rSwing;
      rShZ = -0.05;
      rElX = -0.14 - Math.max(0, -rSwing) * 0.65;
    } else if (pose === 'hold_child') {
      // Left (+X) arm reaches softly out/down to hold child's hand (y ≈ 0.78 m); right (-X) arm swings freely
      lShX = -0.08 + sinT * 0.04 * w;
      lShY = 0.0;
      lShZ = 0.19;
      lElX = -0.10;

      const rSwing = -sinT * 0.32 * w;
      rShX = rSwing;
      rShZ = -0.05;
      rElX = -0.14 - Math.max(0, -rSwing) * 0.6;
    } else {
      // Classic opposite arm swing with natural elbow bend on forward swing
      const armAmp = 0.38;
      const lSwing = sinT * armAmp * w;
      const rSwing = -sinT * armAmp * w;
      const idleArm = Math.sin(idleT * 1.1) * 0.025 * (1 - w);

      lShX = lSwing + idleArm;
      lShZ = 0.055 + breath * 0.012;
      lElX = -0.14 - Math.max(0, -lSwing) * 0.72;

      rShX = rSwing - idleArm;
      rShZ = -0.055 - breath * 0.012;
      rElX = -0.14 - Math.max(0, -rSwing) * 0.72;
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

    // 5. Alive Head Glances / Oblivious Phone Bow
    if (headRef.current) {
      if (phone) {
        const targetPitch = 0.46 + Math.sin(idleT * 1.2) * 0.025;
        const targetYaw = Math.sin(idleT * 0.5) * 0.04;
        st.headPitch = dampVal(st.headPitch, targetPitch, 7, dt);
        st.headYaw = dampVal(st.headYaw, targetYaw, 7, dt);
      } else {
        st.glanceTimer -= dt;
        if (st.glanceTimer <= 0) {
          // Deterministic lightweight LCG for calm periodic glances
          st.rng = (Math.imul(st.rng, 1664525) + 1013904223) >>> 0;
          const u1 = (st.rng & 0xffff) / 0xffff;
          st.rng = (Math.imul(st.rng, 1664525) + 1013904223) >>> 0;
          const u2 = (st.rng & 0xffff) / 0xffff;
          st.glanceTimer = 2.4 + u1 * 3.4;
          if (w > 0.45) {
            st.glanceTargetY = (u2 - 0.5) * 0.24;
            st.glanceTargetX = 0.02;
          } else {
            // Stationary in elevator: calmly look left, center, or right
            st.glanceTargetY = u2 < 0.35 ? 0 : (u2 - 0.675) * 1.05;
            st.glanceTargetX = (u1 - 0.5) * 0.1;
          }
        }
        st.headYaw = dampVal(st.headYaw, st.glanceTargetY, 3.6, dt);
        st.headPitch = dampVal(st.headPitch, st.glanceTargetX, 3.6, dt);
      }
      headRef.current.rotation.y = st.headYaw;
      headRef.current.rotation.x = st.headPitch;
    }
  });

  // Render tailored garment overlay details specific to each colorVariant
  const renderGarmentDetails = () => {
    if (isPlayerGhost) {
      return (
        <group>
          {/* Crisp dark studio collar & zip placket on #FAF089 butter-yellow jacket */}
          <mesh position={[0, 0.42, 0.004]} rotation={[0.12, 0, 0]} geometry={Geo.cyl(0.088, 0.098, 0.055, 14)} material={trimDarkMat} />
          <mesh position={[0, 0.19, 0.114]} geometry={Geo.box(0.016, 0.41, 0.012)} material={trimDarkMat} />
          <mesh position={[0, -0.015, 0]} scale={[1.08, 1, 0.72]} geometry={Geo.cyl(0.132, 0.135, 0.045, 14)} material={trimDarkMat} />
        </group>
      );
    }

    switch (variantIdx) {
      case 0: // Architectural Charcoal Long Coat with notched lapels & ivory mock-neck inner
        return (
          <group>
            {/* Flared Tailored Coat Skirt */}
            <mesh
              ref={coatHemRef}
              position={[0, -0.01, 0]}
              scale={[1.06, 1, 0.74]}
              geometry={geos.coatHem}
              material={coatDoubleMat}
            />
            {/* Crisp Ivory Mock-Neck Inner */}
            <mesh position={[0, 0.39, 0.036]} geometry={Geo.cyl(0.058, 0.072, 0.09, 12)} material={innerShirtMat} />
            {/* Left & Right Sculpted Notched Lapels */}
            <mesh position={[-0.054, 0.315, 0.108]} rotation={[0.08, -0.18, 0.24]} geometry={Geo.box(0.048, 0.19, 0.022)} material={coatMat} />
            <mesh position={[0.054, 0.315, 0.108]} rotation={[0.08, 0.18, -0.24]} geometry={Geo.box(0.048, 0.19, 0.022)} material={coatMat} />
            {/* Subtle Matte Coat Buttons */}
            <mesh position={[0, 0.16, 0.118]} geometry={Geo.sph(0.009, 8, 6)} material={buttonMat} />
            <mesh position={[0, 0.07, 0.112]} geometry={Geo.sph(0.009, 8, 6)} material={buttonMat} />
          </group>
        );

      case 1: // Swiss Slate Blue Field Jacket + Minimalist Crossbody Strap
        return (
          <group>
            {/* Funnel Collar */}
            <mesh position={[0, 0.425, 0.002]} geometry={Geo.cyl(0.084, 0.095, 0.06, 14)} material={coatMat} />
            {/* Crisp Waist Hem Trim */}
            <mesh position={[0, -0.02, 0]} scale={[1.07, 1, 0.72]} geometry={Geo.cyl(0.133, 0.136, 0.04, 14)} material={coatMat} />
            {/* Center Placket & Chest Pockets */}
            <mesh position={[0, 0.19, 0.112]} geometry={Geo.box(0.018, 0.38, 0.012)} material={trimDarkMat} />
            <mesh position={[-0.072, 0.25, 0.105]} geometry={Geo.box(0.068, 0.072, 0.018)} material={coatMat} />
            <mesh position={[0.072, 0.25, 0.105]} geometry={Geo.box(0.068, 0.072, 0.018)} material={coatMat} />
            {/* Crossbody Messenger Strap & Side Pouch (skipped if backpack is on) */}
            {!hasBackpack && (
              <group>
                <mesh
                  position={[0, 0.21, 0.106]}
                  rotation={[0.06, 0, -0.58]}
                  geometry={Geo.box(0.028, 0.47, 0.014)}
                  material={trimDarkMat}
                />
                <mesh
                  position={[0, 0.21, -0.108]}
                  rotation={[-0.06, 0, 0.58]}
                  geometry={Geo.box(0.028, 0.47, 0.014)}
                  material={trimDarkMat}
                />
                <mesh position={[-0.155, -0.02, -0.02]} rotation={[0, 0.15, 0]} geometry={Geo.box(0.065, 0.17, 0.16)} material={trimDarkMat} />
              </group>
            )}
          </group>
        );

      case 2: // Cozy Ribbed Terracotta Mock-Neck Sweater
        return (
          <group>
            {/* Plush Ribbed Mock-Neck Collar Ring */}
            <mesh
              position={[0, 0.435, 0]}
              rotation={[Math.PI / 2, 0, 0]}
              geometry={Geo.torus(0.066, 0.024, 8, 16)}
              material={coatMat}
            />
            {/* Ribbed Sweater Waistband Cuff */}
            <mesh
              position={[0, -0.025, 0]}
              scale={[1.06, 1, 0.72]}
              geometry={Geo.cyl(0.132, 0.128, 0.05, 14)}
              material={matStd('#784c3c', 0.85)}
            />
          </group>
        );

      case 3: // Muted Olive Chore Overshirt + Bone Under-Tee + Crossbody Strap
        return (
          <group>
            {/* Bone-White Crewneck Under-Tee peeking at Neck & Hem */}
            <mesh position={[0, 0.41, 0.02]} geometry={Geo.cyl(0.068, 0.082, 0.065, 12)} material={innerShirtMat} />
            <mesh position={[0, -0.042, 0]} scale={[1.05, 1, 0.70]} geometry={Geo.cyl(0.13, 0.132, 0.032, 14)} material={innerShirtMat} />
            {/* Folded Chore Collar Wings */}
            <mesh position={[-0.062, 0.415, 0.056]} rotation={[0.35, -0.35, 0.28]} geometry={Geo.box(0.062, 0.048, 0.02)} material={coatMat} />
            <mesh position={[0.062, 0.415, 0.056]} rotation={[0.35, 0.35, -0.28]} geometry={Geo.box(0.062, 0.048, 0.02)} material={coatMat} />
            {/* Front Patch Pocket */}
            <mesh position={[0.075, 0.24, 0.106]} geometry={Geo.box(0.065, 0.075, 0.016)} material={matStd('#485245', 0.78)} />
            {/* Studio Tote Strap over right shoulder if no backpack */}
            {!hasBackpack && (
              <group>
                <mesh position={[-0.128, 0.24, 0.02]} rotation={[0, 0, -0.08]} geometry={Geo.box(0.026, 0.38, 0.19)} material={innerShirtMat} />
                <mesh position={[-0.175, -0.02, -0.01]} geometry={Geo.box(0.07, 0.25, 0.24)} material={innerShirtMat} />
              </group>
            )}
          </group>
        );

      case 4: // Warm Stone Minimalist Belted Trench + Draped Charcoal Scarf
      default:
        return (
          <group>
            {/* Mid-Length Trench Skirt */}
            <mesh
              ref={coatHemRef}
              position={[0, -0.01, 0]}
              scale={[1.06, 1, 0.73]}
              geometry={geos.trenchHem}
              material={coatDoubleMat}
            />
            {/* Minimalist Waist Belt */}
            <mesh
              position={[0, 0.02, 0]}
              scale={[1.08, 1, 0.74]}
              geometry={Geo.cyl(0.136, 0.136, 0.034, 14)}
              material={matStd('#7f796e', 0.78)}
            />
            {/* Draped Architectural Charcoal Wool Scarf */}
            <mesh
              position={[0, 0.425, 0.005]}
              rotation={[Math.PI / 2 + 0.14, 0, 0]}
              scale={[1.05, 1.0, 1.15]}
              geometry={Geo.torus(0.088, 0.028, 8, 18)}
              material={scarfMat}
            />
            <mesh
              position={[0.048, 0.25, 0.116]}
              rotation={[-0.06, 0, -0.05]}
              geometry={Geo.box(0.062, 0.26, 0.024)}
              material={scarfMat}
            />
          </group>
        );
    }
  };

  // Helper for rendering one fully articulated leg (Hip → Thigh → Knee → Shin → Foot)
  const renderLeg = (
    sideX: number,
    thighRef: React.RefObject<THREE.Group>,
    kneeRef: React.RefObject<THREE.Group>,
    footRef: React.RefObject<THREE.Group>,
  ) => (
    <group ref={thighRef} position={[sideX, 0, 0]}>
      {/* Smooth Hip Joint Cap */}
      <mesh geometry={Geo.sph(0.064, 10, 8)} material={trouserMat} />
      {/* Tapered Sculpted Trouser Thigh (len 0.42) */}
      <mesh
        position={[0, -0.21, 0]}
        scale={[0.96, 1, 1.05]}
        geometry={Geo.cyl(0.067, 0.053, 0.42, 10)}
        material={trouserMat}
      />
      {/* Articulated Knee Group (y = -0.42 -> world 0.46) */}
      <group ref={kneeRef} position={[0, -0.42, 0]}>
        <mesh geometry={Geo.sph(0.051, 8, 8)} material={trouserMat} />
        {/* Tapered Trouser Shin (len 0.385) */}
        <mesh
          position={[0, -0.192, 0]}
          scale={[0.95, 1, 1.04]}
          geometry={Geo.cyl(0.052, 0.041, 0.385, 10)}
          material={trouserMat}
        />
        {/* Crisp Trouser Hem Cuff */}
        <mesh position={[0, -0.37, 0]} geometry={Geo.cyl(0.044, 0.044, 0.024, 10)} material={trouserMat} />
        {/* Articulated Ankle / Sculpted Shoe (y = -0.385 -> world 0.075 -> sole at 0.000) */}
        <group ref={footRef} position={[0, -0.385, 0]}>
          <SculptedShoe upperColor={shoeColor} soleColor={soleColor} />
        </group>
      </group>
    </group>
  );

  // Helper for rendering one fully articulated arm (Shoulder → Upper Arm → Elbow → Forearm → Hand)
  const renderArm = (
    sideX: number,
    shoulderRef: React.RefObject<THREE.Group>,
    elbowRef: React.RefObject<THREE.Group>,
  ) => (
    <group ref={shoulderRef} position={[sideX, 0.355, 0]}>
      {/* Natural Rounded Deltoid Cap */}
      <mesh geometry={Geo.sph(0.055, 10, 8)} material={coatMat} />
      {/* Sculpted Tapered Upper Sleeve (len 0.275) */}
      <mesh position={[0, -0.137, 0]} geometry={Geo.cyl(0.049, 0.041, 0.275, 10)} material={coatMat} />
      {/* Articulated Elbow Group */}
      <group ref={elbowRef} position={[0, -0.275, 0]}>
        <mesh geometry={Geo.sph(0.039, 8, 8)} material={coatMat} />
        {/* Tapered Forearm Sleeve (len 0.22) */}
        <mesh position={[0, -0.11, 0]} geometry={Geo.cyl(0.040, 0.033, 0.22, 10)} material={coatMat} />
        {/* Subtle Sleeve Cuff */}
        <mesh position={[0, -0.215, 0]} geometry={Geo.cyl(0.035, 0.035, 0.02, 10)} material={coatMat} />
        {/* Sculpted Minimalist Maquette Hand */}
        <group position={[0, -0.245, 0.005]}>
          <mesh scale={[0.78, 1.15, 0.94]} geometry={Geo.sph(0.035, 8, 6)} material={skinMat} />
          {/* Subtle Thumb Silhouette */}
          <mesh
            position={[sideX > 0 ? -0.022 : 0.022, 0.004, 0.018]}
            rotation={[0.35, 0, sideX > 0 ? 0.35 : -0.35]}
            geometry={Geo.cap(0.01, 0.024, 3, 6)}
            material={skinMat}
          />
        </group>
      </group>
    </group>
  );

  return (
    <group scale={scale}>
      {/* Grounded Zero-Cost Contact Shadow */}
      {showShadow && (
        <mesh
          position={[0, 0.006, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          geometry={Geo.circle(0.28, 20)}
          material={matContactShadow()}
        />
      )}

      {/* Pelvis Root (y = 0.88 -> exact legs + shoes reach y = 0.000) */}
      <group ref={pelvisRef} position={[0, 0.88, 0]}>
        {/* Sculpted Pelvis & Waistband */}
        <mesh scale={[1.05, 1, 0.72]} geometry={geos.pelvis} material={trouserMat} />
        <mesh
          position={[0, 0.068, 0]}
          scale={[1.06, 1, 0.73]}
          geometry={Geo.cyl(0.135, 0.138, 0.028, 14)}
          material={trimDarkMat}
        />

        {/* Articulated Left (+X) & Right (-X) Legs */}
        {renderLeg(0.084, leftThighRef, leftKneeRef, leftFootRef)}
        {renderLeg(-0.084, rightThighRef, rightKneeRef, rightFootRef)}

        {/* Spine / Upper Torso Group (pivots at waist y = 0.94) */}
        <group ref={spineRef} position={[0, 0.06, 0]}>
          {/* Sculpted Tapered Garment Torso */}
          <mesh scale={[1.06, 1, 0.68]} geometry={geos.torso} material={coatMat} />

          {/* Variant-Specific Tailored Garment Architecture */}
          {renderGarmentDetails()}

          {/* Optional Rounded Studio Daypack */}
          {hasBackpack && (
            <SculptedDaypack color={variantIdx === 0 ? '#3a3d42' : '#1d1f24'} />
          )}

          {/* Articulated Left (+X) & Right (-X) Arms */}
          {renderArm(0.192, leftShoulderRef, leftElbowRef)}
          {renderArm(-0.192, rightShoulderRef, rightElbowRef)}

          {/* Smooth Sculpted Neck */}
          <mesh position={[0, 0.465, 0.004]} geometry={Geo.cyl(0.043, 0.050, 0.095, 12)} material={skinMat} />

          {/* Articulated Head Pivot (world y ≈ 1.45, head center 1.58, crown 1.71 m) */}
          <group ref={headRef} position={[0, 0.51, 0.005]}>
            <group position={[0, 0.13, 0]}>
              <SculptedHead
                skinColor={skinColor}
                hairColor={hairColor}
                hairStyle={hairStyle}
                glasses={hasGlasses}
              />
            </group>
          </group>

          {/* Non-Compliant Phone-Staring Sleek Illuminated Smartphone */}
          {staringPhone && (
            <group ref={phoneGroupRef} position={[0, 0.2, 0.305]} rotation={[0.62, 0, 0]}>
              {/* Matte Aluminum Phone Chassis */}
              <mesh geometry={Geo.box(0.076, 0.146, 0.009)} material={matStd('#18191c', 0.3, { metalness: 0.6 })} />
              {/* Softly Lit Screen Facing the Rider (-Z local face) */}
              <mesh
                position={[0, 0, -0.0055]}
                rotation={[0, Math.PI, 0]}
                geometry={Geo.plane(0.068, 0.134)}
                material={matBasic('#cbe6ff')}
              />
              {/* Subtle Stylized Feed Bars on Screen */}
              <mesh
                position={[0, 0.025, -0.006]}
                rotation={[0, Math.PI, 0]}
                geometry={Geo.plane(0.052, 0.036)}
                material={matBasic('#94c2ee')}
              />
              <mesh
                position={[0, -0.025, -0.006]}
                rotation={[0, Math.PI, 0]}
                geometry={Geo.plane(0.052, 0.014)}
                material={matBasic('#7ca8d6')}
              />
            </group>
          )}
        </group>
      </group>
    </group>
  );
};

/**
 * Stylized Neo-Brutalist architectural commuter figurine wrapped in ModelSlot.
 * Museum-grade industrial-design maquette with sculpted proportions, tailored
 * garment silhouettes, sculpted hair, grounded shoes, articulated joints, and
 * organic walking, breathing, glancing, and phone-staring animations.
 */
export const CommuterAvatar: React.FC<CommuterAvatarProps> = (props) => {
  return <ModelSlot slot="commuter" fallback={<CommuterFigure {...props} />} />;
};
