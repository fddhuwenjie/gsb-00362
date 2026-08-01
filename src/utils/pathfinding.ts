import { AnchorPosition, RoutePoint } from '@/types';

export interface RouterObstacle {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  kind?: 'node' | 'group' | 'label';
}

export type RouteDirection = AnchorPosition;
export type PortDirection = RouteDirection | 'free';

/** 搜索过程中实际评估过的候选路线 */
export interface PathCandidate {
  points: RoutePoint[];
  length: number;
  bends: number;
  score: number;
}

export interface SegmentDiagnostics {
  startStubBlocked: boolean;
  endStubBlocked: boolean;
  searchFailed: boolean;
  candidates: PathCandidate[];
}

export interface OrthogonalPathRequest {
  start: RoutePoint;
  startDir: PortDirection;
  end: RoutePoint;
  endDir: PortDirection;
  /** 已加安全间距的障碍矩形 */
  obstacles: RouterObstacle[];
  /** 障碍外的额外间隙，默认 10 */
  clearance?: number;
  /** 强制途经的顶点（即使位于障碍内也保留，用于冲突固定折点） */
  allowVertices?: RoutePoint[];
  /** 收集搜索过程中评估的候选路线（用于诊断视图） */
  collectCandidates?: boolean;
}

export interface OrthogonalPathResult {
  points: RoutePoint[];
  fallback: boolean;
  diagnostics?: SegmentDiagnostics;
}

export const ROUTE_CLEARANCE = 10;
const BEND_PENALTY = 1000000;
const MAX_ITERATIONS = 200000;
const EPS = 1e-6;

const DIR_ORDER: RouteDirection[] = ['top', 'right', 'bottom', 'left'];
const DIR_VECTOR: Record<RouteDirection, { dx: number; dy: number }> = {
  top: { dx: 0, dy: -1 },
  right: { dx: 1, dy: 0 },
  bottom: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 },
};

function isHorizontal(dir: RouteDirection): boolean {
  return dir === 'left' || dir === 'right';
}

function insideStrict(p: RoutePoint, r: RouterObstacle): boolean {
  return p.x > r.x && p.x < r.x + r.width && p.y > r.y && p.y < r.y + r.height;
}

/** p 在 rect 内部时，沿 dir 走出 rect 边界的距离 */
function exitDistance(p: RoutePoint, dir: RouteDirection, r: RouterObstacle): number {
  switch (dir) {
    case 'right':
      return r.x + r.width - p.x;
    case 'left':
      return p.x - r.x;
    case 'bottom':
      return r.y + r.height - p.y;
    case 'top':
      return p.y - r.y;
  }
}

/** 射线从 p 沿 dir 首次进入 rect 内部的距离；不相交返回 null */
function entryDistance(p: RoutePoint, dir: RouteDirection, r: RouterObstacle): number | null {
  const { dx, dy } = DIR_VECTOR[dir];
  let tmin = -Infinity;
  let tmax = Infinity;

  if (dx === 0) {
    if (p.x <= r.x || p.x >= r.x + r.width) return null;
  } else {
    const t1 = (r.x - p.x) / dx;
    const t2 = (r.x + r.width - p.x) / dx;
    tmin = Math.max(tmin, Math.min(t1, t2));
    tmax = Math.min(tmax, Math.max(t1, t2));
  }

  if (dy === 0) {
    if (p.y <= r.y || p.y >= r.y + r.height) return null;
  } else {
    const t1 = (r.y - p.y) / dy;
    const t2 = (r.y + r.height - p.y) / dy;
    tmin = Math.max(tmin, Math.min(t1, t2));
    tmax = Math.min(tmax, Math.max(t1, t2));
  }

  if (tmax < tmin || tmax <= EPS) return null;
  return Math.max(tmin, EPS);
}

interface StubResult {
  point: RoutePoint;
  blocked: boolean;
}

/**
 * 计算端口引出段：从端口沿端口方向走出自身障碍并留出间隙。
 * 若正前方障碍与自身障碍之间没有可行间隙，则标记 blocked（触发降级）。
 */
