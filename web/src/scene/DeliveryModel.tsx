import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import { useGameStore } from '../store/useGameStore';
import { HkustScaleModel } from './models/PropModels';
import { getLiftSpec } from '../engine/liftSpecs';
import type { TaskView } from '../engine/interactiveRide';
import { cmToThree, type IncomingSpot } from '../types/contract';

export function taskSpot(task: TaskView): IncomingSpot | null {
  return task.action === 'move' && task.to ? {
    x_cm: task.to[0], y_cm: task.to[1], label: 'YOUR SPOT', radius_cm: 27, corridor_width_cm: 55,
  } : null;
}

type Position = Pick<import('../types/fleet').DeviceTelemetry, 'playerXcm' | 'playerYcm' | 'liftType'>;

export function DeliveryModel({ task, viewer }: { task: TaskView; viewer?: Position }) {
  const tray = useRef<THREE.Group>(null);
  const speed = useRef(0);
  const angle = useRef(task.turns * Math.PI/2);
  const turning = task.action === 'rotate' && !task.moving;
  const trigger = () => { if (!viewer) useGameStore.getState().snapPlayerToSpot(); };
  useFrame((_,dt) => {
    const obj = tray.current;
    if (!obj) return;
    const s = viewer ?? useGameStore.getState();
    const [x,,z] = cmToThree(s.playerXcm,s.playerYcm,getLiftSpec(s.liftType));
    speed.current = Math.min(1, Math.hypot(obj.position.x-x,obj.position.z-z)/Math.max(.001,dt));
    obj.position.set(x,-.12,z);
    angle.current = THREE.MathUtils.damp(angle.current,task.turns*Math.PI/2,12,dt);
    obj.rotation.y = angle.current;
    obj.rotation.z = task.hit ? .025*Math.sin(performance.now()*.047) : 0;
  });
  return (
    <group ref={tray} name="campus-delivery"
      userData={turning ? {vrInteract:{rideAction:'rotate', label:'Turn model 90°', onTrigger:trigger}} : {}}
      onClick={e => { if (turning) { e.stopPropagation(); trigger(); } }}>
      <group scale={[.90/.49,1,.48/.37]}>
        <group position={[0,0,-.17]}>
          <HkustScaleModel isMoving={task.moving} speedRef={speed}/>
        </group>
      </group>
      <mesh position={[0,1.038,0]}>
        <boxGeometry args={[.914,.016,.494]}/>
        <meshBasicMaterial color={task.hit ? '#ff463c' : '#ffda32'} />
      </mesh>
      {turning && <group>
        <mesh position={[0,1.19,0]}>
          <boxGeometry args={[.91,.30,.49]}/>
          <meshBasicMaterial transparent opacity={0} colorWrite={false} depthWrite={false} side={THREE.DoubleSide}/>
        </mesh>
        <mesh rotation={[-Math.PI/2,0,0]} position={[0,1.414,0]}>
          <ringGeometry args={[.162,.177,48,1,.2,Math.PI*1.65]}/>
          <meshBasicMaterial color="#ffda32" side={THREE.DoubleSide}/>
        </mesh>
        <mesh position={[.166,1.414,0]} rotation={[Math.PI/2,0,0]}>
          <coneGeometry args={[.037,.08,4]}/>
          <meshBasicMaterial color="#ffda32"/>
        </mesh>
      </group>}
    </group>
  );
}
