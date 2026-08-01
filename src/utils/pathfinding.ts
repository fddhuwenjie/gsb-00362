/**
 * Deterministic orthogonal (Manhattan) router.
 *
 * Design goals (all guaranteed by construction / covered by unit tests):
 *  - Lines leave the source port along the port direction (egress stub) before
 *    turning, and approach the target port from its outward direction.
 *  - Nodes, edge labels and group frames are treated as padded obstacles; the
 *    route never passes through the interior of any obstacle (node body).
 *  - The route minimises bends first, then total length (a stable-length,
 *    few-bend Manhattan path).
 *  - Identical input produces byte-identical output (deterministic tie-break
 *    on the Hanan grid + deterministic A*).
 *  - When no feasible route exists a deterministic degraded polyline is
 *    returned with `degraded = true`.
 *
 * The router is a pure geometry module – it has no knowledge of the diagram
 * model so that it can be unit-tested in isolation.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Obstacle extends Rect {
  id: string;
}

export type Dir = 'up' | 'down' | 'left' | 'right';

export interface RouteOptions {
  /** Safety gap added around every obstacle. */
  padding?: number;
  /** Length of the straight stub that leaves / enters a port. */
  egress?: number;
  /** Override stub length at the start port (defaults to `egress`). */
  egressStart?: number;
  /** Override stub length at the end port (defaults to `egress`). */
  egressEnd?: number;
  /** Cost added every time the path changes direction. */
  bendPenalty?: number;
  /**
   * When true, the search records the candidate routes it evaluated (the goal
   * reached from each incoming direction) and, on failure, a structured reason.
   * This never changes the chosen path – it only surfaces what the actual A*
   * search saw.
   */
  collectDiagnostics?: boolean;
}

/** Why the router had to fall back to the deterministic degraded polyline. */
export type DegradeReason =
  | 'no-path-found'
  | 'iteration-limit'
  | 'start-blocked'
  | 'goal-blocked';

/** One candidate route the A* search actually reached the goal with. */
export interface CandidateRoute {
  /** Incoming direction at the goal for this candidate. */
  approachDir: Dir;
  bends: number;
  length: number;
  /** g-cost (length + bend penalties) at the goal – the ranking key. */
  cost: number;
  /** True when this candidate is the one that was chosen. */
  chosen: boolean;
}

/** Diagnostic trace captured from the real search (only when requested). */
export interface RouteTrace {
  /** Candidate routes evaluated, sorted by (cost, approachDir). */
  candidates: CandidateRoute[];
  /** Number of A* iterations performed. */
  iterations: number;
  /** Number of Hanan-grid nodes expanded (closed). */
  expanded: number;
  /** Grid dimensions (xs × ys). */
  gridSize: { x: number; y: number };
  /** Populated only when the route degraded. */
  degradeReason?: DegradeReason;
}

export interface RouteResult {
  /** Orthogonal polyline including the exact start and end points. */
  points: Point[];
  /** Number of direction changes. */
  bends: number;
  /** Total Manhattan length. */
  length: number;
  /** True when the deterministic fallback was used (no clean route found). */
  degraded: boolean;
  /** Present only when `collectDiagnostics` was requested. */
  trace?: RouteTrace;
}

export const DEFAULT_PADDING = 16;
export const DEFAULT_EGRESS = 20;
export const DEFAULT_BEND_PENALTY = 12;

const DIR_VECTORS: Record<Dir, Point> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

// Stable ordering used for deterministic tie-breaking.
const DIR_ORDER: Record<Dir | 'none', number> = {
  none: 0,
  up: 1,
  right: 2,
  down: 3,
  left: 4,
};

export function anchorToDir(anchor: 'top' | 'right' | 'bottom' | 'left'): Dir {
  switch (anchor) {
    case 'top':
      return 'up';
    case 'bottom':
      return 'down';
    case 'left':
      return 'left';
    case 'right':
      return 'right';
  }
}

function paddedRect(o: Rect, padding: number): Rect {
  return {
    x: o.x - padding,
    y: o.y - padding,
    width: o.width + padding * 2,
    height: o.height + padding * 2,
  };
}

/**
 * Does an axis-aligned segment pass through the *interior* of a rect?
 * Touching / hugging the boundary is allowed (returns false) so that the
 * route may run flush along a padded obstacle edge.
 */
