import { DECK_Y, type Bridge } from './biome-layout';

// Bridge parts from plain boxes (deck, curbs, rails, posts, piers, abutments). Pure so grounding and spacing are tested.
// Each part is a box: centre, full size, yaw (about Y) and colour. The renderer draws them all as one instanced mesh.

export type BridgePart = { pos: [number, number, number]; size: [number, number, number]; yaw: number; color: string };
export const BRIDGE_WIDTH = 5;
export const PIER_FLOOR = -5; // piers reach well below the water surface

export function bridgeParts(br: Bridge): BridgePart[] {
  const L = br.length; const dx = (br.b[0] - br.a[0]) / L; const dz = (br.b[1] - br.a[1]) / L;
  const yaw = -br.angle;
  const at = (u: number, v: number, y: number): [number, number, number] => [br.a[0] + dx * u - dz * v, y, br.a[1] + dz * u + dx * v];
  const part = (u: number, v: number, y: number, size: [number, number, number], color: string): BridgePart => ({ pos: at(u, v, y), size, yaw, color });
  const edge = BRIDGE_WIDTH / 2 - 0.15;
  const out: BridgePart[] = [
    part(L / 2, 0, DECK_Y - 0.25, [L, 0.5, BRIDGE_WIDTH], '#b8a07a'),
    part(L / 2, 0, DECK_Y + 0.01, [L - 1, 0.02, 0.18], '#e8d9b0'), // centre line
  ];
  for (const v of [-edge, edge]) {
    out.push(part(L / 2, v, DECK_Y + 0.2, [L, 0.4, 0.4], '#8d7b5c')); // curb
    out.push(part(L / 2, v, DECK_Y + 1.2, [L, 0.14, 0.2], '#6b4f33')); // top rail
    out.push(part(L / 2, v, DECK_Y + 0.75, [L, 0.1, 0.16], '#6b4f33')); // low rail
    for (let u = 1.25; u < L; u += 3) out.push(part(u, v, DECK_Y + 0.7, [0.3, 1.4, 0.3], '#5a4128'));
  }
  const piers = Math.max(2, Math.round(L / 9));
  for (let i = 0; i < piers; i++) {
    const u = ((i + 0.5) / piers) * L;
    const top = DECK_Y - 0.5; const h = top - PIER_FLOOR;
    for (const v of [-1.7, 1.7]) out.push(part(u, v, PIER_FLOOR + h / 2, [1.3, h, 1.3], '#8a8f98'));
    out.push(part(u, 0, top - 0.3, [1.7, 0.6, BRIDGE_WIDTH - 0.4], '#5b4a36')); // cross beam
  }
  // Abutments: stone blocks sunk into the ground at both land ends so the deck never floats.
  for (const u of [1.6, L - 1.6]) out.push(part(u, 0, (DECK_Y - 0.1 - 1.2) / 2, [3.2, DECK_Y - 0.1 + 1.2, BRIDGE_WIDTH + 0.6], '#9aa0a8'));
  return out;
}
