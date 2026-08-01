import { describe, it, expect, beforeEach } from 'vitest';
import { useFlowStore } from '@/store/useFlowStore';
import { Diagram, FlowNode, FlowLine, NodeGroup } from '@/types';
import {
  routeAllLines,
  computeRouteDiagnostics,
  explainLine,
} from '@/utils/routing';
import {
  serializeDiagnostics,
  deserializeDiagnostics,
  computeRouteDiff,
  computeConflictDiff,
  compareVersionRouting,
} from '@/utils/routeDiagnostics';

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
function makeDiagram(nodes: FlowNode[], lines: FlowLine[], groups: NodeGroup[] = []): Diagram {
  return {
    id: 'test', title: 'Test', mode: 'flowchart',
    nodes, lines: routeAllLines(nodes, groups, lines), groups,
    comments: [], versions: [], createdAt: 1000, updatedAt: 1000,
  };
}

/** A complex fixed graph with a wall, group, self-loop, parallel + fixed wp. */
function complexGraph(): { nodes: FlowNode[]; groups: NodeGroup[]; lines: FlowLine[] } {
  const nodes = [
    node('a', 40, 40), node('b', 340, 40), node('c', 40, 300),
    node('d', 340, 300), node('e', 620, 170), node('wall', 190, 160, 60, 120),
  ];
  const groups = [group('grp', ['a', 'c'], { x: 20, y: 20, w: 120, h: 340 })];
  const lines = routeAllLines(nodes, groups, [
    line('x1', 'a', 'b'),
    line('x2', 'a', 'd', { fromAnchor: 'bottom', toAnchor: 'left' }),
    line('x3', 'b', 'e', { fromAnchor: 'right', toAnchor: 'top' }),
    line('x4', 'c', 'd'),
    line('x5', 'a', 'd', { waypoints: [{ x: 300, y: 220 }] }),
    line('x6', 'a', 'd', { waypoints: [{ x: 210, y: 200 }] }), // inside wall -> conflict
    line('x7', 'e', 'e'), // self-loop
  ]);
  return { nodes, groups, lines };
}

beforeEach(() => {
  useFlowStore.setState({
    diagram: { id: 'x', title: '', mode: 'flowchart', nodes: [], lines: [], groups: [], comments: [], versions: [], createdAt: 0, updatedAt: 0 },
    history: { past: [], future: [] },
    committed: null,
    lineDiagnostics: {},
    lastRouteTrigger: 'none',
  } as any);
});

describe('diagnostics come from the actual routing pass', () => {
  it('diagnostic routePoints exactly match the stored routed path', () => {
    const { nodes, groups, lines } = complexGraph();
    const diag = computeRouteDiagnostics(nodes, groups, lines);
    for (const l of lines) {
      expect(JSON.stringify(diag[l.id].routePoints)).toBe(JSON.stringify(l.routePoints));
      expect(diag[l.id].degraded).toBe(!!l.degraded);
      expect(JSON.stringify(diag[l.id].conflictWaypoints)).toBe(JSON.stringify(l.conflictWaypoints ?? []));
    }
  });

  it('captures resolved ports, obstacle set and fixed waypoints from the run', () => {
    const { nodes, groups, lines } = complexGraph();
    const diag = computeRouteDiagnostics(nodes, groups, lines);

    // x1 leaves node a (which is inside an EXPANDED group -> not a proxy).
    const x1 = diag['x1'];
    expect(x1.from.nodeId).toBe('a');
    expect(x1.from.isProxy).toBe(false);
    expect(x1.obstacleIds).not.toContain('a'); // endpoints excluded
    expect(x1.obstacleIds).not.toContain('b');

    // x6 has a fixed waypoint that lands in the wall -> conflict recorded.
    const x6 = diag['x6'];
    expect(x6.fixedWaypoints.length).toBe(1);
    expect(x6.conflictWaypoints).toContain(0);

    // x7 is a self-loop.
    expect(diag['x7'].kind).toBe('self-loop');
  });

  it('candidate scores include the chosen route flagged exactly once', () => {
    const { nodes, groups, lines } = complexGraph();
    const diag = computeRouteDiagnostics(nodes, groups, lines);
    const x1 = diag['x1'];
    expect(x1.candidates.length).toBeGreaterThan(0);
    expect(x1.candidates.filter((c) => c.chosen).length).toBe(1);
    // Chosen candidate has the minimum cost.
    const chosen = x1.candidates.find((c) => c.chosen)!;
    for (const c of x1.candidates) expect(chosen.cost).toBeLessThanOrEqual(c.cost);
  });

  it('records a degrade reason when the route degrades', () => {
    // Fully enclose the target so no clean route exists.
    const nodes = [
      node('s', 0, 0), node('t', 400, 0),
      node('w1', 360, -60, 30, 160), // left wall of t
      node('w2', 440, -60, 30, 160), // right wall of t
      node('w3', 360, -70, 120, 20), // top
      node('w4', 360, 90, 120, 20),  // bottom
    ];
    const lines = routeAllLines(nodes, [], [line('l', 's', 't')]);
    const diag = computeRouteDiagnostics(nodes, [], lines);
    if (lines[0].degraded) {
      expect(diag['l'].degraded).toBe(true);
      expect(diag['l'].degradeReason).toBeDefined();
    }
  });

  it('explainLine uses the same engine as the full pass', () => {
    const { nodes, groups, lines } = complexGraph();
    const full = computeRouteDiagnostics(nodes, groups, lines);
    for (const l of lines) {
      const single = explainLine(l.id, nodes, groups, lines)!;
      expect(JSON.stringify(single)).toBe(JSON.stringify(full[l.id]));
    }
  });
});

