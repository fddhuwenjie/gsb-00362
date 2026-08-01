import {
  FlowLine,
  FlowNode,
  NodeGroup,
  Diagram,
  LineDiagnostics,
  LineDiagnosticComparison,
  PathSegmentDiff,
  RerouteTrigger,
  VersionSnapshot,
} from '@/types';
import {
  routeAllLinesWithDiagnostics,
  rerouteAffectedLines,
  resolveLineForRender,
  type RouteDiagnosticsData,
  type Rect,
} from '@/utils/routing';
import {
  routeAndStampVersionsWithDiagnostics,
  normalizeWithVersionsDiagnostics,
  hashPath,
  hashString,
  defaultRoutingVersions,
} from '@/utils/routingVersion';

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

export function assembleLineDiagnostics(
  line: FlowLine,
  raw: RouteDiagnosticsData,
  nodes: FlowNode[],
  groups: NodeGroup[],
  trigger: RerouteTrigger,
  routedAt: number = Date.now()
): LineDiagnostics {
  const resolved = resolveLineForRender(
    { ...line, waypoints: raw.hidden ? [] : line.waypoints },
    nodes,
    groups
  );
  const pathPoints = resolved.points.map((p) => ({ x: round3(p.x), y: round3(p.y) }));
  const pathHash = hashPath(resolved.points);
  const routing = line.routing || defaultRoutingVersions();

  return {
    lineId: line.id,
    schemaVersion: 1,
    endpoints: {
      from: {
        nodeId: raw.fromEndpoint.nodeId,
        anchor: raw.fromEndpoint.anchor,
        point: { x: round3(raw.fromEndpoint.point.x), y: round3(raw.fromEndpoint.point.y) },
        direction: raw.fromEndpoint.direction,
        viaProxy: raw.fromEndpoint.viaProxy,
        proxyGroupId: raw.fromEndpoint.proxyGroupId || undefined,
      },
      to: {
        nodeId: raw.toEndpoint.nodeId,
        anchor: raw.toEndpoint.anchor,
        point: { x: round3(raw.toEndpoint.point.x), y: round3(raw.toEndpoint.point.y) },
        direction: raw.toEndpoint.direction,
        viaProxy: raw.toEndpoint.viaProxy,
        proxyGroupId: raw.toEndpoint.proxyGroupId || undefined,
      },
    },
    obstacles: raw.obstacles,
    fixedWaypoints: raw.fixedWaypoints,
    segments: raw.segments,
    degraded: raw.degraded,
    degradationReason: raw.degradationReason,
    parallelLane: raw.parallelLane,
    parallelTotal: raw.parallelTotal,
    selfLoop: raw.selfLoop,
    hidden: raw.hidden,
    totalBends: raw.totalBends,
    totalLength: raw.totalLength,
    totalIterations: raw.totalIterations,
    totalStatesExplored: raw.totalStatesExplored,
    pathPoints,
    pathHash,
    routingInputHash: routing.routingInputHash,
    pathVersion: routing.pathVersion,
    waypointsVersion: routing.waypointsVersion,
    lastTrigger: trigger,
    routedAt,
  };
}

export function computeDiagramDiagnostics(
  diagram: Diagram,
  trigger: RerouteTrigger,
  routedAt: number = Date.now()
): Map<string, LineDiagnostics> {
  const result = new Map<string, LineDiagnostics>();
  const routed = routeAllLinesWithDiagnostics(diagram);
  for (const line of routed.diagram.lines) {
    if (line.type !== 'polyline') continue;
    const raw = routed.diagnostics.get(line.id);
    if (!raw) continue;
    result.set(
      line.id,
      assembleLineDiagnostics(line, raw, routed.diagram.nodes, routed.diagram.groups, trigger, routedAt)
    );
  }
  return result;
}

export function computeLineDiagnostics(
  diagram: Diagram,
  lineId: string,
  trigger: RerouteTrigger
): LineDiagnostics | null {
  const all = computeDiagramDiagnostics(diagram, trigger);
  return all.get(lineId) || null;
}

