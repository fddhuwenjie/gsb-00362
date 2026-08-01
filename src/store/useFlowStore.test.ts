import { describe, it, expect, beforeEach } from 'vitest';
import { useFlowStore } from '@/store/useFlowStore';
import { Diagram, FlowNode, FlowLine, NodeGroup } from '@/types';
import { routeAllLines } from '@/utils/routing';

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

// A fixed, moderately complex graph used for byte-identity assertions.
function complexGraphA(): Diagram {
  const nodes = [
    node('n1', 0, 0), node('n2', 260, 0), node('n3', 520, 0),
    node('n4', 130, 200), node('n5', 390, 200), node('n6', 260, 400),
  ];
  const lines = [
    line('e1', 'n1', 'n2'), line('e2', 'n2', 'n3'),
    line('e3', 'n1', 'n4', { fromAnchor: 'bottom', toAnchor: 'top' }),
    line('e4', 'n2', 'n5', { fromAnchor: 'bottom', toAnchor: 'top' }),
    line('e5', 'n4', 'n6', { fromAnchor: 'bottom', toAnchor: 'top' }),
    line('e6', 'n5', 'n6', { fromAnchor: 'bottom', toAnchor: 'top' }),
    line('e7', 'n3', 'n5', { fromAnchor: 'bottom', toAnchor: 'right' }),
    line('e8', 'n1', 'n1'), // self-loop
    line('e9', 'n1', 'n2', { fromAnchor: 'top', toAnchor: 'top' }), // parallel to e1
  ];
  const groups = [group('g1', ['n4', 'n5'], { x: 110, y: 180, w: 380, h: 100 })];
  return makeDiagram(nodes, lines, groups);
}

function complexGraphB(): Diagram {
  const nodes = [
    node('a', 40, 40), node('b', 340, 40), node('c', 40, 300),
    node('d', 340, 300), node('e', 620, 170), node('wall', 190, 160, 60, 120),
  ];
  const lines = [
    line('x1', 'a', 'b'),
    line('x2', 'a', 'd', { fromAnchor: 'bottom', toAnchor: 'left' }),
    line('x3', 'b', 'e', { fromAnchor: 'right', toAnchor: 'top' }),
    line('x4', 'c', 'd'),
    line('x5', 'a', 'd', { waypoints: [{ x: 300, y: 220 }] }),
    line('x6', 'a', 'd', { waypoints: [{ x: 210, y: 200 }] }), // waypoint inside wall -> conflict
    line('x7', 'e', 'e'), // self-loop
  ];
  const groups = [group('g2', ['a', 'c'], { x: 20, y: 20, w: 120, h: 340 })];
  return makeDiagram(nodes, lines, groups);
}

beforeEach(() => {
  useFlowStore.setState({
    diagram: { id: 'x', title: '', mode: 'flowchart', nodes: [], lines: [], groups: [], comments: [], versions: [], createdAt: 0, updatedAt: 0 },
    history: { past: [], future: [] },
  } as any);
});

describe('serialization byte-identity', () => {
  it('graph A: routing is deterministic and export bytes are byte-identical', () => {
    const a = complexGraphA();
    const b = complexGraphA();
    expect(JSON.stringify(a, null, 2)).toBe(JSON.stringify(b, null, 2));
  });

  it('graph B: routing is deterministic and export bytes are byte-identical', () => {
    const a = complexGraphB();
    const b = complexGraphB();
    expect(JSON.stringify(a, null, 2)).toBe(JSON.stringify(b, null, 2));
  });

  it('JSON export -> import preserves route, ports, fixed waypoints and conflicts', () => {
    const diagram = complexGraphB();
    const exported = JSON.stringify(diagram);
    useFlowStore.getState().loadDiagram(JSON.parse(exported));
    const reexported = JSON.stringify(useFlowStore.getState().diagram);
    expect(reexported).toBe(exported);

    // conflict state survives the round-trip
    const x6 = useFlowStore.getState().diagram.lines.find((l) => l.id === 'x6')!;
    expect(x6.conflictWaypoints).toContain(0);
  });

  it('re-routing an imported diagram reproduces identical routes (idempotent)', () => {
    const diagram = complexGraphA();
    const rerouted = routeAllLines(diagram.nodes, diagram.groups, diagram.lines);
    expect(JSON.stringify(rerouted)).toBe(JSON.stringify(diagram.lines));
  });
});

describe('undo / redo consistency', () => {
  it('restores identical routes, ports and conflict state after undo/redo', () => {
    const store = useFlowStore.getState();
    store.loadDiagram(complexGraphB());
    const before = JSON.stringify(useFlowStore.getState().diagram.lines);

    // Move node 'b' via the drag pipeline.
    store.startDrag('node', 0, 0, 'b');
    store.updateDrag(80, 40);
    store.endDrag();
    const afterMove = JSON.stringify(useFlowStore.getState().diagram.lines);
    expect(afterMove).not.toBe(before);

    useFlowStore.getState().undo();
    const afterUndo = JSON.stringify(useFlowStore.getState().diagram.lines);
    expect(afterUndo).toBe(before);

    useFlowStore.getState().redo();
    const afterRedo = JSON.stringify(useFlowStore.getState().diagram.lines);
    expect(afterRedo).toBe(afterMove);
  });
});

