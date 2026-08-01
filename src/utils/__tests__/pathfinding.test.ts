import { describe, expect, it } from 'vitest';
import { findOrthogonalPath, RouterObstacle } from '@/utils/pathfinding';
import { AnchorPosition, RoutePoint } from '@/types';

function rect(id: string, x: number, y: number, width: number, height: number): RouterObstacle {
  return { id, x, y, width, height };
}

function isOrthogonal(points: RoutePoint[]): boolean {
  for (let i = 0; i + 1 < points.length; i++) {
    const dx = Math.abs(points[i + 1].x - points[i].x);
    const dy = Math.abs(points[i + 1].y - points[i].y);
    if (dx > 1e-6 && dy > 1e-6) return false;
  }
  return true;
}

function segmentCrossesRectInterior(a: RoutePoint, b: RoutePoint, r: RouterObstacle): boolean {
  // 轴对齐线段与矩形内部（严格）相交检测
  if (a.y === b.y) {
    const y = a.y;
    if (y <= r.y || y >= r.y + r.height) return false;
    const lo = Math.min(a.x, b.x);
    const hi = Math.max(a.x, b.x);
    return Math.max(lo, r.x) < Math.min(hi, r.x + r.width);
  }
  if (a.x === b.x) {
    const x = a.x;
    if (x <= r.x || x >= r.x + r.width) return false;
    const lo = Math.min(a.y, b.y);
    const hi = Math.max(a.y, b.y);
    return Math.max(lo, r.y) < Math.min(hi, r.y + r.height);
  }
  // 非轴对齐：采样
  for (let i = 0; i <= 50; i++) {
    const t = i / 50;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    if (x > r.x && x < r.x + r.width && y > r.y && y < r.y + r.height) return true;
  }
  return false;
}

function crossesAnyObstacle(points: RoutePoint[], obstacles: RouterObstacle[]): boolean {
  for (let i = 0; i + 1 < points.length; i++) {
    for (const o of obstacles) {
      if (segmentCrossesRectInterior(points[i], points[i + 1], o)) return true;
    }
  }
  return false;
}

function countBends(points: RoutePoint[]): number {
  let bends = 0;
  for (let i = 1; i + 1 < points.length; i++) {
    const d1x = Math.sign(points[i].x - points[i - 1].x);
    const d1y = Math.sign(points[i].y - points[i - 1].y);
    const d2x = Math.sign(points[i + 1].x - points[i].x);
    const d2y = Math.sign(points[i + 1].y - points[i].y);
    if (d1x !== d2x || d1y !== d2y) bends++;
  }
  return bends;
}

const DIR_VECTOR: Record<AnchorPosition, { dx: number; dy: number }> = {
  top: { dx: 0, dy: -1 },
  right: { dx: 1, dy: 0 },
  bottom: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 },
};

function departsAlongPort(points: RoutePoint[], dir: AnchorPosition): boolean {
  const a = points[0];
  const b = points[1];
  const v = DIR_VECTOR[dir];
  const dx = Math.sign(b.x - a.x);
  const dy = Math.sign(b.y - a.y);
  return dx === v.dx && dy === v.dy;
}

function arrivesAlongPort(points: RoutePoint[], dir: AnchorPosition): boolean {
  // 到达端口时沿线段方向朝端口内，即端口外法向的反方向
  const a = points[points.length - 2];
  const b = points[points.length - 1];
  const v = DIR_VECTOR[dir];
  const dx = Math.sign(b.x - a.x);
  const dy = Math.sign(b.y - a.y);
  return dx === -v.dx && dy === -v.dy;
}

