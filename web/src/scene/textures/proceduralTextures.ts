import * as THREE from 'three';
import type { HallRequestType, LobbyStatus } from '../../types/contract';

const textureCache = new Map<string, THREE.CanvasTexture>();

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

/** Creates a downscaled backing canvas while keeping logical drawing coordinates crisp. */
function createScaledCanvas(
  logicalW: number,
  logicalH: number,
  scale = 0.5,
): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(64, Math.round(logicalW * scale));
  canvas.height = Math.max(64, Math.round(logicalH * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  return [canvas, ctx];
}

/** Deterministic fast PRNG so procedural architectural surfaces never flicker or vary across reloads */
function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  options?: {
    repeat?: [number, number];
    anisotropy?: number;
    srgb?: boolean;
  },
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  if (options?.repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(options.repeat[0], options.repeat[1]);
  }
  if (options?.srgb !== false) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = options?.anisotropy ?? 2;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Refined architectural satin brushed steel with hairline horizontal grain
 * and subtle precision clad-panel seam bevel lines.
 */
export function getBrushedSteelTexture(): THREE.CanvasTexture {
  const key = 'brushed_steel_v2';
  if (textureCache.has(key)) return textureCache.get(key)!;
  const size = 512;
  const [canvas, ctx] = createScaledCanvas(size, size, 0.5);
  const rand = createSeededRandom(40219);

  // Base satin stainless tonal gradient
  const baseGrad = ctx.createLinearGradient(0, 0, 0, size);
  baseGrad.addColorStop(0, '#cfd4d8');
  baseGrad.addColorStop(0.5, '#c4c9ce');
  baseGrad.addColorStop(1, '#bcc2c7');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle horizontal anisotropic brushed grain bands
  for (let y = 0; y < size; y += 1) {
    const wave = Math.sin(y * 0.21) * 4 + Math.sin(y * 0.73) * 2.5;
    const jitter = (rand() - 0.5) * 11;
    const v = Math.max(168, Math.min(228, Math.round(198 + wave + jitter)));
    ctx.fillStyle = `rgba(${v}, ${v + 2}, ${v + 5}, 0.58)`;
    ctx.fillRect(0, y, size, 1);
  }

  // Fine hairline scratch micro-streaks for genuine metallic satin sheen
  for (let i = 0; i < 650; i++) {
    const y = rand() * size;
    const x = rand() * size;
    const len = 40 + rand() * 190;
    const bright = rand() > 0.48;
    ctx.fillStyle = bright
      ? `rgba(255, 255, 255, ${0.06 + rand() * 0.12})`
      : `rgba(72, 78, 86, ${0.05 + rand() * 0.09})`;
    ctx.fillRect(x, y, len, 1);
    if (x + len > size) {
      ctx.fillRect(0, y, x + len - size, 1);
    }
  }

  // Subtle architectural vertical panel seam bevels (Swiss clad-panel rhythm)
  const seamXs = [1, 256];
  for (const sx of seamXs) {
    ctx.fillStyle = 'rgba(20, 22, 26, 0.22)';
    ctx.fillRect(sx, 0, 1.5, size);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.fillRect(sx + 1.5, 0, 1.5, size);
  }
  // Delicate horizontal panel shadow joint
  ctx.fillStyle = 'rgba(20, 22, 26, 0.12)';
  ctx.fillRect(0, 256, size, 1);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.fillRect(0, 257, size, 1);

  const tex = finalizeTexture(canvas, { repeat: [2, 1.5], anisotropy: 2 });
  textureCache.set(key, tex);
  return tex;
}

/**
 * Warm #F2F1EC Neo-Brutalist Swiss architectural board-formed concrete / terrazzo tile
 * with subtle grout joints, gentle tonal wash, and tactile mineral aggregate speckle.
 */
export function getConcreteTexture(): THREE.CanvasTexture {
  const key = 'concrete_lobby_v2';
  if (textureCache.has(key)) return textureCache.get(key)!;
  const size = 512;
  const [canvas, ctx] = createScaledCanvas(size, size, 0.5);
  const rand = createSeededRandom(88103);

  ctx.fillStyle = '#f2f1ec';
  ctx.fillRect(0, 0, size, size);

  // Subtle 2×2 architectural slab tonal shifts
  const tileW = 256;
  const tileH = 256;
  const slabTints = [
    'rgba(246, 245, 240, 0.45)',
    'rgba(235, 233, 226, 0.42)',
    'rgba(238, 236, 230, 0.4)',
    'rgba(244, 242, 236, 0.45)',
  ];
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 2; c++) {
      ctx.fillStyle = slabTints[r * 2 + c];
      ctx.fillRect(c * tileW, r * tileH, tileW, tileH);
    }
  }

  // Soft architectural concrete clouding
  for (let i = 0; i < 42; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const rad = 36 + rand() * 88;
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, rad);
    const warm = rand() > 0.5;
    g.addColorStop(0, warm ? 'rgba(226, 223, 214, 0.14)' : 'rgba(255, 254, 250, 0.16)');
    g.addColorStop(1, 'rgba(242, 241, 236, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }

  // Tactile aggregate & fine terrazzo mineral flecks
  for (let i = 0; i < 1400; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const roll = rand();
    if (roll < 0.55) {
      const v = 224 + Math.floor(rand() * 20);
      ctx.fillStyle = `rgba(${v}, ${v - 2}, ${v - 6}, 0.45)`;
      ctx.fillRect(x, y, 2, 2);
    } else if (roll < 0.85) {
      ctx.fillStyle = `rgba(255, 255, 252, ${0.35 + rand() * 0.25})`;
      ctx.fillRect(x, y, 1.5, 1.5);
    } else {
      const v = 165 + Math.floor(rand() * 35);
      ctx.fillStyle = `rgba(${v}, ${v - 3}, ${v - 7}, ${0.22 + rand() * 0.18})`;
      ctx.fillRect(x, y, 1.8, 1.8);
    }
  }

  // Crisp recessed grout joints + light bevel highlight
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(32, 30, 26, 0.13)';
  for (const pos of [1, 256]) {
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(size, pos);
    ctx.stroke();
  }
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255, 255, 252, 0.5)';
  for (const pos of [3, 258]) {
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(size, pos);
    ctx.stroke();
  }

  // Subtle architectural tie-cone impressions (classic Swiss board-formed detail)
  const coneOffsets = [
    [34, 34],
    [222, 34],
    [34, 222],
    [222, 222],
    [290, 34],
    [478, 34],
    [290, 222],
    [478, 222],
    [34, 290],
    [222, 290],
    [34, 478],
    [222, 478],
    [290, 290],
    [478, 290],
    [290, 478],
    [478, 478],
  ];
  for (const [cx, cy] of coneOffsets) {
    ctx.fillStyle = 'rgba(35, 34, 30, 0.09)';
    ctx.beginPath();
    ctx.arc(cx, cy, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 252, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx + 0.6, cy + 0.6, 4.2, 0, Math.PI * 2);
    ctx.stroke();
  }

  const tex = finalizeTexture(canvas, { repeat: [3, 2], anisotropy: 2 });
  textureCache.set(key, tex);
  return tex;
}

