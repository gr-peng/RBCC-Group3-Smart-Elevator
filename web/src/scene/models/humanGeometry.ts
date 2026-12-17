import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Shared Mid-Poly Human Anatomy, Face & Volumetric Hair Geometry Builder.
 * Every BufferGeometry is procedurally lofted or sculpted once at module scope,
 * normalized, merged cleanly into minimum draw-call meshes, and cached globally.
 */

const geoCache = new Map<string, THREE.BufferGeometry>();

function cached(key: string, factory: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) {
    g = factory();
    geoCache.set(key, g);
  }
  return g;
}

/** Converts any BufferGeometry into non-indexed form while PRESERVING smooth indexed vertex normals! */
function prepForMerge(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  // Compute smooth normals BEFORE un-indexing (calling computeVertexNormals after toNonIndexed flattens shading!)
  raw.computeVertexNormals();
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== 'position' && attr !== 'normal') {
      g.deleteAttribute(attr);
    }
  }
  raw.dispose();
  return g;
}

function mergeNormalized(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepped = parts.map((p) => prepForMerge(p));
  const merged = mergeGeometries(prepped, false);
  prepped.forEach((p) => p.dispose());
  if (!merged) {
    return new THREE.BoxGeometry(0.05, 0.05, 0.05);
  }
  merged.computeBoundingSphere();
  return merged;
}

export interface LoftRing {
  y: number;
  rx: number;
  rz: number;
  zOff?: number;
  xOff?: number;
  /** Subtle anatomical chest/back shaping factor (>0 adds front chest curve, <0 adds shoulder blade depth) */
  chestPinch?: number;
}

/**
 * Smooth parametric cross-section loft builder (supports elliptical cross sections,
 * spinal S-curve offsets, and anatomical chest/shoulder tapering).
 */
