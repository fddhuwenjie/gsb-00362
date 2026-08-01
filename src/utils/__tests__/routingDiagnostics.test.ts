import { describe, it, expect } from 'vitest';
import {
  computeLineDiagnostics,
  computeDiagramDiagnostics,
  computeNormalizedDiagnostics,
  computeRerouteDiagnostics,
  compareLineDiagnostics,
  compareSnapshots,
  serializeDiagnostics,
  deserializeDiagnostics,
  serializeDiagnosticsMap,
  deserializeDiagnosticsMap,
  diagnosticsFingerprint,
} from '@/utils/routingDiagnostics';
import {
  NODE_PAD,
  resolveLineForRender,
} from '@/utils/routing';
import {
  normalizeWithVersionsDiagnostics,
} from '@/utils/routingVersion';
import type {
  FlowNode,
  FlowLine,
  NodeGroup,
  Diagram,
  Waypoint,
  VersionSnapshot,
} from '@/types';

function node(id: string, x: number, y: number, width = 120, height = 60, extra: Partial<FlowNode> = {}): FlowNode {
  return {
    id, type: 'rectangle', x, y, width, height,
    text: id, fontSize: 14, bgColor: '#fff', borderColor: '#000', borderWidth: 2, ...extra,
  };
}

function line(
  id: string, from: string, to: string,
  fromAnchor: FlowLine['fromAnchor'] = 'right',
  toAnchor: FlowLine['toAnchor'] = 'left',
  extra: Partial<FlowLine> = {}
): FlowLine {
  return {
    id, fromNodeId: from, fromAnchor, toNodeId: to, toAnchor,
    type: 'polyline', arrowStart: 'none', arrowEnd: 'solid',
    label: '', color: '#1e40af', width: 2, waypoints: [], conflicts: [], ...extra,
  };
}

function diagram(nodes: FlowNode[], lines: FlowLine[], groups: NodeGroup[] = []): Diagram {
  const d: Diagram = {
    id: 't', title: 't', mode: 'flowchart', nodes, lines, groups,
    comments: [], versions: [], createdAt: 0, updatedAt: 0,
  };
  return normalizeWithVersionsDiagnostics(d).diagram;
}

