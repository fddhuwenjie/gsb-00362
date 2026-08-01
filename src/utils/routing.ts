import {
  FlowNode,
  FlowLine,
  NodeGroup,
  AnchorPosition,
  Waypoint,
  RoutingConflict,
  Diagram,
  DiagnosticObstacle,
  DiagnosticSegmentScore,
  DiagnosticFixedWaypoint,
} from '@/types';

export type Direction = 'right' | 'left' | 'up' | 'down';

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface Obstacle extends Rect {
  id: string;
  kind: 'node' | 'group' | 'label';
}

export interface RouteRequest {
  start: Point;
  startDir: Direction;
  end: Point;
  endDir: Direction | null;
  obstacles: Obstacle[];
  fixedPoints?: Point[];
  forbidStartDir?: Direction;
}

export interface SearchStats {
  bends: number;
  length: number;
  f: number;
  iterations: number;
  statesExplored: number;
}

export interface SegmentRoute {
  points: Point[];
  found: boolean;
  stats: SearchStats;
}

export interface RouteDiagnosticsData {
  fromEndpoint: {
    nodeId: string;
    anchor: AnchorPosition;
    point: Point;
    direction: Direction;
    viaProxy: boolean;
    proxyGroupId: string | null;
  };
  toEndpoint: {
    nodeId: string;
    anchor: AnchorPosition;
    point: Point;
    direction: Direction;
    viaProxy: boolean;
    proxyGroupId: string | null;
  };
  obstacles: DiagnosticObstacle[];
  fixedWaypoints: DiagnosticFixedWaypoint[];
  segments: DiagnosticSegmentScore[];
  degraded: boolean;
  degradationReason: string | null;
  parallelLane: number;
  parallelTotal: number;
  selfLoop: boolean;
  hidden: boolean;
  totalBends: number;
  totalLength: number;
  totalIterations: number;
  totalStatesExplored: number;
}

export interface LineRoute {
  points: Point[];
  waypoints: Waypoint[];
  conflicts: RoutingConflict[];
  degraded: boolean;
  hidden: boolean;
  labelPosition: Point;
  diagnostics: RouteDiagnosticsData;
}

const NODE_PAD = 12;
const GROUP_PAD = 8;
const LABEL_PAD = 4;
const PARALLEL_SPACING = 14;
const COLLAPSED_GROUP_HEIGHT = 38;
const SELF_LOOP_OFFSET = 40;
const BEND_PENALTY = 1_000_000;
const MAX_ITERATIONS = 200_000;

const DIR_VEC: Record<Direction, Point> = {
  right: { x: 1, y: 0 },
  left: { x: -1, y: 0 },
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
};

const DIR_ORDER: Direction[] = ['right', 'left', 'up', 'down'];

function opposite(dir: Direction): Direction {
  switch (dir) {
    case 'right':
      return 'left';
    case 'left':
      return 'right';
    case 'up':
      return 'down';
    case 'down':
      return 'up';
  }
}

function perpCCW(dir: Direction): Direction {
  switch (dir) {
    case 'right':
      return 'up';
    case 'up':
      return 'left';
    case 'left':
      return 'down';
    case 'down':
      return 'right';
  }
}

function perpCW(dir: Direction): Direction {
  return opposite(perpCCW(dir));
}

export function startDirFromAnchor(anchor: AnchorPosition): Direction {
  switch (anchor) {
    case 'top':
      return 'up';
    case 'right':
      return 'right';
    case 'bottom':
      return 'down';
    case 'left':
      return 'left';
  }
}

export function endDirFromAnchor(anchor: AnchorPosition): Direction {
  switch (anchor) {
    case 'top':
      return 'down';
    case 'right':
      return 'left';
    case 'bottom':
      return 'up';
    case 'left':
      return 'right';
  }
}

export function getAnchorPoint(node: FlowNode, anchor: AnchorPosition): Point {
  const cx = node.x + node.width / 2;
  const cy = node.y + node.height / 2;
  switch (anchor) {
    case 'top':
      return { x: cx, y: node.y };
    case 'right':
      return { x: node.x + node.width, y: cy };
    case 'bottom':
      return { x: cx, y: node.y + node.height };
    case 'left':
      return { x: node.x, y: cy };
  }
}

function expandRect(left: number, top: number, right: number, bottom: number, pad: number): Rect {
  return {
    left: left - pad,
    right: right + pad,
    top: top - pad,
    bottom: bottom + pad,
  };
}

function pointInRectStrict(p: Point, r: Rect): boolean {
  return p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom;
}

function hSegmentBlocked(x1: number, x2: number, y: number, obstacles: Obstacle[]): boolean {
  const lo = Math.min(x1, x2);
  const hi = Math.max(x1, x2);
  for (const o of obstacles) {
    if (y > o.top && y < o.bottom && lo < o.right && hi > o.left) {
      return true;
    }
  }
  return false;
}

function vSegmentBlocked(x: number, y1: number, y2: number, obstacles: Obstacle[]): boolean {
  const lo = Math.min(y1, y2);
  const hi = Math.max(y1, y2);
  for (const o of obstacles) {
    if (x > o.left && x < o.right && lo < o.bottom && hi > o.top) {
      return true;
    }
  }
  return false;
}

function pointBlocked(p: Point, obstacles: Obstacle[]): boolean {
  for (const o of obstacles) {
    if (pointInRectStrict(p, o)) return true;
  }
  return false;
}

function rectsIntersect(a: Rect, b: Rect): boolean {
  return !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom);
}

function manhattan(a: Point, b: Point): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

class MinHeap<T> {
  private data: T[] = [];
  constructor(private cmp: (a: T, b: T) => number) {}

  get size(): number {
    return this.data.length;
  }

  push(item: T): void {
    this.data.push(item);
    this.bubbleUp(this.data.length - 1);
  }

  pop(): T | undefined {
    if (this.data.length === 0) return undefined;
    const top = this.data[0];
    const last = this.data.pop()!;
    if (this.data.length > 0) {
      this.data[0] = last;
      this.bubbleDown(0);
    }
    return top;
  }

  private bubbleUp(i: number): void {
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.cmp(this.data[i], this.data[parent]) >= 0) break;
      [this.data[i], this.data[parent]] = [this.data[parent], this.data[i]];
      i = parent;
    }
  }

  private bubbleDown(i: number): void {
    const n = this.data.length;
    while (true) {
      const l = 2 * i + 1;
      const r = 2 * i + 2;
      let best = i;
      if (l < n && this.cmp(this.data[l], this.data[best]) < 0) best = l;
      if (r < n && this.cmp(this.data[r], this.data[best]) < 0) best = r;
      if (best === i) break;
      [this.data[i], this.data[best]] = [this.data[best], this.data[i]];
      i = best;
    }
  }
}

