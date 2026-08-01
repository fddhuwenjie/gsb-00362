/**
 * Diagram-level routing orchestration.
 *
 * Turns the diagram model (nodes / groups / lines) into obstacle sets and port
 * geometry, then drives the deterministic orthogonal router in
 * `pathfinding.ts`. Handles:
 *   - obstacle padding for nodes, edge labels and group frames
 *   - collapsed-group proxy ports (nested groups included)
 *   - self-loops and parallel edges
 *   - user fixed waypoints (segment-wise routing + conflict marking)
 *   - incremental re-routing (only edges whose bounding box is affected)
 *
 * Every function here is pure so it can be unit-tested and produces
 * deterministic output for identical input.
 */
import { FlowNode, FlowLine, NodeGroup, AnchorPosition } from '@/types';
import {
  Point,
  Obstacle,
  Rect,
  Dir,
  RouteResult,
  RouteTrace,
  CandidateRoute,
  DegradeReason,
  routeOrthogonal,
  anchorToDir,
  pointInRect,
  simplifyOrthogonal,
  countBends,
  pathLength,
  DEFAULT_PADDING,
  DEFAULT_EGRESS,
} from '@/utils/pathfinding';

/** One resolved endpoint of an edge, as the router actually used it. */
export interface EndpointDiagnostic {
  nodeId: string;
  /** The anchor requested on the model. */
  requestedAnchor: AnchorPosition;
  /** The anchor actually used (may differ when a collapsed proxy is used). */
  usedAnchor: AnchorPosition;
  /** Obstacle id excluded for this endpoint (node id or `group:<id>`). */
  excludeId: string;
  /** True when the endpoint collapsed onto a group proxy port. */
  isProxy: boolean;
  /** The proxy group id, when `isProxy`. */
  proxyGroupId?: string;
  /** The port point in model coordinates. */
  point: Point;
}

/**
 * Full explanation of how a single edge was routed. Every field is captured
 * from the actual routing pass (never re-derived) so the UI can display exactly
 * what produced the stored path.
 */
export interface LineRoutingDiagnostics {
  lineId: string;
  from: EndpointDiagnostic;
  to: EndpointDiagnostic;
  /** Ids of every obstacle the search considered for this edge (sorted). */
  obstacleIds: string[];
  /** Safety padding + egress that were in force. */
  padding: number;
  egress: number;
  /** Parallel-edge lane assignment. */
  parallel: { index: number; total: number; laneOffset: number };
  /** Fixed waypoints and which of them landed in an obstacle (conflicts). */
  fixedWaypoints: Point[];
  conflictWaypoints: number[];
  /** Candidate routes evaluated by the actual A* search (chosen flagged). */
  candidates: CandidateRoute[];
  /** Present only when the route degraded. */
  degradeReason?: DegradeReason;
  degraded: boolean;
  /** Kind of edge, for display. */
  kind: 'normal' | 'self-loop' | 'unresolved';
  /** Search statistics from the real run. */
  search?: { iterations: number; expanded: number; gridSize: { x: number; y: number } };
  /** The resulting path (same array stored on the line). */
  routePoints: Point[];
}

/** All per-edge diagnostics for one routing pass, keyed by line id. */
export type RouteDiagnostics = Record<string, LineRoutingDiagnostics>;

/** Approximate on-screen size of a collapsed group header, in model units. */
export const COLLAPSED_GROUP_HEIGHT = 38;
/** Half-size of the box used to model an edge label as an obstacle. */
const LABEL_HALF_WIDTH = 32;
const LABEL_HALF_HEIGHT = 14;
/** Perpendicular lane spacing used to fan out parallel edges. */
const PARALLEL_LANE = 14;

export interface RoutingContext {
  nodes: Map<string, FlowNode>;
  groups: NodeGroup[];
  /** Obstacles shared by all edges (nodes + group frames). */
  baseObstacles: Obstacle[];
  /** Label obstacles keyed by the owning line id. */
  labelObstacles: Map<string, Obstacle>;
  padding: number;
  egress: number;
}