describe('diagnostics come from actual routing process', () => {
  it('captures real endpoints, obstacles, and segment scores for a simple route', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const c = node('c', 300, 200, 80, 60);
    const d = diagram([a, b, c], [line('l', 'a', 'b')]);

    const diag = computeLineDiagnostics(d, 'l', 'initial');
    expect(diag).not.toBeNull();
    if (!diag) return;

    expect(diag.endpoints.from.nodeId).toBe('a');
    expect(diag.endpoints.from.anchor).toBe('right');
    expect(diag.endpoints.to.nodeId).toBe('b');
    expect(diag.endpoints.to.anchor).toBe('left');
    expect(diag.endpoints.from.point.x).toBe(220);
    expect(diag.endpoints.to.point.x).toBe(500);
    expect(diag.endpoints.from.viaProxy).toBe(false);

    expect(diag.obstacles.length).toBe(1);
    expect(diag.obstacles[0].id).toBe('c');
    expect(diag.obstacles[0].kind).toBe('node');

    expect(diag.segments.length).toBe(1);
    expect(diag.segments[0].found).toBe(true);
    expect(diag.segments[0].iterations).toBeGreaterThan(0);
    expect(diag.segments[0].statesExplored).toBeGreaterThan(0);

    expect(diag.degraded).toBe(false);
    expect(diag.degradationReason).toBeNull();
    expect(diag.selfLoop).toBe(false);
    expect(diag.hidden).toBe(false);

    expect(diag.pathHash).toHaveLength(8);
    expect(diag.routingInputHash).toHaveLength(8);
    expect(diag.pathVersion).toBeGreaterThanOrEqual(1);
    expect(diag.lastTrigger).toBe('initial');
  });

  it('captures degradation reason when route is blocked', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const walls = [
      node('top', 140, 40, 120, 20),
      node('bot', 140, 200, 120, 20),
      node('left', 130, 40, 20, 180),
      node('right', 250, 40, 20, 180),
    ];
    const d = diagram([a, b, ...walls], [line('l', 'a', 'b')]);

    const diag = computeLineDiagnostics(d, 'l', 'node-drag');
    expect(diag).not.toBeNull();
    if (!diag) return;

    expect(diag.degraded).toBe(true);
    expect(diag.degradationReason).not.toBeNull();
    expect(diag.lastTrigger).toBe('node-drag');
  });

  it('captures fixed waypoints and their conflict status', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const block = node('block', 300, 240, 100, 80);
    const wp: Waypoint = { id: 'wp1', x: 350, y: 280, fixed: true };
    const d = diagram(
      [a, b, block],
      [line('l', 'a', 'b', 'right', 'left', { waypoints: [wp] })]
    );

    const diag = computeLineDiagnostics(d, 'l', 'waypoint-add');
    expect(diag).not.toBeNull();
    if (!diag) return;

    expect(diag.fixedWaypoints.length).toBe(1);
    expect(diag.fixedWaypoints[0].id).toBe('wp1');
    expect(diag.fixedWaypoints[0].inObstacle).toBe(true);
    expect(diag.fixedWaypoints[0].obstacleId).toBe('block');
    expect(diag.fixedWaypoints[0].obstacleKind).toBe('node');
    expect(diag.lastTrigger).toBe('waypoint-add');
  });

  it('captures proxy port info for collapsed groups', () => {
    const a = node('a', 120, 120);
    const b = node('b', 600, 120);
    const g: NodeGroup = {
      id: 'g1', name: 'G', nodeIds: ['a'], isCollapsed: true,
      color: '#3b82f6', x: 100, y: 100, width: 200, height: 100,
    };
    const d = diagram([a, b], [line('l', 'a', 'b')], [g]);

    const diag = computeLineDiagnostics(d, 'l', 'group-toggle');
    expect(diag).not.toBeNull();
    if (!diag) return;

    expect(diag.endpoints.from.viaProxy).toBe(true);
    expect(diag.endpoints.from.proxyGroupId).toBe('g1');
    expect(diag.endpoints.to.viaProxy).toBe(false);
  });

  it('captures self-loop diagnostics', () => {
    const a = node('a', 100, 100);
    const d = diagram([a], [line('l', 'a', 'a', 'right', 'bottom')]);

    const diag = computeLineDiagnostics(d, 'l', 'line-add');
    expect(diag).not.toBeNull();
    if (!diag) return;

    expect(diag.selfLoop).toBe(true);
    expect(diag.pathPoints.length).toBeGreaterThanOrEqual(3);
  });

  it('pathPoints match the actual rendered path', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const d = diagram([a, b], [line('l', 'a', 'b')]);
    const lineObj = d.lines[0];

    const diag = computeLineDiagnostics(d, 'l', 'manual-recalc');
    expect(diag).not.toBeNull();
    if (!diag) return;

    const resolved = resolveLineForRender(lineObj, d.nodes, d.groups);
    const diagPoints = diag.pathPoints;
    expect(diagPoints.length).toBe(resolved.points.length);
    for (let i = 0; i < resolved.points.length; i++) {
      expect(diagPoints[i].x).toBeCloseTo(resolved.points[i].x, 1);
      expect(diagPoints[i].y).toBeCloseTo(resolved.points[i].y, 1);
    }
  });
});

