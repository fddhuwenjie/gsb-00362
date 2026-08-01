import { create } from 'zustand';
import {
  FlowNode,
  FlowLine,
  Diagram,
  CanvasState,
  HistoryState,
  NodeType,
  NODE_DEFAULTS,
  LINE_DEFAULTS,
  EditorMode,
  AnchorPosition,
  LineType,
  ArrowType,
  NodeGroup,
  Comment,
  CommentReply,
  VersionSnapshot,
  DiffResult,
  EditOp,
  LineWaypoint,
  RouteDiagnostics,
  RoutePoint,
  RouteRequestTicket,
  RouteTrigger,
  WaypointConflict,
} from '@/types';
import { addMindMapNode, mindMapLayout } from '@/utils/autoLayout';
import { generateTemplate } from '@/utils/templates';
import { generateVersionDescription, compareVersions } from '@/utils/diffUtils';
import { normalizeDiagram, serializeDiagram } from '@/utils/export';
import {
  buildRoutingContext,
  computeAffectedLineIds,
  computeLineRoute,
  computeRouteInputHash,
  findNearestSegmentIndex,
  getCollapsedGroupBox,
  Rect,
} from '@/utils/routing';

/** 固定折点操作日志条目（多人合并时按 seq 重放折叠） */
export interface WaypointLogEntry {
  opId: string;
  seq: number;
  kind: 'addWaypoint' | 'removeWaypoint' | 'updateWaypoint';
  index?: number;
  position?: { x: number; y: number };
}

/** 按 (seq, opId) 排序重放折点操作日志，得到确定性的折点数组 */
function foldWaypointOps(log: WaypointLogEntry[]): LineWaypoint[] {
  const sorted = [...log].sort(
    (a, b) => a.seq - b.seq || (a.opId < b.opId ? -1 : a.opId > b.opId ? 1 : 0)
  );
  const waypoints: LineWaypoint[] = [];
  for (const op of sorted) {
    if (op.kind === 'addWaypoint' && op.position) {
      const idx =
        op.index !== undefined ? Math.max(0, Math.min(op.index, waypoints.length)) : waypoints.length;
      waypoints.splice(idx, 0, { x: op.position.x, y: op.position.y, fixed: true });
    } else if (op.kind === 'removeWaypoint' && op.index !== undefined) {
      if (op.index >= 0 && op.index < waypoints.length) waypoints.splice(op.index, 1);
    } else if (op.kind === 'updateWaypoint' && op.index !== undefined && op.position) {
      if (op.index >= 0 && op.index < waypoints.length) {
        waypoints[op.index] = { x: op.position.x, y: op.position.y, fixed: true };
      }
    }
  }
  return waypoints;
}

/**
 * 为指定连线计算确定性路由并返回新的连线数组与诊断补丁。
 * 版本语义：
 * - onlyIds 之外的连线完全不触碰（无关边无版本变化）；
 * - onlyIds 内的连线总是重算（障碍环境可能已变），但只有路径点序列
 *   实际变化时才递增 routeVersion；路由输入摘要随行级输入同步更新。
 * 诊断数据来自实际寻路过程（computeLineRoute），随重算一并产出。
 */
function withComputedRoutes(
  lines: FlowLine[],
  nodes: FlowNode[],
  groups: NodeGroup[],
  onlyIds?: Set<string>,
  trigger?: RouteTrigger
): { lines: FlowLine[]; diagnostics: Record<string, RouteDiagnostics> } {
  const ctx = buildRoutingContext(nodes, groups, lines);
  const diagnostics: Record<string, RouteDiagnostics> = {};
  const result = lines.map(line => {
    if (line.type !== 'polyline') return line;
    if (onlyIds && !onlyIds.has(line.id)) return line;

    const inputHash = computeRouteInputHash(line, ctx);
    const hashChanged = line.routeInputHash !== inputHash;
    // 摘要未变且不在强制重算集合内：保留既有路径与版本
    if (!hashChanged && line.route && line.route.length > 0 && !onlyIds) {
      return line;
    }

    const computed = computeLineRoute(line, ctx);
    const routeUnchanged =
      line.route !== undefined &&
      JSON.stringify(computed.route) === JSON.stringify(line.route);

    if (routeUnchanged) {
      // 路径未变：不递增版本，但同步摘要、冲突与诊断（障碍可能变化）
      const conflictsSame =
        JSON.stringify(computed.conflicts) === JSON.stringify(line.conflicts ?? []);
      const fallbackSame = (line.routeFallback ?? false) === computed.routeFallback;
      diagnostics[line.id] = {
        ...computed.diagnostics,
        routeVersion: line.routeVersion ?? 0,
        ...(trigger ? { trigger } : {}),
      };
      if (!hashChanged && conflictsSame && fallbackSame) return line;
      return {
        ...line,
        conflicts: computed.conflicts,
        routeFallback: computed.routeFallback || undefined,
        routeInputHash: inputHash,
      };
    }

    const routeVersion = (line.routeVersion ?? 0) + 1;
    diagnostics[line.id] = {
      ...computed.diagnostics,
      routeVersion,
      ...(trigger ? { trigger } : {}),
    };
    return {
      ...line,
      route: computed.route,
      conflicts: computed.conflicts,
      routeFallback: computed.routeFallback || undefined,
      routeInputHash: inputHash,
      routeVersion,
    };
  });
  return { lines: result, diagnostics };
}

function mergeDiagnostics(
  current: Record<string, RouteDiagnostics>,
  patch: Record<string, RouteDiagnostics>
): Record<string, RouteDiagnostics> {
  if (Object.keys(patch).length === 0) return current;
  const next = { ...current };
  for (const [id, diag] of Object.entries(patch)) {
    // 未携带新触发源时保留原有触发源
    const prevTrigger = current[id]?.trigger;
    next[id] = diag.trigger
      ? diag
      : prevTrigger
        ? { ...diag, trigger: prevTrigger }
        : diag;
  }
  return next;
}

/** 收集分组（含嵌套子分组）的全部成员节点 id */
function collectSubtreeNodeIds(groupId: string, groups: NodeGroup[]): Set<string> {
  const result = new Set<string>();
  const queue = [groupId];
  const byId = new Map(groups.map(g => [g.id, g]));
  while (queue.length > 0) {
    const gid = queue.shift()!;
    const g = byId.get(gid);
    if (!g) continue;
    g.nodeIds.forEach(id => result.add(id));
    groups.forEach(other => {
      if (other.parentGroupId === gid) queue.push(other.id);
    });
  }
  return result;
}

function deepCopyDiagram(diagram: Diagram): Diagram {
  return JSON.parse(JSON.stringify(diagram));
}

/** 节点移动后分组框自适应（与拖动行为一致） */
function refitGroupBoxes(groups: NodeGroup[], nodes: FlowNode[]): NodeGroup[] {
  const nodeById = new Map(nodes.map(n => [n.id, n]));
  return groups.map(group => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    group.nodeIds.forEach(id => {
      const n = nodeById.get(id);
      if (n) {
        minX = Math.min(minX, n.x);
        minY = Math.min(minY, n.y);
        maxX = Math.max(maxX, n.x + n.width);
        maxY = Math.max(maxY, n.y + n.height);
      }
    });
    if (minX === Infinity) return group;
    const padding = 20;
    const box = {
      x: minX - padding,
      y: minY - padding,
      width: maxX - minX + padding * 2,
      height: maxY - minY + padding * 2,
    };
    if (box.x === group.x && box.y === group.y && box.width === group.width && box.height === group.height) {
      return group;
    }
    return { ...group, ...box };
  });
}

interface FlowState {
  diagram: Diagram;
  canvas: CanvasState;
  history: HistoryState;
  /** 最近一次保存历史时的图表快照（用于撤销/重做语义） */
  lastCommitted: Diagram;
  /** 多人合并状态：逻辑序号、已应用操作、实体级 LWW 序号、折点操作日志 */
  editSeq: number;
  appliedOpIds: Set<string>;
  entitySeqs: Map<string, number>;
  waypointOpLogs: Map<string, WaypointLogEntry[]>;
  /** 路由诊断（存于 diagram 之外，不影响导出字节与撤销历史） */
  lineDiagnostics: Record<string, RouteDiagnostics>;
  diagnosticsEnabled: boolean;
  isDragging: boolean;
  dragType: 'node' | 'canvas' | 'selection' | 'line' | 'anchor' | 'group' | 'waypoint' | null;
  dragStartX: number;
  dragStartY: number;
  nodeStartPositions: Map<string, { x: number; y: number }>;
  groupStartPositions: Map<string, { x: number; y: number }>;
  draggingWaypointIndex: number;
  draggingWaypointLineId: string | null;
  tempLine: {
    fromNodeId: string;
    fromAnchor: AnchorPosition;
    toX: number;
    toY: number;
  } | null;
  selectionBox: { startX: number; startY: number; endX: number; endY: number } | null;
  alignmentGuides: { vertical: number[]; horizontal: number[] };
  diffResults: DiffResult[];

  copy: () => void;
  paste: () => void;
  exportSVG: () => void;
  exportJSON: () => void;
  importJSON: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  fitToView: () => void;

