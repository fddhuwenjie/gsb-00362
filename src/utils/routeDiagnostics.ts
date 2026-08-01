/**
 * Serialization + diffing for route diagnostics and version comparison.
 *
 * Diagnostics are a *derived*, explanatory view: they are never part of the
 * exported diagram bytes or the undo history. This module lets a diagnostics
 * bundle be serialized/replayed independently, and computes the truly-changed
 * path segments / conflict reasons between two saved versions.
 */
import { FlowLine, VersionSnapshot } from '@/types';
import {
  RouteDiagnostics,
  LineRoutingDiagnostics,
  computeRouteDiagnostics,
} from '@/utils/routing';
import { Point } from '@/utils/pathfinding';

export interface DiagnosticsBundle {
  version: 1;
  /** Diagnostics keyed by line id. */
  lines: RouteDiagnostics;
}

/** Serialize a diagnostics map to a stable JSON string (keys sorted). */
export function serializeDiagnostics(diag: RouteDiagnostics): string {
  const sortedIds = Object.keys(diag).sort();
  const ordered: RouteDiagnostics = {};
  for (const id of sortedIds) ordered[id] = diag[id];
  const bundle: DiagnosticsBundle = { version: 1, lines: ordered };
  return JSON.stringify(bundle);
}

/** Parse a serialized diagnostics bundle. */
export function deserializeDiagnostics(json: string): RouteDiagnostics {
  const bundle = JSON.parse(json) as DiagnosticsBundle;
  if (!bundle || bundle.version !== 1 || typeof bundle.lines !== 'object') {
    throw new Error('Invalid diagnostics bundle');
  }
  return bundle.lines;
}

/**
 * A path segment that differs between two versions of a line, expressed as an
 * index range into the *new* route polyline.
 */
export interface RouteSegmentDiff {
  from: number; // index of segment start in new routePoints
  to: number; // index of segment end in new routePoints
  a: Point | null; // corresponding point in the old route (if any)
  b: Point; // point in the new route
}

export interface LineRouteDiff {
  lineId: string;
  /** True when the geometry changed at all. */
  changed: boolean;
  oldPoints: Point[];
  newPoints: Point[];
  /** Segment indices (into newPoints) that are genuinely different. */
  changedSegments: number[];
}

function samePoint(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;
}

/**
 * Compute the truly-changed path segments of a single line between two versions.
 * Points shared by both routes are not flagged; only segments whose endpoints
 * differ are reported.
 */
export function computeRouteDiff(oldLine: FlowLine | undefined, newLine: FlowLine): LineRouteDiff {
  const oldPoints = oldLine?.routePoints ?? [];
  const newPoints = newLine.routePoints ?? [];
  const changedSegments: number[] = [];

  const maxSeg = Math.max(newPoints.length - 1, 0);
  for (let i = 0; i < maxSeg; i++) {
    const nA = newPoints[i];
    const nB = newPoints[i + 1];
    const oA = oldPoints[i];
    const oB = oldPoints[i + 1];
    const unchanged = oA && oB && samePoint(nA, oA) && samePoint(nB, oB);
    if (!unchanged) changedSegments.push(i);
  }

  const changed =
    oldPoints.length !== newPoints.length || changedSegments.length > 0;

  return { lineId: newLine.id, changed, oldPoints, newPoints, changedSegments };
}

export interface ConflictDiff {
  lineId: string;
  /** Waypoint indices in conflict only in the old version. */
  resolved: number[];
  /** Waypoint indices newly in conflict in the new version. */
  introduced: number[];
  /** Waypoint indices in conflict in both versions. */
  persistent: number[];
}

/** Compare the conflict state of one line between two versions. */
export function computeConflictDiff(oldLine: FlowLine | undefined, newLine: FlowLine): ConflictDiff {
  const oldSet = new Set(oldLine?.conflictWaypoints ?? []);
  const newSet = new Set(newLine.conflictWaypoints ?? []);
  const resolved: number[] = [];
  const introduced: number[] = [];
  const persistent: number[] = [];
  for (const i of oldSet) if (!newSet.has(i)) resolved.push(i);
  for (const i of newSet) (oldSet.has(i) ? persistent : introduced).push(i);
  resolved.sort((a, b) => a - b);
  introduced.sort((a, b) => a - b);
  persistent.sort((a, b) => a - b);
  return { lineId: newLine.id, resolved, introduced, persistent };
}

export interface VersionRouteComparison {
  routeDiffs: LineRouteDiff[];
  conflictDiffs: ConflictDiff[];
  /** Line ids present only in version A / only in B. */
  removedLineIds: string[];
  addedLineIds: string[];
}

/**
 * Compare the routing of two saved versions, highlighting only the lines whose
 * path or conflict state genuinely changed. Diagnostics are recomputed with the
 * same engine so the comparison reflects real routing, not a re-derivation.
 */
export function compareVersionRouting(
  a: VersionSnapshot,
  b: VersionSnapshot
): VersionRouteComparison {
  // Ensure both versions have route geometry (older snapshots may predate it).
  const aDiag = computeRouteDiagnostics(a.nodes, a.groups, a.lines);
  const bDiag = computeRouteDiagnostics(b.nodes, b.groups, b.lines);

  const aLines = new Map(a.lines.map((l) => [l.id, withRoute(l, aDiag[l.id])]));
  const bLines = new Map(b.lines.map((l) => [l.id, withRoute(l, bDiag[l.id])]));

  const routeDiffs: LineRouteDiff[] = [];
  const conflictDiffs: ConflictDiff[] = [];
  const addedLineIds: string[] = [];
  const removedLineIds: string[] = [];

  for (const [id, bl] of bLines) {
    const al = aLines.get(id);
    if (!al) addedLineIds.push(id);
    const rd = computeRouteDiff(al, bl);
    if (rd.changed || !al) routeDiffs.push(rd);
    const cd = computeConflictDiff(al, bl);
    if (cd.resolved.length || cd.introduced.length || cd.persistent.length) conflictDiffs.push(cd);
  }
  for (const id of aLines.keys()) if (!bLines.has(id)) removedLineIds.push(id);

  addedLineIds.sort();
  removedLineIds.sort();
  routeDiffs.sort((x, y) => (x.lineId < y.lineId ? -1 : 1));
  conflictDiffs.sort((x, y) => (x.lineId < y.lineId ? -1 : 1));

  return { routeDiffs, conflictDiffs, addedLineIds, removedLineIds };
}

function withRoute(line: FlowLine, diag: LineRoutingDiagnostics | undefined): FlowLine {
  // Prefer the stored route; fall back to the freshly computed diagnostic path.
  if (line.routePoints && line.routePoints.length > 0) return line;
  return diag ? { ...line, routePoints: diag.routePoints, conflictWaypoints: diag.conflictWaypoints } : line;
}
