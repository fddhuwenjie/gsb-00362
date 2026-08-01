import { describe, it, expect } from 'vitest';
import {
  manhattanRoute,
  fallbackPath,
  simplifyOrthogonal,
  isOrthogonalPath,
  pathIntersectsObstacle,
  pointInAnyObstacle,
  routeAllLines,
  rerouteAffectedLines,
  normalizeDiagram,
  resolveLineForRender,
  getCollapsedGroupForNode,
  type Obstacle,
  type Point,
} from '@/utils/routing';
import { getLinePath } from '@/utils/geometry';
import type { FlowNode, FlowLine, NodeGroup, Diagram, Waypoint } from '@/types';

function node(
  id: string,
  x: number,
  y: number,
  width = 120,
  height = 60,
  extra: Partial<FlowNode> = {}
): FlowNode {
  return {
    id,
    type: 'rectangle',
    x,
    y,
    width,
    height,
    text: id,
    fontSize: 14,
    bgColor: '#fff',
    borderColor: '#000',
    borderWidth: 2,
    ...extra,
  };
}

function line(
  id: string,
  from: string,
  to: string,
  fromAnchor: FlowLine['fromAnchor'] = 'right',
  toAnchor: FlowLine['toAnchor'] = 'left',
  extra: Partial<FlowLine> = {}
): FlowLine {
  return {
    id,
    fromNodeId: from,
    fromAnchor,
    toNodeId: to,
    toAnchor,
    type: 'polyline',
    arrowStart: 'none',
    arrowEnd: 'solid',
    label: '',
    color: '#1e40af',
    width: 2,
    waypoints: [],
    conflicts: [],
    ...extra,
  };
}

function group(
  id: string,
  nodeIds: string[],
  x: number,
  y: number,
  width: number,
  height: number,
  extra: Partial<NodeGroup> = {}
): NodeGroup {
  return {
    id,
    name: id,
    nodeIds,
    isCollapsed: false,
    color: '#3b82f6',
    x,
    y,
    width,
    height,
    ...extra,
  };
}

function diagram(nodes: FlowNode[], lines: FlowLine[], groups: NodeGroup[] = []): Diagram {
  return {
    id: 'test',
    title: 'test',
    mode: 'flowchart',
    nodes,
    lines,
    groups,
    comments: [],
    versions: [],
    createdAt: 0,
    updatedAt: 0,
  };
}

function routeDiagram(d: Diagram): Diagram {
  return routeAllLines(d);
}

function getLine(d: Diagram, id: string): FlowLine {
  return d.lines.find((l) => l.id === id)!;
}

function fullPoints(l: FlowLine, nodes: FlowNode[], groups: NodeGroup[] = []): Point[] {
  const resolved = resolveLineForRender(l, nodes, groups);
  return resolved.points;
}