function nodeRect(n: FlowNode): Rect {
  return { x: n.x, y: n.y, width: n.width, height: n.height };
}

export function anchorPoint(rect: Rect, anchor: AnchorPosition): Point {
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  switch (anchor) {
    case 'top':
      return { x: cx, y: rect.y };
    case 'right':
      return { x: rect.x + rect.width, y: cy };
    case 'bottom':
      return { x: cx, y: rect.y + rect.height };
    case 'left':
      return { x: rect.x, y: cy };
  }
}

/** Collapsed-group box (small header rectangle) in model coordinates. */
export function collapsedGroupRect(g: NodeGroup): Rect {
  return { x: g.x, y: g.y, width: g.width, height: COLLAPSED_GROUP_HEIGHT };
}

/**
 * Returns the outermost collapsed group that hides the given node, or null.
 * Walks the parent-group chain so a node inside a nested collapsed group
 * resolves to the top-most collapsed ancestor.
 */
export function collapsedAncestor(
  nodeId: string,
  groups: NodeGroup[]
): NodeGroup | null {
  const byId = new Map(groups.map((g) => [g.id, g]));
  // Groups that directly contain the node.
  let containing = groups.filter((g) => g.nodeIds.includes(nodeId));
  let outermost: NodeGroup | null = null;
  for (const start of containing) {
    let cur: NodeGroup | undefined = start;
    // Walk up to the top-most collapsed group in this chain.
    while (cur) {
      if (cur.isCollapsed) outermost = pickOuter(outermost, cur);
      cur = cur.parentGroupId ? byId.get(cur.parentGroupId) : undefined;
    }
  }
  return outermost;
}

function pickOuter(a: NodeGroup | null, b: NodeGroup): NodeGroup {
  if (!a) return b;
  // Larger area => more "outer"; tie-break on id for determinism.
  const areaA = a.width * a.height;
  const areaB = b.width * b.height;
  if (areaB > areaA) return b;
  if (areaB < areaA) return a;
  return a.id <= b.id ? a : b;
}

interface Endpoint {
  /** Rect the port sits on (node or collapsed-group box). */
  rect: Rect;
  /** Obstacle id to exclude from collision (so the port isn't self-blocked). */
  excludeId: string;
  anchor: AnchorPosition;
}

/**
 * Resolve a line endpoint to a concrete rect + anchor, collapsing to a stable
 * proxy port on the collapsed-group box when the node is hidden.
 */
export function resolveEndpoint(
  nodeId: string,
  anchor: AnchorPosition,
  otherCenter: Point,
  ctx: RoutingContext
): Endpoint | null {
  const collapsed = collapsedAncestor(nodeId, ctx.groups);
  if (collapsed) {
    const rect = collapsedGroupRect(collapsed);
    const proxyAnchor = nearestAnchor(rect, otherCenter);
    return { rect, excludeId: `group:${collapsed.id}`, anchor: proxyAnchor };
  }
  const node = ctx.nodes.get(nodeId);
  if (!node) return null;
  return { rect: nodeRect(node), excludeId: nodeId, anchor };
}

export function nearestAnchor(rect: Rect, target: Point): AnchorPosition {
  const anchors: AnchorPosition[] = ['top', 'right', 'bottom', 'left'];
  let best: AnchorPosition = 'right';
  let bestD = Infinity;
  for (const a of anchors) {
    const p = anchorPoint(rect, a);
    const d = Math.abs(p.x - target.x) + Math.abs(p.y - target.y);
    if (d < bestD) {
      bestD = d;
      best = a;
    }
  }
  return best;
}

export function rectCenter(r: Rect): Point {
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}

/** Estimate the label rect for a line, centred on the current route midpoint. */
export function labelRect(center: Point): Obstacle {
  return {
    id: 'label',
    x: center.x - LABEL_HALF_WIDTH,
    y: center.y - LABEL_HALF_HEIGHT,
    width: LABEL_HALF_WIDTH * 2,
    height: LABEL_HALF_HEIGHT * 2,
  };
}

