import { describe, expect, it } from 'vitest';
import { BIOME_IDS, BRIDGES, cityBuildings, ISLANDS, placeStations } from './biome-layout';
import { cityTowers, KINDS, landmarkPrims, landmarks, SLOTS } from './culture-layout';
import { islandGround, RING_T, SEGMENTS, shoreRibbon } from './island-mesh';
import { heightAt, isLand, islandShape, ISLAND_SPECS, PLATEAU, profile, shoreRadius, shoreT, specOf, WATER_LEVEL } from './island-shape';
import { biomeOf } from './biome-layout';
import { layoutEmbassies, EMBASSY_RADIUS } from './embassy-layout';
import { PIER_POS } from './harbor-layout';
import type { Structure } from './world-layout';

const st = (id: string, kind: Structure['kind'] = 'camp'): Structure => ({ id, label: id, kind, pos: [0, 0], officer: 'General', active: 0 });
const ids = ['hq', 'intelligence', 'scouts', 'pathfinders', 'study', 'appdev', 'creative', 'media', 'reliability', 'agentops', 'redteam', 'blueteam', 'school', 'finance'];
const all = ids.map((id) => st(id, id === 'hq' ? 'command' : 'camp'));
const flat = (p: [number, number]) => { const s = ISLAND_SPECS.find((i) => shoreT(i, p[0], p[1]) <= PLATEAU); return !!s; };

describe('island shapes', () => {
  it('is deterministic and each island has its own silhouette', () => {
    for (const s of ISLAND_SPECS) for (const a of [0, 1, 2.5, -3]) expect(islandShape(s.id, a)).toBe(islandShape(s.id, a));
    const sig = (id: Parameters<typeof islandShape>[0]) => Array.from({ length: 24 }, (_, i) => Math.round(islandShape(id, (i / 24) * Math.PI * 2))).join(',');
    expect(new Set(ISLAND_SPECS.map((s) => sig(s.id))).size).toBe(ISLAND_SPECS.length);
  });
  it('has real bays and peninsulas, never a near-circle', () => {
    for (const s of ISLAND_SPECS) {
      const r = Array.from({ length: 360 }, (_, i) => shoreRadius(s, (i / 360) * Math.PI * 2));
      expect(Math.max(...r) / Math.min(...r)).toBeGreaterThan(1.35);
      expect(Math.min(...r)).toBeGreaterThan(s.radius * 0.6 - 1e-6);
    }
  });
  it('keeps islands apart with open sea between every pair', () => {
    for (let i = 0; i < ISLAND_SPECS.length; i++) for (let j = i + 1; j < ISLAND_SPECS.length; j++) {
      const a = ISLAND_SPECS[i]; const b = ISLAND_SPECS[j];
      const gap = Math.hypot(a.center[0] - b.center[0], a.center[1] - b.center[1]) - Math.max(...Array.from({ length: 90 }, (_, k) => shoreRadius(a, k / 90 * 6.2832))) - Math.max(...Array.from({ length: 90 }, (_, k) => shoreRadius(b, k / 90 * 6.2832)));
      expect(gap).toBeGreaterThan(8);
    }
  });
  it('isLand and heightAt agree: flat plateau, beach slope, sea level beyond the shore', () => {
    for (const s of ISLAND_SPECS) {
      expect(isLand(...s.center)).toBe(true);
      expect(heightAt(...s.center)).toBe(0);
      for (const a of [0.3, 2, 4]) {
        const R = shoreRadius(s, a); const at = (t: number): [number, number] => [s.center[0] + Math.cos(a) * R * t, s.center[1] + Math.sin(a) * R * t];
        expect(isLand(...at(0.97))).toBe(true); expect(isLand(...at(1.03))).toBe(false);
        expect(heightAt(...at(0.5))).toBe(0); expect(heightAt(...at(1.03))).toBe(WATER_LEVEL);
        expect(heightAt(...at(0.95))).toBeLessThan(0); expect(heightAt(...at(0.95))).toBeGreaterThan(WATER_LEVEL);
      }
    }
    expect(heightAt(300, 300)).toBe(WATER_LEVEL);
    expect(profile(0.9)).toBeGreaterThan(profile(0.98));
  });
  it('builds a finite ground mesh that follows the shore line and a foam ribbon', () => {
    for (const s of ISLAND_SPECS) {
      const m = islandGround(s);
      expect(m.positions.length).toBe(RING_T.length * (SEGMENTS + 1) * 3);
      expect([...m.positions, ...m.colors].every(Number.isFinite)).toBe(true);
      expect(Math.max(...m.indices)).toBeLessThan(m.positions.length / 3);
      const ribbon = shoreRibbon(s, 0.98, 1.05);
      expect(ribbon.indices.length).toBe(SEGMENTS * 6);
      expect([...ribbon.positions].every(Number.isFinite)).toBe(true);
    }
  });
});