function computeStub(
  p: RoutePoint,
  dir: RouteDirection,
  obstacles: RouterObstacle[],
  clearance: number
): StubResult {
  let ownExit = 0;
  for (const o of obstacles) {
    if (insideStrict(p, o)) {
      ownExit = Math.max(ownExit, exitDistance(p, dir, o));
    }
  }

  const desired = (ownExit > 0 ? ownExit : clearance) + clearance;

  let ahead: number | null = null;
  for (const o of obstacles) {
    if (insideStrict(p, o)) continue;
    const d = entryDistance(p, dir, o);
    if (d !== null && (ahead === null || d < ahead)) {
      ahead = d;
    }
  }

  let length = desired;
  let blocked = false;
  if (ahead !== null && ahead <= desired + EPS) {
    if (ahead > ownExit + EPS) {
      length = ownExit + (ahead - ownExit) / 2;
    } else {
      blocked = true;
      length = ownExit + clearance;
    }
  }

  const { dx, dy } = DIR_VECTOR[dir];
  return { point: { x: p.x + dx * length, y: p.y + dy * length }, blocked };
}

/** 水平/竖直线段是否穿过任何障碍内部 */
function segmentCrossesObstacle(
  a: RoutePoint,
  b: RoutePoint,
  obstacles: RouterObstacle[]
): boolean {
  for (const o of obstacles) {
    if (a.y === b.y) {
      const y = a.y;
      if (y <= o.y || y >= o.y + o.height) continue;
      const lo = Math.min(a.x, b.x);
      const hi = Math.max(a.x, b.x);
      if (Math.max(lo, o.x) < Math.min(hi, o.x + o.width)) return true;
    } else if (a.x === b.x) {
      const x = a.x;
      if (x <= o.x || x >= o.x + o.width) continue;
      const lo = Math.min(a.y, b.y);
      const hi = Math.max(a.y, b.y);
      if (Math.max(lo, o.y) < Math.min(hi, o.y + o.height)) return true;
    }
  }
  return false;
}

interface SearchNode {
  x: number;
  y: number;
  dir: RouteDirection;
  g: number;
  f: number;
  h: number;
  key: string;
}

function keyOf(x: number, y: number, dir: RouteDirection): string {
  return `${x},${y},${dir}`;
}

function manhattan(a: RoutePoint, b: RoutePoint): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/**
 * 确定性正交路由：
 * 1. 端口沿端口方向走出引出段；
 * 2. 在“障碍边界外扩线 + 端点坐标线”构成的正交可见图上做 A*，
 *    代价 = 长度 + 折弯惩罚（折弯优先，长度次之）；
 * 3. 全部比较使用全序规则，相同输入必得相同路径；
 * 4. 无可行路线时返回确定性的降级折线（fallback=true）。
 */
