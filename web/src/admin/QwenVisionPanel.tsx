import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

interface QwenVisionPanelProps {
  backendHealth: BackendHealthSnapshot;
  selectedDevice: DeviceTelemetry | null;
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
    ctx.fillStyle = '#e5dcc5';
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 4;
    ctx.fillRect(36, 160, 184, 52);
    ctx.strokeRect(36, 160, 184, 52);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(56, 68, 46, 92);
    ctx.strokeRect(56, 68, 46, 92);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(114, 96, 44, 64);
    ctx.strokeRect(114, 96, 44, 64);
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(166, 120, 38, 40);
    ctx.strokeRect(166, 120, 38, 40);
  } else if (kind === 'stroller') {
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(64, 70);
    ctx.lineTo(106, 160);
    ctx.lineTo(188, 160);
    ctx.stroke();
    ctx.fillStyle = '#0ea5e9';
    ctx.beginPath();
    ctx.moveTo(96, 98);
    ctx.lineTo(180, 98);
    ctx.lineTo(170, 156);
    ctx.lineTo(106, 156);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.arc(106, 182, 20, 0, Math.PI * 2);
    ctx.arc(182, 182, 20, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = '#f43f5e';
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 5;
    ctx.fillRect(52, 86, 152, 22);
    ctx.strokeRect(52, 86, 152, 22);
    ctx.fillRect(52, 146, 152, 22);
    ctx.strokeRect(52, 146, 152, 22);
    ctx.beginPath();
    ctx.moveTo(52, 48);
    ctx.lineTo(52, 188);
    ctx.moveTo(204, 86);
    ctx.lineTo(204, 188);
    ctx.stroke();
    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.arc(72, 198, 14, 0, Math.PI * 2);
    ctx.arc(184, 198, 14, 0, Math.PI * 2);
    ctx.fill();
  }

  return c.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
}