describe('diagnostics serialization and replay', () => {
  it('serializes and deserializes a single diagnostic without data loss', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const block = node('block', 280, 90, 80, 80);
    const d = diagram([a, b, block], [line('l', 'a', 'b')]);

    const diag = computeLineDiagnostics(d, 'l', 'node-drag');
    expect(diag).not.toBeNull();
    if (!diag) return;

    const json = serializeDiagnostics(diag);
    const restored = deserializeDiagnostics(json);

    expect(restored.lineId).toBe(diag.lineId);
    expect(restored.schemaVersion).toBe(1);
    expect(restored.pathHash).toBe(diag.pathHash);
    expect(restored.routingInputHash).toBe(diag.routingInputHash);
    expect(restored.degraded).toBe(diag.degraded);
    expect(restored.obstacles).toEqual(diag.obstacles);
    expect(restored.endpoints).toEqual(diag.endpoints);
    expect(restored.segments).toEqual(diag.segments);
    expect(restored.fixedWaypoints).toEqual(diag.fixedWaypoints);
    expect(restored.pathPoints).toEqual(diag.pathPoints);
    expect(restored.lastTrigger).toBe(diag.lastTrigger);
    expect(restored.totalBends).toBe(diag.totalBends);
    expect(restored.totalLength).toBe(diag.totalLength);
  });

  it('serialized diagnostics still explain the same path after JSON round-trip', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const d = diagram([a, b], [line('l', 'a', 'b')]);

    const diag = computeLineDiagnostics(d, 'l', 'import');
    expect(diag).not.toBeNull();
    if (!diag) return;

    const json = serializeDiagnostics(diag);
    const restored = deserializeDiagnostics(json);

    const fp1 = diagnosticsFingerprint(diag);
    const fp2 = diagnosticsFingerprint(restored);
    expect(fp2).toBe(fp1);

    expect(restored.pathHash).toBe(diag.pathHash);
    expect(restored.pathPoints.length).toBe(diag.pathPoints.length);
    expect(restored.obstacles.length).toBe(diag.obstacles.length);
  });

  it('serializes and deserializes a diagnostics map', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const c = node('c', 100, 400);
    const d = diagram(
      [a, b, c],
      [line('l1', 'a', 'b'), line('l2', 'a', 'c', 'bottom', 'top')]
    );

    const allDiags = computeDiagramDiagnostics(d, 'import');
    expect(allDiags.size).toBe(2);

    const json = serializeDiagnosticsMap(allDiags);
    const restored = deserializeDiagnosticsMap(json);

    expect(restored.size).toBe(2);
    expect(restored.get('l1')?.pathHash).toBe(allDiags.get('l1')?.pathHash);
    expect(restored.get('l2')?.pathHash).toBe(allDiags.get('l2')?.pathHash);
  });

  it('rejects unsupported schema versions', () => {
    const bad = JSON.stringify({ schemaVersion: 99, lineId: 'x' });
    expect(() => deserializeDiagnostics(bad)).toThrow(/schema version/);
  });

  it('re-importing a JSON diagram produces diagnostics that explain the same path', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const block = node('block', 300, 90, 80, 80);
    const d = diagram([a, b, block], [line('l', 'a', 'b')]);

    const diagBefore = computeLineDiagnostics(d, 'l', 'import');
    expect(diagBefore).not.toBeNull();
    if (!diagBefore) return;

    const exported = JSON.parse(JSON.stringify(d));
    const reimported = normalizeWithVersionsDiagnostics(exported).diagram;
    const diagAfter = computeLineDiagnostics(reimported, 'l', 'import');
    expect(diagAfter).not.toBeNull();
    if (!diagAfter) return;

    expect(diagAfter.pathHash).toBe(diagBefore.pathHash);
    expect(diagAfter.routingInputHash).toBe(diagBefore.routingInputHash);
    expect(diagAfter.obstacles.length).toBe(diagBefore.obstacles.length);
    expect(diagAfter.totalBends).toBe(diagBefore.totalBends);
    expect(diagAfter.pathPoints).toEqual(diagBefore.pathPoints);
  });
});

describe('diagnostics toggle has no side effects', () => {
  it('toggling diagnostics does not change the diagram bytes', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const d = diagram([a, b], [line('l', 'a', 'b')]);

    const before = JSON.stringify(d);
    const diag = computeLineDiagnostics(d, 'l', 'manual-recalc');
    const after = JSON.stringify(d);

    expect(after).toBe(before);
    expect(diag).not.toBeNull();
  });

  it('computing diagnostics does not mutate the input diagram', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const d = diagram([a, b], [line('l', 'a', 'b')]);

    const before = JSON.stringify(d);
    computeDiagramDiagnostics(d, 'manual-recalc');
    const after = JSON.stringify(d);

    expect(after).toBe(before);
  });

  it('diagnostics do not appear in diagram JSON export', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const d = diagram([a, b], [line('l', 'a', 'b')]);

    const json = JSON.stringify(d);
    expect(json).not.toContain('"segments"');
    expect(json).not.toContain('"totalBends"');
    expect(json).not.toContain('"statesExplored"');
    expect(json).not.toContain('"degradationReason"');
  });

  it('unrelated edges have identical diagnostics before and after a remote edit', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const c = node('c', 100, 500);
    const dNode = node('d', 500, 500);
    const d = diagram(
      [a, b, c, dNode],
      [line('top', 'a', 'b'), line('bot', 'c', 'd')]
    );

    const diagBefore = computeLineDiagnostics(d, 'bot', 'initial');
    expect(diagBefore).not.toBeNull();
    if (!diagBefore) return;

    const moved = {
      ...d,
      nodes: d.nodes.map((n) => (n.id === 'a' ? { ...n, x: 150, y: 150 } : n)),
    };
    const rerouted = normalizeWithVersionsDiagnostics(moved).diagram;

    const diagAfter = computeLineDiagnostics(rerouted, 'bot', 'remote-op');
    expect(diagAfter).not.toBeNull();
    if (!diagAfter) return;

    expect(diagAfter.pathHash).toBe(diagBefore.pathHash);
    expect(diagAfter.routingInputHash).toBe(diagBefore.routingInputHash);
    expect(diagAfter.obstacles.length).toBe(diagBefore.obstacles.length);
    expect(diagAfter.totalBends).toBe(diagBefore.totalBends);
  });
});

