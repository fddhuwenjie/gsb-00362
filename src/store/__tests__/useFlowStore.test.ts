import { describe, it, expect, beforeEach } from 'vitest';
import { useFlowStore } from '@/store/useFlowStore';
import { normalizeDiagram, resolveLineForRender } from '@/utils/routing';
import type { FlowNode, FlowLine, NodeGroup, Diagram, Waypoint } from '@/types';

function node(id: string, x: number, y: number, width = 120, height = 60): FlowNode {
  return {
    id, type: 'rectangle', x, y, width, height,
    text: id, fontSize: 14, bgColor: '#fff', borderColor: '#000', borderWidth: 2,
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

function group(id: string, nodeIds: string[], x: number, y: number, w: number, h: number): NodeGroup {
  return { id, name: id, nodeIds, isCollapsed: false, color: '#3b82f6', x, y, width: w, height: h };
}

function diagram(nodes: FlowNode[], lines: FlowLine[], groups: NodeGroup[] = []): Diagram {
  return normalizeDiagram({
    id: 'test', title: 't', mode: 'flowchart', nodes, lines, groups,
    comments: [], versions: [], createdAt: 0, updatedAt: 0,
  });
}

function reset(nodes: FlowNode[], lines: FlowLine[], groups: NodeGroup[] = []) {
  useFlowStore.getState().loadDiagram(diagram(nodes, lines, groups));
}

function dragNode(nodeId: string, deltaX: number, deltaY: number, steps = 1) {
  const store = useFlowStore.getState();
  const n = store.diagram.nodes.find((x) => x.id === nodeId)!;
  const startX = n.x + n.width / 2;
  const startY = n.y + n.height / 2;
  store.startDrag('node', startX, startY, nodeId);
  for (let i = 1; i <= steps; i++) {
    useFlowStore.getState().updateDrag(startX + (deltaX * i) / steps, startY + (deltaY * i) / steps);
  }
  useFlowStore.getState().endDrag();
}

beforeEach(() => {
  useFlowStore.getState().clearSelection();
});

describe('store incremental rerouting on drag', () => {
  it('recalculates only affected edges and leaves unrelated paths byte-identical', () => {
    const a = node('a', 100, 100);
    const b = node('b', 400, 100);
    const c = node('c', 100, 800);
    const d = node('d', 400, 800);
    const near = line('near', 'a', 'b');
    const far = line('far', 'c', 'd');
    reset([a, b, c, d], [near, far]);

    const farBefore = JSON.stringify(useFlowStore.getState().diagram.lines.find((l) => l.id === 'far')!.waypoints);

    dragNode('a', 0, 220);

    const after = useFlowStore.getState().diagram;
    const nearAfter = after.lines.find((l) => l.id === 'near')!;
    const farAfter = after.lines.find((l) => l.id === 'far')!;
    expect(nearAfter.waypoints!.length).toBeGreaterThan(0);
    expect(JSON.stringify(farAfter.waypoints)).toEqual(farBefore);
  });

  it('continuous drag (multiple moves) does not alter unrelated lines and ends in a valid orthogonal route', () => {
    const a = node('a', 100, 100);
    const b = node('b', 500, 100);
    const c = node('c', 100, 700);
    const d = node('d', 500, 700);
    reset([a, b, c, d], [line('near', 'a', 'b'), line('far', 'c', 'd')]);

    const farBefore = JSON.stringify(useFlowStore.getState().diagram.lines.find((l) => l.id === 'far')!.waypoints);

    const store = useFlowStore.getState();
    const n = store.diagram.nodes.find((x) => x.id === 'a')!;
    store.startDrag('node', n.x + n.width / 2, n.y + n.height / 2, 'a');
    for (let i = 1; i <= 10; i++) {
      useFlowStore.getState().updateDrag(n.x + n.width / 2 + i * 12, n.y + n.height / 2);
      const farNow = JSON.stringify(useFlowStore.getState().diagram.lines.find((l) => l.id === 'far')!.waypoints);
      expect(farNow).toEqual(farBefore);
    }
    useFlowStore.getState().endDrag();

    const near = useFlowStore.getState().diagram.lines.find((l) => l.id === 'near')!;
    const pts = resolveLineForRender(near, useFlowStore.getState().diagram.nodes, useFlowStore.getState().diagram.groups).points;
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1];
      const q = pts[i];
      expect(p.x === q.x || p.y === q.y).toBe(true);
    }
  });

  it('preserves user fixed waypoints when other nodes move', () => {
    const a = node('a', 100, 100);
    const b = node('b', 600, 100);
    const mover = node('m', 900, 900);
    const fixedWp: Waypoint = { x: 350, y: 260, fixed: true };
    const l = line('l', 'a', 'b', 'right', 'left', { waypoints: [fixedWp] });
    reset([a, b, mover], [l]);

    dragNode('m', -600, -200);

    const after = useFlowStore.getState().diagram.lines.find((x) => x.id === 'l')!;
    const kept = after.waypoints!.find((w) => w.x === 350 && w.y === 260 && w.fixed);
    expect(kept).toBeDefined();
  });

  it('marks a fixed waypoint as conflict when it enters an obstacle', () => {
    const a = node('a', 100, 100);
    const b = node('b', 600, 100);
    const block = node('block', 300, 240, 100, 80);
    const l = line('l', 'a', 'b', 'right', 'left');
    reset([a, b, block], [l]);

    useFlowStore.getState().addWaypoint('l', { x: 350, y: 280 });
    const after = useFlowStore.getState().diagram.lines.find((x) => x.id === 'l')!;
    const wp = after.waypoints!.find((w) => Math.abs(w.x - 350) < 1 && Math.abs(w.y - 280) < 1);
    expect(wp).toBeDefined();
    expect(wp!.fixed).toBe(true);
    expect(wp!.conflict).toBe(true);
    expect((after.conflicts || []).some((c) => c.type === 'fixed-waypoint-in-obstacle')).toBe(true);
  });
});

