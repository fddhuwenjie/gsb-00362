import { beforeEach, describe, expect, it } from 'vitest';
import { Diagram, FlowLine, RouteDiagnostics } from '@/types';
import { useFlowStore } from '@/store/useFlowStore';
import {
  deserializeDiagnostics,
  normalizeDiagram,
  serializeDiagram,
  serializeDiagnostics,
} from '@/utils/export';
import { computeConflictDiff, computeRouteDiff } from '@/utils/diffUtils';
import { makeGroup, makeLine, makeNode } from '../../utils/__tests__/helpers';

function diagDiagram(): Diagram {
  return normalizeDiagram({
    id: 'diag-diagram',
    title: '诊断图',
    mode: 'flowchart',
    nodes: [
      makeNode('a', 0, 100),
      makeNode('b', 600, 100),
      makeNode('mid', 280, 90, 140, 80),
      makeNode('far1', 0, 600),
      makeNode('far2', 500, 600),
    ],
    lines: [
      makeLine('lab', 'a', 'b'),
      makeLine('lfar', 'far1', 'far2'),
    ],
    groups: [],
    comments: [],
    versions: [],
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  } as Diagram);
}

function groupedDiagDiagram(): Diagram {
  return normalizeDiagram({
    id: 'diag-grouped',
    title: '诊断分组图',
    mode: 'flowchart',
    nodes: [
      makeNode('g1', 200, 100, 120, 60, 'grp'),
      makeNode('g2', 200, 300, 120, 60, 'grp'),
      makeNode('out', 800, 200),
    ],
    lines: [makeLine('lg1out', 'g1', 'out')],
    groups: [makeGroup('grp', ['g1', 'g2'], { x: 170, y: 70, width: 300, height: 330 })],
    comments: [],
    versions: [],
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  } as Diagram);
}

function getLine(id: string): FlowLine {
  return useFlowStore.getState().diagram.lines.find(l => l.id === id)!;
}

function getDiag(id: string): RouteDiagnostics {
  return useFlowStore.getState().lineDiagnostics[id];
}

beforeEach(() => {
  useFlowStore.getState().loadDiagram(diagDiagram());
});

describe('诊断数据捕获（来自实际寻路过程）', () => {
  it('端口/障碍/候选/摘要/版本与实际路径一致', () => {
    const line = getLine('lab');
    const diag = getDiag('lab');
    expect(diag).toBeDefined();

    // 端口
    expect(diag.from.dir).toBe('right');
    expect(diag.from.point).toEqual({ x: 140, y: 130 });
    expect(diag.to.dir).toBe('left');
    expect(diag.to.point).toEqual({ x: 600, y: 130 });
    expect(diag.from.proxyGroupId).toBeUndefined();

    // 障碍集合包含中间节点（含类型与已加安全间距的矩形）
    const mid = diag.obstacles.find(o => o.id === 'mid');
    expect(mid).toBeDefined();
    expect(mid!.kind).toBe('node');
    expect(mid!.width).toBe(140 + 32);

    // 候选路线：选中候选的点位与实际路径完全一致
    expect(diag.candidates.length).toBeGreaterThanOrEqual(1);
    const chosen = diag.candidates.filter(c => c.chosen);
    expect(chosen.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(chosen[0].points)).toBe(JSON.stringify(line.route));

    // 摘要与版本和行数据一致
    expect(diag.inputHash).toBe(line.routeInputHash);
    expect(diag.routeVersion).toBe(line.routeVersion);
    expect(diag.fallback).toBe(false);
    expect(diag.fallbackReason).toBeNull();
    expect(diag.trigger?.kind).toBe('load');
  });

  it('居中障碍产生多条候选路线，选中者评分最低', () => {
    const diag = getDiag('lab');
    // mid 节点位于 a→b 直线中央，上方/下方绕行都是真实候选
    expect(diag.candidates.length).toBeGreaterThanOrEqual(2);
    const scores = diag.candidates.map(c => c.score);
    const chosen = diag.candidates.find(c => c.chosen)!;
    expect(chosen.score).toBe(Math.min(...scores));
    // 评分 = 折弯 * 1e6 + 长度
    for (const c of diag.candidates) {
      expect(c.score).toBe(c.bends * 1000000 + c.length);
    }
  });

  it('固定折点与冲突出现在诊断中', () => {
    useFlowStore.getState().addWaypoint('lab', { x: 320, y: 120 }); // 位于 mid 节点内
    const diag = getDiag('lab');
    expect(diag.fixedWaypoints).toEqual([{ x: 320, y: 120, fixed: true }]);
    expect(diag.conflicts).toEqual([{ index: 0, x: 320, y: 120, reason: 'inside-obstacle' }]);
    expect(diag.trigger?.kind).toBe('waypoint');
  });

  it('折叠分组：代理端口与分组障碍进入诊断', () => {
    useFlowStore.getState().loadDiagram(groupedDiagDiagram());
    useFlowStore.getState().toggleGroupCollapse('grp');
    const diag = getDiag('lg1out');
    expect(diag.from.proxyGroupId).toBe('grp');
    expect(diag.obstacles.some(o => o.id === 'grp' && o.kind === 'group')).toBe(true);
    expect(diag.trigger?.kind).toBe('group-collapse');
  });

  it('无可行路线：诊断给出 no-route 降级原因', () => {
    useFlowStore.getState().loadDiagram(
      normalizeDiagram({
        ...diagDiagram(),
        nodes: [
          makeNode('a', 80, 80, 20, 20),
          makeNode('w1', 40, 40, 20, 120),
          makeNode('w2', 140, 40, 20, 120),
          makeNode('w3', 40, 40, 120, 20),
          makeNode('w4', 40, 140, 120, 20),
          makeNode('b', 500, 80),
        ],
        lines: [makeLine('trapped', 'a', 'b')],
      } as Diagram)
    );
    const diag = getDiag('trapped');
    expect(getLine('trapped').routeFallback).toBe(true);
    expect(diag.fallback).toBe(true);
    expect(diag.fallbackReason).toBe('no-route');
  });

  it('端口封堵：诊断给出 port-blocked 降级原因', () => {
    useFlowStore.getState().loadDiagram(
      normalizeDiagram({
        ...diagDiagram(),
        nodes: [
          makeNode('a', 0, 0),
          makeNode('blk', 156, 0), // 膨胀后与 a 的膨胀区相接，封堵 right 端口
          makeNode('b', 700, 0),
        ],
        lines: [makeLine('blocked', 'a', 'b')],
      } as Diagram)
    );
    const diag = getDiag('blocked');
    expect(getLine('blocked').routeFallback).toBe(true);
    expect(diag.fallbackReason).toBe('port-blocked');
  });
});

