import { describe, expect, it } from 'vitest';
import { Diagram, FlowLine } from '@/types';
import { normalizeDiagram, serializeDiagram } from '@/utils/export';
import { buildRoutingContext, computeLineRoute } from '@/utils/routing';
import { makeGroup, makeLine, makeNode } from './helpers';

function withRoutes(lines: FlowLine[], diagram: { nodes: Diagram['nodes']; groups: Diagram['groups'] }): FlowLine[] {
  const ctx = buildRoutingContext(diagram.nodes, diagram.groups, lines);
  return lines.map(line => {
    if (line.type !== 'polyline') return line;
    const computed = computeLineRoute(line, ctx);
    return {
      ...line,
      route: computed.route,
      conflicts: computed.conflicts,
      routeFallback: computed.routeFallback || undefined,
    };
  });
}

/** 复杂图 A：嵌套分组 + 折叠分组代理 + 固定折点冲突 + 平行边 + 标签 */
export function buildComplexDiagramA(): Diagram {
  const nodes = [
    makeNode('a-start', 40, 60),
    makeNode('a-proc1', 300, 60),
    makeNode('a-proc2', 300, 220, 140, 60, 'a-grp-inner'),
    makeNode('a-proc3', 520, 220, 140, 60, 'a-grp-inner'),
    makeNode('a-decide', 560, 60, 120, 80),
    makeNode('a-end', 820, 140),
    makeNode('a-ext1', 300, 420, 140, 60, 'a-grp-outer'),
    makeNode('a-ext2', 560, 420, 140, 60, 'a-grp-outer'),
  ];
  const groups = [
    makeGroup('a-grp-inner', ['a-proc2', 'a-proc3'], {
      x: 270,
      y: 190,
      width: 420,
      height: 120,
      parentGroupId: 'a-grp-outer',
      isCollapsed: true,
    }),
    makeGroup('a-grp-outer', ['a-ext1', 'a-ext2'], {
      x: 240,
      y: 160,
      width: 520,
      height: 360,
    }),
  ];
  const rawLines = [
    makeLine('a-l1', 'a-start', 'a-proc1', 'right', 'left', { label: '开始' }),
    makeLine('a-l2', 'a-proc1', 'a-decide', 'right', 'left'),
    makeLine('a-l3', 'a-decide', 'a-end', 'right', 'top', { label: '通过' }),
    // 进入折叠内层分组的外部边（代理端口）
    makeLine('a-l4', 'a-start', 'a-proc2', 'bottom', 'left'),
    makeLine('a-l5', 'a-proc3', 'a-end', 'right', 'left'),
    // 平行边
    makeLine('a-l6', 'a-ext1', 'a-ext2', 'right', 'left'),
    makeLine('a-l7', 'a-ext1', 'a-ext2', 'right', 'left'),
    // 带固定折点的连线（折点在 decide 节点内 -> 冲突）
    makeLine('a-l8', 'a-proc1', 'a-end', 'top', 'top', {
      waypoints: [
        { x: 600, y: 90, fixed: true },
        { x: 880, y: 80, fixed: true },
      ],
    }),
  ];
  const lines = withRoutes(rawLines, { nodes, groups });

  return {
    id: 'diagram-a',
    title: '复杂图A',
    mode: 'flowchart',
    nodes,
    lines,
    groups,
    comments: [],
    versions: [],
    createdAt: 1700000000000,
    updatedAt: 1700000001000,
  };
}