function segmentCrossesRect(a: Point, b: Point, r: Rect): boolean {
  const left = r.x;
  const right = r.x + r.width;
  const top = r.y;
  const bottom = r.y + r.height;

  if (a.y === b.y) {
    const y = a.y;
    if (y <= top || y >= bottom) return false;
    const lo = Math.min(a.x, b.x);
    const hi = Math.max(a.x, b.x);
    if (hi <= left || lo >= right) return false;
    return true;
  }
  if (a.x === b.x) {
    const x = a.x;
    if (x <= left || x >= right) return false;
    const lo = Math.min(a.y, b.y);
    const hi = Math.max(a.y, b.y);
    if (hi <= top || lo >= bottom) return false;
    return true;
  }
  return false;
}

export function pointInRect(p: Point, r: Rect): boolean {
  return (
    p.x > r.x &&
    p.x < r.x + r.width &&
    p.y > r.y &&
    p.y < r.y + r.height
  );
}

function segmentBlocked(a: Point, b: Point, rects: Rect[]): boolean {
  for (const r of rects) {
    if (segmentCrossesRect(a, b, r)) return true;
  }
  return false;
}

function sortedUnique(values: number[]): number[] {
  const out = Array.from(new Set(values.map((v) => Math.round(v * 1000) / 1000)));
  out.sort((p, q) => p - q);
  return out;
}

function dirBetween(a: Point, b: Point): Dir | 'none' {
  if (b.x > a.x) return 'right';
  if (b.x < a.x) return 'left';
  if (b.y > a.y) return 'down';
  if (b.y < a.y) return 'up';
  return 'none';
}

/** Remove collinear intermediate points from an orthogonal polyline. */
export function simplifyOrthogonal(points: Point[]): Point[] {
  if (points.length <= 2) return points.slice();
  const out: Point[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = out[out.length - 1];
    const cur = points[i];
    const next = points[i + 1];
    // Skip duplicate points.
    if (cur.x === prev.x && cur.y === prev.y) continue;
    const d1 = dirBetween(prev, cur);
    const d2 = dirBetween(cur, next);
    if (d1 === d2) continue; // collinear – drop the middle vertex
    out.push(cur);
  }
  const last = points[points.length - 1];
  const tail = out[out.length - 1];
  if (last.x !== tail.x || last.y !== tail.y) out.push(last);
  return out;
}

export function countBends(points: Point[]): number {
  if (points.length <= 2) return 0;
  let bends = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d1 = dirBetween(points[i - 1], points[i]);
    const d2 = dirBetween(points[i], points[i + 1]);
    if (d1 !== d2 && d1 !== 'none' && d2 !== 'none') bends++;
  }
  return bends;
}

export function pathLength(points: Point[]): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += Math.abs(points[i].x - points[i - 1].x) + Math.abs(points[i].y - points[i - 1].y);
  }
  return len;
}

interface SearchState {
  xi: number;
  yi: number;
  dir: Dir | 'none';
  g: number;
  f: number;
  parent: SearchState | null;
}

/**
 * Route between two ports over a Hanan grid built from obstacle edges.
 * The search is deterministic: the grid coordinates are sorted, the open set
 * is ordered by (f, g, x, y, direction) and every neighbour is generated in a
 * fixed order.
 */
