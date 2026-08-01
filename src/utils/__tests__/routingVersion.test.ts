import { describe, it, expect } from 'vitest';
import {
  hashString,
  computeLineRoutingInputHash,
  hashFixedWaypoints,
  hashPath,
  defaultRoutingVersions,
  isAsyncResultCurrent,
  routeLineWithHashes,
  applyRouteResult,
  normalizeOperation,
  applyOutcome,
  applyOperationsAndRoute,
  routeAndStampVersions,
  normalizeWithVersions,
  ensureVersions,
  pathHashOfLine,
  type AsyncRouteTicket,
} from '@/utils/routingVersion';
import { resolveLineForRender } from '@/utils/routing';
import type {
  FlowNode,
  FlowLine,
  NodeGroup,
  Diagram,
  Waypoint,
  RemoteOperation,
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

function group(id: string, nodeIds: string[], x: number, y: number, w: number, h: number, extra: Partial<NodeGroup> = {}): NodeGroup {
  return { id, name: id, nodeIds, isCollapsed: false, color: '#3b82f6', x, y, width: w, height: h, ...extra };
}

function diagram(nodes: FlowNode[], lines: FlowLine[], groups: NodeGroup[] = []): Diagram {
  return normalizeWithVersions({
    id: 't', title: 't', mode: 'flowchart', nodes, lines, groups,
    comments: [], versions: [], createdAt: 0, updatedAt: 0,
  });
}

function op(partial: Partial<RemoteOperation> & { type: RemoteOperation['type'] }): RemoteOperation {
  return {
    opId: partial.opId || `op_${Math.random().toString(36).slice(2, 9)}`,
    author: partial.author || 'alice',
    seq: partial.seq ?? 0,
    ...partial,
  } as RemoteOperation;
}

function permute<T>(arr: T[]): T[][] {
  if (arr.length <= 1) return [arr];
  const result: T[][] = [];
  for (let i = 0; i < arr.length; i++) {
    const rest = [...arr.slice(0, i), ...arr.slice(i + 1)];
    for (const p of permute(rest)) result.push([arr[i], ...p]);
  }
  return result;
}

describe('hashing primitives', () => {
  it('hashString is deterministic', () => {
    expect(hashString('hello')).toBe(hashString('hello'));
    expect(hashString('hello')).not.toBe(hashString('world'));
    expect(hashString('')).toHaveLength(8);
  });

  it('routing input hash changes when a relevant node moves but not for unrelated far nodes', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const near = node('near', 280, 90, 80, 80);
    const far = node('far', 5000, 5000, 80, 80);
    const l = line('l', 'a', 'b');

    const d1 = diagram([a, b, near, far], [l]);
    const hash1 = computeLineRoutingInputHash(d1.lines[0], d1.nodes, d1.groups, d1.lines);

    const movedNear = d1.nodes.map((n) => (n.id === 'near' ? { ...n, x: 300 } : n));
    const hash2 = computeLineRoutingInputHash(d1.lines[0], movedNear, d1.groups, d1.lines);
    expect(hash2).not.toBe(hash1);

    const movedFar = d1.nodes.map((n) => (n.id === 'far' ? { ...n, x: 5100 } : n));
    const hash3 = computeLineRoutingInputHash(d1.lines[0], movedFar, d1.groups, d1.lines);
    expect(hash3).toBe(hash1);
  });

  it('fixed-waypoint hash reflects fixed positions only, not auto bends', () => {
    const wps: Waypoint[] = [
      { x: 1, y: 2, fixed: true },
      { x: 100, y: 200 },
    ];
    const h1 = hashFixedWaypoints(wps);
    const sameFixed = [{ ...wps[0] }, { x: 999, y: 999 }];
    expect(hashFixedWaypoints(sameFixed)).toBe(h1);
    const movedFixed = [{ ...wps[0], x: 5 }, wps[1]];
    expect(hashFixedWaypoints(movedFixed)).not.toBe(h1);
    expect(hashFixedWaypoints(undefined)).toBe('0');
  });
});