describe('diagnostics comparison between versions', () => {
  it('detects no changes for identical diagrams', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const d = diagram([a, b], [line('l', 'a', 'b')]);

    const diag1 = computeLineDiagnostics(d, 'l', 'import');
    const diag2 = computeLineDiagnostics(d, 'l', 'import');
    expect(diag1).not.toBeNull();
    expect(diag2).not.toBeNull();
    if (!diag1 || !diag2) return;

    const cmp = compareLineDiagnostics(diag1, diag2);
    expect(cmp.pathChanged).toBe(false);
    expect(cmp.obstaclesChanged).toBe(false);
    expect(cmp.fixedWaypointsChanged).toBe(false);
    expect(cmp.degradationChanged).toBe(false);
    expect(cmp.changedSegments.length).toBe(0);
    expect(cmp.addedConflicts.length).toBe(0);
    expect(cmp.removedConflicts.length).toBe(0);
  });

  it('detects path changes when a node moves into the route', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const blocker = node('block', 900, 90, 80, 80);
    const d1 = diagram([a, b, blocker], [line('l', 'a', 'b')]);

    const moved = {
      ...d1,
      nodes: d1.nodes.map((n) => (n.id === 'block' ? { ...n, x: 280 } : n)),
    };
    const d2 = normalizeWithVersionsDiagnostics(moved).diagram;

    const diag1 = computeLineDiagnostics(d1, 'l', 'initial');
    const diag2 = computeLineDiagnostics(d2, 'l', 'node-drag');
    expect(diag1).not.toBeNull();
    expect(diag2).not.toBeNull();
    if (!diag1 || !diag2) return;

    const cmp = compareLineDiagnostics(diag1, diag2);
    expect(cmp.pathChanged).toBe(true);
    expect(cmp.obstaclesChanged).toBe(true);
    expect(cmp.changedSegments.length).toBeGreaterThan(0);
    expect(cmp.newPathHash).not.toBe(cmp.oldPathHash);
  });

  it('detects conflict changes when a fixed waypoint enters an obstacle', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 400);
    const block = node('block', 280, 240, 100, 80);

    const d1 = diagram([a, b, block], [line('l', 'a', 'b', 'right', 'left')]);
    const wp: Waypoint = { id: 'wp1', x: 330, y: 280, fixed: true };
    const d2 = normalizeWithVersionsDiagnostics({
      ...d1,
      lines: d1.lines.map((l) =>
        l.id === 'l'
          ? {
              ...l,
              waypoints: [wp],
              routing: { ...l.routing!, waypointsVersion: l.routing!.waypointsVersion + 1 },
            }
          : l
      ),
    }).diagram;

    const diag1 = computeLineDiagnostics(d1, 'l', 'initial');
    const diag2 = computeLineDiagnostics(d2, 'l', 'waypoint-add');
    expect(diag1).not.toBeNull();
    expect(diag2).not.toBeNull();
    if (!diag1 || !diag2) return;

    const cmp = compareLineDiagnostics(diag1, diag2);
    expect(cmp.fixedWaypointsChanged).toBe(true);
    expect(cmp.addedConflicts.length).toBeGreaterThanOrEqual(1);
    expect(cmp.addedConflicts.some((c) => c.includes('fixed-wp'))).toBe(true);
  });

  it('compares diagnostics from two version snapshots', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const d1 = diagram([a, b], [line('l', 'a', 'b')]);

    const moved = {
      ...d1,
      nodes: d1.nodes.map((n) => (n.id === 'b' ? { ...n, x: 600, y: 200 } : n)),
    };
    const d2 = normalizeWithVersionsDiagnostics(moved).diagram;

    const snap1: VersionSnapshot = {
      id: 'v1', timestamp: 1000, description: 'v1',
      nodes: JSON.parse(JSON.stringify(d1.nodes)),
      lines: JSON.parse(JSON.stringify(d1.lines)),
      groups: [], comments: [],
    };
    const snap2: VersionSnapshot = {
      id: 'v2', timestamp: 2000, description: 'v2',
      nodes: JSON.parse(JSON.stringify(d2.nodes)),
      lines: JSON.parse(JSON.stringify(d2.lines)),
      groups: [], comments: [],
    };

    const cmp = compareSnapshots(snap1, snap2, 'l');
    expect(cmp).not.toBeNull();
    if (!cmp) return;
    expect(cmp.pathChanged).toBe(true);
  });

  it('returns null when comparing snapshots for a missing line', () => {
    const a = node('a', 100, 100);
    const d = diagram([a], []);
    const snap: VersionSnapshot = {
      id: 'v1', timestamp: 1000, description: 'v1',
      nodes: JSON.parse(JSON.stringify(d.nodes)),
      lines: [],
      groups: [], comments: [],
    };
    expect(compareSnapshots(snap, snap, 'nonexistent')).toBeNull();
  });
});

