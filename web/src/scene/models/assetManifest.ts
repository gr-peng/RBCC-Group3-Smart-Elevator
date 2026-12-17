/**
 * Tier-2 Optional `.glb` / `.gltf` Asset Upgrade Manifest.
 *
 * By default, every slot is `null` so the app renders our exact-metric procedural
 * Three.js models immediately with zero external network fetches and locked 60 FPS on VR.
 *
 * To upgrade any character or prop to a custom Blender / Tripo3D / CC0 `.glb`:
 * 1. Place the `.glb` file in `web/public/models/<name>.glb`
 * 2. Set `glbUrl: '/models/<name>.glb'` and its target metric height (`targetHeightM`)
 * 3. `ModelSlot.tsx` automatically loads, metric-scales, and grounds `y = 0` with procedural fallback.
 */
export type AssetSlotId =
  | 'commuter'
  | 'elderly_cane'
  | 'elderly_walker'
  | 'parent_child'
  | 'stroller'
  | 'suitcase'
  | 'fragile_model'
  | 'wheelchair'
  | 'delivery_cart';

export interface AssetSlotConfig {
  glbUrl: string | null;
  targetHeightM: number;
  yawOffsetRad?: number;
}

export const ASSET_MANIFEST: Record<AssetSlotId, AssetSlotConfig> = {
  commuter: { glbUrl: null, targetHeightM: 1.72 },
  elderly_cane: { glbUrl: null, targetHeightM: 1.60 },
  elderly_walker: { glbUrl: null, targetHeightM: 1.58 },
  parent_child: { glbUrl: null, targetHeightM: 1.72 },
  stroller: { glbUrl: null, targetHeightM: 1.05 },
  suitcase: { glbUrl: null, targetHeightM: 0.72 },
  fragile_model: { glbUrl: null, targetHeightM: 0.45 },
  wheelchair: { glbUrl: null, targetHeightM: 1.32 },
  delivery_cart: { glbUrl: null, targetHeightM: 1.02 },
};