interface SearchState {
  xi: number;
  yi: number;
  dir: Direction;
  bends: number;
  length: number;
  f: number;
  parent: SearchState | null;
}

export function manhattanRoute(req: RouteRequest): SegmentRoute {
  const { start, startDir, end, endDir, obstacles, forbidStartDir } = req;

  if (Math.abs(start.x - end.x) < 1e-9 && Math.abs(start.y - end.y) < 1e-9) {
    return {
      points: [{ ...start }],
      found: true,
      stats: { bends: 0, length: 0, f: 0, iterations: 0, statesExplored: 0 },
    };
  }

  const xsSet = new Set<number>([start.x, end.x]);
  const ysSet = new Set<number>([start.y, end.y]);

  const margin = 200;
  let searchRect: Rect = {
    left: Math.min(start.x, end.x) - margin,
    right: Math.max(start.x, end.x) + margin,
    top: Math.min(start.y, end.y) - margin,
    bottom: Math.max(start.y, end.y) + margin,
  };

  const relevantObstacles: Obstacle[] = [];
  for (const o of obstacles) {
    if (!rectsIntersect(o, expandRect(searchRect.left, searchRect.top, searchRect.right, searchRect.bottom, margin))) {
      continue;
    }
    relevantObstacles.push(o);
    xsSet.add(o.left);
    xsSet.add(o.right);
    ysSet.add(o.top);
    ysSet.add(o.bottom);
    searchRect = {
      left: Math.min(searchRect.left, o.left),
      right: Math.max(searchRect.right, o.right),
      top: Math.min(searchRect.top, o.top),
      bottom: Math.max(searchRect.bottom, o.bottom),
    };
  }

  const GRID_STEP = 20;
  const gx0 = Math.floor(searchRect.left / GRID_STEP) * GRID_STEP;
  for (let x = gx0; x <= searchRect.right; x += GRID_STEP) xsSet.add(x);
  const gy0 = Math.floor(searchRect.top / GRID_STEP) * GRID_STEP;
  for (let y = gy0; y <= searchRect.bottom; y += GRID_STEP) ysSet.add(y);

  const xs = Array.from(xsSet).sort((a, b) => a - b);
  const ys = Array.from(ysSet).sort((a, b) => a - b);
  const xIndex = new Map<number, number>();
  const yIndex = new Map<number, number>();
  xs.forEach((v, i) => xIndex.set(v, i));
  ys.forEach((v, i) => yIndex.set(v, i));

  const startXi = xIndex.get(start.x)!;
  const startYi = yIndex.get(start.y)!;
  const endXi = xIndex.get(end.x)!;
  const endYi = yIndex.get(end.y)!;

  const best = new Map<string, { bends: number; length: number }>();
  const keyOf = (xi: number, yi: number, dir: Direction) => `${xi},${yi},${dir}`;

  const heuristic = (xi: number, yi: number) => Math.abs(xs[xi] - end.x) + Math.abs(ys[yi] - end.y);

  const initialDirs: Direction[] = startDir
    ? [startDir]
    : DIR_ORDER.filter((d) => d !== forbidStartDir);

  const heap = new MinHeap<SearchState>((a, b) => {
    if (a.f !== b.f) return a.f - b.f;
    if (a.bends !== b.bends) return a.bends - b.bends;
    if (a.length !== b.length) return a.length - b.length;
    if (a.xi !== b.xi) return a.xi - b.xi;
    if (a.yi !== b.yi) return a.yi - b.yi;
    return DIR_ORDER.indexOf(a.dir) - DIR_ORDER.indexOf(b.dir);
  });

  for (const dir of initialDirs) {
    const h = heuristic(startXi, startYi);
    heap.push({
      xi: startXi,
      yi: startYi,
      dir,
      bends: 0,
      length: 0,
      f: h,
      parent: null,
    });
  }

  let iterations = 0;
  let goal: SearchState | null = null;

  while (heap.size > 0 && iterations < MAX_ITERATIONS) {
    iterations++;
    const cur = heap.pop()!;
    const k = keyOf(cur.xi, cur.yi, cur.dir);
    const prev = best.get(k);
    if (prev && (prev.bends < cur.bends || (prev.bends === cur.bends && prev.length <= cur.length))) {
      continue;
    }
    best.set(k, { bends: cur.bends, length: cur.length });

    const atEnd = cur.xi === endXi && cur.yi === endYi;
    if (atEnd && (endDir === null || cur.dir === endDir)) {
      goal = cur;
      break;
    }

    const isStart = cur.xi === startXi && cur.yi === startYi;

    const straightDir = cur.dir;
    const move = (dir: Direction, bend: boolean): void => {
      let nxi = cur.xi;
      let nyi = cur.yi;
      if (dir === 'right') nxi++;
      else if (dir === 'left') nxi--;
      else if (dir === 'down') nyi++;
      else nyi--;

      if (nxi < 0 || nxi >= xs.length || nyi < 0 || nyi >= ys.length) return;

      const fromX = xs[cur.xi];
      const fromY = ys[cur.yi];
      const toX = xs[nxi];
      const toY = ys[nyi];

      const blocked =
        dir === 'left' || dir === 'right'
          ? hSegmentBlocked(fromX, toX, fromY, relevantObstacles)
          : vSegmentBlocked(fromX, fromY, toY, relevantObstacles);
      if (blocked) return;

      const targetPoint = { x: toX, y: toY };
      const isEndPoint = nxi === endXi && nyi === endYi;
      if (!isEndPoint && pointBlocked(targetPoint, relevantObstacles)) return;
      if (nxi === startXi && nyi === startYi && !isStart) return;

      const stepLen = manhattan({ x: fromX, y: fromY }, targetPoint);
      const newBends = cur.bends + (bend ? 1 : 0);
      const newLength = cur.length + stepLen;
      const nk = keyOf(nxi, nyi, dir);
      const existing = best.get(nk);
      if (
        existing &&
        (existing.bends < newBends ||
          (existing.bends === newBends && existing.length <= newLength))
      ) {
        return;
      }
      const h = Math.abs(toX - end.x) + Math.abs(toY - end.y);
      heap.push({
        xi: nxi,
        yi: nyi,
        dir,
        bends: newBends,
        length: newLength,
        f: newBends * BEND_PENALTY + newLength + h,
        parent: cur,
      });
    };

    move(straightDir, false);

    if (!isStart || startDir === null) {
      const p1 = perpCCW(cur.dir);
      const p2 = perpCW(cur.dir);
      move(p1, true);
      move(p2, true);
    }
  }

  if (!goal) {
    return {
      points: [],
      found: false,
      stats: { bends: 0, length: 0, f: 0, iterations, statesExplored: best.size },
    };
  }

  const reversed: Point[] = [];
  let node: SearchState | null = goal;
  while (node) {
    reversed.push({ x: xs[node.xi], y: ys[node.yi] });
    node = node.parent;
  }
  reversed.reverse();

  return {
    points: simplifyOrthogonal(reversed),
    found: true,
    stats: {
      bends: goal.bends,
      length: goal.length,
      f: goal.f,
      iterations,
      statesExplored: best.size,
    },
  };
}

