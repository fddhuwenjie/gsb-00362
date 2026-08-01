import {
  FlowNode,
  FlowLine,
  NodeGroup,
  Diagram,
  Waypoint,
  LineRoutingVersions,
  RemoteOperation,
} from '@/types';
import {
  routeAllLines,
  routeAllLinesWithDiagnostics,
  rerouteAffectedLines,
  routeSingleLine,
  buildProxyMap,
  resolveLineForRender,
  canonicalLineKey,
  NODE_PAD,
  type Point,
  type Obstacle,
  type Rect,
  type RouteDiagnosticsData,
} from '@/utils/routing';

/**
 * Deterministic, dependency-free string hash (FNV-1a 32-bit, hex).
 * Used for routing-input fingerprints so that peers can agree on whether
 * the routing *input* for an edge has changed without comparing floats.
 */
export function hashString(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function roundCoord(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function canonicalNode(node: FlowNode): string {
  return [
    node.id,
    roundCoord(node.x),
    roundCoord(node.y),
    roundCoord(node.width),
    roundCoord(node.height),
    node.groupId || '',
    node.isCollapsed ? '1' : '0',
  ].join('|');
}

function canonicalGroup(group: NodeGroup): string {
  return [
    group.id,
    roundCoord(group.x),
    roundCoord(group.y),
    roundCoord(group.width),
    roundCoord(group.height),
    group.isCollapsed ? '1' : '0',
    group.parentGroupId || '',
    [...group.nodeIds].sort().join(','),
  ].join('|');
}

export function fixedWaypointKey(wp: Waypoint, index: number): string {
  if (wp.id) return wp.id;
  return `${index}:${roundCoord(wp.x)},${roundCoord(wp.y)}`;
}

function canonicalFixedWaypoints(waypoints: Waypoint[] | undefined): string {
  if (!waypoints || waypoints.length === 0) return '';
  return waypoints
    .filter((w) => w.fixed)
    .map((w, i) => {
      const key = w.id || `f${i}`;
      return `${key}=${roundCoord(w.x)},${roundCoord(w.y)}`;
    })
    .sort()
    .join(';');
}

export interface RoutingInput {
  lineId: string;
  fromNodeId: string;
  toNodeId: string;
  fromAnchor: string;
  toAnchor: string;
  type: string;
  label: string;
  fromNode: string;
  toNode: string;
  fromAncestorGroups: string;
  toAncestorGroups: string;
  relevantObstacles: string;
  collapsedGroups: string;
  fixedWaypoints: string;
  parallelKey: string;
  parallelLane: string;
}

/**
 * Builds the routing input that actually affects a single edge's auto path.
 * Only obstacles that can intersect a generously padded bounding box around
 * the line's current route are included, so unrelated far-away edits do NOT
 * change this edge's input hash (preserving version stability).
 */
export function buildRoutingInput(
  line: FlowLine,
  nodes: FlowNode[],
  groups: NodeGroup[],
  allLines: FlowLine[]
): RoutingInput {
  const fromNode = nodes.find((n) => n.id === line.fromNodeId);
  const toNode = nodes.find((n) => n.id === line.toNodeId);

  const resolved = resolveLineForRender(line, nodes, groups);
  const pts = resolved.points.length > 0
    ? resolved.points
    : [
        { x: fromNode?.x ?? 0, y: fromNode?.y ?? 0 },
        { x: toNode?.x ?? 0, y: toNode?.y ?? 0 },
      ];

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const PAD = 220;
  const routeRect: Rect = {
    left: minX - PAD,
    right: maxX + PAD,
    top: minY - PAD,
    bottom: maxY + PAD,
  };

  const fromGroupIds = ancestorGroupIds(line.fromNodeId, nodes, groups);
  const toGroupIds = ancestorGroupIds(line.toNodeId, nodes, groups);
  const excluded = new Set<string>([line.fromNodeId, line.toNodeId, ...fromGroupIds, ...toGroupIds]);

  const relevantObstacles: string[] = [];
  for (const node of nodes) {
    if (excluded.has(node.id)) continue;
    const r: Rect = {
      left: node.x - NODE_PAD,
      right: node.x + node.width + NODE_PAD,
      top: node.y - NODE_PAD,
      bottom: node.y + node.height + NODE_PAD,
    };
    if (rectsIntersect(r, routeRect)) {
      relevantObstacles.push(`n:${canonicalNode(node)}`);
    }
  }

  const collapsedGroups: string[] = [];
  for (const group of groups) {
    if (!group.isCollapsed) continue;
    const h = 38;
    const r: Rect = {
      left: group.x - 8,
      right: group.x + group.width + 8,
      top: group.y - 8,
      bottom: group.y + h + 8,
    };
    if (rectsIntersect(r, routeRect) || fromGroupIds.includes(group.id) || toGroupIds.includes(group.id)) {
      collapsedGroups.push(`g:${canonicalGroup(group)}`);
    }
  }

  const key = canonicalLineKey(line);
  const siblings = allLines
    .filter((l) => l.id !== line.id && canonicalLineKey(l) === key && l.type === 'polyline')
    .map((l) => l.id)
    .sort();
  const laneIndex = [...siblings, line.id].sort().indexOf(line.id);

  return {
    lineId: line.id,
    fromNodeId: line.fromNodeId,
    toNodeId: line.toNodeId,
    fromAnchor: line.fromAnchor,
    toAnchor: line.toAnchor,
    type: line.type,
    label: line.label,
    fromNode: fromNode ? canonicalNode(fromNode) : '',
    toNode: toNode ? canonicalNode(toNode) : '',
    fromAncestorGroups: [...fromGroupIds].sort().join(','),
    toAncestorGroups: [...toGroupIds].sort().join(','),
    relevantObstacles: relevantObstacles.sort().join(';'),
    collapsedGroups: collapsedGroups.sort().join(';'),
    fixedWaypoints: canonicalFixedWaypoints(line.waypoints),
    parallelKey: key,
    parallelLane: `${laneIndex}/${siblings.length + 1}`,
  };
}

function ancestorGroupIds(nodeId: string, nodes: FlowNode[], groups: NodeGroup[]): string[] {
  const result = new Set<string>();
  const node = nodes.find((n) => n.id === nodeId);
  let cur = node?.groupId;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    result.add(cur);
    const g = groups.find((x) => x.id === cur);
    cur = g?.parentGroupId;
  }
  for (const g of groups) {
    if (g.nodeIds.includes(nodeId)) result.add(g.id);
  }
  return [...result];
}

function rectsIntersect(a: Rect, b: Rect): boolean {
  return !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom);
}

