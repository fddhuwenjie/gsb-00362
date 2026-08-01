import { FlowLine, FlowNode, NodeGroup, RoutePoint } from '@/types';
import { Rect } from '@/utils/routing';

let counter = 0;

export function makeNode(
  id: string,
  x: number,
  y: number,
  width = 140,
  height = 60,
  groupId?: string
): FlowNode {
  return {
    id,
    type: 'rectangle',
    x,
    y,
    width,
    height,
    text: `节点${id}`,
    fontSize: 14,
    bgColor: '#ffffff',
    borderColor: '#1e40af',
    borderWidth: 2,
    groupId,
  };
}

export function makeLine(
  id: string,
  fromNodeId: string,
  toNodeId: string,
  fromAnchor: FlowLine['fromAnchor'] = 'right',
  toAnchor: FlowLine['toAnchor'] = 'left',
  extra?: Partial<FlowLine>
): FlowLine {
  return {
    id,
    fromNodeId,
    fromAnchor,
    toNodeId,
    toAnchor,
    type: 'polyline',
    arrowStart: 'none',
    arrowEnd: 'solid',
    label: '',
    color: '#1e40af',
    width: 2,
    ...extra,
  };
}

export function makeGroup(
  id: string,
  nodeIds: string[],
  box: Rect & Partial<NodeGroup>,
  extra?: Partial<NodeGroup>
): NodeGroup {
  const { x, y, width, height, ...rest } = box;
  return {
    id,
    name: `分组${id}`,
    nodeIds,
    isCollapsed: false,
    color: '#3b82f6',
    x,
    y,
    width,
    height,
    ...rest,
    ...extra,
  };
}

export function resetIdCounter() {
  counter = 0;
}

export function nextId(prefix: string): string {
  return `${prefix}-${counter++}`;
}

export function isOrthogonal(points: RoutePoint[]): boolean {
  for (let i = 0; i + 1 < points.length; i++) {
    const dx = Math.abs(points[i + 1].x - points[i].x);
    const dy = Math.abs(points[i + 1].y - points[i].y);
    if (dx > 1e-6 && dy > 1e-6) return false;
  }
  return true;
}

export function segmentCrossesRectInterior(a: RoutePoint, b: RoutePoint, r: Rect): boolean {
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
  for (let i = 0; i <= 60; i++) {
    const t = i / 60;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    if (x > r.x && x < r.x + r.width && y > r.y && y < r.y + r.height) return true;
  }
  return false;
}

/** 路径是否穿过任一矩形内部（节点正文不允许穿越） */
export function crossesAnyRect(points: RoutePoint[], rects: Rect[]): boolean {
  for (let i = 0; i + 1 < points.length; i++) {
    for (const r of rects) {
      if (segmentCrossesRectInterior(points[i], points[i + 1], r)) return true;
    }
  }
  return false;
}

export function routeContainsPoint(route: RoutePoint[], p: RoutePoint): boolean {
  return route.some(q => Math.abs(q.x - p.x) < 1e-6 && Math.abs(q.y - p.y) < 1e-6);
}