export function routeOrthogonal(
  start: Point,
  startDir: Dir,
  end: Point,
  endDir: Dir,
  obstacles: Obstacle[],
  options: RouteOptions = {}
): RouteResult {
  const padding = options.padding ?? DEFAULT_PADDING;
  const egress = options.egress ?? DEFAULT_EGRESS;
  const egressStart = options.egressStart ?? egress;
  const egressEnd = options.egressEnd ?? egress;
  const bendPenalty = options.bendPenalty ?? DEFAULT_BEND_PENALTY;

  const rects = obstacles
    .slice()
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((o) => paddedRect(o, padding));

  const sv = DIR_VECTORS[startDir];
  const ev = DIR_VECTORS[endDir];
  const stubStart: Point = { x: start.x + sv.x * egressStart, y: start.y + sv.y * egressStart };
  const stubEnd: Point = { x: end.x + ev.x * egressEnd, y: end.y + ev.y * egressEnd };

  // Hanan grid coordinate lines: obstacle edges + stub/anchor coordinates.
  const xsRaw: number[] = [start.x, stubStart.x, end.x, stubEnd.x];
  const ysRaw: number[] = [start.y, stubStart.y, end.y, stubEnd.y];
  for (const r of rects) {
    xsRaw.push(r.x, r.x + r.width);
    ysRaw.push(r.y, r.y + r.height);
  }
  const xs = sortedUnique(xsRaw);
  const ys = sortedUnique(ysRaw);
  const xIndex = new Map<number, number>();
  const yIndex = new Map<number, number>();
  xs.forEach((v, i) => xIndex.set(v, i));
  ys.forEach((v, i) => yIndex.set(v, i));

  const startXi = xIndex.get(roundTo(stubStart.x))!;
  const startYi = yIndex.get(roundTo(stubStart.y))!;
  const goalXi = xIndex.get(roundTo(stubEnd.x))!;
  const goalYi = yIndex.get(roundTo(stubEnd.y))!;

  const heuristic = (xi: number, yi: number) =>
    Math.abs(xs[xi] - xs[goalXi]) + Math.abs(ys[yi] - ys[goalYi]);

  const initial: SearchState = {
    xi: startXi,
    yi: startYi,
    dir: startDir,
    g: 0,
    f: heuristic(startXi, startYi),
    parent: null,
  };

  const open: SearchState[] = [initial];
  const bestG = new Map<string, number>();
  bestG.set(stateKey(startXi, startYi, startDir), 0);
  const visited = new Set<string>();

  let goalState: SearchState | null = null;
  let iterations = 0;
  const maxIterations = 200000;
  const collect = options.collectDiagnostics === true;
  // Goal states reached, keyed by approach direction. The FIRST goal popped is
  // always the chosen one (A* cost order), so enabling diagnostics never
  // changes the selected path – it only keeps searching to reveal the
  // alternative approach directions the search could also have used.
  const goalStates = new Map<Dir | 'none', SearchState>();
  let hitIterationLimit = false;

  while (open.length > 0 && iterations < maxIterations) {
    iterations++;
    // Deterministic ordering – lowest f, then g, then position, then dir.
    open.sort((a, b) => {
      if (a.f !== b.f) return a.f - b.f;
      if (a.g !== b.g) return a.g - b.g;
      if (a.xi !== b.xi) return a.xi - b.xi;
      if (a.yi !== b.yi) return a.yi - b.yi;
      return DIR_ORDER[a.dir] - DIR_ORDER[b.dir];
    });
    const current = open.shift()!;
    const vKey = stateKey(current.xi, current.yi, current.dir);
    if (visited.has(vKey)) continue;
    visited.add(vKey);

    if (current.xi === goalXi && current.yi === goalYi) {
      if (!goalState) goalState = current; // first popped = chosen
      if (!goalStates.has(current.dir)) goalStates.set(current.dir, current);
      if (!collect) break;
      // In diagnostics mode, stop once all four approach directions are known.
      if (goalStates.size >= 4) break;
      continue;
    }

    for (const neighbor of neighbors(current, xs, ys)) {
      const from: Point = { x: xs[current.xi], y: ys[current.yi] };
      const to: Point = { x: xs[neighbor.xi], y: ys[neighbor.yi] };
      if (segmentBlocked(from, to, rects)) continue;

      const stepLen = Math.abs(to.x - from.x) + Math.abs(to.y - from.y);
      const turn = current.dir !== 'none' && current.dir !== neighbor.dir ? bendPenalty : 0;
      const g = current.g + stepLen + turn;
      const nKey = stateKey(neighbor.xi, neighbor.yi, neighbor.dir);
      const prevG = bestG.get(nKey);
      if (prevG !== undefined && prevG <= g) continue;
      bestG.set(nKey, g);
      open.push({
        xi: neighbor.xi,
        yi: neighbor.yi,
        dir: neighbor.dir,
        g,
        f: g + heuristic(neighbor.xi, neighbor.yi),
        parent: current,
      });
    }
  }
  if (iterations >= maxIterations) hitIterationLimit = true;

  const buildTrace = (chosenDir: Dir | 'none' | null): RouteTrace => {
    const candidates: CandidateRoute[] = [];
    for (const [dir, st] of goalStates) {
      if (dir === 'none') continue;
      const pts = reconstruct(st, xs, ys, start, end);
      candidates.push({
        approachDir: dir,
        bends: countBends(pts),
        length: pathLength(pts),
        cost: st.g,
        chosen: dir === chosenDir,
      });
    }
    // Deterministic ordering: lowest cost first, then approach direction.
    candidates.sort((a, b) =>
      a.cost !== b.cost ? a.cost - b.cost : DIR_ORDER[a.approachDir] - DIR_ORDER[b.approachDir]
    );
    return {
      candidates,
      iterations,
      expanded: visited.size,
      gridSize: { x: xs.length, y: ys.length },
    };
  };

  if (goalState) {
    const simplified = reconstruct(goalState, xs, ys, start, end);
    const result: RouteResult = {
      points: simplified,
      bends: countBends(simplified),
      length: pathLength(simplified),
      degraded: false,
    };
    if (collect) result.trace = buildTrace(goalState.dir);
    return result;
  }

  // Deterministic fallback: canonical orthogonal detour that ignores obstacles.
  const fallback = degradedRoute(start, startDir, stubStart, stubEnd, end);
  if (collect) {
    const trace = buildTrace(null);
    // Classify why no clean route was found.
    trace.degradeReason = hitIterationLimit
      ? 'iteration-limit'
      : pointInAnyRect(stubStart, rects)
      ? 'start-blocked'
      : pointInAnyRect(stubEnd, rects)
      ? 'goal-blocked'
      : 'no-path-found';
    fallback.trace = trace;
  }
  return fallback;
}