export function fallbackPath(
  start: Point,
  startDir: Direction,
  end: Point,
  endDir: Direction
): Point[] {
  const OUT = 20;
  const sv = DIR_VEC[startDir];
  const ev = DIR_VEC[endDir];
  const p1 = { x: start.x + sv.x * OUT, y: start.y + sv.y * OUT };
  const p2 = { x: end.x - ev.x * OUT, y: end.y - ev.y * OUT };

  const startHorizontal = startDir === 'left' || startDir === 'right';
  const endHorizontal = endDir === 'left' || endDir === 'right';

  const points: Point[] = [{ ...start }, { ...p1 }];

  if (startHorizontal && endHorizontal) {
    const midX = (p1.x + p2.x) / 2;
    points.push({ x: midX, y: p1.y });
    points.push({ x: midX, y: p2.y });
  } else if (!startHorizontal && !endHorizontal) {
    const midY = (p1.y + p2.y) / 2;
    points.push({ x: p1.x, y: midY });
    points.push({ x: p2.x, y: midY });
  } else if (startHorizontal && !endHorizontal) {
    points.push({ x: p2.x, y: p1.y });
  } else {
    points.push({ x: p1.x, y: p2.y });
  }

  points.push({ ...p2 });
  points.push({ ...end });
  return simplifyOrthogonal(points);
}

export function simplifyOrthogonal(points: Point[], keep: Set<number> = new Set()): Point[] {
  if (points.length <= 2) return points.map((p) => ({ ...p }));
  const result: Point[] = [{ ...points[0] }];
  for (let i = 1; i < points.length - 1; i++) {
    if (keep.has(i)) {
      result.push({ ...points[i] });
      continue;
    }
    const prev = points[i - 1];
    const cur = points[i];
    const next = points[i + 1];
    const dirBefore = directionOf(prev, cur);
    const dirAfter = directionOf(cur, next);
    if (dirBefore !== dirAfter) {
      result.push({ ...cur });
    }
  }
  result.push({ ...points[points.length - 1] });
  return result;
}

function directionOf(a: Point, b: Point): Direction | null {
  if (Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9) return null;
  if (Math.abs(a.x - b.x) >= Math.abs(a.y - b.y)) {
    return b.x > a.x ? 'right' : 'left';
  }
  return b.y > a.y ? 'down' : 'up';
}

export function isOrthogonalPath(points: Point[]): boolean {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (Math.abs(a.x - b.x) > 1e-9 && Math.abs(a.y - b.y) > 1e-9) return false;
  }
  return true;
}

export function pathIntersectsObstacle(points: Point[], obstacles: Obstacle[]): boolean {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (Math.abs(a.x - b.x) < 1e-9) {
      if (vSegmentBlocked(a.x, a.y, b.y, obstacles)) return true;
    } else {
      if (hSegmentBlocked(a.x, b.x, a.y, obstacles)) return true;
    }
  }
  return false;
}

export function pointInAnyObstacle(p: Point, obstacles: Obstacle[]): Obstacle | null {
  for (const o of obstacles) {
    if (pointInRectStrict(p, o)) return o;
  }
  return null;
}

export function getLabelPosition(points: Point[]): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return { ...points[0] };
  const segments: { len: number; a: Point; b: Point }[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const len = manhattan(points[i - 1], points[i]);
    segments.push({ len, a: points[i - 1], b: points[i] });
    total += len;
  }
  if (total === 0) return { ...points[0] };
  let target = total / 2;
  for (const seg of segments) {
    if (target <= seg.len) {
      const t = seg.len === 0 ? 0 : target / seg.len;
      return {
        x: seg.a.x + (seg.b.x - seg.a.x) * t,
        y: seg.a.y + (seg.b.y - seg.a.y) * t,
      };
    }
    target -= seg.len;
  }
  return { ...points[points.length - 1] };
}

function labelRect(labelPos: Point, id: string): Obstacle {
  const w = 60;
  const h = 20;
  return {
    id: `label:${id}`,
    kind: 'label',
    left: labelPos.x - w / 2,
    right: labelPos.x + w / 2,
    top: labelPos.y - h / 2,
    bottom: labelPos.y + h / 2,
  };
}

export function buildObstacles(
  nodes: FlowNode[],
  groups: NodeGroup[],
  excludeNodeIds: Set<string>,
  excludeGroupIds: Set<string>,
  labelObstacles: Obstacle[] = []
): Obstacle[] {
  const result: Obstacle[] = [];
  const hiddenNodes = getHiddenNodeIds(nodes, groups);

  for (const node of nodes) {
    if (excludeNodeIds.has(node.id)) continue;
    if (hiddenNodes.has(node.id)) continue;
    const r = expandRect(node.x, node.y, node.x + node.width, node.y + node.height, NODE_PAD);
    result.push({ ...r, id: node.id, kind: 'node' });
  }

  for (const group of groups) {
    if (excludeGroupIds.has(group.id)) continue;
    if (group.isCollapsed) {
      const h = COLLAPSED_GROUP_HEIGHT;
      const r = expandRect(group.x, group.y, group.x + group.width, group.y + h, GROUP_PAD);
      result.push({ ...r, id: group.id, kind: 'group' });
    } else {
      const r = expandRect(
        group.x,
        group.y,
        group.x + group.width,
        group.y + group.height,
        GROUP_PAD
      );
      result.push({ ...r, id: group.id, kind: 'group' });
    }
  }

  for (const label of labelObstacles) {
    result.push({
      ...expandRect(label.left, label.top, label.right, label.bottom, LABEL_PAD),
      id: label.id,
      kind: 'label',
    });
  }

  return result;
}