/**
 * #161618 matte dark architectural basalt / rubberized elevator cabin floor
 * with tactile micro-grain and subtle matte tile seams for crisp #FAF089 contrast.
 */
export function getSlateFloorTexture(): THREE.CanvasTexture {
  const key = 'slate_floor_v2';
  if (textureCache.has(key)) return textureCache.get(key)!;
  const size = 512;
  const [canvas, ctx] = createScaledCanvas(size, size, 0.5);
  const rand = createSeededRandom(51907);

  ctx.fillStyle = '#161618';
  ctx.fillRect(0, 0, size, size);

  // Subtle dark basalt tonal depth
  for (let i = 0; i < 28; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const rad = 32 + rand() * 72;
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, rad);
    g.addColorStop(0, rand() > 0.5 ? 'rgba(34, 34, 39, 0.22)' : 'rgba(12, 12, 14, 0.25)');
    g.addColorStop(1, 'rgba(22, 22, 24, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }

  // Fine anti-slip rubberized / basalt micro-grain
  for (let i = 0; i < 1600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = 15 + Math.floor(rand() * 24);
    ctx.fillStyle = `rgba(${v}, ${v}, ${v + 3}, 0.55)`;
    ctx.fillRect(x, y, 1.8, 1.8);
  }

  // Subtle fine mineral glints
  for (let i = 0; i < 360; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = `rgba(68, 70, 78, ${0.18 + rand() * 0.16})`;
    ctx.fillRect(x, y, 1.2, 1.2);
  }

  // Ultra-subtle dark architectural tile joints
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(0.75, 0.75, 254.5, 254.5);
  ctx.strokeRect(256.75, 0.75, 254.5, 254.5);
  ctx.strokeRect(0.75, 256.75, 254.5, 254.5);
  ctx.strokeRect(256.75, 256.75, 254.5, 254.5);

  const tex = finalizeTexture(canvas, { repeat: [2, 2], anisotropy: 2 });
  textureCache.set(key, tex);
  return tex;
}

/**
 * Refined light warm European oak woodgrain for the slatted architectural lobby bench.
 */
export function getWarmOakTexture(): THREE.CanvasTexture {
  const key = 'warm_oak_slat';
  if (textureCache.has(key)) return textureCache.get(key)!;
  const [canvas, ctx] = createScaledCanvas(256, 512, 0.5);
  const rand = createSeededRandom(73311);

  ctx.fillStyle = '#c9a679';
  ctx.fillRect(0, 0, 256, 512);

  for (let x = 0; x < 256; x += 2) {
    const grain = Math.sin(x * 0.18) * 10 + Math.sin(x * 0.53) * 5 + (rand() - 0.5) * 8;
    const r = Math.min(220, Math.max(155, Math.round(196 + grain)));
    const g = Math.min(185, Math.max(122, Math.round(160 + grain * 0.85)));
    const b = Math.min(140, Math.max(85, Math.round(115 + grain * 0.7)));
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    ctx.fillRect(x, 0, 2, 512);
  }

  for (let i = 0; i < 320; i++) {
    const x = rand() * 256;
    const y = rand() * 512;
    const h = 24 + rand() * 96;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(110, 78, 42, 0.14)' : 'rgba(245, 224, 192, 0.12)';
    ctx.fillRect(x, y, 1.5, h);
  }

  const tex = finalizeTexture(canvas, { repeat: [1, 1], anisotropy: 2 });
  textureCache.set(key, tex);
  return tex;
}

/**
 * Crisp dark ribbed architectural entrance scraper mat right outside hoistway doors.
 */
export function getEntranceMatTexture(): THREE.CanvasTexture {
  const key = 'entrance_mat';
  if (textureCache.has(key)) return textureCache.get(key)!;
  const [canvas, ctx] = createScaledCanvas(256, 256, 0.5);
  const rand = createSeededRandom(91401);

  ctx.fillStyle = '#1b1c1f';
  ctx.fillRect(0, 0, 256, 256);

  // Clean architectural linear scraper ribs running parallel to doorway
  for (let y = 0; y < 256; y += 8) {
    ctx.fillStyle = '#24262b';
    ctx.fillRect(0, y, 256, 4);
    ctx.fillStyle = '#111214';
    ctx.fillRect(0, y + 4, 256, 2);
    ctx.fillStyle = 'rgba(170, 176, 184, 0.08)';
    ctx.fillRect(0, y, 256, 1);
  }

  // Subtle woven textile micro-speckle
  for (let i = 0; i < 500; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const v = 22 + Math.floor(rand() * 24);
    ctx.fillStyle = `rgba(${v}, ${v}, ${v + 2}, 0.35)`;
    ctx.fillRect(x, y, 1.5, 1.5);
  }

  const tex = finalizeTexture(canvas, { repeat: [2, 1], anisotropy: 2 });
  textureCache.set(key, tex);
  return tex;
}

/**
 * Soft warm architectural sconce wall light-wash gradient (zero dynamic light cost).
 */
export function getSconceWashTexture(): THREE.CanvasTexture {
  const key = 'sconce_wall_wash';
  if (textureCache.has(key)) return textureCache.get(key)!;
  const [canvas, ctx] = createScaledCanvas(256, 512, 0.5);
  ctx.clearRect(0, 0, 256, 512);

  // Upper warm wash cone
  const topGrad = ctx.createRadialGradient(128, 224, 6, 128, 148, 165);
  topGrad.addColorStop(0, 'rgba(255, 248, 220, 0.52)');
  topGrad.addColorStop(0.45, 'rgba(255, 245, 212, 0.22)');
  topGrad.addColorStop(1, 'rgba(255, 245, 212, 0)');
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, 256, 260);

  // Lower warm wash cone
  const botGrad = ctx.createRadialGradient(128, 288, 6, 128, 364, 165);
  botGrad.addColorStop(0, 'rgba(255, 248, 220, 0.46)');
  botGrad.addColorStop(0.45, 'rgba(255, 245, 212, 0.18)');
  botGrad.addColorStop(1, 'rgba(255, 245, 212, 0)');
  ctx.fillStyle = botGrad;
  ctx.fillRect(0, 252, 256, 260);

  const tex = finalizeTexture(canvas, { anisotropy: 1 });
  textureCache.set(key, tex);
  return tex;
}

