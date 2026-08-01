import { beforeEach, describe, expect, it } from 'vitest';
import { Diagram } from '@/types';
import { useFlowStore } from '@/store/useFlowStore';
import { normalizeDiagram, serializeDiagram } from '@/utils/export';
import { getCollapsedGroupBox } from '@/utils/routing';
import { crossesAnyRect, makeGroup, makeLine, makeNode, routeContainsPoint } from '../../utils/__tests__/helpers';

function baseDiagram(): Diagram {
  return normalizeDiagram({
    id: 'test-diagram',
    title: '测试图',
    mode: 'flowchart',
    nodes: [
      makeNode('n1', 0, 0),
      makeNode('n2', 600, 0),
      makeNode('n3', 0, 500),
      makeNode('n4', 600, 500),
    ],
    lines: [
      makeLine('ln1n2', 'n1', 'n2'),
      makeLine('ln3n4', 'n3', 'n4'),
    ],
    groups: [],
    comments: [],
    versions: [],
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  } as Diagram);
}

function groupedDiagram(): Diagram {
  return normalizeDiagram({
    id: 'grouped-diagram',
    title: '分组图',
    mode: 'flowchart',
    nodes: [
      makeNode('g1', 200, 100, 120, 60, 'grp'),
      makeNode('g2', 200, 300, 120, 60, 'grp'),
      makeNode('out', 800, 200),
      makeNode('far1', 0, 700),
      makeNode('far2', 500, 700),
    ],
    lines: [
      makeLine('lg1out', 'g1', 'out'),
      makeLine('lfar', 'far1', 'far2'),
      makeLine('linternal', 'g1', 'g2', 'bottom', 'top'),
    ],
    groups: [
      makeGroup('grp', ['g1', 'g2'], { x: 170, y: 70, width: 300, height: 330 }),
    ],
    comments: [],
    versions: [],
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  } as Diagram);
}

function nestedDiagram(): Diagram {
  return normalizeDiagram({
    id: 'nested-diagram',
    title: '嵌套图',
    mode: 'flowchart',
    nodes: [
      makeNode('i1', 220, 120, 120, 60, 'gi'),
      makeNode('o1', 500, 120, 120, 60, 'go'),
      makeNode('out', 900, 140),
    ],
    lines: [makeLine('louti1', 'out', 'i1', 'left', 'right')],
    groups: [
      makeGroup('gi', ['i1'], { x: 200, y: 100, width: 160, height: 100, parentGroupId: 'go' }),
      makeGroup('go', ['o1'], { x: 180, y: 80, width: 500, height: 160 }),
    ],
    comments: [],
    versions: [],
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  } as Diagram);
}

function getLine(id: string) {
  return useFlowStore.getState().diagram.lines.find(l => l.id === id)!;
}

beforeEach(() => {
  useFlowStore.getState().loadDiagram(baseDiagram());
});