export function getCollapsedGroupForNode(
  nodeId: string,
  nodes: FlowNode[],
  groups: NodeGroup[]
): NodeGroup | null {
  const node = nodes.find((n) => n.id === nodeId);
  if (!node) return null;
  let currentGroupId = node.groupId;
  const visited = new Set<string>();
  while (currentGroupId) {
    if (visited.has(currentGroupId)) break;
    visited.add(currentGroupId);
    const group = groups.find((g) => g.id === currentGroupId);
    if (!group) break;
    if (group.isCollapsed) return group;
    currentGroupId = group.parentGroupId;
  }
  for (const group of groups) {
    if (group.isCollapsed && group.nodeIds.includes(nodeId)) {
      return group;
    }
  }
  return null;
}

export function getAncestorGroupIds(
  nodeId: string,
  nodes: FlowNode[],
  groups: NodeGroup[]
): Set<string> {
  const result = new Set<string>();
  const node = nodes.find((n) => n.id === nodeId);
  let currentGroupId = node?.groupId;
  const visited = new Set<string>();
  while (currentGroupId) {
    if (visited.has(currentGroupId)) break;
    visited.add(currentGroupId);
    const group = groups.find((g) => g.id === currentGroupId);
    if (!group) break;
    result.add(group.id);
    currentGroupId = group.parentGroupId;
  }
  for (const group of groups) {
    if (group.nodeIds.includes(nodeId)) result.add(group.id);
  }
  return result;
}

export function getHiddenNodeIds(nodes: FlowNode[], groups: NodeGroup[]): Set<string> {
  const hidden = new Set<string>();
  for (const node of nodes) {
    if (getCollapsedGroupForNode(node.id, nodes, groups)) {
      hidden.add(node.id);
    }
  }
  return hidden;
}

interface ProxyKey {
  groupId: string;
  nodeId: string;
  anchor: AnchorPosition;
  role: 'from' | 'to';
}

function proxyKeyString(k: ProxyKey): string {
  return `${k.groupId}:${k.nodeId}:${k.anchor}:${k.role}`;
}

export function buildProxyMap(
  lines: FlowLine[],
  nodes: FlowNode[],
  groups: NodeGroup[]
): Map<string, Point> {
  const byGroup = new Map<string, ProxyKey[]>();
  const add = (k: ProxyKey) => {
    if (!byGroup.has(k.groupId)) byGroup.set(k.groupId, []);
    byGroup.get(k.groupId)!.push(k);
  };

  for (const line of lines) {
    if (line.fromNodeId === line.toNodeId) continue;
    const fromGroup = getCollapsedGroupForNode(line.fromNodeId, nodes, groups);
    const toGroup = getCollapsedGroupForNode(line.toNodeId, nodes, groups);
    if (fromGroup) {
      add({ groupId: fromGroup.id, nodeId: line.fromNodeId, anchor: line.fromAnchor, role: 'from' });
    }
    if (toGroup) {
      add({ groupId: toGroup.id, nodeId: line.toNodeId, anchor: line.toAnchor, role: 'to' });
    }
  }

  const map = new Map<string, Point>();
  const margin = 12;

  for (const [groupId, keys] of byGroup) {
    const group = groups.find((g) => g.id === groupId);
    if (!group) continue;
    const sorted = [...keys].sort((a, b) => proxyKeyString(a).localeCompare(proxyKeyString(b)));
    const bySide = new Map<AnchorPosition, ProxyKey[]>();
    for (const k of sorted) {
      const arr = bySide.get(k.anchor) || [];
      arr.push(k);
      bySide.set(k.anchor, arr);
    }

    for (const [anchor, sideKeys] of bySide) {
      const n = sideKeys.length;
      sideKeys.forEach((k, i) => {
        const t = n === 1 ? 0.5 : i / (n - 1);
        let p: Point;
        if (anchor === 'top' || anchor === 'bottom') {
          const x = group.x + margin + t * (group.width - margin * 2);
          const y = anchor === 'top' ? group.y : group.y + COLLAPSED_GROUP_HEIGHT;
          p = { x, y };
        } else {
          const x = anchor === 'left' ? group.x : group.x + group.width;
          const y = group.y + margin + t * (COLLAPSED_GROUP_HEIGHT - margin * 2);
          p = { x, y };
        }
        map.set(proxyKeyString(k), p);
      });
    }
  }

  return map;
}

function resolveEndpoint(
  nodeId: string,
  anchor: AnchorPosition,
  role: 'from' | 'to',
  nodes: FlowNode[],
  groups: NodeGroup[],
  proxyMap: Map<string, Point>
): { point: Point; dir: Direction; collapsedGroupId: string | null } {
  const node = nodes.find((n) => n.id === nodeId);
  if (!node) {
    return {
      point: { x: 0, y: 0 },
      dir: role === 'from' ? startDirFromAnchor(anchor) : endDirFromAnchor(anchor),
      collapsedGroupId: null,
    };
  }

  const collapsedGroup = getCollapsedGroupForNode(nodeId, nodes, groups);
  if (collapsedGroup) {
    const key = `${collapsedGroup.id}:${nodeId}:${anchor}:${role}`;
    const proxy = proxyMap.get(key);
    if (proxy) {
      const dir = role === 'from' ? startDirFromAnchor(anchor) : endDirFromAnchor(anchor);
      return { point: proxy, dir, collapsedGroupId: collapsedGroup.id };
    }
  }

  const point = getAnchorPoint(node, anchor);
  const dir = role === 'from' ? startDirFromAnchor(anchor) : endDirFromAnchor(anchor);
  return { point, dir, collapsedGroupId: null };
}

