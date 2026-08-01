import { describe, expect, it } from 'vitest';
import {
  buildRoutingContext,
  computeAffectedLineIds,
  computeLineRoute,
  getCollapsedGroupBox,
  resolveLineEndpoints,
  ROUTE_MARGIN,
} from '@/utils/routing';
import {
  crossesAnyRect,
  isOrthogonal,
  makeGroup,
  makeLine,
  makeNode,
  routeContainsPoint,
} from './helpers';

describe('computeLineRoute 图表级路由', () => {
  it('中间节点作为障碍：路径绕行且不穿过节点正文', () => {
    const nodes = [
      makeNode('a', 0, 100),
      makeNode('b', 400, 100),
      makeNode('mid', 200, 90, 140, 80),
    ];
    const line = makeLine('l1', 'a', 'b');
    const ctx = buildRoutingContext(nodes, [], [line]);
    const result = computeLineRoute(line, ctx);

    expect(result.routeFallback).toBe(false);
    expect(isOrthogonal(result.route)).toBe(true);
    expect(crossesAnyRect(result.route, [{ x: 200, y: 90, width: 140, height: 80 }])).toBe(false);
    // 起终点仍在锚点上
    expect(result.route[0]).toEqual({ x: 140, y: 130 });
    expect(result.route[result.route.length - 1]).toEqual({ x: 400, y: 130 });
  });

  it('展开分组外框作为障碍：外部连线绕开分组框', () => {
    const nodes = [
      makeNode('a', 0, 100),
      makeNode('b', 600, 100),
      makeNode('g1', 250, 120, 100, 60, 'grp'),
    ];
    const group = makeGroup('grp', ['g1'], { x: 220, y: 90, width: 160, height: 120 });
    const line = makeLine('l1', 'a', 'b');
    const ctx = buildRoutingContext(nodes, [group], [line]);
    const result = computeLineRoute(line, ctx);

    expect(crossesAnyRect(result.route, [{ x: 220, y: 90, width: 160, height: 120 }])).toBe(false);
  });

  it('分组内部连线不受本组外框限制', () => {
    const nodes = [
      makeNode('a', 100, 100, 100, 50, 'grp'),
      makeNode('b', 300, 100, 100, 50, 'grp'),
    ];
    const group = makeGroup('grp', ['a', 'b'], { x: 60, y: 60, width: 400, height: 160 });
    const line = makeLine('l1', 'a', 'b');
    const ctx = buildRoutingContext(nodes, [group], [line]);
    const result = computeLineRoute(line, ctx);
    expect(result.routeFallback).toBe(false);
    // 两节点间的直接区域位于分组框内部，路径应存在且正交
    expect(isOrthogonal(result.route)).toBe(true);
    expect(result.route.length).toBeGreaterThanOrEqual(2);
  });

  it('折叠分组：外部边汇聚到分组折叠框上的代理端口', () => {
    const nodes = [
      makeNode('inner', 250, 120, 100, 60, 'grp'),
      makeNode('out', 0, 100),
    ];
    const group = makeGroup('grp', ['inner'], {
      x: 220,
      y: 90,
      width: 160,
      height: 120,
      isCollapsed: true,
    });
    const line = makeLine('l1', 'out', 'inner');
    const ctx = buildRoutingContext(nodes, [group], [line]);
    const endpoints = resolveLineEndpoints(line, ctx);

    expect(endpoints.hidden).toBe(false);
    expect(endpoints.toProxy).toBeDefined();
    const box = getCollapsedGroupBox(group);
    // 代理端口在折叠框边界上
    const p = endpoints.to;
    const onBorder =
      (p.x === box.x || p.x === box.x + box.width || p.y === box.y || p.y === box.y + box.height) &&
      p.x >= box.x && p.x <= box.x + box.width &&
      p.y >= box.y && p.y <= box.y + box.height;
    expect(onBorder).toBe(true);

    const result = computeLineRoute(line, ctx);
    expect(result.route[result.route.length - 1]).toEqual(p);
    // 不穿过折叠框内部
    expect(crossesAnyRect(result.route.slice(0, -1), [box])).toBe(false);
  });

  it('折叠分组平行边：代理端口彼此分开且稳定', () => {
    const nodes = [
      makeNode('inner', 250, 120, 100, 60, 'grp'),
      makeNode('out', 0, 100),
    ];
    const group = makeGroup('grp', ['inner'], {
      x: 220,
      y: 90,
      width: 160,
      height: 120,
      isCollapsed: true,
    });
    const l1 = makeLine('l1', 'out', 'inner');
    const l2 = makeLine('l2', 'out', 'inner', 'bottom', 'top');
    const ctx = buildRoutingContext(nodes, [group], [l1, l2]);
    const e1 = resolveLineEndpoints(l1, ctx);
    const e2 = resolveLineEndpoints(l2, ctx);
    expect(e1.to).not.toEqual(e2.to);

    // 稳定性：重算一次结果一致
    const ctx2 = buildRoutingContext(nodes, [group], [l1, l2]);
    expect(resolveLineEndpoints(l1, ctx2).to).toEqual(e1.to);
    expect(resolveLineEndpoints(l2, ctx2).to).toEqual(e2.to);
  });

  it('嵌套分组：外层折叠时代理到最外层分组框', () => {
    const nodes = [
      makeNode('inner', 250, 120, 100, 60, 'grpInner'),
      makeNode('out', 0, 100),
    ];
    const inner = makeGroup('grpInner', ['inner'], {
      x: 220,
      y: 90,
      width: 160,
      height: 120,
      parentGroupId: 'grpOuter',
      isCollapsed: true,
    });
    const outer = makeGroup('grpOuter', [], {
      x: 200,
      y: 70,
      width: 300,
      height: 200,
      isCollapsed: true,
    });
    const line = makeLine('l1', 'out', 'inner');
    const ctx = buildRoutingContext(nodes, [inner, outer], [line]);
    const endpoints = resolveLineEndpoints(line, ctx);
    expect(endpoints.toProxy?.groupId).toBe('grpOuter');
  });

  it('同组两端点的连线在折叠时隐藏', () => {
    const nodes = [
      makeNode('a', 250, 100, 100, 50, 'grp'),
      makeNode('b', 250, 200, 100, 50, 'grp'),
    ];
    const group = makeGroup('grp', ['a', 'b'], {
      x: 220,
      y: 70,
      width: 200,
      height: 240,
      isCollapsed: true,
    });
    const line = makeLine('l1', 'a', 'b');
    const ctx = buildRoutingContext(nodes, [group], [line]);
    expect(ctx.hiddenLineIds.has('l1')).toBe(true);
    expect(computeLineRoute(line, ctx).hidden).toBe(true);
  });

  it('平行边：同锚点双线路径不同但端点一致', () => {
    const nodes = [makeNode('a', 0, 100), makeNode('b', 500, 100)];
    const l1 = makeLine('l1', 'a', 'b');
    const l2 = makeLine('l2', 'a', 'b');
    const ctx = buildRoutingContext(nodes, [], [l1, l2]);
    const r1 = computeLineRoute(l1, ctx);
    const r2 = computeLineRoute(l2, ctx);
    expect(r1.route).not.toEqual(r2.route);
    // 两条线都从真实锚点出发并到达真实锚点
    expect(r1.route[0]).toEqual(r2.route[0]);
    expect(r1.route[r1.route.length - 1]).toEqual(r2.route[r2.route.length - 1]);
  });

  it('自环：同一节点的连线不穿越节点正文', () => {
    const nodes = [makeNode('a', 100, 100)];
    const line = makeLine('l1', 'a', 'a', 'right', 'top');
    const ctx = buildRoutingContext(nodes, [], [line]);
    const result = computeLineRoute(line, ctx);
    expect(result.routeFallback).toBe(false);
    expect(isOrthogonal(result.route)).toBe(true);
    expect(
      crossesAnyRect(result.route, [{ x: 100, y: 100, width: 140, height: 60 }])
    ).toBe(false);
  });

  it('固定折点冲突：折点进入障碍区被标记且保留原位', () => {
    const nodes = [
      makeNode('a', 0, 100),
      makeNode('b', 500, 100),
      makeNode('block', 250, 110),
    ];
    const line = makeLine('l1', 'a', 'b', 'right', 'left', {
      waypoints: [{ x: 300, y: 130, fixed: true }], // 位于 block 内部
    });
    const ctx = buildRoutingContext(nodes, [], [line]);
    const result = computeLineRoute(line, ctx);
    expect(result.conflicts.length).toBe(1);
    expect(result.conflicts[0]).toMatchObject({ index: 0, x: 300, y: 130, reason: 'inside-obstacle' });
    expect(routeContainsPoint(result.route, { x: 300, y: 130 })).toBe(true);
  });

  it('标签作为障碍：其他连线标签区域被绕开', () => {
    const nodes = [
      makeNode('a', 0, 100),
      makeNode('b', 600, 100),
      makeNode('c', 0, 400),
      makeNode('d', 600, 400),
    ];
    // l2 标签位于 l1 的直线路径中央
    const l2 = makeLine('l2', 'c', 'd', 'right', 'left', {
      label: '占位标签',
      route: [
        { x: 140, y: 300 },
        { x: 300, y: 300 },
        { x: 600, y: 300 },
      ],
    });
    const l1 = makeLine('l1', 'a', 'b', 'right', 'left');
    const ctx = buildRoutingContext(nodes, [], [l1, l2]);
    const result = computeLineRoute(l1, ctx);
    // 标签矩形：中心 (370,300)，宽 max(60, 4*8+16)=60，高 24，外扩 4
    const labelRect = { x: 370 - 30 - 4, y: 300 - 12 - 4, width: 68, height: 32 };
    expect(crossesAnyRect(result.route, [labelRect])).toBe(false);
  });
});