describe('连线创建与增量重路由', () => {
  it('新连线立即获得确定性路由，重算结果一致', () => {
    useFlowStore.getState().addLine('n1', 'bottom', 'n3', 'top');
    const line = useFlowStore.getState().diagram.lines.find(
      l => l.fromNodeId === 'n1' && l.toNodeId === 'n3'
    )!;
    expect(line.route && line.route.length >= 2).toBe(true);
    const before = JSON.stringify(line.route);
    useFlowStore.getState().recalculateLinePath(line.id);
    expect(JSON.stringify(getLine(line.id).route)).toBe(before);
  });

  it('连续拖动节点：无关连线路径保持不变，关联连线逐帧增量更新', () => {
    const unrelatedBefore = JSON.stringify(getLine('ln1n2').route);
    const store = useFlowStore.getState();
    store.startDrag('node', 100, 600, 'n3');
    for (let i = 1; i <= 5; i++) {
      useFlowStore.getState().updateDrag(100 + i * 20, 600);
      expect(JSON.stringify(getLine('ln1n2').route)).toBe(unrelatedBefore);
    }
    useFlowStore.getState().endDrag();
    // 关联连线已被重路由（端点移动）
    expect(JSON.stringify(getLine('ln3n4').route)).not.toBe(
      JSON.stringify([{ x: 140, y: 530 }])
    );
    expect(getLine('ln3n4').route!.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(getLine('ln1n2').route)).toBe(unrelatedBefore);
  });

  it('移动节点穿过连线路径：该线绕行且不穿过节点正文', () => {
    useFlowStore.getState().updateNode('n3', { x: 300, y: -10 });
    const route = getLine('ln1n2').route!;
    expect(crossesAnyRect(route, [{ x: 300, y: -10, width: 140, height: 60 }])).toBe(false);
    // 无关连线（虽然关联 n3 的 ln3n4 也会变）仍存在且正交
    expect(getLine('ln3n4').route!.length).toBeGreaterThanOrEqual(2);
  });

  it('无关节点变化不改变既有路径（字节级）', () => {
    const before = serializeDiagram(useFlowStore.getState().diagram);
    // 修改 n2 文本（非几何变化）
    useFlowStore.getState().updateNode('n2', { text: '新文本' });
    const lineAfter = getLine('ln1n2');
    const lineBefore = normalizeDiagram(JSON.parse(before)).lines.find(l => l.id === 'ln1n2')!;
    expect(JSON.stringify(lineAfter.route)).toBe(JSON.stringify(lineBefore.route));
    // 移动完全不相干的远端节点
    useFlowStore.getState().updateNode('n4', { x: 2000, y: 2000 });
    expect(JSON.stringify(getLine('ln1n2').route)).toBe(JSON.stringify(lineBefore.route));
  });
});

describe('固定折点', () => {
  it('手动折点重路由后保留，拖动节点覆盖折点时标记冲突且仅调整相邻段', () => {
    useFlowStore.getState().addWaypoint('ln1n2', { x: 350, y: 30 });
    let line = getLine('ln1n2');
    expect(line.waypoints).toEqual([{ x: 350, y: 30, fixed: true }]);
    expect(routeContainsPoint(line.route!, { x: 350, y: 30 })).toBe(true);
    expect(line.conflicts ?? []).toEqual([]);

    // 把 n3 移到折点位置 -> 折点进入障碍区
    useFlowStore.getState().updateNode('n3', { x: 300, y: -10 });
    line = getLine('ln1n2');
    expect(line.conflicts).toEqual([{ index: 0, x: 350, y: 30, reason: 'inside-obstacle' }]);
    // 折点原位保留，路径仍经过折点
    expect(line.waypoints).toEqual([{ x: 350, y: 30, fixed: true }]);
    expect(routeContainsPoint(line.route!, { x: 350, y: 30 })).toBe(true);

    // 移开后冲突消除
    useFlowStore.getState().updateNode('n3', { x: 0, y: 500 });
    line = getLine('ln1n2');
    expect(line.conflicts ?? []).toEqual([]);
    expect(routeContainsPoint(line.route!, { x: 350, y: 30 })).toBe(true);
  });

  it('多个固定折点：仅冲突折点被标记，其余折点不受影响', () => {
    useFlowStore.getState().addWaypoint('ln1n2', { x: 300, y: 30 });
    useFlowStore.getState().addWaypoint('ln1n2', { x: 500, y: 30 });
    useFlowStore.getState().updateNode('n3', { x: 250, y: -10 });
    const line = getLine('ln1n2');
    expect(line.conflicts).toEqual([{ index: 0, x: 300, y: 30, reason: 'inside-obstacle' }]);
    expect(line.waypoints!.length).toBe(2);
    expect(routeContainsPoint(line.route!, { x: 300, y: 30 })).toBe(true);
    expect(routeContainsPoint(line.route!, { x: 500, y: 30 })).toBe(true);
  });

  it('删除折点后路径恢复自动路由', () => {
    useFlowStore.getState().addWaypoint('ln1n2', { x: 350, y: 200 });
    const withWp = JSON.stringify(getLine('ln1n2').route);
    useFlowStore.getState().removeWaypoint('ln1n2', 0);
    const line = getLine('ln1n2');
    expect(line.waypoints).toEqual([]);
    expect(JSON.stringify(line.route)).not.toBe(withWp);
    expect(routeContainsPoint(line.route!, { x: 350, y: 200 })).toBe(false);
  });
});