export function hashRoutingInput(input: RoutingInput): string {
  const ordered = [
    input.fromNodeId,
    input.toNodeId,
    input.fromAnchor,
    input.toAnchor,
    input.type,
    input.label,
    input.fromNode,
    input.toNode,
    input.fromAncestorGroups,
    input.toAncestorGroups,
    input.relevantObstacles,
    input.collapsedGroups,
    input.fixedWaypoints,
    input.parallelKey,
    input.parallelLane,
  ].join('##');
  return hashString(ordered);
}

export function computeLineRoutingInputHash(
  line: FlowLine,
  nodes: FlowNode[],
  groups: NodeGroup[],
  allLines: FlowLine[]
): string {
  return hashRoutingInput(buildRoutingInput(line, nodes, groups, allLines));
}

/**
 * Stable hash of the *fixed* waypoint set (positions only) used to detect
 * user edits vs auto-routed bends.
 */
export function hashFixedWaypoints(waypoints: Waypoint[] | undefined): string {
  const fixed = (waypoints || []).filter((w) => w.fixed);
  if (fixed.length === 0) return '0';
  return hashString(canonicalFixedWaypoints(waypoints));
}

/**
 * Hash of the computed auto path (the routed points/waypoints), used to
 * confirm that a stored auto path matches the current input.
 */
export function hashPath(points: Point[]): string {
  if (points.length === 0) return '0';
  const s = points.map((p) => `${roundCoord(p.x)},${roundCoord(p.y)}`).join(';');
  return hashString(s);
}