describe('diagnostics serialization + replay', () => {
  it('serialize -> deserialize round-trips and still explains the same path', () => {
    const { nodes, groups, lines } = complexGraph();
    const diag = computeRouteDiagnostics(nodes, groups, lines);
    const json = serializeDiagnostics(diag);
    const back = deserializeDiagnostics(json);
    expect(JSON.stringify(back)).toBe(JSON.stringify(sortKeys(diag)));
    // The replayed diagnostics still describe the same routePoints.
    for (const l of lines) {
      expect(JSON.stringify(back[l.id].routePoints)).toBe(JSON.stringify(l.routePoints));
    }
  });

  it('after JSON export -> import, re-explaining reproduces identical diagnostics', () => {
    const store = useFlowStore.getState();
    const { nodes, groups, lines } = complexGraph();
    store.loadDiagram(makeDiagram(nodes, lines, groups));

    const before = serializeDiagnostics(
      computeRouteDiagnostics(
        useFlowStore.getState().diagram.nodes,
        useFlowStore.getState().diagram.groups,
        useFlowStore.getState().diagram.lines
      )
    );

    // Export and re-import the diagram.
    const exported = JSON.stringify(useFlowStore.getState().diagram);
    useFlowStore.getState().loadDiagram(JSON.parse(exported));

    const after = serializeDiagnostics(
      computeRouteDiagnostics(
        useFlowStore.getState().diagram.nodes,
        useFlowStore.getState().diagram.groups,
        useFlowStore.getState().diagram.lines
      )
    );
    expect(after).toBe(before);
  });
});

