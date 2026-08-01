import { describe, it, expect } from 'vitest';
import { FlowNode, FlowLine, NodeGroup } from '@/types';
import {
  RouteOp,
  normalizeOps,
  applyOps,
  assignVersions,
  mergeAndRoute,
  issueTicket,
  applyAsyncResult,
  DiagramSlice,
} from '@/utils/routeVersion';
import { computePathHash } from '@/utils/routing';

function node(id: string, x: number, y: number, w = 100, h = 60): FlowNode {
  return {
    id, type: 'rectangle', x, y, width: w, height: h,
    text: id, fontSize: 14, bgColor: '#fff', borderColor: '#000', borderWidth: 2,
  };
}
function line(id: string, from: string, to: string, extra: Partial<FlowLine> = {}): FlowLine {
  return {
    id, fromNodeId: from, fromAnchor: 'right', toNodeId: to, toAnchor: 'left',
    type: 'polyline', arrowStart: 'none', arrowEnd: 'solid', label: '', color: '#000', width: 2, ...extra,
  };
}
function group(id: string, nodeIds: string[], r: { x: number; y: number; w: number; h: number }, extra: Partial<NodeGroup> = {}): NodeGroup {
  return { id, name: id, nodeIds, isCollapsed: false, color: '#3b82f6', x: r.x, y: r.y, width: r.w, height: r.h, ...extra };
}

/** Fixed base slice: two components + a group, so ops can touch various edges. */
function baseSlice(): DiagramSlice {
  const nodes = [
    node('a', 0, 0), node('b', 320, 0), node('c', 0, 300), node('d', 320, 300),
    node('g1n', 120, 140), node('g2n', 220, 140),
  ];
  const groups = [group('grp', ['g1n', 'g2n'], { x: 100, y: 120, w: 240, h: 100 })];
  const lines = [
    line('e_ab', 'a', 'b'),
    line('e_cd', 'c', 'd'),
    line('e_ag', 'a', 'g1n', { fromAnchor: 'bottom', toAnchor: 'top' }),
    line('e_wp', 'a', 'd', { fromAnchor: 'bottom', toAnchor: 'left', waypoints: [{ x: 60, y: 220 }] }),
  ];
  // Give edges an initial routed + versioned state.
  const routed = assignVersions({ nodes, groups, lines });
  return { nodes, groups, lines: routed };
}

/** A fixed, non-trivial set of collaborative operations. */
function fixedOps(): RouteOp[] {
  return [
    { opId: 'op1', seq: 1, kind: 'moveNode', nodeId: 'a', x: 20, y: 40 },
    { opId: 'op2', seq: 2, kind: 'setWaypoints', lineId: 'e_wp', waypoints: [{ x: 80, y: 240 }] },
    { opId: 'op3', seq: 3, kind: 'toggleCollapse', groupId: 'grp', isCollapsed: true },
    { opId: 'op4', seq: 4, kind: 'moveNode', nodeId: 'b', x: 360, y: 20 },
  ];
}

/** All permutations of an array (small n). */
function permutations<T>(arr: T[]): T[][] {
  if (arr.length <= 1) return [arr];
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i++) {
    const rest = [...arr.slice(0, i), ...arr.slice(i + 1)];
    for (const p of permutations(rest)) out.push([arr[i], ...p]);
  }
  return out;
}

function exportSignature(slice: DiagramSlice): string {
  // Node positions + ports + fixed waypoints + conflict state + path hash.
  const nodes = [...slice.nodes]
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((n) => `${n.id}:${n.x},${n.y}:${n.isCollapsed ? 'c' : 'e'}`);
  const lines = [...slice.lines]
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((l) =>
      `${l.id}:${l.fromAnchor}->${l.toAnchor}:wp=${JSON.stringify(l.waypoints ?? [])}:cf=${JSON.stringify(l.conflictWaypoints ?? [])}:ph=${l.pathHash}`
    );
  return JSON.stringify({ nodes, lines });
}

describe('normalizeOps', () => {
  it('sorts by (seq, opId) and de-duplicates by opId', () => {
    const ops: RouteOp[] = [
      { opId: 'b', seq: 2, kind: 'moveNode', nodeId: 'a', x: 1, y: 1 },
      { opId: 'a', seq: 1, kind: 'moveNode', nodeId: 'a', x: 2, y: 2 },
      { opId: 'b', seq: 2, kind: 'moveNode', nodeId: 'a', x: 3, y: 3 }, // duplicate opId
    ];
    const norm = normalizeOps(ops);
    expect(norm.map((o) => o.opId)).toEqual(['a', 'b']);
    expect((norm[1] as any).x).toBe(3); // last write for opId 'b' wins
  });
});

describe('permutation invariance of the fixed operation set', () => {
  const base = baseSlice();
  const ops = fixedOps();
  const reference = exportSignature(mergeAndRoute(base, ops));

  const perms = permutations(ops);
  it(`all ${perms.length} permutations export an identical signature`, () => {
    for (const perm of perms) {
      const result = mergeAndRoute(base, perm);
      expect(exportSignature(result)).toBe(reference);
    }
  });

  it('duplicated and repeated operations do not change the result', () => {
    const withDupes = [...ops, ...ops, ops[1], ops[3]];
    const result = mergeAndRoute(base, withDupes);
    expect(exportSignature(result)).toBe(reference);
  });

  it('path hashes are identical across all permutations', () => {
    const refHashes = mergeAndRoute(base, ops).lines
      .map((l) => `${l.id}:${l.pathHash}`)
      .sort();
    for (const perm of permutations(ops)) {
      const hashes = mergeAndRoute(base, perm).lines.map((l) => `${l.id}:${l.pathHash}`).sort();
      expect(hashes).toEqual(refHashes);
    }
  });
});