export function findOrthogonalPath(request: OrthogonalPathRequest): OrthogonalPathResult {
  const clearance = request.clearance ?? ROUTE_CLEARANCE;
  const obstacles = request.obstacles;
  const allowVertices = request.allowVertices ?? [];
  const collect = request.collectCandidates ?? false;
  const { start, end, startDir, endDir } = request;

  let fallback = false;
  let startStubBlocked = false;
  let endStubBlocked = false;

  let startStub: RoutePoint = start;
  let endStub: RoutePoint = end;
  if (startDir !== 'free') {
    const stub = computeStub(start, startDir, obstacles, clearance);
    startStub = stub.point;
    fallback = fallback || stub.blocked;
    startStubBlocked = stub.blocked;
  }
  if (endDir !== 'free') {
    const stub = computeStub(end, endDir, obstacles, clearance);
    endStub = stub.point;
    fallback = fallback || stub.blocked;
    endStubBlocked = stub.blocked;
  }

  // 构造正交可见图坐标
  const xsSet = new Set<number>();
  const ysSet = new Set<number>();
  const addCoord = (x: number, y: number) => {
    xsSet.add(x);
    ysSet.add(y);
  };
  addCoord(startStub.x, startStub.y);
  addCoord(endStub.x, endStub.y);
  addCoord(start.x, start.y);
  addCoord(end.x, end.y);
  for (const v of allowVertices) addCoord(v.x, v.y);
  for (const o of obstacles) {
    xsSet.add(o.x - clearance);
    xsSet.add(o.x + o.width + clearance);
    ysSet.add(o.y - clearance);
    ysSet.add(o.y + o.height + clearance);
  }

  const xs = Array.from(xsSet).sort((a, b) => a - b);
  const ys = Array.from(ysSet).sort((a, b) => a - b);

  const isAllowed = (x: number, y: number): boolean => {
    for (const v of allowVertices) {
      if (v.x === x && v.y === y) return true;
    }
    if ((x === startStub.x && y === startStub.y) || (x === endStub.x && y === endStub.y)) {
      return true;
    }
    for (const o of obstacles) {
      if (insideStrict({ x, y }, o)) return false;
    }
    return true;
  };

  // 顶点表与邻接表
  const vertexId = new Map<string, number>();
  const vertices: RoutePoint[] = [];
  const getVertex = (x: number, y: number): number => {
    const k = `${x},${y}`;
    let id = vertexId.get(k);
    if (id === undefined) {
      id = vertices.length;
      vertices.push({ x, y });
      vertexId.set(k, id);
    }
    return id;
  };

  const rows = new Map<number, number[]>(); // y -> xs
  const cols = new Map<number, number[]>(); // x -> ys
  for (const x of xs) {
    for (const y of ys) {
      if (!isAllowed(x, y)) continue;
      getVertex(x, y);
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y)!.push(x);
      if (!cols.has(x)) cols.set(x, []);
      cols.get(x)!.push(y);
    }
  }

  const neighbors = new Map<number, number[]>();
  const addEdge = (a: number, b: number) => {
    if (!neighbors.has(a)) neighbors.set(a, []);
    neighbors.get(a)!.push(b);
  };
  // 按行/列连接相邻顶点；与强制途经点相连的边允许穿透障碍（冲突折点保留可达）
  const isAllowVertex = (x: number, y: number): boolean =>
    allowVertices.some(v => v.x === x && v.y === y);
  for (const [y, rowXs] of rows) {
    for (let i = 0; i + 1 < rowXs.length; i++) {
      const a: RoutePoint = { x: rowXs[i], y };
      const b: RoutePoint = { x: rowXs[i + 1], y };
      const forced = isAllowVertex(a.x, a.y) || isAllowVertex(b.x, b.y);
      if (!forced && segmentCrossesObstacle(a, b, obstacles)) continue;
      const ia = vertexId.get(`${a.x},${a.y}`)!;
      const ib = vertexId.get(`${b.x},${b.y}`)!;
      addEdge(ia, ib);
      addEdge(ib, ia);
    }
  }
  for (const [x, colYs] of cols) {
    for (let i = 0; i + 1 < colYs.length; i++) {
      const a: RoutePoint = { x, y: colYs[i] };
      const b: RoutePoint = { x, y: colYs[i + 1] };
      const forced = isAllowVertex(a.x, a.y) || isAllowVertex(b.x, b.y);
      if (!forced && segmentCrossesObstacle(a, b, obstacles)) continue;
      const ia = vertexId.get(`${a.x},${a.y}`)!;
      const ib = vertexId.get(`${b.x},${b.y}`)!;
      addEdge(ia, ib);
      addEdge(ib, ia);
    }
  }

  const startVid = vertexId.get(`${startStub.x},${startStub.y}`);
  const endVid = vertexId.get(`${endStub.x},${endStub.y}`);

  let pathPoints: RoutePoint[] | null = null;
  const parent = new Map<string, string>();
  const goalHits: { cost: number; key: string }[] = [];
  const reconstruct = (goalKey: string): RoutePoint[] => {
    const pts: RoutePoint[] = [];
    let k: string | undefined = goalKey;
    while (k) {
      const [x, y] = k.split(',').map(Number);
      pts.unshift({ x, y });
      k = parent.get(k);
    }
    return pts;
  };

  if (startVid !== undefined && endVid !== undefined) {
    if (startVid === endVid) {
      pathPoints = [startStub];
    } else {
      const initialDirs: RouteDirection[] =
        startDir === 'free' ? DIR_ORDER : [startDir];

      const dist = new Map<string, number>();
      const open: SearchNode[] = [];

      for (const d of initialDirs) {
        const key = keyOf(startStub.x, startStub.y, d);
        const h = manhattan(startStub, endStub);
        dist.set(key, 0);
        open.push({ x: startStub.x, y: startStub.y, dir: d, g: 0, f: h, h, key });
      }

      let bestGoalKey: string | null = null;
      let bestGoalCost = Infinity;
      let iterations = 0;

      const dirOf = (a: RoutePoint, b: RoutePoint): RouteDirection => {
        if (b.x > a.x) return 'right';
        if (b.x < a.x) return 'left';
        if (b.y > a.y) return 'bottom';
        return 'top';
      };

      while (open.length > 0 && iterations < MAX_ITERATIONS) {
        iterations++;
        // 全序比较：f -> h -> x -> y -> dir，保证确定性
        let minIdx = 0;
        for (let i = 1; i < open.length; i++) {
          const c = open[i];
          const m = open[minIdx];
          if (
            c.f < m.f - EPS ||
            (Math.abs(c.f - m.f) <= EPS &&
              (c.h < m.h - EPS ||
                (Math.abs(c.h - m.h) <= EPS &&
                  (c.x < m.x ||
                    (c.x === m.x &&
                      (c.y < m.y ||
                        (c.y === m.y &&
                          DIR_ORDER.indexOf(c.dir) < DIR_ORDER.indexOf(m.dir))))))))
          ) {
            minIdx = i;
          }
        }
        const current = open.splice(minIdx, 1)[0];

        if (current.g > (dist.get(current.key) ?? Infinity) + EPS) continue;

        // 候选收集模式：扩展搜索界（多允许一个折弯），收集真实评估过的备选路线
        const bound = collect ? bestGoalCost + BEND_PENALTY : bestGoalCost;
        if (bestGoalKey !== null && current.f >= bound - EPS) break;

        const isGoal = current.x === endStub.x && current.y === endStub.y;
        if (isGoal) {
          const finalBend =
            endDir !== 'free' && current.dir !== endDir ? BEND_PENALTY : 0;
          const total = current.g + finalBend;
          if (total < bestGoalCost - EPS) {
            bestGoalCost = total;
            bestGoalKey = current.key;
          }
          if (collect) {
            goalHits.push({ cost: total, key: current.key });
            goalHits.sort((a, b) => a.cost - b.cost || (a.key < b.key ? -1 : 1));
            if (goalHits.length > 12) goalHits.length = 12;
          }
          continue;
        }

        const cv = vertices[vertexId.get(`${current.x},${current.y}`)!];
        const nbs = neighbors.get(vertexId.get(`${current.x},${current.y}`)!) ?? [];
        for (const nbId of nbs) {
          const nv = vertices[nbId];
          const nd = dirOf(cv, nv);
          const bend = nd !== current.dir ? BEND_PENALTY : 0;
          const g = current.g + manhattan(cv, nv) + bend;
          const nKey = keyOf(nv.x, nv.y, nd);
          if (g + EPS < (dist.get(nKey) ?? Infinity)) {
            dist.set(nKey, g);
            parent.set(nKey, current.key);
            const h = manhattan(nv, endStub);
            open.push({ x: nv.x, y: nv.y, dir: nd, g, f: g + h, h, key: nKey });
          }
        }
      }

      if (bestGoalKey !== null) {
        pathPoints = reconstruct(bestGoalKey);
      } else {
        fallback = true;
      }
    }
  } else {
    fallback = true;
  }

  const assembleFull = (pp: RoutePoint[]): RoutePoint[] => {
    const f: RoutePoint[] = [];
    if (startDir !== 'free') f.push(start);
    f.push(...pp);
    if (endDir !== 'free') f.push(end);
    return f;
  };

  let full: RoutePoint[];
  if (pathPoints) {
    full = assembleFull(pathPoints);
  } else {
    full = buildFallbackPath(start, startDir, end, endDir, startStub, endStub);
  }

  const protectedPoints = new Set<string>(
    allowVertices.map(v => `${v.x},${v.y}`)
  );
  // 输出统一拷贝为纯 {x,y}，避免引用外部对象
  const points = simplifyPath(full, protectedPoints).map(p => ({ x: p.x, y: p.y }));

  let diagnostics: SegmentDiagnostics | undefined;
  if (collect) {
    const seen = new Set<string>();
    const candidates: PathCandidate[] = [];
    for (const hit of goalHits) {
      const cPoints = simplifyPath(assembleFull(reconstruct(hit.key)), protectedPoints).map(p => ({
        x: p.x,
        y: p.y,
      }));
      const sig = JSON.stringify(cPoints);
      if (seen.has(sig)) continue;
      seen.add(sig);
      // 评分与搜索同一成本模型：折弯 × 惩罚 + 长度（引出段恒定，排序与搜索一致）
      candidates.push({
        points: cPoints,
        length: pathLengthOf(cPoints),
        bends: bendsOf(cPoints),
        score: bendsOf(cPoints) * BEND_PENALTY + pathLengthOf(cPoints),
      });
      if (candidates.length >= 4) break;
    }
    diagnostics = {
      startStubBlocked,
      endStubBlocked,
      searchFailed: pathPoints === null,
      candidates,
    };
  }

  return { points, fallback, diagnostics };
}