describe('diagnostics toggle does not change diagram, layout, undo history or export bytes', () => {
  it('toggling diagnostics leaves the diagram bytes untouched', () => {
    const store = useFlowStore.getState();
    const { nodes, groups, lines } = complexGraph();
    store.loadDiagram(makeDiagram(nodes, lines, groups));
    const before = JSON.stringify(useFlowStore.getState().diagram);
    const pastBefore = useFlowStore.getState().history.past.length;

    useFlowStore.getState().toggleDiagnostics(); // on
    useFlowStore.getState().toggleDiagnostics(); // off

    const after = JSON.stringify(useFlowStore.getState().diagram);
    expect(after).toBe(before);
    // History untouched by the toggle.
    expect(useFlowStore.getState().history.past.length).toBe(pastBefore);
  });

  it('diagnostics are NOT part of the exported diagram bytes', () => {
    const store = useFlowStore.getState();
    const { nodes, groups, lines } = complexGraph();
    store.loadDiagram(makeDiagram(nodes, lines, groups));
    useFlowStore.getState().toggleDiagnostics(); // populate lineDiagnostics

    const exported = JSON.stringify(useFlowStore.getState().diagram);
    expect(exported).not.toContain('candidates');
    expect(exported).not.toContain('obstacleIds');
    expect(exported).not.toContain('lineDiagnostics');
  });

  it('undo/redo behaves identically whether diagnostics are on or off', () => {
    // Normalize the volatile `updatedAt` timestamp before comparing.
    const norm = (json: string) => json.replace(/"updatedAt":\d+/g, '"updatedAt":0');
    const run = (withDiag: boolean) => {
      const store = useFlowStore.getState();
      const { nodes, groups, lines } = complexGraph();
      store.loadDiagram(makeDiagram(nodes, lines, groups));
      if (withDiag) useFlowStore.getState().toggleDiagnostics();

      useFlowStore.getState().startDrag('node', 0, 0, 'b');
      useFlowStore.getState().updateDrag(40, 20);
      useFlowStore.getState().endDrag();
      const afterMove = norm(JSON.stringify(useFlowStore.getState().diagram));
      useFlowStore.getState().undo();
      const afterUndo = norm(JSON.stringify(useFlowStore.getState().diagram));
      useFlowStore.getState().redo();
      const afterRedo = norm(JSON.stringify(useFlowStore.getState().diagram));
      return { afterMove, afterUndo, afterRedo };
    };
    const off = run(false);
    const on = run(true);
    expect(on.afterMove).toBe(off.afterMove);
    expect(on.afterUndo).toBe(off.afterUndo);
    expect(on.afterRedo).toBe(off.afterRedo);
  });

  it('layout (routePoints) is identical whether diagnostics are on or off', () => {
    const store = useFlowStore.getState();
    const { nodes, groups, lines } = complexGraph();

    store.loadDiagram(makeDiagram(nodes, lines, groups));
    const layoutOff = JSON.stringify(useFlowStore.getState().diagram.lines.map((l) => l.routePoints));

    store.loadDiagram(makeDiagram(nodes, lines, groups));
    useFlowStore.getState().toggleDiagnostics();
    useFlowStore.getState().recalculateAllLinePaths();
    const layoutOn = JSON.stringify(useFlowStore.getState().diagram.lines.map((l) => l.routePoints));

    expect(layoutOn).toBe(layoutOff);
  });
});

describe('version routing comparison highlights only real changes', () => {
  it('flags changed path segments between two versions', () => {
    const { nodes, groups, lines } = complexGraph();
    const vA = { id: 'vA', timestamp: 0, description: '', nodes, lines, groups, comments: [] };
    // Move node b -> some routes change.
    const movedNodes = nodes.map((n) => (n.id === 'b' ? { ...n, x: 340, y: 160 } : n));
    const movedLines = routeAllLines(movedNodes, groups, lines);
    const vB = { id: 'vB', timestamp: 0, description: '', nodes: movedNodes, lines: movedLines, groups, comments: [] };

    const cmp = compareVersionRouting(vA, vB);
    // x1 (a->b) must be among the changed routes; x4 (c->d) should not be.
    const changedIds = cmp.routeDiffs.filter((d) => d.changed).map((d) => d.lineId);
    expect(changedIds).toContain('x1');
    expect(changedIds).not.toContain('x4');
  });

  it('computeRouteDiff reports no change for an identical line', () => {
    const { lines } = complexGraph();
    const l = lines.find((x) => x.id === 'x4')!;
    const diff = computeRouteDiff(l, l);
    expect(diff.changed).toBe(false);
    expect(diff.changedSegments).toEqual([]);
  });

  it('computeConflictDiff classifies introduced/resolved/persistent', () => {
    const a = line('l', 'a', 'b', { conflictWaypoints: [0, 2] });
    const b = line('l', 'a', 'b', { conflictWaypoints: [2, 3] });
    const diff = computeConflictDiff(a, b);
    expect(diff.introduced).toEqual([3]);
    expect(diff.resolved).toEqual([0]);
    expect(diff.persistent).toEqual([2]);
  });
});

function sortKeys(diag: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(diag).sort()) out[k] = diag[k];
  return out;
}