/** 复杂图 B：自环 + 三平行边 + 折叠分组 + 嵌套隐藏 + 多障碍狭窄通道 */
export function buildComplexDiagramB(): Diagram {
  const nodes = [
    makeNode('b-n1', 0, 200),
    makeNode('b-n2', 240, 40),
    makeNode('b-n3', 240, 360),
    makeNode('b-n4', 480, 200),
    makeNode('b-n5', 720, 200, 140, 60, 'b-grp'),
    makeNode('b-n6', 720, 320, 140, 60, 'b-grp'),
    makeNode('b-n7', 960, 200),
    makeNode('b-wall1', 380, 0, 40, 170),
    makeNode('b-wall2', 380, 230, 40, 170),
  ];
  const groups = [
    makeGroup('b-grp', ['b-n5', 'b-n6'], {
      x: 690,
      y: 170,
      width: 200,
      height: 240,
      isCollapsed: true,
    }),
  ];
  const rawLines = [
    makeLine('b-l1', 'b-n1', 'b-n2', 'right', 'left'),
    makeLine('b-l2', 'b-n1', 'b-n3', 'right', 'left'),
    makeLine('b-l3', 'b-n2', 'b-n4', 'right', 'left', { label: '上路' }),
    makeLine('b-l4', 'b-n3', 'b-n4', 'right', 'left', { label: '下路' }),
    // 自环
    makeLine('b-l5', 'b-n4', 'b-n4', 'bottom', 'left'),
    // 三条平行边进入折叠分组（代理端口展开）
    makeLine('b-l6', 'b-n4', 'b-n5', 'right', 'left'),
    makeLine('b-l7', 'b-n4', 'b-n5', 'right', 'left', { label: '并行' }),
    makeLine('b-l8', 'b-n4', 'b-n6', 'right', 'left'),
    // 折叠分组连出
    makeLine('b-l9', 'b-n5', 'b-n7', 'right', 'left'),
    // 穿过狭窄通道（两堵墙之间）
    makeLine('b-l10', 'b-n2', 'b-n7', 'top', 'top'),
  ];
  const lines = withRoutes(rawLines, { nodes, groups });

  return {
    id: 'diagram-b',
    title: '复杂图B',
    mode: 'flowchart',
    nodes,
    lines,
    groups,
    comments: [],
    versions: [],
    createdAt: 1700000100000,
    updatedAt: 1700000101000,
  };
}

describe('导出字节级一致性', () => {
  it('复杂图 A：两次独立构建的导出结果字节一致', () => {
    const d1 = buildComplexDiagramA();
    const d2 = buildComplexDiagramA();
    const s1 = serializeDiagram(d1);
    const s2 = serializeDiagram(d2);
    expect(s1).toBe(s2);
    expect(Buffer.byteLength(s1, 'utf8')).toBe(Buffer.byteLength(s2, 'utf8'));
  });

  it('复杂图 B：两次独立构建的导出结果字节一致', () => {
    const d1 = buildComplexDiagramB();
    const d2 = buildComplexDiagramB();
    expect(serializeDiagram(d1)).toBe(serializeDiagram(d2));
  });

  it('两组图重复序列化同一对象结果稳定', () => {
    const a = buildComplexDiagramA();
    const b = buildComplexDiagramB();
    expect(serializeDiagram(a)).toBe(serializeDiagram(a));
    expect(serializeDiagram(b)).toBe(serializeDiagram(b));
  });

  it('JSON 导出再导入：路径、端口、固定折点、冲突状态一致', () => {
    for (const build of [buildComplexDiagramA, buildComplexDiagramB]) {
      const original = build();
      const exported = serializeDiagram(original);
      const imported = normalizeDiagram(JSON.parse(exported));
      const reexported = serializeDiagram(imported);
      expect(reexported).toBe(exported);

      for (const line of imported.lines) {
        const src = original.lines.find(l => l.id === line.id)!;
        expect(line.route).toEqual(src.route);
        expect(line.waypoints).toEqual(src.waypoints);
        expect(line.conflicts).toEqual(src.conflicts);
        expect(line.fromAnchor).toBe(src.fromAnchor);
        expect(line.toAnchor).toBe(src.toAnchor);
        expect(line.routeFallback).toEqual(src.routeFallback);
      }
    }
  });

  it('对象键顺序不同但内容相同 -> 导出字节一致（规范化）', () => {
    const a = buildComplexDiagramA();
    // 打乱节点对象内部键顺序
    const shuffled = {
      ...a,
      nodes: a.nodes.map(n =>
        Object.fromEntries(Object.entries(n).reverse())
      ) as Diagram['nodes'],
    };
    expect(serializeDiagram(shuffled)).toBe(serializeDiagram(a));
  });
});