export function computeRerouteDiagnostics(
  diagram: Diagram,
  movedNodeIds: string[],
  oldBounds: Map<string, Rect>,
  trigger: RerouteTrigger
): { diagram: Diagram; diagnostics: Map<string, LineDiagnostics> } {
  const result = rerouteAffectedLines(diagram, movedNodeIds, oldBounds);
  const stamped = routeAndStampVersionsWithDiagnostics(
    { ...diagram, lines: result.lines },
    result.affectedIds
  );
  const diagnostics = new Map<string, LineDiagnostics>();
  const now = Date.now();
  for (const line of stamped.diagram.lines) {
    if (line.type !== 'polyline' || !result.affectedIds.includes(line.id)) continue;
    const raw = result.diagnostics.get(line.id) || stamped.diagnostics.get(line.id);
    if (raw) {
      diagnostics.set(
        line.id,
        assembleLineDiagnostics(line, raw, stamped.diagram.nodes, stamped.diagram.groups, trigger, now)
      );
    }
  }
  return { diagram: stamped.diagram, diagnostics };
}

export function computeNormalizedDiagnostics(
  diagram: Diagram,
  trigger: RerouteTrigger
): { diagram: Diagram; diagnostics: Map<string, LineDiagnostics> } {
  const now = Date.now();
  const result = normalizeWithVersionsDiagnostics(diagram);
  const diagnostics = new Map<string, LineDiagnostics>();
  for (const line of result.diagram.lines) {
    if (line.type !== 'polyline') continue;
    const raw = result.diagnostics.get(line.id);
    if (raw) {
      diagnostics.set(
        line.id,
        assembleLineDiagnostics(line, raw, result.diagram.nodes, result.diagram.groups, trigger, now)
      );
    }
  }
  return { diagram: result.diagram, diagnostics };
}

export function serializeDiagnostics(diag: LineDiagnostics): string {
  return JSON.stringify(diag);
}

export function deserializeDiagnostics(json: string): LineDiagnostics {
  const parsed = JSON.parse(json) as LineDiagnostics;
  if (parsed.schemaVersion !== 1) {
    throw new Error(`Unsupported diagnostics schema version: ${parsed.schemaVersion}`);
  }
  return parsed;
}

export function serializeDiagnosticsMap(map: Map<string, LineDiagnostics>): string {
  const obj: Record<string, LineDiagnostics> = {};
  for (const [k, v] of map) {
    obj[k] = v;
  }
  return JSON.stringify(obj);
}

export function deserializeDiagnosticsMap(json: string): Map<string, LineDiagnostics> {
  const obj = JSON.parse(json) as Record<string, LineDiagnostics>;
  const map = new Map<string, LineDiagnostics>();
  for (const [k, v] of Object.entries(obj)) {
    if (v.schemaVersion !== 1) {
      throw new Error(`Unsupported diagnostics schema version for line ${k}: ${v.schemaVersion}`);
    }
    map.set(k, v);
  }
  return map;
}

function pointsKey(points: { x: number; y: number }[]): string {
  return points.map((p) => `${round3(p.x)},${round3(p.y)}`).join(';');
}

function obstacleKey(obs: LineDiagnostics['obstacles'][number]): string {
  return `${obs.id}|${obs.kind}|${obs.left},${obs.top},${obs.right},${obs.bottom}`;
}

function waypointKey(wp: LineDiagnostics['fixedWaypoints'][number]): string {
  return `${wp.id || ''}|${wp.x},${wp.y}|${wp.inObstacle}|${wp.obstacleId || ''}`;
}

function computePathSegments(points: { x: number; y: number }[]): { start: { x: number; y: number }; end: { x: number; y: number } }[] {
  const segs: { start: { x: number; y: number }; end: { x: number; y: number } }[] = [];
  for (let i = 1; i < points.length; i++) {
    segs.push({ start: points[i - 1], end: points[i] });
  }
  return segs;
}