  setMode: (mode: EditorMode) => void;
  addNode: (type: NodeType, x: number, y: number) => void;
  updateNode: (id: string, updates: Partial<FlowNode>) => void;
  deleteNode: (id: string) => void;
  addLine: (
    fromNodeId: string,
    fromAnchor: AnchorPosition,
    toNodeId: string,
    toAnchor: AnchorPosition
  ) => void;
  updateLine: (id: string, updates: Partial<FlowLine>) => void;
  deleteLine: (id: string) => void;
  selectNode: (id: string, multi?: boolean) => void;
  selectLine: (id: string, multi?: boolean) => void;
  selectGroup: (id: string, multi?: boolean) => void;
  clearSelection: () => void;
  setEditingNode: (id: string | null) => void;
  startDrag: (
    type: 'node' | 'canvas' | 'selection' | 'line' | 'anchor' | 'group' | 'waypoint',
    x: number,
    y: number,
    nodeId?: string,
    anchor?: AnchorPosition,
    groupId?: string,
    lineId?: string,
    waypointIndex?: number
  ) => void;
  updateDrag: (x: number, y: number) => void;
  endDrag: () => void;
  setTempLine: (tempLine: {
    fromNodeId: string;
    fromAnchor: AnchorPosition;
    toX: number;
    toY: number;
  } | null) => void;
  setSelectionBox: (box: {
    startX: number;
    startY: number;
    endX: number;
    endY: number;
  } | null) => void;
  setAlignmentGuides: (guides: { vertical: number[]; horizontal: number[] }) => void;
  setZoom: (zoom: number) => void;
  setPan: (x: number, y: number) => void;
  toggleGrid: () => void;
  undo: () => void;
  redo: () => void;
  saveHistory: () => void;
  loadTemplate: (templateId: string) => void;
  loadDiagram: (diagram: Diagram) => void;
  autoLayout: (type?: 'tree' | 'hierarchy' | 'force') => void;
  addMindMapSibling: () => void;
  addMindMapChild: () => void;
  deleteSelected: () => void;
  selectAll: () => void;

  saveVersion: (description?: string) => void;
  previewVersion: (versionId: string | null) => void;
  rollbackVersion: (versionId: string) => void;
  compareVersions: (versionId1: string | null, versionId2: string | null) => void;
  deleteVersion: (versionId: string) => void;

  setRightClick: (data: { x: number; y: number; targetType: 'node' | 'line' | 'canvas'; targetId: string | null } | null) => void;
  addComment: (targetType: 'node' | 'line', targetId: string, content: string, position: { x: number; y: number }) => void;
  updateComment: (commentId: string, content: string) => void;
  deleteComment: (commentId: string) => void;
  resolveComment: (commentId: string, resolved: boolean) => void;
  addCommentReply: (commentId: string, content: string) => void;
  toggleCommentPanel: () => void;
  navigateToComment: (commentId: string) => void;

  createGroup: (nodeIds?: string[], name?: string, parentGroupId?: string) => void;
  updateGroup: (groupId: string, updates: Partial<NodeGroup>) => void;
  deleteGroup: (groupId?: string) => void;
  toggleGroupCollapse: (groupId: string) => void;
  addNodesToGroup: (groupId: string, nodeIds: string[]) => void;
  removeNodesFromGroup: (groupId: string, nodeIds: string[]) => void;

  addWaypoint: (lineId: string, position: { x: number; y: number }, index?: number) => void;
  removeWaypoint: (lineId: string, index: number) => void;
  updateWaypoint: (lineId: string, index: number, position: { x: number; y: number }) => void;
  recalculateLinePath: (lineId: string) => void;
  recalculateAllLinePaths: () => void;

  /** 多人合并：应用一组携带逻辑序号的操作（去重 + 实体级 LWW + 折点日志重放） */
  applyEditOps: (ops: EditOp[]) => void;
  /** 异步寻路：为连线创建票据（捕获当前行级版本与输入摘要） */
  beginRouteRequest: (lineId: string) => RouteRequestTicket | null;
  /** 异步寻路：应用结果；若行已有较新编辑则拒绝并返回 false */
  applyRouteResult: (
    ticket: RouteRequestTicket,
    result: { route: RoutePoint[]; conflicts: WaypointConflict[]; routeFallback?: boolean }
  ) => boolean;

  /** 诊断开关：只影响视图，不触碰 diagram / 历史 / 导出字节 */
  toggleDiagnostics: () => void;
  /** 用同一寻路引擎为指定连线重新产出诊断（解释既有路径） */
  explainLine: (lineId: string) => void;

  toggleVersionPanel: () => void;
  setShowCommandPalette: (show: boolean) => void;
  executeCommand: (commandId: string) => void;
}

const createInitialDiagram = (): Diagram => ({
  id: Math.random().toString(36).substr(2, 9),
  title: '未命名图表',
  mode: 'flowchart',
  nodes: [],
  lines: [],
  groups: [],
  comments: [],
  versions: [],
  createdAt: Date.now(),
  updatedAt: Date.now(),
});

const initialDiagram = createInitialDiagram();