describe('reroute diagnostics capture affected lines only', () => {
  it('computeRerouteDiagnostics returns diagnostics for affected lines', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const c = node('c', 100, 500);
    const dNode = node('d', 500, 500);
    const d = diagram(
      [a, b, c, dNode],
      [line('top', 'a', 'b'), line('bot', 'c', 'd')]
    );

    const oldBounds = new Map<string, { left: number; right: number; top: number; bottom: number }>();
    const nodeA = d.nodes.find((n) => n.id === 'a')!;
    oldBounds.set('a', {
      left: nodeA.x - NODE_PAD,
      right: nodeA.x + nodeA.width + NODE_PAD,
      top: nodeA.y - NODE_PAD,
      bottom: nodeA.y + nodeA.height + NODE_PAD,
    });

    const movedDiagram = {
      ...d,
      nodes: d.nodes.map((n) => (n.id === 'a' ? { ...n, x: 150 } : n)),
    };

    const result = computeRerouteDiagnostics(movedDiagram, ['a'], oldBounds, 'node-drag');
    expect(result.diagnostics.has('top')).toBe(true);
    expect(result.diagnostics.get('top')?.lastTrigger).toBe('node-drag');
  });
});

describe('trigger source is correctly recorded', () => {
  it('computeNormalizedDiagnostics uses the provided trigger', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const d: Diagram = {
      id: 't', title: 't', mode: 'flowchart',
      nodes: [a, b], lines: [line('l', 'a', 'b')], groups: [],
      comments: [], versions: [], createdAt: 0, updatedAt: 0,
    };

    const result = computeNormalizedDiagnostics(d, 'auto-layout');
    const diag = result.diagnostics.get('l');
    expect(diag).toBeDefined();
    expect(diag?.lastTrigger).toBe('auto-layout');
  });

  it('different triggers produce same path but different trigger label', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const d = diagram([a, b], [line('l', 'a', 'b')]);

    const diag1 = computeLineDiagnostics(d, 'l', 'import');
    const diag2 = computeLineDiagnostics(d, 'l', 'manual-recalc');
    expect(diag1).not.toBeNull();
    expect(diag2).not.toBeNull();
    if (!diag1 || !diag2) return;

    expect(diag1.pathHash).toBe(diag2.pathHash);
    expect(diag1.lastTrigger).toBe('import');
    expect(diag2.lastTrigger).toBe('manual-recalc');
  });
});