export function defaultRoutingVersions(): LineRoutingVersions {
  return {
    routingInputHash: '',
    pathVersion: 0,
    waypointsVersion: 0,
  };
}

export interface VersionedLinePatch {
  waypoints?: Waypoint[];
  conflicts?: FlowLine['conflicts'];
  routing?: Partial<LineRoutingVersions>;
}

export interface AsyncRouteTicket {
  lineId: string;
  inputHash: string;
  pathVersion: number;
  waypointsVersion: number;
}

/**
 * Returns true if an async routing result may be applied. Staleness is
 * determined by *content identity* (which converges across peers/orders):
 *   - the fixed-waypoint version must not have advanced since the ticket;
 *   - the routing input hash must still match the ticket's input hash.
 * pathVersion is a monotonic reroute counter and is intentionally NOT used
 * for staleness because its value depends on the order in which concurrent
 * edits were applied; content hashes provide order-independent protection.
 */
export function isAsyncResultCurrent(
  line: FlowLine,
  ticket: AsyncRouteTicket
): boolean {
  const v = line.routing || defaultRoutingVersions();
  if (v.waypointsVersion > ticket.waypointsVersion) return false;
  if (v.routingInputHash !== ticket.inputHash) return false;
  return true;
}

export interface RouteResultForLine {
  waypoints: Waypoint[];
  conflicts: NonNullable<FlowLine['conflicts']>;
  pathHash: string;
  inputHash: string;
  diagnostics: RouteDiagnosticsData;
}

/**
 * Routes a single line and computes the input/path hashes, WITHOUT touching
 * versions. The caller decides whether the result is still current.
 */
export function routeLineWithHashes(
  line: FlowLine,
  nodes: FlowNode[],
  groups: NodeGroup[],
  allLines: FlowLine[],
  labelObstacles: Obstacle[] = []
): RouteResultForLine {
  const key = canonicalLineKey(line);
  const siblingLines = allLines
    .filter((l) => l.type === 'polyline' && canonicalLineKey(l) === key)
    .sort((a, b) => a.id.localeCompare(b.id));
  const total = siblingLines.length;
  const lane = siblingLines.findIndex((l) => l.id === line.id);

  const proxyMap = buildProxyMap(allLines, nodes, groups);
  const route = routeSingleLine(line, {
    nodes,
    groups,
    lines: allLines,
    proxyMap,
    labelObstacles,
    parallelLane: total > 1 ? lane : 0,
    parallelTotal: total,
  });

  const resolved = resolveLineForRender(
    { ...line, waypoints: route.waypoints },
    nodes,
    groups,
    proxyMap
  );

  return {
    waypoints: route.waypoints,
    conflicts: route.conflicts,
    pathHash: hashPath(resolved.points),
    inputHash: computeLineRoutingInputHash(line, nodes, groups, allLines),
    diagnostics: route.diagnostics,
  };
}

/**
 * Core conflict-resolution / merge rule for incoming routing results:
 *
 *  1. A result whose `waypointsVersion` is older than the current line's is
 *     discarded (a newer fixed-waypoint edit exists).
 *  2. A result whose input hash no longer matches the ticket's input hash is
 *     discarded (the geometry changed under it and a newer route is needed).
 *  3. A result whose ticket input hash doesn't match the line's current input
 *     hash is discarded (prevents an uninitialized '' hash from matching an
 *     already-stamped line, or a stale ticket from overwriting newer geometry).
 *  4. When the result is current, it replaces the auto path. Fixed waypoints
 *     from the current line are preserved by ID (their `fixed` and `conflict`
 *     status comes from the fresh route result which re-evaluates obstacle
 *     membership, but user-assigned IDs survive). pathVersion is bumped only
 *     when the input hash changed; identical inputs do not churn the counter.
 *
 * Returns the updated line (or the unchanged line if the result was stale).
 */
