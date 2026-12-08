import { describe, expect, it } from 'vitest'; import { faceGlyph, toneColor as testToneColor } from './office-layout';
import { toneColor } from './office-layout';
import type { RudyMission } from '../../lib/rudy-feed';
import { CORRIDOR, dioramaSky, emoteFor, faceFor, goalFor, modelCards, nearestNode, planOffice, questsFor, roadGraph, roadPath, roomAt, route, sleepClock, tagName } from './office-layout';
import type { RoadGraph } from './office-layout';
import { walkPoints, etaText, questColor } from './office-layout';

const m = (id: string, status: string, department = 'reliability'): RudyMission =>
  ({ id, status, department, playbook: `p.${id}`, worker: `${id}-bot (x)`, step: 0, total_steps: 1 }) as RudyMission;

const missions = [
  ...Array.from({ length: 9 }, (_, i) => m(`r${i}`, i % 3 ? 'done' : 'working')),
  ...Array.from({ length: 5 }, (_, i) => m(`s${i}`, 'blocked', 'school')),
  m('q1', 'queued', 'hq'), m('w1', 'working', 'hq'),
];

describe('office plan', () => {
  const plan = planOffice(missions);

  it('has a room per team plus Approvals and the Lounge, with no overlaps', () => {
    // every department gets a room (idle ones stand "at ease"), plus Approvals and the Lounge
    const ids = plan.rooms.map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining(['approvals', 'hq', 'lounge', 'reliability', 'school', 'scouts', 'finance']));
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of plan.rooms) for (const b of plan.rooms) {
      if (a === b) continue;
      const overlap = a.x0 < b.x0 + b.w && b.x0 < a.x0 + a.w && a.z0 < b.z0 + b.d && b.z0 < a.z0 + a.d;
      expect(overlap, `${a.id} vs ${b.id}`).toBe(false);
    }
    // the corridor stays clear
    for (const r of plan.rooms) expect(r.z0 >= CORRIDOR / 2 - 1e-9 || r.z0 + r.d <= -CORRIDOR / 2 + 1e-9).toBe(true);
  });

  it('gives every bot its own desk inside its team room', () => {
    const seats = new Set(plan.bots.map((b) => b.desk.seat.join(',')));
    expect(seats.size).toBe(missions.length);
    for (const b of plan.bots) expect(roomAt(plan, b.desk.seat)).toBe(b.desk.roomId);
  });

  it('sends bots where their status says (BagIdea spatial states)', () => {
    const by = new Map(plan.bots.map((b) => [b.missionId, b]));
    expect(by.get('r0')!.goal).toBe('desk');
    expect(by.get('r0')!.spot).toEqual(by.get('r0')!.desk.seat);
    expect(by.get('s0')!.goal).toBe('approvals');
    expect(roomAt(plan, by.get('s0')!.spot)).toBe('approvals');
    expect(by.get('q1')!.goal).toBe('lounge');
    expect(roomAt(plan, by.get('q1')!.spot)).toBe('lounge');
    const queue = plan.bots.filter((b) => b.goal === 'approvals').map((b) => b.spot.join(','));
    expect(new Set(queue).size).toBe(queue.length);
  });

  it('keeps a desk when the status changes', () => {
    const later = planOffice(missions.map((x) => (x.id === 'r1' ? { ...x, status: 'blocked' } : x)));
    expect(later.bots.find((b) => b.missionId === 'r1')!.desk).toEqual(plan.bots.find((b) => b.missionId === 'r1')!.desk);
  });

  it('routes through the corridor and ends at the target', () => {
    const b = plan.bots.find((x) => x.missionId === 's0')!;
    const path = route(plan, { roomId: b.desk.roomId, at: b.desk.seat }, { roomId: 'approvals', at: b.spot });
    expect(path[path.length - 1]).toEqual(b.spot);
    expect(path.some((p) => p[1] === 0)).toBe(true);
  });

  it('maps status to goal and shortens names', () => {
    expect(goalFor('working')).toBe('desk');
    expect(goalFor('waiting')).toBe('approvals');
    expect(goalFor('queued')).toBe('lounge');
    expect(tagName({ worker: 'rel-2 (regression)', playbook: 'x.y' })).toBe('rel-2');
    expect(tagName({ worker: '', playbook: 'school.report' })).toBe('report');
  });

  it('copes with no missions', () => {
    const empty = planOffice([]);
    expect(empty.bots).toEqual([]);
    expect(empty.rooms.length).toBeGreaterThanOrEqual(3);
  });
});

describe('time left (U3)', () => { it('counts 4 min a step', () => { expect(etaText(2, 5)).toBe('about 12 min left'); expect(etaText(5, 5)).toBe('almost done'); }); }); describe('quest colour (U3)', () => { it('is green while working', () => { expect(questColor('working')).toBe('#a6ff7a'); }); }); describe('bot emotes (A1)', () => {
  it('shows ? for a yes, … in review, a tick when done, nothing while working', () => {
    expect(emoteFor('waiting')).toBe('?');
    expect(emoteFor('blocked')).toBe('?');
    expect(emoteFor('reviewing')).toBe('…');
    expect(emoteFor('done')).toBe('✓');
    expect(emoteFor('working')).toBe('');
  });
});