describe('incremental drag via the store', () => {
  it('a moved node does not change unrelated line routes', () => {
    const store = useFlowStore.getState();
    // two disjoint components
    const nodes = [node('a', 0, 0), node('b', 300, 0), node('c', 0, 500), node('d', 300, 500)];
    const lines = [line('l1', 'a', 'b'), line('l2', 'c', 'd')];
    store.loadDiagram(makeDiagram(nodes, lines));

    const l2Before = JSON.stringify(useFlowStore.getState().diagram.lines.find((l) => l.id === 'l2'));
    store.startDrag('node', 0, 0, 'a');
    store.updateDrag(50, 50);
    store.endDrag();
    const l2After = JSON.stringify(useFlowStore.getState().diagram.lines.find((l) => l.id === 'l2'));
    expect(l2After).toBe(l2Before);
  });

  it('continuous drag converges to the same route as a single move', () => {
    const store = useFlowStore.getState();
    const nodes = [node('a', 0, 0), node('b', 300, 0)];
    const lines = [line('l1', 'a', 'b')];

    // Single move.
    store.loadDiagram(makeDiagram(nodes, lines));
    store.startDrag('node', 0, 0, 'a');
    store.updateDrag(60, 40);
    store.endDrag();
    const single = JSON.stringify(useFlowStore.getState().diagram.lines[0].routePoints);

    // Continuous incremental drag to the same place.
    store.loadDiagram(makeDiagram(nodes, lines));
    store.startDrag('node', 0, 0, 'a');
    for (let i = 1; i <= 6; i++) store.updateDrag(10 * i, (40 / 6) * i);
    store.updateDrag(60, 40);
    store.endDrag();
    const continuous = JSON.stringify(useFlowStore.getState().diagram.lines[0].routePoints);

    expect(continuous).toBe(single);
  });
});

describe('group collapse / expand round-trip', () => {
  it('collapse then expand restores the original routes', () => {
    const store = useFlowStore.getState();
    const nodes = [node('a', 0, 0), node('b', 60, 0), node('ext', 400, 0)];
    const groups = [group('g1', ['a', 'b'], { x: -20, y: -20, w: 160, h: 100 })];
    const lines = [line('l1', 'a', 'ext')];
    store.loadDiagram(makeDiagram(nodes, lines, groups));
    const before = JSON.stringify(useFlowStore.getState().diagram.lines[0].routePoints);

    useFlowStore.getState().toggleGroupCollapse('g1');
    const collapsed = JSON.stringify(useFlowStore.getState().diagram.lines[0].routePoints);
    expect(collapsed).not.toBe(before);

    useFlowStore.getState().toggleGroupCollapse('g1');
    const expanded = JSON.stringify(useFlowStore.getState().diagram.lines[0].routePoints);
    expect(expanded).toBe(before);
  });
});

describe('version fields through the store pipeline', () => {
  it('addLine populates route version fields', () => {
    const store = useFlowStore.getState();
    store.loadDiagram(makeDiagram([node('a', 0, 0), node('b', 300, 0)], []));
    useFlowStore.getState().addLine('a', 'right', 'b', 'left');
    const l = useFlowStore.getState().diagram.lines[0];
    expect(l.routeInputHash).toBeDefined();
    expect(l.pathHash).toBeDefined();
    expect(typeof l.routeVersion).toBe('number');
    expect(typeof l.waypointVersion).toBe('number');
  });

  it('a drag bumps routeVersion for the moved edge but not for an unrelated edge', () => {
    const store = useFlowStore.getState();
    const nodes = [node('a', 0, 0), node('b', 300, 0), node('c', 0, 500), node('d', 300, 500)];
    const lines = [line('l1', 'a', 'b'), line('l2', 'c', 'd')];
    store.loadDiagram(makeDiagram(nodes, lines));
    // establish versions
    useFlowStore.getState().recalculateAllLinePaths();
    const l1v0 = useFlowStore.getState().diagram.lines.find((l) => l.id === 'l1')!.routeVersion;
    const l2v0 = useFlowStore.getState().diagram.lines.find((l) => l.id === 'l2')!.routeVersion;

    useFlowStore.getState().startDrag('node', 0, 0, 'a');
    useFlowStore.getState().updateDrag(40, 40);
    useFlowStore.getState().endDrag();

    const l1 = useFlowStore.getState().diagram.lines.find((l) => l.id === 'l1')!;
    const l2 = useFlowStore.getState().diagram.lines.find((l) => l.id === 'l2')!;
    expect(l1.routeVersion).toBeGreaterThan(l1v0!);
    expect(l2.routeVersion).toBe(l2v0); // unrelated edge: no version change
  });

  it('undo/redo of a fixed store operation sequence yields identical export bytes', () => {
    const store = useFlowStore.getState();
    const nodes = [node('a', 0, 0), node('b', 300, 0), node('c', 120, 260)];
    const lines = [line('l1', 'a', 'b'), line('l2', 'a', 'c', { fromAnchor: 'bottom', toAnchor: 'top' })];
    store.loadDiagram(makeDiagram(nodes, lines));

    // Fixed sequence: add a waypoint, move a node, move it again.
    useFlowStore.getState().addWaypoint('l2', { x: 60, y: 160 });
    useFlowStore.getState().startDrag('node', 0, 0, 'b');
    useFlowStore.getState().updateDrag(50, 30);
    useFlowStore.getState().endDrag();
    const afterAll = JSON.stringify(useFlowStore.getState().diagram.lines);

    // Undo twice, then redo twice.
    useFlowStore.getState().undo();
    useFlowStore.getState().undo();
    useFlowStore.getState().redo();
    useFlowStore.getState().redo();
    const replayed = JSON.stringify(useFlowStore.getState().diagram.lines);
    expect(replayed).toBe(afterAll);
  });
});