describe('分组折叠与代理端口', () => {
  it('折叠时外部边汇聚到代理端口，展开后恢复原节点端口', () => {
    useFlowStore.getState().loadDiagram(groupedDiagram());
    const originalRoute = JSON.stringify(getLine('lg1out').route);
    const originalEnd = getLine('lg1out').route![0];

    useFlowStore.getState().toggleGroupCollapse('grp');
    const group = useFlowStore.getState().diagram.groups.find(g => g.id === 'grp')!;
    const box = getCollapsedGroupBox(group);
    const collapsedRoute = getLine('lg1out').route!;
    const proxyEnd = collapsedRoute[0];
    const onBorder =
      (proxyEnd.x === box.x || proxyEnd.x === box.x + box.width ||
        proxyEnd.y === box.y || proxyEnd.y === box.y + box.height) &&
      proxyEnd.x >= box.x && proxyEnd.x <= box.x + box.width &&
      proxyEnd.y >= box.y && proxyEnd.y <= box.y + box.height;
    expect(onBorder).toBe(true);
    expect(JSON.stringify(collapsedRoute)).not.toBe(originalRoute);

    // 内部连线被隐藏（路由为空）
    expect(getLine('linternal').route).toEqual([]);

    // 展开后恢复原路径（字节级）
    useFlowStore.getState().toggleGroupCollapse('grp');
    expect(JSON.stringify(getLine('lg1out').route)).toBe(originalRoute);
    expect(getLine('lg1out').route![0]).toEqual(originalEnd);
  });

  it('嵌套分组：外层折叠时汇聚到最外层分组框', () => {
    useFlowStore.getState().loadDiagram(nestedDiagram());
    useFlowStore.getState().toggleGroupCollapse('gi');
    useFlowStore.getState().toggleGroupCollapse('go');
    const outer = useFlowStore.getState().diagram.groups.find(g => g.id === 'go')!;
    const box = getCollapsedGroupBox(outer);
    const route = getLine('louti1').route!;
    const proxyEnd = route[route.length - 1];
    const onBorder =
      (proxyEnd.x === box.x || proxyEnd.x === box.x + box.width ||
        proxyEnd.y === box.y || proxyEnd.y === box.y + box.height);
    expect(onBorder).toBe(true);
  });

  it('分组整体移动：关联外部边重路由，无关边不变', () => {
    useFlowStore.getState().loadDiagram(groupedDiagram());
    const farBefore = JSON.stringify(getLine('lfar').route);
    const incidentBefore = JSON.stringify(getLine('lg1out').route);

    const store = useFlowStore.getState();
    store.startDrag('group', 100, 100, undefined, undefined, 'grp');
    useFlowStore.getState().updateDrag(200, 100);
    useFlowStore.getState().endDrag();

    expect(JSON.stringify(getLine('lfar').route)).toBe(farBefore);
    expect(JSON.stringify(getLine('lg1out').route)).not.toBe(incidentBefore);
  });

  it('折叠分组移动后代理端口随之更新且确定', () => {
    useFlowStore.getState().loadDiagram(groupedDiagram());
    useFlowStore.getState().toggleGroupCollapse('grp');
    const store = useFlowStore.getState();
    store.startDrag('group', 100, 100, undefined, undefined, 'grp');
    useFlowStore.getState().updateDrag(300, 300);
    useFlowStore.getState().endDrag();

    const group = useFlowStore.getState().diagram.groups.find(g => g.id === 'grp')!;
    const box = getCollapsedGroupBox(group);
    const route = getLine('lg1out').route!;
    const proxyEnd = route[0];
    expect(proxyEnd.x).toBeGreaterThanOrEqual(box.x);
    expect(proxyEnd.x).toBeLessThanOrEqual(box.x + box.width);
    expect(proxyEnd.y).toBeGreaterThanOrEqual(box.y);
    expect(proxyEnd.y).toBeLessThanOrEqual(box.y + box.height);
  });
});