describe('async route result staleness', () => {
  it('rejects a result when waypointsVersion advanced (newer fixed edit)', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const d = diagram([a, b], [line('l', 'a', 'b')]);
    const current = d.lines[0];
    const result = routeLineWithHashes(current, d.nodes, d.groups, d.lines);
    const ticket: AsyncRouteTicket = {
      lineId: 'l', inputHash: result.inputHash, pathVersion: 0, waypointsVersion: 0,
    };
    expect(isAsyncResultCurrent(current, ticket)).toBe(true);

    const newer = { ...current, routing: { ...current.routing!, waypointsVersion: 1 } };
    expect(isAsyncResultCurrent(newer, ticket)).toBe(false);
  });

  it('does NOT reject a result merely because pathVersion advanced (content-based staleness)', () => {
    // pathVersion is a monotonic reroute counter whose value legitimately
    // differs across peers depending on the order concurrent edits arrived.
    // Using it for staleness would cause false rejections and break
    // convergence; only content identity (inputHash + waypointsVersion)
    // determines whether an async result may be applied.
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const d = diagram([a, b], [line('l', 'a', 'b')]);
    const current = { ...d.lines[0], routing: { ...d.lines[0].routing!, pathVersion: 2 } };
    const result = routeLineWithHashes(current, d.nodes, d.groups, d.lines);
    const ticket: AsyncRouteTicket = {
      lineId: 'l', inputHash: result.inputHash, pathVersion: 0, waypointsVersion: 0,
    };
    expect(isAsyncResultCurrent(current, ticket)).toBe(true);
  });

  it('rejects a result whose input hash no longer matches', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const d = diagram([a, b], [line('l', 'a', 'b')]);
    const current = d.lines[0];
    const ticket: AsyncRouteTicket = {
      lineId: 'l', inputHash: 'deadbeef', pathVersion: 0, waypointsVersion: 0,
    };
    expect(isAsyncResultCurrent(current, ticket)).toBe(false);
  });

  it('applyRouteResult bumps pathVersion only when input changes', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const d = diagram([a, b], [line('l', 'a', 'b')]);
    const current = d.lines[0];
    const result = routeLineWithHashes(current, d.nodes, d.groups, d.lines);
    const ticket: AsyncRouteTicket = {
      lineId: 'l', inputHash: result.inputHash, pathVersion: 0, waypointsVersion: 0,
    };

    const applied = applyRouteResult(current, result, ticket);
    expect(applied.routing!.pathVersion).toBe(1);
    expect(applied.routing!.routingInputHash).toBe(result.inputHash);

    const sameInputTicket: AsyncRouteTicket = {
      lineId: 'l', inputHash: result.inputHash, pathVersion: 1, waypointsVersion: 0,
    };
    const reapplied = applyRouteResult(applied, result, sameInputTicket);
    expect(reapplied.routing!.pathVersion).toBe(1);
  });

  it('stale result never overwrites a newer line even when applied directly', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const d = diagram([a, b], [line('l', 'a', 'b')]);
    const current = d.lines[0];
    const result = routeLineWithHashes(current, d.nodes, d.groups, d.lines);
    const staleTicket: AsyncRouteTicket = {
      lineId: 'l', inputHash: result.inputHash, pathVersion: 0, waypointsVersion: 0,
    };
    const newer = {
      ...current,
      routing: { ...current.routing!, waypointsVersion: 5, pathVersion: 5 },
    };
    const after = applyRouteResult(newer, result, staleTicket);
    expect(after).toBe(newer);
  });
});

