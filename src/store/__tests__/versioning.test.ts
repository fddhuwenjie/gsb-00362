import { beforeEach, describe, expect, it } from 'vitest';
import { Diagram, EditOp, FlowLine } from '@/types';
import { useFlowStore } from '@/store/useFlowStore';
import { normalizeDiagram } from '@/utils/export';
import { makeGroup, makeLine, makeNode } from '../../utils/__tests__/helpers';

function versioningDiagram(): Diagram {
  return normalizeDiagram({
    id: 'versioning-diagram',
    title: '版本语义图',
    mode: 'flowchart',
    nodes: [
      makeNode('a', 0, 0),
      makeNode('b', 600, 0),
      makeNode('g1', 200, 300, 120, 60, 'grp'),
      makeNode('g2', 200, 500, 120, 60, 'grp'),
      makeNode('out', 800, 400),
      makeNode('far1', 0, 800),
      makeNode('far2', 500, 800),
    ],
    lines: [
      makeLine('lab', 'a', 'b'),
      makeLine('lg1out', 'g1', 'out'),
      makeLine('lfar', 'far1', 'far2'),
    ],
    groups: [
      makeGroup('grp', ['g1', 'g2'], { x: 170, y: 270, width: 300, height: 330 }),
    ],
    comments: [],
    versions: [],
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  } as Diagram);
}

/** 固定操作集：节点移动、分组折叠、固定折点修改，含 LWW 覆盖对 */
const FIXED_OPS: EditOp[] = [
  { opId: 'op-move-b-1', seq: 1, type: 'moveNode', nodeId: 'b', x: 700, y: 60 },
  { opId: 'op-collapse-1', seq: 3, type: 'setGroupCollapsed', groupId: 'grp', collapsed: true },
  { opId: 'op-add-wp', seq: 4, type: 'addWaypoint', lineId: 'lg1out', waypointIndex: 0, position: { x: 500, y: 380 } },
  { opId: 'op-update-wp', seq: 5, type: 'updateWaypoint', lineId: 'lg1out', waypointIndex: 0, position: { x: 560, y: 420 } },
  { opId: 'op-collapse-2', seq: 6, type: 'setGroupCollapsed', groupId: 'grp', collapsed: false },
  { opId: 'op-move-b-2', seq: 7, type: 'moveNode', nodeId: 'b', x: 760, y: 100 },
];

function djb2(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}

function routeHash(line: FlowLine): string {
  return djb2(JSON.stringify(line.route ?? null));
}

/** 语义投影：节点、端口、固定折点、冲突状态、路径哈希与版本摘要 */
function projection(diagram: Diagram): string {
  const nodes = diagram.nodes
    .map(n => [n.id, n.x, n.y, n.isCollapsed ?? null])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const groups = diagram.groups
    .map(g => [g.id, g.isCollapsed, g.x, g.y, g.width, g.height])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const lines = diagram.lines
    .map(l => [
      l.id,
      l.fromNodeId,
      l.fromAnchor,
      l.toNodeId,
      l.toAnchor,
      l.waypoints ?? null,
      l.conflicts ?? null,
      routeHash(l),
      l.routeInputHash ?? null,
      l.waypointVersion ?? null,
    ])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return JSON.stringify({ nodes, groups, lines });
}

function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items];
  const result: T[][] = [];
  for (let i = 0; i < items.length; i++) {
    const rest = [...items.slice(0, i), ...items.slice(i + 1)];
    for (const perm of permutations(rest)) {
      result.push([items[i], ...perm]);
    }
  }
  return result;
}

function getLine(id: string): FlowLine {
  return useFlowStore.getState().diagram.lines.find(l => l.id === id)!;
}

beforeEach(() => {
  useFlowStore.getState().loadDiagram(versioningDiagram());
});