export function compareLineDiagnostics(
  oldDiag: LineDiagnostics,
  newDiag: LineDiagnostics
): LineDiagnosticComparison {
  const oldPathKey = pointsKey(oldDiag.pathPoints);
  const newPathKey = pointsKey(newDiag.pathPoints);
  const pathChanged = oldPathKey !== newPathKey;

  const oldObstaclesKey = oldDiag.obstacles.map(obstacleKey).sort().join(';');
  const newObstaclesKey = newDiag.obstacles.map(obstacleKey).sort().join(';');
  const obstaclesChanged = oldObstaclesKey !== newObstaclesKey;

  const oldWpKey = oldDiag.fixedWaypoints.map(waypointKey).sort().join(';');
  const newWpKey = newDiag.fixedWaypoints.map(waypointKey).sort().join(';');
  const fixedWaypointsChanged = oldWpKey !== newWpKey;

  const oldDeg = `${oldDiag.degraded}|${oldDiag.degradationReason || ''}`;
  const newDeg = `${newDiag.degraded}|${newDiag.degradationReason || ''}`;
  const degradationChanged = oldDeg !== newDeg;

  const triggerChanged = oldDiag.lastTrigger !== newDiag.lastTrigger;

  const oldSegments = computePathSegments(oldDiag.pathPoints);
  const newSegments = computePathSegments(newDiag.pathPoints);
  const maxLen = Math.max(oldSegments.length, newSegments.length);
  const changedSegments: PathSegmentDiff[] = [];
  for (let i = 0; i < maxLen; i++) {
    const os = oldSegments[i];
    const ns = newSegments[i];
    const segKey = (s?: { start: { x: number; y: number }; end: { x: number; y: number } }) =>
      s ? `${round3(s.start.x)},${round3(s.start.y)}->${round3(s.end.x)},${round3(s.end.y)}` : '';
    const changed = segKey(os) !== segKey(ns);
    if (changed) {
      changedSegments.push({
        index: i,
        changed: true,
        oldStart: os ? { x: round3(os.start.x), y: round3(os.start.y) } : undefined,
        newStart: ns ? { x: round3(ns.start.x), y: round3(ns.start.y) } : undefined,
        oldEnd: os ? { x: round3(os.end.x), y: round3(os.end.y) } : undefined,
        newEnd: ns ? { x: round3(ns.end.x), y: round3(ns.end.y) } : undefined,
      });
    }
  }

  const oldConflictsSet = new Set(
    oldDiag.segments.filter((s) => s.degraded).map((s) => `segment-${s.index}`)
  );
  const newConflictsSet = new Set(
    newDiag.segments.filter((s) => s.degraded).map((s) => `segment-${s.index}`)
  );
  if (oldDiag.degraded) oldConflictsSet.add('degraded');
  if (newDiag.degraded) newConflictsSet.add('degraded');
  for (const wp of oldDiag.fixedWaypoints) {
    if (wp.inObstacle) oldConflictsSet.add(`fixed-wp:${wp.id || `${wp.x},${wp.y}`}`);
  }
  for (const wp of newDiag.fixedWaypoints) {
    if (wp.inObstacle) newConflictsSet.add(`fixed-wp:${wp.id || `${wp.x},${wp.y}`}`);
  }

  const oldConflicts = [...oldConflictsSet].sort();
  const newConflicts = [...newConflictsSet].sort();
  const addedConflicts = newConflicts.filter((c) => !oldConflictsSet.has(c));
  const removedConflicts = oldConflicts.filter((c) => !newConflictsSet.has(c));

  return {
    lineId: newDiag.lineId,
    oldVersion: oldDiag.pathVersion,
    newVersion: newDiag.pathVersion,
    pathChanged,
    obstaclesChanged,
    fixedWaypointsChanged,
    degradationChanged,
    triggerChanged,
    changedSegments,
    oldConflicts,
    newConflicts,
    addedConflicts,
    removedConflicts,
    oldPathHash: oldDiag.pathHash,
    newPathHash: newDiag.pathHash,
  };
}

export function diagnosticsFromSnapshot(
  snapshot: VersionSnapshot,
  lineId: string,
  trigger: RerouteTrigger = 'import'
): LineDiagnostics | null {
  const diagram: Diagram = {
    id: 'snapshot',
    title: snapshot.description,
    mode: 'flowchart',
    nodes: snapshot.nodes,
    lines: snapshot.lines,
    groups: snapshot.groups || [],
    comments: snapshot.comments || [],
    versions: [],
    createdAt: snapshot.timestamp,
    updatedAt: snapshot.timestamp,
  };
  return computeLineDiagnostics(diagram, lineId, trigger);
}

export function compareSnapshots(
  oldSnapshot: VersionSnapshot,
  newSnapshot: VersionSnapshot,
  lineId: string
): LineDiagnosticComparison | null {
  const oldDiag = diagnosticsFromSnapshot(oldSnapshot, lineId, 'import');
  const newDiag = diagnosticsFromSnapshot(newSnapshot, lineId, 'import');
  if (!oldDiag || !newDiag) return null;
  return compareLineDiagnostics(oldDiag, newDiag);
}

export function diagnosticsFingerprint(diag: LineDiagnostics): string {
  const key = [
    diag.lineId,
    diag.pathHash,
    diag.routingInputHash,
    diag.degraded,
    diag.degradationReason || '',
    diag.obstacles.length,
    diag.fixedWaypoints.length,
    diag.totalBends,
    round3(diag.totalLength),
  ].join('|');
  return hashString(key);
}