export function applyRouteResult(
  line: FlowLine,
  result: RouteResultForLine,
  ticket: AsyncRouteTicket
): FlowLine {
  const cur = line.routing ? { ...line.routing } : defaultRoutingVersions();

  if (cur.waypointsVersion > ticket.waypointsVersion) return line;
  if (cur.routingInputHash !== ticket.inputHash) return line;
  if (result.inputHash !== ticket.inputHash) return line;

  const mergedWaypoints = mergeFixedWaypointIds(
    line.waypoints || [],
    result.waypoints
  );

  const inputChanged = cur.routingInputHash !== result.inputHash;
  const next: LineRoutingVersions = {
    routingInputHash: result.inputHash,
    pathVersion: inputChanged ? cur.pathVersion + 1 : cur.pathVersion,
    waypointsVersion: cur.waypointsVersion,
  };

  return {
    ...line,
    waypoints: mergedWaypoints,
    conflicts: result.conflicts,
    routing: next,
  };
}

/**
 * Preserves user-assigned fixed waypoint IDs when applying a fresh routing
 * result. The router produces waypoints keyed by coordinate match against the
 * input line; this function additionally ensures that any fixed waypoint from
 * the current line carries its stable ID into the result, even if coordinate
 * drift between the ticket time and apply time would otherwise lose it.
 */
export function mergeFixedWaypointIds(
  currentWaypoints: Waypoint[],
  routedWaypoints: Waypoint[]
): Waypoint[] {
  const fixedById = new Map<string, Waypoint>();
  for (const w of currentWaypoints) {
    if (w.fixed && w.id) fixedById.set(w.id, w);
  }

  return routedWaypoints.map((w) => {
    if (w.fixed && w.id && fixedById.has(w.id)) {
      return { ...w, id: w.id };
    }
    if (w.fixed && !w.id) {
      for (const [id, cur] of fixedById) {
        if (
          Math.abs(cur.x - w.x) < 1e-9 &&
          Math.abs(cur.y - w.y) < 1e-9
        ) {
          return { ...w, id };
        }
      }
    }
    return w;
  });
}

export type OperationOutcome =
  | { kind: 'node-move'; nodeId: string; x: number; y: number; width?: number; height?: number }
  | { kind: 'group-collapse'; groupId: string; isCollapsed: boolean }
  | { kind: 'waypoint-add'; lineId: string; waypoint: Waypoint }
  | { kind: 'waypoint-remove'; lineId: string; waypointId: string }
  | { kind: 'waypoint-move'; lineId: string; waypointId: string; x: number; y: number }
  | { kind: 'waypoint-fixed'; lineId: string; waypointId: string; fixed: boolean }
  | { kind: 'noop'; reason: string };

/**
 * Normalizes a remote operation into a deterministic outcome against the
 * current diagram. Idempotent: applying the same op twice has no additional
 * effect. Out-of-order delivery is handled by:
 *   - node moves: last-writer-wins by (seq, author) but positions are set
 *     absolutely so order converges;
 *   - waypoint ops: addressed by stable waypoint id; a move against a
 *     missing/removed waypoint is a no-op; an add with an existing id is
 *     ignored (idempotent);
 *   - group collapse: absolute boolean, converges regardless of order.
 */
