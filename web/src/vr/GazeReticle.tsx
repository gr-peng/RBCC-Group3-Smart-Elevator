import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { deriveNextAction, useGameStore } from '../store/useGameStore';
import { getLiftSpec } from '../engine/liftSpecs';
import { threeToCm } from '../types/contract';

export interface GazeState {
  targetLabel: string | null;
  progress: number; // 0..1
}

interface GazeReticleProps {
  enabled: boolean;
  practicing?: boolean;
  isBlocked?: () => boolean;
  dwellSeconds?: number;
  onGazeStateChange?: (state: GazeState) => void;
}

const RETICLE_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Crisp 3D camera-mounted reticle + radial dwell progress ring rendered INSIDE the stereo
// barrel-distortion pass (matching VR_Video_Streamer_Mac so both eyes fuse cleanly!).
const RETICLE_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  uniform float uProgress;
  uniform float uHovering;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);

    // Keep the dot and progress legible over bright tiles and dark buttons.
    float dotMask = 1.0 - smoothstep(0.14, 0.22, r);
    float dotEdge = 1.0 - smoothstep(0.28, 0.36, r);
    float ringBand = (1.0 - smoothstep(0.84, 0.90, r)) * smoothstep(0.58, 0.64, r);
    float ringEdge = (1.0 - smoothstep(0.94, 1.0, r)) * smoothstep(0.46, 0.53, r);

    // Clockwise sweep from 12 o'clock
    float angle = atan(p.x, p.y); // -PI..PI, 0 at top
    float normAngle = mod(angle, 6.2831853) / 6.2831853;
    float sweep = step(normAngle, uProgress);

    vec3 yellow = vec3(0.98, 0.94, 0.54); // #FAF089
    vec3 dark = vec3(0.005, 0.005, 0.007);

    float activeRing = ringBand * sweep * step(0.01, uProgress);
    float alpha = max(dotEdge, ringEdge * uHovering * 0.96);
    if (alpha < 0.02) discard;

    vec3 col = mix(dark, yellow, clamp(dotMask + activeRing, 0.0, 1.0));
    gl_FragColor = vec4(col, alpha);
  }
