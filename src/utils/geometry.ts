import { FlowNode, AnchorPosition, FlowLine, LineType } from '@/types';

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

/** Midpoint (by arc length) of a route polyline, used to position labels. */
export function routePolylineMidpoint(points: { x: number; y: number }[]): { x: number; y: number } {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return points[0];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.abs(points[i].x - points[i - 1].x) + Math.abs(points[i].y - points[i - 1].y);
  }
  const half = total / 2;
  let acc = 0;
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

export function getLinePath(
  line: FlowLine,
  nodes: FlowNode[]
): { path: string; labelPosition: { x: number; y: number } } {
  const fromNode = nodes.find(n => n.id === line.fromNodeId);
  const toNode = nodes.find(n => n.id === line.toNodeId);

  if (!fromNode || !toNode) {
    return { path: '', labelPosition: { x: 0, y: 0 } };
  }

  const start = getAnchorPoint(fromNode, line.fromAnchor);
  const end = getAnchorPoint(toNode, line.toAnchor);
  const midX = (start.x + end.x) / 2;
  const midY = (start.y + end.y) / 2;

  let path = '';
  let labelPosition = { x: midX, y: midY };

  // Prefer the deterministic orthogonal route computed by the router.
  if (line.routePoints && line.routePoints.length >= 2) {
    const pts = line.routePoints;
    path = `M ${pts[0].x} ${pts[0].y}` + pts.slice(1).map(p => ` L ${p.x} ${p.y}`).join('');
    labelPosition = routePolylineMidpoint(pts);
    return { path, labelPosition };
  }

  if (line.waypoints && line.waypoints.length > 0 && line.type === 'polyline') {
    const allPoints = [start, ...line.waypoints, end];
    path = `M ${start.x} ${start.y}` + allPoints.slice(1).map(p => ` L ${p.x} ${p.y}`).join('');

    const midIndex = Math.floor(allPoints.length / 2);
    if (allPoints.length >= 2) {
      const p1 = allPoints[midIndex - 1] || allPoints[0];
      const p2 = allPoints[midIndex] || allPoints[allPoints.length - 1];
      labelPosition = {
        x: (p1.x + p2.x) / 2,
        y: (p1.y + p2.y) / 2,
      };
    }
    return { path, labelPosition };
  }

  switch (line.type) {
    case 'straight':
      path = `M ${start.x} ${start.y} L ${end.x} ${end.y}`;
      break;

    case 'polyline': {
      let points: { x: number; y: number }[] = [start];

      const fromHoriz = line.fromAnchor === 'left' || line.fromAnchor === 'right';
      const toHoriz = line.toAnchor === 'left' || line.toAnchor === 'right';

      if (fromHoriz && toHoriz) {
        const mid = (start.x + end.x) / 2;
        points.push({ x: mid, y: start.y });
        points.push({ x: mid, y: end.y });
      } else if (!fromHoriz && !toHoriz) {
        const mid = (start.y + end.y) / 2;
        points.push({ x: start.x, y: mid });
        points.push({ x: end.x, y: mid });
      } else if (fromHoriz && !toHoriz) {
        points.push({ x: end.x, y: start.y });
      } else {
        points.push({ x: start.x, y: end.y });
      }

      points.push(end);
      path = `M ${start.x} ${start.y}` + points.slice(1).map(p => ` L ${p.x} ${p.y}`).join('');
      break;
    }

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
  threshold: number = 8
): boolean {
  const fromNode = nodes.find(n => n.id === line.fromNodeId);
  const toNode = nodes.find(n => n.id === line.toNodeId);

  if (!fromNode || !toNode) return false;

  const start = getAnchorPoint(fromNode, line.fromAnchor);
  const end = getAnchorPoint(toNode, line.toAnchor);

  const A = point.x - start.x;
  const B = point.y - start.y;
  const C = end.x - start.x;
  const D = end.y - start.y;

  const dot = A * C + B * D;
  const lenSq = C * C + D * D;
  let param = -1;

  if (lenSq !== 0) {
    param = dot / lenSq;
  }

  let xx, yy;

  if (param < 0) {
    xx = start.x;
    yy = start.y;
  } else if (param > 1) {
    xx = end.x;
    yy = end.y;
  } else {
    xx = start.x + param * C;
    yy = start.y + param * D;
  }

  const distance = Math.hypot(point.x - xx, point.y - yy);
  return distance <= threshold;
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
      const cy = y + height / 2;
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
