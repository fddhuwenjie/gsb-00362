import { FlowNode, FlowLine, VersionSnapshot, DiffResult, DiffType } from '@/types';

export function compareVersions(
  versionA: VersionSnapshot,
  versionB: VersionSnapshot
): DiffResult[] {
  const diffs: DiffResult[] = [];

  const nodesA = new Map(versionA.nodes.map(n => [n.id, n]));
  const nodesB = new Map(versionB.nodes.map(n => [n.id, n]));

  for (const [id, node] of nodesA) {
    if (!nodesB.has(id)) {
      diffs.push({
        diffType: 'removed',
        type: 'node',
        id: id,
        oldValue: node,
      });
    } else {
      const nodeB = nodesB.get(id)!;
      const diffType = getNodeDiffType(node, nodeB);
      if (diffType) {
        diffs.push({
          diffType: diffType,
          type: 'node',
          id: id,
          oldValue: node,
          newValue: nodeB,
        });
      }
    }
  }

  for (const [id, node] of nodesB) {
    if (!nodesA.has(id)) {
      diffs.push({
        diffType: 'added',
        type: 'node',
        id: id,
        newValue: node,
      });
    }
  }

  const linesA = new Map(versionA.lines.map(l => [l.id, l]));
  const linesB = new Map(versionB.lines.map(l => [l.id, l]));

  for (const [id, line] of linesA) {
    if (!linesB.has(id)) {
      diffs.push({
        diffType: 'removed',
        type: 'line',
        id: id,
        oldValue: line,
      });
    } else {
      const lineB = linesB.get(id)!;
      if (isLineModified(line, lineB)) {
        diffs.push({
          diffType: 'modified',
          type: 'line',
          id: id,
          oldValue: line,
          newValue: lineB,
        });
      }
    }
  }

  for (const [id, line] of linesB) {
    if (!linesA.has(id)) {
      diffs.push({
        diffType: 'added',
        type: 'line',
        id: id,
        newValue: line,
      });
    }
  }

  return diffs;
}

function getNodeDiffType(nodeA: FlowNode, nodeB: FlowNode): DiffType | null {
  const positionChanged = nodeA.x !== nodeB.x || nodeA.y !== nodeB.y;
  const otherChanges = nodeA.text !== nodeB.text ||
    nodeA.width !== nodeB.width ||
    nodeA.height !== nodeB.height ||
    nodeA.bgColor !== nodeB.bgColor ||
    nodeA.borderColor !== nodeB.borderColor ||
    nodeA.fontSize !== nodeB.fontSize;

  if (positionChanged && !otherChanges) {
    return 'moved';
  }
  if (positionChanged || otherChanges) {
    return 'modified';
  }
  return null;
}

function isLineModified(lineA: FlowLine, lineB: FlowLine): boolean {
  return lineA.label !== lineB.label ||
    lineA.color !== lineB.color ||
    lineA.width !== lineB.width ||
    lineA.type !== lineB.type ||
    lineA.arrowStart !== lineB.arrowStart ||
    lineA.arrowEnd !== lineB.arrowEnd ||
    lineA.fromAnchor !== lineB.fromAnchor ||
    lineA.toAnchor !== lineB.toAnchor ||
    !!lineA.degraded !== !!lineB.degraded ||
    lineA.pathHash !== lineB.pathHash ||
    lineA.routeVersion !== lineB.routeVersion ||
    lineA.waypointVersion !== lineB.waypointVersion ||
    !pointsEqual(lineA.waypoints, lineB.waypoints) ||
    !pointsEqual(lineA.routePoints, lineB.routePoints) ||
    !numbersEqual(lineA.conflictWaypoints, lineB.conflictWaypoints);
}

function pointsEqual(
  a?: { x: number; y: number }[],
  b?: { x: number; y: number }[]
): boolean {
  const la = a?.length ?? 0;
  const lb = b?.length ?? 0;
  if (la !== lb) return false;
  for (let i = 0; i < la; i++) {
    if (a![i].x !== b![i].x || a![i].y !== b![i].y) return false;
  }
  return true;
}

function numbersEqual(a?: number[], b?: number[]): boolean {
  const la = a?.length ?? 0;
  const lb = b?.length ?? 0;
  if (la !== lb) return false;
  for (let i = 0; i < la; i++) {
    if (a![i] !== b![i]) return false;
  }
  return true;
}

export function formatTimestamp(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const diff = now.getTime() - date.getTime();

  if (diff < 60000) {
    return '刚刚';
  }
  if (diff < 3600000) {
    return `${Math.floor(diff / 60000)} 分钟前`;
  }
  if (diff < 86400000) {
    return `${Math.floor(diff / 3600000)} 小时前`;
  }
  if (diff < 604800000) {
    return `${Math.floor(diff / 86400000)} 天前`;
  }

  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function generateVersionDescription(
  oldNodes: FlowNode[],
  newNodes: FlowNode[],
  oldLines: FlowLine[],
  newLines: FlowLine[]
): string {
  const addedNodes = newNodes.length - oldNodes.length;
  const addedLines = newLines.length - oldLines.length;

  const actions: string[] = [];
  if (addedNodes > 0) actions.push(`添加 ${addedNodes} 个节点`);
  if (addedNodes < 0) actions.push(`删除 ${Math.abs(addedNodes)} 个节点`);
  if (addedLines > 0) actions.push(`添加 ${addedLines} 条连线`);
  if (addedLines < 0) actions.push(`删除 ${Math.abs(addedLines)} 条连线`);

  if (actions.length === 0) {
    const movedCount = newNodes.filter((n) => {
      const oldNode = oldNodes.find(on => on.id === n.id);
      return oldNode && (oldNode.x !== n.x || oldNode.y !== n.y);
    }).length;
    if (movedCount > 0) {
      actions.push(`移动 ${movedCount} 个节点`);
    } else {
      actions.push('编辑内容');
    }
  }

  return actions.join('，');
}
