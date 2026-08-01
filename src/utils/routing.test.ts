import { describe, it, expect } from 'vitest';
import { FlowNode, FlowLine, NodeGroup } from '@/types';
import {
  routeAllLines,
  routeAffectedLines,
  computeAffectedLineIds,
  collapsedAncestor,
  hiddenNodeIds,
  parallelIndex,
} from '@/utils/routing';

function node(id: string, x: number, y: number, w = 100, h = 60): FlowNode {
  return {
    id,
    type: 'rectangle',
    x,
    y,
    width: w,
    height: h,
    text: id,
    fontSize: 14,
    bgColor: '#fff',
    borderColor: '#000',
    borderWidth: 2,
  };
}

function line(id: string, from: string, to: string, extra: Partial<FlowLine> = {}): FlowLine {
  return {
    id,
    fromNodeId: from,
    fromAnchor: 'right',
    toNodeId: to,
    toAnchor: 'left',
    type: 'polyline',
    arrowStart: 'none',
    arrowEnd: 'solid',
    label: '',
    color: '#000',
    width: 2,
    ...extra,
  };
}

function group(id: string, nodeIds: string[], rect: { x: number; y: number; w: number; h: number }, extra: Partial<NodeGroup> = {}): NodeGroup {
  return {
    id,
    name: id,
    nodeIds,
    isCollapsed: false,
    color: '#3b82f6',
    x: rect.x,
    y: rect.y,
    width: rect.w,
    height: rect.h,
    ...extra,
  };
}

describe('routeAllLines – determinism & basics', () => {
  it('routes every line and is deterministic for identical input', () => {
    const nodes = [node('a', 0, 0), node('b', 300, 0)];
    const lines = [line('l1', 'a', 'b')];
    const r1 = routeAllLines(nodes, [], lines);
    const r2 = routeAllLines(nodes, [], lines);
    expect(r1[0].routePoints!.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(r1)).toBe(JSON.stringify(r2));
  });

  it('never routes through an intervening node body', () => {
    const nodes = [node('a', 0, 0), node('mid', 140, -10, 80, 80), node('b', 320, 0)];
    const lines = [line('l1', 'a', 'b')];
    const routed = routeAllLines(nodes, [], lines);
    const pts = routed[0].routePoints!;
    // no sampled point falls strictly inside 'mid'
    const mid = nodes[1];
    for (let i = 1; i < pts.length; i++) {
      for (let s = 0; s <= 20; s++) {
        const t = s / 20;
        const p = {
          x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t,
          y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t,
        };
        const inside =
          p.x > mid.x + 0.5 && p.x < mid.x + mid.width - 0.5 &&
          p.y > mid.y + 0.5 && p.y < mid.y + mid.height - 0.5;
        expect(inside).toBe(false);
      }
    }
  });
});

describe('parallel edges', () => {
  it('assigns stable distinct lane indices to parallel edges', () => {
    const lines = [line('l1', 'a', 'b'), line('l2', 'a', 'b'), line('l3', 'a', 'b')];
    const idx = lines.map((l) => parallelIndex(l, lines));
    expect(idx.map((i) => i.total)).toEqual([3, 3, 3]);
    // indices are a permutation of 0..2
    expect(idx.map((i) => i.index).sort()).toEqual([0, 1, 2]);
  });

  it('produces different routes for parallel edges', () => {
    const nodes = [node('a', 0, 0), node('b', 300, 0)];
    const lines = [line('l1', 'a', 'b'), line('l2', 'a', 'b')];
    const routed = routeAllLines(nodes, [], lines);
    expect(JSON.stringify(routed[0].routePoints)).not.toBe(JSON.stringify(routed[1].routePoints));
  });
});

describe('self-loops', () => {
  it('routes a self-loop back to the same node', () => {
    const nodes = [node('a', 0, 0)];
    const lines = [line('loop', 'a', 'a')];
    const routed = routeAllLines(nodes, [], lines);
    const pts = routed[0].routePoints!;
    expect(pts.length).toBeGreaterThanOrEqual(3);
    // loop extends to the right of the node then returns
    const maxX = Math.max(...pts.map((p) => p.x));
    expect(maxX).toBeGreaterThan(nodes[0].x + nodes[0].width);
  });
});