describe('manhattanRoute core', () => {
  it('produces a straight orthogonal path when no obstacles', () => {
    const start = { x: 0, y: 0 };
    const end = { x: 200, y: 0 };
    const res = manhattanRoute({
      start,
      startDir: 'right',
      end,
      endDir: 'right',
      obstacles: [],
    });
    expect(res.found).toBe(true);
    expect(res.points).toEqual([start, end]);
    expect(isOrthogonalPath(res.points)).toBe(true);
  });

  it('respects start direction (first segment horizontal for right anchor)', () => {
    const start = { x: 100, y: 100 };
    const end = { x: 100, y: 300 };
    const res = manhattanRoute({
      start,
      startDir: 'right',
      end,
      endDir: 'down',
      obstacles: [],
    });
    expect(res.found).toBe(true);
    const firstSeg = res.points[1];
    expect(firstSeg.y).toBe(start.y);
    expect(firstSeg.x).toBeGreaterThan(start.x);
  });

  it('respects end direction (last segment enters target correctly)', () => {
    const start = { x: 0, y: 0 };
    const end = { x: 200, y: 200 };
    const res = manhattanRoute({
      start,
      startDir: 'right',
      end,
      endDir: 'up',
      obstacles: [],
    });
    expect(res.found).toBe(true);
    const before = res.points[res.points.length - 2];
    expect(before.x).toBe(end.x);
    expect(before.y).toBeGreaterThan(end.y);
  });

  it('routes around an intersecting obstacle and does not cross it', () => {
    const start = { x: 200, y: 130 };
    const end = { x: 500, y: 130 };
    const obstacles: Obstacle[] = [
      { id: 'block', kind: 'node', left: 288, right: 372, top: 88, bottom: 172 },
    ];
    const res = manhattanRoute({
      start,
      startDir: 'right',
      end,
      endDir: 'right',
      obstacles,
    });
    expect(res.found).toBe(true);
    expect(isOrthogonalPath(res.points)).toBe(true);
    expect(pathIntersectsObstacle(res.points, obstacles)).toBe(false);
    for (const p of res.points) {
      expect(pointInAnyObstacle(p, obstacles)).toBeNull();
    }
  });

  it('navigates a narrow corridor between two obstacles', () => {
    const start = { x: 0, y: 100 };
    const end = { x: 400, y: 100 };
    const obstacles: Obstacle[] = [
      { id: 'top', kind: 'node', left: 100, right: 300, top: 0, bottom: 80 },
      { id: 'bot', kind: 'node', left: 100, right: 300, top: 120, bottom: 240 },
    ];
    const res = manhattanRoute({
      start,
      startDir: 'right',
      end,
      endDir: 'right',
      obstacles,
    });
    expect(res.found).toBe(true);
    expect(pathIntersectsObstacle(res.points, obstacles)).toBe(false);
  });

  it('returns found:false when fully enclosed (no fallback)', () => {
    const start = { x: 200, y: 200 };
    const end = { x: 800, y: 200 };
    const wall: Obstacle[] = [
      { id: 'top', kind: 'node', left: 130, right: 270, top: 130, bottom: 145 },
      { id: 'bot', kind: 'node', left: 130, right: 270, top: 255, bottom: 270 },
      { id: 'left', kind: 'node', left: 130, right: 145, top: 130, bottom: 270 },
      { id: 'right', kind: 'node', left: 255, right: 270, top: 130, bottom: 270 },
    ];
    const res = manhattanRoute({
      start,
      startDir: 'right',
      end,
      endDir: 'right',
      obstacles: wall,
    });
    expect(res.found).toBe(false);
    expect(res.points).toHaveLength(0);
  });

  it('is deterministic: repeated calls yield identical points', () => {
    const start = { x: 50, y: 80 };
    const end = { x: 420, y: 300 };
    const obstacles: Obstacle[] = [
      { id: 'a', kind: 'node', left: 150, right: 220, top: 40, bottom: 160 },
      { id: 'b', kind: 'node', left: 280, right: 360, top: 180, bottom: 280 },
    ];
    const r1 = manhattanRoute({ start, startDir: 'right', end, endDir: 'up', obstacles });
    const r2 = manhattanRoute({ start, startDir: 'right', end, endDir: 'up', obstacles });
    expect(r1).toEqual(r2);
  });
});

describe('fallbackPath', () => {
  it('returns a deterministic orthogonal degraded path', () => {
    const start = { x: 0, y: 0 };
    const end = { x: 100, y: 100 };
    const p1 = fallbackPath(start, 'right', end, 'up');
    const p2 = fallbackPath(start, 'right', end, 'up');
    expect(p1).toEqual(p2);
    expect(isOrthogonalPath(p1)).toBe(true);
    expect(p1[0]).toEqual(start);
    expect(p1[p1.length - 1]).toEqual(end);
  });
});

describe('simplifyOrthogonal', () => {
  it('removes collinear interior points but keeps forced indices', () => {
    const pts: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 10 },
      { x: 20, y: 20 },
    ];
    const simplified = simplifyOrthogonal(pts);
    expect(simplified).toEqual([
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
    ]);

    const keep = new Set<number>([2]);
    const kept = simplifyOrthogonal(pts, keep);
    expect(kept).toContainEqual({ x: 20, y: 0 });
  });
});