`;

// Project the active target into headset space. The arrow and halo go through
// the same stereo pass as the reticle, even for a target hidden by another rider.
function makeGuide() {
  const group = new THREE.Group();
  const yellow = new THREE.MeshBasicMaterial({color: '#ffed45', transparent: true,
    toneMapped: false, depthWrite: false, depthTest: false});
  const ink = yellow.clone();
  ink.color.set('#111318');
  const halo = new THREE.Group();
  const arrow = new THREE.Group();
  const buttonArrow = new THREE.Group();
  group.add(halo, arrow, buttonArrow);
  // A full shaft and dark outline stay legible against the lobby and the cabin.
  // Draw the outline as a separate shape so the shaft has a uniform border.
  function pointerShape(edge: number) {
    const path = new THREE.Shape();
    path.moveTo(0, .14 + edge);
    path.lineTo(-.115 - edge, .008 - edge);
    path.lineTo(-.041 - edge, .008 - edge);
    path.lineTo(-.041 - edge, -.13 - edge);
    path.lineTo(.041 + edge, -.13 - edge);
    path.lineTo(.041 + edge, .008 - edge);
    path.lineTo(.115 + edge, .008 - edge);
    path.closePath();
    return new THREE.ShapeGeometry(path);
  }
  const chevron = new THREE.Shape();
  chevron.moveTo(0,.062);
  chevron.lineTo(-.075,-.02);
  chevron.lineTo(-.053,-.044);
  chevron.lineTo(0,.013);
  chevron.lineTo(.053,-.044);
  chevron.lineTo(.075,-.02);
  chevron.closePath();
  const shape = new THREE.ShapeGeometry(chevron);
  for (const [layer, material] of [ink, yellow].entries()) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(layer ? .79 : .70, layer ? .94 : 1, 48), material);
    const pointer = new THREE.Mesh(shape, material);
    pointer.scale.setScalar(layer ? 1 : 1.35);
    ring.renderOrder = 990 + layer;
    pointer.renderOrder = 992 + layer;
    const buttonPointer = new THREE.Mesh(pointerShape(layer ? 0 : .019), material);
    buttonPointer.renderOrder = 992 + layer;
    buttonArrow.add(buttonPointer);
    halo.add(ring);
    arrow.add(pointer);
  }
  group.visible = false;
  return {group, arrow, buttonArrow, halo, dispose() {
    shape.dispose();
    buttonArrow.children.forEach(child => (child as THREE.Mesh).geometry.dispose());
    halo.children.forEach(child => (child as THREE.Mesh).geometry.dispose());
    ink.dispose();
    yellow.dispose();
  }};
}

export const GazeReticle: React.FC<GazeReticleProps> = ({
  enabled, practicing, isBlocked, dwellSeconds = 1, onGazeStateChange,
}) => {
  const { camera, scene } = useThree();
  const guide = useMemo(makeGuide, []);
  const point = useMemo(() => new THREE.Vector3(), []);
  const aim = useMemo(() => new THREE.Vector3(), []);
  const targets = useRef<THREE.Object3D[]>([]);
  const floors = useRef<THREE.Object3D[]>([]);
  const floorRay = useMemo(() => new THREE.Raycaster(undefined, undefined, .5, 4.2), []);
  const lastAim = useRef<THREE.Vector3 | null>(null);
  const floorMarker = useMemo(() => {
    const marker = new THREE.Mesh(
      new THREE.RingGeometry(.135, .165, 48),
      new THREE.MeshBasicMaterial({color: '#ffed45', toneMapped: false, depthWrite: false}),
    );
    marker.rotation.x = -Math.PI / 2;
    marker.visible = false;
    return marker;
  }, []);
  const lastStep = useRef('');
  const currentTargetRef = useRef<THREE.Object3D | null>(null);
  const dwellRef = useRef(0);
  const firedRef = useRef(false);
  const lastReportRef = useRef<GazeState>({ targetLabel: null, progress: 0 });

  // Build 3D camera-mounted reticle plane
  const reticleMesh = useMemo(() => {
    const geo = new THREE.PlaneGeometry(0.13, 0.13);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uProgress: { value: 0 },
        uHovering: { value: 0 },
      },
      vertexShader: RETICLE_VERTEX,
      fragmentShader: RETICLE_FRAGMENT,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, 0, -1.35);
    mesh.renderOrder = 999;
    mesh.frustumCulled = false;
    return mesh;
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const attached = !camera.parent;
    if (attached) scene.add(camera);
    scene.add(floorMarker);
    camera.add(reticleMesh, guide.group);
    return () => {
      scene.remove(floorMarker);
      camera.remove(reticleMesh, guide.group);
      if (attached) scene.remove(camera);
    };
  }, [enabled, camera, scene, reticleMesh, guide, floorMarker]);

  useEffect(() => () => {
    reticleMesh.geometry.dispose();
    reticleMesh.material.dispose();
    floorMarker.geometry.dispose();
    floorMarker.material.dispose();
    guide.dispose();
  }, [reticleMesh, guide, floorMarker]);

  useFrame(({clock}, dt) => {
    if (!enabled) return;
    const gs = useGameStore.getState();
    const kind = deriveNextAction(gs);
    const action = practicing ? 'practice' : gs.task?.action === 'rotate' ? 'rotate' :
      kind === 'glide' || (kind === 'shift' && gs.task) ? 'move' : kind;
    const blocked = document.hidden || gs.paused || gs.restartPending ||
      gs.phase === 'debrief' || !!gs.snapTarget || gs.task?.moving || isBlocked?.() || dt > .4;
    const step = [gs.runNumber, gs.scenario.id, practicing ? 'intro' : gs.phase, gs.task?.index, action, gs.liftType].join('/');
    const mat = reticleMesh.material;
    reticleMesh.visible = !blocked;
    guide.group.visible = false;
    floorMarker.visible = false;
    const report = (targetLabel: string | null, progress: number) => {
      const last = lastReportRef.current;
      if (last.targetLabel !== targetLabel || Math.abs(progress - last.progress) >= .05 ||
          (progress === 1 && last.progress !== 1)) {
        lastReportRef.current = {targetLabel, progress};
        onGazeStateChange?.(lastReportRef.current);
      }
    };
    if (step !== lastStep.current || blocked) {
      if (gs.restartPending || gs.phase === 'debrief') lastAim.current = null;
      floors.current.length = 0;
      targets.current.length = 0;
      lastStep.current = step;
      currentTargetRef.current = null;
      firedRef.current = false;
      dwellRef.current = 0;
    }

    // Give the current objective priority over any floor behind it.
    let best: THREE.Object3D | null = null;
    let alignment = -2;
    if (!blocked && ['practice','call','move','press','shift','rotate'].includes(action)) {
      if (!targets.current.length || targets.current.some(t => !t.parent || t.userData?.vrInteract?.rideAction !== action)) {
        targets.current.length = 0;
        scene.traverseVisible(node => {
          if (node.userData?.vrInteract?.rideAction === action) targets.current.push(node);
        });
      }
      camera.updateWorldMatrix(true, false);
      for (const target of targets.current) {
        target.getWorldPosition(point);
        if (action === 'rotate') {
          // Aim at the front edge of the tray instead of directly under the chin.
          point.y += 1.14;
          point.z -= .2;
        }
        camera.worldToLocal(point).normalize();
        if (-point.z > alignment) {
          alignment = -point.z;
          best = target;
          aim.copy(point);
        }
      }
    }
    const radius = action === 'move' || practicing ? 10 : action === 'rotate' ? 16 : 6;
    let locked = best && alignment >= Math.cos(THREE.MathUtils.degToRad(radius + (best === currentTargetRef.current ? 2 : 0)));
    if (best) {
      const button = action === 'call' || action === 'press' || action === 'practice';
      const {group, halo, arrow, buttonArrow} = guide;
      group.visible = true;
      halo.visible = alignment > .45;
      const depth = 1.35;
      const scale = depth / Math.max(.45, alignment);
      halo.position.copy(aim).multiplyScalar(scale);
      halo.scale.setScalar(scale * .115 * (1 + .07 * Math.sin(clock.elapsedTime * 5)));
      arrow.visible = !button && !locked;
      buttonArrow.visible = button;
      // Keep guidance in the central lens area. Behind the player, turn first.
      const x = alignment < 0 ? (aim.x < 0 ? -1 : 1) : aim.x;
      const y = alignment < 0 ? 0 : aim.y;
      const angle = Math.atan2(y,x);
      const distance = Math.min(.36, Math.hypot(x,y)*scale*.57);
      arrow.position.set(Math.cos(angle)*distance,Math.sin(angle)*distance,-depth);
      arrow.rotation.z = angle - Math.PI/2;
      if (button) {
        const pulse = .025 * Math.sin(clock.elapsedTime * 5);
        if (alignment > .915) {
          // Point up at the actual key from below, clear of the text above
          // and the dwell progress in the center. Keep it visible until fired.
          buttonArrow.position.copy(halo.position);
          buttonArrow.position.y -= .345 + pulse;
          buttonArrow.rotation.z = 0;
        } else {
          // A distant or off-screen button gets a head-relative turn cue.
          const reach = Math.min(.43 + pulse, Math.hypot(x,y)*scale - .32);
          buttonArrow.position.set(Math.cos(angle)*reach, Math.sin(angle)*reach, -depth);
          buttonArrow.rotation.z = angle - Math.PI/2;
        }
      }
    }
    // A stationary head must not keep moving the player as the viewpoint moves.
    const direction = camera.getWorldDirection(floorRay.ray.direction);
    if (lastAim.current && direction.dot(lastAim.current) < Math.cos(Math.PI / 30)) {
      lastAim.current = null;
    }
    const canWalk = !blocked && !locked && !lastAim.current && direction.y < 0 &&
      (!gs.task || gs.task.action === 'move');
    if (canWalk) {
      if (!floors.current.length || floors.current.some(f => !f.parent)) {
        floors.current.length = 0;
        scene.traverseVisible(node => {
          if (node.userData?.vrWalkableFloor) floors.current.push(node);
        });
      }
      camera.getWorldPosition(floorRay.ray.origin);
      const hit = floorRay.intersectObjects(floors.current, false)[0];
      if (hit && Math.abs(hit.point.y) < .01) {
        const spec = getLiftSpec(gs.liftType);
        const [x,y] = threeToCm(hit.point.x, hit.point.z, spec);
        const cabin = hit.object.userData.vrWalkableFloor === 'cabin';
        const open = !practicing && gs.phase === 'doors_open' && gs.doorOpenProgress > .75 &&
          gs.guidanceFrame?.lobby_status !== 'FULL';
        const reachable = cabin
          ? (gs.playerInCabin || open) && x >= 0 && x <= spec.width_cm && y >= 0 && y <= spec.depth_cm
          : (!gs.playerInCabin || (gs.task?.action === 'move' && open)) && y <= -18;
        if (reachable && Math.hypot(x - gs.playerXcm, y - gs.playerYcm) >= 8) {
          // Anchor the destination during small head tremors. A new spot starts a fresh dwell.
          if (currentTargetRef.current !== floorMarker || floorMarker.position.distanceTo(hit.point) > .22) {
            floorMarker.position.copy(hit.point);
            floorMarker.position.y += .015;
            floorMarker.userData.vrInteract = {
              label: cabin && !gs.playerInCabin ? 'Move Into Lift' : 'Move Here',
              onTrigger: () => useGameStore.getState().gazeMoveTo(x, y),
            };
            currentTargetRef.current = null;
          }
          floorMarker.visible = true;
          best = floorMarker;
          locked = true;
        }
      }
    }
    if (!locked || !best || best !== currentTargetRef.current) {
      currentTargetRef.current = locked ? best : null;
      dwellRef.current = 0;
      firedRef.current = false;
    }
    mat.uniforms.uHovering.value = locked ? 1 : 0;
    if (!locked || !best) {
      mat.uniforms.uProgress.value = 0;
      report(null, 0);
      return;
    }
    dwellRef.current = Math.min(dwellSeconds, dwellRef.current + Math.min(dt,.1));
    const progress = dwellRef.current / dwellSeconds;
    mat.uniforms.uProgress.value = progress;
    report(best.userData.vrInteract.label, progress);
    if (progress === 1 && !firedRef.current) {
      firedRef.current = true;
      lastAim.current = direction.clone();
      best.userData.vrInteract.onTrigger();
    }
  });

  return null;
};
