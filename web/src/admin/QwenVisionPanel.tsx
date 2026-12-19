import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PerspectiveCamera, Vector3 } from 'three';
import { cmToThree, personaToArchetype, ARCHETYPE_SPECS } from '../types/contract';
import { QRCodeSVG } from 'qrcode.react';
import { PhoneMirror } from '../pages/PhoneMirror';
import { Canvas, useThree } from '@react-three/fiber';
import { Camera, Loader2, RefreshCw, ScanEye, Sparkles } from 'lucide-react';
import { getLiftSpec } from '../engine/liftSpecs';
import { ElevatorWorld } from '../scene/ElevatorWorld';
import type { BackendHealthSnapshot } from '../services/backend/adminBackendMonitor';
import { suitcase } from '../services/backend/suitcase';
import type {
  CabinDetectedObject,
  CabinScanResult,
  DeviceTelemetry,
  QwenDetectionTelemetry,
} from '../types/fleet';

// Project the simulation's rider positions through the same ceiling camera.
function simulatedScan(d: DeviceTelemetry): CabinScanResult {
  const spec = getLiftSpec(d.liftType);
  const span = Math.max(spec.width_cm, spec.depth_cm)/100;
  const camera = new PerspectiveCamera(52,1,.1,40);
  camera.position.set(0,span*1.48+.72,span*.62);
  camera.lookAt(0,.55,-.1);
  camera.updateMatrixWorld();
  const objects: CabinDetectedObject[] = [];
  const clamp = (v:number) => Math.max(0,Math.min(1000,Math.round(v)));
  const people = d.riders.filter(r => r.in_cabin && r.id !== 'player');
  const positions = people.map(r => ({x:r.x_cm,y:r.y_cm,kind:r.archetype,player:false}));
  if (d.playerInCabin) positions.push({x:d.playerXcm,y:d.playerYcm,kind:personaToArchetype(d.playerPersona),player:true});
  for (const {x,y,kind,player} of positions) {
    const body = ARCHETYPE_SPECS[kind] ?? ARCHETYPE_SPECS.commuter;
    const [cx,,cz] = cmToThree(x,y,spec);
    const radius = body.radius_cm/100;
    const pts = [0,body.eye_height_m+.13].flatMap(h => [-1,1].flatMap(i =>
      [-1,1].map(j=>new Vector3(cx+i*radius,h,cz+j*radius*.6).project(camera))));
    const xs = pts.map(p=>clamp((p.x+1)*500)), ys=pts.map(p=>clamp((1-p.y)*500));
    const category: CabinDetectedObject['category'] = kind==='fragile_model'?'model':kind==='delivery_cart'?'cart':
      kind.startsWith('elderly')?'elderly':kind==='wheelchair'||kind==='luggage'||kind==='stroller'?kind:'person';
    objects.push({label:player?'Player':body.label,category,confidence:0,extra_clearance_cm:body.extra_clearance_cm,
      bbox_2d:[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]});
  }
  const clear = !positions.some(p=>p.y<45 && Math.abs(p.x-spec.width_cm/2)<45);
  return {id:'simulation',provider:'simulated',timestamp_ms:d.updatedAt,device_id:d.deviceId,scenario_id:d.scenarioId,
    floor:d.currentFloor,lift_type:d.liftType,objects,doorway_clear:clear,image_data_url:'',latency_ms:0,
    summary:objects.length+' riders in the cabin · '+(clear?'Doorway clear':'Keep the doorway clear')};
}

interface QwenVisionPanelProps {
  phoneLink?: string;
  backendHealth: BackendHealthSnapshot;
  devices: DeviceTelemetry[];
  selectedDevice: DeviceTelemetry | null;
  onSelectDevice: (deviceId: string) => void;
  suspendWebGL?: boolean;
  onScanComplete: () => void;
}

type VisionTab = 'live_top' | 'input_frame' | 'prop_triage';
type TestPropKind = 'suitcase' | 'model' | 'stroller' | 'cart';

const TEST_PROPS: Record<TestPropKind, { label: string; width_cm: number; height_cm: number; item: TestPropKind | 'unknown' }> = {
  suitcase: { label: 'Suitcase', width_cm: 45, height_cm: 35, item: 'unknown' },
  model: { label: 'Fragile Model', width_cm: 75, height_cm: 55, item: 'model' },
  stroller: { label: 'Baby Stroller', width_cm: 60, height_cm: 95, item: 'unknown' },
  cart: { label: 'Service Cart', width_cm: 65, height_cm: 100, item: 'unknown' },
};

const CATEGORY_COLORS: Record<CabinDetectedObject['category'], string> = {
  wheelchair: '#4ade80',
  stroller: '#38bdf8',
  luggage: '#fb923c',
  model: '#f59e0b',
  cart: '#f43f5e',
  elderly: '#c084fc',
  person: '#faf089',
  unknown: '#cbd5e1',
};