function routeSelfLoop(
  line: FlowLine,
  from: Point,
  to: Point,
  startDir: Direction,
  endDir: Direction
): Point[] {
  const fixedWps = (line.waypoints || []).filter((w) => w.fixed).map((w) => ({ x: w.x, y: w.y }));

  if (line.fromAnchor === line.toAnchor) {
    const dir = startDir;
    const perp = perpCCW(dir);
    const out = SELF_LOOP_OFFSET;
    const side = 24;
    const p1 = { x: from.x + DIR_VEC[dir].x * out, y: from.y + DIR_VEC[dir].y * out };
    const p2 = { x: p1.x + DIR_VEC[perp].x * side, y: p1.y + DIR_VEC[perp].y * side };
    const p3 = { x: to.x + DIR_VEC[perp].x * side, y: to.y + DIR_VEC[perp].y * side };
    if (fixedWps.length > 0) {
      const points: Point[] = [{ ...from }, { ...p1 }, { ...p2 }];
      for (const fp of fixedWps) points.push({ ...fp });
      points.push({ ...p3 }, { ...to });
      return simplifyOrthogonal(points, new Set(fixedWps.map((_, i) => i + 3)));
    }
    return [from, p1, p2, p3, to];
  }

  const out = SELF_LOOP_OFFSET;
  const startV = DIR_VEC[startDir];
  const endV = DIR_VEC[endDir];
  const p1 = { x: from.x + startV.x * out, y: from.y + startV.y * out };
  const p2Approach = { x: to.x - endV.x * out, y: to.y - endV.y * out };

  const startHoriz = startDir === 'left' || startDir === 'right';
  const endHoriz = endDir === 'left' || endDir === 'right';

  const points: Point[] = [{ ...from }, { ...p1 }];
  if (fixedWps.length > 0) {
    for (const fp of fixedWps) points.push({ ...fp });
  } else if (startHoriz !== endHoriz) {
    points.push({ x: p2Approach.x, y: p1.y });
  } else if (startHoriz && endHoriz) {
    const midY = Math.max(p1.y, p2Approach.y) + out;
    points.push({ x: p1.x, y: midY });
    points.push({ x: p2Approach.x, y: midY });
  } else {
    const midX = Math.max(p1.x, p2Approach.x) + out;
    points.push({ x: midX, y: p1.y });
    points.push({ x: midX, y: p2Approach.y });
  }
  points.push({ ...p2Approach });
  points.push({ ...to });
  return simplifyOrthogonal(points);
}

interface RouteContext {
  nodes: FlowNode[];
  groups: NodeGroup[];
  lines: FlowLine[];
  proxyMap: Map<string, Point>;
  labelObstacles: Obstacle[];
  parallelLane: number;
  parallelTotal: number;
}

