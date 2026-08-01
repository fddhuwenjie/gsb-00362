import {
  AnchorPosition,
  FlowLine,
  FlowNode,
  NodeGroup,
  RouteCandidate,
  RouteDiagnostics,
  RouteFallbackReason,
  RoutePoint,
  WaypointConflict,
} from '@/types';
import { getAnchorPoint, getRouteLabelPosition } from '@/utils/geometry';
import {
  findOrthogonalPath,
  RouterObstacle,
  ROUTE_CLEARANCE,
} from '@/utils/pathfinding';

/** 节点/标签/分组外框的安全间距 */
export const ROUTE_MARGIN = 16;
/** 折叠分组在画布坐标系下的恒定尺寸 */
export const COLLAPSED_GROUP_HEIGHT = 38;
const PROXY_PORT_PAD = 12;
const PROXY_PORT_SPREAD = 14;
const PARALLEL_SPREAD = 16;
const LABEL_HEIGHT = 24;
const LABEL_PADDING = 4;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ProxyPort {
  groupId: string;
  point: RoutePoint;
  dir: AnchorPosition;
}

export interface LineEndpoints {
  from: RoutePoint;
  fromDir: AnchorPosition;
  to: RoutePoint;
  toDir: AnchorPosition;
  fromProxy?: ProxyPort;
  toProxy?: ProxyPort;
  /** 两端都隐藏在同一折叠分组内 */
  hidden: boolean;
}

export interface RoutingContext {
  nodeById: Map<string, FlowNode>;
  groupById: Map<string, NodeGroup>;
  lines: FlowLine[];
  proxyByLineId: Map<string, { from?: ProxyPort; to?: ProxyPort }>;
  hiddenLineIds: Set<string>;
}

export interface ComputedRoute {
  route: RoutePoint[];
  conflicts: WaypointConflict[];
  routeFallback: boolean;
  hidden: boolean;
  /** 来自实际寻路过程的诊断数据 */
  diagnostics: RouteDiagnostics;
}

export function inflateRect(r: Rect, margin: number): Rect {
  return {
    x: r.x - margin,
    y: r.y - margin,
    width: r.width + margin * 2,
    height: r.height + margin * 2,
  };
}

export function getCollapsedGroupBox(group: NodeGroup): Rect {
  return {
    x: group.x,
    y: group.y,
    width: group.width,
    height: COLLAPSED_GROUP_HEIGHT,
  };
}

/** 节点是否被某个（含嵌套）折叠分组隐藏 */
export function isNodeHidden(
  node: FlowNode | undefined,
  groupById: Map<string, NodeGroup>
): boolean {
  if (!node || !node.groupId) return false;
  let gid: string | undefined = node.groupId;
  const seen = new Set<string>();
  while (gid && !seen.has(gid)) {
    seen.add(gid);
    const g = groupById.get(gid);
    if (!g) return false;
    if (g.isCollapsed) return true;
    gid = g.parentGroupId;
  }
  return false;
}

/** 节点所在的最外层折叠分组（用于代理端口） */
export function getOutermostCollapsedGroup(
  node: FlowNode | undefined,
  groupById: Map<string, NodeGroup>
): NodeGroup | null {
  if (!node || !node.groupId) return null;
  let gid: string | undefined = node.groupId;
  let result: NodeGroup | null = null;
  const seen = new Set<string>();
  while (gid && !seen.has(gid)) {
    seen.add(gid);
    const g = groupById.get(gid);
    if (!g) break;
    if (g.isCollapsed) result = g;
    gid = g.parentGroupId;
  }
  return result;
}