describe('最近重算触发源', () => {
  it('拖动节点 / 更新节点 / 远端合并 分别记录触发源', () => {
    // 拖动 b（lab 端点）
    useFlowStore.getState().startDrag('node', 700, 200, 'b');
    useFlowStore.getState().updateDrag(760, 240);
    useFlowStore.getState().endDrag();
    expect(getDiag('lab').trigger?.kind).toBe('drag-node');

    // 更新节点（再次移动 b）
    useFlowStore.getState().updateNode('b', { x: 800 });
    expect(getDiag('lab').trigger?.kind).toBe('update-node');

    // 远端操作合并（序号需大于本地编辑登记的实体序号）
    useFlowStore.getState().applyEditOps([
      { opId: 't1', seq: 100, type: 'moveNode', nodeId: 'b', x: 700, y: 60 },
    ]);
    expect(getDiag('lab').trigger?.kind).toBe('apply-ops');
    expect(getDiag('lab').trigger?.seq).toBe(100);

    // 无关连线的触发源不被波及
    expect(getDiag('lfar').trigger?.kind).toBe('load');
  });
});

describe('诊断开关中立性', () => {
  it('开关不改变路径、布局、撤销历史与导出字节', () => {
    useFlowStore.getState().startDrag('node', 100, 200, 'a');
    useFlowStore.getState().updateDrag(140, 260);
    useFlowStore.getState().endDrag();

    const bytesBefore = serializeDiagram(useFlowStore.getState().diagram);
    const pastBefore = useFlowStore.getState().history.past.length;
    const futureBefore = useFlowStore.getState().history.future.length;
    const routesBefore = JSON.stringify(
      useFlowStore.getState().diagram.lines.map(l => [l.id, l.route, l.routeVersion])
    );
    const nodesBefore = JSON.stringify(useFlowStore.getState().diagram.nodes);

    useFlowStore.getState().toggleDiagnostics();
    expect(useFlowStore.getState().diagnosticsEnabled).toBe(true);
    useFlowStore.getState().toggleDiagnostics();
    expect(useFlowStore.getState().diagnosticsEnabled).toBe(false);

    expect(serializeDiagram(useFlowStore.getState().diagram)).toBe(bytesBefore);
    expect(useFlowStore.getState().history.past.length).toBe(pastBefore);
    expect(useFlowStore.getState().history.future.length).toBe(futureBefore);
    expect(
      JSON.stringify(useFlowStore.getState().diagram.lines.map(l => [l.id, l.route, l.routeVersion]))
    ).toBe(routesBefore);
    expect(JSON.stringify(useFlowStore.getState().diagram.nodes)).toBe(nodesBefore);

    // 撤销行为不受开关影响
    useFlowStore.getState().toggleDiagnostics();
    useFlowStore.getState().undo();
    useFlowStore.getState().redo();
    expect(serializeDiagram(useFlowStore.getState().diagram)).toBe(bytesBefore);
  });
});