export function createLoftGeometry(
  rings: LoftRing[],
  radialSegs = 20,
  capBottom = true,
  capTop = true,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const stride = radialSegs + 1;

  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    const zOff = ring.zOff ?? 0;
    const xOff = ring.xOff ?? 0;
    const pinch = ring.chestPinch ?? 0;
    for (let s = 0; s <= radialSegs; s++) {
      const theta = (s / radialSegs) * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      let px = xOff + cosT * ring.rx;
      let pz = zOff + sinT * ring.rz;

      // Subtle sternum/scapula anatomical shaping along center front/back
      if (pinch !== 0) {
        const frontFactor = Math.max(0, sinT);
        const centerGroove = Math.exp(-cosT * cosT * 10);
        pz += frontFactor * pinch * (1 - centerGroove * 0.45) * 0.014;
      }

      positions.push(px, ring.y, pz);
    }
  }

  for (let r = 0; r < rings.length - 1; r++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = r * stride + s;
      const b = a + stride;
      const c = a + stride + 1;
      const d = a + 1;
      // Outward CCW winding: (a->b) x (a->d) points radially outward
      indices.push(a, b, d);
      indices.push(d, b, c);
    }
  }

  if (capBottom && rings.length > 0) {
    const bot = rings[0];
    const centerIdx = positions.length / 3;
    positions.push(bot.xOff ?? 0, bot.y, bot.zOff ?? 0);
    for (let s = 0; s < radialSegs; s++) {
      indices.push(centerIdx, s + 1, s);
    }
  }

  if (capTop && rings.length > 0) {
    const top = rings[rings.length - 1];
    const base = (rings.length - 1) * stride;
    const centerIdx = positions.length / 3;
    positions.push(top.xOff ?? 0, top.y, top.zOff ?? 0);
    for (let s = 0; s < radialSegs; s++) {
      indices.push(centerIdx, base + s, base + s + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function makeTubeLock(
  pts: ReadonlyArray<readonly [number, number, number]>,
  radii: ReadonlyArray<number>,
  tubularSegs = 12,
  radialSegs = 7,
  flatScaleX = 1.15,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const tube = new THREE.TubeGeometry(curve, tubularSegs, 1.0, radialSegs, false);

  // Taper radius smoothly along the strand length using u (vertex index along tubular segments)
  const pos = tube.attributes.position as THREE.BufferAttribute;
  const ringVerts = radialSegs + 1;
  const frames = curve.computeFrenetFrames(tubularSegs, false);

  for (let i = 0; i <= tubularSegs; i++) {
    const u = i / tubularSegs;
    const center = curve.getPointAt(u);
    // Interpolate radius across provided keyframes
    const fIdx = u * (radii.length - 1);
    const i0 = Math.floor(fIdx);
    const i1 = Math.min(radii.length - 1, i0 + 1);
    const frac = fIdx - i0;
    const rad = radii[i0] * (1 - frac) + radii[i1] * frac;
    const n = frames.normals[i];
    const b = frames.binormals[i];

    for (let j = 0; j < ringVerts; j++) {
      const idx = i * ringVerts + j;
      const vx = pos.getX(idx) - center.x;
      const vy = pos.getY(idx) - center.y;
      const vz = pos.getZ(idx) - center.z;
      const dn = vx * n.x + vy * n.y + vz * n.z;
      const db = vx * b.x + vy * b.y + vz * b.z;
      const nx = center.x + (dn * n.x * flatScaleX + db * b.x) * rad;
      const ny = center.y + (dn * n.y * flatScaleX + db * b.y) * rad;
      const nz = center.z + (dn * n.z * flatScaleX + db * b.z) * rad;
      pos.setXYZ(idx, nx, ny, nz);
    }
  }
  // Subtle natural neck seam fix inside TubeGeometry lock
  tube.computeVertexNormals();
  return tube;
}

/* ============================================================================
 * 1. Mid-Poly Anatomical Body Geometries (Gapless & Proportionally Natural)
 * ============================================================================ */

export function getHumanGeos() {
  return {
    torsoMale: cached('human_torso_male_v2', () =>
      createLoftGeometry(
        [
          { y: -0.06, rx: 0.144, rz: 0.104, zOff: -0.002 },
          { y: 0.01, rx: 0.136, rz: 0.098, zOff: 0.0 },
          { y: 0.09, rx: 0.133, rz: 0.096, zOff: 0.004 },
          { y: 0.18, rx: 0.148, rz: 0.106, zOff: 0.007, chestPinch: 0.35 },
          { y: 0.27, rx: 0.168, rz: 0.114, zOff: 0.009, chestPinch: 0.7 },
          { y: 0.345, rx: 0.186, rz: 0.108, zOff: 0.005, chestPinch: 0.45 },
          // Broad natural deltoid/shoulder yoke overlapping arm top at ±0.168 cleanly!
          { y: 0.382, rx: 0.194, rz: 0.098, zOff: 0.002 },
          { y: 0.415, rx: 0.142, rz: 0.082, zOff: 0.002 },
          { y: 0.442, rx: 0.072, rz: 0.064, zOff: 0.003 },
        ],
        22,
      ),
    ),

    torsoFemale: cached('human_torso_female_v2', () =>
      createLoftGeometry(
        [
          { y: -0.06, rx: 0.146, rz: 0.106, zOff: -0.004 },
          { y: 0.01, rx: 0.132, rz: 0.096, zOff: 0.0 },
          { y: 0.095, rx: 0.116, rz: 0.088, zOff: 0.005 },
          { y: 0.19, rx: 0.136, rz: 0.102, zOff: 0.01, chestPinch: 0.55 },
          { y: 0.27, rx: 0.151, rz: 0.112, zOff: 0.012, chestPinch: 0.9 },
          { y: 0.345, rx: 0.164, rz: 0.100, zOff: 0.005, chestPinch: 0.4 },
          { y: 0.380, rx: 0.174, rz: 0.092, zOff: 0.002 },
          { y: 0.415, rx: 0.125, rz: 0.076, zOff: 0.002 },
          { y: 0.442, rx: 0.065, rz: 0.058, zOff: 0.003 },
        ],
        22,
      ),
    ),

    pelvis: cached('human_pelvis_v2', () =>
      createLoftGeometry(
        [
          { y: -0.085, rx: 0.125, rz: 0.095, zOff: -0.006 },
          { y: -0.04, rx: 0.148, rz: 0.108, zOff: -0.006 },
          { y: 0.015, rx: 0.154, rz: 0.109, zOff: -0.003 },
          { y: 0.065, rx: 0.146, rz: 0.103, zOff: 0.0 },
          { y: 0.105, rx: 0.138, rz: 0.098, zOff: 0.002 },
        ],
        20,
      ),
    ),

    // Continuous anatomical neck tucked cleanly inside skull core (zero chin protrusion even at +25deg pitch!)
    neck: cached('human_neck_v2', () =>
      createLoftGeometry(
        [
          { y: 0.395, rx: 0.068, rz: 0.062, zOff: 0.002 },
          { y: 0.44, rx: 0.052, rz: 0.050, zOff: 0.002 },
          { y: 0.49, rx: 0.046, rz: 0.047, zOff: 0.002 },
          { y: 0.54, rx: 0.044, rz: 0.044, zOff: 0.000 },
          { y: 0.58, rx: 0.040, rz: 0.040, zOff: -0.004 },
        ],
        16,
      ),
    ),

    // Sculpted sleeve upper arm with natural rounded deltoid tucked inside torso shoulder
    upperArm: cached('human_upper_arm_v2', () =>
      createLoftGeometry(
        [
          { y: -0.282, rx: 0.040, rz: 0.042 },
          { y: -0.22, rx: 0.043, rz: 0.045 },
          { y: -0.13, rx: 0.049, rz: 0.051, zOff: 0.002 },
          { y: -0.04, rx: 0.054, rz: 0.054 },
          { y: 0.015, rx: 0.056, rz: 0.053 },
          { y: 0.042, rx: 0.042, rz: 0.040 },
          { y: 0.054, rx: 0.018, rz: 0.018 },
        ],
        14,
      ),
    ),

    // Contoured forearm overlapping elbow cleanly and tapering to wrist cuff
    forearm: cached('human_forearm_v2', () =>
      createLoftGeometry(
        [
          { y: -0.222, rx: 0.030, rz: 0.025 },
          { y: -0.16, rx: 0.034, rz: 0.030 },
          { y: -0.08, rx: 0.041, rz: 0.038 },
          { y: -0.015, rx: 0.042, rz: 0.041 },
          { y: 0.018, rx: 0.036, rz: 0.035 },
          { y: 0.032, rx: 0.018, rz: 0.018 },
        ],
        14,
      ),
    ),

    // Mid-poly sculpted relaxed human hand (palm + slightly curled fingers + thumb)
    handLeft: cached('human_hand_L_v2', () => buildHandGeo(1)),
    handRight: cached('human_hand_R_v2', () => buildHandGeo(-1)),

    // Contoured trouser thigh starting smoothly inside hip socket
    thigh: cached('human_thigh_v2', () =>
      createLoftGeometry(
        [
          { y: -0.435, rx: 0.049, rz: 0.051 },
          { y: -0.37, rx: 0.054, rz: 0.057, zOff: 0.002 },
          { y: -0.24, rx: 0.064, rz: 0.067, zOff: 0.004 },
          { y: -0.10, rx: 0.072, rz: 0.075, zOff: 0.002 },
          { y: 0.01, rx: 0.070, rz: 0.073 },
          { y: 0.055, rx: 0.052, rz: 0.054 },
        ],
        16,
      ),
    ),

    // Contoured shin with natural calf swell & crisp ankle cuff
    shin: cached('human_shin_v2', () =>
      createLoftGeometry(
        [
          { y: -0.39, rx: 0.041, rz: 0.042 },
          { y: -0.35, rx: 0.040, rz: 0.041 },
          { y: -0.24, rx: 0.046, rz: 0.051, zOff: -0.004 },
          { y: -0.12, rx: 0.052, rz: 0.058, zOff: -0.006 },
          { y: -0.02, rx: 0.050, rz: 0.052, zOff: 0.0 },
          { y: 0.022, rx: 0.044, rz: 0.045 },
        ],
        16,
      ),
    ),

    coatSkirt: cached('human_coat_skirt_v2', () =>
      createLoftGeometry(
        [
          { y: -0.34, rx: 0.194, rz: 0.136, zOff: -0.004 },
          { y: -0.20, rx: 0.178, rz: 0.126, zOff: -0.003 },
          { y: -0.07, rx: 0.162, rz: 0.115, zOff: -0.002 },
          { y: 0.04, rx: 0.146, rz: 0.105, zOff: 0.0 },
        ],
        22,
        false,
        false,
      ),
    ),

    trenchSkirt: cached('human_trench_skirt_v2', () =>
      createLoftGeometry(
        [
          { y: -0.25, rx: 0.184, rz: 0.129, zOff: -0.003 },
          { y: -0.12, rx: 0.168, rz: 0.118, zOff: -0.002 },
          { y: 0.03, rx: 0.146, rz: 0.104, zOff: 0.0 },
        ],
        22,
        false,
        false,
      ),
    ),

    // Organic knitted wool scarf wrapped cleanly around collar with natural front drape
    curvedScarf: cached('human_curved_scarf_v2', () => {
      const collar = makeTubeLock(
        [
          [-0.088, 0.395, 0.035],
          [-0.095, 0.422, -0.035],
          [0.0, 0.436, -0.075],
          [0.095, 0.422, -0.035],
          [0.086, 0.395, 0.045],
          [0.02, 0.382, 0.092],
          [-0.045, 0.386, 0.084],
          [-0.088, 0.395, 0.035],
        ],
        [0.027, 0.028, 0.030, 0.028, 0.027, 0.029, 0.028, 0.027],
        26,
        8,
        1.1,
      );
      const tail1 = makeTubeLock(
        [
          [0.032, 0.382, 0.092],
          [0.046, 0.295, 0.122],
          [0.048, 0.185, 0.120],
          [0.044, 0.115, 0.115],
        ],
        [0.026, 0.029, 0.028, 0.024],
        10,
        7,
        1.35,
      );
      const tail2 = makeTubeLock(
        [
          [-0.034, 0.382, 0.088],
          [-0.048, 0.305, 0.118],
          [-0.052, 0.225, 0.116],
        ],
        [0.025, 0.027, 0.023],
        8,
        7,
        1.35,
      );
      return mergeNormalized([collar, tail1, tail2]);
    }),

    // Contoured sneaker/shoe sole (bottom cleanly at y = -0.075)
    shoeSole: cached('human_shoe_sole_v2', () =>
      createLoftGeometry(
        [
          { y: -0.075, rx: 0.042, rz: 0.105, zOff: 0.036 },
          { y: -0.057, rx: 0.043, rz: 0.107, zOff: 0.036 },
        ],
        16,
      ),
    ),

    // Sculpted sneaker/shoe upper bridging sole up around ankle
    shoeUpper: cached('human_shoe_upper_v2', () =>
      createLoftGeometry(
        [
          { y: -0.058, rx: 0.041, rz: 0.104, zOff: 0.036 },
          { y: -0.036, rx: 0.039, rz: 0.094, zOff: 0.032 },
          { y: -0.014, rx: 0.037, rz: 0.062, zOff: 0.012 },
          { y: 0.004, rx: 0.036, rz: 0.042, zOff: 0.002 },
        ],
        16,
      ),
    ),
  };
}

function buildHandGeo(sideSign: 1 | -1): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Sculpted tapered palm
  const palm = createLoftGeometry(
    [
      { y: -0.055, rx: 0.029, rz: 0.014, zOff: 0.003 },
      { y: -0.025, rx: 0.031, rz: 0.016, zOff: 0.002 },
      { y: 0.0, rx: 0.026, rz: 0.018 },
    ],
    10,
  );
  parts.push(palm);

  // 4 Gently curled fingers merged smoothly (from index across to pinky)
  const fingerOffsets = [
    { x: sideSign * -0.018, yBase: -0.053, len: 0.044, r: 0.0072 },
    { x: sideSign * -0.006, yBase: -0.054, len: 0.049, r: 0.0074 },
    { x: sideSign * 0.006, yBase: -0.053, len: 0.045, r: 0.0070 },
    { x: sideSign * 0.018, yBase: -0.050, len: 0.037, r: 0.0064 },
  ];
  for (const f of fingerOffsets) {
    parts.push(
      makeTubeLock(
        [
          [f.x, f.yBase + 0.004, 0.003],
          [f.x, f.yBase - f.len * 0.52, -sideSign * 0.002 + 0.008],
          [f.x, f.yBase - f.len, -sideSign * 0.003 + 0.003],
        ],
        [f.r, f.r * 0.92, f.r * 0.72],
        4,
        6,
        1.0,
      ),
    );
  }

  // Relaxed opposing thumb pointing slightly inward (+Z)
  parts.push(
    makeTubeLock(
      [
        [sideSign * -0.022, -0.012, 0.008],
        [sideSign * -0.026, -0.030, 0.022],
        [sideSign * -0.020, -0.046, 0.028],
      ],
      [0.009, 0.0082, 0.0068],
      4,
      6,
      1.0,
    ),
  );

  return mergeNormalized(parts);
}

/* ============================================================================
 * 2. Smooth Mid-Poly Anatomical Sculpted Human Head (With Nose, Orbit & Jaw)
 * ============================================================================ */

export function getHeadGeo(): THREE.BufferGeometry {
  return cached('human_head_sculpted_v2', () => {
    const base = new THREE.SphereGeometry(1, 32, 24);
    const pos = base.attributes.position as THREE.BufferAttribute;

    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);

      // Base anatomical head envelope (~18.4 cm wide, 22.8 cm tall, 20.8 cm deep)
      let px = x * 0.091;
      let py = y * 0.114;
      let pz = z * 0.103;

      // Slight occiput fullness at back of skull
      if (z < 0 && y > -0.25) {
        pz -= Math.exp(-y * y * 4) * (-z) * 0.012;
      }

      // Smooth jaw taper (continuous C1 cubic blend below y = 0.05 — zero cheek crease!)
      if (y < 0.05) {
        const t = Math.min(1, (0.05 - y) / 1.05);
        const smoothT = t * t * (3 - 2 * t);
        px *= 1 - smoothT * 0.36;
        if (z > 0) {
          pz *= 1 - smoothT * 0.16;
          pz += Math.exp(-x * x * 7) * Math.sin(smoothT * Math.PI * 0.72) * 0.011;
        } else {
          pz *= 1 - smoothT * 0.30;
        }
      }

      // Gentle temple concavity on upper sides
      if (y > 0.0 && y < 0.5 && Math.abs(x) > 0.65 && z > 0) {
        px *= 0.97;
      }

      // Soft brow ridge
      if (z > 0.35 && y > 0.05 && y < 0.38) {
        const browMask = Math.exp(-Math.pow((y - 0.19) * 6, 2)) * Math.exp(-x * x * 2.5);
        pz += browMask * 0.006;
      }

      // Subtle orbital hollows
      if (z > 0.45 && y > -0.10 && y < 0.18) {
        const lx = Math.abs(x) - 0.35;
        const ly = y - 0.04;
        const orbit = Math.exp(-(lx * lx * 22 + ly * ly * 44));
        pz -= orbit * 0.006;
      }

      // Gentle sculpted nose bridge & soft nasal tip (smooth profile -> zero harsh shadow!)
      if (z > 0.55 && y > -0.34 && y < 0.20) {
        const nxMask = Math.exp(-x * x * 36);
        const tNose = Math.max(0, Math.min(1, (0.20 - y) / 0.54));
        const bridge = Math.sin(tNose * Math.PI);
        const tipBulb = Math.exp(-Math.pow((y + 0.17) * 8.5, 2));
        pz += nxMask * (bridge * 0.009 + tipBulb * 0.008);
        py -= nxMask * tipBulb * 0.0025;
      }

      // Subtle cheekbones
      if (z > 0.25 && y > -0.30 && y < 0.02) {
        const cx = Math.abs(x) - 0.52;
        const cy = y + 0.13;
        const cheek = Math.exp(-(cx * cx * 10 + cy * cy * 20));
        pz += cheek * 0.005;
        px += Math.sign(x) * cheek * 0.003;
      }

      // Subtle lip mound
      if (z > 0.5 && y > -0.58 && y < -0.28) {
        const mx = Math.exp(-x * x * 18);
        const lipBump = Math.exp(-Math.pow((y + 0.42) * 11, 2));
        pz += mx * lipBump * 0.004;
      }

      pos.setXYZ(i, px, py, pz);
    }

    // Add sculpted outer ears cleanly merged into head mesh
    const leftEar = new THREE.SphereGeometry(0.021, 10, 8);
    leftEar.scale(0.42, 0.96, 0.68);
    leftEar.rotateY(0.18);
    leftEar.translate(-0.088, -0.006, -0.008);

    const rightEar = new THREE.SphereGeometry(0.021, 10, 8);
    rightEar.scale(0.42, 0.96, 0.68);
    rightEar.rotateY(-0.18);
    rightEar.translate(0.088, -0.006, -0.008);

    return mergeNormalized([base, leftEar, rightEar]);
  });
}