/**
 * Build the shared routing context: node + group-frame obstacles and per-line
 * label obstacles. Collapsed groups contribute their header box (and hide their
 * members); expanded groups contribute their full frame.
 */
export function buildContext(
  nodes: FlowNode[],
  groups: NodeGroup[],
  lines: FlowLine[],
  padding = DEFAULT_PADDING,
  egress = DEFAULT_EGRESS
): RoutingContext {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const hidden = hiddenNodeIds(groups);

  const baseObstacles: Obstacle[] = [];
  for (const n of nodes) {
    if (hidden.has(n.id)) continue;
    baseObstacles.push({ id: n.id, x: n.x, y: n.y, width: n.width, height: n.height });
  }
  for (const g of groups) {
    if (g.isCollapsed) {
      const r = collapsedGroupRect(g);
      baseObstacles.push({ id: `group:${g.id}`, ...r });
    }
  }

  const labelObstacles = new Map<string, Obstacle>();
  for (const line of lines) {
    if (!line.label) continue;
    const center = lineMidpointEstimate(line, nodeMap, groups);
    if (center) {
      const lr = labelRect(center);
      labelObstacles.set(line.id, { ...lr, id: `label:${line.id}` });
    }
  }

  return { nodes: nodeMap, groups, baseObstacles, labelObstacles, padding, egress };
}

/** Node ids hidden because they belong to a collapsed (possibly nested) group. */
export function hiddenNodeIds(groups: NodeGroup[]): Set<string> {
  const hidden = new Set<string>();
  for (const g of groups) {
    if (collapsedAncestorGroup(g, groups)) {
      for (const id of g.nodeIds) hidden.add(id);
    }
  }
  return hidden;
}

function collapsedAncestorGroup(g: NodeGroup, groups: NodeGroup[]): boolean {
  const byId = new Map(groups.map((x) => [x.id, x]));
  let cur: NodeGroup | undefined = g;
  while (cur) {
    if (cur.isCollapsed) return true;
    cur = cur.parentGroupId ? byId.get(cur.parentGroupId) : undefined;
  }
  return false;
}