describe('computeAffectedLineIds 增量判定', () => {
  it('仅路径穿过变化区域或关联节点的连线受影响', () => {
    const nodes = [makeNode('a', 0, 0), makeNode('b', 1000, 0), makeNode('c', 0, 600), makeNode('d', 1000, 600)];
    const near = makeLine('near', 'a', 'b', 'right', 'left', {
      route: [
        { x: 140, y: 30 },
        { x: 500, y: 30 },
        { x: 1000, y: 30 },
      ],
    });
    const far = makeLine('far', 'c', 'd', 'right', 'left', {
      route: [
        { x: 140, y: 630 },
        { x: 500, y: 630 },
        { x: 1000, y: 630 },
      ],
    });
    // 在 near 路径附近移动一个节点（外扩安全间距后覆盖 y=30 的路径）
    const changed = [{ x: 480, y: 50, width: 140, height: 60 }];
    const affected = computeAffectedLineIds([near, far], changed, new Set(['moved-node']));
    expect(affected).toContain('near');
    expect(affected).not.toContain('far');
  });

  it('端点关联的连线始终受影响', () => {
    const line = makeLine('l1', 'a', 'b', 'right', 'left', {
      route: [
        { x: 0, y: 0 },
        { x: 100, y: 100 },
      ],
    });
    const affected = computeAffectedLineIds([line], [], new Set(['a']));
    expect(affected).toEqual(['l1']);
  });

  it('缺失路由的连线被纳入重算', () => {
    const line = makeLine('l1', 'a', 'b');
    const affected = computeAffectedLineIds([line], [], new Set());
    expect(affected).toEqual(['l1']);
  });
});

describe('路由确定性', () => {
  it('相同输入两次计算结果完全一致', () => {
    const nodes = [
      makeNode('a', 0, 100),
      makeNode('b', 500, 100),
      makeNode('c', 250, 300),
      makeNode('block', 250, 110),
    ];
    const lines = [
      makeLine('l1', 'a', 'b'),
      makeLine('l2', 'a', 'c', 'bottom', 'left'),
      makeLine('l3', 'c', 'b', 'top', 'bottom'),
    ];
    const ctx1 = buildRoutingContext(nodes, [], lines);
    const ctx2 = buildRoutingContext(nodes, [], lines);
    for (const line of lines) {
      const r1 = computeLineRoute(line, ctx1);
      const r2 = computeLineRoute(line, ctx2);
      expect(r1.route).toEqual(r2.route);
      expect(r1.conflicts).toEqual(r2.conflicts);
    }
  });
});