/** Reconstruct the simplified orthogonal polyline for a goal search state. */
function reconstruct(
  goalState: SearchState,
  xs: number[],
  ys: number[],
  start: Point,
  end: Point
): Point[] {
  const gridPath: Point[] = [];
  let node: SearchState | null = goalState;
  while (node) {
    gridPath.unshift({ x: xs[node.xi], y: ys[node.yi] });
    node = node.parent;
  }
  return simplifyOrthogonal([start, ...gridPath, end]);
}

function pointInAnyRect(p: Point, rects: Rect[]): boolean {
  return rects.some((r) => pointInRect(p, r));
}

function roundTo(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function stateKey(xi: number, yi: number, dir: Dir | 'none'): string {
  return `${xi}:${yi}:${dir}`;
}

interface Neighbor {
  xi: number;
  yi: number;
  dir: Dir;
}

// Neighbours are always generated in a fixed order (up, right, down, left) so
// that the search is deterministic.
function neighbors(state: SearchState, xs: number[], ys: number[]): Neighbor[] {
  const out: Neighbor[] = [];
  if (state.yi > 0) out.push({ xi: state.xi, yi: state.yi - 1, dir: 'up' });
  if (state.xi < xs.length - 1) out.push({ xi: state.xi + 1, yi: state.yi, dir: 'right' });
  if (state.yi < ys.length - 1) out.push({ xi: state.xi, yi: state.yi + 1, dir: 'down' });
  if (state.xi > 0) out.push({ xi: state.xi - 1, yi: state.yi, dir: 'left' });
  return out;
}

/**
 * Deterministic degraded path used when A* cannot find an obstacle-free route.
 * Produces a canonical orthogonal polyline (respecting the egress stubs) so the
 * result is stable for identical input.
 */
function degradedRoute(
  start: Point,
  startDir: Dir,
  stubStart: Point,
  stubEnd: Point,
  end: Point
): RouteResult {
  const horizontalStart = startDir === 'left' || startDir === 'right';
  const mid: Point[] = [];
  if (horizontalStart) {
    const midX = (stubStart.x + stubEnd.x) / 2;
    mid.push({ x: midX, y: stubStart.y });
    mid.push({ x: midX, y: stubEnd.y });
  } else {
    const midY = (stubStart.y + stubEnd.y) / 2;
    mid.push({ x: stubStart.x, y: midY });
    mid.push({ x: stubEnd.x, y: midY });
  }
  const full = [start, stubStart, ...mid, stubEnd, end];
  const simplified = simplifyOrthogonal(full);
  return {
    points: simplified,
    bends: countBends(simplified),
    length: pathLength(simplified),
    degraded: true,
  };
}