describe('store undo/redo', () => {
  it('undo restores previous node positions and routes after a drag', () => {
    const a = node('a', 100, 100);
    const b = node('b', 400, 100);
    reset([a, b], [line('l', 'a', 'b')]);

    const before = JSON.stringify(useFlowStore.getState().diagram);
    dragNode('a', 120, 0);
    expect(useFlowStore.getState().diagram.nodes.find((n) => n.id === 'a')!.x).not.toBe(100);

    useFlowStore.getState().undo();
    expect(JSON.stringify(useFlowStore.getState().diagram)).toEqual(before);

    useFlowStore.getState().redo();
    expect(useFlowStore.getState().diagram.nodes.find((n) => n.id === 'a')!.x).toBe(220);
  });
});

describe('JSON export/import consistency', () => {
  it('export -> import round-trip is byte-identical after normalization', () => {
    const nodes = [
      node('n1', 80, 80), node('n2', 380, 80), node('n3', 680, 80),
      node('n4', 80, 320), node('n5', 380, 320, 100, 100), node('n6', 680, 320),
    ];
    const lines = [
      line('e1', 'n1', 'n2'), line('e2', 'n2', 'n3'),
      line('e3', 'n1', 'n4', 'bottom', 'top'), line('e4', 'n4', 'n5'),
      line('e5', 'n5', 'n6'), line('e6', 'n3', 'n6', 'bottom', 'top'),
    ];
    reset(nodes, lines);

    const exported = JSON.stringify(useFlowStore.getState().diagram);
    const parsed = JSON.parse(exported);
    useFlowStore.getState().loadDiagram(parsed);
    const reExported = JSON.stringify(useFlowStore.getState().diagram);
    expect(reExported).toEqual(exported);
  });
});

describe('group collapse / expand', () => {
  it('external edges route to a stable proxy when collapsed and restore ports when expanded', () => {
    const inner = node('a', 120, 120);
    const outer = node('b', 600, 120);
    const g = group('g1', ['a'], 100, 100, 200, 100);
    reset([inner, outer], [line('ext', 'a', 'b', 'right', 'left')], [g]);

    useFlowStore.getState().toggleGroupCollapse('g1');
    let d = useFlowStore.getState().diagram;
    let pts = resolveLineForRender(d.lines[0], d.nodes, d.groups).points;
    expect(pts[0].x).toBe(g.x + g.width);
    const proxy1 = { ...pts[0] };

    useFlowStore.getState().toggleGroupCollapse('g1');
    d = useFlowStore.getState().diagram;
    pts = resolveLineForRender(d.lines[0], d.nodes, d.groups).points;
    expect(pts[0]).toEqual({ x: inner.x + inner.width, y: inner.y + inner.height / 2 });
    expect(pts[pts.length - 1]).toEqual({ x: outer.x, y: outer.y + outer.height / 2 });

    useFlowStore.getState().toggleGroupCollapse('g1');
    d = useFlowStore.getState().diagram;
    pts = resolveLineForRender(d.lines[0], d.nodes, d.groups).points;
    expect(pts[0]).toEqual(proxy1);
  });

  it('internal lines are hidden when their group is collapsed', () => {
    const a = node('a', 120, 120);
    const b = node('b', 320, 120);
    const g = group('g1', ['a', 'b'], 100, 100, 380, 110);
    reset([a, b], [line('internal', 'a', 'b')], [g]);
    useFlowStore.getState().toggleGroupCollapse('g1');
    const d = useFlowStore.getState().diagram;
    const resolved = resolveLineForRender(d.lines[0], d.nodes, d.groups);
    expect(resolved.hidden).toBe(true);
  });
});

describe('self loops', () => {
  it('allows creating a self-loop and routes it as an orthogonal loop', () => {
    reset([node('a', 100, 100)], []);
    useFlowStore.getState().addLine('a', 'right', 'a', 'right');
    const d = useFlowStore.getState().diagram;
    expect(d.lines.length).toBe(1);
    const pts = resolveLineForRender(d.lines[0], d.nodes, d.groups).points;
    expect(pts.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < pts.length; i++) {
      expect(pts[i - 1].x === pts[i].x || pts[i - 1].y === pts[i].y).toBe(true);
    }
  });
});