/** 节点是否位于指定分组（含其嵌套子分组）内 */
export function isNodeInGroupSubtree(
  node: FlowNode | undefined,
  groupId: string,
  groupById: Map<string, NodeGroup>
): boolean {
  if (!node || !node.groupId) return false;
  let gid: string | undefined = node.groupId;
  const seen = new Set<string>();
  while (gid && !seen.has(gid)) {
    if (gid === groupId) return true;
    seen.add(gid);
    gid = groupById.get(gid)?.parentGroupId;
  }
  return false;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * 预计算所有连线的代理端口与可见性。
 * 代理端口 = 折叠分组外框上的稳定点：侧边由分组中心指向对端的 dominant 方向决定，
 * 位置取内部节点锚点在侧边上的投影，平行边按 line id 排序后确定性展开。
 */
export function buildRoutingContext(
  nodes: FlowNode[],
  groups: NodeGroup[],
  lines: FlowLine[]
): RoutingContext {
  const nodeById = new Map(nodes.map(n => [n.id, n]));
  const groupById = new Map(groups.map(g => [g.id, g]));

  // 第一遍：确定每条线的隐藏状态与所属代理分组
  const groupOfEndpoint = new Map<string, { from: NodeGroup | null; to: NodeGroup | null }>();
  const hiddenLineIds = new Set<string>();
  const sortedLines = [...lines].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  for (const line of sortedLines) {
    const fromNode = nodeById.get(line.fromNodeId);
    const toNode = nodeById.get(line.toNodeId);
    const fromGroup = getOutermostCollapsedGroup(fromNode, groupById);
    const toGroup = getOutermostCollapsedGroup(toNode, groupById);
    groupOfEndpoint.set(line.id, { from: fromGroup, to: toGroup });
    if (fromGroup && toGroup && fromGroup.id === toGroup.id) {
      hiddenLineIds.add(line.id);
    }
  }

  // 第二遍：计算代理端口（含平行边展开）
  const proxyByLineId = new Map<string, { from?: ProxyPort; to?: ProxyPort }>();
  // sideGroups: `${groupId}|${side}` -> line ids（已有序）
  const sideUsage = new Map<string, string[]>();
  const pending: { line: FlowLine; end: 'from' | 'to'; group: NodeGroup }[] = [];

  for (const line of sortedLines) {
    if (hiddenLineIds.has(line.id)) continue;
    const geo = groupOfEndpoint.get(line.id)!;
    const entry: { from?: ProxyPort; to?: ProxyPort } = {};
    proxyByLineId.set(line.id, entry);
    if (geo.from) pending.push({ line, end: 'from', group: geo.from });
    if (geo.to) pending.push({ line, end: 'to', group: geo.to });
  }

  // 先确定每个端点的侧边
  const sideOf = new Map<string, AnchorPosition>(); // `${lineId}|${end}` -> side
  for (const item of pending) {
    const { line, end, group } = item;
    const box = getCollapsedGroupBox(group);
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    // 对端参考点
    const geo = groupOfEndpoint.get(line.id)!;
    const otherGroup = end === 'from' ? geo.to : geo.from;
    let ref: RoutePoint;
    if (otherGroup) {
      const ob = getCollapsedGroupBox(otherGroup);
      ref = { x: ob.x + ob.width / 2, y: ob.y + ob.height / 2 };
    } else {
      const otherNode = nodeById.get(end === 'from' ? line.toNodeId : line.fromNodeId);
      ref = otherNode
        ? { x: otherNode.x + otherNode.width / 2, y: otherNode.y + otherNode.height / 2 }
        : { x: cx, y: cy };
    }
    const dx = ref.x - cx;
    const dy = ref.y - cy;
    let side: AnchorPosition;
    if (Math.abs(dx) >= Math.abs(dy)) {
      side = dx >= 0 ? 'right' : 'left';
    } else {
      side = dy >= 0 ? 'bottom' : 'top';
    }
    sideOf.set(`${line.id}|${end}`, side);
    const key = `${group.id}|${side}`;
    if (!sideUsage.has(key)) sideUsage.set(key, []);
    sideUsage.get(key)!.push(line.id);
  }

  for (const item of pending) {
    const { line, end, group } = item;
    const node = nodeById.get(end === 'from' ? line.fromNodeId : line.toNodeId);
    if (!node) continue;
    const anchor = end === 'from' ? line.fromAnchor : line.toAnchor;
    const anchorPt = getAnchorPoint(node, anchor);
    const box = getCollapsedGroupBox(group);
    const side = sideOf.get(`${line.id}|${end}`)!;
    const usageKey = `${group.id}|${side}`;
    const users = sideUsage.get(usageKey)!;
    const rank = users.indexOf(line.id);
    const offset = (rank - (users.length - 1) / 2) * PROXY_PORT_SPREAD;

    let point: RoutePoint;
    if (side === 'right' || side === 'left') {
      const base = clamp(anchorPt.y, box.y + PROXY_PORT_PAD, box.y + box.height - PROXY_PORT_PAD);
      const y = clamp(base + offset, box.y + PROXY_PORT_PAD, box.y + box.height - PROXY_PORT_PAD);
      point = { x: side === 'right' ? box.x + box.width : box.x, y };
    } else {
      const base = clamp(anchorPt.x, box.x + PROXY_PORT_PAD, box.x + box.width - PROXY_PORT_PAD);
      const x = clamp(base + offset, box.x + PROXY_PORT_PAD, box.x + box.width - PROXY_PORT_PAD);
      point = { x, y: side === 'bottom' ? box.y + box.height : box.y };
    }

    proxyByLineId.get(line.id)![end] = { groupId: group.id, point, dir: side };
  }

  return { nodeById, groupById, lines, proxyByLineId, hiddenLineIds };
}

/** 解析连线的有效端点（折叠分组汇聚到代理端口，展开后自动恢复原节点端口） */
export function resolveLineEndpoints(line: FlowLine, ctx: RoutingContext): LineEndpoints {
  const fromNode = ctx.nodeById.get(line.fromNodeId);
  const toNode = ctx.nodeById.get(line.toNodeId);
  const proxy = ctx.proxyByLineId.get(line.id) ?? {};
  const hidden = ctx.hiddenLineIds.has(line.id);

  const from: RoutePoint = proxy.from
    ? proxy.from.point
    : fromNode
      ? getAnchorPoint(fromNode, line.fromAnchor)
      : { x: 0, y: 0 };
  const to: RoutePoint = proxy.to
    ? proxy.to.point
    : toNode
      ? getAnchorPoint(toNode, line.toAnchor)
      : { x: 0, y: 0 };

  return {
    from,
    fromDir: proxy.from ? proxy.from.dir : line.fromAnchor,
    to,
    toDir: proxy.to ? proxy.to.dir : line.toAnchor,
    fromProxy: proxy.from,
    toProxy: proxy.to,
    hidden,
  };
}

function labelRectForLine(line: FlowLine, ctx: RoutingContext): Rect | null {
  if (!line.label) return null;
  let pos: RoutePoint | null = null;
  if (line.route && line.route.length >= 2) {
    pos = getRouteLabelPosition(line.route);
  } else {
    const fromNode = ctx.nodeById.get(line.fromNodeId);
    const toNode = ctx.nodeById.get(line.toNodeId);
    if (!fromNode || !toNode) return null;
    const a = getAnchorPoint(fromNode, line.fromAnchor);
    const b = getAnchorPoint(toNode, line.toAnchor);
    pos = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  const w = Math.max(60, line.label.length * 8 + 16);
  return inflateRect(
    { x: pos.x - w / 2, y: pos.y - LABEL_HEIGHT / 2, width: w, height: LABEL_HEIGHT },
    LABEL_PADDING
  );
}

/**
 * 为指定连线构建障碍集合：节点、其他连线标签、分组外框（均加安全间距）。
 * 两端点都在某展开分组内部时，该分组外框不作为障碍。
 */
export function buildObstaclesForLine(line: FlowLine, ctx: RoutingContext): RouterObstacle[] {
  const obstacles: RouterObstacle[] = [];
  const fromNode = ctx.nodeById.get(line.fromNodeId);
  const toNode = ctx.nodeById.get(line.toNodeId);

  for (const node of ctx.nodeById.values()) {
    if (isNodeHidden(node, ctx.groupById)) continue;
    const r = inflateRect(
      { x: node.x, y: node.y, width: node.width, height: node.height },
      ROUTE_MARGIN
    );
    obstacles.push({ id: node.id, kind: 'node', ...r });
  }

  for (const group of ctx.groupById.values()) {
    if (group.isCollapsed) {
      const r = inflateRect(getCollapsedGroupBox(group), ROUTE_MARGIN / 2);
      obstacles.push({ id: group.id, kind: 'group', ...r });
      continue;
    }
    const bothInside =
      fromNode &&
      toNode &&
      isNodeInGroupSubtree(fromNode, group.id, ctx.groupById) &&
      isNodeInGroupSubtree(toNode, group.id, ctx.groupById);
    if (!bothInside) {
      const r = inflateRect(
        { x: group.x, y: group.y, width: group.width, height: group.height },
        ROUTE_MARGIN / 2
      );
      obstacles.push({ id: group.id, kind: 'group', ...r });
    }
  }

  for (const other of ctx.lines) {
    if (other.id === line.id) continue;
    if (ctx.hiddenLineIds.has(other.id)) continue;
    const r = labelRectForLine(other, ctx);
    if (r) obstacles.push({ id: `label:${other.id}`, kind: 'label', ...r });
  }

  return obstacles;
}

function pointInRect(p: RoutePoint, r: Rect): boolean {
  return p.x > r.x && p.x < r.x + r.width && p.y > r.y && p.y < r.y + r.height;
}

/**
 * 计算单条连线的完整路由。
 * 固定折点将路径切分为若干段，逐段确定性正交路由后拼接；
 * 位于障碍内的固定折点保留原位置并标记冲突；
 * 同锚点平行边按 line id 排序做垂直偏移，避免重叠。
 */
export function computeLineRoute(line: FlowLine, ctx: RoutingContext): ComputedRoute {
  const endpoints = resolveLineEndpoints(line, ctx);
  const fixedWaypoints = (line.waypoints ?? []).filter(w => w.fixed !== false);
  const baseDiagnostics: RouteDiagnostics = {
    lineId: line.id,
    from: {
      point: endpoints.from,
      dir: endpoints.fromDir,
      ...(endpoints.fromProxy ? { proxyGroupId: endpoints.fromProxy.groupId } : {}),
    },
    to: {
      point: endpoints.to,
      dir: endpoints.toDir,
      ...(endpoints.toProxy ? { proxyGroupId: endpoints.toProxy.groupId } : {}),
    },
    hidden: endpoints.hidden,
    obstacles: [],
    fixedWaypoints,
    conflicts: [],
    candidates: [],
    fallback: false,
    fallbackReason: null,
    inputHash: computeRouteInputHash(line, ctx),
    routeVersion: line.routeVersion ?? 0,
  };

  if (endpoints.hidden) {
    return { route: [], conflicts: [], routeFallback: false, hidden: true, diagnostics: baseDiagnostics };
  }

  const obstacles = buildObstaclesForLine(line, ctx);

  // 平行边偏移
  const parallels = ctx.lines
    .filter(
      l =>
        l.id !== line.id &&
        !ctx.hiddenLineIds.has(l.id) &&
        l.fromNodeId === line.fromNodeId &&
        l.fromAnchor === line.fromAnchor &&
        l.toNodeId === line.toNodeId &&
        l.toAnchor === line.toAnchor
    )
    .map(l => l.id);
  const parallelIds = [...parallels, line.id].sort();
  let effFrom = endpoints.from;
  let effTo = endpoints.to;
  let parallelOffset = 0;
  if (parallelIds.length > 1) {
    const rank = parallelIds.indexOf(line.id);
    parallelOffset = (rank - (parallelIds.length - 1) / 2) * PARALLEL_SPREAD;
    if (parallelOffset !== 0) {
      const perpFrom =
        endpoints.fromDir === 'left' || endpoints.fromDir === 'right'
          ? { x: 0, y: 1 }
          : { x: 1, y: 0 };
      const perpTo =
        endpoints.toDir === 'left' || endpoints.toDir === 'right'
          ? { x: 0, y: 1 }
          : { x: 1, y: 0 };
      effFrom = {
        x: endpoints.from.x + perpFrom.x * parallelOffset,
        y: endpoints.from.y + perpFrom.y * parallelOffset,
      };
      effTo = {
        x: endpoints.to.x + perpTo.x * parallelOffset,
        y: endpoints.to.y + perpTo.y * parallelOffset,
      };
    }
  }

  const conflicts: WaypointConflict[] = [];
  const conflictedKeys = new Set<string>();
  fixedWaypoints.forEach((wp, index) => {
    for (const o of obstacles) {
      if (pointInRect(wp, o)) {
        conflicts.push({ index, x: wp.x, y: wp.y, reason: 'inside-obstacle' });
        conflictedKeys.add(`${wp.x},${wp.y}`);
        break;
      }
    }
  });

  const seq: RoutePoint[] = [effFrom, ...fixedWaypoints, effTo];
  const allow = fixedWaypoints.filter(wp => conflictedKeys.has(`${wp.x},${wp.y}`));

  let route: RoutePoint[] = [];
  let routeFallback = false;
  let anySearchFailed = false;
  let anyStubBlocked = false;
  const candidates: RouteCandidate[] = [];

  for (let i = 0; i + 1 < seq.length; i++) {
    const startDir = i === 0 ? endpoints.fromDir : 'free';
    const endDir = i + 1 === seq.length - 1 ? endpoints.toDir : 'free';
    const allowForPair = allow.filter(
      v =>
        (v.x === seq[i].x && v.y === seq[i].y) ||
        (v.x === seq[i + 1].x && v.y === seq[i + 1].y)
    );
    const result = findOrthogonalPath({
      start: seq[i],
      startDir,
      end: seq[i + 1],
      endDir,
      obstacles,
      allowVertices: allowForPair,
      collectCandidates: true,
    });
    routeFallback = routeFallback || result.fallback;
    if (result.diagnostics) {
      anySearchFailed = anySearchFailed || result.diagnostics.searchFailed;
      anyStubBlocked =
        anyStubBlocked ||
        result.diagnostics.startStubBlocked ||
        result.diagnostics.endStubBlocked;
      const chosenSig = JSON.stringify(result.points);
      result.diagnostics.candidates.forEach(c => {
        if (candidates.length >= 8) return;
        candidates.push({
          segmentIndex: i,
          points: c.points,
          length: c.length,
          bends: c.bends,
          score: c.score,
          chosen: JSON.stringify(c.points) === chosenSig,
        });
      });
    }
    if (i === 0) {
      route = [...result.points];
    } else {
      route = [...route, ...result.points.slice(1)];
    }
  }

  // 平行边：把偏移后的起终点接回真实锚点（形成垂直小跳段）
  if (parallelOffset !== 0 && route.length >= 2) {
    route = [endpoints.from, ...route, endpoints.to];
  }

  // 端口封堵是降级的根因，优先于搜索失败报告
  const fallbackReason: RouteFallbackReason = !routeFallback
    ? null
    : anyStubBlocked
      ? 'port-blocked'
      : 'no-route';

  return {
    route,
    conflicts,
    routeFallback,
    hidden: false,
    diagnostics: {
      ...baseDiagnostics,
      obstacles: obstacles
        .map(o => ({
          id: o.id,
          kind: o.kind ?? 'node',
          x: o.x,
          y: o.y,
          width: o.width,
          height: o.height,
        }))
        // 障碍输出排序稳定，与节点数组顺序无关
        .sort((a, b) =>
          a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0
        ),
      conflicts,
      candidates,
      fallback: routeFallback,
      fallbackReason,
    },
  };
}

/** 线段（轴对齐或任意）是否与矩形相交（含接触），用于增量影响判定 */
function segmentIntersectsRect(a: RoutePoint, b: RoutePoint, r: Rect): boolean {
  const loX = Math.min(a.x, b.x);
  const hiX = Math.max(a.x, b.x);
  const loY = Math.min(a.y, b.y);
  const hiY = Math.max(a.y, b.y);
  if (hiX < r.x || loX > r.x + r.width || hiY < r.y || loY > r.y + r.height) {
    return false;
  }
  if (a.y === b.y || a.x === b.x) return true;
  // 非轴对齐线段（降级路径可能出现）：采样检测
  const steps = 24;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    if (p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height) {
      return true;
    }
  }
  return false;
}

/**
 * 增量重路由影响判定：
 * 仅当连线与移动节点关联，或其既有路径穿过“变化区域（旧框 ∪ 新框，含安全间距）”时才需要重算；
 * 其余连线的路径保持不变。
 */
export function computeAffectedLineIds(
  lines: FlowLine[],
  changedRects: Rect[],
  movedNodeIds: Set<string>
): string[] {
  const region = changedRects.map(r => inflateRect(r, ROUTE_MARGIN + ROUTE_CLEARANCE));
  const affected: string[] = [];

  const sorted = [...lines].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const line of sorted) {
    if (line.type !== 'polyline') continue;
    if (movedNodeIds.has(line.fromNodeId) || movedNodeIds.has(line.toNodeId)) {
      affected.push(line.id);
      continue;
    }
    const route = line.route;
    if (!route || route.length === 0) {
      affected.push(line.id);
      continue;
    }
    let hit = false;
    for (let i = 0; i + 1 < route.length && !hit; i++) {
      for (const r of region) {
        if (segmentIntersectsRect(route[i], route[i + 1], r)) {
          hit = true;
          break;
        }
      }
    }
    // 端点区域（锚点）在变化区内也算受影响
    if (!hit && route.length > 0) {
      for (const p of [route[0], route[route.length - 1]]) {
        for (const r of region) {
          if (p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height) {
            hit = true;
            break;
          }
        }
        if (hit) break;
      }
    }
    if (hit) affected.push(line.id);
  }

  return affected;
}