function lineMidpointEstimate(
  line: FlowLine,
  nodeMap: Map<string, FlowNode>,
  groups: NodeGroup[]
): Point | null {
  const from = nodeMap.get(line.fromNodeId);
  const to = nodeMap.get(line.toNodeId);
  const fromRect = from ? nodeRect(from) : collapsedRectFor(line.fromNodeId, groups);
  const toRect = to ? nodeRect(to) : collapsedRectFor(line.toNodeId, groups);
  if (!fromRect || !toRect) return null;
  const a = rectCenter(fromRect);
  const b = rectCenter(toRect);
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function collapsedRectFor(nodeId: string, groups: NodeGroup[]): Rect | null {
  const g = collapsedAncestor(nodeId, groups);
  return g ? collapsedGroupRect(g) : null;
}

/** Ordinal (0-based) of a line among the parallel edges sharing its endpoints. */
export function parallelIndex(line: FlowLine, lines: FlowLine[]): { index: number; total: number } {
  const keyOf = (l: FlowLine) => {
    const a = l.fromNodeId;
    const b = l.toNodeId;
    return a <= b ? `${a}|${b}` : `${b}|${a}`;
  };
  const k = keyOf(line);
  const group = lines.filter((l) => keyOf(l) === k).sort((p, q) => (p.id < q.id ? -1 : p.id > q.id ? 1 : 0));
  const index = group.findIndex((l) => l.id === line.id);
  return { index, total: group.length };
}

/** Deterministic self-loop route: exits the port, loops out and re-enters. */
export function selfLoopRoute(rect: Rect, laneOffset: number): RouteResult {
  const size = 30 + laneOffset;
  const right = rect.x + rect.width;
  const top = rect.y;
  const start: Point = { x: right, y: top + rect.height * 0.3 };
  const end: Point = { x: right, y: top + rect.height * 0.7 };
  const points: Point[] = [
    start,
    { x: right + size, y: start.y },
    { x: right + size, y: end.y },
    end,
  ];
  const simplified = simplifyOrthogonal(points);
  return { points: simplified, bends: countBends(simplified), length: pathLength(simplified), degraded: false };
}

/**
 * Route a single line deterministically. Honours fixed waypoints (routing each
 * segment independently so only movable segments adapt) and marks waypoints
 * that fall inside an obstacle as conflicts.
 *
 * When `diagOut` is supplied, a full `LineRoutingDiagnostics` is captured from
 * the *actual* routing run and written to `diagOut.value`. Collecting
 * diagnostics never changes the chosen path.
 */
export function routeLine(
  line: FlowLine,
  ctx: RoutingContext,
  lines: FlowLine[],
  diagOut?: { value?: LineRoutingDiagnostics }
): { routePoints: Point[]; conflictWaypoints: number[]; degraded: boolean } {
  const collect = diagOut !== undefined;
  const fromCenter = endpointCenter(line.fromNodeId, line.fromAnchor, ctx);
  const toCenter = endpointCenter(line.toNodeId, line.toAnchor, ctx);
  if (!fromCenter || !toCenter) {
    if (collect) diagOut!.value = unresolvedDiagnostic(line);
    return { routePoints: [], conflictWaypoints: [], degraded: false };
  }

  const fromEnd = resolveEndpoint(line.fromNodeId, line.fromAnchor, toCenter, ctx);
  const toEnd = resolveEndpoint(line.toNodeId, line.toAnchor, fromCenter, ctx);
  if (!fromEnd || !toEnd) {
    if (collect) diagOut!.value = unresolvedDiagnostic(line);
    return { routePoints: [], conflictWaypoints: [], degraded: false };
  }

  const { index, total } = parallelIndex(line, lines);
  const laneOffset = total > 1 ? (index - (total - 1) / 2) * PARALLEL_LANE : 0;

  const fromDiag = endpointDiag(line.fromNodeId, line.fromAnchor, fromEnd);
  const toDiag = endpointDiag(line.toNodeId, line.toAnchor, toEnd);

  // Self-loop (same effective endpoint).
  if (fromEnd.excludeId === toEnd.excludeId) {
    const res = selfLoopRoute(fromEnd.rect, Math.abs(laneOffset) + index * PARALLEL_LANE);
    if (collect) {
      diagOut!.value = {
        lineId: line.id,
        from: fromDiag,
        to: toDiag,
        obstacleIds: [],
        padding: ctx.padding,
        egress: ctx.egress,
        parallel: { index, total, laneOffset },
        fixedWaypoints: (line.waypoints ?? []).map((p) => ({ ...p })),
        conflictWaypoints: [],
        candidates: [],
        degraded: res.degraded,
        kind: 'self-loop',
        routePoints: res.points,
      };
    }
    return { routePoints: res.points, conflictWaypoints: [], degraded: res.degraded };
  }

  const startPoint = anchorPoint(fromEnd.rect, fromEnd.anchor);
  const endPoint = anchorPoint(toEnd.rect, toEnd.anchor);
  const startDir = anchorToDir(fromEnd.anchor);
  const endDir = anchorToDir(toEnd.anchor);

  // Parallel edges fan out by shifting the port perpendicular to its direction.
  const shiftedStart = shiftPerp(startPoint, startDir, laneOffset);
  const shiftedEnd = shiftPerp(endPoint, endDir, laneOffset);

  // Obstacles: base minus the two endpoints, plus every other line's label.
  const obstacles: Obstacle[] = ctx.baseObstacles.filter(
    (o) => o.id !== fromEnd.excludeId && o.id !== toEnd.excludeId
  );
  for (const [lid, lo] of ctx.labelObstacles) {
    if (lid !== line.id) obstacles.push(lo);
  }
  const obstacleIds = obstacles.map((o) => o.id).sort();

  const egress = ctx.egress;

  const waypoints = line.waypoints ?? [];
  if (waypoints.length === 0) {
    const res = routeOrthogonal(shiftedStart, startDir, shiftedEnd, endDir, obstacles, {
      padding: ctx.padding,
      egress,
      collectDiagnostics: collect,
    });
    if (collect) {
      diagOut!.value = buildLineDiag(line, fromDiag, toDiag, obstacleIds, ctx, {
        index, total, laneOffset,
      }, [], [], res, res.trace, res.points);
    }
    return { routePoints: res.points, conflictWaypoints: [], degraded: res.degraded };
  }

  // Fixed waypoints: route piecewise start -> wp0 -> ... -> end.
  const conflict: number[] = [];
  const paddedObstacles = obstacles.map((o) => ({
    x: o.x - ctx.padding,
    y: o.y - ctx.padding,
    width: o.width + ctx.padding * 2,
    height: o.height + ctx.padding * 2,
  }));
  waypoints.forEach((wp, i) => {
    if (paddedObstacles.some((r) => pointInRect(wp, r))) conflict.push(i);
  });

  const stops: Point[] = [shiftedStart, ...waypoints, shiftedEnd];
  // A real port direction only exists at the two endpoints; waypoints have none.
  const stopDirs: (Dir | null)[] = [startDir, ...waypoints.map(() => null), endDir];

  let degraded = false;
  const assembled: Point[] = [shiftedStart];
  // For segmented (fixed-waypoint) edges we surface the trace of the FIRST
  // segment as representative candidate data.
  let firstTrace: RouteTrace | undefined;
  let firstReason: DegradeReason | undefined;
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    const aDir = stopDirs[i] ?? dirToward(a, b);
    const bDir = stopDirs[i + 1] ?? dirToward(b, a);
    // Only apply an egress stub at real ports; fixed waypoints are hit exactly.
    const seg = routeOrthogonal(a, aDir, b, bDir, obstacles, {
      padding: ctx.padding,
      egressStart: stopDirs[i] ? egress : 0,
      egressEnd: stopDirs[i + 1] ? egress : 0,
      collectDiagnostics: collect,
    });
    if (seg.degraded) degraded = true;
    if (collect && i === 0) firstTrace = seg.trace;
    if (collect && seg.trace?.degradeReason && !firstReason) firstReason = seg.trace.degradeReason;
    // Append the segment (skip the duplicated first point).
    for (let k = 1; k < seg.points.length; k++) assembled.push(seg.points[k]);
  }

  const routePoints = simplifyOrthogonal(assembled);
  if (collect) {
    diagOut!.value = buildLineDiag(
      line, fromDiag, toDiag, obstacleIds, ctx,
      { index, total, laneOffset },
      waypoints.map((p) => ({ ...p })), conflict,
      { degraded }, firstTrace, routePoints, firstReason
    );
  }
  return { routePoints, conflictWaypoints: conflict, degraded };
}

