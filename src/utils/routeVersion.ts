/**
 * Collaborative routing version semantics.
 *
 * In a multi-user session, edits (node moves, group collapse toggles, fixed
 * waypoint changes) can arrive out of order, be duplicated, or race with the
 * asynchronous results of a previous routing pass. This module provides the
 * deterministic merge + versioning rules that make the final state independent
 * of arrival order:
 *
 *   1. Operations carry (seq, opId, entity). They are de-duplicated by opId and
 *      sorted by (seq, opId), then replayed with entity-level last-writer-wins
 *      (LWW) — so any permutation of the same operation set folds to one state.
 *   2. Routing is then recomputed deterministically (reusing the untouched
 *      engine from `pathfinding.ts` / `routing.ts`). Obstacle set, safety
 *      padding and the deterministic degradation rule are NOT changed here.
 *   3. Each edge stores routeInputHash / routeVersion / waypointVersion /
 *      pathHash. `routeVersion` bumps only when the path actually changes;
 *      `waypointVersion` bumps only when fixed waypoints change. Edges whose own
 *      inputs are unchanged keep their versions (no spurious version churn).
 *   4. A stale asynchronous routing result is rejected if the edge's
 *      routeInputHash has moved on since the ticket was issued, so an old async
 *      result can never overwrite a newer edit.
 *
 * The module is pure and deterministic so it can be unit-tested directly.
 */
import { FlowNode, FlowLine, NodeGroup } from '@/types';
import {
  buildContext,
  routeLine,
  computeRouteInputHash,
  computePathHash,
  computeAffectedLineIds,
} from '@/utils/routing';
import { DEFAULT_PADDING, DEFAULT_EGRESS } from '@/utils/pathfinding';

export type OpKind = 'moveNode' | 'toggleCollapse' | 'setWaypoints';

export interface BaseOp {
  /** Globally unique operation id (used for de-duplication). */
  opId: string;
  /** Logical clock / sequence number (primary sort key). */
  seq: number;
  kind: OpKind;
}

export interface MoveNodeOp extends BaseOp {
  kind: 'moveNode';
  nodeId: string;
  x: number;
  y: number;
}

export interface ToggleCollapseOp extends BaseOp {
  kind: 'toggleCollapse';
  groupId: string;
  /** Absolute target state (not a relative toggle) so replays are idempotent. */
  isCollapsed: boolean;
}

export interface SetWaypointsOp extends BaseOp {
  kind: 'setWaypoints';
  lineId: string;
  waypoints: { x: number; y: number }[];
}

export type RouteOp = MoveNodeOp | ToggleCollapseOp | SetWaypointsOp;

export interface DiagramSlice {
  nodes: FlowNode[];
  groups: NodeGroup[];
  lines: FlowLine[];
}

/**
 * De-duplicate operations by opId (last occurrence wins for identical opId) and
 * sort by (seq, opId). This ordering is total and stable, so any arrival order
 * of the same operation multiset yields the identical replay sequence.
 */
export function normalizeOps(ops: RouteOp[]): RouteOp[] {
  const byId = new Map<string, RouteOp>();
  for (const op of ops) byId.set(op.opId, op);
  const unique = Array.from(byId.values());
  unique.sort((a, b) => {
    if (a.seq !== b.seq) return a.seq - b.seq;
    return a.opId < b.opId ? -1 : a.opId > b.opId ? 1 : 0;
  });
  return unique;
}

/**
 * Replay normalized operations onto a diagram slice using entity-level LWW.
 * Because operations are sorted by (seq, opId), the last write to each entity
 * is deterministic regardless of original arrival order.
 */
export function applyOps(base: DiagramSlice, ops: RouteOp[]): DiagramSlice {
  const normalized = normalizeOps(ops);

  const nodePos = new Map<string, { x: number; y: number }>();
  const groupCollapse = new Map<string, boolean>();
  const lineWaypoints = new Map<string, { x: number; y: number }[]>();

  for (const op of normalized) {
    switch (op.kind) {
      case 'moveNode':
        nodePos.set(op.nodeId, { x: op.x, y: op.y });
        break;
      case 'toggleCollapse':
        groupCollapse.set(op.groupId, op.isCollapsed);
        break;
      case 'setWaypoints':
        // Store a copy so callers can't mutate our result.
        lineWaypoints.set(op.lineId, op.waypoints.map((p) => ({ x: p.x, y: p.y })));
        break;
    }
  }

  const nodes = base.nodes.map((n) => {
    const p = nodePos.get(n.id);
    return p ? { ...n, x: p.x, y: p.y } : n;
  });

  // Group collapse also mirrors onto member nodes' isCollapsed flag, matching
  // the store's toggleGroupCollapse behaviour.
  const collapseByGroup = new Map<string, boolean>();
  const groups = base.groups.map((g) => {
    if (groupCollapse.has(g.id)) {
      const isCollapsed = groupCollapse.get(g.id)!;
      collapseByGroup.set(g.id, isCollapsed);
      return { ...g, isCollapsed };
    }
    return g;
  });
  const memberCollapse = new Map<string, boolean>();
  for (const g of groups) {
    if (collapseByGroup.has(g.id)) {
      for (const nid of g.nodeIds) memberCollapse.set(nid, collapseByGroup.get(g.id)!);
    }
  }

  const nodes2 = nodes.map((n) =>
    memberCollapse.has(n.id) ? { ...n, isCollapsed: memberCollapse.get(n.id)! } : n
  );

  const lines = base.lines.map((l) => {
    if (lineWaypoints.has(l.id)) {
      const next = lineWaypoints.get(l.id)!;
      // waypointVersion bumps only when the fixed waypoints actually change.
      // Because ops are collapsed by LWW before this point, the comparison is
      // order-independent: any permutation yields the same `next`.
      if (waypointsEqual(l.waypoints, next)) return l;
      return { ...l, waypoints: next, waypointVersion: (l.waypointVersion ?? 0) + 1 };
    }
    return l;
  });

  return { nodes: nodes2, groups, lines };
}

