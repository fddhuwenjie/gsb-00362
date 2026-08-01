import { FlowNode, AnchorPosition, FlowLine, LineType, NodeGroup } from '@/types';
import { resolveLineForRender, Point } from '@/utils/routing';

export function getAnchorPoint(node: FlowNode, anchor: AnchorPosition): { x: number; y: number } {
  const centerX = node.x + node.width / 2;
  const centerY = node.y + node.height / 2;

  switch (anchor) {
    case 'top':
      return { x: centerX, y: node.y };
    case 'right':
      return { x: node.x + node.width, y: centerY };
    case 'bottom':
      return { x: centerX, y: node.y + node.height };
    case 'left':
      return { x: node.x, y: centerY };
  }
}

export function getNearestAnchor(
  node: FlowNode,
  point: { x: number; y: number }
): { anchor: AnchorPosition; distance: number } {
  const anchors: AnchorPosition[] = ['top', 'right', 'bottom', 'left'];
  let nearest: AnchorPosition = 'right';
  let minDistance = Infinity;

  for (const anchor of anchors) {
    const anchorPoint = getAnchorPoint(node, anchor);
    const distance = Math.hypot(point.x - anchorPoint.x, point.y - anchorPoint.y);
    if (distance < minDistance) {
      minDistance = distance;
      nearest = anchor;
    }
  }

  return { anchor: nearest, distance: minDistance };
}

function pointsToSvgPath(points: Point[]): string {
  if (points.length === 0) return '';
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i++) {
    d += ` L ${points[i].x} ${points[i].y}`;
  }
  return d;
}

export function getLinePath(
  line: FlowLine,
  nodes: FlowNode[],
  groups: NodeGroup[] = [],
  proxyMap?: Map<string, Point>
): { path: string; labelPosition: { x: number; y: number }; hidden: boolean; conflicts: number } {
  if (line.type === 'polyline') {
    const resolved = resolveLineForRender(line, nodes, groups, proxyMap);
    if (resolved.hidden) {
      return { path: '', labelPosition: { x: 0, y: 0 }, hidden: true, conflicts: 0 };
    }
    const path = pointsToSvgPath(resolved.points);
    return {
      path,
      labelPosition: resolved.labelPosition,
      hidden: false,
      conflicts: resolved.conflicts.length,
    };
  }

  const fromNode = nodes.find(n => n.id === line.fromNodeId);
  const toNode = nodes.find(n => n.id === line.toNodeId);

  if (!fromNode || !toNode) {
    return { path: '', labelPosition: { x: 0, y: 0 }, hidden: false, conflicts: 0 };
  }

  const start = getAnchorPoint(fromNode, line.fromAnchor);
  const end = getAnchorPoint(toNode, line.toAnchor);
  const midX = (start.x + end.x) / 2;
  const midY = (start.y + end.y) / 2;

  let path = '';
  const labelPosition = { x: midX, y: midY };

  switch (line.type) {
    case 'straight':
      path = `M ${start.x} ${start.y} L ${end.x} ${end.y}`;
      break;

    case 'curve': {
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const controlOffset = Math.min(Math.abs(dx), Math.abs(dy)) * 0.5 || 50;

      let cp1x = start.x;
      let cp1y = start.y;
      let cp2x = end.x;
      let cp2y = end.y;

      switch (line.fromAnchor) {
        case 'left':
          cp1x -= controlOffset;
          break;
        case 'right':
          cp1x += controlOffset;
          break;
        case 'top':
          cp1y -= controlOffset;
          break;
        case 'bottom':
          cp1y += controlOffset;
          break;
      }

      switch (line.toAnchor) {
        case 'left':
          cp2x -= controlOffset;
          break;
        case 'right':
          cp2x += controlOffset;
          break;
        case 'top':
          cp2y -= controlOffset;
          break;
        case 'bottom':
          cp2y += controlOffset;
          break;
      }

      path = `M ${start.x} ${start.y} C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${end.x} ${end.y}`;
      break;
    }
  }

  return {
    path,
    labelPosition,
    hidden: false,
    conflicts: 0,
  };
}

export function getTempLinePath(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  type: LineType,
  fromAnchor: AnchorPosition
): string {
  const midX = (startX + endX) / 2;
  const midY = (startY + endY) / 2;

  switch (type) {
    case 'straight':
      return `M ${startX} ${startY} L ${endX} ${endY}`;

    case 'polyline': {
      const fromHoriz = fromAnchor === 'left' || fromAnchor === 'right';
      if (fromHoriz) {
        return `M ${startX} ${startY} L ${midX} ${startY} L ${midX} ${endY} L ${endX} ${endY}`;
      } else {
        return `M ${startX} ${startY} L ${startX} ${midY} L ${endX} ${midY} L ${endX} ${endY}`;
      }
    }

    case 'curve': {
      const dx = endX - startX;
      const dy = endY - startY;
      const controlOffset = Math.min(Math.abs(dx), Math.abs(dy)) * 0.5 || 50;

      let cp1x = startX;
      let cp1y = startY;

      switch (fromAnchor) {
        case 'left':
          cp1x -= controlOffset;
          break;
        case 'right':
          cp1x += controlOffset;
          break;
        case 'top':
          cp1y -= controlOffset;
          break;
        case 'bottom':
          cp1y += controlOffset;
          break;
      }

      const cp2x = endX;
      const cp2y = endY;

      return `M ${startX} ${startY} C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${endX} ${endY}`;
    }
  }
}