describe('路径版本语义', () => {
  it('新连线带初始版本：routeVersion=1、waypointVersion=0、输入摘要非空', () => {
    const line = getLine('lab');
    expect(line.routeVersion).toBe(1);
    expect(line.waypointVersion ?? 0).toBe(0);
    expect(typeof line.routeInputHash).toBe('string');
    expect(line.routeInputHash!.length).toBeGreaterThan(0);
  });

  it('无关编辑不产生版本变化；关联编辑递增对应版本', () => {
    const before = { ...getLine('lab') };

    // 无关节点移动（lfar 的端点）
    useFlowStore.getState().applyEditOps([
      { opId: 'x1', seq: 1, type: 'moveNode', nodeId: 'far2', x: 900, y: 800 },
    ]);
    let line = getLine('lab');
    expect(line.routeVersion).toBe(before.routeVersion);
    expect(line.routeInputHash).toBe(before.routeInputHash);
    expect(line.waypointVersion ?? 0).toBe(0);

    // 关联节点移动（lab 的端点 b）
    useFlowStore.getState().applyEditOps([
      { opId: 'x2', seq: 2, type: 'moveNode', nodeId: 'b', x: 720, y: 40 },
    ]);
    line = getLine('lab');
    expect(line.routeVersion).toBe(before.routeVersion! + 1);
    expect(line.routeInputHash).not.toBe(before.routeInputHash);
    expect(line.waypointVersion ?? 0).toBe(0);

    // 固定折点修改：waypointVersion 与 routeVersion 都递增
    useFlowStore.getState().applyEditOps([
      { opId: 'x3', seq: 3, type: 'addWaypoint', lineId: 'lab', waypointIndex: 0, position: { x: 400, y: 200 } },
    ]);
    line = getLine('lab');
    expect(line.waypointVersion).toBe(1);
    expect(line.routeVersion).toBe(before.routeVersion! + 2);

    // 重复触发重算但输入未变：版本不再变化
    useFlowStore.getState().recalculateLinePath('lab');
    expect(getLine('lab').routeVersion).toBe(before.routeVersion! + 2);
  });

  it('重复到达的相同操作只应用一次', () => {
    useFlowStore.getState().applyEditOps([
      { opId: 'dup1', seq: 1, type: 'addWaypoint', lineId: 'lab', waypointIndex: 0, position: { x: 300, y: 100 } },
      { opId: 'dup1', seq: 1, type: 'addWaypoint', lineId: 'lab', waypointIndex: 0, position: { x: 300, y: 100 } },
      { opId: 'dup1', seq: 1, type: 'addWaypoint', lineId: 'lab', waypointIndex: 0, position: { x: 300, y: 100 } },
    ]);
    expect(getLine('lab').waypoints!.length).toBe(1);
    expect(getLine('lab').waypointVersion).toBe(1);
  });

  it('同一实体的较旧序号操作不得覆盖较新状态（LWW）', () => {
    useFlowStore.getState().applyEditOps([
      { opId: 'm-new', seq: 5, type: 'moveNode', nodeId: 'b', x: 760, y: 100 },
    ]);
    useFlowStore.getState().applyEditOps([
      { opId: 'm-old', seq: 2, type: 'moveNode', nodeId: 'b', x: 100, y: 100 },
    ]);
    const b = useFlowStore.getState().diagram.nodes.find(n => n.id === 'b')!;
    expect([b.x, b.y]).toEqual([760, 100]);
  });
});

describe('操作序列乱序/重复排列不变性', () => {
  it('固定操作集的全部排列 + 重复注入 => 最终导出一致', { timeout: 60000 }, () => {
    const perms = permutations(FIXED_OPS);
    expect(perms.length).toBe(720);

    let reference: string | null = null;
    let referenceFar: FlowLine | null = null;

    for (const perm of perms) {
      useFlowStore.getState().loadDiagram(versioningDiagram());
      const farBefore = { ...getLine('lfar') };

      // 注入重复：首、尾操作各重复一次
      const sequence = [...perm, perm[0], perm[perm.length - 1]];
      for (const op of sequence) {
        useFlowStore.getState().applyEditOps([op]);
      }

      const proj = projection(useFlowStore.getState().diagram);
      if (reference === null) {
        reference = proj;
        referenceFar = getLine('lfar');
      } else {
        expect(proj).toBe(reference);
      }

      // 无关边全程无版本变化
      const far = getLine('lfar');
      expect(far.routeVersion).toBe(farBefore.routeVersion);
      expect(far.routeInputHash).toBe(farBefore.routeInputHash);
      expect(far.waypointVersion ?? 0).toBe(farBefore.waypointVersion ?? 0);
    }

    // 语义核对：LWW 结果正确（b 在 op7 位置，分组展开，折点为 op5 更新值）
    useFlowStore.getState().loadDiagram(versioningDiagram());
    useFlowStore.getState().applyEditOps(FIXED_OPS);
    const b = useFlowStore.getState().diagram.nodes.find(n => n.id === 'b')!;
    expect([b.x, b.y]).toEqual([760, 100]);
    expect(useFlowStore.getState().diagram.groups.find(g => g.id === 'grp')!.isCollapsed).toBe(false);
    expect(getLine('lg1out').waypoints).toEqual([{ x: 560, y: 420, fixed: true }]);
    expect(referenceFar).not.toBeNull();
  });

  it('逐个到达与整批到达收敛一致', () => {
    useFlowStore.getState().loadDiagram(versioningDiagram());
    for (const op of FIXED_OPS) {
      useFlowStore.getState().applyEditOps([op]);
    }
    const incremental = projection(useFlowStore.getState().diagram);

    useFlowStore.getState().loadDiagram(versioningDiagram());
    useFlowStore.getState().applyEditOps(FIXED_OPS);
    const batched = projection(useFlowStore.getState().diagram);

    expect(batched).toBe(incremental);
  });
});