/**
 * Recompute routing for every edge and assign version fields. Compared with the
 * previous line list:
 *   - routeInputHash is always refreshed (cheap, deterministic);
 *   - routeVersion bumps only when pathHash changes;
 *   - waypointVersion is bumped upstream in applyOps (only on real changes);
 *   - an edge whose path hash is unchanged keeps its routeVersion.
 */
export function assignVersions(
  slice: DiagramSlice,
  padding = DEFAULT_PADDING,
  egress = DEFAULT_EGRESS
): FlowLine[] {
  const ctx = buildContext(slice.nodes, slice.groups, slice.lines, padding, egress);
  return slice.lines.map((line) => assignVersionForLine(line, ctx, slice.lines));
}

function serializeWaypoints(wps?: { x: number; y: number }[]): string {
  if (!wps || wps.length === 0) return '';
  return wps.map((p) => `${Math.round(p.x * 1000) / 1000},${Math.round(p.y * 1000) / 1000}`).join(';');
}

function waypointsEqual(a?: { x: number; y: number }[], b?: { x: number; y: number }[]): boolean {
  return serializeWaypoints(a) === serializeWaypoints(b);
}

/** Assign versioned routing for one edge against a prebuilt context. */
function assignVersionForLine(line: FlowLine, ctx: ReturnType<typeof buildContext>, lines: FlowLine[]): FlowLine {
  const { routePoints, conflictWaypoints, degraded } = routeLine(line, ctx, lines);
  const routeInputHash = computeRouteInputHash(line, ctx, lines);
  const pathHash = computePathHash({ routePoints, conflictWaypoints, degraded });
  const prevRouteVersion = line.routeVersion ?? 0;
  const rtVersion = line.pathHash === pathHash ? prevRouteVersion : prevRouteVersion + 1;
  return {
    ...line,
    routePoints,
    conflictWaypoints,
    degraded,
    routeInputHash,
    pathHash,
    routeVersion: rtVersion,
    waypointVersion: line.waypointVersion ?? 0,
  };
}

/**
 * Incremental, version-aware re-routing after a node/group move. Only edges
 * whose bounding box is affected by the changed nodes are recomputed; every
 * other edge keeps its exact object (referential identity) AND its version
 * fields, so unrelated edges never show a version change.
 */
export function assignVersionsIncremental(
  prevNodes: FlowNode[],
  nextSlice: DiagramSlice,
  padding = DEFAULT_PADDING,
  egress = DEFAULT_EGRESS
): FlowLine[] {
  const affected = computeAffectedLineIds(prevNodes, nextSlice.nodes, nextSlice.groups, nextSlice.lines, padding);
  if (affected.size === 0) return nextSlice.lines;
  const ctx = buildContext(nextSlice.nodes, nextSlice.groups, nextSlice.lines, padding, egress);
  return nextSlice.lines.map((line) =>
    affected.has(line.id) ? assignVersionForLine(line, ctx, nextSlice.lines) : line
  );
}

/**
 * End-to-end: merge a set of (possibly out-of-order / duplicated) operations
 * onto a base slice and produce a fully-versioned, routed result. Deterministic
 * for any permutation of the same operation multiset.
 */
export function mergeAndRoute(
  base: DiagramSlice,
  ops: RouteOp[],
  padding = DEFAULT_PADDING,
  egress = DEFAULT_EGRESS
): DiagramSlice {
  const applied = applyOps(base, ops);
  const lines = assignVersions(applied, padding, egress);
  return { nodes: applied.nodes, groups: applied.groups, lines };
}

/**
 * A ticket captures the routeInputHash of a set of edges at the moment an async
 * routing job was dispatched. When the job resolves, its result is only applied
 * to edges whose current routeInputHash still matches the ticket – guaranteeing
 * a stale async result can never overwrite a newer edit.
 */
export interface RouteTicket {
  /** edge id -> routeInputHash captured at dispatch time. */
  inputHashes: Record<string, string>;
}

export function issueTicket(lines: FlowLine[]): RouteTicket {
  const inputHashes: Record<string, string> = {};
  for (const l of lines) {
    if (l.routeInputHash !== undefined) inputHashes[l.id] = l.routeInputHash;
  }
  return { inputHashes };
}

/**
 * Apply an async routing result under a ticket. For each incoming edge, accept
 * it only if the current edge's routeInputHash equals the ticket's captured
 * hash (i.e. no newer edit landed meanwhile). Otherwise keep the current edge.
 */
export function applyAsyncResult(
  current: FlowLine[],
  incoming: FlowLine[],
  ticket: RouteTicket
): { lines: FlowLine[]; rejected: string[] } {
  const incomingById = new Map(incoming.map((l) => [l.id, l]));
  const rejected: string[] = [];
  const lines = current.map((cur) => {
    const inc = incomingById.get(cur.id);
    if (!inc) return cur;
    const captured = ticket.inputHashes[cur.id];
    // Accept only if nothing changed the edge's inputs since dispatch.
    if (captured !== undefined && captured === cur.routeInputHash) {
      return inc;
    }
    rejected.push(cur.id);
    return cur;
  });
  return { lines, rejected };
}