export const useFlowStore = create<FlowState>((set, get) => ({
  diagram: initialDiagram,
  lastCommitted: deepCopyDiagram(initialDiagram),
  editSeq: 0,
  appliedOpIds: new Set<string>(),
  entitySeqs: new Map<string, number>(),
  waypointOpLogs: new Map<string, WaypointLogEntry[]>(),
  lineDiagnostics: {},
  diagnosticsEnabled: false,
  canvas: {
    zoom: 1,
    panX: 0,
    panY: 0,
    showGrid: true,
    selectedNodeIds: [],
    selectedLineIds: [],
    selectedGroupIds: [],
    editingNodeId: null,
    rightClickPosition: null,
    rightClickTarget: null,
    showCommentPanel: false,
    showVersionPanel: false,
    showCommandPalette: false,
    previewVersionId: null,
    compareVersionIds: null,
  },
  history: {
    past: [],
    future: [],
  },
  isDragging: false,
  dragType: null,
  dragStartX: 0,
  dragStartY: 0,
  nodeStartPositions: new Map(),
  groupStartPositions: new Map(),
  draggingWaypointIndex: -1,
  draggingWaypointLineId: null,
  tempLine: null,
  selectionBox: null,
  alignmentGuides: { vertical: [], horizontal: [] },
  diffResults: [],

  copy: () => {
    const state = get();
    const selectedNodes = state.diagram.nodes.filter(n => state.canvas.selectedNodeIds.includes(n.id));
    const selectedLines = state.diagram.lines.filter(l => state.canvas.selectedLineIds.includes(l.id));
    const data = { nodes: selectedNodes, lines: selectedLines };
    localStorage.setItem('flow-copy-buffer', JSON.stringify(data));
  },

  paste: () => {
    const buffer = localStorage.getItem('flow-copy-buffer');
    if (!buffer) return;
    try {
      const data = JSON.parse(buffer) as { nodes: FlowNode[]; lines: FlowLine[] };
      const offsetX = 20;
      const offsetY = 20;
      const idMap = new Map<string, string>();

      data.nodes.forEach(node => {
        const newId = Math.random().toString(36).substr(2, 9);
        idMap.set(node.id, newId);
        get().addNode(node.type, node.x + offsetX, node.y + offsetY);
        get().updateNode(newId, { ...node, id: newId, x: node.x + offsetX, y: node.y + offsetY });
      });

      data.lines.forEach(line => {
        const fromId = idMap.get(line.fromNodeId);
        const toId = idMap.get(line.toNodeId);
        if (fromId && toId) {
          get().addLine(fromId, line.fromAnchor, toId, line.toAnchor);
        }
      });
    } catch (e) {
      console.error('Paste failed:', e);
    }
  },

  exportSVG: () => {
    const svgElement = document.querySelector('#canvas-container svg');
    if (svgElement) {
      const svgData = new XMLSerializer().serializeToString(svgElement);
      const blob = new Blob([svgData], { type: 'image/svg+xml' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${get().diagram.title || 'diagram'}.svg`;
      a.click();
      URL.revokeObjectURL(url);
    }
  },

  exportJSON: () => {
    const data = serializeDiagram(get().diagram);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${get().diagram.title || 'diagram'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  },

  importJSON: () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (file) {
        const reader = new FileReader();
        reader.onload = (event) => {
          try {
            const data = normalizeDiagram(JSON.parse(event.target?.result as string));
            get().loadDiagram(data);
          } catch (err) {
            console.error('Import failed:', err);
          }
        };
        reader.readAsText(file);
      }
    };
    input.click();
  },

  zoomIn: () => {
    set((state) => ({
      canvas: {
        ...state.canvas,
        zoom: Math.min(3, state.canvas.zoom + 0.1),
      },
    }));
  },

  zoomOut: () => {
    set((state) => ({
      canvas: {
        ...state.canvas,
        zoom: Math.max(0.25, state.canvas.zoom - 0.1),
      },
    }));
  },

  resetZoom: () => {
    set((state) => ({
      canvas: {
        ...state.canvas,
        zoom: 1,
      },
    }));
  },

  fitToView: () => {
    const state = get();
    if (state.diagram.nodes.length === 0) {
      set((s) => ({ canvas: { ...s.canvas, zoom: 1, panX: 0, panY: 0 } }));
      return;
    }

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    state.diagram.nodes.forEach(node => {
      minX = Math.min(minX, node.x);
      minY = Math.min(minY, node.y);
      maxX = Math.max(maxX, node.x + node.width);
      maxY = Math.max(maxY, node.y + node.height);
    });

    const padding = 100;
    const width = maxX - minX + padding * 2;
    const height = maxY - minY + padding * 2;

    const container = document.getElementById('canvas-container');
    if (!container) return;

    const containerWidth = container.clientWidth;
    const containerHeight = container.clientHeight;

    const zoomX = containerWidth / width;
    const zoomY = containerHeight / height;
    const newZoom = Math.min(zoomX, zoomY, 2);

    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    set((state) => ({
      canvas: {
        ...state.canvas,
        zoom: newZoom,
        panX: containerWidth / 2 - centerX * newZoom,
        panY: containerHeight / 2 - centerY * newZoom,
      },
    }));
  },

  setMode: (mode) => {
    const state = get();
    set({
      diagram: {
        ...state.diagram,
        mode,
        updatedAt: Date.now(),
      },
    });

    if (mode === 'mindmap' && state.diagram.nodes.length === 0) {
      const defaults = NODE_DEFAULTS['rounded-rect'];
      const centerNode: FlowNode = {
        id: Math.random().toString(36).substr(2, 9),
        type: 'rounded-rect',
        x: 400 - defaults.width / 2,
        y: 300 - defaults.height / 2,
        width: defaults.width,
        height: defaults.height,
        text: '中心主题',
        fontSize: 18,
        bgColor: '#3b82f6',
        borderColor: '#1e40af',
        borderWidth: 3,
      };

      set({
        diagram: {
          ...get().diagram,
          nodes: [centerNode],
        },
      });
    }
    get().saveHistory();
  },

  addNode: (type, x, y) => {
    const defaults = NODE_DEFAULTS[type];
    const newNode: FlowNode = {
      id: Math.random().toString(36).substr(2, 9),
      type,
      x,
      y,
      width: defaults.width,
      height: defaults.height,
      text: '新节点',
      fontSize: defaults.fontSize,
      bgColor: defaults.bgColor,
      borderColor: defaults.borderColor,
      borderWidth: defaults.borderWidth,
    };

    const state = get();
    set({
      diagram: {
        ...state.diagram,
        nodes: [...state.diagram.nodes, newNode],
        updatedAt: Date.now(),
      },
      canvas: {
        ...state.canvas,
        selectedNodeIds: [newNode.id],
        selectedLineIds: [],
      },
    });
    get().saveHistory();
  },

  updateNode: (id, updates) => {
    const state = get();
    const oldNode = state.diagram.nodes.find(n => n.id === id);
    const updatedNodes = state.diagram.nodes.map((n) =>
      n.id === id ? { ...n, ...updates } : n
    );

    let updatedLines = state.diagram.lines;
    let diagPatch: Record<string, RouteDiagnostics> = {};
    const geometryChanged =
      oldNode &&
      (updates.x !== undefined || updates.y !== undefined ||
        updates.width !== undefined || updates.height !== undefined) &&
      (updates.x !== oldNode.x || updates.y !== oldNode.y ||
        updates.width !== oldNode.width || updates.height !== oldNode.height);

    if (geometryChanged && oldNode) {
      const newNode = updatedNodes.find(n => n.id === id)!;
      const changedRects: Rect[] = [
        { x: oldNode.x, y: oldNode.y, width: oldNode.width, height: oldNode.height },
        { x: newNode.x, y: newNode.y, width: newNode.width, height: newNode.height },
      ];
      const affected = computeAffectedLineIds(
        state.diagram.lines,
        changedRects,
        new Set([id])
      );
      if (affected.length > 0) {
        const r = withComputedRoutes(
          state.diagram.lines,
          updatedNodes,
          state.diagram.groups,
          new Set(affected),
          { kind: 'update-node', detail: id }
        );
        updatedLines = r.lines;
        diagPatch = r.diagnostics;
      }
      // 本地几何编辑记录实体级序号，抵御较旧序号的远端操作
      const nextSeq = state.editSeq + 1;
      const entitySeqs = new Map(state.entitySeqs);
      entitySeqs.set(`node:${id}`, nextSeq);
      set({ editSeq: nextSeq, entitySeqs });
    }

    set({
      diagram: {
        ...state.diagram,
        nodes: updatedNodes,
        lines: updatedLines,
        updatedAt: Date.now(),
      },
      lineDiagnostics: mergeDiagnostics(state.lineDiagnostics, diagPatch),
    });
  },

  deleteNode: (id) => {
    const state = get();
    const nodeToDelete = state.diagram.nodes.find(n => n.id === id);
    
    let updatedNodes = state.diagram.nodes.filter((n) => n.id !== id);
    let updatedLines = state.diagram.lines.filter(
      (l) => l.fromNodeId !== id && l.toNodeId !== id
    );

    if (nodeToDelete?.parentId) {
      updatedNodes = updatedNodes.map(n => {
        if (n.id === nodeToDelete.parentId && n.children) {
          return {
            ...n,
            children: n.children.filter(cid => cid !== id),
          };
        }
        return n;
      });
    }

    if (nodeToDelete?.children && nodeToDelete.children.length > 0) {
      updatedLines = updatedLines.filter(
        (l) => !nodeToDelete.children!.includes(l.toNodeId)
      );
      updatedNodes = updatedNodes.filter(
        (n) => !nodeToDelete.children!.includes(n.id)
      );
    }

    const selectedNodeIds = state.canvas.selectedNodeIds.filter(
      (nid) => nid !== id
    );

    set({
      diagram: {
        ...state.diagram,
        nodes: updatedNodes,
        lines: updatedLines,
        updatedAt: Date.now(),
      },
      canvas: {
        ...state.canvas,
        selectedNodeIds,
      },
    });
    get().saveHistory();
  },

  addLine: (fromNodeId, fromAnchor, toNodeId, toAnchor) => {
    if (fromNodeId === toNodeId) return;

    const state = get();
    const exists = state.diagram.lines.some(
      (l) =>
        l.fromNodeId === fromNodeId &&
        l.toNodeId === toNodeId &&
        l.fromAnchor === fromAnchor &&
        l.toAnchor === toAnchor
    );

    if (exists) return;

    const newLine: FlowLine = {
      id: Math.random().toString(36).substr(2, 9),
      fromNodeId,
      fromAnchor,
      toNodeId,
      toAnchor,
      type: LINE_DEFAULTS.type,
      arrowStart: LINE_DEFAULTS.arrowStart,
      arrowEnd: LINE_DEFAULTS.arrowEnd,
      label: LINE_DEFAULTS.label,
      color: LINE_DEFAULTS.color,
      width: LINE_DEFAULTS.width,
      waypointVersion: 0,
    };

    const addReroute = withComputedRoutes(
      [...state.diagram.lines, newLine],
      state.diagram.nodes,
      state.diagram.groups,
      new Set([newLine.id]),
      { kind: 'add-line', detail: newLine.id }
    );
    const allLines = addReroute.lines;

    set({
      diagram: {
        ...state.diagram,
        lines: allLines,
        updatedAt: Date.now(),
      },
      lineDiagnostics: mergeDiagnostics(state.lineDiagnostics, addReroute.diagnostics),
      canvas: {
        ...state.canvas,
        selectedLineIds: [newLine.id],
        selectedNodeIds: [],
      },
    });
    get().saveHistory();
  },

  updateLine: (id, updates) => {
    const state = get();
    const mapped = state.diagram.lines.map((l) =>
      l.id === id ? { ...l, ...updates } : l
    );
    // 锚点/端点/类型变化时重算该线路由
    const needsReroute =
      updates.fromAnchor !== undefined ||
      updates.toAnchor !== undefined ||
      updates.fromNodeId !== undefined ||
      updates.toNodeId !== undefined ||
      updates.type !== undefined;
    const rerouted = needsReroute
      ? withComputedRoutes(mapped, state.diagram.nodes, state.diagram.groups, new Set([id]), {
          kind: 'update-line',
          detail: id,
        })
      : null;
    const updatedLines = rerouted ? rerouted.lines : mapped;
    set({
      diagram: {
        ...state.diagram,
        lines: updatedLines,
        updatedAt: Date.now(),
      },
      lineDiagnostics: mergeDiagnostics(state.lineDiagnostics, rerouted?.diagnostics ?? {}),
    });
  },

  deleteLine: (id) => {
    const state = get();
    set({
      diagram: {
        ...state.diagram,
        lines: state.diagram.lines.filter((l) => l.id !== id),
        updatedAt: Date.now(),
      },
      canvas: {
        ...state.canvas,
        selectedLineIds: state.canvas.selectedLineIds.filter(
          (lid) => lid !== id
        ),
      },
    });
    get().saveHistory();
  },

  selectNode: (id, multi = false) => {
    const state = get();
    let selectedNodeIds = [id];

    if (multi) {
      if (state.canvas.selectedNodeIds.includes(id)) {
        selectedNodeIds = state.canvas.selectedNodeIds.filter((nid) => nid !== id);
      } else {
        selectedNodeIds = [...state.canvas.selectedNodeIds, id];
      }
    }

    set({
      canvas: {
        ...state.canvas,
        selectedNodeIds,
        selectedLineIds: [],
        editingNodeId: null,
      },
    });
  },

  selectLine: (id, multi = false) => {
    const state = get();
    let selectedLineIds = [id];

    if (multi) {
      if (state.canvas.selectedLineIds.includes(id)) {
        selectedLineIds = state.canvas.selectedLineIds.filter((lid) => lid !== id);
      } else {
        selectedLineIds = [...state.canvas.selectedLineIds, id];
      }
    }

    set({
      canvas: {
        ...state.canvas,
        selectedLineIds,
        selectedNodeIds: [],
        editingNodeId: null,
      },
    });
  },

  clearSelection: () => {
    set((state) => ({
      canvas: {
        ...state.canvas,
        selectedNodeIds: [],
        selectedLineIds: [],
        editingNodeId: null,
      },
    }));
  },

  setEditingNode: (id) => {
    set((state) => ({
      canvas: {
        ...state.canvas,
        editingNodeId: id,
      },
    }));
  },

  startDrag: (type, x, y, nodeId?, anchor?, groupId?, lineId?, waypointIndex?) => {
    const state = get();
    const nodeStartPositions = new Map<string, { x: number; y: number }>();
    const groupStartPositions = new Map<string, { x: number; y: number }>();

    if (type === 'node' || type === 'selection') {
      const ids =
        type === 'node'
          ? [nodeId || state.canvas.selectedNodeIds[0]]
          : state.canvas.selectedNodeIds;
      ids.forEach((id) => {
        const node = state.diagram.nodes.find((n) => n.id === id);
        if (node) {
          nodeStartPositions.set(id, { x: node.x, y: node.y });
        }
      });
    }

    if (type === 'group' && groupId) {
      const group = state.diagram.groups.find(g => g.id === groupId);
      if (group) {
        groupStartPositions.set(groupId, { x: group.x, y: group.y });
        group.nodeIds.forEach(nodeId => {
          const node = state.diagram.nodes.find(n => n.id === nodeId);
          if (node) {
            nodeStartPositions.set(nodeId, { x: node.x, y: node.y });
          }
        });
      }
    }

    if (type === 'anchor' && nodeId && anchor) {
      const svgPoint = screenToSvg(x, y, state.canvas);
      set({
        isDragging: true,
        dragType: 'anchor',
        dragStartX: x,
        dragStartY: y,
        tempLine: {
          fromNodeId: nodeId,
          fromAnchor: anchor,
          toX: svgPoint.x,
          toY: svgPoint.y,
        },
      });
      return;
    }

    if (type === 'waypoint' && lineId && waypointIndex !== undefined) {
      set({
        isDragging: true,
        dragType: 'waypoint',
        dragStartX: x,
        dragStartY: y,
        draggingWaypointLineId: lineId,
        draggingWaypointIndex: waypointIndex,
      });
      return;
    }

    set({
      isDragging: true,
      dragType: type,
      dragStartX: x,
      dragStartY: y,
      nodeStartPositions,
      groupStartPositions,
    });
  },

  updateDrag: (x, y) => {
    const state = get();
    if (!state.isDragging) return;

    const dx = (x - state.dragStartX) / state.canvas.zoom;
    const dy = (y - state.dragStartY) / state.canvas.zoom;

    if (state.dragType === 'canvas') {
      set({
        canvas: {
          ...state.canvas,
          panX: state.canvas.panX + dx,
          panY: state.canvas.panY + dy,
        },
      });
      set({ dragStartX: x, dragStartY: y });
    } else if (state.dragType === 'node' || state.dragType === 'selection' || state.dragType === 'group') {
      const updatedNodes = state.diagram.nodes.map((node) => {
        const startPos = state.nodeStartPositions.get(node.id);
        if (startPos) {
          return {
            ...node,
            x: startPos.x + dx,
            y: startPos.y + dy,
          };
        }
        return node;
      });

      let updatedGroups = state.diagram.groups;
      if (state.dragType === 'group') {
        updatedGroups = state.diagram.groups.map(group => {
          const startPos = state.groupStartPositions.get(group.id);
          if (startPos) {
            return {
              ...group,
              x: startPos.x + dx,
              y: startPos.y + dy,
            };
          }
          return group;
        });
      } else {
        const movedNodeIds = Array.from(state.nodeStartPositions.keys());
        updatedGroups = state.diagram.groups.map(group => {
          const hasMovedNodes = group.nodeIds.some(id => movedNodeIds.includes(id));
          if (!hasMovedNodes) return group;

          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          group.nodeIds.forEach(nodeId => {
            const node = updatedNodes.find(n => n.id === nodeId);
            if (node) {
              minX = Math.min(minX, node.x);
              minY = Math.min(minY, node.y);
              maxX = Math.max(maxX, node.x + node.width);
              maxY = Math.max(maxY, node.y + node.height);
            }
          });

          const padding = 20;
          return {
            ...group,
            x: minX - padding,
            y: minY - padding,
            width: maxX - minX + padding * 2,
            height: maxY - minY + padding * 2,
          };
        });
      }

      // 增量重路由：仅重算与移动节点关联或路径穿过变化区域的连线
      const movedNodeIds = new Set(state.nodeStartPositions.keys());
      const changedRects: Rect[] = [];
      state.nodeStartPositions.forEach((startPos, nodeId) => {
        const node = updatedNodes.find(n => n.id === nodeId);
        if (!node) return;
        changedRects.push({ x: startPos.x, y: startPos.y, width: node.width, height: node.height });
        changedRects.push({ x: node.x, y: node.y, width: node.width, height: node.height });
      });
      if (state.dragType === 'group') {
        state.groupStartPositions.forEach((startPos, groupId) => {
          const group = updatedGroups.find(g => g.id === groupId);
          if (!group) return;
          changedRects.push({ x: startPos.x, y: startPos.y, width: group.width, height: group.height });
          changedRects.push({ x: group.x, y: group.y, width: group.width, height: group.height });
        });
      }

      const affectedIds = computeAffectedLineIds(state.diagram.lines, changedRects, movedNodeIds);
      const dragTriggerKind =
        state.dragType === 'group'
          ? ('drag-group' as const)
          : state.dragType === 'selection'
            ? ('drag-selection' as const)
            : ('drag-node' as const);
      const dragReroute = affectedIds.length > 0
        ? withComputedRoutes(state.diagram.lines, updatedNodes, updatedGroups, new Set(affectedIds), {
            kind: dragTriggerKind,
          })
        : null;
      const updatedLines = dragReroute ? dragReroute.lines : state.diagram.lines;

      set({
        diagram: {
          ...state.diagram,
          nodes: updatedNodes,
          groups: updatedGroups,
          lines: updatedLines,
        },
        lineDiagnostics: mergeDiagnostics(state.lineDiagnostics, dragReroute?.diagnostics ?? {}),
      });
    } else if (state.dragType === 'line' && state.tempLine) {
      const svgPoint = screenToSvg(x, y, state.canvas);
      set({
        tempLine: {
          ...state.tempLine,
          toX: svgPoint.x,
          toY: svgPoint.y,
        },
      });
    } else if (state.dragType === 'waypoint' && state.draggingWaypointLineId && state.draggingWaypointIndex >= 0) {
      const svgPoint = screenToSvg(x, y, state.canvas);
      get().updateWaypoint(state.draggingWaypointLineId, state.draggingWaypointIndex, svgPoint);
    }
  },

  endDrag: () => {
    const state = get();
    if (
      state.isDragging &&
      (state.dragType === 'node' || state.dragType === 'selection' || state.dragType === 'group' || state.dragType === 'waypoint')
    ) {
      // 拖动过程中已做增量重路由，这里只保存历史
      get().saveHistory();

      // 记录实体级序号（本地编辑优先于较旧序号的远端操作）
      let nextSeq = state.editSeq;
      const entitySeqs = new Map(state.entitySeqs);
      if (state.dragType === 'node' || state.dragType === 'selection') {
        nextSeq += 1;
        state.nodeStartPositions.forEach((_pos, nodeId) => {
          entitySeqs.set(`node:${nodeId}`, nextSeq);
        });
      } else if (state.dragType === 'group') {
        nextSeq += 1;
        state.groupStartPositions.forEach((_pos, groupId) => {
          entitySeqs.set(`group:${groupId}`, nextSeq);
        });
        state.nodeStartPositions.forEach((_pos, nodeId) => {
          entitySeqs.set(`node:${nodeId}`, nextSeq);
        });
      }
      if (nextSeq !== state.editSeq) {
        set({ editSeq: nextSeq, entitySeqs });
      }
    }
    set({
      isDragging: false,
      dragType: null,
      nodeStartPositions: new Map(),
      groupStartPositions: new Map(),
      draggingWaypointIndex: -1,
      draggingWaypointLineId: null,
      tempLine: null,
      alignmentGuides: { vertical: [], horizontal: [] },
    });
  },

  setTempLine: (tempLine) => {
    set({ tempLine });
  },

  setSelectionBox: (box) => {
    set({ selectionBox: box });
  },

  setAlignmentGuides: (guides) => {
    set({ alignmentGuides: guides });
  },

  setZoom: (zoom) => {
    set((state) => ({
      canvas: {
        ...state.canvas,
        zoom: Math.max(0.25, Math.min(3, zoom)),
      },
    }));
  },

  setPan: (x, y) => {
    set((state) => ({
      canvas: {
        ...state.canvas,
        panX: x,
        panY: y,
      },
    }));
  },

  toggleGrid: () => {
    set((state) => ({
      canvas: {
        ...state.canvas,
        showGrid: !state.canvas.showGrid,
      },
    }));
  },

  saveHistory: () => {
    const state = get();
    set({
      history: {
        past: [...state.history.past, deepCopyDiagram(state.lastCommitted)].slice(-50),
        future: [],
      },
      lastCommitted: deepCopyDiagram(state.diagram),
    });
  },

  undo: () => {
    const state = get();
    if (state.history.past.length === 0) return;

    const past = [...state.history.past];
    const previous = past.pop()!;
    const current = deepCopyDiagram(state.diagram);

    set({
      diagram: previous,
      lastCommitted: deepCopyDiagram(previous),
      history: {
        past,
        future: [current, ...state.history.future].slice(0, 50),
      },
    });
  },

  redo: () => {
    const state = get();
    if (state.history.future.length === 0) return;

    const future = [...state.history.future];
    const next = future.shift()!;
    const current = deepCopyDiagram(state.diagram);

    set({
      diagram: next,
      lastCommitted: deepCopyDiagram(next),
      history: {
        past: [...state.history.past, current].slice(-50),
        future,
      },
    });
  },

  loadTemplate: (templateId) => {
    const diagram = generateTemplate(templateId);
    if (diagram) {
      const loadReroute = withComputedRoutes(diagram.lines, diagram.nodes, diagram.groups, undefined, {
        kind: 'load',
      });
      const routedDiagram = {
        ...diagram,
        lines: loadReroute.lines,
      };
      set({
        diagram: routedDiagram,
        lastCommitted: deepCopyDiagram(routedDiagram),
        editSeq: 0,
        appliedOpIds: new Set<string>(),
        entitySeqs: new Map<string, number>(),
        waypointOpLogs: new Map<string, WaypointLogEntry[]>(),
        lineDiagnostics: loadReroute.diagnostics,
        canvas: {
          zoom: 1,
          panX: 0,
          panY: 0,
          showGrid: true,
          selectedNodeIds: [],
          selectedLineIds: [],
          selectedGroupIds: [],
          editingNodeId: null,
          rightClickPosition: null,
          rightClickTarget: null,
          showCommentPanel: false,
          showVersionPanel: false,
          showCommandPalette: false,
          previewVersionId: null,
          compareVersionIds: null,
        },
        history: {
          past: [],
          future: [],
        },
      });
    }
  },

  loadDiagram: (diagram) => {
    const normalized = normalizeDiagram(diagram);
    // 为缺失路由的折线补齐确定性路由；已有路由原样保留（导入一致性）
    const missingRouteIds = new Set(
      normalized.lines
        .filter(l => l.type === 'polyline' && (!l.route || l.route.length === 0))
        .map(l => l.id)
    );
    const loadReroute = missingRouteIds.size > 0
      ? withComputedRoutes(normalized.lines, normalized.nodes, normalized.groups, missingRouteIds, {
          kind: 'load',
        })
      : null;
    const routedDiagram = loadReroute
      ? { ...normalized, lines: loadReroute.lines }
      : normalized;

    set({
      diagram: routedDiagram,
      lastCommitted: deepCopyDiagram(routedDiagram),
      editSeq: 0,
      appliedOpIds: new Set<string>(),
      entitySeqs: new Map<string, number>(),
      waypointOpLogs: new Map<string, WaypointLogEntry[]>(),
      lineDiagnostics: loadReroute?.diagnostics ?? {},
      canvas: {
        zoom: 1,
        panX: 0,
        panY: 0,
        showGrid: true,
        selectedNodeIds: [],
        selectedLineIds: [],
        selectedGroupIds: [],
        editingNodeId: null,
        rightClickPosition: null,
        rightClickTarget: null,
        showCommentPanel: false,
        showVersionPanel: false,
        showCommandPalette: false,
        previewVersionId: null,
        compareVersionIds: null,
      },
      history: {
        past: [],
        future: [],
      },
    });
  },

  autoLayout: (type = 'tree') => {
    const state = get();
    const { applyAutoLayout } = require('@/utils/autoLayout');
    const result = applyAutoLayout(state.diagram.nodes, state.diagram.lines, type);
    const layoutReroute = withComputedRoutes(result.lines, result.nodes, state.diagram.groups, undefined, {
      kind: 'auto-layout',
    });
    set({
      diagram: {
        ...state.diagram,
        nodes: result.nodes,
        lines: layoutReroute.lines,
        updatedAt: Date.now(),
      },
      lineDiagnostics: mergeDiagnostics(state.lineDiagnostics, layoutReroute.diagnostics),
    });
    get().saveHistory();
  },

  addMindMapSibling: () => {
    const state = get();
    if (state.diagram.mode !== 'mindmap') return;
    if (state.canvas.selectedNodeIds.length !== 1) return;

    const selectedId = state.canvas.selectedNodeIds[0];
    const selectedNode = state.diagram.nodes.find(n => n.id === selectedId);
    if (!selectedNode) return;

    const defaults = NODE_DEFAULTS['rounded-rect'];
    const result = addMindMapNode(
      state.diagram.nodes,
      state.diagram.lines,
      selectedId,
      true,
      defaults
    );

    set({
      diagram: {
        ...state.diagram,
        nodes: result.nodes,
        lines: result.lines,
        updatedAt: Date.now(),
      },
      canvas: {
        ...state.canvas,
        selectedNodeIds: [result.newNodeId],
        editingNodeId: result.newNodeId,
      },
    });
    get().saveHistory();
  },

  addMindMapChild: () => {
    const state = get();
    if (state.diagram.mode !== 'mindmap') return;
    if (state.canvas.selectedNodeIds.length !== 1) return;

    const selectedId = state.canvas.selectedNodeIds[0];
    const defaults = NODE_DEFAULTS['rounded-rect'];
    const result = addMindMapNode(
      state.diagram.nodes,
      state.diagram.lines,
      selectedId,
      false,
      defaults
    );

    set({
      diagram: {
        ...state.diagram,
        nodes: result.nodes,
        lines: result.lines,
        updatedAt: Date.now(),
      },
      canvas: {
        ...state.canvas,
        selectedNodeIds: [result.newNodeId],
        editingNodeId: result.newNodeId,
      },
    });
    get().saveHistory();
  },

  deleteSelected: () => {
    const state = get();
    
    state.canvas.selectedNodeIds.forEach(id => {
      get().deleteNode(id);
    });
    
    state.canvas.selectedLineIds.forEach(id => {
      get().deleteLine(id);
    });
  },

  selectAll: () => {
    const state = get();
    set({
      canvas: {
        ...state.canvas,
        selectedNodeIds: state.diagram.nodes.map(n => n.id),
        selectedLineIds: [],
      },
    });
  },

  saveVersion: (description) => {
    const state = get();
    const snapshot: VersionSnapshot = {
      id: Math.random().toString(36).substr(2, 9),
      timestamp: Date.now(),
      description: description || generateVersionDescription(
        state.diagram.versions[state.diagram.versions.length - 1]?.nodes || [],
        state.diagram.nodes,
        state.diagram.versions[state.diagram.versions.length - 1]?.lines || [],
        state.diagram.lines
      ),
      nodes: JSON.parse(JSON.stringify(state.diagram.nodes)),
      lines: JSON.parse(JSON.stringify(state.diagram.lines)),
      groups: JSON.parse(JSON.stringify(state.diagram.groups)),
      comments: JSON.parse(JSON.stringify(state.diagram.comments)),
    };

    set({
      diagram: {
        ...state.diagram,
        versions: [...state.diagram.versions, snapshot].slice(-20),
        updatedAt: Date.now(),
      },
    });
  },

  previewVersion: (versionId) => {
    set((state) => ({
      canvas: {
        ...state.canvas,
        previewVersionId: versionId,
      },
    }));
  },

  rollbackVersion: (versionId) => {
    const state = get();
    const version = state.diagram.versions.find(v => v.id === versionId);
    if (!version) return;

    set({
      diagram: {
        ...state.diagram,
        nodes: JSON.parse(JSON.stringify(version.nodes)),
        lines: JSON.parse(JSON.stringify(version.lines)),
        groups: JSON.parse(JSON.stringify(version.groups)),
        comments: JSON.parse(JSON.stringify(version.comments)),
        updatedAt: Date.now(),
      },
      canvas: {
        ...state.canvas,
        previewVersionId: null,
        compareVersionIds: null,
      },
    });
    get().saveHistory();
  },

  compareVersions: (versionId1, versionId2) => {
    const state = get();
    if (versionId1 && versionId2) {
      const v1 = state.diagram.versions.find(v => v.id === versionId1);
      const v2 = state.diagram.versions.find(v => v.id === versionId2);
      if (v1 && v2) {
        const diffs = compareVersions(v1, v2);
        set({
          diffResults: diffs,
          canvas: {
            ...state.canvas,
            compareVersionIds: [versionId1, versionId2],
          },
        });
      }
    } else {
      set({
        diffResults: [],
        canvas: {
          ...state.canvas,
          compareVersionIds: null,
        },
      });
    }
  },

  deleteVersion: (versionId) => {
    set((state) => ({
      diagram: {
        ...state.diagram,
        versions: state.diagram.versions.filter(v => v.id !== versionId),
      },
    }));
  },

  setRightClick: (data) => {
    set((state) => ({
      canvas: {
        ...state.canvas,
        rightClickPosition: data ? { x: data.x, y: data.y } : null,
        rightClickTarget: data ? { type: data.targetType, id: data.targetId } : null,
      },
    }));
  },

  addComment: (targetType, targetId, content, position) => {
    const state = get();
    const newComment: Comment = {
      id: Math.random().toString(36).substr(2, 9),
      author: '当前用户',
      content,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      targetType,
      targetId,
      position,
      resolved: false,
      replies: [],
    };

    set({
      diagram: {
        ...state.diagram,
        comments: [...state.diagram.comments, newComment],
        updatedAt: Date.now(),
      },
    });
    get().saveHistory();
  },

  updateComment: (commentId, content) => {
    set((state) => ({
      diagram: {
        ...state.diagram,
        comments: state.diagram.comments.map(c =>
          c.id === commentId
            ? { ...c, content, updatedAt: Date.now() }
            : c
        ),
        updatedAt: Date.now(),
      },
    }));
  },

  deleteComment: (commentId) => {
    set((state) => ({
      diagram: {
        ...state.diagram,
        comments: state.diagram.comments.filter(c => c.id !== commentId),
        updatedAt: Date.now(),
      },
    }));
  },

  resolveComment: (commentId, resolved) => {
    set((state) => ({
      diagram: {
        ...state.diagram,
        comments: state.diagram.comments.map(c =>
          c.id === commentId ? { ...c, resolved } : c
        ),
        updatedAt: Date.now(),
      },
    }));
  },

  addCommentReply: (commentId, content) => {
    const state = get();
    const reply: CommentReply = {
      id: Math.random().toString(36).substr(2, 9),
      author: '当前用户',
      content,
      createdAt: Date.now(),
    };

    set({
      diagram: {
        ...state.diagram,
        comments: state.diagram.comments.map(c =>
          c.id === commentId
            ? { ...c, replies: [...c.replies, reply], updatedAt: Date.now() }
            : c
        ),
        updatedAt: Date.now(),
      },
    });
  },

  toggleCommentPanel: () => {
    set((state) => ({
      canvas: {
        ...state.canvas,
        showCommentPanel: !state.canvas.showCommentPanel,
      },
    }));
  },

  navigateToComment: (commentId) => {
    const state = get();
    const comment = state.diagram.comments.find(c => c.id === commentId);
    if (!comment) return;

    let targetX = comment.position.x;
    let targetY = comment.position.y;

    if (comment.targetType === 'node') {
      const node = state.diagram.nodes.find(n => n.id === comment.targetId);
      if (node) {
        targetX = node.x + node.width / 2;
        targetY = node.y + node.height / 2;
      }
    }

    const container = document.getElementById('canvas-container');
    if (container) {
      const centerX = container.clientWidth / 2;
      const centerY = container.clientHeight / 2;
      set((state) => ({
        canvas: {
          ...state.canvas,
          panX: centerX - targetX * state.canvas.zoom,
          panY: centerY - targetY * state.canvas.zoom,
        },
      }));
    }

    if (comment.targetType === 'node') {
      get().selectNode(comment.targetId);
    } else {
      get().selectLine(comment.targetId);
    }
  },

  createGroup: (nodeIds, name, parentGroupId) => {
    const state = get();
    const ids = nodeIds || state.canvas.selectedNodeIds;
    const nodes = ids.map(id => state.diagram.nodes.find(n => n.id === id)).filter(Boolean) as FlowNode[];
    if (nodes.length < 2) return;

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    nodes.forEach(node => {
      minX = Math.min(minX, node.x);
      minY = Math.min(minY, node.y);
      maxX = Math.max(maxX, node.x + node.width);
      maxY = Math.max(maxY, node.y + node.height);
    });

    const padding = 20;
    const colors = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'];
    const colorIndex = state.diagram.groups.length % colors.length;

    const newGroup: NodeGroup = {
      id: Math.random().toString(36).substr(2, 9),
      name: name || `分组 ${state.diagram.groups.length + 1}`,
      nodeIds: [...ids],
      parentGroupId,
      isCollapsed: false,
      color: colors[colorIndex],
      x: minX - padding,
      y: minY - padding,
      width: maxX - minX + padding * 2,
      height: maxY - minY + padding * 2,
    };

    const updatedNodes = state.diagram.nodes.map(n =>
      ids.includes(n.id) ? { ...n, groupId: newGroup.id } : n
    );

    // 新分组外框成为障碍：重算成员相关连线及穿越新框区域的连线
    const updatedGroups = [...state.diagram.groups, newGroup];
    const affectedIds = computeAffectedLineIds(
      state.diagram.lines,
      [{ x: newGroup.x, y: newGroup.y, width: newGroup.width, height: newGroup.height }],
      new Set(ids)
    );
    const createReroute = affectedIds.length > 0
      ? withComputedRoutes(state.diagram.lines, updatedNodes, updatedGroups, new Set(affectedIds), {
          kind: 'group-change',
          detail: newGroup.id,
        })
      : null;
    const updatedLines = createReroute ? createReroute.lines : state.diagram.lines;

    set({
      diagram: {
        ...state.diagram,
        groups: updatedGroups,
        nodes: updatedNodes,
        lines: updatedLines,
        updatedAt: Date.now(),
      },
      lineDiagnostics: mergeDiagnostics(state.lineDiagnostics, createReroute?.diagnostics ?? {}),
      canvas: {
        ...state.canvas,
        selectedGroupIds: [newGroup.id],
        selectedNodeIds: [],
      },
    });
    get().saveHistory();
  },

  updateGroup: (groupId, updates) => {
    set((state) => ({
      diagram: {
        ...state.diagram,
        groups: state.diagram.groups.map(g =>
          g.id === groupId ? { ...g, ...updates } : g
        ),
        updatedAt: Date.now(),
      },
    }));
  },

  deleteGroup: (groupId) => {
    const state = get();
    const id = groupId || state.canvas.selectedGroupIds[0];
    if (!id) return;
    const group = state.diagram.groups.find(g => g.id === id);
    if (!group) return;

    const updatedNodes = state.diagram.nodes.map(n =>
      group.nodeIds.includes(n.id) ? { ...n, groupId: undefined } : n
    );

    // 分组外框障碍消失：重算成员相关连线及穿越旧框区域的连线
    const remainingGroups = state.diagram.groups.filter(g => g.id !== id);
    const affectedIds = computeAffectedLineIds(
      state.diagram.lines,
      [{ x: group.x, y: group.y, width: group.width, height: group.height }],
      new Set(group.nodeIds)
    );
    const deleteReroute = affectedIds.length > 0
      ? withComputedRoutes(state.diagram.lines, updatedNodes, remainingGroups, new Set(affectedIds), {
          kind: 'group-change',
          detail: id,
        })
      : null;
    const updatedLines = deleteReroute ? deleteReroute.lines : state.diagram.lines;

    set({
      diagram: {
        ...state.diagram,
        groups: remainingGroups,
        nodes: updatedNodes,
        lines: updatedLines,
        updatedAt: Date.now(),
      },
      lineDiagnostics: mergeDiagnostics(state.lineDiagnostics, deleteReroute?.diagnostics ?? {}),
    });
    get().saveHistory();
  },

  toggleGroupCollapse: (groupId) => {
    const state = get();
    const group = state.diagram.groups.find(g => g.id === groupId);
    if (!group) return;

    const isCollapsed = !group.isCollapsed;

    const updatedGroups = state.diagram.groups.map(g =>
      g.id === groupId ? { ...g, isCollapsed } : g
    );
    // 展开时删除标记（undefined），与从未折叠的状态字节一致
    const updatedNodes = state.diagram.nodes.map(n =>
      group.nodeIds.includes(n.id) ? { ...n, isCollapsed: isCollapsed || undefined } : n
    );

    // 受影响连线：端点在分组子树内，或路径穿过分组旧框/折叠框区域
    const memberIds = collectSubtreeNodeIds(groupId, updatedGroups);
    const collapsedBox = getCollapsedGroupBox({ ...group, isCollapsed });
    const changedRects: Rect[] = [
      { x: group.x, y: group.y, width: group.width, height: group.height },
      collapsedBox,
    ];
    const affectedIds = computeAffectedLineIds(state.diagram.lines, changedRects, memberIds);
    const collapseReroute = affectedIds.length > 0
      ? withComputedRoutes(state.diagram.lines, updatedNodes, updatedGroups, new Set(affectedIds), {
          kind: 'group-collapse',
          detail: groupId,
        })
      : null;
    const updatedLines = collapseReroute ? collapseReroute.lines : state.diagram.lines;

    const nextSeq = state.editSeq + 1;
    const entitySeqs = new Map(state.entitySeqs);
    entitySeqs.set(`group:${groupId}`, nextSeq);

    set({
      diagram: {
        ...state.diagram,
        groups: updatedGroups,
        nodes: updatedNodes,
        lines: updatedLines,
        updatedAt: Date.now(),
      },
      editSeq: nextSeq,
      entitySeqs,
      lineDiagnostics: mergeDiagnostics(state.lineDiagnostics, collapseReroute?.diagnostics ?? {}),
    });
    get().saveHistory();
  },

  addNodesToGroup: (groupId, nodeIds) => {
    const state = get();
    const group = state.diagram.groups.find(g => g.id === groupId);
    if (!group) return;

    const updatedNodes = state.diagram.nodes.map(n =>
      nodeIds.includes(n.id) ? { ...n, groupId } : n
    );

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const allNodeIds = [...new Set([...group.nodeIds, ...nodeIds])];
    allNodeIds.forEach(id => {
      const node = state.diagram.nodes.find(n => n.id === id);
      if (node) {
        minX = Math.min(minX, node.x);
        minY = Math.min(minY, node.y);
        maxX = Math.max(maxX, node.x + node.width);
        maxY = Math.max(maxY, node.y + node.height);
      }
    });

    const padding = 20;
    const newBox = {
      x: minX - padding,
      y: minY - padding,
      width: maxX - minX + padding * 2,
      height: maxY - minY + padding * 2,
    };

    const updatedGroups = state.diagram.groups.map(g =>
      g.id === groupId
        ? { ...g, nodeIds: allNodeIds, ...newBox }
        : g
    );
    const affectedIds = computeAffectedLineIds(
      state.diagram.lines,
      [{ x: group.x, y: group.y, width: group.width, height: group.height }, newBox],
      new Set(allNodeIds)
    );
    const addNodesReroute = affectedIds.length > 0
      ? withComputedRoutes(state.diagram.lines, updatedNodes, updatedGroups, new Set(affectedIds), {
          kind: 'group-change',
          detail: groupId,
        })
      : null;
    const updatedLines = addNodesReroute ? addNodesReroute.lines : state.diagram.lines;

    set({
      diagram: {
        ...state.diagram,
        groups: updatedGroups,
        nodes: updatedNodes,
        lines: updatedLines,
        updatedAt: Date.now(),
      },
      lineDiagnostics: mergeDiagnostics(state.lineDiagnostics, addNodesReroute?.diagnostics ?? {}),
    });
  },

  removeNodesFromGroup: (groupId, nodeIds) => {
    const state = get();
    const group = state.diagram.groups.find(g => g.id === groupId);
    if (!group) return;

    const remainingNodeIds = group.nodeIds.filter(id => !nodeIds.includes(id));
    const updatedNodes = state.diagram.nodes.map(n =>
      nodeIds.includes(n.id) ? { ...n, groupId: undefined } : n
    );

    if (remainingNodeIds.length === 0) {
      get().deleteGroup(groupId);
      return;
    }

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    remainingNodeIds.forEach(id => {
      const node = state.diagram.nodes.find(n => n.id === id);
      if (node) {
        minX = Math.min(minX, node.x);
        minY = Math.min(minY, node.y);
        maxX = Math.max(maxX, node.x + node.width);
        maxY = Math.max(maxY, node.y + node.height);
      }
    });

    const padding = 20;
    const remainingBox = {
      x: minX - padding,
      y: minY - padding,
      width: maxX - minX + padding * 2,
      height: maxY - minY + padding * 2,
    };

    const updatedGroups = state.diagram.groups.map(g =>
      g.id === groupId
        ? { ...g, nodeIds: remainingNodeIds, ...remainingBox }
        : g
    );
    const affectedIds = computeAffectedLineIds(
      state.diagram.lines,
      [{ x: group.x, y: group.y, width: group.width, height: group.height }, remainingBox],
      new Set(group.nodeIds)
    );
    const removeNodesReroute = affectedIds.length > 0
      ? withComputedRoutes(state.diagram.lines, updatedNodes, updatedGroups, new Set(affectedIds), {
          kind: 'group-change',
          detail: groupId,
        })
      : null;
    const updatedLines = removeNodesReroute ? removeNodesReroute.lines : state.diagram.lines;

    set({
      diagram: {
        ...state.diagram,
        groups: updatedGroups,
        nodes: updatedNodes,
        lines: updatedLines,
        updatedAt: Date.now(),
      },
      lineDiagnostics: mergeDiagnostics(state.lineDiagnostics, removeNodesReroute?.diagnostics ?? {}),
    });
  },

  addWaypoint: (lineId, position, index) => {
    const state = get();
    const line = state.diagram.lines.find(l => l.id === lineId);
    if (!line) return;

    const waypoints = line.waypoints || [];
    // 未指定位置时插入到路径最近段之后
    const insertIndex =
      index !== undefined
        ? index
        : line.route && line.route.length >= 2
          ? findNearestSegmentIndex(line.route, position)
          : waypoints.length;
    const newWaypoints = [...waypoints];
    newWaypoints.splice(insertIndex, 0, { x: position.x, y: position.y, fixed: true });

    // 写入折点操作日志并递增折点版本
    const nextSeq = state.editSeq + 1;
    const waypointOpLogs = new Map(state.waypointOpLogs);
    const log = [...(waypointOpLogs.get(lineId) ?? [])];
    log.push({ opId: `local:${nextSeq}`, seq: nextSeq, kind: 'addWaypoint', index: insertIndex, position });
    waypointOpLogs.set(lineId, log);

    const addWpReroute = withComputedRoutes(
      state.diagram.lines.map(l =>
        l.id === lineId ? { ...l, waypoints: newWaypoints, waypointVersion: log.length } : l
      ),
      state.diagram.nodes,
      state.diagram.groups,
      new Set([lineId]),
      { kind: 'waypoint', detail: `${lineId}:add@${insertIndex}` }
    );
    const updatedLines = addWpReroute.lines;

    set({
      diagram: {
        ...state.diagram,
        lines: updatedLines,
        updatedAt: Date.now(),
      },
      editSeq: nextSeq,
      waypointOpLogs,
      lineDiagnostics: mergeDiagnostics(state.lineDiagnostics, addWpReroute.diagnostics),
    });
  },

  removeWaypoint: (lineId, index) => {
    const state = get();
    const line = state.diagram.lines.find(l => l.id === lineId);
    if (!line || !line.waypoints) return;

    const newWaypoints = line.waypoints.filter((_, i) => i !== index);

    const nextSeq = state.editSeq + 1;
    const waypointOpLogs = new Map(state.waypointOpLogs);
    const log = [...(waypointOpLogs.get(lineId) ?? [])];
    log.push({ opId: `local:${nextSeq}`, seq: nextSeq, kind: 'removeWaypoint', index });
    waypointOpLogs.set(lineId, log);

    const removeWpReroute = withComputedRoutes(
      state.diagram.lines.map(l =>
        l.id === lineId ? { ...l, waypoints: newWaypoints, waypointVersion: log.length } : l
      ),
      state.diagram.nodes,
      state.diagram.groups,
      new Set([lineId]),
      { kind: 'waypoint', detail: `${lineId}:remove@${index}` }
    );
    const updatedLines = removeWpReroute.lines;

    set({
      diagram: {
        ...state.diagram,
        lines: updatedLines,
        updatedAt: Date.now(),
      },
      editSeq: nextSeq,
      waypointOpLogs,
      lineDiagnostics: mergeDiagnostics(state.lineDiagnostics, removeWpReroute.diagnostics),
    });
  },

  updateWaypoint: (lineId, index, position) => {
    const state = get();
    const line = state.diagram.lines.find(l => l.id === lineId);
    if (!line || !line.waypoints) return;

    const newWaypoints = [...line.waypoints];
    newWaypoints[index] = { ...newWaypoints[index], x: position.x, y: position.y, fixed: true };

    const nextSeq = state.editSeq + 1;
    const waypointOpLogs = new Map(state.waypointOpLogs);
    const log = [...(waypointOpLogs.get(lineId) ?? [])];
    log.push({ opId: `local:${nextSeq}`, seq: nextSeq, kind: 'updateWaypoint', index, position });
    waypointOpLogs.set(lineId, log);

    const updateWpReroute = withComputedRoutes(
      state.diagram.lines.map(l =>
        l.id === lineId ? { ...l, waypoints: newWaypoints, waypointVersion: log.length } : l
      ),
      state.diagram.nodes,
      state.diagram.groups,
      new Set([lineId]),
      { kind: 'waypoint', detail: `${lineId}:update@${index}` }
    );
    const updatedLines = updateWpReroute.lines;

    set({
      diagram: {
        ...state.diagram,
        lines: updatedLines,
        updatedAt: Date.now(),
      },
      editSeq: nextSeq,
      waypointOpLogs,
      lineDiagnostics: mergeDiagnostics(state.lineDiagnostics, updateWpReroute.diagnostics),
    });
  },

  recalculateLinePath: (lineId) => {
    const state = get();
    const line = state.diagram.lines.find(l => l.id === lineId);
    if (!line || line.type !== 'polyline') return;

    const recalcReroute = withComputedRoutes(
      state.diagram.lines,
      state.diagram.nodes,
      state.diagram.groups,
      new Set([lineId]),
      { kind: 'manual-recalc', detail: lineId }
    );
    set({
      diagram: {
        ...state.diagram,
        lines: recalcReroute.lines,
        updatedAt: Date.now(),
      },
      lineDiagnostics: mergeDiagnostics(state.lineDiagnostics, recalcReroute.diagnostics),
    });
  },

  recalculateAllLinePaths: () => {
    const state = get();
    const polylineIds = new Set(
      state.diagram.lines.filter(l => l.type === 'polyline').map(l => l.id)
    );
    if (polylineIds.size === 0) return;

    const recalcAllReroute = withComputedRoutes(
      state.diagram.lines,
      state.diagram.nodes,
      state.diagram.groups,
      polylineIds,
      { kind: 'manual-recalc' }
    );
    set({
      diagram: {
        ...state.diagram,
        lines: recalcAllReroute.lines,
        updatedAt: Date.now(),
      },
      lineDiagnostics: mergeDiagnostics(state.lineDiagnostics, recalcAllReroute.diagnostics),
    });
  },

  applyEditOps: (ops) => {
    const state = get();
    let nodes = state.diagram.nodes;
    let groups = state.diagram.groups;
    let lines = state.diagram.lines;

    const appliedOpIds = new Set(state.appliedOpIds);
    const entitySeqs = new Map(state.entitySeqs);
    const waypointOpLogs = new Map(state.waypointOpLogs);
    let changed = false;
    let maxSeq = state.editSeq;
    const changedRects: Rect[] = [];
    const movedNodeIds = new Set<string>();
    const forcedLineIds = new Set<string>();

    for (const op of ops) {
      if (!op || typeof op.opId !== 'string' || appliedOpIds.has(op.opId)) continue;
      appliedOpIds.add(op.opId);
      maxSeq = Math.max(maxSeq, op.seq);

      if (op.type === 'moveNode' && op.nodeId && op.x !== undefined && op.y !== undefined) {
        // 节点移动：实体级 LWW，绝对位置
        const key = `node:${op.nodeId}`;
        if ((entitySeqs.get(key) ?? -Infinity) >= op.seq) continue;
        const node = nodes.find(n => n.id === op.nodeId);
        if (!node) continue;
        entitySeqs.set(key, op.seq);
        changedRects.push({ x: node.x, y: node.y, width: node.width, height: node.height });
        changedRects.push({ x: op.x, y: op.y, width: node.width, height: node.height });
        movedNodeIds.add(op.nodeId);
        nodes = nodes.map(n => (n.id === op.nodeId ? { ...n, x: op.x!, y: op.y! } : n));
        const refit = refitGroupBoxes(groups, nodes);
        // 分组框自适应变化也计入受影响区域
        refit.forEach((g, i) => {
          const old = groups[i];
          if (g.x !== old.x || g.y !== old.y || g.width !== old.width || g.height !== old.height) {
            changedRects.push({ x: old.x, y: old.y, width: old.width, height: old.height });
            changedRects.push({ x: g.x, y: g.y, width: g.width, height: g.height });
          }
        });
        groups = refit;
        changed = true;
      } else if (op.type === 'setGroupCollapsed' && op.groupId && op.collapsed !== undefined) {
        // 分组折叠：实体级 LWW，绝对状态
        const key = `group:${op.groupId}`;
        if ((entitySeqs.get(key) ?? -Infinity) >= op.seq) continue;
        const group = groups.find(g => g.id === op.groupId);
        if (!group) continue;
        entitySeqs.set(key, op.seq);
        if (group.isCollapsed !== op.collapsed) {
          groups = groups.map(g => (g.id === op.groupId ? { ...g, isCollapsed: op.collapsed! } : g));
          // 展开时删除标记（undefined），与从未折叠的状态字节一致
          nodes = nodes.map(n =>
            group.nodeIds.includes(n.id) ? { ...n, isCollapsed: op.collapsed! || undefined } : n
          );
          changedRects.push({ x: group.x, y: group.y, width: group.width, height: group.height });
          changedRects.push(getCollapsedGroupBox({ ...group, isCollapsed: op.collapsed! }));
          collectSubtreeNodeIds(op.groupId, groups).forEach(id => movedNodeIds.add(id));
          changed = true;
        }
      } else if (
        (op.type === 'addWaypoint' || op.type === 'removeWaypoint' || op.type === 'updateWaypoint') &&
        op.lineId
      ) {
        // 固定折点：按 (seq, opId) 重放日志折叠，任意到达顺序收敛
        const line = lines.find(l => l.id === op.lineId);
        if (!line) continue;
        const log = [...(waypointOpLogs.get(op.lineId) ?? [])];
        log.push({
          opId: op.opId,
          seq: op.seq,
          kind: op.type,
          index: op.waypointIndex,
          position: op.position,
        });
        waypointOpLogs.set(op.lineId, log);
        const waypoints = foldWaypointOps(log);
        lines = lines.map(l =>
          l.id === op.lineId ? { ...l, waypoints, waypointVersion: log.length } : l
        );
        forcedLineIds.add(op.lineId);
        changed = true;
      }
    }

    if (!changed) {
      set({ appliedOpIds, entitySeqs, waypointOpLogs, editSeq: maxSeq });
      return;
    }

    // 增量重路由：仅受影响连线重算，且只有路径实际变化才递增版本；
    // 连线标签互为障碍，迭代至不动点保证与操作到达顺序无关的收敛结果。
    const affectedIds = computeAffectedLineIds(lines, changedRects, movedNodeIds);
    const onlyIds = new Set([...affectedIds, ...forcedLineIds]);
    const opsTrigger: RouteTrigger = { kind: 'apply-ops', seq: maxSeq };
    let opsDiagPatch: Record<string, RouteDiagnostics> = {};
    let prev = lines;
    let reroutedLines = lines;
    for (let i = 0; i < 8; i++) {
      const pass = withComputedRoutes(prev, nodes, groups, onlyIds, opsTrigger);
      opsDiagPatch = pass.diagnostics;
      reroutedLines = pass.lines;
      const stable = reroutedLines.every((l, idx) => l === prev[idx]);
      prev = reroutedLines;
      if (stable) break;
    }
    set({
      diagram: {
        ...state.diagram,
        nodes,
        groups,
        lines: reroutedLines,
        updatedAt: Date.now(),
      },
      appliedOpIds,
      entitySeqs,
      waypointOpLogs,
      editSeq: maxSeq,
      lineDiagnostics: mergeDiagnostics(state.lineDiagnostics, opsDiagPatch),
    });
    get().saveHistory();
  },

  beginRouteRequest: (lineId) => {
    const state = get();
    const line = state.diagram.lines.find(l => l.id === lineId);
    if (!line || line.type !== 'polyline') return null;
    const ctx = buildRoutingContext(state.diagram.nodes, state.diagram.groups, state.diagram.lines);
    return {
      lineId,
      routeVersion: line.routeVersion ?? 0,
      waypointVersion: line.waypointVersion ?? 0,
      routeInputHash: computeRouteInputHash(line, ctx),
    };
  },

  applyRouteResult: (ticket, result) => {
    const state = get();
    const line = state.diagram.lines.find(l => l.id === ticket.lineId);
    if (!line || line.type !== 'polyline') return false;

    const ctx = buildRoutingContext(state.diagram.nodes, state.diagram.groups, state.diagram.lines);
    const currentHash = computeRouteInputHash(line, ctx);
    // 过期票据：版本或输入摘要与当前行不一致时拒绝应用
    if (
      (line.routeVersion ?? 0) !== ticket.routeVersion ||
      (line.waypointVersion ?? 0) !== ticket.waypointVersion ||
      currentHash !== ticket.routeInputHash
    ) {
      return false;
    }

    set({
      diagram: {
        ...state.diagram,
        lines: state.diagram.lines.map(l =>
          l.id === ticket.lineId
            ? {
                ...l,
                route: result.route.map(p => ({ x: p.x, y: p.y })),
                conflicts: result.conflicts,
                routeFallback: result.routeFallback || undefined,
                routeInputHash: currentHash,
                routeVersion: (l.routeVersion ?? 0) + 1,
              }
            : l
        ),
        updatedAt: Date.now(),
      },
    });
    return true;
  },

  toggleDiagnostics: () => {
    // 只切换视图开关，不触碰 diagram / 撤销历史 / 导出字节
    set(state => ({ diagnosticsEnabled: !state.diagnosticsEnabled }));
  },

  explainLine: (lineId) => {
    // 用同一寻路引擎重新产出诊断；确定性保证与既有路径一致
    const state = get();
    const line = state.diagram.lines.find(l => l.id === lineId);
    if (!line || line.type !== 'polyline') return;
    const ctx = buildRoutingContext(state.diagram.nodes, state.diagram.groups, state.diagram.lines);
    const computed = computeLineRoute(line, ctx);
    const previousTrigger = state.lineDiagnostics[lineId]?.trigger;
    const diagnostics: RouteDiagnostics = {
      ...computed.diagnostics,
      routeVersion: line.routeVersion ?? 0,
      ...(previousTrigger ? { trigger: previousTrigger } : {}),
    };
    set({
      lineDiagnostics: {
        ...state.lineDiagnostics,
        [lineId]: diagnostics,
      },
    });
  },

  selectGroup: (id, multi = false) => {
    const state = get();
    let selectedGroupIds = [id];

    if (multi) {
      if (state.canvas.selectedGroupIds.includes(id)) {
        selectedGroupIds = state.canvas.selectedGroupIds.filter(gid => gid !== id);
      } else {
        selectedGroupIds = [...state.canvas.selectedGroupIds, id];
      }
    }

    const group = state.diagram.groups.find(g => g.id === id);
    const selectedNodeIds = group ? [...group.nodeIds] : [];

    set({
      canvas: {
        ...state.canvas,
        selectedGroupIds,
        selectedNodeIds,
        selectedLineIds: [],
        editingNodeId: null,
      },
    });
  },

  toggleVersionPanel: () => {
    set((state) => ({
      canvas: {
        ...state.canvas,
        showVersionPanel: !state.canvas.showVersionPanel,
      },
    }));
  },

  setShowCommandPalette: (show) => {
    set((state) => ({
      canvas: {
        ...state.canvas,
        showCommandPalette: show,
      },
    }));
  },

  executeCommand: (commandId) => {
    const commands: Record<string, () => void> = {
      'add-rectangle': () => get().addNode('rectangle', 400, 300),
      'add-diamond': () => get().addNode('diamond', 400, 300),
      'add-ellipse': () => get().addNode('ellipse', 400, 300),
      'add-parallelogram': () => get().addNode('parallelogram', 400, 300),
      'add-rounded-rect': () => get().addNode('rounded-rect', 400, 300),
      'undo': () => get().undo(),
      'redo': () => get().redo(),
      'delete-selected': () => get().deleteSelected(),
      'select-all': () => get().selectAll(),
      'toggle-grid': () => get().toggleGrid(),
      'zoom-in': () => get().setZoom(Math.min(3, get().canvas.zoom + 0.1)),
      'zoom-out': () => get().setZoom(Math.max(0.25, get().canvas.zoom - 0.1)),
      'zoom-reset': () => get().setZoom(1),
      'auto-layout-tree': () => get().autoLayout('tree'),
      'auto-layout-hierarchy': () => get().autoLayout('hierarchy'),
      'auto-layout-force': () => get().autoLayout('force'),
      'mode-flowchart': () => get().setMode('flowchart'),
      'mode-mindmap': () => get().setMode('mindmap'),
      'toggle-comment-panel': () => get().toggleCommentPanel(),
      'toggle-version-panel': () => get().toggleVersionPanel(),
      'save-version': () => get().saveVersion(),
      'create-group': () => {
        const state = get();
        if (state.canvas.selectedNodeIds.length >= 2) {
          get().createGroup(state.canvas.selectedNodeIds);
        }
      },
      'recalculate-paths': () => get().recalculateAllLinePaths(),
      'export': () => {
        const event = new CustomEvent('open-export-modal');
        window.dispatchEvent(event);
      },
      'share': () => {
        const event = new CustomEvent('open-share-modal');
        window.dispatchEvent(event);
      },
    };

    if (commands[commandId]) {
      commands[commandId]();
    }

    set((state) => ({
      canvas: {
        ...state.canvas,
        showCommandPalette: false,
      },
    }));
  },
}));

function screenToSvg(
  screenX: number,
  screenY: number,
  canvas: { zoom: number; panX: number; panY: number }
): { x: number; y: number } {
  return {
    x: (screenX - canvas.panX) / canvas.zoom,
    y: (screenY - canvas.panY) / canvas.zoom,
  };
}