export function normalizeOperation(
  op: RemoteOperation,
  diagram: Diagram
): OperationOutcome {
  switch (op.type) {
    case 'move-node': {
      if (!op.nodeId || !op.position) return { kind: 'noop', reason: 'missing node' };
      const node = diagram.nodes.find((n) => n.id === op.nodeId);
      if (!node) return { kind: 'noop', reason: 'node missing' };
      return {
        kind: 'node-move',
        nodeId: op.nodeId,
        x: op.position.x,
        y: op.position.y,
      };
    }
    case 'group-collapse': {
      if (!op.groupId || op.isCollapsed === undefined) {
        return { kind: 'noop', reason: 'missing group' };
      }
      const group = diagram.groups.find((g) => g.id === op.groupId);
      if (!group) return { kind: 'noop', reason: 'group missing' };
      return { kind: 'group-collapse', groupId: op.groupId, isCollapsed: op.isCollapsed };
    }
    case 'add-waypoint': {
      if (!op.lineId || !op.position || !op.waypointId) {
        return { kind: 'noop', reason: 'missing fields' };
      }
      const line = diagram.lines.find((l) => l.id === op.lineId);
      if (!line) return { kind: 'noop', reason: 'line missing' };
      const existing = (line.waypoints || []).find((w) => w.id === op.waypointId);
      if (existing) return { kind: 'noop', reason: 'already added' };
      return {
        kind: 'waypoint-add',
        lineId: op.lineId,
        waypoint: {
          id: op.waypointId,
          x: op.position.x,
          y: op.position.y,
          fixed: true,
        },
      };
    }
    case 'remove-waypoint': {
      if (!op.lineId || !op.waypointId) return { kind: 'noop', reason: 'missing fields' };
      const line = diagram.lines.find((l) => l.id === op.lineId);
      if (!line) return { kind: 'noop', reason: 'line missing' };
      const exists = (line.waypoints || []).some((w) => w.id === op.waypointId);
      if (!exists) return { kind: 'noop', reason: 'already removed' };
      return {
        kind: 'waypoint-remove',
        lineId: op.lineId,
        waypointId: op.waypointId,
      };
    }
    case 'move-waypoint': {
      if (!op.lineId || !op.waypointId || !op.toPosition) {
        return { kind: 'noop', reason: 'missing fields' };
      }
      const line = diagram.lines.find((l) => l.id === op.lineId);
      if (!line) return { kind: 'noop', reason: 'line missing' };
      const wp = (line.waypoints || []).find((w) => w.id === op.waypointId);
      if (wp && !wp.fixed) return { kind: 'noop', reason: 'auto waypoint not movable' };
      if (wp && Math.abs(wp.x - op.toPosition.x) < 1e-9 && Math.abs(wp.y - op.toPosition.y) < 1e-9) {
        return { kind: 'noop', reason: 'unchanged' };
      }
      if (!wp) {
        return {
          kind: 'waypoint-add',
          lineId: op.lineId,
          waypoint: { id: op.waypointId, x: op.toPosition.x, y: op.toPosition.y, fixed: true },
        };
      }
      return {
        kind: 'waypoint-move',
        lineId: op.lineId,
        waypointId: op.waypointId,
        x: op.toPosition.x,
        y: op.toPosition.y,
      };
    }
    case 'set-waypoint-fixed': {
      if (!op.lineId || !op.waypointId || op.fixed === undefined) {
        return { kind: 'noop', reason: 'missing fields' };
      }
      const line = diagram.lines.find((l) => l.id === op.lineId);
      if (!line) return { kind: 'noop', reason: 'line missing' };
      const wp = (line.waypoints || []).find((w) => w.id === op.waypointId);
      if (!wp) return { kind: 'noop', reason: 'waypoint missing' };
      if (!!wp.fixed === op.fixed) return { kind: 'noop', reason: 'unchanged' };
      return {
        kind: 'waypoint-fixed',
        lineId: op.lineId,
        waypointId: op.waypointId,
        fixed: op.fixed,
      };
    }
  }
}

/**
 * Applies a normalized outcome to a diagram, bumping the appropriate
 * version counters:
 *   - node move / group collapse -> affected lines get pathVersion bumped
 *     only when their routingInputHash actually changes;
 *   - waypoint structural edits -> waypointsVersion bumped on the line.
 *
 * Routing itself is NOT performed here; the caller invokes the router with
 * the returned affected-line set and version stamps. This keeps the merge
 * rule pure and deterministic.
 */
