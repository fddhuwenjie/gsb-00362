import { describe, it, expect } from 'vitest';
import {
  routeOrthogonal,
  simplifyOrthogonal,
  countBends,
  pathLength,
  pointInRect,
  anchorToDir,
  Obstacle,
  Point,
} from '@/utils/pathfinding';

/** A route is orthogonal iff every segment is axis-aligned. */
function isOrthogonal(points: Point[]): boolean {
  for (let i = 1; i < points.length; i++) {
    const dx = points[i].x - points[i - 1].x;
    const dy = points[i].y - points[i - 1].y;
    if (dx !== 0 && dy !== 0) return false;
  }
  return true;
}

/** Does any segment cross the interior of the rect? */
function crossesInterior(points: Point[], r: Obstacle): boolean {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    // sample interior points
    const steps = 40;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      if (
        p.x > r.x + 0.01 &&
        p.x < r.x + r.width - 0.01 &&
        p.y > r.y + 0.01 &&
        p.y < r.y + r.height - 0.01
      ) {
        return true;
      }
    }
  }
  return false;
}

describe('routeOrthogonal – basics', () => {
  it('produces an axis-aligned polyline that begins at start and ends at end', () => {
    const start = { x: 0, y: 0 };
    const end = { x: 200, y: 100 };
    const res = routeOrthogonal(start, 'right', end, 'left', []);
    expect(res.points[0]).toEqual(start);
    expect(res.points[res.points.length - 1]).toEqual(end);
    expect(isOrthogonal(res.points)).toBe(true);
    expect(res.degraded).toBe(false);
  });

  it('leaves the source port along its direction (egress stub)', () => {
    const start = { x: 0, y: 0 };
    const end = { x: 200, y: 0 };
    const res = routeOrthogonal(start, 'right', end, 'left', [], { egress: 20 });
    // first move must be to the right (x increases, y constant)
    const p0 = res.points[0];
    const p1 = res.points[1];
    expect(p1.y).toBe(p0.y);
    expect(p1.x).toBeGreaterThan(p0.x);
  });

  it('is deterministic: identical input yields identical output', () => {
    const obstacles: Obstacle[] = [
      { id: 'a', x: 80, y: -40, width: 60, height: 120 },
      { id: 'b', x: 80, y: 100, width: 60, height: 60 },
    ];
    const a = routeOrthogonal({ x: 0, y: 0 }, 'right', { x: 300, y: 40 }, 'left', obstacles);
    const b = routeOrthogonal({ x: 0, y: 0 }, 'right', { x: 300, y: 40 }, 'left', obstacles);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('is order-independent w.r.t. the obstacle array order', () => {
    const o1: Obstacle[] = [
      { id: 'a', x: 80, y: -40, width: 60, height: 120 },
      { id: 'b', x: 180, y: 20, width: 60, height: 120 },
    ];
    const o2 = [o1[1], o1[0]];
    const a = routeOrthogonal({ x: 0, y: 0 }, 'right', { x: 320, y: 40 }, 'left', o1);
    const b = routeOrthogonal({ x: 0, y: 0 }, 'right', { x: 320, y: 40 }, 'left', o2);
    expect(JSON.stringify(a.points)).toBe(JSON.stringify(b.points));
  });
});

describe('routeOrthogonal – obstacles', () => {
  it('never crosses the interior of a blocking obstacle', () => {
    const obstacle: Obstacle = { id: 'wall', x: 80, y: -60, width: 40, height: 160 };
    const res = routeOrthogonal({ x: 0, y: 0 }, 'right', { x: 200, y: 0 }, 'left', [obstacle]);
    expect(res.degraded).toBe(false);
    expect(crossesInterior(res.points, obstacle)).toBe(false);
  });

  it('routes through a narrow channel between two obstacles', () => {
    // Two obstacles leave a horizontal gap around y=0.
    const top: Obstacle = { id: 'top', x: 60, y: -120, width: 80, height: 90 };
    const bottom: Obstacle = { id: 'bottom', x: 60, y: 30, width: 80, height: 90 };
    const res = routeOrthogonal({ x: 0, y: 0 }, 'right', { x: 260, y: 0 }, 'left', [top, bottom], {
      padding: 8,
    });
    expect(res.degraded).toBe(false);
    expect(crossesInterior(res.points, top)).toBe(false);
    expect(crossesInterior(res.points, bottom)).toBe(false);
    expect(isOrthogonal(res.points)).toBe(true);
  });

  it('detours around a directly intersecting obstacle with minimal bends', () => {
    const wall: Obstacle = { id: 'wall', x: 90, y: -50, width: 40, height: 100 };
    const res = routeOrthogonal({ x: 0, y: 0 }, 'right', { x: 220, y: 0 }, 'left', [wall]);
    expect(res.degraded).toBe(false);
    expect(crossesInterior(res.points, wall)).toBe(false);
    // A single rectangular detour needs at most 4 bends.
    expect(res.bends).toBeLessThanOrEqual(4);
  });

  it('returns a deterministic degraded route when fully enclosed', () => {
    // Ring of obstacles fully surrounds the start with padding, no way out.
    const enclosing: Obstacle[] = [
      { id: 'n', x: -60, y: -80, width: 120, height: 30 },
      { id: 's', x: -60, y: 50, width: 120, height: 30 },
      { id: 'w', x: -80, y: -60, width: 30, height: 120 },
      { id: 'e', x: 50, y: -60, width: 30, height: 120 },
    ];
    const a = routeOrthogonal({ x: 0, y: 0 }, 'right', { x: 400, y: 0 }, 'left', enclosing);
    const b = routeOrthogonal({ x: 0, y: 0 }, 'right', { x: 400, y: 0 }, 'left', enclosing);
    expect(a.degraded).toBe(true);
    // Degraded output is still deterministic.
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(isOrthogonal(a.points)).toBe(true);
  });
});

describe('geometry helpers', () => {
  it('simplifyOrthogonal removes collinear vertices', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 10 },
    ];
    expect(simplifyOrthogonal(pts)).toEqual([
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 10 },
    ]);
  });

  it('countBends and pathLength are correct', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 50 },
    ];
    expect(countBends(pts)).toBe(1);
    expect(pathLength(pts)).toBe(150);
  });

  it('pointInRect uses strict interior', () => {
    const r = { x: 0, y: 0, width: 10, height: 10 };
    expect(pointInRect({ x: 5, y: 5 }, r)).toBe(true);
    expect(pointInRect({ x: 0, y: 5 }, r)).toBe(false); // boundary is not interior
  });

  it('anchorToDir maps anchors to directions', () => {
    expect(anchorToDir('top')).toBe('up');
    expect(anchorToDir('bottom')).toBe('down');
    expect(anchorToDir('left')).toBe('left');
    expect(anchorToDir('right')).toBe('right');
  });
});