describe('operation normalization (idempotency)', () => {
  it('add-waypoint is idempotent for the same waypoint id', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const d = diagram([a, b], [line('l', 'a', 'b')]);
    const addOp = op({
      type: 'add-waypoint', lineId: 'l', waypointId: 'wp1',
      position: { x: 300, y: 250 },
    });
    const o1 = normalizeOperation(addOp, d);
    expect(o1.kind).toBe('waypoint-add');
    const d2 = applyOutcome(d, o1).diagram;
    const o2 = normalizeOperation(addOp, d2);
    expect(o2.kind).toBe('noop');
  });

  it('remove-waypoint is idempotent (already removed -> noop)', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const wp: Waypoint = { id: 'wp1', x: 300, y: 250, fixed: true };
    const d = diagram([a, b], [line('l', 'a', 'b', 'right', 'left', { waypoints: [wp] })]);
    const remOp = op({ type: 'remove-waypoint', lineId: 'l', waypointId: 'wp1' });
    expect(normalizeOperation(remOp, d).kind).toBe('waypoint-remove');
    const d2 = applyOutcome(d, normalizeOperation(remOp, d)).diagram;
    expect(normalizeOperation(remOp, d2).kind).toBe('noop');
  });

  it('move-waypoint against a missing waypoint upserts (creates it) for convergence', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const d = diagram([a, b], [line('l', 'a', 'b')]);
    const moveOp = op({
      type: 'move-waypoint', lineId: 'l', waypointId: 'ghost',
      toPosition: { x: 1, y: 1 },
    });
    const outcome = normalizeOperation(moveOp, d);
    expect(outcome.kind).toBe('waypoint-add');
  });

  it('group-collapse is absolute and idempotent', () => {
    const a = node('a', 120, 120);
    const outer = node('b', 600, 120);
    const g = group('g1', ['a'], 100, 100, 200, 100, { isCollapsed: false });
    const d = diagram([a, outer], [line('l', 'a', 'b', 'right', 'left')], [g]);
    const collapse = op({ type: 'group-collapse', groupId: 'g1', isCollapsed: true });
    const expand = op({ type: 'group-collapse', groupId: 'g1', isCollapsed: false });

    const r1 = applyOperationsAndRoute(d, [collapse, collapse]);
    expect(r1.groups[0].isCollapsed).toBe(true);

    const r2 = applyOperationsAndRoute(d, [collapse, expand, collapse]);
    expect(r2.groups[0].isCollapsed).toBe(true);

    const r3 = applyOperationsAndRoute(d, [expand, collapse]);
    expect(r3.groups[0].isCollapsed).toBe(true);

    const r4 = applyOperationsAndRoute(d, [collapse, expand]);
    expect(r4.groups[0].isCollapsed).toBe(false);
  });
});