describe('full diagram routing', () => {
  it('routes a simple two-node connection orthogonally from anchor directions', () => {
    const n1 = node('a', 100, 100);
    const n2 = node('b', 400, 100);
    const l = line('l1', 'a', 'b', 'right', 'left');
    const routed = routeDiagram(diagram([n1, n2], [l]));
    const pts = fullPoints(getLine(routed, 'l1'), routed.nodes, routed.groups);
    expect(pts.length).toBeGreaterThanOrEqual(2);
    expect(isOrthogonalPath(pts)).toBe(true);
    expect(pts[0]).toEqual({ x: 220, y: 130 });
    expect(pts[pts.length - 1]).toEqual({ x: 400, y: 130 });
    expect(pts[1].y).toBe(130);
  });

  it('does not pass through node bodies', () => {
    const n1 = node('a', 100, 100);
    const n2 = node('b', 500, 100);
    const block = node('block', 280, 90, 80, 80);
    const l = line('l1', 'a', 'b', 'right', 'left');
    const routed = routeDiagram(diagram([n1, n2, block], [l]));
    const rl = getLine(routed, 'l1');
    expect(rl.conflicts || []).toHaveLength(0);
    const pts = fullPoints(rl, routed.nodes, routed.groups);
    for (const p of pts) {
      expect(
        p.x > block.x && p.x < block.x + block.width && p.y > block.y && p.y < block.y + block.height
      ).toBe(false);
    }
  });

  it('self-loop produces a closed orthogonal loop with multiple points', () => {
    const n1 = node('a', 100, 100);
    const l = line('self', 'a', 'a', 'right', 'right');
    const routed = routeDiagram(diagram([n1], [l]));
    const pts = fullPoints(getLine(routed, 'self'), routed.nodes);
    expect(pts.length).toBeGreaterThanOrEqual(4);
    expect(isOrthogonalPath(pts)).toBe(true);
    expect(pts[0]).toEqual(pts[pts.length - 1]);
  });

  it('self-loop between different anchors on same node routes around', () => {
    const n1 = node('a', 100, 100, 120, 60);
    const l = line('self2', 'a', 'a', 'right', 'bottom');
    const routed = routeDiagram(diagram([n1], [l]));
    const pts = fullPoints(getLine(routed, 'self2'), routed.nodes);
    expect(isOrthogonalPath(pts)).toBe(true);
    expect(pts.length).toBeGreaterThanOrEqual(4);
  });

  it('parallel edges between same anchors produce different paths', () => {
    const n1 = node('a', 100, 100);
    const n2 = node('b', 500, 100);
    const l1 = line('p1', 'a', 'b', 'right', 'left');
    const l2 = line('p2', 'a', 'b', 'right', 'left');
    const routed = routeDiagram(diagram([n1, n2], [l1, l2]));
    const pts1 = fullPoints(getLine(routed, 'p1'), routed.nodes, routed.groups);
    const pts2 = fullPoints(getLine(routed, 'p2'), routed.nodes, routed.groups);
    expect(JSON.stringify(pts1)).not.toEqual(JSON.stringify(pts2));
    expect(isOrthogonalPath(pts1)).toBe(true);
    expect(isOrthogonalPath(pts2)).toBe(true);
  });

  it('preserves fixed waypoints exactly and marks them fixed', () => {
    const n1 = node('a', 100, 100);
    const n2 = node('b', 500, 100);
    const fixed: Waypoint = { x: 300, y: 250, fixed: true };
    const l = line('l1', 'a', 'b', 'right', 'left', { waypoints: [fixed] });
    const routed = routeDiagram(diagram([n1, n2], [l]));
    const rl = getLine(routed, 'l1');
    const match = rl.waypoints!.find((w) => w.x === 300 && w.y === 250);
    expect(match).toBeDefined();
    expect(match!.fixed).toBe(true);
  });

  it('marks fixed waypoint inside obstacle as conflict', () => {
    const n1 = node('a', 100, 100);
    const n2 = node('b', 500, 100);
    const block = node('block', 280, 240, 80, 80);
    const fixed: Waypoint = { x: 320, y: 280, fixed: true };
    const l = line('l1', 'a', 'b', 'right', 'left', { waypoints: [fixed] });
    const routed = routeDiagram(diagram([n1, n2, block], [l]));
    const rl = getLine(routed, 'l1');
    const conflict = (rl.conflicts || []).some((c) => c.type === 'fixed-waypoint-in-obstacle');
    expect(conflict).toBe(true);
    const wp = rl.waypoints!.find((w) => w.x === 320 && w.y === 280);
    expect(wp!.conflict).toBe(true);
  });

  it('labels act as obstacles for other lines', () => {
    const n1 = node('a', 100, 100);
    const n2 = node('b', 500, 100);
    const l1 = line('labeled', 'a', 'b', 'right', 'left', { label: 'A' });
    const n3 = node('c', 100, 260);
    const n4 = node('d', 500, 260);
    const l2 = line('other', 'c', 'd', 'right', 'left');
    const routed = routeDiagram(diagram([n1, n2, n3, n4], [l1, l2]));
    expect(getLine(routed, 'labeled').conflicts || []).toHaveLength(0);
    expect(getLine(routed, 'other').conflicts || []).toHaveLength(0);
  });

  it('getLinePath returns an SVG path and zero conflicts for clean routes', () => {
    const n1 = node('a', 100, 100);
    const n2 = node('b', 400, 100);
    const l = line('l1', 'a', 'b', 'right', 'left');
    const routed = routeDiagram(diagram([n1, n2], [l]));
    const { path, hidden, conflicts } = getLinePath(getLine(routed, 'l1'), routed.nodes, routed.groups);
    expect(path).toContain('M');
    expect(path).toContain('L');
    expect(hidden).toBe(false);
    expect(conflicts).toBe(0);
  });
});