export function routeSingleLine(line: FlowLine, ctx: RouteContext): LineRoute {
  const conflicts: RoutingConflict[] = [];
  const hidden = false;

  const fromEp = resolveEndpoint(line.fromNodeId, line.fromAnchor, 'from', ctx.nodes, ctx.groups, ctx.proxyMap);
  const toEp = resolveEndpoint(line.toNodeId, line.toAnchor, 'to', ctx.nodes, ctx.groups, ctx.proxyMap);

  const fromGroup = getCollapsedGroupForNode(line.fromNodeId, ctx.nodes, ctx.groups);
  const toGroup = getCollapsedGroupForNode(line.toNodeId, ctx.nodes, ctx.groups);
  if (fromGroup && toGroup && fromGroup.id === toGroup.id && line.fromNodeId !== line.toNodeId) {
    const diag: RouteDiagnosticsData = {
      fromEndpoint: {
        nodeId: line.fromNodeId, anchor: line.fromAnchor, point: fromEp.point,
        direction: fromEp.dir, viaProxy: fromEp.collapsedGroupId !== null,
        proxyGroupId: fromEp.collapsedGroupId,
      },
      toEndpoint: {
        nodeId: line.toNodeId, anchor: line.toAnchor, point: toEp.point,
        direction: toEp.dir, viaProxy: toEp.collapsedGroupId !== null,
        proxyGroupId: toEp.collapsedGroupId,
      },
      obstacles: [],
      fixedWaypoints: [],
      segments: [],
      degraded: false,
      degradationReason: null,
      parallelLane: ctx.parallelLane,
      parallelTotal: ctx.parallelTotal,
      selfLoop: false,
      hidden: true,
      totalBends: 0, totalLength: 0, totalIterations: 0, totalStatesExplored: 0,
    };
    return {
      points: [],
      waypoints: [],
      conflicts: [],
      degraded: false,
      hidden: true,
      labelPosition: { x: 0, y: 0 },
      diagnostics: diag,
    };
  }

  const start = fromEp.point;
  const end = toEp.point;
  const startDir = fromEp.dir;
  const endDir = toEp.dir;

  let routeStart = start;
  let routeEnd = end;
  let routeStartDir: Direction | null = startDir;
  let routeEndDir: Direction | null = endDir;
  let prefix: Point[] = [];
  let suffix: Point[] = [];

  if (ctx.parallelTotal > 1 && line.fromNodeId !== line.toNodeId) {
    const laneOffset = (ctx.parallelLane - (ctx.parallelTotal - 1) / 2) * PARALLEL_SPACING;
    const STUB = 18;
    const perpStart = DIR_VEC[perpCCW(startDir)];
    const perpEnd = DIR_VEC[perpCCW(endDir)];
    const sv = DIR_VEC[startDir];
    const ev = DIR_VEC[endDir];

    const a = { x: start.x + sv.x * STUB, y: start.y + sv.y * STUB };
    const b = { x: a.x + perpStart.x * laneOffset, y: a.y + perpStart.y * laneOffset };
    const d = { x: end.x - ev.x * STUB, y: end.y - ev.y * STUB };
    const c = { x: d.x + perpEnd.x * laneOffset, y: d.y + perpEnd.y * laneOffset };

    prefix = [a, b];
    suffix = [d];
    routeStart = b;
    routeStartDir = startDir;
    routeEnd = c;
    routeEndDir = endDir;
  }

  const excludeGroupIds = new Set<string>();
  for (const id of getAncestorGroupIds(line.fromNodeId, ctx.nodes, ctx.groups)) excludeGroupIds.add(id);
  for (const id of getAncestorGroupIds(line.toNodeId, ctx.nodes, ctx.groups)) excludeGroupIds.add(id);
  if (fromEp.collapsedGroupId) excludeGroupIds.add(fromEp.collapsedGroupId);
  if (toEp.collapsedGroupId) excludeGroupIds.add(toEp.collapsedGroupId);

  const ownLabelId = `label:${line.id}`;
  const labelObstacles = ctx.labelObstacles.filter((o) => o.id !== ownLabelId);

  const obstacles = buildObstacles(
    ctx.nodes,
    ctx.groups,
    new Set([line.fromNodeId, line.toNodeId]),
    excludeGroupIds,
    labelObstacles
  );

  let points: Point[];
  let degraded = false;
  let degradationReason: string | null = null;
  const segmentScores: DiagnosticSegmentScore[] = [];

  if (line.fromNodeId === line.toNodeId) {
    points = routeSelfLoop(line, start, end, startDir, endDir);
  } else {
    const fixedWps = (line.waypoints || []).filter((w) => w.fixed).map((w) => ({ x: w.x, y: w.y }));
    const fixedInObstacle = new Set<number>();
    fixedWps.forEach((fp, i) => {
      if (pointInAnyObstacle(fp, obstacles)) fixedInObstacle.add(i);
    });

    const segments = buildSegments(routeStart, routeStartDir, routeEnd, routeEndDir, fixedWps);

    const shouldRerouteSegment = (si: number): boolean => {
      if (fixedInObstacle.size === 0) return true;
      if (si === 0 || si === segments.length - 1) return true;
      const beforeFixed = si - 1;
      const afterFixed = si;
      if (fixedInObstacle.has(beforeFixed) || fixedInObstacle.has(afterFixed)) return true;
      return false;
    };

    const allPoints: Point[] = [start, ...prefix];
    const fixedKeep = new Set<number>();
    let anyFailed = false;

    for (let si = 0; si < segments.length; si++) {
      const seg = segments[si];
      const reroute = shouldRerouteSegment(si);

      let res: SegmentRoute;
      if (reroute) {
        res = manhattanRoute({
          start: seg.start,
          startDir: seg.startDir,
          end: seg.end,
          endDir: seg.endDir,
          obstacles,
          forbidStartDir: seg.forbidStartDir,
        });
      } else {
        res = {
          points: [seg.start, seg.end],
          found: false,
          stats: {
            bends: 0,
            length: manhattan(seg.start, seg.end),
            f: 0,
            iterations: 0,
            statesExplored: 0,
          },
        };
      }

      const segDegraded = reroute ? !res.found : false;
      let fallbackReason: string | null = null;

      if (reroute && !res.found) {
        anyFailed = true;
        fallbackReason = 'A* 未找到可达路径，使用 L 形降级路由';
        const fb = fallbackPath(seg.start, seg.startDir || 'right', seg.end, seg.endDir || 'right');
        if (allPoints.length > 0 && fb.length > 0) {
          allPoints.pop();
        }
        for (const p of fb) allPoints.push(p);
      } else if (!reroute) {
        if (allPoints.length > 0) {
          allPoints.push(seg.end);
        } else {
          allPoints.push(seg.start, seg.end);
        }
      } else {
        if (allPoints.length > 0) {
          res.points.shift();
        }
        for (const p of res.points) allPoints.push(p);
      }

      segmentScores.push({
        index: si,
        start: { x: seg.start.x, y: seg.start.y },
        end: { x: seg.end.x, y: seg.end.y },
        startDir: seg.startDir,
        endDir: seg.endDir,
        found: reroute ? res.found : true,
        bends: res.stats.bends,
        length: Math.round(res.stats.length * 1000) / 1000,
        f: Math.round(res.stats.f * 1000) / 1000,
        iterations: res.stats.iterations,
        statesExplored: res.stats.statesExplored,
        degraded: segDegraded,
        fallbackReason,
      });
    }

    for (const fp of fixedWps) {
      const idx = allPoints.findIndex(
        (p) => Math.abs(p.x - fp.x) < 1e-9 && Math.abs(p.y - fp.y) < 1e-9
      );
      if (idx >= 0) fixedKeep.add(idx);
    }

    if (suffix.length > 0) {
      for (const p of suffix) allPoints.push(p);
      allPoints.push(end);
    }

    points = simplifyOrthogonal(allPoints, fixedKeep);
    const intersects = pathIntersectsObstacle(points, obstacles);
    degraded = anyFailed || intersects;

    if (anyFailed) {
      degradationReason = '一个或多个子段无法避开障碍，已使用降级路径';
    } else if (intersects) {
      degradationReason = '路由结果仍穿过障碍区域，标记为冲突';
    }

    if (degraded) {
      conflicts.push({
        type: 'unroutable',
        message: '无法找到完全避开障碍的路径，已使用降级路由',
      });
    }
  }

  const inputWaypoints = line.waypoints || [];
  const fixedConflictCoords = new Set<string>();
  inputWaypoints.forEach((wp, i) => {
    if (!wp.fixed) return;
    const hit = pointInAnyObstacle({ x: wp.x, y: wp.y }, obstacles);
    if (hit) {
      fixedConflictCoords.add(`${wp.x},${wp.y}`);
      conflicts.push({
        type: 'fixed-waypoint-in-obstacle',
        waypointIndex: i,
        message: `固定折点位于障碍区域内 (${hit.kind}:${hit.id})`,
      });
    }
  });

  const waypoints: Waypoint[] = points.slice(1, -1).map((p) => {
    const match = inputWaypoints.find(
      (w) => w.fixed && Math.abs(w.x - p.x) < 1e-9 && Math.abs(w.y - p.y) < 1e-9
    );
    const fixed = !!match;
    const conflict = fixed && fixedConflictCoords.has(`${p.x},${p.y}`);
    return { id: match?.id, x: p.x, y: p.y, fixed, conflict };
  });

  for (const w of inputWaypoints) {
    if (!w.fixed) continue;
    const exists = waypoints.some(
      (p) => Math.abs(p.x - w.x) < 1e-9 && Math.abs(p.y - w.y) < 1e-9
    );
    if (!exists) {
      waypoints.push({
        id: w.id,
        x: w.x,
        y: w.y,
        fixed: true,
        conflict: fixedConflictCoords.has(`${w.x},${w.y}`),
      });
    }
  }

  const diagObstacles: DiagnosticObstacle[] = obstacles.map((o) => ({
    id: o.id,
    kind: o.kind,
    left: Math.round(o.left * 1000) / 1000,
    right: Math.round(o.right * 1000) / 1000,
    top: Math.round(o.top * 1000) / 1000,
    bottom: Math.round(o.bottom * 1000) / 1000,
  }));

  const diagFixedWps: DiagnosticFixedWaypoint[] = inputWaypoints
    .filter((w) => w.fixed)
    .map((w) => {
      const hit = pointInAnyObstacle({ x: w.x, y: w.y }, obstacles);
      return {
        id: w.id || null,
        x: w.x,
        y: w.y,
        inObstacle: !!hit,
        obstacleId: hit?.id || null,
        obstacleKind: hit?.kind || null,
      };
    });

  const totalBends = segmentScores.reduce((s, seg) => s + seg.bends, 0);
  const totalLength = segmentScores.reduce((s, seg) => s + seg.length, 0);
  const totalIterations = segmentScores.reduce((s, seg) => s + seg.iterations, 0);
  const totalStatesExplored = segmentScores.reduce((s, seg) => s + seg.statesExplored, 0);

  const isSelfLoop = line.fromNodeId === line.toNodeId;

  const diagnostics: RouteDiagnosticsData = {
    fromEndpoint: {
      nodeId: line.fromNodeId,
      anchor: line.fromAnchor,
      point: { x: fromEp.point.x, y: fromEp.point.y },
      direction: fromEp.dir,
      viaProxy: fromEp.collapsedGroupId !== null,
      proxyGroupId: fromEp.collapsedGroupId,
    },
    toEndpoint: {
      nodeId: line.toNodeId,
      anchor: line.toAnchor,
      point: { x: toEp.point.x, y: toEp.point.y },
      direction: toEp.dir,
      viaProxy: toEp.collapsedGroupId !== null,
      proxyGroupId: toEp.collapsedGroupId,
    },
    obstacles: diagObstacles,
    fixedWaypoints: diagFixedWps,
    segments: isSelfLoop ? [] : segmentScores,
    degraded,
    degradationReason,
    parallelLane: ctx.parallelLane,
    parallelTotal: ctx.parallelTotal,
    selfLoop: isSelfLoop,
    hidden,
    totalBends,
    totalLength: Math.round(totalLength * 1000) / 1000,
    totalIterations,
    totalStatesExplored,
  };

  return {
    points,
    waypoints,
    conflicts,
    degraded,
    hidden,
    labelPosition: getLabelPosition(points),
    diagnostics,
  };
}