describe('model cards (U2a)', () => {
  it('shows awake, asleep with a countdown, and off', () => {
    const now = 1000000;
    const cards = modelCards([
      { id: 'a', name: 'Rex', kind: 'local', on: true },
      { id: 'b', name: 'Scout', kind: 'cloud', on: true, resetAt: now + 90 * 60000 },
      { id: 'c', name: 'Codex', kind: 'cloud', on: false, resetAt: now + 60000 }
    ], now);
    expect(cards.map((c) => c.state)).toEqual(['awake', 'asleep', 'off']);
    expect(cards[1].clock).toBe('1h 30m');
    expect(cards[0].clock).toBe('');
  });
});
describe('bot faces (A2b)', () => {
  it('maps each status to a face', () => {
    expect(faceFor('working')).toBe('focused');
    expect(faceFor('retry')).toBe('sweat');
    expect(faceFor('blocked')).toBe('question');
    expect(faceFor('done')).toBe('happy');
    expect(faceFor('mystery')).toBe('neutral');
  });
});

describe('road graph (W2a)', () => {
  it('gives every room a door node and only joins real nodes', () => {
    const plan = planOffice(missions);
    const g = roadGraph(plan);
    const ids = new Set(g.nodes.map((n) => n.id));
    for (const r of plan.rooms) expect(ids.has(r.id)).toBe(true);
    expect(g.nodes.length).toBe(plan.rooms.length + 2);
    for (const [a, b] of g.edges) {
      expect(ids.has(a)).toBe(true);
      expect(ids.has(b)).toBe(true);
    }
  });
});

describe('sleep clock (M2a)', () => {
  it('shows awake, a short m:ss and a long h:mm', () => {
    expect(sleepClock(100, 100)).toEqual({ text: 'awake', tone: 'ready' });
    expect(sleepClock(345, 100)).toEqual({ text: '4:05', tone: 'soon' });
    expect(sleepClock(7720, 100)).toEqual({ text: '2:07', tone: 'late' });
  });
});
describe('road path (W2b)', () => {
  it('finds the shortest path, the same node and a missing id', () => {
    const g: RoadGraph = {
      nodes: [{ id: 'a', at: [0, 0] }, { id: 'b', at: [1, 0] }, { id: 'c', at: [2, 0] }],
      edges: [['a', 'b'], ['b', 'c']],
    };
    expect(roadPath(g, 'a', 'c')).toEqual(['a', 'b', 'c']);
    expect(roadPath(g, 'c', 'a')).toEqual(['c', 'b', 'a']);
    expect(roadPath(g, 'b', 'b')).toEqual(['b']);
    expect(roadPath(g, 'a', 'zz')).toEqual([]);
  });
});

describe('nearest node (W2c)', () => {
  it('picks the closest node and handles an empty graph', () => {
    const g: RoadGraph = { nodes: [{ id: 'a', at: [0, 0] }, { id: 'b', at: [10, 0] }], edges: [] };
    expect(nearestNode(g, [1, 1])).toBe('a');
    expect(nearestNode(g, [8, 2])).toBe('b');
    expect(nearestNode({ nodes: [], edges: [] }, [0, 0])).toBe('');
  });
});

describe('toneColor', () => { it('returns correct colors for each tone', () => { expect(toneColor('ready')).toBe('#4ade80'); expect(toneColor('soon')).toBe('#facc15'); expect(toneColor('late')).toBe('#94a3b8'); }); }); describe('faceGlyph', () => {
  it('returns correct glyphs for each face', () => {
    expect(faceGlyph('focused')).toBe('>_<');
    expect(faceGlyph('thinking')).toBe('o_O');
    expect(faceGlyph('happy')).toBe('^_^');
  });
});
describe('quest tracker (U1)', () => {
  it('lists the busiest missions first with their building and step n of N', () => {
    const q = questsFor(missions);
    expect(q.length).toBe(4);
    expect(q[0].status).toBe('working');
    expect(q.every((x) => x.step >= 1 && x.step <= x.total && x.building.length > 0)).toBe(true);
    expect(questsFor([])).toEqual([]);
  });
});

describe('diorama sky (W5)', () => {
  it('keeps the sunny daytime look and dims for dusk and night', () => {
    expect(dioramaSky('day')).toEqual({ sky: '#bfe0f2', sun: 2.1, sunColor: '#fff0d6', hemi: 0.6 });
    expect(dioramaSky('dusk').sun).toBeLessThan(dioramaSky('day').sun);
    expect(dioramaSky('night').sun).toBeLessThan(dioramaSky('dusk').sun);
    expect(dioramaSky('night').hemi).toBeLessThan(dioramaSky('day').hemi);
  });
});