describe('convergence across permutations', () => {
  function baseDiagram(): Diagram {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const c = node('c', 100, 400);
    const d = node('d', 500, 400);
    return diagram(
      [a, b, c, d],
      [
        line('top', 'a', 'b'),
        line('bot', 'c', 'd'),
        line('cross', 'a', 'd', 'bottom', 'top'),
      ]
    );
  }

  function snapshot(d: Diagram) {
    const nodes = d.nodes
      .map((n) => `${n.id}:${n.x},${n.y}`)
      .sort()
      .join('|');
    const ports = d.lines
      .map((l) => `${l.id}:${l.fromNodeId}.${l.fromAnchor}->${l.toNodeId}.${l.toAnchor}`)
      .sort()
      .join('|');
    const fixed = d.lines
      .map((l) => {
        const w = (l.waypoints || [])
          .filter((wp) => wp.fixed)
          .map((wp) => `${wp.id}=${Math.round(wp.x)},${Math.round(wp.y)}`)
          .sort()
          .join(',');
        return `${l.id}:[${w}]`;
      })
      .sort()
      .join('|');
    const conflicts = d.lines
      .map((l) => `${l.id}:${(l.conflicts || []).map((c) => c.type).sort().join(',')}`)
      .sort()
      .join('|');
    const pathHashes = d.lines
      .map((l) => `${l.id}:${pathHashOfLine(l, d.nodes, d.groups)}`)
      .sort()
      .join('|');
    const inputHashes = d.lines
      .map((l) => `${l.id}:${l.routing?.routingInputHash}`)
      .sort()
      .join('|');
    const versionOf = (id: string) => {
      const l = d.lines.find((x) => x.id === id)!;
      return `${l.routing?.pathVersion}:${l.routing?.waypointsVersion}`;
    };
    return { nodes, ports, fixed, conflicts, pathHashes, inputHashes, versionOf };
  }

  it('all permutations of node move + group collapse + waypoint edits converge', () => {
    const d = baseDiagram();
    const groupId = 'g1';
    const withGroup: Diagram = normalizeWithVersions({
      ...d,
      groups: [group('g1', ['c'], 80, 380, 180, 100)],
    });

    const ops: RemoteOperation[] = [
      op({ type: 'move-node', nodeId: 'b', position: { x: 600, y: 120 }, seq: 1 }),
      op({ type: 'group-collapse', groupId, isCollapsed: true, seq: 2 }),
      op({
        type: 'add-waypoint', lineId: 'cross', waypointId: 'wpx',
        position: { x: 300, y: 260 }, seq: 3,
      }),
      op({
        type: 'move-waypoint', lineId: 'cross', waypointId: 'wpx',
        toPosition: { x: 320, y: 280 }, seq: 4,
      }),
    ];

    const results = permute(ops).map((order) => applyOperationsAndRoute(withGroup, order));
    const first = snapshot(results[0]);
    for (let i = 1; i < results.length; i++) {
      const s = snapshot(results[i]);
      expect(s.nodes).toEqual(first.nodes);
      expect(s.ports).toEqual(first.ports);
      expect(s.fixed).toEqual(first.fixed);
      expect(s.conflicts).toEqual(first.conflicts);
      expect(s.pathHashes).toEqual(first.pathHashes);
      expect(s.inputHashes).toEqual(first.inputHashes);
    }

    expect(first.nodes).toContain('b:600,120');
    expect(first.fixed).toContain('wpx=320,280');
    const botLine = results[0].lines.find((l) => l.id === 'bot')!;
    expect(botLine.routing?.waypointsVersion).toBe(0);
  });

  it('duplicate operations do not change the result', () => {
    const d = baseDiagram();
    const ops: RemoteOperation[] = [
      op({ type: 'move-node', nodeId: 'a', position: { x: 120, y: 120 }, seq: 1, opId: 'm1' }),
      op({
        type: 'add-waypoint', lineId: 'top', waypointId: 'wp1',
        position: { x: 300, y: 200 }, seq: 2, opId: 'a1',
      }),
    ];
    const once = applyOperationsAndRoute(d, ops);
    const twice = applyOperationsAndRoute(d, [...ops, ...ops]);
    const s1 = snapshot(once);
    const s2 = snapshot(twice);
    expect(s2.nodes).toEqual(s1.nodes);
    expect(s2.ports).toEqual(s1.ports);
    expect(s2.fixed).toEqual(s1.fixed);
    expect(s2.conflicts).toEqual(s1.conflicts);
    expect(s2.pathHashes).toEqual(s1.pathHashes);
    expect(s2.versionOf('bot')).toEqual(s1.versionOf('bot'));

    const wpCount = twice.lines.find((l) => l.id === 'top')!.waypoints!.filter((w) => w.id === 'wp1').length;
    expect(wpCount).toBe(1);
  });

  it('unrelated edges keep identical path hash and versions after a remote edit', () => {
    const d = baseDiagram();
    const beforeBot = d.lines.find((l) => l.id === 'bot')!;
    const beforeHash = hashPath(resolveLineForRender(beforeBot, d.nodes, d.groups).points);
    const beforeVersion = beforeBot.routing!.pathVersion;

    const ops: RemoteOperation[] = [
      op({ type: 'move-node', nodeId: 'a', position: { x: 120, y: 120 }, seq: 1 }),
      op({
        type: 'add-waypoint', lineId: 'top', waypointId: 'wp1',
        position: { x: 300, y: 50 }, seq: 2,
      }),
    ];
    const after = applyOperationsAndRoute(d, ops);
    const botAfter = after.lines.find((l) => l.id === 'bot')!;
    const afterHash = hashPath(resolveLineForRender(botAfter, after.nodes, after.groups).points);
    expect(afterHash).toBe(beforeHash);
    expect(botAfter.routing!.pathVersion).toBe(beforeVersion);
    expect(botAfter.routing!.waypointsVersion).toBe(0);
  });
});