describe('unrelated edges do not change version', () => {
  it('an edge untouched by any op keeps its routeVersion, waypointVersion and hashes', () => {
    const base = baseSlice();
    // Move only node 'c' (touches e_cd). e_ab is in a different component.
    const ops: RouteOp[] = [{ opId: 'm', seq: 1, kind: 'moveNode', nodeId: 'c', x: 10, y: 320 }];
    const merged = mergeAndRoute(base, ops);

    const abBefore = base.lines.find((l) => l.id === 'e_ab')!;
    const abAfter = merged.lines.find((l) => l.id === 'e_ab')!;
    expect(abAfter.routeVersion).toBe(abBefore.routeVersion);
    expect(abAfter.waypointVersion).toBe(abBefore.waypointVersion);
    expect(abAfter.routeInputHash).toBe(abBefore.routeInputHash);
    expect(abAfter.pathHash).toBe(abBefore.pathHash);

    // The touched edge did change.
    const cdBefore = base.lines.find((l) => l.id === 'e_cd')!;
    const cdAfter = merged.lines.find((l) => l.id === 'e_cd')!;
    expect(cdAfter.routeVersion).toBe((cdBefore.routeVersion ?? 0) + 1);
  });

  it('waypointVersion only bumps for the edge whose waypoints changed', () => {
    const base = baseSlice();
    const ops: RouteOp[] = [
      { opId: 'w', seq: 1, kind: 'setWaypoints', lineId: 'e_wp', waypoints: [{ x: 90, y: 250 }] },
    ];
    const merged = mergeAndRoute(base, ops);
    const wpBefore = base.lines.find((l) => l.id === 'e_wp')!;
    const wpAfter = merged.lines.find((l) => l.id === 'e_wp')!;
    expect(wpAfter.waypointVersion).toBe((wpBefore.waypointVersion ?? 0) + 1);

    const abAfter = merged.lines.find((l) => l.id === 'e_ab')!;
    const abBefore = base.lines.find((l) => l.id === 'e_ab')!;
    expect(abAfter.waypointVersion).toBe(abBefore.waypointVersion);
  });

  it('re-applying the identical waypoint value does not bump waypointVersion', () => {
    const base = baseSlice();
    const existing = base.lines.find((l) => l.id === 'e_wp')!.waypoints!;
    const ops: RouteOp[] = [
      { opId: 'same', seq: 1, kind: 'setWaypoints', lineId: 'e_wp', waypoints: existing.map((p) => ({ ...p })) },
    ];
    const merged = mergeAndRoute(base, ops);
    const wpBefore = base.lines.find((l) => l.id === 'e_wp')!;
    const wpAfter = merged.lines.find((l) => l.id === 'e_wp')!;
    expect(wpAfter.waypointVersion).toBe(wpBefore.waypointVersion);
  });
});

describe('undo / redo of a fixed operation sequence', () => {
  it('applying ops then reverting to base reproduces the original signature', () => {
    const base = baseSlice();
    const ref = exportSignature(base);

    // Apply the fixed ops (forward).
    const forward = mergeAndRoute(base, fixedOps());
    expect(exportSignature(forward)).not.toBe(ref);

    // "Undo": re-derive from base with no ops -> must equal the base signature.
    const undone = mergeAndRoute(base, []);
    expect(exportSignature(undone)).toBe(ref);

    // "Redo": applying the same ops again reproduces the forward signature.
    const redone = mergeAndRoute(base, fixedOps());
    expect(exportSignature(redone)).toBe(exportSignature(forward));
  });
});

describe('stale async result protection', () => {
  it('rejects a stale async route result when the edge input changed', () => {
    const base = baseSlice();

    // Dispatch an async job – capture the ticket now.
    const ticket = issueTicket(base.lines);

    // Meanwhile a newer edit moves node 'a' (changes e_ab & e_ag inputs).
    const newer = mergeAndRoute(base, [{ opId: 'x', seq: 5, kind: 'moveNode', nodeId: 'a', x: 40, y: 60 }]);

    // The async job (computed from the OLD base) resolves late.
    const staleResult = base.lines.map((l) => ({ ...l, routePoints: [{ x: -1, y: -1 }], pathHash: 'deadbeef' }));

    const { lines, rejected } = applyAsyncResult(newer.lines, staleResult, ticket);
    // Edges whose inputs changed must reject the stale result.
    expect(rejected).toContain('e_ab');
    // The current (newer) route is preserved, not the stale one.
    const ab = lines.find((l) => l.id === 'e_ab')!;
    expect(ab.pathHash).not.toBe('deadbeef');
  });

  it('accepts a fresh async result for edges whose inputs are unchanged', () => {
    const base = baseSlice();
    const ticket = issueTicket(base.lines);
    // No newer edit -> inputs unchanged. Provide a fresh result.
    const fresh = base.lines.map((l) => ({ ...l, pathHash: `fresh-${l.id}` }));
    const { lines, rejected } = applyAsyncResult(base.lines, fresh, ticket);
    expect(rejected).toEqual([]);
    expect(lines.find((l) => l.id === 'e_ab')!.pathHash).toBe('fresh-e_ab');
  });
});

describe('obstacle / padding / degradation rules are untouched', () => {
  it('assignVersions does not change routePoints vs the base router', () => {
    const base = baseSlice();
    // Re-assign versions with no ops – geometry must be byte-identical.
    const again = assignVersions(base);
    for (const l of again) {
      const orig = base.lines.find((x) => x.id === l.id)!;
      expect(JSON.stringify(l.routePoints)).toBe(JSON.stringify(orig.routePoints));
      expect(computePathHash(l)).toBe(computePathHash(orig));
    }
  });
});