describe('group collapse and proxy ports', () => {
  it('hides internal lines when group collapsed', () => {
    const n1 = node('a', 120, 120);
    const n2 = node('b', 300, 120);
    const g = group('g1', ['a', 'b'], 100, 100, 360, 120, { isCollapsed: true });
    const internal = line('i', 'a', 'b', 'right', 'left');
    const routed = routeDiagram(diagram([n1, n2], [internal], [g]));
    const resolved = resolveLineForRender(getLine(routed, 'i'), routed.nodes, routed.groups);
    expect(resolved.hidden).toBe(true);
  });

  it('external edges converge to a stable proxy port on the collapsed frame', () => {
    const inner = node('a', 120, 120);
    const outer = node('b', 600, 120);
    const g = group('g1', ['a'], 100, 100, 200, 100, { isCollapsed: true });
    const l = line('ext', 'a', 'b', 'right', 'left');
    const routed1 = routeDiagram(diagram([inner, outer], [l], [g]));
    const pts1 = fullPoints(getLine(routed1, 'ext'), routed1.nodes, routed1.groups);
    const start1 = pts1[0];
    expect(start1.x).toBe(g.x + g.width);
    expect(start1.y).toBeGreaterThanOrEqual(g.y);
    expect(start1.y).toBeLessThanOrEqual(g.y + 38);

    const routed2 = routeDiagram(diagram([inner, outer], [l], [g]));
    const pts2 = fullPoints(getLine(routed2, 'ext'), routed2.nodes, routed2.groups);
    expect(pts2[0]).toEqual(start1);
  });

  it('expanding restores original node port endpoints', () => {
    const inner = node('a', 120, 120);
    const outer = node('b', 600, 120);
    const g = group('g1', ['a'], 100, 100, 200, 100, { isCollapsed: false });
    const l = line('ext', 'a', 'b', 'right', 'left');
    const routed = routeDiagram(diagram([inner, outer], [l], [g]));
    const pts = fullPoints(getLine(routed, 'ext'), routed.nodes, routed.groups);
    expect(pts[0]).toEqual({ x: inner.x + inner.width, y: inner.y + inner.height / 2 });
    expect(pts[pts.length - 1]).toEqual({ x: outer.x, y: outer.y + outer.height / 2 });
  });

  it('nested collapsed group resolves to the outermost collapsed ancestor', () => {
    const n = node('a', 130, 130);
    const inner = group('inner', ['a'], 110, 110, 160, 100, { parentGroupId: 'outer' });
    const outer = group('outer', ['a'], 90, 90, 240, 160, { isCollapsed: true });
    const collapsed = getCollapsedGroupForNode('a', [n], [inner, outer]);
    expect(collapsed!.id).toBe('outer');
  });
});