function renderTestPropBase64(kind: TestPropKind): string {
  if (kind === 'suitcase' || typeof document === 'undefined') return suitcase;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return suitcase;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 256, 256);

  if (kind === 'model') {
    // Ground shadow
    ctx.fillStyle = 'rgba(15, 23, 42, 0.12)';
    ctx.beginPath();
    ctx.ellipse(128, 214, 96, 14, 0, 0, Math.PI * 2);
    ctx.fill();

    // Dark-wood architectural display baseplate with front bevel
    ctx.fillStyle = '#7c4a21';
    ctx.strokeStyle = '#3b210d';
    ctx.lineWidth = 3;
    ctx.fillRect(28, 174, 200, 36);
    ctx.strokeRect(28, 174, 200, 36);

    ctx.fillStyle = '#d6c3a5';
    ctx.fillRect(28, 166, 200, 12);
    ctx.strokeRect(28, 166, 200, 12);

    // Subtle brass plaque / label strip on front of base
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(58, 184, 140, 17);
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(58, 184, 140, 17);
    ctx.fillStyle = '#451a03';
    ctx.font = 'bold 8.5px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ARCHITECTURAL SCALE MODEL', 128, 193);

    // Tall modern miniature skyscraper (left)
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.5;
    ctx.fillRect(54, 72, 42, 96);
    ctx.strokeRect(54, 72, 42, 96);
    // Side shaded face
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(96, 78, 12, 90);
    ctx.strokeRect(96, 78, 12, 90);
    // Window grid on tower
    ctx.fillStyle = '#60a5fa';
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 3; col++) {
        ctx.fillRect(60 + col * 11, 80 + row * 12, 7, 7);
      }
    }
    // Roof spire
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(75, 72);
    ctx.lineTo(75, 58);
    ctx.stroke();

    // Mid-rise stepped tower (center)
    ctx.fillStyle = '#f1f5f9';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.5;
    ctx.fillRect(116, 102, 40, 66);
    ctx.strokeRect(116, 102, 40, 66);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(124, 88, 24, 14);
    ctx.strokeRect(124, 88, 24, 14);
    ctx.fillStyle = '#38bdf8';
    for (let row = 0; row < 4; row++) {
      ctx.fillRect(122, 110 + row * 13, 28, 6);
    }

    // Pitched-roof pavilion (right)
    ctx.fillStyle = '#fef3c7';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.5;
    ctx.fillRect(164, 134, 38, 34);
    ctx.strokeRect(164, 134, 38, 34);
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.moveTo(158, 134);
    ctx.lineTo(183, 112);
    ctx.lineTo(208, 134);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#334155';
    ctx.fillRect(178, 150, 10, 18);

    // Two miniature green model trees
    const drawTree = (tx: number, ty: number, r: number) => {
      ctx.fillStyle = '#78350f';
      ctx.fillRect(tx - 2, ty + r - 2, 4, 12);
      ctx.fillStyle = '#16a34a';
      ctx.strokeStyle = '#14532d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(tx, ty, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    };
    drawTree(42, 148, 9);
    drawTree(211, 148, 8);

    // Translucent acrylic/glass protective display case over the model
    ctx.fillStyle = 'rgba(186, 230, 253, 0.22)';
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2.5;
    ctx.fillRect(30, 42, 196, 132);
    ctx.strokeRect(30, 42, 196, 132);
    // Diagonal glass reflection streaks
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(48, 160);
    ctx.lineTo(96, 52);
    ctx.moveTo(148, 164);
    ctx.lineTo(188, 56);
    ctx.stroke();
    // Subtle fragile corner badge
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(166, 48, 52, 16);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 9px monospace';
    ctx.fillText('FRAGILE', 192, 56);
  } else if (kind === 'stroller') {
    // Ground shadow
    ctx.fillStyle = 'rgba(15, 23, 42, 0.12)';
    ctx.beginPath();
    ctx.ellipse(132, 214, 78, 11, 0, 0, Math.PI * 2);
    ctx.fill();

    // Under-seat storage basket
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(92, 158);
    ctx.lineTo(166, 158);
    ctx.lineTo(158, 178);
    ctx.lineTo(98, 178);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Tubular aluminum chassis frame & push handlebar
    ctx.strokeStyle = '#334155';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 7;
    ctx.beginPath();
    // Handlebar down to rear wheel hub
    ctx.moveTo(52, 62);
    ctx.lineTo(74, 62);
    ctx.lineTo(116, 164);
    ctx.lineTo(82, 190);
    // Front strut to front swivel wheel
    ctx.moveTo(116, 164);
    ctx.lineTo(176, 162);
    ctx.lineTo(190, 192);
    // Support arm to seat
    ctx.moveTo(90, 108);
    ctx.lineTo(178, 134);
    ctx.stroke();

    // Ergonomic dark rubber grip on push handle
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(46, 62);
    ctx.lineTo(68, 62);
    ctx.stroke();

    // Reclined padded baby seat body
    ctx.fillStyle = '#0284c7';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(94, 108);
    ctx.lineTo(126, 146);
    ctx.lineTo(182, 142);
    ctx.lineTo(190, 160);
    ctx.lineTo(116, 164);
    ctx.lineTo(84, 114);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cushion trim
    ctx.fillStyle = '#bae6fd';
    ctx.beginPath();
    ctx.moveTo(100, 116);
    ctx.lineTo(128, 146);
    ctx.lineTo(172, 144);
    ctx.lineTo(172, 152);
    ctx.lineTo(122, 154);
    ctx.lineTo(94, 122);
    ctx.closePath();
    ctx.fill();

    // Curved folding sun canopy hood
    ctx.fillStyle = '#0369a1';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(128, 108, 48, Math.PI * 1.02, Math.PI * 1.78, false);
    ctx.lineTo(132, 108);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Canopy rib lines
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(132, 108);
    ctx.lineTo(104, 68);
    ctx.moveTo(132, 108);
    ctx.lineTo(138, 61);
    ctx.stroke();

    // Front safety bumper bar
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(168, 138);
    ctx.lineTo(182, 124);
    ctx.stroke();

    // Spoked wheels (larger rear + smaller front swivel)
    const drawWheel = (wx: number, wy: number, r: number) => {
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(wx, wy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.arc(wx, wy, r * 0.56, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(wx - Math.cos(a) * r * 0.52, wy - Math.sin(a) * r * 0.52);
        ctx.lineTo(wx + Math.cos(a) * r * 0.52, wy + Math.sin(a) * r * 0.52);
        ctx.stroke();
      }
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(wx, wy, r * 0.18, 0, Math.PI * 2);
      ctx.fill();
    };
    drawWheel(82, 190, 24);
    drawWheel(190, 193, 18);
  } else {
    // Ground shadow
    ctx.fillStyle = 'rgba(15, 23, 42, 0.12)';
    ctx.beginPath();
    ctx.ellipse(134, 214, 82, 11, 0, 0, Math.PI * 2);
    ctx.fill();

    // Vertical corner posts
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(64, 64);
    ctx.lineTo(64, 182);
    ctx.moveTo(198, 92);
    ctx.lineTo(198, 182);
    // Curved tubular push handle on left
    ctx.moveTo(64, 64);
    ctx.quadraticCurveTo(50, 50, 36, 56);
    ctx.stroke();

    // Black handle grip
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(32, 58);
    ctx.lineTo(48, 52);
    ctx.stroke();

    // Top tray cargo: cardboard box + wrapped parcel
    ctx.fillStyle = '#d97706';
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 2.5;
    ctx.fillRect(82, 60, 56, 40);
    ctx.strokeRect(82, 60, 56, 40);
    ctx.fillStyle = '#fcd34d';
    ctx.fillRect(104, 60, 12, 40);
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#334155';
    ctx.fillRect(144, 70, 42, 30);
    ctx.strokeRect(144, 70, 42, 30);
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(144, 80, 42, 8);

    // Bottom tray cargo: supply bin
    ctx.fillStyle = '#94a3b8';
    ctx.strokeStyle = '#1e293b';
    ctx.fillRect(92, 126, 74, 34);
    ctx.strokeRect(92, 126, 74, 34);
    ctx.fillStyle = '#475569';
    ctx.fillRect(114, 134, 30, 6);

    // Two stainless steel shelf trays with raised lip
    ctx.fillStyle = '#cbd5e1';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 3;
    ctx.fillRect(58, 98, 148, 18);
    ctx.strokeRect(58, 98, 148, 18);
    ctx.fillStyle = '#e11d48';
    ctx.fillRect(60, 104, 144, 6);

    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(58, 158, 148, 18);
    ctx.strokeRect(58, 158, 148, 18);
    ctx.fillStyle = '#e11d48';
    ctx.fillRect(60, 164, 144, 6);

    // Four swivel caster wheels (2 front/rear visible + offset back pair for depth)
    const drawCaster = (cx: number, cy: number, offsetBack = false) => {
      ctx.fillStyle = '#475569';
      ctx.fillRect(cx - 5, cy - 22, 10, 14);
      ctx.fillStyle = offsetBack ? '#334155' : '#0f172a';
      ctx.beginPath();
      ctx.arc(cx, cy, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.arc(cx, cy, 6, 0, Math.PI * 2);
      ctx.fill();
    };
    drawCaster(84, 194, true);
    drawCaster(172, 194, true);
    drawCaster(70, 198, false);
    drawCaster(188, 198, false);
  }

  return c.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
}

const OverheadCameraRig: React.FC<{
  deviceId: string;
  liftType: DeviceTelemetry['liftType'];
  captureMapRef: React.MutableRefObject<Map<string, () => string | null>>;
}> = ({ deviceId, liftType, captureMapRef }) => {
  const { camera, gl, scene } = useThree();
  const spec = getLiftSpec(liftType);

  useEffect(() => {
    const span = Math.max(spec.width_cm, spec.depth_cm) / 100;
    // Steep ceiling-CCTV angle (~68 deg top-down) so 3D people, wheelchairs & suitcases read clearly to Qwen3-VL
    camera.position.set(0, span * 1.48 + 0.72, span * 0.62);
    camera.lookAt(0, 0.55, -0.1);
    camera.updateProjectionMatrix();
  }, [camera, spec.width_cm, spec.depth_cm]);

  useEffect(() => {
    const map = captureMapRef.current;
    map.set(deviceId, () => {
      try {
        gl.render(scene, camera);
        const src = gl.domElement;
        const size = 384;
        const off = document.createElement('canvas');
        off.width = size;
        off.height = size;
        const ctx = off.getContext('2d');
        if (!ctx) return null;
        // Center-crop square frame matching our 1:1 overhead camera feed
        const side = Math.min(src.width, src.height);
        const sx = Math.max(0, (src.width - side) / 2);
        const sy = Math.max(0, (src.height - side) / 2);
        ctx.drawImage(src, sx, sy, side, side, 0, 0, size, size);
        return off.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
      } catch {
        return null;
      }
    });
    return () => {
      map.delete(deviceId);
    };
  }, [camera, captureMapRef, deviceId, gl, scene]);

  return null;
};

const MultiBoxOverlay: React.FC<{
  objects: CabinDetectedObject[];
  hoveredIdx: number | null;
  simulated?: boolean;
}> = ({ objects, hoveredIdx, simulated }) => (
  <svg
    viewBox="0 0 100 100"
    preserveAspectRatio="none"
    className="pointer-events-none absolute inset-0 h-full w-full"
  >
    {objects.map((obj, idx) => {
      const [x1, y1, x2, y2] = obj.bbox_2d;
      const x = x1 / 10;
      const y = y1 / 10;
      const w = (x2 - x1) / 10;
      const h = (y2 - y1) / 10;
      const color = CATEGORY_COLORS[obj.category] ?? '#faf089';
      const isHighlighted = hoveredIdx === idx;
      const dimmed = hoveredIdx !== null && !isHighlighted;
      const cLen = Math.min(3.5, w * 0.28, h * 0.28);
      const label = `${obj.label.toUpperCase()} ${simulated ? '—' : Math.round(obj.confidence * 100)+'%'}${
        obj.extra_clearance_cm > 0 ? ` +${obj.extra_clearance_cm}cm` : ''
      }`;
      const labelW = Math.min(72, Math.max(18, label.length * 1.45 + 2));
      const labelY = y > 5 ? y - 4.2 : y + h + 0.5;

      return (
        <g key={`${obj.label}-${idx}`} opacity={dimmed ? 0.3 : 1}>
          {/* Clearance dashed envelope when extra clearance > 0 */}
          {obj.extra_clearance_cm > 0 && (
            <rect
              x={Math.max(0, x - 1.5)}
              y={Math.max(0, y - 1.5)}
              width={Math.min(100 - Math.max(0, x - 1.5), w + 3)}
              height={Math.min(100 - Math.max(0, y - 1.5), h + 3)}
              fill="none"
              stroke={color}
              strokeWidth={isHighlighted ? 0.65 : 0.45}
              strokeDasharray="1.8 1.5"
              opacity={0.75}
            />
          )}
          {/* Main bounding box */}
          <rect
            x={x}
            y={y}
            width={w}
            height={h}
            fill={color}
            fillOpacity={isHighlighted ? 0.2 : 0.08}
            stroke={color}
            strokeWidth={isHighlighted ? 1.15 : 0.7}
          />
          {/* Corner target brackets */}
          <path
            d={`M${x},${y + cLen} L${x},${y} L${x + cLen},${y} ` +
               `M${x + w - cLen},${y} L${x + w},${y} L${x + w},${y + cLen} ` +
               `M${x},${y + h - cLen} L${x},${y + h} L${x + cLen},${y + h} ` +
               `M${x + w - cLen},${y + h} L${x + w},${y + h} L${x + w},${y + h - cLen}`}
            fill="none"
            stroke={color}
            strokeWidth={isHighlighted ? 1.5 : 1.1}
          />
          {/* Label pill */}
          <rect
            x={Math.min(100 - labelW, x)}
            y={labelY}
            width={labelW}
            height={3.9}
            fill={color}
            stroke="#000"
            strokeWidth={0.3}
          />
          <text
            x={Math.min(100 - labelW, x) + 1}
            y={labelY + 2.8}
            fill="#111111"
            fontSize={2.3}
            fontWeight="bold"
            fontFamily="JetBrains Mono, monospace"
          >
            {label}
          </text>
        </g>
      );
    })}
  </svg>
);

export const BoundingBoxPreview: React.FC<{
  detection: QwenDetectionTelemetry;
  size?: 'sm' | 'lg';
}> = ({ detection, size = 'lg' }) => {
  const [x1, y1, x2, y2] = detection.bbox_2d ?? [180, 100, 820, 900];
  const imgSrc = detection.image_data_url || `data:image/png;base64,${suitcase}`;
  const isQwen = detection.provider === 'qwen';
  const boxColor = isQwen ? '#4ade80' : '#faf089';
  const bufferPct = Math.min(8, Math.max(2, (detection.extra_clearance_cm || 0) * 0.25));
  const bx = Math.max(0, x1 / 10 - bufferPct);
  const by = Math.max(0, y1 / 10 - bufferPct);
  const bw = Math.min(100 - bx, (x2 - x1) / 10 + bufferPct * 2);
  const bh = Math.min(100 - by, (y2 - y1) / 10 + bufferPct * 2);
  const confText =
    typeof detection.confidence === 'number' ? ` ${Math.round(detection.confidence * 100)}%` : '';

  const dimClass = size === 'sm' ? 'h-28 w-28' : 'h-48 w-48';

  return (
    <div className={`relative shrink-0 overflow-hidden border-2 border-ink bg-white ${dimClass}`}>
      <img
        src={imgSrc}
        alt={`Qwen detection: ${detection.object_label}`}
        className="h-full w-full object-contain"
      />
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full"
      >
        <rect
          x={bx}
          y={by}
          width={bw}
          height={bh}
          fill="rgba(250, 240, 137, 0.14)"
          stroke="#f59e0b"
          strokeWidth={size === 'sm' ? 1.2 : 0.8}
          strokeDasharray="2.5 2"
        />
        <rect
          x={x1 / 10}
          y={y1 / 10}
          width={(x2 - x1) / 10}
          height={(y2 - y1) / 10}
          fill={isQwen ? 'rgba(74, 222, 128, 0.12)' : 'rgba(250, 240, 137, 0.12)'}
          stroke={boxColor}
          strokeWidth={size === 'sm' ? 1.8 : 1.3}
        />
      </svg>

      <div
        className={`absolute left-1 top-1 max-w-[92%] truncate border border-black px-1 py-0.5 font-mono font-bold leading-none ${
          isQwen ? 'bg-emerald-400 text-ink' : 'bg-signal text-ink'
        } ${size === 'sm' ? 'text-[8px]' : 'text-[9px]'}`}
      >
        {detection.object_label.toUpperCase()}
        {confText} · +{detection.extra_clearance_cm}cm
      </div>

      <div
        className={`absolute inset-x-0 bottom-0 truncate bg-black/80 px-1 py-0.5 font-mono text-white/95 ${
          size === 'sm' ? 'text-[7px]' : 'text-[8px]'
        }`}
      >
        [{x1},{y1},{x2},{y2}] · {detection.bbox_source === 'qwen' ? 'QWEN BBOX' : (detection.bbox_source ?? 'EST').toUpperCase()}
      </div>
    </div>
  );
};

export const QwenVisionPanel: React.FC<QwenVisionPanelProps> = ({
  backendHealth,
  devices,
  selectedDevice,
  phoneLink,
  onSelectDevice,
  suspendWebGL = false,
  onScanComplete,
}) => {
  const [tab, setTab] = useState<VisionTab>('live_top');
  const [selectedScanId, setSelectedScanId] = useState<string | null>(null);
  const [selectedDetId, setSelectedDetId] = useState<string | null>(null);
  const [hoveredObjIdx, setHoveredObjIdx] = useState<number | null>(null);
  const [autoOverride, setAutoScan] = useState<boolean>();
  const autoScan = autoOverride ?? (!!phoneLink && backendHealth.qwenState === 'ready' &&
    (selectedDevice?.mode === 'mobile-vr-stereo' || selectedDevice?.mode === 'mobile-webxr'));
  const [testProp, setTestProp] = useState<TestPropKind>('suitcase');
  const [scanning, setScanning] = useState(false);
  const [scanningDeviceId, setScanningDeviceId] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanNotice, setScanNotice] = useState<string | null>(null);
  const [localScans, setLocalScans] = useState<Record<string, CabinScanResult>>({});
  const [localDet, setLocalDet] = useState<QwenDetectionTelemetry | null>(null);
  const captureMapRef = useRef<Map<string, () => string | null>>(new Map());
  const autoIdxRef = useRef(0);

  // Show up to 2 overhead ceiling cameras side-by-side (prioritizing VR headsets, then real players)
  const cameraDevices = useMemo(() => {
    const priority = (d: DeviceTelemetry) =>
      d.mode === 'mobile-vr-stereo' || d.mode === 'mobile-webxr'
        ? 0
        : !d.isSimulated
          ? 1
          : 2;
    const ordered = [...devices].sort(
      (a, b) =>
        priority(a) - priority(b) ||
        a.connectedAt - b.connectedAt ||
        a.deviceId.localeCompare(b.deviceId),
    );
    if (ordered.length <= 2) return ordered;
    if (selectedDevice) {
      const rest = ordered.filter((d) => d.deviceId !== selectedDevice.deviceId);
      return [selectedDevice, rest[0]].sort(
        (a, b) => a.connectedAt - b.connectedAt || a.deviceId.localeCompare(b.deviceId),
      );
    }
    return ordered.slice(0, 2);
  }, [devices, selectedDevice]);

  const selectedPropPreviewUrl = useMemo(
    () => `data:image/png;base64,${renderTestPropBase64(testProp)}`,
    [testProp],
  );

  const cabinScans = useMemo(() => {
    const map = new Map<string, CabinScanResult>();
    for (const s of Object.values(localScans)) {
      map.set(s.id, s);
    }
    for (const s of backendHealth.cabinScans) {
      map.set(s.id, s);
    }
    return Array.from(map.values()).sort((a, b) => b.timestamp_ms - a.timestamp_ms);
  }, [backendHealth.cabinScans, localScans]);

  const latestScanByDevice = useMemo(() => {
    const map = new Map<string, CabinScanResult>();
    for (const s of cabinScans) {
      if (s.device_id && !map.has(s.device_id)) {
        map.set(s.device_id, s);
      }
    }
    return map;
  }, [cabinScans]);

  const simulated = backendHealth.qwenState === 'disabled';
  const savedScan = useMemo(() => {
    if (!cabinScans.length) return null;
    if (selectedScanId) {
      const found = cabinScans.find((s) => s.id === selectedScanId);
      if (found) return found;
    }
    if (selectedDevice) {
      const byDev = latestScanByDevice.get(selectedDevice.deviceId);
      if (byDev) return byDev;
    }
    return cabinScans[0];
  }, [cabinScans, latestScanByDevice, selectedDevice, selectedScanId]);

  const activeScan = simulated ? (selectedDevice ? simulatedScan(selectedDevice) : null) : savedScan;
  const detections = useMemo(() => {
    const map = new Map<string, QwenDetectionTelemetry>();
    if (localDet) {
      map.set(localDet.id ?? 'local-det', localDet);
    }
    if (selectedDevice?.qwenDetection) {
      const d = selectedDevice.qwenDetection;
      map.set(d.id ?? `dev-${selectedDevice.deviceId}`, d);
    }
    for (const d of backendHealth.detections) {
      map.set(d.id ?? `srv-${d.timestamp_ms ?? Math.random()}`, d);
    }
    return Array.from(map.values()).sort(
      (a, b) => (b.timestamp_ms ?? 0) - (a.timestamp_ms ?? 0),
    );
  }, [backendHealth.detections, localDet, selectedDevice]);

  const activeDet = useMemo(() => {
    if (!detections.length) return null;
    if (selectedDetId) {
      const found = detections.find((d) => d.id === selectedDetId);
      if (found) return found;
    }
    return detections[0];
  }, [detections, selectedDetId]);

  const captureAndScanDevice = useCallback(async (dev: DeviceTelemetry): Promise<CabinScanResult> => {
    const fn = captureMapRef.current.get(dev.deviceId);
    if (!fn) {
      throw new Error(`Camera for ${dev.deviceName} is still initializing.`);
    }
    const pngBase64 = fn();
    if (!pngBase64) {
      throw new Error(`Failed to capture frame for ${dev.deviceName}.`);
    }
    const res = await fetch('/api/ai/detect-cabin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        image_png_base64: pngBase64,
        lift_type: dev.liftType,
        device_id: dev.deviceId,
        scenario_id: dev.scenarioId,
        floor: dev.currentFloor,
      }),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}${errBody ? `: ${errBody.slice(0, 140)}` : ''}`);
    }
    return (await res.json()) as CabinScanResult;
  }, []);

  const runCabinScan = useCallback(async (targetOverride?: DeviceTelemetry) => {
    const dev = targetOverride ?? selectedDevice ?? cameraDevices[0] ?? null;
    setScanError(null);
    setScanNotice(null);
    if (!backendHealth.online) {
      setScanError('FastAPI backend is offline — start it with python3 run_colab.py start.');
      return;
    }
    if (!dev) {
      setScanError('No active device selected — connect a player or click Launch 4-Device Demo Fleet.');
      return;
    }
    if (suspendWebGL) {
      setScanError('Close the 3D Spectator modal to capture from the overhead camera.');
      return;
    }
    setScanning(true);
    setScanningDeviceId(dev.deviceId);
    try {
      const json = await captureAndScanDevice(dev);
      setLocalScans((prev) => ({ ...prev, [dev.deviceId]: json }));
      setSelectedScanId(json.id);
      setScanNotice(
        `Scanned ${dev.deviceName} F${json.floor} · ${json.objects.length} object(s) in ${(json.latency_ms / 1000).toFixed(1)}s (${json.provider.toUpperCase()})`,
      );
      onScanComplete();
    } catch (e) {
      setScanError(e instanceof Error ? e.message : 'Overhead scan failed');
    } finally {
      setScanning(false);
      setScanningDeviceId(null);
    }
  }, [backendHealth.online, cameraDevices, captureAndScanDevice, onScanComplete, selectedDevice, suspendWebGL]);

  const runScanAllCameras = useCallback(async () => {
    if (cameraDevices.length <= 1) {
      await runCabinScan(cameraDevices[0]);
      return;
    }
    setScanError(null);
    setScanNotice(null);
    if (!backendHealth.online) {
      setScanError('FastAPI backend is offline — start it with python3 run_colab.py start.');
      return;
    }
    if (suspendWebGL) {
      setScanError('Close the 3D Spectator modal to capture from overhead cameras.');
      return;
    }
    setScanning(true);
    const summaries: string[] = [];
    try {
      for (const dev of cameraDevices) {
        setScanningDeviceId(dev.deviceId);
        const json = await captureAndScanDevice(dev);
        setLocalScans((prev) => ({ ...prev, [dev.deviceId]: json }));
        setSelectedScanId(json.id);
        summaries.push(`${dev.deviceName}: ${json.objects.length} obj (${(json.latency_ms / 1000).toFixed(1)}s)`);
      }
      setScanNotice(`Scanned ${cameraDevices.length} cams · ${summaries.join(' | ')}`);
      onScanComplete();
    } catch (e) {
      setScanError(e instanceof Error ? e.message : 'Dual camera scan failed');
    } finally {
      setScanning(false);
      setScanningDeviceId(null);
    }
  }, [backendHealth.online, cameraDevices, captureAndScanDevice, onScanComplete, runCabinScan, suspendWebGL]);

  // Pose packets arrive many times per second. Keep one stable scan clock.
  const tick = useRef<() => void>(() => {});
  tick.current = () => {
    if (document.hidden || scanning || !cameraDevices.length) return;
    const next = cameraDevices[autoIdxRef.current++ % cameraDevices.length];
    if (captureMapRef.current.has(next.deviceId) && next.backendStatus !== 'connecting')
      void runCabinScan(next);
  };
  const deviceId = selectedDevice?.deviceId;
  useEffect(() => {
    if (simulated || !autoScan || !backendHealth.online || !deviceId || suspendWebGL || tab === 'prop_triage') return;
    const first = window.setTimeout(() => tick.current(), 1800);
    const id = window.setInterval(() => tick.current(), 8000);
    return () => { window.clearTimeout(first); window.clearInterval(id); };
  }, [simulated, autoScan, backendHealth.online, deviceId, suspendWebGL, tab]);

  const runPropScan = useCallback(async (propOverride?: TestPropKind) => {
    const kind = propOverride ?? testProp;
    setScanError(null);
    setScanNotice(null);
    if (!backendHealth.online) {
      setScanError('FastAPI backend is offline — start it with python3 run_colab.py start.');
      return;
    }
    setScanning(true);
    try {
      const spec = TEST_PROPS[kind];
      const sprite_png_base64 = renderTestPropBase64(kind);
      const res = await fetch('/api/ai/triage-object', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          width_cm: spec.width_cm,
          height_cm: spec.height_cm,
          item: spec.item,
          sprite_png_base64,
        }),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status}${errBody ? `: ${errBody.slice(0, 140)}` : ''}`);
      }
      const json = (await res.json()) as QwenDetectionTelemetry;
      setLocalDet(json);
      if (json.id) setSelectedDetId(json.id);
      setScanNotice(
        `Scanned ${json.object_label} · +${json.extra_clearance_cm}cm in ${((json.latency_ms ?? 0) / 1000).toFixed(1)}s (${json.provider.toUpperCase()})`,
      );
      onScanComplete();
    } catch (e) {
      setScanError(e instanceof Error ? e.message : 'Prop scan failed');
    } finally {
      setScanning(false);
    }
  }, [backendHealth.online, onScanComplete, testProp]);

  return (
    <section className="border-b-2 border-ink bg-white px-4 py-3">
      {/* Header + Mode Tabs + Action Controls */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
          <ScanEye className="h-4 w-4 text-ink" />
          <strong className="tracking-tight">{simulated ? 'OVERHEAD CAMERA · SIMULATED DETECTIONS' : 'OVERHEAD CAMERA → QWEN3-VL → BOUNDING BOXES'}</strong>
          {!simulated && <span
            className={`border px-1.5 py-0.5 text-[10px] font-bold ${
              backendHealth.qwenState === 'ready'
                ? 'border-emerald-700 bg-emerald-200 text-emerald-950'
                : 'border-ink/30 bg-concrete text-ink/70'
            }`}
          >
            {backendHealth.qwenState ? `MODEL: ${backendHealth.qwenState.toUpperCase()}` : 'MODEL: OFFLINE'}
          </span>}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
          {/* View Tabs */}
          <div className="flex border border-ink font-mono text-[10px]">
            <button
              type="button"
              onClick={() => setTab('live_top')}
              className={`px-2 py-1 ${tab === 'live_top' ? 'bg-slatefloor text-signal' : 'bg-white hover:bg-black/5'}`}
            >
              Live Top Cam + BBox
            </button>
            <button
              type="button"
              hidden={simulated} onClick={() => setTab('input_frame')}
              className={`border-l border-ink px-2 py-1 ${tab === 'input_frame' ? 'bg-slatefloor text-signal' : 'bg-white hover:bg-black/5'}`}
            >
              Qwen Input Frame + BBox
            </button>
            <button
              type="button"
              hidden={simulated} onClick={() => setTab('prop_triage')}
              className={`border-l border-ink px-2 py-1 ${tab === 'prop_triage' ? 'bg-slatefloor text-signal' : 'bg-white hover:bg-black/5'}`}
            >
              Prop Triage
            </button>
          </div>

          {tab === 'prop_triage' ? (
            <>
              <select
                aria-label="Test prop for Qwen scan"
                value={testProp}
                disabled={scanning}
                onChange={(e) => {
                  const next = e.target.value as TestPropKind;
                  setTestProp(next);
                  if (backendHealth.online && !scanning) {
                    void runPropScan(next);
                  }
                }}
                className="border border-ink bg-concrete/40 px-2 py-1 font-mono text-[11px] font-bold disabled:opacity-50"
              >
                {(Object.keys(TEST_PROPS) as TestPropKind[]).map((k) => (
                  <option key={k} value={k}>
                    {TEST_PROPS[k].label} ({TEST_PROPS[k].width_cm}×{TEST_PROPS[k].height_cm}cm)
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={scanning || !backendHealth.online}
                onClick={() => void runPropScan()}
                className="swiss-btn flex items-center gap-1 bg-signal px-2.5 py-1 text-ink disabled:cursor-not-allowed disabled:opacity-40"
              >
                {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                {scanning ? 'Scanning…' : 'Scan Prop'}
              </button>
            </>
          ) : simulated ? <span className="px-2 text-xs font-bold">Live simulation · AI off</span> : (
            <>
              <button
                type="button"
                onClick={() => setAutoScan(!autoScan)}
                disabled={!backendHealth.online || !selectedDevice}
                className={`swiss-btn flex items-center gap-1 px-2 py-1 font-mono text-[10px] disabled:opacity-40 ${
                  autoScan ? 'bg-emerald-300 text-ink' : 'bg-white text-ink'
                }`}
              >
                <RefreshCw className={`h-3 w-3 ${autoScan ? 'animate-spin' : ''}`} />
                Auto 8s: {autoScan ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                disabled={scanning || !backendHealth.online || cameraDevices.length === 0 || suspendWebGL}
                onClick={() => void runScanAllCameras()}
                className="swiss-btn flex items-center gap-1 bg-signal px-2.5 py-1 text-ink disabled:cursor-not-allowed disabled:opacity-40"
              >
                {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
                {scanning
                  ? 'Detecting…'
                  : cameraDevices.length >= 2
                    ? 'Scan Both Cams with Qwen'
                    : 'Scan Top Camera with Qwen'}
              </button>
            </>
          )}
        </div>
      </div>

      {scanError && (
        <div className="mb-2 border border-red-600 bg-red-50 px-2.5 py-1 font-mono text-[10px] font-bold text-red-800">
          Qwen error: {scanError}
        </div>
      )}
      {scanNotice && !scanError && (
        <div className={`mb-2 border px-2.5 py-1 font-mono text-[10px] font-bold ${scanNotice.includes('FALLBACK')
          ? 'border-amber-700 bg-amber-50 text-amber-900' : 'border-emerald-700 bg-emerald-50 text-emerald-900'}`}>
          {scanNotice}
        </div>
      )}
      {!scanError && (!backendHealth.online || (tab !== 'prop_triage' && !selectedDevice)) && (
        <div className="mb-2 border border-amber-600/60 bg-amber-50 px-2.5 py-1 font-mono text-[10px] font-bold text-amber-900">
          {!backendHealth.online
            ? 'FastAPI backend offline — start Colab or local backend to enable Qwen scanning.'
            : 'No device selected — connect a player or click "Launch 4-Device Demo Fleet" to scan.'}
        </div>
      )}

      {/* TAB 1 & TAB 2: Dual Side-by-Side Overhead Ceiling Cameras (Shows BOTH Users!) + Frozen Input Frames */}
      {tab !== 'prop_triage' ? (
        <div className="flex flex-wrap items-start gap-4">
          {suspendWebGL ? (
            <div className="flex h-56 w-56 shrink-0 items-center justify-center border-2 border-ink bg-slatefloor p-4 text-center font-mono text-[11px] text-concrete/75">
              Overhead preview paused while 3D Spectator modal is open.
            </div>
          ) : cameraDevices.length === 0 ? (
            <div className="flex h-56 w-56 shrink-0 items-center justify-center border-2 border-ink bg-slatefloor p-4 text-center font-mono text-[11px] text-concrete/75">
              Connect players or click <strong>Launch 4-Device Demo Fleet</strong> to feed overhead ceiling cameras.
            </div>
          ) : (
            <div className="flex flex-wrap items-start gap-3">
              {cameraDevices.map((camDev, idx) => {
                const isSelected = selectedDevice?.deviceId === camDev.deviceId;
                const devScan = simulated ? simulatedScan(camDev) : latestScanByDevice.get(camDev.deviceId) ?? null;
                const isCamScanning = scanning && scanningDeviceId === camDev.deviceId;
                const boxObjects =
                  devScan && (tab !== 'live_top' || (devScan.floor === camDev.currentFloor &&
                    (!devScan.scenario_id || devScan.scenario_id === camDev.scenarioId))) ? devScan.objects : [];
                const dimClass = cameraDevices.length >= 2 ? 'h-56 w-56' : 'h-64 w-64';

                return (
                  <div
                    key={camDev.deviceId}
                    onClick={() => {
                      onSelectDevice(camDev.deviceId);
                      if (devScan) setSelectedScanId(devScan.id);
                    }}
                    className={`relative shrink-0 cursor-pointer overflow-hidden border-2 bg-slatefloor ${dimClass} ${
                      isSelected ? 'border-signal ring-2 ring-signal/60' : 'border-ink hover:border-signal/70'
                    }`}
                    title={`Click to inspect ${camDev.deviceName}`}
                  >
                    <Canvas
                      dpr={1}
                      gl={{
                        antialias: true,
                        preserveDrawingBuffer: true,
                        powerPreference: 'high-performance',
                        stencil: false,
                      }}
                      camera={{ fov: 52, near: 0.1, far: 40, position: [0, 3.8, 1.3] }}
                    >
                      <ElevatorWorld
                        liftType={camDev.liftType}
                        cameraMode="overhead_tof"
                        phase={camDev.phase}
                        currentFloor={camDev.currentFloor}
                        doorOpenProgress={camDev.doorOpenProgress}
                        preArrivalSec={camDev.preArrivalSec}
                        guidanceEnabled={camDev.guidanceEnabled}
                        lobbyStatus={camDev.lobbyStatus}
                        hallRequestSelected={null}
                        pressedFloors={[camDev.targetFloor]}
                        playerPersona={camDev.playerPersona}
                        playerXcm={camDev.playerXcm}
                        playerYcm={camDev.playerYcm}
                        playerYawRad={camDev.playerYawRad}
                        riders={camDev.riders}
                        shiftAssignments={camDev.shiftAssignments}
                        incomingSpot={camDev.incomingSpot}
                        clearCorridorPoly={camDev.clearCorridorPoly}
                        exitCorridorPoly={camDev.exitCorridorPoly}
                        externalLobbyState={camDev.externalLobbyState}
                        cabinShaftYOffsetM={camDev.cabinShaftYOffsetM ?? 0}
                        transomCarFloor={camDev.transomCarFloor ?? camDev.currentFloor}
                        playerInCabin={camDev.playerInCabin}
                        forceShowPlayerAvatar
                      />
                      <OverheadCameraRig
                        deviceId={camDev.deviceId}
                        liftType={camDev.liftType}
                        captureMapRef={captureMapRef}
                      />
                    </Canvas>
                    {tab === 'live_top' && (
                      <MultiBoxOverlay
                        simulated={simulated} objects={boxObjects}
                        hoveredIdx={isSelected ? hoveredObjIdx : null}
                      />
                    )}

                    {/* Layer frozen Qwen input frame + BBoxes over the live canvas (keeping canvas mounted!) */}
                    {tab === 'input_frame' && (
                      <div className="absolute inset-0 z-10 bg-slatefloor">
                        {devScan ? (
                          <>
                            <img
                              src={devScan.image_data_url}
                              alt={`Exact overhead frame sent to Qwen3-VL for ${camDev.deviceName}`}
                              className="h-full w-full bg-slatefloor object-contain"
                            />
                            <MultiBoxOverlay
                              objects={devScan.objects}
                              hoveredIdx={isSelected ? hoveredObjIdx : null}
                            />
                          </>
                        ) : (
                          <div className="flex h-full items-center justify-center p-3 text-center font-mono text-[10px] text-concrete/75">
                            No scan yet for {camDev.deviceName}.
                          </div>
                        )}
                      </div>
                    )}

                    {/* Top-left camera label */}
                    <div className="pointer-events-none absolute left-1 top-1 z-20 max-w-[82%] truncate border border-black bg-slatefloor/90 px-1.5 py-0.5 font-mono text-[9px] font-bold text-signal">
                      CAM {idx + 1} · {camDev.deviceName} · F{String(camDev.currentFloor).padStart(2, '0')}
                    </div>

                    {!simulated && <button
                      type="button"
                      disabled={scanning || !backendHealth.online}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectDevice(camDev.deviceId);
                        void runCabinScan(camDev);
                      }}
                      className="swiss-btn absolute bottom-1 right-1 z-20 flex items-center gap-1 bg-signal px-1.5 py-0.5 font-mono text-[9px] font-bold text-ink disabled:opacity-40"
                      title={`Scan ${camDev.deviceName} overhead camera`}
                    >
                      {isCamScanning ? (
                        <Loader2 className="h-2.5 w-2.5 animate-spin" />
                      ) : (
                        <Camera className="h-2.5 w-2.5" />
                      )}
                      {isCamScanning ? '…' : 'Scan'}
                    </button>}

                    {/* Bottom-left scan status pill */}
                    {devScan && (
                      <div className="pointer-events-none absolute bottom-1 left-1 z-20 border border-black bg-black/80 px-1 py-0.5 font-mono text-[8px] font-bold text-emerald-300">
                        {devScan.objects.length} OBJ · {devScan.provider.toUpperCase()}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Right: Structured Multi-Object Detection Table + Summary + Raw JSON */}
          <div className="max-h-64 min-w-[225px] flex-1 space-y-2 overflow-auto">
            {!activeScan ? (
              <div className="border border-dashed border-ink/40 bg-concrete/40 p-3 font-mono text-xs text-ink/75">
                {simulated ? 'Connect a player to see live rider positions and doorway status.' : autoScan ? <><strong>Automatic vision scan</strong><br/>The latest Qwen result will appear here. New frames are sampled every 8 seconds while the camera is available.</> : <>The live top-down camera shows exactly what the ceiling sensor sees. Click{' '}
                <strong>Scan Top Camera with Qwen</strong> to capture this exact frame, send it to{' '}
                <code>Qwen/Qwen3-VL-2B-Instruct</code>, and draw every detected bounding box directly on top of the view.</>}
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-3 border border-ink/25 bg-concrete/40 px-3 py-1.5 font-mono text-[11px]">
                  <span>
                    <strong className="mr-2">F{activeScan.floor} · {new Date(activeScan.timestamp_ms).toLocaleTimeString('en-GB')}</strong>
                    PROVIDER:{' '}
                    <strong className={activeScan.provider === 'qwen' ? 'text-emerald-700' : 'text-amber-700'}>
                      {activeScan.provider.toUpperCase()}
                    </strong>
                  </span>
                  <span>
                    OBJECTS: <strong>{activeScan.objects.length}</strong>
                  </span>
                  <span>
                    DOORWAY:{' '}
                    <strong
                      className={
                        activeScan.doorway_clear === true
                          ? 'text-emerald-700'
                          : activeScan.doorway_clear === false
                            ? 'text-red-700'
                            : 'text-ink/60'
                      }
                    >
                      {activeScan.doorway_clear === true
                        ? 'CLEAR'
                        : activeScan.doorway_clear === false
                          ? 'BLOCKED'
                          : 'N/A'}
                    </strong>
                  </span>
                  <span>
                    {simulated ? 'LIVE POSITIONS' : <>LATENCY: <strong>{activeScan.latency_ms}ms</strong></>}
                  </span>
                </div>

                {activeScan.summary && (
                  <div className="font-mono text-[11px] text-ink/85">
                    <strong>{simulated ? 'Simulation' : 'Qwen Summary'}</strong> {activeScan.summary}
                  </div>
                )}

                {activeScan.objects.length > 0 && (
                  <div className="max-h-32 overflow-y-auto border border-ink/25">
                    <table className="w-full text-left font-mono text-[10px]">
                      <thead className="sticky top-0 bg-slatefloor text-signal">
                        <tr>
                          <th className="px-2 py-1">Object</th>
                          <th className="px-2 py-1">Category</th>
                          <th className="px-2 py-1">bbox_2d (0–1000)</th>
                          <th className="px-2 py-1">Conf</th>
                          <th className="px-2 py-1">Buffer</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-ink/15 bg-white">
                        {activeScan.objects.map((obj, idx) => (
                          <tr
                            key={`${obj.label}-${idx}`}
                            onMouseEnter={() => setHoveredObjIdx(idx)}
                            onMouseLeave={() => setHoveredObjIdx(null)}
                            className={`cursor-pointer ${hoveredObjIdx === idx ? 'bg-signal/40' : 'hover:bg-concrete/60'}`}
                          >
                            <td className="px-2 py-1 font-bold">{obj.label}</td>
                            <td className="px-2 py-1">
                              <span
                                className="inline-block border border-black/40 px-1 py-0.5 text-[9px] font-bold"
                                style={{ backgroundColor: CATEGORY_COLORS[obj.category] ?? '#e5e7eb' }}
                              >
                                {obj.category}
                              </span>
                            </td>
                            <td className="px-2 py-1">[{obj.bbox_2d.join(', ')}]</td>
                            <td className="px-2 py-1">{simulated ? '—' : Math.round(obj.confidence * 100)+'%'}</td>
                            <td className="px-2 py-1 font-bold">+{obj.extra_clearance_cm}cm</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <pre className="max-h-16 overflow-x-auto border border-ink/20 bg-slatefloor px-2.5 py-1 font-mono text-[10px] text-emerald-300">
                  {JSON.stringify({
                    provider: activeScan.provider,
                    doorway_clear: activeScan.doorway_clear,
                    latency_ms: activeScan.latency_ms,
                    objects: activeScan.objects,
                  })}
                </pre>

                {cabinScans.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1 font-mono text-[10px]">
                    <span className="mr-1 font-bold text-ink/60">SCANS:</span>
                    {cabinScans.slice(0, 6).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSelectedScanId(s.id)}
                        className={`border px-1.5 py-0.5 font-bold ${
                          activeScan.id === s.id
                            ? 'border-ink bg-slatefloor text-signal'
                            : 'border-ink/30 bg-white text-ink hover:border-ink'
                        }`}
                      >
                        F{s.floor} · {s.objects.length} obj ({s.provider})
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
          <aside className="h-64 min-w-[300px] flex-[1.45] overflow-hidden border-2 border-ink bg-slatefloor">
            {selectedDevice && !suspendWebGL ?
              <PhoneMirror live={selectedDevice} /> :
              <div className="flex h-full items-center justify-center gap-4 p-3 text-concrete">
                {phoneLink && !suspendWebGL && <QRCodeSVG className="shrink-0" value={phoneLink} size={158} marginSize={4}/>}
                <div className="max-w-[180px]">
                  <div className="font-mono text-xs font-bold tracking-widest text-signal">PLAYER VIEW</div>
                  <div className="mt-2 text-sm font-bold">{suspendWebGL ? 'Spectator open' : phoneLink ? 'Scan to join VR' : 'Waiting for a player'}</div>
                  {phoneLink && !suspendWebGL && <div className="mt-2 text-xs">Hold the iPhone sideways and tap to enter with sound.</div>}
                </div>
              </div>}
          </aside>
        </div>
      ) : scanning ? (
        <div className="flex flex-wrap items-start gap-4">
          <div className="relative h-48 w-48 shrink-0 overflow-hidden border-2 border-ink bg-white">
            <img
              src={selectedPropPreviewUrl}
              alt={`Scanning ${TEST_PROPS[testProp].label}`}
              className="h-full w-full object-contain opacity-80"
            />
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-slatefloor/70 p-2 text-center font-mono text-[10px] font-bold text-signal">
              <Loader2 className="h-5 w-5 animate-spin" />
              <span>SCANNING {TEST_PROPS[testProp].label.toUpperCase()} WITH QWEN3-VL…</span>
            </div>
          </div>
          <div className="min-w-[240px] flex-1 border border-dashed border-ink/40 bg-concrete/40 p-3 font-mono text-xs text-ink/80">
            Sending <strong>{TEST_PROPS[testProp].label}</strong> ({TEST_PROPS[testProp].width_cm}×{TEST_PROPS[testProp].height_cm}cm) sprite to <code>/api/ai/triage-object</code> for classification and bounding box grounding…
          </div>
        </div>
      ) : !activeDet ? (
        <div className="flex flex-wrap items-start gap-4">
          <div className="relative h-48 w-48 shrink-0 overflow-hidden border-2 border-ink bg-white">
            <img
              src={selectedPropPreviewUrl}
              alt={`Preview: ${TEST_PROPS[testProp].label}`}
              className="h-full w-full object-contain"
            />
            <div className="pointer-events-none absolute left-1 top-1 border border-black bg-slatefloor/90 px-1.5 py-0.5 font-mono text-[9px] font-bold text-signal">
              PREVIEW · READY
            </div>
          </div>
          <div className="min-w-[240px] flex-1 space-y-2.5 border border-dashed border-ink/40 bg-concrete/40 p-3 font-mono text-xs text-ink/75">
            <div>
              Selected prop: <strong>{TEST_PROPS[testProp].label}</strong> ({TEST_PROPS[testProp].width_cm}×{TEST_PROPS[testProp].height_cm}cm). Pick any prop from the dropdown to scan automatically, or click below.
            </div>
            <button
              type="button"
              disabled={!backendHealth.online}
              onClick={() => void runPropScan()}
              className="swiss-btn inline-flex items-center gap-1.5 bg-signal px-3 py-1.5 text-[11px] font-bold text-ink disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Scan {TEST_PROPS[testProp].label} with Qwen
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-start gap-4">
          <BoundingBoxPreview detection={activeDet} size="lg" />
          <div className="min-w-[240px] flex-1 space-y-2">
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 border border-ink/25 bg-concrete/40 p-2.5 font-mono text-[11px] sm:grid-cols-3">
              <div>
                <span className="text-ink/55">PROVIDER</span>
                <div className={`font-bold ${activeDet.provider === 'qwen' ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {activeDet.provider.toUpperCase()}
                  {activeDet.fallback_reason ? ` (${activeDet.fallback_reason})` : ''}
                </div>
              </div>
              <div>
                <span className="text-ink/55">CLASS</span>
                <div className="font-bold">{activeDet.object_label}</div>
              </div>
              <div>
                <span className="text-ink/55">CONFIDENCE</span>
                <div className="font-bold">
                  {typeof activeDet.confidence === 'number'
                    ? `${Math.round(activeDet.confidence * 100)}%`
                    : '—'}
                </div>
              </div>
              <div>
                <span className="text-ink/55">BBOX (0–1000)</span>
                <div className="font-bold">
                  [{activeDet.bbox_2d?.join(', ') ?? '180, 100, 820, 900'}]
                </div>
              </div>
              <div>
                <span className="text-ink/55">BUFFER / ZONE</span>
                <div className="font-bold">
                  +{activeDet.extra_clearance_cm}cm · {activeDet.preferred_zone ?? 'back_corner'}
                </div>
              </div>
              <div>
                <span className="text-ink/55">LATENCY / SIZE</span>
                <div className="font-bold">
                  {activeDet.latency_ms ?? 0}ms · {activeDet.width_cm ?? 45}×{activeDet.height_cm ?? 35}cm
                </div>
              </div>
            </div>
            {activeDet.quiet_lobby_cue && (
              <div className="font-mono text-[11px] text-ink/80">
                <strong>Guidance Cue:</strong> {activeDet.quiet_lobby_cue}
              </div>
            )}
            <pre className="max-h-16 overflow-x-auto border border-ink/20 bg-slatefloor px-2.5 py-1 font-mono text-[10px] text-emerald-300">
              {JSON.stringify({
                provider: activeDet.provider,
                item: activeDet.item,
                object_label: activeDet.object_label,
                bbox_2d: activeDet.bbox_2d,
                bbox_source: activeDet.bbox_source,
                confidence: activeDet.confidence,
                extra_clearance_cm: activeDet.extra_clearance_cm,
                latency_ms: activeDet.latency_ms,
              })}
            </pre>
            {detections.length > 1 && (
              <div className="flex flex-wrap items-center gap-1 pt-0.5 font-mono text-[10px]">
                <span className="mr-1 font-bold text-ink/60">RECENT:</span>
                {detections.slice(0, 6).map((d, idx) => (
                  <button
                    key={d.id ?? idx}
                    type="button"
                    onClick={() => setSelectedDetId(d.id ?? null)}
                    className={`border px-1.5 py-0.5 font-bold ${
                      activeDet.id === d.id
                        ? 'border-ink bg-slatefloor text-signal'
                        : 'border-ink/30 bg-white text-ink hover:border-ink'
                    }`}
                  >
                    {d.object_label} +{d.extra_clearance_cm}cm
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