describe('diagnostics serialization for complex scenarios', () => {
  function roundTrip<T>(obj: T): T {
    return JSON.parse(JSON.stringify(obj));
  }

  it('serializes conflict diagnostics with fixed-waypoint-in-obstacle and replays identically', () => {
    const a = node('a', 100, 100);
    const b = node('b', 600, 100);
    const block = node('block', 300, 240, 100, 80);
    const wp: Waypoint = { id: 'wpX', x: 350, y: 280, fixed: true };
    const d = diagram(
      [a, b, block],
      [line('l', 'a', 'b', 'right', 'left', { waypoints: [wp] })]
    );

    const diag = computeLineDiagnostics(d, 'l', 'waypoint-add');
    expect(diag).not.toBeNull();
    if (!diag) return;

    expect(diag.fixedWaypoints[0].inObstacle).toBe(true);
    expect(diag.fixedWaypoints[0].obstacleId).toBe('block');

    const json = serializeDiagnostics(diag);
    const restored = deserializeDiagnostics(json);

    expect(restored.fixedWaypoints).toEqual(diag.fixedWaypoints);
    expect(restored.degraded).toBe(diag.degraded);
    expect(restored.pathHash).toBe(diag.pathHash);
    expect(restored.segments).toEqual(diag.segments);
    expect(restored.totalBends).toBe(diag.totalBends);

    const diag2 = computeLineDiagnostics(roundTrip(d), 'l', 'import');
    expect(diag2).not.toBeNull();
    expect(diag2!.fixedWaypoints[0].inObstacle).toBe(true);
    expect(diag2!.pathHash).toBe(diag.pathHash);
  });

  it('serializes parallel-edge diagnostics including lane info', () => {
    const a = node('a', 100, 100);
    const b = node('b', 600, 100);
    const d = diagram(
      [a, b],
      [
        line('p1', 'a', 'b'),
        line('p2', 'a', 'b'),
        line('p3', 'a', 'b'),
      ]
    );

    for (const id of ['p1', 'p2', 'p3']) {
      const diag = computeLineDiagnostics(d, id, 'import');
      expect(diag).not.toBeNull();
      if (!diag) continue;
      expect(diag.parallelTotal).toBe(3);
      expect(diag.parallelLane).toBeGreaterThanOrEqual(0);
      expect(diag.parallelLane).toBeLessThan(3);

      const json = serializeDiagnostics(diag);
      const restored = deserializeDiagnostics(json);
      expect(restored.parallelTotal).toBe(3);
      expect(restored.parallelLane).toBe(diag.parallelLane);
      expect(restored.pathHash).toBe(diag.pathHash);
    }
  });

  it('serializes self-loop diagnostics', () => {
    const a = node('a', 100, 100);
    const d = diagram([a], [line('self', 'a', 'a', 'right', 'bottom')]);

    const diag = computeLineDiagnostics(d, 'self', 'line-add');
    expect(diag).not.toBeNull();
    if (!diag) return;
    expect(diag.selfLoop).toBe(true);
    expect(diag.pathPoints.length).toBeGreaterThanOrEqual(3);

    const json = serializeDiagnostics(diag);
    const restored = deserializeDiagnostics(json);
    expect(restored.selfLoop).toBe(true);
    expect(restored.pathPoints).toEqual(diag.pathPoints);
    expect(restored.pathHash).toBe(diag.pathHash);
  });

  it('serializes collapsed-group proxy port diagnostics', () => {
    const inner = node('a', 120, 120);
    const outer = node('b', 600, 120);
    const g: NodeGroup = {
      id: 'g1', name: 'G', nodeIds: ['a'], isCollapsed: true,
      color: '#3b82f6', x: 100, y: 100, width: 200, height: 100,
    };
    const d = diagram([inner, outer], [line('l', 'a', 'b')], [g]);

    const diag = computeLineDiagnostics(d, 'l', 'group-toggle');
    expect(diag).not.toBeNull();
    if (!diag) return;
    expect(diag.endpoints.from.viaProxy).toBe(true);
    expect(diag.endpoints.from.proxyGroupId).toBe('g1');
    expect(diag.endpoints.from.point.x).toBe(g.x + g.width);

    const json = serializeDiagnostics(diag);
    const restored = deserializeDiagnostics(json);
    expect(restored.endpoints.from.viaProxy).toBe(true);
    expect(restored.endpoints.from.proxyGroupId).toBe('g1');
    expect(restored.endpoints.from.point.x).toBe(g.x + g.width);
  });

  it('diagnostics map survives JSON round-trip and explains same paths', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const c = node('c', 100, 400);
    const d = diagram(
      [a, b, c],
      [line('l1', 'a', 'b'), line('l2', 'a', 'c', 'bottom', 'top')]
    );

    const allDiags = computeDiagramDiagnostics(d, 'import');
    const json = serializeDiagnosticsMap(allDiags);
    const restored = deserializeDiagnosticsMap(json);

    expect(restored.size).toBe(2);
    for (const [id, diag] of allDiags) {
      const r = restored.get(id);
      expect(r).toBeDefined();
      expect(r!.pathHash).toBe(diag.pathHash);
      expect(r!.routingInputHash).toBe(diag.routingInputHash);
      expect(r!.totalBends).toBe(diag.totalBends);
      expect(r!.segments.length).toBe(diag.segments.length);
    }
  });
});