describe('incremental rerouting', () => {
  function twoIndependentLines(): Diagram {
    const a = node('a', 100, 100);
    const b = node('b', 400, 100);
    const c = node('c', 100, 800);
    const d = node('d', 400, 800);
    const l1 = line('near', 'a', 'b', 'right', 'left');
    const l2 = line('far', 'c', 'd', 'right', 'left');
    return routeDiagram(diagram([a, b, c, d], [l1, l2]));
  }

  it('only reroutes edges whose bounding box is affected by a moved node', () => {
    const d = twoIndependentLines();
    const before = JSON.stringify(d.lines.find((l) => l.id === 'far')!.waypoints);

    const movedNodes = d.nodes.map((n) => (n.id === 'a' ? { ...n, x: 150 } : n));
    const oldBounds = new Map<string, { left: number; right: number; top: number; bottom: number }>();
    oldBounds.set('a', { left: 88, right: 232, top: 88, bottom: 172 });
    const moved = { ...d, nodes: movedNodes };
    const result = rerouteAffectedLines(moved, ['a'], oldBounds);

    expect(result.affectedIds).toContain('near');
    expect(result.affectedIds).not.toContain('far');
    const farAfter = result.lines.find((l) => l.id === 'far')!;
    expect(JSON.stringify(farAfter.waypoints)).toEqual(before);
  });

  it('unrelated node changes do not alter existing paths', () => {
    const d = twoIndependentLines();
    const before = JSON.stringify(d.lines.find((l) => l.id === 'far')!.waypoints);

    const movedNodes = d.nodes.map((n) => (n.id === 'a' ? { ...n, x: n.x + 10 } : n));
    const oldBounds = new Map<string, { left: number; right: number; top: number; bottom: number }>();
    oldBounds.set('a', { left: 88, right: 232, top: 88, bottom: 172 });
    const result = rerouteAffectedLines({ ...d, nodes: movedNodes }, ['a'], oldBounds);
    const farAfter = result.lines.find((l) => l.id === 'far')!;
    expect(JSON.stringify(farAfter.waypoints)).toEqual(before);
  });

  it('reroutes a line when a moved node becomes a new obstacle in its path', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const mover = node('m', 700, 100);
    const l = line('l', 'a', 'b', 'right', 'left');
    const d = routeDiagram(diagram([a, b, mover], [l]));
    const straight = d.lines[0].waypoints!.length;

    const movedNodes = d.nodes.map((n) => (n.id === 'm' ? { ...n, x: 280, y: 90, width: 80, height: 80 } : n));
    const oldBounds = new Map<string, { left: number; right: number; top: number; bottom: number }>();
    oldBounds.set('m', { left: 688, right: 832, top: 88, bottom: 172 });
    const result = rerouteAffectedLines({ ...d, nodes: movedNodes }, ['m'], oldBounds);
    const after = result.lines.find((x) => x.id === 'l')!;
    expect(result.affectedIds).toContain('l');
    expect(after.waypoints!.length).toBeGreaterThan(straight);
    expect(after.conflicts || []).toHaveLength(0);
  });
});