describe('undo/redo style reversal with operations', () => {
  it('applying an operation then its inverse restores node positions, fixed waypoints, conflicts and path hash', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const block = node('block', 280, 240, 100, 80);
    const d = diagram([a, b, block], [line('l', 'a', 'b')]);

    const before = d.lines[0];
    const beforeHash = hashPath(resolveLineForRender(before, d.nodes, d.groups).points);
    const beforeConflicts = JSON.stringify(before.conflicts);

    const addWp = op({
      type: 'add-waypoint', lineId: 'l', waypointId: 'wp1',
      position: { x: 350, y: 280 },
    });
    const afterAdd = applyOperationsAndRoute(d, [addWp]);
    const lineAfterAdd = afterAdd.lines[0];
    expect(lineAfterAdd.waypoints!.some((w) => w.id === 'wp1')).toBe(true);
    expect((lineAfterAdd.conflicts || []).some((c) => c.type === 'fixed-waypoint-in-obstacle')).toBe(true);
    expect(lineAfterAdd.routing!.waypointsVersion).toBe(1);

    const removeWp = op({ type: 'remove-waypoint', lineId: 'l', waypointId: 'wp1' });
    const restored = applyOperationsAndRoute(afterAdd, [removeWp]);
    const restoredLine = restored.lines[0];
    const restoredHash = hashPath(resolveLineForRender(restoredLine, restored.nodes, restored.groups).points);

    expect(restoredLine.waypoints!.some((w) => w.id === 'wp1')).toBe(false);
    expect(JSON.stringify(restoredLine.conflicts)).toBe(beforeConflicts);
    expect(restoredHash).toBe(beforeHash);
    expect(restoredLine.routing!.waypointsVersion).toBe(2);
  });

  it('node move then move-back restores the exact path hash', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const blocker = node('block', 900, 90, 80, 80);
    const d = diagram([a, b, blocker], [line('l', 'a', 'b')]);
    const before = hashPath(resolveLineForRender(d.lines[0], d.nodes, d.groups).points);

    const moved = applyOperationsAndRoute(d, [
      op({ type: 'move-node', nodeId: 'block', position: { x: 280, y: 90 } }),
    ]);
    expect(hashPath(resolveLineForRender(moved.lines[0], moved.nodes, moved.groups).points)).not.toBe(before);

    const restored = applyOperationsAndRoute(moved, [
      op({ type: 'move-node', nodeId: 'block', position: { x: 900, y: 90 } }),
    ]);
    expect(hashPath(resolveLineForRender(restored.lines[0], restored.nodes, restored.groups).points)).toBe(before);
  });
});

describe('routing rules preserved (no regression)', () => {
  it('does not change obstacles, spacing or deterministic degradation on enclosed endpoints', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const walls = [
      node('top', 140, 40, 120, 20),
      node('bot', 140, 200, 120, 20),
      node('left', 130, 40, 20, 180),
      node('right', 250, 40, 20, 180),
    ];
    const d = diagram([a, b, ...walls], [line('l', 'a', 'b')]);
    const l = d.lines[0];
    expect((l.conflicts || []).some((c) => c.type === 'unroutable')).toBe(true);
    const h1 = hashPath(resolveLineForRender(l, d.nodes, d.groups).points);
    const again = routeAndStampVersions(d, ['l']);
    const h2 = hashPath(resolveLineForRender(again.lines[0], d.nodes, d.groups).points);
    expect(h1).toBe(h2);
  });
});