describe('stations, bridges and culture on the new shapes', () => {
  it('keeps the city stations, embassies and all city buildings on land', () => {
    expect(isLand(0, 0)).toBe(true);
    for (const b of cityBuildings()) { expect(isLand(...b.pos)).toBe(true); expect(flat(b.pos)).toBe(true); }
    const forces = ['claude', 'codex', 'local', 'script', 'premium:x', 'a', 'b', 'c'].map((id) => ({ id, label: id, engine: id, units: [], tokens: null }));
    for (const e of layoutEmbassies(forces as never, [], []).embassies) expect(isLand(...e.pos)).toBe(true);
    expect(EMBASSY_RADIUS).toBeLessThan(shoreRadius(specOf('city'), 1.5 * Math.PI));
  });
  it('puts every station on flat dry land of its own island', () => {
    const pos = placeStations(all);
    for (const s of all.filter((x) => x.id !== 'hq')) { const p = pos.get(s.id)!; expect(flat(p)).toBe(true); expect(shoreT(specOf(biomeOf(s.id)), ...p)).toBeLessThan(PLATEAU); }
  });
  it('lands every bridge on the shore at both ends', () => {
    for (const br of BRIDGES) {
      expect(isLand(...br.a)).toBe(true); expect(isLand(...br.b)).toBe(true);
      expect(shoreT(specOf('city'), ...br.a)).toBeGreaterThan(0.85); expect(shoreT(specOf(br.biome), ...br.b)).toBeGreaterThan(0.85);
      const mid: [number, number] = [(br.a[0] + br.b[0]) / 2, (br.a[1] + br.b[1]) / 2];
      expect(isLand(...mid)).toBe(false);
    }
  });
  it('puts the pier in the coast bay', () => { expect(Math.hypot(PIER_POS[0] - specOf('coast').center[0], PIER_POS[1])).toBeGreaterThan(25); });
  it('stands every landmark on flat ground, clear of stations and of each other', () => {
    const pos = [...placeStations(all).values()];
    const lm = landmarks();
    expect(lm.length).toBe(Object.values(SLOTS).flat().length + cityTowers().length);
    for (const l of lm) {
      expect(flat(l.pos)).toBe(true);
      expect(isLand(...l.pos)).toBe(true);
      expect(KINDS[l.kind]).toBeDefined();
      for (const p of pos) if (!(p[0] === 0 && p[1] === 0)) expect(Math.hypot(p[0] - l.pos[0], p[1] - l.pos[1])).toBeGreaterThan(11);
      expect(landmarkPrims(l).every((q) => q.pos.every(Number.isFinite))).toBe(true);
    }
    for (let i = 0; i < lm.length; i++) for (let j = i + 1; j < lm.length; j++) expect(Math.hypot(lm[i].pos[0] - lm[j].pos[0], lm[i].pos[1] - lm[j].pos[1])).toBeGreaterThan(9);
    for (const id of BIOME_IDS) expect(new Set(SLOTS[id].map((s) => s.kind)).size).toBeGreaterThanOrEqual(3);
  });
  it('keeps the city skyline clear of the bridge roads and the HQ', () => {
    for (const t of cityTowers()) {
      expect(Math.hypot(...t.pos)).toBeGreaterThan(15);
      for (const br of BRIDGES) {
        const len = Math.hypot(...br.a);
        expect(Math.abs(t.pos[0] * br.a[1] - t.pos[1] * br.a[0]) / len > 6 || (t.pos[0] * br.a[0] + t.pos[1] * br.a[1]) / len < 0).toBe(true);
      }
    }
    expect(ISLANDS.length).toBe(5);
  });
});