export function isPointInNode(
  point: { x: number; y: number },
  node: FlowNode
): boolean {
  return (
    point.x >= node.x &&
    point.x <= node.x + node.width &&
    point.y >= node.y &&
    point.y <= node.y + node.height
  );
}

export function isPointNearLine(
  point: { x: number; y: number },
  line: FlowLine,
  nodes: FlowNode[],
  threshold: number = 8,
  groups: NodeGroup[] = []
): boolean {
  const resolved = resolveLineForRender(line, nodes, groups);
  if (resolved.hidden || resolved.points.length < 2) return false;

  for (let i = 1; i < resolved.points.length; i++) {
    const a = resolved.points[i - 1];
    const b = resolved.points[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    let t = 0;
    if (lenSq > 0) {
      t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lenSq;
      t = Math.max(0, Math.min(1, t));
    }
    const px = a.x + t * dx;
    const py = a.y + t * dy;
    if (Math.hypot(point.x - px, point.y - py) <= threshold) {
      return true;
    }
  }
  return false;
}

export function getSelectionBox(
  startX: number,
  startY: number,
  endX: number,
  endY: number
): { x: number; y: number; width: number; height: number } {
  const x = Math.min(startX, endX);
  const y = Math.min(startY, endY);
  const width = Math.abs(endX - startX);
  const height = Math.abs(endY - startY);
  return { x, y, width, height };
}

export function isNodeInSelectionBox(
  node: FlowNode,
  box: { x: number; y: number; width: number; height: number }
): boolean {
  const nodeCenterX = node.x + node.width / 2;
  const nodeCenterY = node.y + node.height / 2;

  return (
    nodeCenterX >= box.x &&
    nodeCenterX <= box.x + box.width &&
    nodeCenterY >= box.y &&
    nodeCenterY <= box.y + box.height
  );
}

export function checkAlignment(
  movingNodes: FlowNode[],
  allNodes: FlowNode[],
  threshold: number = 8
): { vertical: number[]; horizontal: number[] } {
  const vertical: number[] = [];
  const horizontal: number[] = [];

  const movingCenters = movingNodes.map(n => ({
    centerX: n.x + n.width / 2,
    centerY: n.y + n.height / 2,
    left: n.x,
    right: n.x + n.width,
    top: n.y,
    bottom: n.y + n.height,
  }));

  const otherNodes = allNodes.filter(n => !movingNodes.find(m => m.id === n.id));

  for (const other of otherNodes) {
    const otherCenterX = other.x + other.width / 2;
    const otherCenterY = other.y + other.height / 2;

    for (const moving of movingCenters) {
      if (Math.abs(moving.centerX - otherCenterX) <= threshold) {
        vertical.push(otherCenterX);
      }
      if (Math.abs(moving.left - other.x) <= threshold) {
        vertical.push(other.x);
      }
      if (Math.abs(moving.right - (other.x + other.width)) <= threshold) {
        vertical.push(other.x + other.width);
      }

      if (Math.abs(moving.centerY - otherCenterY) <= threshold) {
        horizontal.push(otherCenterY);
      }
      if (Math.abs(moving.top - other.y) <= threshold) {
        horizontal.push(other.y);
      }
      if (Math.abs(moving.bottom - (other.y + other.height)) <= threshold) {
        horizontal.push(other.y + other.height);
      }
    }
  }

  return {
    vertical: [...new Set(vertical)],
    horizontal: [...new Set(horizontal)],
  };
}

export function snapToGrid(value: number, gridSize: number = 20): number {
  return Math.round(value / gridSize) * gridSize;
}

export function getNodeShapePath(node: FlowNode): string {
  const { x, y, width, height, type } = node;

  switch (type) {
    case 'rectangle':
      return `M ${x} ${y} L ${x + width} ${y} L ${x + width} ${y + height} L ${x} ${y + height} Z`;

    case 'rounded-rect': {
      const r = 10;
      return `
        M ${x + r} ${y}
        L ${x + width - r} ${y}
        Q ${x + width} ${y}, ${x + width} ${y + r}
        L ${x + width} ${y + height - r}
        Q ${x + width} ${y + height}, ${x + width - r} ${y + height}
        L ${x + r} ${y + height}
        Q ${x} ${y + height}, ${x} ${y + height - r}
        L ${x} ${y + r}
        Q ${x} ${y}, ${x + r} ${y}
        Z
      `;
    }

    case 'diamond':
      return `
        M ${x + width / 2} ${y}
        L ${x + width} ${y + height / 2}
        L ${x + width / 2} ${y + height}
        L ${x} ${y + height / 2}
        Z
      `;

    case 'ellipse': {
      const cx = x + width / 2;
      const rx = width / 2;
      const ry = height / 2;
      return `
        M ${cx} ${y}
        A ${rx} ${ry} 0 1 1 ${cx} ${y + height}
        A ${rx} ${ry} 0 1 1 ${cx} ${y}
        Z
      `;
    }

    case 'parallelogram': {
      const offset = width * 0.15;
      return `
        M ${x + offset} ${y}
        L ${x + width} ${y}
        L ${x + width - offset} ${y + height}
        L ${x} ${y + height}
        Z
      `;
    }

    default:
      return `M ${x} ${y} L ${x + width} ${y} L ${x + width} ${y + height} L ${x} ${y + height} Z`;
  }
}
