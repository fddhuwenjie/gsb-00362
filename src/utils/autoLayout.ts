import { FlowNode, FlowLine, LayoutType } from '@/types';

export function applyAutoLayout(
  nodes: FlowNode[],
  lines: FlowLine[],
  layoutType: LayoutType
): { nodes: FlowNode[]; lines: FlowLine[] } {
  switch (layoutType) {
    case 'tree':
      return treeLayout(nodes, lines);
    case 'hierarchy':
      return hierarchyLayout(nodes, lines);
    case 'force':
      return forceLayout(nodes, lines);
    default:
      return { nodes, lines };
  }
}

function treeLayout(
  nodes: FlowNode[],
  lines: FlowLine[]
): { nodes: FlowNode[]; lines: FlowLine[] } {
  if (nodes.length === 0) return { nodes, lines };

  const nodeMap = new Map(nodes.map(n => [n.id, { ...n }]));

  const inDegree = new Map<string, number>();
  nodes.forEach(n => inDegree.set(n.id, 0));
  lines.forEach(l => {
    inDegree.set(l.toNodeId, (inDegree.get(l.toNodeId) || 0) + 1);
  });

  const rootNodes = nodes.filter(n => (inDegree.get(n.id) || 0) === 0);
  if (rootNodes.length === 0) {
    rootNodes.push(nodes[0]);
  }

  const levels = new Map<number, FlowNode[]>();
  const visited = new Set<string>();

  function traverse(nodeId: string, level: number) {
    if (visited.has(nodeId)) return;
    visited.add(nodeId);

    const node = nodeMap.get(nodeId);
    if (!node) return;

    if (!levels.has(level)) {
      levels.set(level, []);
    }
    levels.get(level)!.push(node);

    const children = lines
      .filter(l => l.fromNodeId === nodeId)
      .map(l => l.toNodeId);

    children.forEach(childId => traverse(childId, level + 1));
  }

  rootNodes.forEach(root => traverse(root.id, 0));

  nodes.forEach(node => {
    if (!visited.has(node.id)) {
      let maxLevel = 0;
      levels.forEach((_, level) => {
        if (level > maxLevel) maxLevel = level;
      });
      if (!levels.has(maxLevel + 1)) {
        levels.set(maxLevel + 1, []);
      }
      levels.get(maxLevel + 1)!.push(node);
    }
  });

  const levelWidth = 200;
  const nodeHeight = 80;
  const startX = 100;
  const startY = 100;

  levels.forEach((levelNodes, level) => {
    const totalHeight = levelNodes.length * nodeHeight;
    const startYForLevel = startY - totalHeight / 2 + nodeHeight / 2;

    levelNodes.forEach((node, index) => {
      node.x = startX + level * levelWidth;
      node.y = startYForLevel + index * nodeHeight;
    });
  });

  const newNodes = Array.from(nodeMap.values());
  return { nodes: newNodes, lines };
}

function hierarchyLayout(
  nodes: FlowNode[],
  lines: FlowLine[]
): { nodes: FlowNode[]; lines: FlowLine[] } {
  if (nodes.length === 0) return { nodes, lines };

  const nodeMap = new Map(nodes.map(n => [n.id, { ...n }]));

  const inDegree = new Map<string, number>();
  nodes.forEach(n => inDegree.set(n.id, 0));
  lines.forEach(l => {
    inDegree.set(l.toNodeId, (inDegree.get(l.toNodeId) || 0) + 1);
  });

  const layers: string[][] = [];
  const placed = new Set<string>();

  while (placed.size < nodes.length) {
    const currentLayer: string[] = [];

    inDegree.forEach((degree, nodeId) => {
      if (degree === 0 && !placed.has(nodeId)) {
        currentLayer.push(nodeId);
      }
    });

    if (currentLayer.length === 0 && placed.size < nodes.length) {
      const remaining = nodes.filter(n => !placed.has(n.id));
      currentLayer.push(remaining[0].id);
    }

    currentLayer.forEach(nodeId => {
      placed.add(nodeId);
      lines
        .filter(l => l.fromNodeId === nodeId)
        .forEach(l => {
          inDegree.set(l.toNodeId, (inDegree.get(l.toNodeId) || 1) - 1);
        });
    });

    layers.push(currentLayer);
  }

  const levelHeight = 120;
  const nodeWidth = 160;
  const startX = 100;
  const startY = 100;

  layers.forEach((layer, layerIndex) => {
    const totalWidth = layer.length * nodeWidth;
    const startXForLayer = startX - totalWidth / 2 + nodeWidth / 2;

    layer.forEach((nodeId, nodeIndex) => {
      const node = nodeMap.get(nodeId);
      if (node) {
        node.x = startXForLayer + nodeIndex * nodeWidth;
        node.y = startY + layerIndex * levelHeight;
      }
    });
  });

  const newNodes = Array.from(nodeMap.values());
  return { nodes: newNodes, lines };
}