describe('groups & proxy ports', () => {
  it('hiddenNodeIds hides members of a collapsed group', () => {
    const g = group('g1', ['a', 'b'], { x: -20, y: -20, w: 200, h: 120 }, { isCollapsed: true });
    const hidden = hiddenNodeIds([g]);
    expect(hidden.has('a')).toBe(true);
    expect(hidden.has('b')).toBe(true);
  });

  it('resolves nested collapsed groups to the outermost collapsed ancestor', () => {
    const inner = group('inner', ['a'], { x: 0, y: 0, w: 120, h: 80 }, { parentGroupId: 'outer' });
    const outer = group('outer', ['a'], { x: -20, y: -20, w: 300, h: 200 }, { isCollapsed: true });
    const anc = collapsedAncestor('a', [inner, outer]);
    expect(anc?.id).toBe('outer');
  });

  it('external edges converge onto the collapsed group proxy box', () => {
    const nodes = [node('a', 0, 0), node('b', 60, 0), node('ext', 400, 0)];
    const g = group('g1', ['a', 'b'], { x: -20, y: -20, w: 160, h: 100 }, { isCollapsed: true });
    const lines = [line('l1', 'a', 'ext')];
    const routed = routeAllLines(nodes, [g], lines);
    const pts = routed[0].routePoints!;
    // start point should lie on the collapsed group box, not on node 'a'
    const start = pts[0];
    const onGroup =
      start.x >= g.x - 1 && start.x <= g.x + g.width + 1 &&
      start.y >= g.y - 1 && start.y <= g.y + 40 + 1;
    expect(onGroup).toBe(true);
  });

  it('expanding a group restores routing to the real node port', () => {
    const nodes = [node('a', 0, 0), node('b', 60, 0), node('ext', 400, 0)];
    const collapsed = group('g1', ['a', 'b'], { x: -20, y: -20, w: 160, h: 100 }, { isCollapsed: true });
    const expanded = { ...collapsed, isCollapsed: false };
    const lines = [line('l1', 'a', 'ext')];
    const r1 = routeAllLines(nodes, [collapsed], lines);
    const r2 = routeAllLines(nodes, [expanded], lines);
    expect(JSON.stringify(r1[0].routePoints)).not.toBe(JSON.stringify(r2[0].routePoints));
  });
});

describe('fixed waypoints & conflicts', () => {
  it('preserves user fixed waypoints in the route', () => {
    const nodes = [node('a', 0, 0), node('b', 400, 0)];
    const wp = { x: 200, y: 120 };
    const lines = [line('l1', 'a', 'b', { waypoints: [wp] })];
    const routed = routeAllLines(nodes, [], lines);
    const pts = routed[0].routePoints!;
    // the waypoint coordinate must appear on the route
    const hasWp = pts.some((p) => p.x === wp.x && p.y === wp.y);
    expect(hasWp).toBe(true);
  });

  it('marks a fixed waypoint inside an obstacle as a conflict', () => {
    const nodes = [node('a', 0, 0), node('b', 400, 0), node('wall', 180, 90, 80, 80)];
    const wp = { x: 200, y: 120 }; // inside 'wall'
    const lines = [line('l1', 'a', 'b', { waypoints: [wp] })];
    const routed = routeAllLines(nodes, [], lines);
    expect(routed[0].conflictWaypoints).toContain(0);
  });

  it('does not flag waypoints that are clear of obstacles', () => {
    const nodes = [node('a', 0, 0), node('b', 400, 0)];
    const lines = [line('l1', 'a', 'b', { waypoints: [{ x: 200, y: 200 }] })];
    const routed = routeAllLines(nodes, [], lines);
    expect(routed[0].conflictWaypoints).toEqual([]);
  });
});

describe('incremental re-routing', () => {
  it('only recomputes lines affected by a moved node', () => {
    const nodes = [node('a', 0, 0), node('b', 300, 0), node('c', 0, 400), node('d', 300, 400)];
    const lines = [line('l1', 'a', 'b'), line('l2', 'c', 'd')];
    const routed = routeAllLines(nodes, [], lines);

    // move node 'a' only
    const moved = nodes.map((n) => (n.id === 'a' ? { ...n, x: 20, y: 20 } : n));
    const affected = computeAffectedLineIds(nodes, moved, [], routed);
    expect(affected.has('l1')).toBe(true);
    expect(affected.has('l2')).toBe(false);
  });

  it('keeps unaffected line objects referentially identical', () => {
    const nodes = [node('a', 0, 0), node('b', 300, 0), node('c', 0, 400), node('d', 300, 400)];
    const lines = [line('l1', 'a', 'b'), line('l2', 'c', 'd')];
    const routed = routeAllLines(nodes, [], lines);

    const moved = nodes.map((n) => (n.id === 'a' ? { ...n, x: 40, y: 40 } : n));
    const next = routeAffectedLines(nodes, moved, [], routed);
    const l2Before = routed.find((l) => l.id === 'l2')!;
    const l2After = next.find((l) => l.id === 'l2')!;
    expect(l2After).toBe(l2Before); // untouched -> same reference
    const l1After = next.find((l) => l.id === 'l1')!;
    expect(l1After).not.toBe(routed.find((l) => l.id === 'l1'));
  });

  it('continuous drag converges to the same route as a single move', () => {
    const nodes = [node('a', 0, 0), node('b', 300, 0)];
    const lines = [line('l1', 'a', 'b')];
    let routed = routeAllLines(nodes, [], lines);

    // simulate a continuous drag in small increments to (60, 40)
    let prev = nodes;
    for (let step = 1; step <= 6; step++) {
      const cur = nodes.map((n) => (n.id === 'a' ? { ...n, x: 10 * step, y: (40 / 6) * step } : n));
      routed = routeAffectedLines(prev, cur, [], routed);
      prev = cur;
    }
    const finalNodes = nodes.map((n) => (n.id === 'a' ? { ...n, x: 60, y: 40 } : n));
    const oneShot = routeAllLines(finalNodes, [], lines);
    expect(JSON.stringify(routed[0].routePoints)).toBe(JSON.stringify(oneShot[0].routePoints));
  });
});