describe('determinism and byte-level export consistency', () => {
  it('same input produces identical routed diagram across runs', () => {
    const build = () => {
      const nodes = [
        node('n1', 80, 80),
        node('n2', 380, 80),
        node('n3', 680, 80),
        node('n4', 80, 320),
        node('n5', 380, 320, 100, 100),
        node('n6', 680, 320),
      ];
      const lines = [
        line('e1', 'n1', 'n2', 'right', 'left'),
        line('e2', 'n2', 'n3', 'right', 'left'),
        line('e3', 'n1', 'n4', 'bottom', 'top'),
        line('e4', 'n2', 'n5', 'bottom', 'top'),
        line('e5', 'n3', 'n6', 'bottom', 'top'),
        line('e6', 'n4', 'n5', 'right', 'left'),
        line('e7', 'n5', 'n6', 'right', 'left'),
      ];
      return diagram(nodes, lines);
    };
    const a = JSON.stringify(routeDiagram(build()));
    const b = JSON.stringify(routeDiagram(build()));
    expect(a).toEqual(b);
  });

  it('complex graph 1 is byte-identical across repeated runs and normalize round-trip', () => {
    const build = () => {
      const nodes = [
        node('a1', 60, 60),
        node('a2', 300, 40, 120, 80),
        node('a3', 560, 60),
        node('a4', 60, 280),
        node('a5', 300, 260, 140, 90),
        node('a6', 560, 280),
        node('a7', 60, 500),
        node('a8', 560, 500),
      ];
      const lines = [
        line('x1', 'a1', 'a2', 'right', 'left'),
        line('x2', 'a2', 'a3', 'right', 'left', { label: 'step' }),
        line('x3', 'a1', 'a4', 'bottom', 'top'),
        line('x4', 'a4', 'a5', 'right', 'left'),
        line('x5', 'a5', 'a6', 'right', 'left'),
        line('x6', 'a3', 'a6', 'bottom', 'top'),
        line('x7', 'a4', 'a7', 'bottom', 'top'),
        line('x8', 'a6', 'a8', 'bottom', 'top'),
        line('x9', 'a7', 'a8', 'right', 'left'),
        line('x10', 'a1', 'a5', 'right', 'left'),
      ];
      return diagram(nodes, lines);
    };
    const first = routeDiagram(build());
    const second = routeDiagram(build());
    const s1 = JSON.stringify(first);
    const s2 = JSON.stringify(second);
    expect(s1).toEqual(s2);

    const roundTrip = normalizeDiagram(JSON.parse(s1));
    expect(JSON.stringify(roundTrip)).toEqual(s1);
  });

  it('complex graph 2 with groups and parallel edges is byte-identical across runs', () => {
    const build = () => {
      const nodes = [
        node('g1a', 120, 120),
        node('g1b', 300, 120),
        node('g2a', 120, 400),
        node('g2b', 300, 400),
        node('hub', 560, 260, 120, 80),
        node('sink', 780, 260),
      ];
      const groups = [
        group('gp1', ['g1a', 'g1b'], 100, 100, 340, 110),
        group('gp2', ['g2a', 'g2b'], 100, 380, 340, 110),
      ];
      const lines = [
        line('y1', 'g1a', 'hub', 'right', 'left'),
        line('y2', 'g1b', 'hub', 'right', 'left'),
        line('y3', 'g1a', 'hub', 'right', 'left'),
        line('y4', 'g2a', 'hub', 'right', 'left'),
        line('y5', 'hub', 'sink', 'right', 'left'),
        line('y6', 'g1a', 'g2a', 'bottom', 'top'),
      ];
      return diagram(nodes, lines, groups);
    };
    const a = JSON.stringify(routeDiagram(build()));
    const b = JSON.stringify(routeDiagram(build()));
    expect(a).toEqual(b);

    const roundTrip = normalizeDiagram(JSON.parse(a));
    expect(JSON.stringify(roundTrip)).toEqual(a);
  });
});
