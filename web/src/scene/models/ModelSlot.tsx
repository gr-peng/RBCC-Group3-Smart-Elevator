import React, { Suspense, useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { ASSET_MANIFEST, type AssetSlotId } from './assetManifest';

interface GlbLoaderProps {
  url: string;
  targetHeightM: number;
  yawOffsetRad?: number;
}

function NormalizedGlb({ url, targetHeightM, yawOffsetRad = 0 }: GlbLoaderProps) {
  const gltf = useGLTF(url);
  const normalized = useMemo(() => {
    const clone = gltf.scene.clone(true);
    const box = new THREE.Box3().setFromObject(clone);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const scale = size.y > 0.001 ? targetHeightM / size.y : 1;
    clone.scale.setScalar(scale);
    clone.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
    return clone;
  }, [gltf.scene, targetHeightM]);

  return <primitive object={normalized} rotation={[0, yawOffsetRad, 0]} />;
}

interface ModelSlotProps {
  slot: AssetSlotId;
  fallback: React.ReactNode;
}

/**
 * Unified Tier-1 / Tier-2 3D Model Wrapper.
 * Renders the parametric procedural Three.js model by default; seamlessly upgrades
 * to a custom `.glb` when configured in `assetManifest.ts`.
 */
export const ModelSlot: React.FC<ModelSlotProps> = ({ slot, fallback }) => {
  const cfg = ASSET_MANIFEST[slot];
  if (!cfg.glbUrl) {
    return <>{fallback}</>;
  }
  return (
    <Suspense fallback={<>{fallback}</>}>
      <NormalizedGlb
        url={cfg.glbUrl}
        targetHeightM={cfg.targetHeightM}
        yawOffsetRad={cfg.yawOffsetRad}
      />
    </Suspense>
  );
};