export function applyOutcome(
  diagram: Diagram,
  outcome: OperationOutcome
): { diagram: Diagram; affectedLineIds: string[]; bumpedWaypointLines: string[] } {
  const affectedLineIds = new Set<string>();
  const bumpedWaypointLines = new Set<string>();

  if (outcome.kind === 'node-move') {
    const existing = diagram.nodes.find((n) => n.id === outcome.nodeId);
    if (
      existing &&
      Math.abs(existing.x - outcome.x) < 1e-9 &&
      Math.abs(existing.y - outcome.y) < 1e-9
    ) {
      return { diagram, affectedLineIds: [], bumpedWaypointLines: [] };
    }
    const nodes = diagram.nodes.map((n) =>
      n.id === outcome.nodeId ? { ...n, x: outcome.x, y: outcome.y } : n
    );
    diagram.lines.forEach((l) => {
      if (l.type === 'polyline') affectedLineIds.add(l.id);
    });
    return {
      diagram: { ...diagram, nodes },
      affectedLineIds: [...affectedLineIds],
      bumpedWaypointLines: [],
    };
  }

  if (outcome.kind === 'group-collapse') {
    const existing = diagram.groups.find((g) => g.id === outcome.groupId);
    if (existing && existing.isCollapsed === outcome.isCollapsed) {
      return { diagram, affectedLineIds: [], bumpedWaypointLines: [] };
    }
    const groups = diagram.groups.map((g) =>
      g.id === outcome.groupId ? { ...g, isCollapsed: outcome.isCollapsed } : g
    );
    diagram.lines.forEach((l) => {
      if (l.type === 'polyline') affectedLineIds.add(l.id);
    });
    return {
      diagram: { ...diagram, groups },
      affectedLineIds: [...affectedLineIds],
      bumpedWaypointLines: [],
    };
  }

  if (outcome.kind === 'waypoint-add') {
    const lines = diagram.lines.map((l) => {
      if (l.id !== outcome.lineId) return l;
      const waypoints = [...(l.waypoints || []), outcome.waypoint];
      const routing = bumpWaypointsVersion(l);
      bumpedWaypointLines.add(l.id);
      return { ...l, waypoints, routing };
    });
    affectedLineIds.add(outcome.lineId);
    return {
      diagram: { ...diagram, lines },
      affectedLineIds: [...affectedLineIds],
      bumpedWaypointLines: [...bumpedWaypointLines],
    };
  }

  if (outcome.kind === 'waypoint-remove') {
    const lines = diagram.lines.map((l) => {
      if (l.id !== outcome.lineId) return l;
      const waypoints = (l.waypoints || []).filter((w) => w.id !== outcome.waypointId);
      const routing = bumpWaypointsVersion(l);
      bumpedWaypointLines.add(l.id);
      return { ...l, waypoints, routing };
    });
    affectedLineIds.add(outcome.lineId);
    return {
      diagram: { ...diagram, lines },
      affectedLineIds: [...affectedLineIds],
      bumpedWaypointLines: [...bumpedWaypointLines],
    };
  }

  if (outcome.kind === 'waypoint-move') {
    const lines = diagram.lines.map((l) => {
      if (l.id !== outcome.lineId) return l;
      const waypoints = (l.waypoints || []).map((w) =>
        w.id === outcome.waypointId ? { ...w, x: outcome.x, y: outcome.y } : w
      );
      const routing = bumpWaypointsVersion(l);
      bumpedWaypointLines.add(l.id);
      return { ...l, waypoints, routing };
    });
    affectedLineIds.add(outcome.lineId);
    return {
      diagram: { ...diagram, lines },
      affectedLineIds: [...affectedLineIds],
      bumpedWaypointLines: [...bumpedWaypointLines],
    };
  }

  if (outcome.kind === 'waypoint-fixed') {
    const lines = diagram.lines.map((l) => {
      if (l.id !== outcome.lineId) return l;
      const waypoints = (l.waypoints || []).map((w) =>
        w.id === outcome.waypointId ? { ...w, fixed: outcome.fixed } : w
      );
      const routing = bumpWaypointsVersion(l);
      bumpedWaypointLines.add(l.id);
      return { ...l, waypoints, routing };
    });
    affectedLineIds.add(outcome.lineId);
    return {
      diagram: { ...diagram, lines },
      affectedLineIds: [...affectedLineIds],
      bumpedWaypointLines: [...bumpedWaypointLines],
    };
  }

  return { diagram, affectedLineIds: [], bumpedWaypointLines: [] };
}

function bumpWaypointsVersion(line: FlowLine): LineRoutingVersions {
  const cur = line.routing || defaultRoutingVersions();
  return {
    ...cur,
    waypointsVersion: cur.waypointsVersion + 1,
  };
}