/* ============================================================================
 * 3. Lush Volumetric Mid-Poly Hairstyles (Zero Skull Clipping, Single Mesh)
 * ============================================================================ */

export type RealisticHairStyle =
  | 'textured_quiff'
  | 'layered_bob'
  | 'shoulder_waves'
  | 'high_bun'
  | 'curly_crop'
  | 'side_part'
  | 'silver_coiffure';

/** Creates a smooth full-coverage inner hair cap so scalp NEVER pokes through strands. */
function makeScalpCap(scaleX = 1.0, scaleY = 1.0, scaleZ = 1.0, backDrop = 0.0): THREE.BufferGeometry {
  const cap = new THREE.SphereGeometry(1, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.62);
  const pos = cap.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    let px = x * 0.099 * scaleX;
    let py = y * 0.122 * scaleY + 0.008;
    let pz = z * 0.111 * scaleZ - 0.004;

    if (z > 0.12 && y < 0.58) {
      py += (z - 0.12) * 0.052;
    }
    if (z < -0.15 && y < 0.25) {
      py -= backDrop * Math.max(0, 0.25 - y);
    }
    pos.setXYZ(i, px, py, pz);
  }
  cap.computeVertexNormals();
  return cap;
}

export function getHairGeo(style: RealisticHairStyle): THREE.BufferGeometry {
  return cached(`human_hair_v2_${style}`, () => {
    const parts: THREE.BufferGeometry[] = [];

    switch (style) {
      case 'textured_quiff': {
        parts.push(makeScalpCap(1.0, 1.01, 1.0, 0.02));
        // Swept layered top volume strands
        const xOffsets = [-0.068, -0.044, -0.020, 0.004, 0.028, 0.052, 0.072];
        for (const xo of xOffsets) {
          const edgeFade = 1 - Math.min(0.45, Math.abs(xo) * 4.2);
          parts.push(
            makeTubeLock(
              [
                [xo * 0.85, 0.074, -0.088],
                [xo * 0.92, 0.132 * edgeFade + 0.022, -0.012],
                [xo, 0.136 * edgeFade + 0.022, 0.054],
                [xo * 1.02, 0.104 * edgeFade + 0.026, 0.088],
              ],
              [0.022, 0.029 * edgeFade + 0.008, 0.026 * edgeFade + 0.006, 0.014],
              10,
              7,
              1.4,
            ),
          );
        }
        // Tapered temple locks & sideburns
        for (const sx of [-1, 1]) {
          parts.push(
            makeTubeLock(
              [
                [sx * 0.084, 0.075, 0.015],
                [sx * 0.093, 0.032, 0.028],
                [sx * 0.088, -0.016, 0.026],
              ],
              [0.018, 0.015, 0.008],
              6,
              6,
              0.9,
            ),
          );
          parts.push(
            makeTubeLock(
              [
                [sx * 0.055, 0.048, -0.085],
                [sx * 0.052, -0.012, -0.092],
                [sx * 0.044, -0.058, -0.075],
              ],
              [0.022, 0.020, 0.012],
              6,
              6,
              1.3,
            ),
          );
        }
        break;
      }

      case 'layered_bob': {
        parts.push(makeScalpCap(1.03, 1.02, 1.02, 0.04));
        // Flowing cheek-framing & back curved bob locks radially around crown
        const angles = [-2.6, -2.15, -1.7, -1.25, -0.8, 0.8, 1.25, 1.7, 2.15, 2.6, 3.05, -3.05];
        for (const ang of angles) {
          const sx = Math.sin(ang);
          const sz = Math.cos(ang);
          const isFront = sz > 0;
          const lenEnd = isFront ? -0.068 : -0.092;
          parts.push(
            makeTubeLock(
              [
                [sx * 0.042, 0.118, sz * 0.042 - 0.006],
                [sx * 0.104, 0.068, sz * 0.108 - 0.008],
                [sx * 0.112, -0.005, sz * 0.114 - 0.010],
                [sx * 0.102, lenEnd, sz * 0.102 - 0.012],
              ],
              [0.025, 0.029, 0.028, 0.017],
              10,
              7,
              1.35,
            ),
          );
        }
        // Soft side-swept bangs framing forehead
        for (let i = 0; i < 4; i++) {
          const t = i / 3;
          parts.push(
            makeTubeLock(
              [
                [-0.025 + t * 0.02, 0.112, 0.055],
                [0.025 + t * 0.024, 0.088, 0.094],
                [0.065 + t * 0.014, 0.044, 0.086],
              ],
              [0.020, 0.021, 0.012],
              7,
              6,
              1.3,
            ),
          );
        }
        break;
      }

      case 'shoulder_waves': {
        parts.push(makeScalpCap(1.03, 1.02, 1.03, 0.05));
        // Lush cascading waves falling past jaw onto collarbones & upper back
        const angles = [-2.8, -2.35, -1.9, -1.45, -1.05, 1.05, 1.45, 1.9, 2.35, 2.8, 3.14];
        for (let i = 0; i < angles.length; i++) {
          const ang = angles[i];
          const sx = Math.sin(ang);
          const sz = Math.cos(ang);
          const wave = (i % 2 === 0 ? 1 : -1) * 0.012;
          parts.push(
            makeTubeLock(
              [
                [sx * 0.038, 0.120, sz * 0.04 - 0.008],
                [sx * 0.106, 0.062, sz * 0.108 - 0.012],
                [sx * (0.114 + wave), -0.045, sz * 0.114 - 0.022],
                [sx * (0.120 - wave), -0.145, sz * 0.118 - 0.024],
                [sx * 0.112, -0.205, sz * 0.105 - 0.020],
              ],
              [0.024, 0.030, 0.028, 0.024, 0.014],
              12,
              7,
              1.3,
            ),
          );
        }
        // Soft parted curtain bangs & top crown waves on both temples
        for (const sx of [-1, 1]) {
          parts.push(
            makeTubeLock(
              [
                [sx * 0.012, 0.125, -0.02],
                [sx * 0.020, 0.126, 0.035],
                [sx * 0.064, 0.088, 0.082],
                [sx * 0.094, 0.015, 0.066],
                [sx * 0.098, -0.065, 0.045],
              ],
              [0.022, 0.024, 0.022, 0.018, 0.012],
              9,
              6,
              1.35,
            ),
          );
        }
        break;
      }

      case 'high_bun': {
        parts.push(makeScalpCap(1.01, 1.0, 1.01, 0.03));
        // Swept-up hair strands pulling smoothly toward high back chignon bun
        for (const ang of [-2.4, -1.6, -0.9, 0.0, 0.9, 1.6, 2.4, 3.14]) {
          const sx = Math.sin(ang);
          const sz = Math.cos(ang);
          parts.push(
            makeTubeLock(
              [
                [sx * 0.086, 0.028, sz * 0.092 - 0.006],
                [sx * 0.072, 0.085, sz * 0.068 - 0.028],
                [sx * 0.020, 0.082, -0.092],
              ],
              [0.018, 0.021, 0.018],
              7,
              6,
              1.25,
            ),
          );
        }
        // Sculpted full spiral bun at upper-back crown
        const bun = new THREE.SphereGeometry(0.056, 14, 12);
        bun.scale(1.06, 0.95, 0.94);
        bun.translate(0, 0.080, -0.114);
        parts.push(bun);

        const wrap1 = new THREE.TorusGeometry(0.044, 0.015, 8, 16);
        wrap1.rotateX(0.55);
        wrap1.translate(0, 0.076, -0.105);
        parts.push(wrap1);

        // Soft temple tendrils framing cheekbones
        for (const sx of [-1, 1]) {
          parts.push(
            makeTubeLock(
              [
                [sx * 0.076, 0.052, 0.056],
                [sx * 0.088, 0.005, 0.052],
                [sx * 0.078, -0.042, 0.044],
              ],
              [0.012, 0.009, 0.005],
              6,
              6,
              1.0,
            ),
          );
        }
        break;
      }

      case 'curly_crop': {
        parts.push(makeScalpCap(1.02, 1.02, 1.02, 0.02));
        // Deterministic rich organic curls crowning top & upper sides
        const curlCenters: ReadonlyArray<readonly [number, number, number, number]> = [
          [0.0, 0.125, 0.02, 0.036],
          [-0.045, 0.116, 0.035, 0.034],
          [0.045, 0.116, 0.035, 0.034],
          [-0.024, 0.115, 0.072, 0.032],
          [0.024, 0.115, 0.072, 0.032],
          [-0.072, 0.090, 0.015, 0.032],
          [0.072, 0.090, 0.015, 0.032],
          [-0.052, 0.105, -0.035, 0.035],
          [0.052, 0.105, -0.035, 0.035],
          [0.0, 0.116, -0.048, 0.036],
          [-0.082, 0.055, -0.025, 0.030],
          [0.082, 0.055, -0.025, 0.030],
          [0.0, 0.075, -0.088, 0.033],
          [-0.050, 0.062, -0.078, 0.030],
          [0.050, 0.062, -0.078, 0.030],
          [0.0, 0.022, -0.096, 0.030],
          [-0.048, 0.015, -0.086, 0.026],
          [0.048, 0.015, -0.086, 0.026],
        ];
        for (const [cx, cy, cz, cr] of curlCenters) {
          const puff = new THREE.SphereGeometry(cr, 9, 8);
          puff.scale(1.06, 0.88, 1.04);
          puff.translate(cx, cy, cz);
          parts.push(puff);
        }
        break;
      }

      case 'side_part': {
        parts.push(makeScalpCap(1.01, 1.01, 1.01, 0.025));
        // Classic sweeping diagonal executive part
        for (let i = 0; i < 6; i++) {
          const t = i / 5;
          const zStart = -0.06 + t * 0.13;
          parts.push(
            makeTubeLock(
              [
                [-0.058, 0.095 - t * 0.006, zStart],
                [0.008, 0.128 - t * 0.003, zStart + 0.014],
                [0.074, 0.098 - t * 0.008, zStart + 0.008],
                [0.092, 0.054, zStart - 0.010],
              ],
              [0.018, 0.023, 0.021, 0.012],
              9,
              6,
              1.35,
            ),
          );
        }
        // Clean nape volume
        for (const sx of [-0.04, 0, 0.04]) {
          parts.push(
            makeTubeLock(
              [
                [sx, 0.05, -0.088],
                [sx * 0.9, -0.015, -0.094],
                [sx * 0.8, -0.062, -0.072],
              ],
              [0.022, 0.019, 0.011],
              6,
              6,
              1.3,
            ),
          );
        }
        break;
      }

      case 'silver_coiffure':
      default: {
        parts.push(makeScalpCap(1.02, 1.01, 1.02, 0.035));
        // Soft sculpted silver waves swept gently back with side temple fullness
        for (const xo of [-0.056, -0.028, 0.0, 0.028, 0.056]) {
          parts.push(
            makeTubeLock(
              [
                [xo * 0.9, 0.076, 0.082],
                [xo * 0.95, 0.122, 0.025],
                [xo, 0.105, -0.055],
                [xo * 0.85, 0.035, -0.098],
              ],
              [0.021, 0.027, 0.026, 0.018],
              10,
              7,
              1.35,
            ),
          );
        }
        for (const sx of [-1, 1]) {
          parts.push(
            makeTubeLock(
              [
                [sx * 0.078, 0.068, 0.044],
                [sx * 0.096, 0.022, 0.008],
                [sx * 0.092, -0.035, -0.045],
                [sx * 0.062, -0.068, -0.080],
              ],
              [0.022, 0.026, 0.024, 0.015],
              8,
              6,
              1.2,
            ),
          );
        }
        break;
      }
    }

    return mergeNormalized(parts);
  });
}