export function getContactShadowTexture(): THREE.CanvasTexture {
  const key = 'contact_shadow';
  if (textureCache.has(key)) return textureCache.get(key)!;
  const [canvas, ctx] = createCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0,0,0,0.52)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.22)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  textureCache.set(key, tex);
  return tex;
}

/**
 * Crisp high-DPI tactile elevator COP button cap textures (`1`..`12`, `◄►`, `►◄`).
 */
export function getCopButtonTexture(
  label: string,
  active: boolean,
  isPrimary = false,
): THREE.CanvasTexture {
  const key = `cop_btn_${label}_${active ? '1' : '0'}_${isPrimary ? 'p' : 'n'}`;
  if (textureCache.has(key)) return textureCache.get(key)!;

  const isDoorBtn = label === '◄►' || label === '►◄';
  const w = isDoorBtn ? 320 : 256;
  const h = isDoorBtn ? 184 : 256;
  const [canvas, ctx] = createScaledCanvas(w, h, 0.5);

  // Outer machined recess bevel
  ctx.fillStyle = '#0e0f12';
  ctx.fillRect(0, 0, w, h);

  // Button keycap body
  const pad = 12;
  const bw = w - pad * 2;
  const bh = h - pad * 2;

  if (active) {
    const glow = ctx.createRadialGradient(w / 2, h / 2, 12, w / 2, h / 2, w * 0.65);
    glow.addColorStop(0, '#fff9b3');
    glow.addColorStop(0.65, '#faf089');
    glow.addColorStop(1, '#e6d663');
    ctx.fillStyle = glow;
  } else {
    const face = ctx.createLinearGradient(0, pad, 0, h - pad);
    face.addColorStop(0, '#2c2e34');
    face.addColorStop(1, '#1c1d22');
    ctx.fillStyle = face;
  }

  ctx.beginPath();
  ctx.roundRect(pad, pad, bw, bh, 14);
  ctx.fill();

  // Tactile keycap bevel highlight & bottom lip
  ctx.strokeStyle = active
    ? '#ffffff'
    : isPrimary
      ? '#faf089'
      : 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = isPrimary && !active ? 7 : 4;
  ctx.beginPath();
  ctx.roundRect(pad + 2, pad + 2, bw - 4, bh - 4, 12);
  ctx.stroke();

  const fg = active ? '#0b0b0c' : isPrimary ? '#faf089' : '#f2f1ec';
  ctx.fillStyle = fg;
  ctx.strokeStyle = fg;

  if (isDoorBtn) {
    // Precision geometric door triangles + center vertical seam line
    const cy = h * 0.43;
    const cx = w / 2;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 30);
    ctx.lineTo(cx, cy + 30);
    ctx.stroke();

    const drawTri = (tipX: number, baseX: number) => {
      ctx.beginPath();
      ctx.moveTo(tipX, cy);
      ctx.lineTo(baseX, cy - 26);
      ctx.lineTo(baseX, cy + 26);
      ctx.closePath();
      ctx.fill();
    };

    if (label === '◄►') {
      // Open: arrows point outward ◄ | ►
      drawTri(cx - 72, cx - 22);
      drawTri(cx + 72, cx + 22);
    } else {
      // Close: arrows point inward ► | ◄
      drawTri(cx - 18, cx - 68);
      drawTri(cx + 18, cx + 68);
    }

    ctx.font = '700 24px "JetBrains Mono", Helvetica, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label === '◄►' ? 'OPEN' : 'CLOSE', cx, h * 0.8);
  } else {
    // Crisp high-contrast Swiss floor numeral
    const isTwoDigit = label.length >= 2;
    const isLobbyFloor = label === '1' && isPrimary;
    ctx.font = `700 ${isTwoDigit ? 112 : 126}px "Space Grotesk", Helvetica, Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, w / 2, isLobbyFloor ? h * 0.45 : h * 0.51);

    if (isLobbyFloor) {
      ctx.font = '700 24px "JetBrains Mono", monospace';
      ctx.fillStyle = active ? '#18181a' : '#faf089';
      ctx.fillText('★ LOBBY', w / 2, h * 0.8);
    }
  }

  const tex = finalizeTexture(canvas, { anisotropy: 2 });
  textureCache.set(key, tex);
  return tex;
}

/**
 * Crisp illuminated physical lobby `CALL ▼` button texture.
 */
export function getHallCallButtonTexture(active: boolean): THREE.CanvasTexture {
  const key = `hall_call_btn_${active ? '1' : '0'}`;
  if (textureCache.has(key)) return textureCache.get(key)!;
  const [canvas, ctx] = createScaledCanvas(512, 176, 0.5);

  ctx.fillStyle = '#0e0f12';
  ctx.fillRect(0, 0, 512, 176);

  const pad = 10;
  if (active) {
    const grad = ctx.createLinearGradient(0, pad, 0, 176 - pad);
    grad.addColorStop(0, '#fff7a6');
    grad.addColorStop(1, '#e8d964');
    ctx.fillStyle = grad;
  } else {
    const grad = ctx.createLinearGradient(0, pad, 0, 176 - pad);
    grad.addColorStop(0, '#2a2c32');
    grad.addColorStop(1, '#1a1b20');
    ctx.fillStyle = grad;
  }

  ctx.beginPath();
  ctx.roundRect(pad, pad, 512 - pad * 2, 176 - pad * 2, 14);
  ctx.fill();

  ctx.strokeStyle = active ? '#0b0b0c' : '#faf089';
  ctx.lineWidth = active ? 6 : 5;
  ctx.beginPath();
  ctx.roundRect(pad + 3, pad + 3, 512 - (pad + 3) * 2, 176 - (pad + 3) * 2, 11);
  ctx.stroke();

  const fg = active ? '#0b0b0c' : '#faf089';
  ctx.fillStyle = fg;
  ctx.font = '700 62px "Space Grotesk", Helvetica, Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(active ? 'CALLED' : 'CALL', 64, 90);

  // Crisp vector downward triangle arrow
  const ax = 412;
  const ay = 90;
  ctx.beginPath();
  ctx.moveTo(ax - 34, ay - 22);
  ctx.lineTo(ax + 34, ay - 22);
  ctx.lineTo(ax, ay + 28);
  ctx.closePath();
  ctx.fill();

  const tex = finalizeTexture(canvas, { anisotropy: 2 });
  textureCache.set(key, tex);
  return tex;
}

/**
 * Compact interior COP top OLED floor readout display.
 */
export function getCopHeaderScreenTexture(
  floor: number,
  direction: 'down' | 'up' | 'idle',
  liftLabel: string,
  statusBanner?: string,
): THREE.CanvasTexture {
  const banner = statusBanner?.trim() ?? '';
  const key = `cop_hdr_${floor}_${direction}_${liftLabel}_${banner}`;
  if (textureCache.has(key)) return textureCache.get(key)!;
  const [canvas, ctx] = createScaledCanvas(512, 160, 0.5);

  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, 512, 160);

  ctx.strokeStyle = banner ? '#faf089' : '#2d2f36';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 504, 152);

  // Subtle Swiss grid micro-header or active Bypass / JEV banner
  ctx.fillStyle = '#7e818a';
  ctx.font = '700 20px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('LEVEL', 26, 36);
  if (banner) {
    ctx.fillStyle = '#faf089';
    ctx.fillRect(156, 12, 332, 30);
    ctx.fillStyle = '#111113';
    ctx.font = '700 17px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(banner.toUpperCase().slice(0, 26), 322, 33);
  } else {
    ctx.textAlign = 'right';
    ctx.fillText(liftLabel.toUpperCase().slice(0, 18), 486, 36);
  }

  ctx.fillStyle = '#23242a';
  ctx.fillRect(24, 48, 464, 2);

  // Vector directional chevron
  ctx.fillStyle = '#faf089';
  ctx.save();
  ctx.shadowColor = 'rgba(250, 240, 137, 0.45)';
  ctx.shadowBlur = 12;
  if (direction === 'down') {
    ctx.beginPath();
    ctx.moveTo(40, 82);
    ctx.lineTo(96, 82);
    ctx.lineTo(68, 126);
    ctx.closePath();
    ctx.fill();
  } else if (direction === 'up') {
    ctx.beginPath();
    ctx.moveTo(40, 126);
    ctx.lineTo(96, 126);
    ctx.lineTo(68, 82);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(68, 104, 14, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.font = '700 78px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(`F${String(floor).padStart(2, '0')}`, 484, 106);
  ctx.restore();

  const tex = finalizeTexture(canvas, { anisotropy: 2 });
  if (textureCache.size > 36) {
    for (const cachedKey of textureCache.keys()) {
      if (cachedKey.startsWith('cop_hdr_') || cachedKey.startsWith('eink_')) {
        textureCache.get(cachedKey)?.dispose();
        textureCache.delete(cachedKey);
        break;
      }
    }
  }
  textureCache.set(key, tex);
  return tex;
}

export function getFloorSupergraphicTexture(floor: number, liftLabel: string): THREE.CanvasTexture {
  const key = `floor_sg_v2_${floor}_${liftLabel}`;
  if (textureCache.has(key)) return textureCache.get(key)!;
  const [canvas, ctx] = createScaledCanvas(512, 512, 0.5);

  // Warm matte architectural Swiss wall plaque
  ctx.fillStyle = '#f2f1ec';
  ctx.fillRect(0, 0, 512, 512);

  // Hairline architectural framing border + corner registration marks
  ctx.strokeStyle = 'rgba(18, 18, 20, 0.22)';
  ctx.lineWidth = 2;
  ctx.strokeRect(14, 14, 484, 484);

  // Top Swiss heavy architectural rule
  ctx.fillStyle = '#111113';
  ctx.fillRect(36, 42, 440, 8);

  // Header metadata row (Swiss 2-column grid alignment)
  ctx.fillStyle = '#111113';
  ctx.font = '700 24px "Space Grotesk", Helvetica, Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('LEVEL', 36, 84);

  ctx.fillStyle = '#52524c';
  ctx.font = '600 18px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(liftLabel.toUpperCase(), 476, 82);

  // Fine hairline divider
  ctx.fillStyle = 'rgba(18, 18, 20, 0.25)';
  ctx.fillRect(36, 102, 440, 2);

  // Monumental Swiss supergraphic numeral
  ctx.fillStyle = '#111113';
  ctx.font = '700 284px "Space Grotesk", Helvetica, Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(String(floor).padStart(2, '0'), 24, 378);

  // Vertical micro-scale ticks on right edge
  ctx.fillStyle = 'rgba(18, 18, 20, 0.35)';
  for (let i = 0; i < 6; i++) {
    ctx.fillRect(462, 134 + i * 44, 14, 2);
  }

  // Footer hairline rule
  ctx.fillStyle = '#111113';
  ctx.fillRect(36, 412, 440, 2);

  // Signature #FAF089 butter-yellow architectural accent block
  ctx.fillStyle = '#faf089';
  ctx.fillRect(36, 434, 138, 28);
  ctx.strokeStyle = '#111113';
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 434, 138, 28);

  ctx.fillStyle = '#111113';
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('SPACE MATTERS', 194, 454);

  ctx.fillStyle = '#5a5a54';
  ctx.font = '500 15px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText('TOF·01', 476, 454);

  const tex = finalizeTexture(canvas, { anisotropy: 2 });
  textureCache.set(key, tex);
  return tex;
}

export function getEInkStripTexture(
  status: LobbyStatus,
  countdownSec: number,
  subtitle?: string,
  standbyNoIntervention = false,
  passByMode = false,
): THREE.CanvasTexture {
  const sec = Math.max(0, Math.ceil(countdownSec));
  const key = `eink_v2_${status}_${sec}_${standbyNoIntervention ? '1' : '0'}_${passByMode ? 'p' : 'n'}_${subtitle ?? ''}`;
  if (textureCache.has(key)) return textureCache.get(key)!;

  const w = 1024;
  const h = 160;
  const [canvas, ctx] = createScaledCanvas(w, h, 0.5);

  const isFull = status === 'FULL';
  const isShifting = status === 'SHIFTING';
  const isExiting = status === 'EXITING';

  // Authentic matte zero-glare e-paper background
  ctx.fillStyle = isFull ? '#141416' : isShifting || isExiting ? '#faf089' : '#f2f1ec';
  ctx.fillRect(0, 0, w, h);

  // Crisp architectural outer frame
  ctx.strokeStyle = isFull ? '#faf089' : '#111113';
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, w - 10, h - 10);

  // Left high-contrast status color indicator block
  ctx.fillStyle = isFull ? '#ef4444' : isShifting || isExiting ? '#111113' : '#15803d';
  ctx.fillRect(22, 22, 26, h - 44);

  // Top Swiss grid kicker bar
  ctx.fillStyle = isFull ? '#b5b5ae' : '#4a4a44';
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('SPACE MATTERS · DOORWAY STATUS', 70, 42);

  // Thin Swiss header hairline
  ctx.fillStyle = isFull ? 'rgba(250, 240, 137, 0.25)' : 'rgba(17, 17, 19, 0.18)';
  ctx.fillRect(70, 52, w - 98, 2);

  // Primary headline
  ctx.fillStyle = isFull ? '#faf089' : '#0f0f11';
  ctx.font = '700 44px "Space Grotesk", Helvetica, Arial, sans-serif';
  let headline = standbyNoIntervention ? 'PATH CLEAR · STANDBY' : 'CLEAR ACCESS';
  if (isFull) headline = passByMode ? 'FULL CAR PASSING — NEXT CAR' : 'FULL — WAIT NEXT CAR';
  else if (isExiting) headline = 'EXIT LANE OPENING';
  else if (isShifting) headline = 'MAKING ROOM INSIDE';
  ctx.fillText(headline, 70, 100);

  // Right-aligned crisp Swiss countdown pill when countdown active
  if (sec > 0) {
    const pillW = 134;
    const pillH = 74;
    const pillX = w - pillW - 28;
    const pillY = 64;
    ctx.fillStyle = isFull ? '#faf089' : '#111113';
    ctx.fillRect(pillX, pillY, pillW, pillH);
    ctx.fillStyle = isFull ? '#111113' : '#faf089';
    ctx.font = '700 40px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${String(sec).padStart(2, '0')}s`, pillX + pillW / 2, pillY + pillH / 2 + 2);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  // Secondary micro-cue line
  ctx.fillStyle = isFull ? '#e2e2da' : '#232320';
  ctx.font = '500 23px "JetBrains Mono", monospace';
  const sub =
    subtitle ||
    (isFull
      ? 'Zero valid entry lane — avoiding door deadlock'
      : isExiting
        ? 'Stepping aside so rear riders depart smoothly'
        : isShifting
          ? 'Inside riders stepping 30–50 cm into yellow rings'
          : standbyNoIntervention
            ? 'Sufficient doorway space — no intervention needed'
            : 'Continuous doorway corridor verified');
  const maxChars = sec > 0 ? 52 : 62;
  ctx.fillText(sub.slice(0, maxChars), 70, 136);

  const tex = finalizeTexture(canvas, { anisotropy: 2 });
  if (textureCache.size > 36) {
    for (const cachedKey of textureCache.keys()) {
      if (cachedKey.startsWith('eink_')) {
        textureCache.get(cachedKey)?.dispose();
        textureCache.delete(cachedKey);
        break;
      }
    }
  }
  textureCache.set(key, tex);
  return tex;
}