function forceLayout(
  nodes: FlowNode[],
  lines: FlowLine[]
): { nodes: FlowNode[]; lines: FlowLine[] } {
  if (nodes.length <= 1) return { nodes, lines };

  const newNodes = nodes.map(n => ({ ...n }));
  const iterations = 200;
  const width = 800;
  const height = 600;
  const centerX = width / 2;
  const centerY = height / 2;

  const repulsionForce = 20000;
  const attractionForce = 0.01;
  const damping = 0.9;

  const velocities = new Map<string, { vx: number; vy: number }>();
  newNodes.forEach(n => velocities.set(n.id, { vx: 0, vy: 0 }));

  for (let i = 0; i < iterations; i++) {
    const forces = new Map<string, { fx: number; fy: number }>();
    newNodes.forEach(n => forces.set(n.id, { fx: 0, fy: 0 }));

    for (let a = 0; a < newNodes.length; a++) {
      for (let b = a + 1; b < newNodes.length; b++) {
        const nodeA = newNodes[a];
        const nodeB = newNodes[b];

        const ax = nodeA.x + nodeA.width / 2;
        const ay = nodeA.y + nodeA.height / 2;
        const bx = nodeB.x + nodeB.width / 2;
        const by = nodeB.y + nodeB.height / 2;

        const dx = bx - ax;
        const dy = by - ay;
        const dist = Math.max(Math.hypot(dx, dy), 50);

        const force = repulsionForce / (dist * dist);
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;

        const forceA = forces.get(nodeA.id)!;
        const forceB = forces.get(nodeB.id)!;
        forceA.fx -= fx;
        forceA.fy -= fy;
        forceB.fx += fx;
        forceB.fy += fy;
      }
    }

    lines.forEach(line => {
      const fromNode = newNodes.find(n => n.id === line.fromNodeId);
      const toNode = newNodes.find(n => n.id === line.toNodeId);

      if (!fromNode || !toNode) return;

      const ax = fromNode.x + fromNode.width / 2;
      const ay = fromNode.y + fromNode.height / 2;
      const bx = toNode.x + toNode.width / 2;
      const by = toNode.y + toNode.height / 2;

      const dx = bx - ax;
      const dy = by - ay;
      const dist = Math.max(Math.hypot(dx, dy), 1);

      const targetDist = 150;
      const force = (dist - targetDist) * attractionForce;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;

      const forceA = forces.get(fromNode.id)!;
      const forceB = forces.get(toNode.id)!;
      forceA.fx += fx;
      forceA.fy += fy;
      forceB.fx -= fx;
      forceB.fy -= fy;
    });

    newNodes.forEach(node => {
      const cx = node.x + node.width / 2;
      const cy = node.y + node.height / 2;
      const force = forces.get(node.id)!;

      const gravityForce = 0.001;
      force.fx += (centerX - cx) * gravityForce;
      force.fy += (centerY - cy) * gravityForce;
    });

    newNodes.forEach(node => {
      const velocity = velocities.get(node.id)!;
      const force = forces.get(node.id)!;

      velocity.vx = (velocity.vx + force.fx) * damping;
      velocity.vy = (velocity.vy + force.fy) * damping;

      const maxVelocity = 20;
      velocity.vx = Math.max(-maxVelocity, Math.min(maxVelocity, velocity.vx));
      velocity.vy = Math.max(-maxVelocity, Math.min(maxVelocity, velocity.vy));

      node.x += velocity.vx;
      node.y += velocity.vy;

      node.x = Math.max(50, Math.min(width - node.width - 50, node.x));
      node.y = Math.max(50, Math.min(height - node.height - 50, node.y));
    });
  }

  return { nodes: newNodes, lines };
}