function pathLengthOf(points: RoutePoint[]): number {
  let total = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    total += Math.abs(points[i + 1].x - points[i].x) + Math.abs(points[i + 1].y - points[i].y);
  }
  return total;
}

function bendsOf(points: RoutePoint[]): number {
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

/** 无可行路线时的确定性降级折线 */
function buildFallbackPath(
  start: RoutePoint,
  startDir: PortDirection,
  end: RoutePoint,
  endDir: PortDirection,
  startStub: RoutePoint,
  endStub: RoutePoint
): RoutePoint[] {
  if (startDir === 'free' || endDir === 'free') {
    const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    if (startDir === 'free' && endDir === 'free') {
      return [start, { x: mid.x, y: start.y }, { x: mid.x, y: end.y }, end];
    }
    const fixedPt = startDir === 'free' ? end : start;
    const freePt = startDir === 'free' ? start : end;
    return startDir === 'free'
      ? [freePt, { x: freePt.x, y: fixedPt.y }, fixedPt]
      : [fixedPt, { x: freePt.x, y: fixedPt.y }, freePt];
  }

  const fromH = isHorizontal(startDir);
  const toH = isHorizontal(endDir);
  if (fromH && toH) {
    const midX = (startStub.x + endStub.x) / 2;
    return [
      start,
      startStub,
      { x: midX, y: startStub.y },
      { x: midX, y: endStub.y },
      endStub,
      end,
    ];
  }
  if (!fromH && !toH) {
    const midY = (startStub.y + endStub.y) / 2;
    return [
      start,
      startStub,
      { x: startStub.x, y: midY },
      { x: endStub.x, y: midY },
      endStub,
      end,
    ];
  }
  if (fromH) {
    return [start, startStub, { x: endStub.x, y: startStub.y }, endStub, end];
  }
  return [start, startStub, { x: startStub.x, y: endStub.y }, endStub, end];
}

/** 去除重复点与共线中间点；protectedPoints 中的点始终保留 */
function simplifyPath(path: RoutePoint[], protectedPoints: Set<string>): RoutePoint[] {
  if (path.length === 0) return path;

  const deduped: RoutePoint[] = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const last = deduped[deduped.length - 1];
    if (Math.abs(path[i].x - last.x) > EPS || Math.abs(path[i].y - last.y) > EPS) {
      deduped.push(path[i]);
    }
  }

  if (deduped.length <= 2) return deduped;

  const result: RoutePoint[] = [deduped[0]];
  for (let i = 1; i < deduped.length - 1; i++) {
    const prev = result[result.length - 1];
    const cur = deduped[i];
    const next = deduped[i + 1];
    const isProtected = protectedPoints.has(`${cur.x},${cur.y}`);
    const collinear =
      (Math.abs(prev.x - cur.x) <= EPS && Math.abs(cur.x - next.x) <= EPS) ||
      (Math.abs(prev.y - cur.y) <= EPS && Math.abs(cur.y - next.y) <= EPS);
    if (!isProtected && collinear) continue;
    result.push(cur);
  }
  result.push(deduped[deduped.length - 1]);
  return result;
}