interface SegmentDef {
  start: Point;
  startDir: Direction | null;
  end: Point;
  endDir: Direction | null;
  forbidStartDir?: Direction;
}

function buildSegments(
  start: Point,
  startDir: Direction,
  end: Point,
  endDir: Direction,
  fixed: Point[]
): SegmentDef[] {
  if (fixed.length === 0) {
    return [{ start, startDir, end, endDir }];
  }

  const segments: SegmentDef[] = [];
  let prev = start;

  for (let i = 0; i < fixed.length; i++) {
    const fp = fixed[i];
    const isLast = i === fixed.length - 1;
    segments.push({
      start: prev,
      startDir: i === 0 ? startDir : null,
      end: fp,
      endDir: isLast ? endDir : null,
    });
    prev = fp;
  }

  segments.push({
    start: fixed[fixed.length - 1],
    startDir: null,
    end,
    endDir,
  });

  return segments;
}

export function canonicalLineKey(line: FlowLine): string {
  const a = `${line.fromNodeId}:${line.fromAnchor}`;
  const b = `${line.toNodeId}:${line.toAnchor}`;
  return [a, b].sort().join('|');
}

export interface RouteAllResult {
  diagram: Diagram;
  diagnostics: Map<string, RouteDiagnosticsData>;
}

export function routeAllLinesWithDiagnostics(diagram: Diagram): RouteAllResult {
  const lines = [...diagram.lines].sort((a, b) => a.id.localeCompare(b.id));
  const nodes = diagram.nodes;
  const groups = diagram.groups;

  const keyToLines = new Map<string, FlowLine[]>();
  for (const line of lines) {
    if (line.fromNodeId === line.toNodeId) continue;
    const key = canonicalLineKey(line);
    if (!keyToLines.has(key)) keyToLines.set(key, []);
    keyToLines.get(key)!.push(line);
  }

  const laneMap = new Map<string, number>();
  for (const [, groupLines] of keyToLines) {
    groupLines.sort((a, b) => a.id.localeCompare(b.id));
    groupLines.forEach((l, i) => laneMap.set(l.id, i));
  }

  let workingLines = lines;
  let labelObstacles: Obstacle[] = [];
  let lastDiagnostics = new Map<string, RouteDiagnosticsData>();

  for (let pass = 0; pass < 3; pass++) {
    const proxyMap = buildProxyMap(workingLines, nodes, groups);
    const newLines: FlowLine[] = [];
    const passDiagnostics = new Map<string, RouteDiagnosticsData>();

    for (const line of workingLines) {
      const key = canonicalLineKey(line);
      const total = keyToLines.get(key)?.length || 1;
      const lane = laneMap.get(line.id) || 0;

      const route = routeSingleLine(line, {
        nodes,
        groups,
        lines: workingLines,
        proxyMap,
        labelObstacles,
        parallelLane: total > 1 ? lane : 0,
        parallelTotal: total,
      });

      passDiagnostics.set(line.id, route.diagnostics);

      if (route.hidden) {
        newLines.push({
          ...line,
          waypoints: route.waypoints,
          conflicts: route.conflicts,
        });
        continue;
      }

      const labelPos = route.labelPosition;
      labelObstacles = labelObstacles.filter((o) => o.id !== `label:${line.id}`);
      if (line.label) {
        labelObstacles.push(labelRect(labelPos, line.id));
      }

      newLines.push({
        ...line,
        waypoints: route.waypoints,
        conflicts: route.conflicts,
      });
    }

    workingLines = newLines;
    lastDiagnostics = passDiagnostics;
  }

  return {
    diagram: { ...diagram, lines: workingLines },
    diagnostics: lastDiagnostics,
  };
}

export function routeAllLines(diagram: Diagram): Diagram {
  return routeAllLinesWithDiagnostics(diagram).diagram;
}

export interface RerouteResult {
  lines: FlowLine[];
  affectedIds: string[];
  diagnostics: Map<string, RouteDiagnosticsData>;
}

