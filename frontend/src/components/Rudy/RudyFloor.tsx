import { useEffect, useRef, type MouseEvent } from 'react';
import type { RudyMission } from '../../lib/rudy-feed';
import {
  departmentId, departmentLabel, FLOOR_ASSIGNMENT_LIMIT, floorDepartments, isActiveMission, statusToken,
} from './floor-layout';

type Point = { x: number; y: number };
type Station = Point & { width: number; height: number };
const desks = [[0.45, 0.55], [0.8, 0.35], [0.2, 0.8], [0.85, 0.8]];

function stationFor(mission: RudyMission, stations: Map<string, Station>) {
  const hq = stations.get('hq')!;
  const station = stations.get(departmentId(mission)) ?? hq;
  if (mission.status === 'queued') return position(hq, 0.5, 0.6);
  if (mission.status === 'reviewing') return position(station, 0.8, 0.35);
  if (mission.status === 'blocked') return position(station, 0.2, 0.8);
  if (mission.status === 'done') return position(station, 0.85, 0.8);
  if (mission.status === 'waiting') return position(station, 0.55, 0.8);
  if (mission.status === 'cancelled') return position(station, 0.2, 0.42);
  return position(station, 0.45, 0.55);
}

function position(station: Station, x: number, y: number): Point {
  return { x: station.x + station.width * x, y: station.y + station.height * y };
}