describe('version comparison highlights changed segments and conflicts precisely', () => {
  it('identifies exactly which segments changed when a node moves into the route', () => {
    const a = node('a', 100, 100);
    const b = node('b', 600, 100);
    const blocker = node('block', 900, 90, 80, 80);
    const d1 = diagram([a, b, blocker], [line('l', 'a', 'b')]);

    const moved = {
      ...d1,
      nodes: d1.nodes.map((n) => (n.id === 'block' ? { ...n, x: 280, y: 80 } : n)),
    };
    const d2 = normalizeWithVersionsDiagnostics(moved).diagram;

    const diag1 = computeLineDiagnostics(d1, 'l', 'initial');
    const diag2 = computeLineDiagnostics(d2, 'l', 'node-drag');
    expect(diag1 && diag2).toBeTruthy();
    if (!diag1 || !diag2) return;

    const cmp = compareLineDiagnostics(diag1, diag2);
    expect(cmp.pathChanged).toBe(true);
    expect(cmp.obstaclesChanged).toBe(true);
    expect(cmp.changedSegments.length).toBeGreaterThan(0);
    expect(cmp.oldPathHash).not.toBe(cmp.newPathHash);

    for (const seg of cmp.changedSegments) {
      expect(seg.changed).toBe(true);
      expect(seg.newStart).toBeDefined();
      expect(seg.newEnd).toBeDefined();
    }
  });

  it('detects added and removed conflicts when a fixed waypoint enters and leaves an obstacle', () => {
    const a = node('a', 100, 100);
    const b = node('b', 600, 400);
    const block = node('block', 280, 240, 100, 80);

    const d1 = diagram([a, b, block], [line('l', 'a', 'b')]);
    const wp: Waypoint = { id: 'wp1', x: 330, y: 280, fixed: true };
    const d2 = normalizeWithVersionsDiagnostics({
      ...d1,
      lines: d1.lines.map((l) =>
        l.id === 'l'
          ? { ...l, waypoints: [wp], routing: { ...l.routing!, waypointsVersion: 1 } }
          : l
      ),
    }).diagram;

    const diag1 = computeLineDiagnostics(d1, 'l', 'initial');
    const diag2 = computeLineDiagnostics(d2, 'l', 'waypoint-add');
    expect(diag1 && diag2).toBeTruthy();
    if (!diag1 || !diag2) return;

    const cmp = compareLineDiagnostics(diag1, diag2);
    expect(cmp.fixedWaypointsChanged).toBe(true);
    expect(cmp.addedConflicts.length).toBeGreaterThanOrEqual(1);
    expect(cmp.addedConflicts.some((c) => c.includes('fixed-wp'))).toBe(true);

    const cmpBack = compareLineDiagnostics(diag2, diag1);
    expect(cmpBack.removedConflicts.length).toBeGreaterThanOrEqual(1);
    expect(cmpBack.removedConflicts.some((c) => c.includes('fixed-wp'))).toBe(true);
  });

  it('no false positives: identical diagrams produce zero changed segments', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const c = node('c', 300, 200, 80, 60);
    const d = diagram([a, b, c], [line('l', 'a', 'b')]);

    const diag1 = computeLineDiagnostics(d, 'l', 'import');
    const diag2 = computeLineDiagnostics(d, 'l', 'import');
    expect(diag1 && diag2).toBeTruthy();
    if (!diag1 || !diag2) return;

    const cmp = compareLineDiagnostics(diag1, diag2);
    expect(cmp.pathChanged).toBe(false);
    expect(cmp.obstaclesChanged).toBe(false);
    expect(cmp.fixedWaypointsChanged).toBe(false);
    expect(cmp.degradationChanged).toBe(false);
    expect(cmp.changedSegments.length).toBe(0);
    expect(cmp.addedConflicts.length).toBe(0);
    expect(cmp.removedConflicts.length).toBe(0);
    expect(cmp.oldPathHash).toBe(cmp.newPathHash);
  });
});