describe('findOrthogonalPath 基础能力', () => {
  it('无障碍直连：路径正交、从端口方向出发、折点最少', () => {
    const result = findOrthogonalPath({
      start: { x: 100, y: 30 },
      startDir: 'right',
      end: { x: 300, y: 30 },
      endDir: 'left',
      obstacles: [],
    });
    expect(result.fallback).toBe(false);
    expect(isOrthogonal(result.points)).toBe(true);
    expect(result.points[0]).toEqual({ x: 100, y: 30 });
    expect(result.points[result.points.length - 1]).toEqual({ x: 300, y: 30 });
    expect(countBends(result.points)).toBeLessThanOrEqual(2);
    expect(departsAlongPort(result.points, 'right')).toBe(true);
    expect(arrivesAlongPort(result.points, 'left')).toBe(true);
  });

  it('单个障碍：绕行且不穿越障碍内部', () => {
    const obstacles = [rect('mid', 150, 0, 60, 80)];
    const result = findOrthogonalPath({
      start: { x: 100, y: 40 },
      startDir: 'right',
      end: { x: 260, y: 40 },
      endDir: 'left',
      obstacles,
    });
    expect(result.fallback).toBe(false);
    expect(isOrthogonal(result.points)).toBe(true);
    expect(crossesAnyObstacle(result.points, obstacles)).toBe(false);
  });

  it('相交障碍：并集被视为整体障碍绕行', () => {
    // 两个相互重叠的障碍挡住去路
    const obstacles = [
      rect('a', 150, 0, 80, 60),
      rect('b', 200, 40, 80, 60),
    ];
    const result = findOrthogonalPath({
      start: { x: 100, y: 50 },
      startDir: 'right',
      end: { x: 330, y: 50 },
      endDir: 'left',
      obstacles,
    });
    expect(result.fallback).toBe(false);
    expect(isOrthogonal(result.points)).toBe(true);
    expect(crossesAnyObstacle(result.points, obstacles)).toBe(false);
  });

  it('狭窄通道：路径从障碍间缝隙穿过', () => {
    // 两堵墙中间留下 30px 缝隙（y 100..130）
    const obstacles = [
      rect('top-wall', 100, -100, 40, 200),
      rect('bottom-wall', 100, 130, 40, 200),
    ];
    const result = findOrthogonalPath({
      start: { x: 50, y: 115 },
      startDir: 'right',
      end: { x: 200, y: 115 },
      endDir: 'left',
      obstacles,
      clearance: 5,
    });
    expect(result.fallback).toBe(false);
    expect(crossesAnyObstacle(result.points, obstacles)).toBe(false);
    // 路径必须在缝隙 y 范围内穿过 x 100..140 区段
    const passPoints = result.points.filter(p => p.x > 100 && p.x < 140);
    for (const p of passPoints) {
      expect(p.y).toBeGreaterThanOrEqual(100);
      expect(p.y).toBeLessThanOrEqual(130);
    }
  });

  it('确定性：相同输入多次调用产生完全一致的路径', () => {
    const obstacles = [
      rect('a', 150, 0, 80, 60),
      rect('b', 200, 40, 80, 60),
      rect('c', 100, 120, 200, 40),
    ];
    const request = {
      start: { x: 100, y: 50 },
      startDir: 'right' as const,
      end: { x: 380, y: 90 },
      endDir: 'left' as const,
      obstacles,
    };
    const r1 = findOrthogonalPath(request);
    const r2 = findOrthogonalPath(request);
    const r3 = findOrthogonalPath({ ...request, obstacles: [...obstacles].reverse() });
    expect(r1.points).toEqual(r2.points);
    expect(r1.fallback).toBe(r2.fallback);
    // 障碍数组顺序不影响结果
    expect(r1.points).toEqual(r3.points);
  });

  it('无可行路线：返回确定性的降级折线', () => {
    // 用四面墙把起点完全围住
    const obstacles = [
      rect('left-wall', 40, 40, 20, 120),
      rect('right-wall', 140, 40, 20, 120),
      rect('top-wall', 40, 40, 120, 20),
      rect('bottom-wall', 40, 140, 120, 20),
    ];
    const request = {
      start: { x: 100, y: 100 },
      startDir: 'right' as const,
      end: { x: 400, y: 100 },
      endDir: 'left' as const,
      obstacles,
    };
    const r1 = findOrthogonalPath(request);
    expect(r1.fallback).toBe(true);
    expect(isOrthogonal(r1.points)).toBe(true);
    expect(r1.points[0]).toEqual({ x: 100, y: 100 });
    expect(r1.points[r1.points.length - 1]).toEqual({ x: 400, y: 100 });
    const r2 = findOrthogonalPath(request);
    expect(r1.points).toEqual(r2.points);
  });

  it('自环：同一节点上的环路不穿越节点正文', () => {
    // 节点本体（已含安全间距）
    const nodeBox = rect('node', 0, 0, 100, 60);
    const result = findOrthogonalPath({
      start: { x: 100, y: 30 }, // right 锚点
      startDir: 'right',
      end: { x: 50, y: 0 }, // top 锚点
      endDir: 'top',
      obstacles: [nodeBox],
    });
    expect(result.fallback).toBe(false);
    expect(isOrthogonal(result.points)).toBe(true);
    expect(crossesAnyObstacle(result.points, [nodeBox])).toBe(false);
    expect(departsAlongPort(result.points, 'right')).toBe(true);
    expect(arrivesAlongPort(result.points, 'top')).toBe(true);
  });

  it('强制途经点：冲突折点被精确保留在路径中', () => {
    // 模拟分段路由：起点 -> 折点（障碍内），折点 -> 终点
    const waypoint = { x: 180, y: 40 }; // 位于障碍内部
    const obstacles = [rect('mid', 150, 0, 60, 80)];
    const seg1 = findOrthogonalPath({
      start: { x: 100, y: 40 },
      startDir: 'right',
      end: waypoint,
      endDir: 'free',
      obstacles,
      allowVertices: [waypoint],
    });
    const seg2 = findOrthogonalPath({
      start: waypoint,
      startDir: 'free',
      end: { x: 260, y: 40 },
      endDir: 'left',
      obstacles,
      allowVertices: [waypoint],
    });
    const full = [...seg1.points, ...seg2.points.slice(1)];
    const found = full.some(p => p.x === waypoint.x && p.y === waypoint.y);
    expect(found).toBe(true);
    expect(full[0]).toEqual({ x: 100, y: 40 });
    expect(full[full.length - 1]).toEqual({ x: 260, y: 40 });
  });
});