function targetFor(mission: RudyMission, stations: Map<string, Station>): Point {
  const target = stationFor(mission, stations);
  const station = stations.get(mission.status === 'queued' ? 'hq' : departmentId(mission))!;
  let hash = 0;
  for (const char of mission.id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return {
    x: Math.max(station.x + 10, Math.min(station.x + station.width - 10, target.x + ((hash % 7) - 3) * 9)),
    y: Math.max(station.y + 38, Math.min(station.y + station.height - 10, target.y + (((hash >>> 3) % 5) - 2) * 8)),
  };
}

// The preview's canvas-drawn soldier works without locally generated sprites.
function drawSoldier(ctx: CanvasRenderingContext2D, { x, y }: Point, status: string, selected: boolean, color: (token: string) => string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color('--color-bg');
  ctx.beginPath();
  ctx.ellipse(0, 5, 7, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = color(statusToken(status));
  ctx.beginPath();
  ctx.arc(0, 0, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = color('--color-text-secondary');
  ctx.beginPath();
  ctx.arc(0, -1.5, 4, Math.PI, Math.PI * 2);
  ctx.fill();
  if (selected) {
    ctx.strokeStyle = color('--color-text');
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 9, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

export function RudyFloor({ missions, selectedId, onSelect, onStationSelect, onUnavailable }: {
  missions: RudyMission[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onStationSelect: (id: string) => void;
  onUnavailable: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stations = useRef(new Map<string, Station>());
  const soldiers = useRef(new Map<string, Point>());

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !container || !context) {
      onUnavailable();
      return;
    }
    const ctx = context;

    const departments = floorDepartments(missions);
    // Keep active assignments visible ahead of recent completed work.
    const visible = [
      ...missions.filter(isActiveMission),
      ...missions.filter((mission) => !isActiveMission(mission)),
    ].slice(0, FLOOR_ASSIGNMENT_LIMIT);
    const positions = soldiers.current;
    const displayed = new Set(visible.map(({ id }) => id));
    for (const id of positions.keys()) {
      if (!displayed.has(id)) positions.delete(id);
    }

    const activeCounts = new Map<string, number>();
    for (const mission of missions) {
      if (!isActiveMission(mission)) continue;
      const department = departmentId(mission);
      activeCounts.set(department, (activeCounts.get(department) ?? 0) + 1);
    }

    let width = 0;
    let height = 0;
    let frame: number | undefined;
    let palette = getComputedStyle(canvas);
    const color = (token: string) => palette.getPropertyValue(token).trim();

    function draw() {
      frame = undefined;
      ctx.clearRect(0, 0, width, height);
      for (const [id, station] of stations.current) {
        const { x, y, width: w, height: h } = station;
        ctx.fillStyle = color(id === 'hq' ? '--color-accent-subtle' : '--color-bg-secondary');
        ctx.strokeStyle = color('--color-border');
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x, y, w, h, 8);
        else ctx.rect(x, y, w, h);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = color(id === 'hq' ? '--color-accent' : '--color-text');
        ctx.font = '11px ui-monospace, monospace';
        ctx.fillText(departmentLabel(id).toUpperCase(), x + 9, y + 16, w - 18);
        const active = activeCounts.get(id);
        if (active) {
          ctx.fillStyle = color('--color-text-secondary');
          ctx.fillText(`${active} active`, x + 9, y + 31, w - 18);
        }
        ctx.fillStyle = color('--color-bg-tertiary');
        for (const [dx, dy] of desks) ctx.fillRect(x + w * dx - 12, y + h * dy + 8, 24, 4);
      }

      let moving = false;
      for (const mission of visible) {
        const target = targetFor(mission, stations.current);
        const point = positions.get(mission.id) ?? position(stations.current.get('hq')!, 0.5, 0.6);
        const distance = Math.hypot(target.x - point.x, target.y - point.y);
        const next = distance < 0.75 ? target : {
          x: point.x + (target.x - point.x) * 0.08,
          y: point.y + (target.y - point.y) * 0.08,
        };
        positions.set(mission.id, next);
        moving ||= distance >= 0.75;
        if (mission.id !== selectedId) drawSoldier(ctx, next, mission.status, false, color);
      }
      const selected = visible.find(({ id }) => id === selectedId);
      if (selected) drawSoldier(ctx, positions.get(selected.id)!, selected.status, true, color);
      if (moving) frame = requestAnimationFrame(draw);
    }

    function invalidate() {
      if (frame === undefined) frame = requestAnimationFrame(draw);
    }

    const resize = () => {
      const nextWidth = container.clientWidth;
      if (nextWidth < 40) return;
      const columns = nextWidth >= 680 ? 5 : nextWidth >= 340 ? 3 : nextWidth >= 160 ? 2 : 1;
      const rowHeight = 112;
      const nextHeight = Math.ceil(departments.length / columns) * rowHeight;
      const dpr = window.devicePixelRatio || 1;
      const pixelWidth = Math.round(nextWidth * dpr);
      const pixelHeight = Math.round(nextHeight * dpr);
      if (width === nextWidth && height === nextHeight
        && canvas.width === pixelWidth && canvas.height === pixelHeight) return;
      width = nextWidth;
      height = nextHeight;
      canvas.style.height = `${height}px`;
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const columnWidth = width / columns;
      stations.current = new Map(departments.map((id, index) => [id, {
        x: (index % columns) * columnWidth + 5,
        y: Math.floor(index / columns) * rowHeight + 5,
        width: columnWidth - 10,
        height: rowHeight - 10,
      }]));
      invalidate();
    };

    const refreshPalette = () => {
      palette = getComputedStyle(canvas);
      invalidate();
    };
    const size = new ResizeObserver(resize);
    size.observe(container);
    const theme = new MutationObserver(refreshPalette);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
    systemTheme.addEventListener('change', refreshPalette);
    window.addEventListener('resize', resize);
    resize();

    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      size.disconnect();
      theme.disconnect();
      systemTheme.removeEventListener('change', refreshPalette);
      window.removeEventListener('resize', resize);
    };
  }, [missions, selectedId, onUnavailable]);

  function handleClick(event: MouseEvent<HTMLCanvasElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    let nearest: string | undefined;
    let distance = 14;
    for (const [id, point] of soldiers.current) {
      const candidate = Math.hypot(point.x - x, point.y - y);
      if (candidate >= distance) continue;
      nearest = id;
      distance = candidate;
    }
    if (nearest) {
      onSelect(nearest);
      return;
    }
    for (const [id, station] of stations.current) {
      if (x >= station.x && x <= station.x + station.width && y >= station.y && y <= station.y + station.height) {
        onStationSelect(id);
        return;
      }
    }
  }

  return (
    <div ref={containerRef} className="min-w-0 rounded-lg bg-[var(--color-bg)]">
      <canvas ref={canvasRef} aria-hidden="true" className="block w-full cursor-pointer" onClick={handleClick} />
    </div>
  );
}