/** djb2 字符串哈希（确定性） */
function djb2(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}

/**
 * 路由输入摘要：端点坐标/方向、代理端口、固定折点、平行边集合的行级决定性
 * 输入的确定性哈希。障碍环境不包含在内——障碍相关性由增量影响判定
 * （computeAffectedLineIds）负责，避免无关节点移动污染所有边的摘要与版本。
 */
export function computeRouteInputHash(line: FlowLine, ctx: RoutingContext): string {
  const endpoints = resolveLineEndpoints(line, ctx);
  const fixedWaypoints = (line.waypoints ?? []).filter(w => w.fixed !== false);

  let payload: unknown;
  if (endpoints.hidden) {
    payload = { hidden: true, w: fixedWaypoints.map(w => [w.x, w.y]) };
  } else {
    const parallelIds = ctx.lines
      .filter(
        l =>
          !ctx.hiddenLineIds.has(l.id) &&
          l.fromNodeId === line.fromNodeId &&
          l.fromAnchor === line.fromAnchor &&
          l.toNodeId === line.toNodeId &&
          l.toAnchor === line.toAnchor
      )
      .map(l => l.id)
      .sort();

    payload = {
      f: [endpoints.from.x, endpoints.from.y],
      fd: endpoints.fromDir,
      t: [endpoints.to.x, endpoints.to.y],
      td: endpoints.toDir,
      fp: endpoints.fromProxy?.groupId ?? null,
      tp: endpoints.toProxy?.groupId ?? null,
      w: fixedWaypoints.map(w => [w.x, w.y]),
      pr: parallelIds.indexOf(line.id),
      pn: parallelIds.length,
    };
  }
  return djb2(JSON.stringify(payload));
}

/** 找到路径上距目标点最近的段索引（用于在正确位置插入固定折点） */
export function findNearestSegmentIndex(route: RoutePoint[], point: RoutePoint): number {
  if (route.length < 2) return 0;
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i + 1 < route.length; i++) {
    const a = route[i];
    const b = route[i + 1];
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const lenSq = abx * abx + aby * aby;
    let t = 0;
    if (lenSq > 0) {
      t = clamp(((point.x - a.x) * abx + (point.y - a.y) * aby) / lenSq, 0, 1);
    }
    const px = a.x + abx * t;
    const py = a.y + aby * t;
    const d = Math.hypot(point.x - px, point.y - py);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}