describe('平行边', () => {
  it('store 中添加平行边：两条线路径分离', () => {
    useFlowStore.getState().addLine('n1', 'right', 'n2', 'left');
    // addLine 会拒绝完全相同的连线，插入一条不同 id 的平行边通过 loadDiagram
    const diagram = useFlowStore.getState().diagram;
    const parallel = makeLine('parallel-2', 'n1', 'n2', 'right', 'left');
    useFlowStore.getState().loadDiagram({
      ...diagram,
      lines: [...diagram.lines, parallel],
    });
    const l1 = getLine('ln1n2');
    const l2 = getLine('parallel-2');
    expect(l1.route!.length).toBeGreaterThanOrEqual(2);
    expect(l2.route!.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(l1.route)).not.toBe(JSON.stringify(l2.route));
  });
});

describe('撤销/重做与版本差异', () => {
  it('拖动重路由后撤销：路径精确恢复；重做：路径精确重现', () => {
    const before = serializeDiagram(useFlowStore.getState().diagram);

    const store = useFlowStore.getState();
    store.startDrag('node', 100, 600, 'n3');
    useFlowStore.getState().updateDrag(300, 400);
    useFlowStore.getState().endDrag();

    const afterDrag = serializeDiagram(useFlowStore.getState().diagram);
    expect(afterDrag).not.toBe(before);

    useFlowStore.getState().undo();
    expect(serializeDiagram(useFlowStore.getState().diagram)).toBe(before);

    useFlowStore.getState().redo();
    expect(serializeDiagram(useFlowStore.getState().diagram)).toBe(afterDrag);
  });

  it('固定折点冲突状态随撤销/重做保持一致', () => {
    useFlowStore.getState().addWaypoint('ln1n2', { x: 350, y: 30 });
    useFlowStore.getState().saveHistory();
    const conflictedState = (() => {
      useFlowStore.getState().updateNode('n3', { x: 300, y: -10 });
      useFlowStore.getState().saveHistory();
      return serializeDiagram(useFlowStore.getState().diagram);
    })();

    expect(getLine('ln1n2').conflicts!.length).toBe(1);
    useFlowStore.getState().undo();
    expect(getLine('ln1n2').conflicts ?? []).toEqual([]);
    useFlowStore.getState().redo();
    expect(serializeDiagram(useFlowStore.getState().diagram)).toBe(conflictedState);
    expect(getLine('ln1n2').conflicts!.length).toBe(1);
  });

  it('版本差异：路径变化被识别为连线修改，无关连线无差异', () => {
    useFlowStore.getState().saveVersion('v1');
    const v1 = useFlowStore.getState().diagram.versions[0];

    // 拖动 n1 -> ln1n2 路径变化
    const store = useFlowStore.getState();
    store.startDrag('node', 100, 100, 'n1');
    useFlowStore.getState().updateDrag(100, 300);
    useFlowStore.getState().endDrag();

    useFlowStore.getState().saveVersion('v2');
    const v2 = useFlowStore.getState().diagram.versions[1];

    useFlowStore.getState().compareVersions(v1.id, v2.id);
    const diffs = useFlowStore.getState().diffResults;
    const lineDiff = diffs.find(d => d.type === 'line' && d.id === 'ln1n2');
    expect(lineDiff?.diffType).toBe('modified');
    // 无关连线不出现在差异中
    expect(diffs.find(d => d.type === 'line' && d.id === 'ln3n4')).toBeUndefined();
    // 节点 n1 被标记为移动
    expect(diffs.find(d => d.type === 'node' && d.id === 'n1')?.diffType).toBe('moved');
  });

  it('JSON 导出再导入：store 层面字节一致', () => {
    useFlowStore.getState().loadDiagram(groupedDiagram());
    useFlowStore.getState().toggleGroupCollapse('grp');
    useFlowStore.getState().addWaypoint('lg1out', { x: 700, y: 500 });

    const exported = serializeDiagram(useFlowStore.getState().diagram);
    useFlowStore.getState().loadDiagram(normalizeDiagram(JSON.parse(exported)));
    const reexported = serializeDiagram(useFlowStore.getState().diagram);
    expect(reexported).toBe(exported);
  });
});