const OverheadCameraRig: React.FC<{
  liftType: DeviceTelemetry['liftType'];
  captureRef: React.MutableRefObject<(() => string | null) | null>;
}> = ({ liftType, captureRef }) => {
  const { camera, gl, scene } = useThree();
  const spec = getLiftSpec(liftType);

  useEffect(() => {
    const span = Math.max(spec.width_cm, spec.depth_cm) / 100;
    camera.position.set(0, span * 1.95 + 0.85, 0.01);
    camera.lookAt(0, 0.35, 0);
    camera.updateProjectionMatrix();
  }, [camera, spec.width_cm, spec.depth_cm]);

  useEffect(() => {
    captureRef.current = () => {
      try {
        gl.render(scene, camera);
        const src = gl.domElement;
        const size = 448;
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
    };
    return () => {
      captureRef.current = null;
    };
  }, [camera, captureRef, gl, scene]);

  return null;
};

const MultiBoxOverlay: React.FC<{
  objects: CabinDetectedObject[];
  hoveredIdx: number | null;
}> = ({ objects, hoveredIdx }) => (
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
      const label = `${obj.label.toUpperCase()} ${Math.round(obj.confidence * 100)}%${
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
  selectedDevice,
  suspendWebGL = false,
  onScanComplete,
}) => {
  const [tab, setTab] = useState<VisionTab>('live_top');
  const [selectedScanId, setSelectedScanId] = useState<string | null>(null);
  const [selectedDetId, setSelectedDetId] = useState<string | null>(null);
  const [hoveredObjIdx, setHoveredObjIdx] = useState<number | null>(null);
  const [autoScan, setAutoScan] = useState(false);
  const [testProp, setTestProp] = useState<TestPropKind>('suitcase');
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [localScan, setLocalScan] = useState<CabinScanResult | null>(null);
  const captureRef = useRef<(() => string | null) | null>(null);

  const cabinScans = useMemo(() => {
    const map = new Map<string, CabinScanResult>();
    if (localScan) map.set(localScan.id, localScan);
    for (const s of backendHealth.cabinScans) {
      map.set(s.id, s);
    }
    return Array.from(map.values()).sort((a, b) => b.timestamp_ms - a.timestamp_ms);
  }, [backendHealth.cabinScans, localScan]);

  const activeScan = useMemo(() => {
    if (!cabinScans.length) return null;
    if (selectedScanId) {
      const found = cabinScans.find((s) => s.id === selectedScanId);
      if (found) return found;
    }
    return cabinScans[0];
  }, [cabinScans, selectedScanId]);

  const detections = useMemo(() => {
    const map = new Map<string, QwenDetectionTelemetry>();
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
  }, [backendHealth.detections, selectedDevice]);

  const activeDet = useMemo(() => {
    if (!detections.length) return null;
    if (selectedDetId) {
      const found = detections.find((d) => d.id === selectedDetId);
      if (found) return found;
    }
    return detections[0];
  }, [detections, selectedDetId]);

  const runCabinScan = useCallback(async () => {
    if (!captureRef.current || !selectedDevice || !backendHealth.online) return;
    const pngBase64 = captureRef.current();
    if (!pngBase64) {
      setScanError('Overhead camera frame not ready yet.');
      return;
    }
    setScanning(true);
    setScanError(null);
    try {
      const res = await fetch('/api/ai/detect-cabin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          image_png_base64: pngBase64,
          lift_type: selectedDevice.liftType,
          device_id: selectedDevice.deviceId,
          scenario_id: selectedDevice.scenarioId,
          floor: selectedDevice.currentFloor,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as CabinScanResult;
      setLocalScan(json);
      setSelectedScanId(json.id);
      onScanComplete();
    } catch (e) {
      setScanError(e instanceof Error ? e.message : 'Overhead scan failed');
    } finally {
      setScanning(false);
    }
  }, [backendHealth.online, onScanComplete, selectedDevice]);

  useEffect(() => {
    if (!autoScan || !backendHealth.online || !selectedDevice || suspendWebGL) return;
    const id = window.setInterval(() => {
      if (!scanning) void runCabinScan();
    }, 8000);
    return () => window.clearInterval(id);
  }, [autoScan, backendHealth.online, runCabinScan, scanning, selectedDevice, suspendWebGL]);

  const runPropScan = async () => {
    setScanning(true);
    setScanError(null);
    try {
      const spec = TEST_PROPS[testProp];
      const sprite_png_base64 = renderTestPropBase64(testProp);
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
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as QwenDetectionTelemetry;
      if (json.id) setSelectedDetId(json.id);
      onScanComplete();
    } catch (e) {
      setScanError(e instanceof Error ? e.message : 'Prop scan failed');
    } finally {
      setScanning(false);
    }
  };

  const scanMatchesDevice =
    activeScan && (!selectedDevice || !activeScan.device_id || activeScan.device_id === selectedDevice.deviceId);
  const liveOverlayObjects = scanMatchesDevice ? activeScan.objects : [];

  return (
    <section className="border-b-2 border-ink bg-white px-4 py-3">
      {/* Header + Mode Tabs + Action Controls */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
          <ScanEye className="h-4 w-4 text-ink" />
          <strong className="tracking-tight">OVERHEAD CAMERA → QWEN3-VL → BOUNDING BOXES</strong>
          <span
            className={`border px-1.5 py-0.5 text-[10px] font-bold ${
              backendHealth.qwenState === 'ready'
                ? 'border-emerald-700 bg-emerald-200 text-emerald-950'
                : 'border-ink/30 bg-concrete text-ink/70'
            }`}
          >
            {backendHealth.qwenState ? `MODEL: ${backendHealth.qwenState.toUpperCase()}` : 'MODEL: OFFLINE'}
          </span>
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
              onClick={() => setTab('input_frame')}
              className={`border-l border-ink px-2 py-1 ${tab === 'input_frame' ? 'bg-slatefloor text-signal' : 'bg-white hover:bg-black/5'}`}
            >
              Qwen Input Frame + BBox
            </button>
            <button
              type="button"
              onClick={() => setTab('prop_triage')}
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
                onChange={(e) => setTestProp(e.target.value as TestPropKind)}
                className="border border-ink bg-concrete/40 px-2 py-1 font-mono text-[11px] font-bold"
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
                onClick={runPropScan}
                className="swiss-btn flex items-center gap-1 bg-signal px-2.5 py-1 text-ink disabled:cursor-not-allowed disabled:opacity-40"
              >
                {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                {scanning ? 'Scanning…' : 'Scan Prop'}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setAutoScan((v) => !v)}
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
                disabled={scanning || !backendHealth.online || !selectedDevice || suspendWebGL}
                onClick={() => void runCabinScan()}
                className="swiss-btn flex items-center gap-1 bg-signal px-2.5 py-1 text-ink disabled:cursor-not-allowed disabled:opacity-40"
              >
                {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
                {scanning ? 'Detecting…' : 'Scan Top Camera with Qwen'}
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

      {/* TAB 1 & TAB 2: Overhead Ceiling Camera + Exact Frozen Input Frame with Multi-Object BBoxes */}
      {tab !== 'prop_triage' ? (
        <div className="flex flex-wrap items-start gap-4">
          {/* Square 256×256 Top-Down View + BBox SVG Overlay */}
          <div className="relative h-64 w-64 shrink-0 overflow-hidden border-2 border-ink bg-slatefloor">
            {tab === 'live_top' ? (
              suspendWebGL ? (
                <div className="flex h-full items-center justify-center p-4 text-center font-mono text-[11px] text-concrete/75">
                  Overhead preview paused while 3D Spectator modal is open.
                </div>
              ) : !selectedDevice ? (
                <div className="flex h-full items-center justify-center p-4 text-center font-mono text-[11px] text-concrete/75">
                  Connect a device or click <strong>Launch 4-Device Demo Fleet</strong> to feed the overhead ceiling camera.
                </div>
              ) : (
                <>
                  <Canvas
                    dpr={1}
                    gl={{
                      antialias: true,
                      preserveDrawingBuffer: true,
                      powerPreference: 'high-performance',
                      stencil: false,
                    }}
                    camera={{ fov: 50, near: 0.1, far: 40, position: [0, 4.0, 0.01] }}
                  >
                    <ElevatorWorld
                      liftType={selectedDevice.liftType}
                      cameraMode="overhead_tof"
                      phase={selectedDevice.phase}
                      currentFloor={selectedDevice.currentFloor}
                      doorOpenProgress={selectedDevice.doorOpenProgress}
                      preArrivalSec={selectedDevice.preArrivalSec}
                      guidanceEnabled={selectedDevice.guidanceEnabled}
                      lobbyStatus={selectedDevice.lobbyStatus}
                      hallRequestSelected={null}
                      pressedFloors={[selectedDevice.targetFloor]}
                      playerPersona={selectedDevice.playerPersona}
                      playerXcm={selectedDevice.playerXcm}
                      playerYcm={selectedDevice.playerYcm}
                      playerYawRad={selectedDevice.playerYawRad}
                      riders={selectedDevice.riders}
                      shiftAssignments={selectedDevice.shiftAssignments}
                      incomingSpot={selectedDevice.incomingSpot}
                      clearCorridorPoly={selectedDevice.clearCorridorPoly}
                      exitCorridorPoly={selectedDevice.exitCorridorPoly}
                      externalLobbyState={selectedDevice.externalLobbyState}
                      cabinShaftYOffsetM={selectedDevice.cabinShaftYOffsetM ?? 0}
                      transomCarFloor={selectedDevice.transomCarFloor ?? selectedDevice.currentFloor}
                      playerInCabin={selectedDevice.playerInCabin}
                      forceShowPlayerAvatar
                    />
                    <OverheadCameraRig liftType={selectedDevice.liftType} captureRef={captureRef} />
                  </Canvas>
                  <MultiBoxOverlay objects={liveOverlayObjects} hoveredIdx={hoveredObjIdx} />
                </>
              )
            ) : activeScan ? (
              <>
                <img
                  src={activeScan.image_data_url}
                  alt="Exact overhead frame sent to Qwen3-VL"
                  className="h-full w-full object-contain bg-slatefloor"
                />
                <MultiBoxOverlay objects={activeScan.objects} hoveredIdx={hoveredObjIdx} />
              </>
            ) : (
              <div className="flex h-full items-center justify-center p-4 text-center font-mono text-[11px] text-concrete/75">
                No frozen Qwen input frame yet. Click <strong>Scan Top Camera with Qwen</strong>.
              </div>
            )}

            {/* Corner overlay caption */}
            <div className="pointer-events-none absolute left-1 top-1 border border-black bg-slatefloor/90 px-1.5 py-0.5 font-mono text-[9px] font-bold text-signal">
              {tab === 'live_top'
                ? selectedDevice
                  ? `LIVE TOP CAM · ${selectedDevice.liftType.toUpperCase()} F${String(selectedDevice.currentFloor).padStart(2, '0')}`
                  : 'LIVE TOP CAM · IDLE'
                : activeScan
                  ? `QWEN INPUT · ${activeScan.provider.toUpperCase()} · ${activeScan.objects.length} OBJ`
                  : 'QWEN INPUT · EMPTY'}
            </div>
          </div>

          {/* Right: Structured Multi-Object Detection Table + Summary + Raw JSON */}
          <div className="min-w-[260px] flex-1 space-y-2">
            {!activeScan ? (
              <div className="border border-dashed border-ink/40 bg-concrete/40 p-3 font-mono text-xs text-ink/75">
                The live top-down camera shows exactly what the ceiling sensor sees. Click{' '}
                <strong>Scan Top Camera with Qwen</strong> to capture this exact frame, send it to{' '}
                <code>Qwen/Qwen3-VL-2B-Instruct</code>, and draw every detected bounding box directly on top of the view.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-3 border border-ink/25 bg-concrete/40 px-3 py-1.5 font-mono text-[11px]">
                  <span>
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
                    LATENCY: <strong>{activeScan.latency_ms}ms</strong>
                  </span>
                </div>

                {activeScan.summary && (
                  <div className="font-mono text-[11px] text-ink/85">
                    <strong>Qwen Summary:</strong> {activeScan.summary}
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
                            <td className="px-2 py-1">{Math.round(obj.confidence * 100)}%</td>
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
        </div>
      ) : !activeDet ? (
        <div className="border border-dashed border-ink/40 bg-concrete/40 px-3 py-3 font-mono text-xs text-ink/75">
          No single-prop triage detections yet. Click <strong>Scan Prop</strong> above to test a suitcase, fragile model, stroller, or cart.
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