export function getLedTransomTexture(
  floor: number,
  direction: 'down' | 'up' | 'idle',
): THREE.CanvasTexture {
  const key = `led_v2_${floor}_${direction}`;
  if (textureCache.has(key)) return textureCache.get(key)!;
  const w = 512;
  const h = 160;
  const [canvas, ctx] = createScaledCanvas(w, h, 0.5);

  // Obsidian architectural glass LED backing
  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, w, h);

  // Subtle LED dot-matrix texture pattern
  ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
  for (let y = 12; y < h - 10; y += 10) {
    for (let x = 12; x < w - 10; x += 10) {
      ctx.fillRect(x, y, 2, 2);
    }
  }

  // Machined inner frame
  ctx.strokeStyle = '#32343c';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  // Vertical Swiss hairline divider between arrow & floor numeral
  ctx.fillStyle = '#25262c';
  ctx.fillRect(156, 26, 3, h - 52);

  // Luminous #FAF089 directional vector glyph + floor number with subtle LED glow
  ctx.save();
  ctx.fillStyle = '#faf089';
  ctx.shadowColor = 'rgba(250, 240, 137, 0.5)';
  ctx.shadowBlur = 14;

  const cx = 84;
  const cy = h / 2;
  if (direction === 'down') {
    ctx.beginPath();
    ctx.moveTo(cx - 34, cy - 26);
    ctx.lineTo(cx + 34, cy - 26);
    ctx.lineTo(cx, cy + 32);
    ctx.closePath();
    ctx.fill();
  } else if (direction === 'up') {
    ctx.beginPath();
    ctx.moveTo(cx - 34, cy + 26);
    ctx.lineTo(cx + 34, cy + 26);
    ctx.lineTo(cx, cy - 32);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(cx, cy, 16, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.font = '700 96px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`F${String(floor).padStart(2, '0')}`, 332, cy + 4);
  ctx.restore();

  const tex = finalizeTexture(canvas, { anisotropy: 2 });
  textureCache.set(key, tex);
  return tex;
}

export function getHallPadIconTexture(type: HallRequestType, active: boolean): THREE.CanvasTexture {
  const key = `hallpad_v2_${type}_${active ? '1' : '0'}`;
  if (textureCache.has(key)) return textureCache.get(key)!;
  const size = 512;
  const [canvas, ctx] = createScaledCanvas(size, size, 0.5);

  // Background fill with subtle architectural gradient
  if (active) {
    const grad = ctx.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0, '#fff7a8');
    grad.addColorStop(1, '#ede06b');
    ctx.fillStyle = grad;
  } else {
    const grad = ctx.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0, '#222328');
    grad.addColorStop(1, '#15161a');
    ctx.fillStyle = grad;
  }
  ctx.fillRect(0, 0, size, size);

  // Crisp Swiss perimeter rule
  ctx.strokeStyle = active ? '#0d0d0f' : '#42444d';
  ctx.lineWidth = 14;
  ctx.strokeRect(10, 10, size - 20, size - 20);

  // Subtle top-right Swiss index tag (`01`, `02`, `03`)
  const idxTag = type === 'comfort' ? '01' : type === 'luggage' ? '02' : '03';
  ctx.fillStyle = active ? 'rgba(13,13,15,0.55)' : 'rgba(242,241,236,0.42)';
  ctx.font = '700 28px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(idxTag, size - 36, 56);

  const fg = active ? '#0d0d0f' : '#f2f1ec';
  ctx.fillStyle = fg;
  ctx.strokeStyle = fg;
  ctx.lineWidth = 18;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (type === 'comfort') {
    // Minimalist person + symmetric personal-space arcs
    ctx.beginPath();
    ctx.arc(256, 140, 40, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(204, 198, 104, 134, 30);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(256, 248, 142, -0.72, 0.72);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(256, 248, 142, Math.PI - 0.72, Math.PI + 0.72);
    ctx.stroke();
  } else if (type === 'luggage') {
    // Architectural suitcase / bulky / stroller pictogram
    ctx.beginPath();
    ctx.roundRect(136, 168, 240, 166, 22);
    ctx.stroke();
    // Suitcase ribs
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(206, 174);
    ctx.lineTo(206, 328);
    ctx.moveTo(306, 174);
    ctx.lineTo(306, 328);
    ctx.stroke();
    // Handle
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(206, 168);
    ctx.lineTo(206, 114);
    ctx.lineTo(306, 114);
    ctx.lineTo(306, 168);
    ctx.stroke();
    // Wheels
    ctx.beginPath();
    ctx.arc(184, 360, 18, 0, Math.PI * 2);
    ctx.arc(328, 360, 18, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Universal Accessibility / Priority Mobility pictogram
    ctx.beginPath();
    ctx.arc(236, 122, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(236, 172);
    ctx.lineTo(236, 266);
    ctx.lineTo(330, 266);
    ctx.lineTo(362, 344);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(222, 294, 82, 0.35, Math.PI * 1.38);
    ctx.stroke();
  }

  // Crisp Swiss bottom divider rule + caption
  ctx.fillStyle = active ? 'rgba(13,13,15,0.22)' : 'rgba(242,241,236,0.18)';
  ctx.fillRect(36, 404, size - 72, 3);

  ctx.fillStyle = fg;
  ctx.font = '700 40px "Space Grotesk", Helvetica, Arial, sans-serif';
  ctx.textAlign = 'center';
  const label = type === 'comfort' ? 'EVERYDAY' : type === 'luggage' ? 'BULKY / FAMILY' : 'MOBILITY';
  ctx.fillText(label, 256, 462);

  const tex = finalizeTexture(canvas, { anisotropy: 2 });
  textureCache.set(key, tex);
  return tex;
}

export function getSpotDecalTexture(label: string): THREE.CanvasTexture {
  const key = `spot_decal_v2_${label}`;
  if (textureCache.has(key)) return textureCache.get(key)!;
  const size = 512;
  const [canvas, ctx] = createScaledCanvas(size, size, 0.5);
  ctx.clearRect(0, 0, size, size);

  const upper = label.toUpperCase();
  const parts = upper.split(' ');
  const line1 = parts.length <= 2 ? upper : parts.slice(0, 2).join(' ');
  const line2 = parts.length <= 2 ? '' : parts.slice(2).join(' ');

  // Soft dark high-contrast readability pill behind lettering
  const pillH = line2 ? 156 : 104;
  ctx.fillStyle = 'rgba(12, 12, 14, 0.62)';
  ctx.beginPath();
  ctx.roundRect(42, size / 2 - pillH / 2, size - 84, pillH, 16);
  ctx.fill();

  ctx.strokeStyle = 'rgba(250, 240, 137, 0.48)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(42, size / 2 - pillH / 2, size - 84, pillH, 16);
  ctx.stroke();

  ctx.fillStyle = '#faf089';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (!line2) {
    ctx.font = '700 54px "Space Grotesk", Helvetica, Arial, sans-serif';
    ctx.fillText(line1, size / 2, size / 2 + 2);
  } else {
    ctx.font = '700 44px "Space Grotesk", Helvetica, Arial, sans-serif';
    ctx.fillText(line1, size / 2, size / 2 - 28);
    ctx.fillText(line2, size / 2, size / 2 + 30);
  }

  const tex = finalizeTexture(canvas, { anisotropy: 2 });
  textureCache.set(key, tex);
  return tex;
}