function endpointDiag(nodeId: string, requested: AnchorPosition, end: { rect: Rect; excludeId: string; anchor: AnchorPosition }): EndpointDiagnostic {
  const isProxy = end.excludeId.startsWith('group:');
  return {
    nodeId,
    requestedAnchor: requested,
    usedAnchor: end.anchor,
    excludeId: end.excludeId,
    isProxy,
    proxyGroupId: isProxy ? end.excludeId.slice('group:'.length) : undefined,
    point: anchorPoint(end.rect, end.anchor),
  };
}

function unresolvedDiagnostic(line: FlowLine): LineRoutingDiagnostics {
  const empty: EndpointDiagnostic = {
    nodeId: '',
    requestedAnchor: 'right',
    usedAnchor: 'right',
    excludeId: '',
    isProxy: false,
    point: { x: 0, y: 0 },
  };
  return {
    lineId: line.id,
    from: { ...empty, nodeId: line.fromNodeId, requestedAnchor: line.fromAnchor, usedAnchor: line.fromAnchor },
    to: { ...empty, nodeId: line.toNodeId, requestedAnchor: line.toAnchor, usedAnchor: line.toAnchor },
    obstacleIds: [],
    padding: 0,
    egress: 0,
    parallel: { index: 0, total: 1, laneOffset: 0 },
    fixedWaypoints: (line.waypoints ?? []).map((p) => ({ ...p })),
    conflictWaypoints: [],
    candidates: [],
    degraded: false,
    kind: 'unresolved',
    routePoints: [],
  };
}