export function mindMapLayout(
  nodes: FlowNode[],
  lines: FlowLine[],
  centerNodeId?: string
): { nodes: FlowNode[]; lines: FlowLine[] } {
  if (nodes.length === 0) return { nodes, lines };

  const nodeMap = new Map(nodes.map(n => [n.id, { ...n }]));

  let rootId = centerNodeId;
  if (!rootId) {
    const rootNodes = nodes.filter(n => !n.parentId);
    rootId = rootNodes.length > 0 ? rootNodes[0].id : nodes[0].id;
  }

  const childrenMap = new Map<string, string[]>();
  lines.forEach(line => {
    if (!childrenMap.has(line.fromNodeId)) {
      childrenMap.set(line.fromNodeId, []);
    }
    childrenMap.get(line.fromNodeId)!.push(line.toNodeId);

    const child = nodeMap.get(line.toNodeId);
    if (child) {
      child.parentId = line.fromNodeId;
    }
  });

  const centerNode = nodeMap.get(rootId)!;
  centerNode.x = 400 - centerNode.width / 2;
  centerNode.y = 300 - centerNode.height / 2;

  function layoutChildren(parentId: string, direction: 'left' | 'right', depth: number) {
    const childrenIds = childrenMap.get(parentId) || [];
    const parent = nodeMap.get(parentId)!;

    const totalHeight = childrenIds.length * 80;
    const startY = parent.y + parent.height / 2 - totalHeight / 2;
    const offsetX = direction === 'right' ? 200 : -200;

    childrenIds.forEach((childId, index) => {
      const child = nodeMap.get(childId);
      if (!child) return;

      child.x = parent.x + parent.width / 2 + offsetX - child.width / 2;
      child.y = startY + index * 80;
      child.parentId = parentId;

      const grandChildren = childrenMap.get(childId) || [];
      if (grandChildren.length > 0) {
        layoutChildren(childId, direction, depth + 1);
      }
    });
  }

  const rootChildren = childrenMap.get(rootId) || [];
  const midPoint = Math.ceil(rootChildren.length / 2);

  rootChildren.forEach((childId, index) => {
    const direction = index < midPoint ? 'left' : 'right';
    const child = nodeMap.get(childId);
    if (!child) return;

    const depth = 1;
    const offsetX = direction === 'right' ? 200 : -200;
    child.x = centerNode.x + centerNode.width / 2 + offsetX - child.width / 2;

    const sideChildren = direction === 'left'
      ? rootChildren.slice(0, midPoint)
      : rootChildren.slice(midPoint);
    const sideIndex = direction === 'left' ? index : index - midPoint;
    const totalHeight = sideChildren.length * 80;
    const startY = centerNode.y + centerNode.height / 2 - totalHeight / 2;
    child.y = startY + sideIndex * 80;

    const grandChildren = childrenMap.get(childId) || [];
    if (grandChildren.length > 0) {
      layoutChildren(childId, direction, depth + 1);
    }
  });

  const newNodes = Array.from(nodeMap.values());
  adjustOverlaps(newNodes);

  return { nodes: newNodes, lines };
}

function adjustOverlaps(nodes: FlowNode[]) {
  const sortedByY = [...nodes].sort((a, b) => a.y - b.y);
  const minGap = 20;

  for (let i = 1; i < sortedByY.length; i++) {
    const current = sortedByY[i];
    const previous = sortedByY[i - 1];

    const currentLeft = current.x;
    const currentRight = current.x + current.width;
    const prevLeft = previous.x;
    const prevRight = previous.x + previous.width;

    const overlapX = currentLeft < prevRight && currentRight > prevLeft;

    if (overlapX) {
      const overlapY = (previous.y + previous.height) - current.y + minGap;
      if (overlapY > 0) {
        current.y += overlapY;
      }
    }
  }
}

export function addMindMapNode(
  nodes: FlowNode[],
  lines: FlowLine[],
  parentId: string | null,
  isSibling: boolean,
  defaults: { width: number; height: number; fontSize: number; bgColor: string; borderColor: string; borderWidth: number }
): { nodes: FlowNode[]; lines: FlowLine[]; newNodeId: string } {
  const nanoid = () => Math.random().toString(36).substr(2, 9);
  const newId = nanoid();

  const newNode: FlowNode = {
    id: newId,
    type: 'rounded-rect',
    x: 0,
    y: 0,
    width: defaults.width,
    height: defaults.height,
    text: '新节点',
    fontSize: defaults.fontSize,
    bgColor: defaults.bgColor,
    borderColor: defaults.borderColor,
    borderWidth: defaults.borderWidth,
  };

  let newLines = [...lines];
  let parentNodeId: string | null = parentId;

  if (isSibling && parentId) {
    const parent = nodes.find(n => n.id === parentId);
    if (parent && parent.parentId) {
      parentNodeId = parent.parentId;
    }
  }

  if (parentNodeId) {
    newNode.parentId = parentNodeId;
    const parent = nodes.find(n => n.id === parentNodeId);
    if (parent) {
      if (!parent.children) {
        parent.children = [];
      }
      parent.children.push(newId);

      const newLine: FlowLine = {
        id: nanoid(),
        fromNodeId: parentNodeId,
        fromAnchor: 'right',
        toNodeId: newId,
        toAnchor: 'left',
        type: 'curve',
        arrowStart: 'none',
        arrowEnd: 'none',
        label: '',
        color: '#1e40af',
        width: 2,
      };
      newLines.push(newLine);
    }
  }

  const newNodes = [...nodes, newNode];
  const layoutResult = mindMapLayout(newNodes, newLines);

  return {
    nodes: layoutResult.nodes,
    lines: layoutResult.lines,
    newNodeId: newId,
  };
}