export interface RoutedDiagram {
  diagram: Diagram;
  diagnostics: Map<string, RouteDiagnosticsData>;
}

/**
 * Routes the given lines and stamps version info. For each line the input
 * hash is recomputed; pathVersion advances only when the input hash changed
 * or the waypointsVersion changed (meaning the fixed set moved). This makes
 * unrelated edits leave version numbers untouched.
 */
export function routeAndStampVersionsWithDiagnostics(
  diagram: Diagram,
  lineIds: string[]
): RoutedDiagram {
  const idSet = new Set(lineIds);
  const diagnostics = new Map<string, RouteDiagnosticsData>();
  const lines = diagram.lines.map((line) => {
    if (line.type !== 'polyline' || !idSet.has(line.id)) return line;
    const result = routeLineWithHashes(line, diagram.nodes, diagram.groups, diagram.lines);
    diagnostics.set(line.id, result.diagnostics);
    const cur = line.routing || defaultRoutingVersions();
    const inputChanged = cur.routingInputHash !== result.inputHash;
    const next: LineRoutingVersions = {
      routingInputHash: result.inputHash,
      pathVersion: inputChanged ? cur.pathVersion + 1 : cur.pathVersion,
      waypointsVersion: cur.waypointsVersion,
    };
    return {
      ...line,
      waypoints: mergeFixedWaypointIds(line.waypoints || [], result.waypoints),
      conflicts: result.conflicts,
      routing: next,
    };
  });
  return { diagram: { ...diagram, lines }, diagnostics };
}

export function routeAndStampVersions(
  diagram: Diagram,
  lineIds: string[]
): Diagram {
  return routeAndStampVersionsWithDiagnostics(diagram, lineIds).diagram;
}

/**
 * Convenience: normalize + apply a sequence of operations, reroute, return.
 * Used by tests and the store's remote-op entry point.
 */
export function applyOperationsAndRoute(
  diagram: Diagram,
  ops: RemoteOperation[]
): Diagram {
  let current = ensureVersions(diagram);
  for (const op of ops) {
    const outcome = normalizeOperation(op, current);
    if (outcome.kind === 'noop') continue;
    const applied = applyOutcome(current, outcome);
    current = applied.diagram;
    if (applied.affectedLineIds.length > 0) {
      current = routeAndStampVersions(current, applied.affectedLineIds);
    }
  }
  return current;
}

export function ensureVersions(diagram: Diagram): Diagram {
  return {
    ...diagram,
    lines: diagram.lines.map((l) => {
      if (l.routing) return l;
      return {
        ...l,
        waypoints: l.waypoints || [],
        conflicts: l.conflicts || [],
        routing: defaultRoutingVersions(),
      };
    }),
  };
}

/**
 * Full normalization that also stamps all version fields and collects
 * diagnostics. Used on import so every edge has a deterministic initial
 * version baseline.
 */
export function normalizeWithVersionsDiagnostics(diagram: Diagram): RoutedDiagram {
  const routed = routeAllLinesWithDiagnostics(diagram);
  const withVersions = ensureVersions(routed.diagram);
  const stamped = routeAndStampVersionsWithDiagnostics(
    withVersions,
    withVersions.lines.map((l) => l.id)
  );
  const mergedDiagnostics = new Map(routed.diagnostics);
  for (const [id, diag] of stamped.diagnostics) {
    mergedDiagnostics.set(id, diag);
  }
  return { diagram: stamped.diagram, diagnostics: mergedDiagnostics };
}

export function normalizeWithVersions(diagram: Diagram): Diagram {
  return normalizeWithVersionsDiagnostics(diagram).diagram;
}

export function makeWaypointId(): string {
  return 'wp_' + Math.random().toString(36).slice(2, 11);
}

export function makeOpId(): string {
  return 'op_' + Math.random().toString(36).slice(2, 11);
}

export function pathHashOfLine(
  line: FlowLine,
  nodes: FlowNode[],
  groups: NodeGroup[]
): string {
  return hashPath(resolveLineForRender(line, nodes, groups).points);
}