function buildLineDiag(
  line: FlowLine,
  from: EndpointDiagnostic,
  to: EndpointDiagnostic,
  obstacleIds: string[],
  ctx: RoutingContext,
  parallel: { index: number; total: number; laneOffset: number },
  fixedWaypoints: Point[],
  conflictWaypoints: number[],
  res: { degraded: boolean },
  trace: RouteTrace | undefined,
  routePoints: Point[],
  degradeReasonOverride?: DegradeReason
): LineRoutingDiagnostics {
  return {
    lineId: line.id,
    from,
    to,
    obstacleIds,
    padding: ctx.padding,
    egress: ctx.egress,
    parallel,
    fixedWaypoints,
    conflictWaypoints,
    candidates: trace?.candidates ?? [],
    degradeReason: degradeReasonOverride ?? trace?.degradeReason,
    degraded: res.degraded,
    kind: 'normal',
    search: trace ? { iterations: trace.iterations, expanded: trace.expanded, gridSize: trace.gridSize } : undefined,
    routePoints,
  };
}



/** Deterministic 32-bit FNV-1a hash, rendered as an 8-char hex string. */
export function fnv1a(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    // 32-bit FNV prime multiply, kept in unsigned range.
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function roundPt(p: Point): string {
  // Round to 3 decimals so floating noise never perturbs the hash.
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return `${r(p.x)},${r(p.y)}`;
}

/**
 * Digest of the routing *inputs* for one edge: resolved endpoint rects/anchors
 * (which already fold in group-collapse proxy state), fixed waypoints and the
 * parallel-lane assignment. The obstacle environment is deliberately excluded –
 * spatial relevance is the job of incremental re-routing, not this hash. So two
 * edges whose own inputs are unchanged share the same routeInputHash even if a
 * far-away node moved.
 */
export function computeRouteInputHash(line: FlowLine, ctx: RoutingContext, lines: FlowLine[]): string {
  const fromCenter = endpointCenter(line.fromNodeId, line.fromAnchor, ctx);
  const toCenter = endpointCenter(line.toNodeId, line.toAnchor, ctx);
  const fromEnd = fromCenter && toCenter ? resolveEndpoint(line.fromNodeId, line.fromAnchor, toCenter, ctx) : null;
  const toEnd = fromCenter && toCenter ? resolveEndpoint(line.toNodeId, line.toAnchor, fromCenter, ctx) : null;
  const { index, total } = parallelIndex(line, lines);

  const parts: string[] = [];
  parts.push(`from:${fromEnd ? `${fromEnd.excludeId}|${fromEnd.anchor}|${roundPt({ x: fromEnd.rect.x, y: fromEnd.rect.y })}|${fromEnd.rect.width}x${fromEnd.rect.height}` : 'none'}`);
  parts.push(`to:${toEnd ? `${toEnd.excludeId}|${toEnd.anchor}|${roundPt({ x: toEnd.rect.x, y: toEnd.rect.y })}|${toEnd.rect.width}x${toEnd.rect.height}` : 'none'}`);
  parts.push(`lane:${index}/${total}`);
  const wps = line.waypoints ?? [];
  parts.push(`wp:${wps.map(roundPt).join(';')}`);
  return fnv1a(parts.join('||'));
}

/** Digest of the resulting geometry: route points + conflict + degraded flag. */
export function computePathHash(line: Pick<FlowLine, 'routePoints' | 'conflictWaypoints' | 'degraded'>): string {
  const pts = (line.routePoints ?? []).map(roundPt).join(';');
  const conflict = (line.conflictWaypoints ?? []).join(',');
  return fnv1a(`${pts}#${conflict}#${line.degraded ? 1 : 0}`);
}

/** Offset a point perpendicular to the given port direction. */
function shiftPerp(p: Point, dir: Dir, amount: number): Point {
  if (amount === 0) return p;
  // Horizontal ports (left/right) shift in y; vertical ports shift in x.
  if (dir === 'left' || dir === 'right') return { x: p.x, y: p.y + amount };
  return { x: p.x + amount, y: p.y };
}

function dirToward(a: Point, b: Point): Dir {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'right' : 'left';
  return dy >= 0 ? 'down' : 'up';
}

export function endpointCenter(nodeId: string, _anchor: AnchorPosition, ctx: RoutingContext): Point | null {
  const collapsed = collapsedAncestor(nodeId, ctx.groups);
  if (collapsed) return rectCenter(collapsedGroupRect(collapsed));
  const node = ctx.nodes.get(nodeId);
  return node ? rectCenter(nodeRect(node)) : null;
}

/**
 * Route every line. Returns a new lines array with `routePoints`,
 * `conflictWaypoints` and `degraded` populated. Deterministic for identical
 * input (lines are processed in a stable order).
 */
export function routeAllLines(
  nodes: FlowNode[],
  groups: NodeGroup[],
  lines: FlowLine[],
  padding = DEFAULT_PADDING,
  egress = DEFAULT_EGRESS
): FlowLine[] {
  const ctx = buildContext(nodes, groups, lines, padding, egress);
  return lines.map((line) => {
    const { routePoints, conflictWaypoints, degraded } = routeLine(line, ctx, lines);
    return { ...line, routePoints, conflictWaypoints, degraded };
  });
}

/**
 * Compute the full routing diagnostics for every line in one pass. This runs
 * the *same* engine as `routeAllLines`; the returned paths are byte-identical.
 * The map is keyed by line id.
 */
export function computeRouteDiagnostics(
  nodes: FlowNode[],
  groups: NodeGroup[],
  lines: FlowLine[],
  padding = DEFAULT_PADDING,
  egress = DEFAULT_EGRESS
): RouteDiagnostics {
  const ctx = buildContext(nodes, groups, lines, padding, egress);
  const out: RouteDiagnostics = {};
  for (const line of lines) {
    const box: { value?: LineRoutingDiagnostics } = {};
    routeLine(line, ctx, lines, box);
    if (box.value) out[line.id] = box.value;
  }
  return out;
}

/**
 * Explain a single line: recompute its diagnostics using the identical engine.
 * Used to lazily fill in an explanation for an edge whose diagnostics were not
 * captured yet (e.g. after loading an exported diagram).
 */
export function explainLine(
  lineId: string,
  nodes: FlowNode[],
  groups: NodeGroup[],
  lines: FlowLine[],
  padding = DEFAULT_PADDING,
  egress = DEFAULT_EGRESS
): LineRoutingDiagnostics | null {
  const line = lines.find((l) => l.id === lineId);
  if (!line) return null;
  const ctx = buildContext(nodes, groups, lines, padding, egress);
  const box: { value?: LineRoutingDiagnostics } = {};
  routeLine(line, ctx, lines, box);
  return box.value ?? null;
}


/**
 * Incremental re-routing: only recompute lines whose bounding region overlaps a
 * changed node's bounding box, or whose endpoints moved. Unaffected lines keep
 * their existing route object (referential identity preserved).
 */
export function routeAffectedLines(
  prevNodes: FlowNode[],
  nextNodes: FlowNode[],
  groups: NodeGroup[],
  lines: FlowLine[],
  padding = DEFAULT_PADDING,
  egress = DEFAULT_EGRESS
): FlowLine[] {
  const affected = computeAffectedLineIds(prevNodes, nextNodes, groups, lines, padding);
  if (affected.size === 0) return lines;
  const ctx = buildContext(nextNodes, groups, lines, padding, egress);
  return lines.map((line) => {
    if (!affected.has(line.id)) return line;
    const { routePoints, conflictWaypoints, degraded } = routeLine(line, ctx, lines);
    return { ...line, routePoints, conflictWaypoints, degraded };
  });
}

/**
 * The set of line ids whose route may have changed: any line touching a moved
 * node, or whose current route bounding box overlaps a moved node's swept area.
 */
export function computeAffectedLineIds(
  prevNodes: FlowNode[],
  nextNodes: FlowNode[],
  _groups: NodeGroup[],
  lines: FlowLine[],
  padding = DEFAULT_PADDING
): Set<string> {
  const prevMap = new Map(prevNodes.map((n) => [n.id, n]));
  const changedRects: Rect[] = [];
  const movedIds = new Set<string>();
  for (const n of nextNodes) {
    const prev = prevMap.get(n.id);
    if (!prev) {
      movedIds.add(n.id);
      changedRects.push(unionRect(nodeRect(n), nodeRect(n)));
      continue;
    }
    if (prev.x !== n.x || prev.y !== n.y || prev.width !== n.width || prev.height !== n.height) {
      movedIds.add(n.id);
      changedRects.push(unionRect(nodeRect(prev), nodeRect(n)));
    }
  }
  // Deleted nodes.
  const nextIds = new Set(nextNodes.map((n) => n.id));
  for (const p of prevNodes) {
    if (!nextIds.has(p.id)) {
      movedIds.add(p.id);
      changedRects.push(nodeRect(p));
    }
  }

  const affected = new Set<string>();
  if (changedRects.length === 0) return affected;
  const grown = changedRects.map((r) => growRect(r, padding * 2));

  for (const line of lines) {
    if (movedIds.has(line.fromNodeId) || movedIds.has(line.toNodeId)) {
      affected.add(line.id);
      continue;
    }
    const bbox = routeBoundingBox(line);
    if (bbox && grown.some((r) => rectsOverlap(bbox, r))) {
      affected.add(line.id);
    }
  }
  return affected;
}

function routeBoundingBox(line: FlowLine): Rect | null {
  const pts = line.routePoints;
  if (!pts || pts.length === 0) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function unionRect(a: Rect, b: Rect): Rect {
  const minX = Math.min(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxX = Math.max(a.x + a.width, b.x + b.width);
  const maxY = Math.max(a.y + a.height, b.y + b.height);
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function growRect(r: Rect, by: number): Rect {
  return { x: r.x - by, y: r.y - by, width: r.width + by * 2, height: r.height + by * 2 };
}

function rectsOverlap(a: Rect, b: Rect): boolean {
  return !(
    a.x + a.width < b.x ||
    b.x + b.width < a.x ||
    a.y + a.height < b.y ||
    b.y + b.height < a.y
  );
}

/** Convert a route polyline to an SVG path string. */
export function routeToSvgPath(points: Point[]): string {
  if (points.length === 0) return '';
  return `M ${points[0].x} ${points[0].y}` + points.slice(1).map((p) => ` L ${p.x} ${p.y}`).join('');
}

/** Midpoint of a route polyline, used to position the edge label. */
export function routeMidpoint(points: Point[]): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return points[0];
  const total = pathLength(points);
  let acc = 0;
  const half = total / 2;
  for (let i = 1; i < points.length; i++) {
    const seg = Math.abs(points[i].x - points[i - 1].x) + Math.abs(points[i].y - points[i - 1].y);
    if (acc + seg >= half) {
      const t = seg === 0 ? 0 : (half - acc) / seg;
      return {
        x: points[i - 1].x + (points[i].x - points[i - 1].x) * t,
        y: points[i - 1].y + (points[i].y - points[i - 1].y) * t,
      };
    }
    acc += seg;
  }
  return points[points.length - 1];
}
