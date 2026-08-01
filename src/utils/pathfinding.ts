import { FlowNode } from '@/types';

interface GridPoint {
  x: number;
  y: number;
}

interface AStarNode {
  point: GridPoint;
  g: number;
  h: number;
  f: number;
  parent: AStarNode | null;
}

const GRID_SIZE = 10;
const OBSTACLE_PADDING = 20;

function heuristic(a: GridPoint, b: GridPoint): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function getNeighbors(point: GridPoint): GridPoint[] {
  return [
    { x: point.x + GRID_SIZE, y: point.y },
    { x: point.x - GRID_SIZE, y: point.y },
    { x: point.x, y: point.y + GRID_SIZE },
    { x: point.x, y: point.y - GRID_SIZE },
    { x: point.x + GRID_SIZE, y: point.y + GRID_SIZE },
    { x: point.x - GRID_SIZE, y: point.y + GRID_SIZE },
    { x: point.x + GRID_SIZE, y: point.y - GRID_SIZE },
    { x: point.x - GRID_SIZE, y: point.y - GRID_SIZE },
  ];
}

function isPointInObstacle(point: GridPoint, obstacles: FlowNode[], excludeIds: string[] = []): boolean {
  for (const obstacle of obstacles) {
    if (excludeIds.includes(obstacle.id)) continue;
    if (
      point.x >= obstacle.x - OBSTACLE_PADDING &&
      point.x <= obstacle.x + obstacle.width + OBSTACLE_PADDING &&
      point.y >= obstacle.y - OBSTACLE_PADDING &&
      point.y <= obstacle.y + obstacle.height + OBSTACLE_PADDING
    ) {
      return true;
    }
  }
  return false;
}

export function findOptimalPath(
  start: GridPoint,
  end: GridPoint,
  obstacles: FlowNode[],
  excludeNodeIds: string[] = []
): GridPoint[] {
  const startNode: AStarNode = {
    point: { x: Math.round(start.x / GRID_SIZE) * GRID_SIZE, y: Math.round(start.y / GRID_SIZE) * GRID_SIZE },
    g: 0,
    h: heuristic(start, end),
    f: heuristic(start, end),
    parent: null,
  };

  const openSet: AStarNode[] = [startNode];
  const closedSet = new Set<string>();
  const nodeMap = new Map<string, AStarNode>();
  nodeMap.set(`${startNode.point.x},${startNode.point.y}`, startNode);

  let iterations = 0;
  const maxIterations = 10000;

  while (openSet.length > 0 && iterations < maxIterations) {
    iterations++;
    openSet.sort((a, b) => a.f - b.f);
    const current = openSet.shift()!;

    const pointKey = `${current.point.x},${current.point.y}`;
    if (closedSet.has(pointKey)) continue;
    closedSet.add(pointKey);

    if (Math.abs(current.point.x - end.x) < GRID_SIZE && Math.abs(current.point.y - end.y) < GRID_SIZE) {
      const path: GridPoint[] = [];
      let node: AStarNode | null = current;
      while (node) {
        path.unshift(node.point);
        node = node.parent;
      }
      return simplifyPath(path);
    }

    for (const neighbor of getNeighbors(current.point)) {
      const neighborKey = `${neighbor.x},${neighbor.y}`;
      if (closedSet.has(neighborKey)) continue;

      if (isPointInObstacle(neighbor, obstacles, excludeNodeIds)) continue;

      const tentativeG = current.g + GRID_SIZE;
      const h = heuristic(neighbor, end);
      const f = tentativeG + h;

      const existingNode = nodeMap.get(neighborKey);
      if (!existingNode || tentativeG < existingNode.g) {
        const newNode: AStarNode = {
          point: neighbor,
          g: tentativeG,
          h,
          f,
          parent: current,
        };
        nodeMap.set(neighborKey, newNode);
        openSet.push(newNode);
      }
    }
  }

  return [start, end];
}

function simplifyPath(path: GridPoint[]): GridPoint[] {
  if (path.length <= 2) return path;

  const simplified: GridPoint[] = [path[0]];
  let lastDirection = { x: 0, y: 0 };

  for (let i = 1; i < path.length - 1; i++) {
    const direction = {
      x: Math.sign(path[i + 1].x - path[i].x),
      y: Math.sign(path[i + 1].y - path[i].y),
    };
    if (direction.x !== lastDirection.x || direction.y !== lastDirection.y) {
      simplified.push(path[i]);
      lastDirection = direction;
    }
  }

  simplified.push(path[path.length - 1]);
  return simplified;
}