describe('诊断序列化与回放', () => {
  it('serializeDiagnostics 字节稳定，回放后深度一致', () => {
    useFlowStore.getState().addWaypoint('lab', { x: 320, y: 400 });
    const data = useFlowStore.getState().lineDiagnostics;

    const s1 = serializeDiagnostics(data);
    const s2 = serializeDiagnostics(data);
    expect(s1).toBe(s2);

    const restored = deserializeDiagnostics(s1);
    expect(restored).toEqual(data);
    expect(serializeDiagnostics(restored)).toBe(s1);
  });

  it('JSON 导出导入后仍能解释同一条路径', () => {
    // 构造含折点、分组折叠的复杂状态
    useFlowStore.getState().addWaypoint('lab', { x: 320, y: 400 });
    const exportedBytes = serializeDiagram(useFlowStore.getState().diagram);
    const diagBefore = useFlowStore.getState().lineDiagnostics['lab'];

    // 导出 -> 导入
    const imported = normalizeDiagram(JSON.parse(exportedBytes));
    useFlowStore.getState().loadDiagram(imported);

    // 导入后路径字节一致
    expect(serializeDiagram(useFlowStore.getState().diagram)).toBe(exportedBytes);

    // 用同一引擎重新解释：摘要一致、选中候选与既有路径一致
    useFlowStore.getState().explainLine('lab');
    const diagAfter = getDiag('lab');
    const line = getLine('lab');
    expect(diagAfter.inputHash).toBe(line.routeInputHash);
    expect(diagAfter.inputHash).toBe(diagBefore.inputHash);
    const chosen = diagAfter.candidates.filter(c => c.chosen);
    expect(chosen.length).toBeGreaterThanOrEqual(1);
    // 折点分段：拼接所有选中候选段后与存储路径一致
    const stitched: { x: number; y: number }[] = [];
    chosen
      .sort((a, b) => a.segmentIndex - b.segmentIndex)
      .forEach((c, i) => {
        stitched.push(...(i === 0 ? c.points : c.points.slice(1)));
      });
    expect(JSON.stringify(stitched)).toBe(JSON.stringify(line.route));
    // 诊断关键字段与导出前一致
    expect(diagAfter.obstacles).toEqual(diagBefore.obstacles);
    expect(diagAfter.fixedWaypoints).toEqual(diagBefore.fixedWaypoints);
    expect(diagAfter.conflicts).toEqual(diagBefore.conflicts);
  });

  it('explainLine 与重算捕获的诊断一致（同一寻路过程）', () => {
    useFlowStore.getState().updateNode('mid', { x: 300 });
    const captured = getDiag('lab');
    useFlowStore.getState().explainLine('lab');
    const explained = getDiag('lab');
    const { trigger: _t1, ...capturedRest } = captured;
    const { trigger: _t2, ...explainedRest } = explained;
    expect(explainedRest).toEqual(capturedRest);
    expect(explained.trigger?.kind).toBe(captured.trigger?.kind);
  });
});

describe('版本差异：真正变化的路径段与冲突原因', () => {
  it('computeRouteDiff 定位公共前后缀之外的变化段', () => {
    const oldRoute = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 200, y: 100 },
    ];
    const newRoute = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 150, y: 0 },
      { x: 150, y: 100 },
      { x: 200, y: 100 },
    ];
    const diff = computeRouteDiff(oldRoute, newRoute);
    expect(diff.changed).toBe(true);
    expect(diff.prefixLength).toBe(2);
    expect(diff.suffixLength).toBe(1);
    expect(diff.oldChanged).toEqual([{ x: 100, y: 100 }]);
    expect(diff.newChanged).toEqual([
      { x: 150, y: 0 },
      { x: 150, y: 100 },
    ]);
    expect(computeRouteDiff(oldRoute, oldRoute).changed).toBe(false);
  });

  it('版本比较后提取出路径变化段，冲突原因可解释', () => {
    useFlowStore.getState().saveVersion('v1');
    const v1 = useFlowStore.getState().diagram.versions[0];

    // 移动端点使 lab 重路由，并制造折点冲突
    useFlowStore.getState().addWaypoint('lab', { x: 320, y: 120 });
    useFlowStore.getState().updateNode('a', { x: 0, y: 300 });
    useFlowStore.getState().saveVersion('v2');
    const v2 = useFlowStore.getState().diagram.versions[1];

    useFlowStore.getState().compareVersions(v1.id, v2.id);
    const diffs = useFlowStore.getState().diffResults;
    const lineDiff = diffs.find(d => d.type === 'line' && d.id === 'lab');
    expect(lineDiff?.diffType).toBe('modified');

    const oldLine = lineDiff!.oldValue as FlowLine;
    const newLine = lineDiff!.newValue as FlowLine;
    const segDiff = computeRouteDiff(oldLine.route, newLine.route);
    expect(segDiff.changed).toBe(true);
    expect(segDiff.newChanged.length).toBeGreaterThanOrEqual(2);

    // 冲突原因：新版本出现 inside-obstacle 冲突
    const conflictDiff = computeConflictDiff(oldLine.conflicts, newLine.conflicts);
    expect(conflictDiff.added).toEqual([{ index: 0, x: 320, y: 120, reason: 'inside-obstacle' }]);
    expect(conflictDiff.removed).toEqual([]);

    // 无关连线无差异、无变化段
    expect(diffs.find(d => d.type === 'line' && d.id === 'lfar')).toBeUndefined();
  });
});