describe('撤销/重做与版本状态一致性', () => {
  it('操作序列 + 全部撤销 + 全部重做 => 最终导出一致', () => {
    useFlowStore.getState().loadDiagram(versioningDiagram());
    const base = projection(useFlowStore.getState().diagram);
    for (const op of FIXED_OPS) {
      useFlowStore.getState().applyEditOps([op]);
    }
    const afterOps = projection(useFlowStore.getState().diagram);

    let guard = 0;
    while (useFlowStore.getState().history.past.length > 0 && guard++ < 50) {
      useFlowStore.getState().undo();
    }
    expect(projection(useFlowStore.getState().diagram)).toBe(base);

    // 全部重做恢复操作后状态
    guard = 0;
    while (useFlowStore.getState().history.future.length > 0 && guard++ < 50) {
      useFlowStore.getState().redo();
    }
    expect(projection(useFlowStore.getState().diagram)).toBe(afterOps);
  });

  it('穿插撤销/重做对不改变最终导出', () => {
    useFlowStore.getState().loadDiagram(versioningDiagram());
    useFlowStore.getState().applyEditOps(FIXED_OPS);
    const afterOps = projection(useFlowStore.getState().diagram);

    useFlowStore.getState().undo();
    useFlowStore.getState().undo();
    useFlowStore.getState().redo();
    useFlowStore.getState().redo();
    expect(projection(useFlowStore.getState().diagram)).toBe(afterOps);
  });
});

describe('异步寻路过期保护', () => {
  it('关联编辑使票据过期：旧结果不得覆盖较新编辑', () => {
    const ticket = useFlowStore.getState().beginRouteRequest('lab')!;
    expect(ticket).not.toBeNull();

    // 票据签发后发生关联编辑（lab 端点 a 移动）
    useFlowStore.getState().applyEditOps([
      { opId: 's1', seq: 1, type: 'moveNode', nodeId: 'a', x: 100, y: 200 },
    ]);
    const routeAfterEdit = JSON.stringify(getLine('lab').route);

    const applied = useFlowStore.getState().applyRouteResult(ticket, {
      route: [
        { x: 0, y: 0 },
        { x: 999, y: 999 },
      ],
      conflicts: [],
    });
    expect(applied).toBe(false);
    // 路径保持较新编辑后的结果，未被旧票据覆盖
    expect(JSON.stringify(getLine('lab').route)).toBe(routeAfterEdit);
  });

  it('折点编辑使票据过期', () => {
    const ticket = useFlowStore.getState().beginRouteRequest('lab')!;
    useFlowStore.getState().applyEditOps([
      { opId: 's2', seq: 1, type: 'addWaypoint', lineId: 'lab', waypointIndex: 0, position: { x: 300, y: 90 } },
    ]);
    expect(
      useFlowStore.getState().applyRouteResult(ticket, { route: [], conflicts: [] })
    ).toBe(false);
  });

  it('无关编辑不影响票据；有效票据正常提交并递增版本', () => {
    const ticket = useFlowStore.getState().beginRouteRequest('lab')!;
    const versionBefore = getLine('lab').routeVersion!;

    // 无关节点移动（与 lab 无关、路径不经过）
    useFlowStore.getState().applyEditOps([
      { opId: 's3', seq: 1, type: 'moveNode', nodeId: 'far1', x: 40, y: 900 },
    ]);

    const fakeRoute = [
      { x: 140, y: 30 },
      { x: 400, y: 30 },
      { x: 600, y: 30 },
    ];
    const applied = useFlowStore.getState().applyRouteResult(ticket, {
      route: fakeRoute,
      conflicts: [],
    });
    expect(applied).toBe(true);
    expect(getLine('lab').route).toEqual(fakeRoute);
    expect(getLine('lab').routeVersion).toBe(versionBefore + 1);
  });
});