export function rerouteAffectedLines(
  diagram: Diagram,
  movedNodeIds: string[],
  oldBounds: Map<string, Rect>
): RerouteResult {
  const lines = diagram.lines;
  const nodes = diagram.nodes;
  const groups = diagram.groups;
  const proxyMap = buildProxyMap(lines, nodes, groups);

  const affected = new Set<string>();
  const newBounds = new Map<string, Rect>();
  for (const id of movedNodeIds) {
    const node = nodes.find((n) => n.id === id);
    if (node) {
      newBounds.set(id, {
        left: node.x - NODE_PAD,
        right: node.x + node.width + NODE_PAD,
        top: node.y - NODE_PAD,
        bottom: node.y + node.height + NODE_PAD,
      });
    }
  }

  for (const line of lines) {
    if (line.type !== 'polyline') continue;
    if (movedNodeIds.includes(line.fromNodeId) || movedNodeIds.includes(line.toNodeId)) {
      affected.add(line.id);
      continue;
    }

    const fromGroup = getCollapsedGroupForNode(line.fromNodeId, nodes, groups);
    const toGroup = getCollapsedGroupForNode(line.toNodeId, nodes, groups);
    if (fromGroup && movedNodeIds.some((id) => fromGroup.nodeIds.includes(id))) {
      affected.add(line.id);
      continue;
    }
    if (toGroup && movedNodeIds.some((id) => toGroup.nodeIds.includes(id))) {
      affected.add(line.id);
      continue;
    }

    const routeRect = lineRouteBounds(line, nodes, groups, proxyMap);
    if (!routeRect) continue;

    for (const id of movedNodeIds) {
      const oldR = oldBounds.get(id);
      const newR = newBounds.get(id);
      if ((oldR && rectsIntersect(routeRect, oldR)) || (newR && rectsIntersect(routeRect, newR))) {
        affected.add(line.id);
        break;
      }
    }
  }

  if (affected.size === 0) {
    return { lines, affectedIds: [], diagnostics: new Map() };
  }

  const affectedArray = Array.from(affected).sort();
  const labelObstacles: Obstacle[] = [];
  for (const line of lines) {
    if (line.label && !affected.has(line.id)) {
      const pos = getLineLabelPosition(line, nodes, groups, proxyMap);
      if (pos) labelObstacles.push(labelRect(pos, line.id));
    }
  }

  const keyToLines = new Map<string, FlowLine[]>();
  for (const line of lines) {
    if (line.fromNodeId === line.toNodeId) continue;
    const key = canonicalLineKey(line);
    if (!keyToLines.has(key)) keyToLines.set(key, []);
    keyToLines.get(key)!.push(line);
  }
  const laneMap = new Map<string, number>();
  for (const [, groupLines] of keyToLines) {
    groupLines.sort((a, b) => a.id.localeCompare(b.id));
    groupLines.forEach((l, i) => laneMap.set(l.id, i));
  }

  let updatedLines = lines.map((l) => ({ ...l }));
  let lastDiagnostics = new Map<string, RouteDiagnosticsData>();

  for (let pass = 0; pass < 2; pass++) {
    const passDiagnostics = new Map<string, RouteDiagnosticsData>();
    updatedLines = updatedLines.map((line) => {
      if (!affected.has(line.id)) return line;
      if (line.type !== 'polyline') return line;

      const key = canonicalLineKey(line);
      const total = keyToLines.get(key)?.length || 1;
      const lane = laneMap.get(line.id) || 0;

      const route = routeSingleLine(line, {
        nodes,
        groups,
        lines: updatedLines,
        proxyMap,
        labelObstacles,
        parallelLane: total > 1 ? lane : 0,
        parallelTotal: total,
      });

      passDiagnostics.set(line.id, route.diagnostics);

      if (route.hidden) {
        return { ...line, waypoints: route.waypoints, conflicts: route.conflicts };
      }

      if (line.label) {
        const existing = labelObstacles.findIndex((o) => o.id === `label:${line.id}`);
        if (existing >= 0) labelObstacles.splice(existing, 1);
        labelObstacles.push(labelRect(route.labelPosition, line.id));
      }

      return { ...line, waypoints: route.waypoints, conflicts: route.conflicts };
    });
    lastDiagnostics = passDiagnostics;
  }

  return { lines: updatedLines, affectedIds: affectedArray, diagnostics: lastDiagnostics };
}

function lineRouteBounds(
  line: FlowLine,
  nodes: FlowNode[],
  groups: NodeGroup[],
  proxyMap: Map<string, Point>
): Rect | null {
  const fromEp = resolveEndpoint(line.fromNodeId, line.fromAnchor, 'from', nodes, groups, proxyMap);
  const toEp = resolveEndpoint(line.toNodeId, line.toAnchor, 'to', nodes, groups, proxyMap);
  const pts = [fromEp.point, toEp.point, ...(line.waypoints || [])];
  if (pts.length === 0) return null;
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const p of pts) {
    left = Math.min(left, p.x);
    top = Math.min(top, p.y);
    right = Math.max(right, p.x);
    bottom = Math.max(bottom, p.y);
  }
  const pad = NODE_PAD + 4;
  return { left: left - pad, right: right + pad, top: top - pad, bottom: bottom + pad };
}

function getLineLabelPosition(
  line: FlowLine,
  nodes: FlowNode[],
  groups: NodeGroup[],
  proxyMap: Map<string, Point>
): Point | null {
  if (!line.label) return null;
  const resolved = resolveLineForRender(line, nodes, groups, proxyMap);
  if (resolved.hidden || resolved.points.length < 2) return null;
  return resolved.labelPosition;
}

export interface ResolvedLine {
  points: Point[];
  hidden: boolean;
  labelPosition: Point;
  conflicts: RoutingConflict[];
  startProxy: boolean;
  endProxy: boolean;
}

export function resolveLineForRender(
  line: FlowLine,
  nodes: FlowNode[],
  groups: NodeGroup[],
  proxyMap?: Map<string, Point>
): ResolvedLine {
  const useProxyMap = proxyMap || buildProxyMap([line], nodes, groups);
  const fromEp = resolveEndpoint(line.fromNodeId, line.fromAnchor, 'from', nodes, groups, useProxyMap);
  const toEp = resolveEndpoint(line.toNodeId, line.toAnchor, 'to', nodes, groups, useProxyMap);

  const fromGroup = getCollapsedGroupForNode(line.fromNodeId, nodes, groups);
  const toGroup = getCollapsedGroupForNode(line.toNodeId, nodes, groups);
  const hidden =
    line.fromNodeId !== line.toNodeId &&
    fromGroup !== null &&
    toGroup !== null &&
    fromGroup.id === toGroup.id;

  const interior = (line.waypoints || []).map((w) => ({ x: w.x, y: w.y }));
  const points = [fromEp.point, ...interior, toEp.point];

  return {
    points: hidden ? [] : points,
    hidden,
    labelPosition: hidden ? { x: 0, y: 0 } : getLabelPosition(points),
    conflicts: line.conflicts || [],
    startProxy: fromEp.collapsedGroupId !== null,
    endProxy: toEp.collapsedGroupId !== null,
  };
}

export function normalizeDiagram(diagram: Diagram): Diagram {
  return routeAllLines(diagram);
}

export { COLLAPSED_GROUP_HEIGHT, NODE_PAD, GROUP_PAD, LABEL_PAD, PARALLEL_SPACING };
