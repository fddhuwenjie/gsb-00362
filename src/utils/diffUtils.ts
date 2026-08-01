import { FlowNode, FlowLine, NodeGroup, VersionSnapshot, DiffResult, DiffType } from '@/types';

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

  const groupsA = new Map((versionA.groups || []).map(g => [g.id, g]));
  const groupsB = new Map((versionB.groups || []).map(g => [g.id, g]));

  for (const [id, group] of groupsA) {
    if (!groupsB.has(id)) {
      diffs.push({ diffType: 'removed', type: 'group', id, oldValue: group });
    } else if (isGroupModified(group, groupsB.get(id)!)) {
      diffs.push({ diffType: 'modified', type: 'group', id, oldValue: group, newValue: groupsB.get(id)! });
    }
  }
  for (const [id, group] of groupsB) {
    if (!groupsA.has(id)) {
      diffs.push({ diffType: 'added', type: 'group', id, newValue: group });
    }
  }

  return diffs;
}

function isGroupModified(a: NodeGroup, b: NodeGroup): boolean {
  return a.x !== b.x || a.y !== b.y || a.width !== b.width || a.height !== b.height ||
    a.isCollapsed !== b.isCollapsed || a.name !== b.name || a.color !== b.color ||
    JSON.stringify(a.nodeIds) !== JSON.stringify(b.nodeIds);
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
  const waypointsA = JSON.stringify(lineA.waypoints || []);
  const waypointsB = JSON.stringify(lineB.waypoints || []);
  return lineA.label !== lineB.label ||
    lineA.color !== lineB.color ||
    lineA.width !== lineB.width ||
    lineA.type !== lineB.type ||
    lineA.arrowStart !== lineB.arrowStart ||
    lineA.arrowEnd !== lineB.arrowEnd ||
    lineA.fromAnchor !== lineB.fromAnchor ||
    lineA.toAnchor !== lineB.toAnchor ||
    waypointsA !== waypointsB;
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
