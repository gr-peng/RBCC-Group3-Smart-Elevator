// Only normalized game commands cross the network. No raw key events or scene data.
export type LinkInput =
  | { action: 'next' | 'guide' | 'center' }
  | { action: 'move'; x: number; y: number };
export const roomPattern = /^[a-f0-9]{32}$/;
export const linkPath = '/ws/phone-controller';
export type Role = 'laptop' | 'phone';

export function parseInput(value: unknown): LinkInput | null {
  if (!value || typeof value !== 'object' || !('action' in value)) return null;
  const { action } = value;
  if (action === 'next' || action === 'guide' || action === 'center') return { action };
  if (action !== 'move' || !('x' in value) || !('y' in value)) return null;
  const { x, y } = value;
  if (typeof x !== 'number' || typeof y !== 'number' || !(Math.hypot(x, y) <= 1.001)) return null;
  return { action, x, y };
}
