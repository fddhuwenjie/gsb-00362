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
  NodeGroup,
  Comment,
  CommentReply,
  VersionSnapshot,
  DiffResult,
  LineDiagnostics,
  RerouteTrigger,
} from '@/types';
import { addMindMapNode, applyAutoLayout } from '@/utils/autoLayout';
import { generateTemplate } from '@/utils/templates';
import { generateVersionDescription, compareVersions } from '@/utils/diffUtils';
import {
  NODE_PAD,
  canonicalLineKey,
  type Rect,
} from '@/utils/routing';
import {
  normalizeWithVersions,
  normalizeWithVersionsDiagnostics,
  routeAndStampVersionsWithDiagnostics,
  applyOperationsAndRoute,
  makeWaypointId,
  defaultRoutingVersions,
} from '@/utils/routingVersion';
import {
  assembleLineDiagnostics,
  computeNormalizedDiagnostics,
  computeRerouteDiagnostics,
} from '@/utils/routingDiagnostics';

interface FlowState {
  diagram: Diagram;
  canvas: CanvasState;
  history: HistoryState;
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
  lineDiagnostics: Map<string, LineDiagnostics>;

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
  recalculateAllLinePaths: (trigger?: RerouteTrigger) => void;
  applyRemoteOperations: (ops: import('@/types').RemoteOperation[]) => void;

  toggleVersionPanel: () => void;
  toggleDiagnostics: () => void;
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

export const useFlowStore = create<FlowState>((set, get) => ({
  diagram: createInitialDiagram(),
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
    showDiagnostics: false,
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
  lineDiagnostics: new Map<string, LineDiagnostics>(),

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
    const data = JSON.stringify(get().diagram, null, 2);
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
            const data = JSON.parse(event.target?.result as string);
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
    get().saveHistory();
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
    get().saveHistory();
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
  },

  updateNode: (id, updates) => {
    const state = get();
    set({
      diagram: {
        ...state.diagram,
        nodes: state.diagram.nodes.map((n) =>
          n.id === id ? { ...n, ...updates } : n
        ),
        updatedAt: Date.now(),
      },
    });
  },

  deleteNode: (id) => {
    const state = get();
    get().saveHistory();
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
    get().recalculateAllLinePaths('node-delete');
  },

  addLine: (fromNodeId, fromAnchor, toNodeId, toAnchor) => {
    const state = get();
    const exists = state.diagram.lines.some(
      (l) =>
        l.fromNodeId === fromNodeId &&
        l.toNodeId === toNodeId &&
        l.fromAnchor === fromAnchor &&
        l.toAnchor === toAnchor
    );

    if (exists) return;

    get().saveHistory();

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
      waypoints: [],
      conflicts: [],
      routing: defaultRoutingVersions(),
    };

    const updatedDiagram = {
      ...state.diagram,
      lines: [...state.diagram.lines, newLine],
      updatedAt: Date.now(),
    };

    const normalized = normalizeWithVersionsDiagnostics(updatedDiagram);
    const stamped = routeAndStampVersionsWithDiagnostics(
      normalized.diagram,
      [newLine.id]
    );
    const now = Date.now();
    const newDiagnostics = new Map(state.lineDiagnostics);
    for (const [id, raw] of stamped.diagnostics) {
      const line = stamped.diagram.lines.find((l) => l.id === id);
      if (line) newDiagnostics.set(id, assembleLineDiagnostics(line, raw, stamped.diagram.nodes, stamped.diagram.groups, 'line-add', now));
    }

    set({
      diagram: stamped.diagram,
      lineDiagnostics: newDiagnostics,
      canvas: {
        ...state.canvas,
        selectedLineIds: [newLine.id],
        selectedNodeIds: [],
      },
    });
  },

  updateLine: (id, updates) => {
    const state = get();
    set({
      diagram: {
        ...state.diagram,
        lines: state.diagram.lines.map((l) =>
          l.id === id ? { ...l, ...updates } : l
        ),
        updatedAt: Date.now(),
      },
    });
  },

  deleteLine: (id) => {
    const state = get();
    get().saveHistory();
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
      get().saveHistory();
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

    if (type === 'node' || type === 'selection' || type === 'group') {
      get().saveHistory();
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

      set({
        diagram: {
          ...state.diagram,
          nodes: updatedNodes,
          groups: updatedGroups,
        },
      });

      const movedNodeIds = Array.from(state.nodeStartPositions.keys());
      if (movedNodeIds.length > 0) {
        const currentState = get().diagram;
        const oldBounds = new Map<string, Rect>();
        movedNodeIds.forEach((id) => {
          const startPos = state.nodeStartPositions.get(id)!;
          const node = currentState.nodes.find((n) => n.id === id);
          if (node) {
            oldBounds.set(id, {
              left: startPos.x - NODE_PAD,
              right: startPos.x + node.width + NODE_PAD,
              top: startPos.y - NODE_PAD,
              bottom: startPos.y + node.height + NODE_PAD,
            });
          }
        });
        const rerouted = computeRerouteDiagnostics(currentState, movedNodeIds, oldBounds, 'node-drag');
        if (rerouted.diagnostics.size > 0) {
          const merged = new Map(get().lineDiagnostics);
          for (const [id, diag] of rerouted.diagnostics) merged.set(id, diag);
          set({ diagram: rerouted.diagram, lineDiagnostics: merged });
        } else {
          set({ diagram: rerouted.diagram });
        }
      }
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
      get().recalculateLinePath(state.draggingWaypointLineId);
    }
  },

  endDrag: () => {
    const state = get();
    if (
      state.isDragging &&
      (state.dragType === 'node' || state.dragType === 'selection' || state.dragType === 'group')
    ) {
      const movedNodeIds = Array.from(state.nodeStartPositions.keys());
      if (movedNodeIds.length > 0) {
        const currentState = get().diagram;
        const oldBounds = new Map<string, Rect>();
        movedNodeIds.forEach((id) => {
          const startPos = state.nodeStartPositions.get(id)!;
          const node = currentState.nodes.find((n) => n.id === id);
          if (node) {
            oldBounds.set(id, {
              left: startPos.x - NODE_PAD,
              right: startPos.x + node.width + NODE_PAD,
              top: startPos.y - NODE_PAD,
              bottom: startPos.y + node.height + NODE_PAD,
            });
          }
        });
        const rerouted = computeRerouteDiagnostics(currentState, movedNodeIds, oldBounds, 'node-drag');
        if (rerouted.diagnostics.size > 0) {
          const merged = new Map(get().lineDiagnostics);
          for (const [id, diag] of rerouted.diagnostics) merged.set(id, diag);
          set({ diagram: rerouted.diagram, lineDiagnostics: merged });
        } else {
          set({ diagram: rerouted.diagram });
        }
      }
    } else if (state.isDragging && state.dragType === 'waypoint' && state.draggingWaypointLineId) {
      get().recalculateLinePath(state.draggingWaypointLineId);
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
    const diagramCopy = JSON.parse(JSON.stringify(state.diagram));
    set({
      history: {
        past: [...state.history.past, diagramCopy].slice(-50),
        future: [],
      },
    });
  },

  undo: () => {
    const state = get();
    if (state.history.past.length === 0) return;

    const past = [...state.history.past];
    const previous = past.pop()!;
    const current = JSON.parse(JSON.stringify(state.diagram));

    const diagResult = computeNormalizedDiagnostics(previous, 'undo-redo');

    set({
      diagram: diagResult.diagram,
      lineDiagnostics: diagResult.diagnostics,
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
    const current = JSON.parse(JSON.stringify(state.diagram));

    const diagResult = computeNormalizedDiagnostics(next, 'undo-redo');

    set({
      diagram: diagResult.diagram,
      lineDiagnostics: diagResult.diagnostics,
      history: {
        past: [...state.history.past, current].slice(-50),
        future,
      },
    });
  },

  loadTemplate: (templateId) => {
    const diagram = generateTemplate(templateId);
    if (diagram) {
      const result = computeNormalizedDiagnostics(diagram, 'import');
      set({
        diagram: result.diagram,
        lineDiagnostics: result.diagnostics,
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
          showDiagnostics: false,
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
    const result = computeNormalizedDiagnostics(diagram, 'import');
    set({
      diagram: result.diagram,
      lineDiagnostics: result.diagnostics,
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
        showDiagnostics: false,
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
    get().saveHistory();
    const result = applyAutoLayout(state.diagram.nodes, state.diagram.lines, type);
    const updated = {
      ...state.diagram,
      nodes: result.nodes,
      lines: result.lines,
      updatedAt: Date.now(),
    };
    const routed = computeNormalizedDiagnostics(updated, 'auto-layout');
    set({ diagram: routed.diagram, lineDiagnostics: routed.diagnostics });
  },

  addMindMapSibling: () => {
    const state = get();
    if (state.diagram.mode !== 'mindmap') return;
    if (state.canvas.selectedNodeIds.length !== 1) return;

    const selectedId = state.canvas.selectedNodeIds[0];
    const selectedNode = state.diagram.nodes.find(n => n.id === selectedId);
    if (!selectedNode) return;

    get().saveHistory();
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
  },

  addMindMapChild: () => {
    const state = get();
    if (state.diagram.mode !== 'mindmap') return;
    if (state.canvas.selectedNodeIds.length !== 1) return;

    const selectedId = state.canvas.selectedNodeIds[0];

    get().saveHistory();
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

    get().saveHistory();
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
    get().saveHistory();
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

    get().saveHistory();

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

    set({
      diagram: {
        ...state.diagram,
        groups: [...state.diagram.groups, newGroup],
        nodes: updatedNodes,
        updatedAt: Date.now(),
      },
      canvas: {
        ...state.canvas,
        selectedGroupIds: [newGroup.id],
        selectedNodeIds: [],
      },
    });
    get().recalculateAllLinePaths('group-create');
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

    get().saveHistory();
    const updatedNodes = state.diagram.nodes.map(n =>
      group.nodeIds.includes(n.id) ? { ...n, groupId: undefined } : n
    );

    set({
      diagram: {
        ...state.diagram,
        groups: state.diagram.groups.filter(g => g.id !== id),
        nodes: updatedNodes,
        updatedAt: Date.now(),
      },
    });
    get().recalculateAllLinePaths('group-delete');
  },

  toggleGroupCollapse: (groupId) => {
    const state = get();
    const group = state.diagram.groups.find(g => g.id === groupId);
    if (!group) return;

    get().saveHistory();
    const isCollapsed = !group.isCollapsed;

    const updated: Diagram = {
      ...state.diagram,
      groups: state.diagram.groups.map(g =>
        g.id === groupId ? { ...g, isCollapsed } : g
      ),
      nodes: state.diagram.nodes.map(n =>
        group.nodeIds.includes(n.id) ? { ...n, isCollapsed } : n
      ),
      updatedAt: Date.now(),
    };

    const routed = computeNormalizedDiagnostics(updated, 'group-toggle');

    set({ diagram: routed.diagram, lineDiagnostics: routed.diagnostics });
  },

  addNodesToGroup: (groupId, nodeIds) => {
    const state = get();
    const group = state.diagram.groups.find(g => g.id === groupId);
    if (!group) return;

    get().saveHistory();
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

    set({
      diagram: {
        ...state.diagram,
        groups: state.diagram.groups.map(g =>
          g.id === groupId
            ? {
                ...g,
                nodeIds: allNodeIds,
                x: minX - padding,
                y: minY - padding,
                width: maxX - minX + padding * 2,
                height: maxY - minY + padding * 2,
              }
            : g
        ),
        nodes: updatedNodes,
        updatedAt: Date.now(),
      },
    });
    get().recalculateAllLinePaths('group-create');
  },

  removeNodesFromGroup: (groupId, nodeIds) => {
    const state = get();
    const group = state.diagram.groups.find(g => g.id === groupId);
    if (!group) return;

    const remainingNodeIds = group.nodeIds.filter(id => !nodeIds.includes(id));

    if (remainingNodeIds.length === 0) {
      get().deleteGroup(groupId);
      return;
    }

    get().saveHistory();
    const updatedNodes = state.diagram.nodes.map(n =>
      nodeIds.includes(n.id) ? { ...n, groupId: undefined } : n
    );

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

    set({
      diagram: {
        ...state.diagram,
        groups: state.diagram.groups.map(g =>
          g.id === groupId
            ? {
                ...g,
                nodeIds: remainingNodeIds,
                x: minX - padding,
                y: minY - padding,
                width: maxX - minX + padding * 2,
                height: maxY - minY + padding * 2,
              }
            : g
        ),
        nodes: updatedNodes,
        updatedAt: Date.now(),
      },
    });
    get().recalculateAllLinePaths('group-delete');
  },

  addWaypoint: (lineId, position, index) => {
    const state = get();
    const line = state.diagram.lines.find(l => l.id === lineId);
    if (!line) return;

    get().saveHistory();
    const waypoints = line.waypoints || [];
    const newWaypoint = { id: makeWaypointId(), x: position.x, y: position.y, fixed: true };
    const newWaypoints = [...waypoints];
    const insertIndex = index !== undefined ? index : waypoints.length;
    newWaypoints.splice(insertIndex, 0, newWaypoint);

    const withEdit: Diagram = {
      ...state.diagram,
      lines: state.diagram.lines.map(l =>
        l.id === lineId
          ? {
              ...l,
              waypoints: newWaypoints,
              routing: {
                ...(l.routing || defaultRoutingVersions()),
                waypointsVersion: (l.routing?.waypointsVersion || 0) + 1,
              },
            }
          : l
      ),
      updatedAt: Date.now(),
    };
    const stamped = routeAndStampVersionsWithDiagnostics(withEdit, [lineId]);
    const now = Date.now();
    const merged = new Map(state.lineDiagnostics);
    for (const [id, raw] of stamped.diagnostics) {
      const l = stamped.diagram.lines.find((x) => x.id === id);
      if (l) merged.set(id, assembleLineDiagnostics(l, raw, stamped.diagram.nodes, stamped.diagram.groups, 'waypoint-add', now));
    }
    set({ diagram: stamped.diagram, lineDiagnostics: merged });
  },

  removeWaypoint: (lineId, index) => {
    const state = get();
    const line = state.diagram.lines.find(l => l.id === lineId);
    if (!line || !line.waypoints) return;

    get().saveHistory();
    const newWaypoints = line.waypoints.filter((_, i) => i !== index);

    const withEdit: Diagram = {
      ...state.diagram,
      lines: state.diagram.lines.map(l =>
        l.id === lineId
          ? {
              ...l,
              waypoints: newWaypoints,
              routing: {
                ...(l.routing || defaultRoutingVersions()),
                waypointsVersion: (l.routing?.waypointsVersion || 0) + 1,
              },
            }
          : l
      ),
      updatedAt: Date.now(),
    };
    const stamped = routeAndStampVersionsWithDiagnostics(withEdit, [lineId]);
    const now = Date.now();
    const merged = new Map(state.lineDiagnostics);
    for (const [id, raw] of stamped.diagnostics) {
      const l = stamped.diagram.lines.find((x) => x.id === id);
      if (l) merged.set(id, assembleLineDiagnostics(l, raw, stamped.diagram.nodes, stamped.diagram.groups, 'waypoint-remove', now));
    }
    set({ diagram: stamped.diagram, lineDiagnostics: merged });
  },

  updateWaypoint: (lineId, index, position) => {
    const state = get();
    const line = state.diagram.lines.find(l => l.id === lineId);
    if (!line || !line.waypoints) return;

    const newWaypoints = [...line.waypoints];
    newWaypoints[index] = { ...newWaypoints[index], x: position.x, y: position.y };

    set({
      diagram: {
        ...state.diagram,
        lines: state.diagram.lines.map(l =>
          l.id === lineId ? { ...l, waypoints: newWaypoints } : l
        ),
      },
    });
  },

  recalculateLinePath: (lineId) => {
    const state = get();
    const line = state.diagram.lines.find(l => l.id === lineId);
    if (!line || line.type !== 'polyline') return;

    const siblingIds = state.diagram.lines
      .filter(l => l.type === 'polyline' && canonicalLineKey(l) === canonicalLineKey(line))
      .map(l => l.id);

    const withRerouted: Diagram = {
      ...state.diagram,
      lines: state.diagram.lines.map(l => {
        if (!siblingIds.includes(l.id)) return l;
        return l;
      }),
      updatedAt: Date.now(),
    };
    const stamped = routeAndStampVersionsWithDiagnostics(withRerouted, siblingIds);
    const now = Date.now();
    const merged = new Map(state.lineDiagnostics);
    for (const [id, raw] of stamped.diagnostics) {
      const l = stamped.diagram.lines.find((x) => x.id === id);
      if (l) merged.set(id, assembleLineDiagnostics(l, raw, stamped.diagram.nodes, stamped.diagram.groups, 'manual-recalc', now));
    }
    set({ diagram: stamped.diagram, lineDiagnostics: merged });
  },

  recalculateAllLinePaths: (trigger: RerouteTrigger = 'manual-recalc') => {
    const state = get();
    const routed = computeNormalizedDiagnostics(state.diagram, trigger);
    set({
      diagram: {
        ...routed.diagram,
        updatedAt: Date.now(),
      },
      lineDiagnostics: routed.diagnostics,
    });
  },

  applyRemoteOperations: (ops) => {
    const state = get();
    const withVersions = state.diagram.lines.some((l) => l.routing)
      ? state.diagram
      : normalizeWithVersions(state.diagram);
    const result = applyOperationsAndRoute(withVersions, ops);
    const diagResult = computeNormalizedDiagnostics(result, 'remote-op');
    set({ diagram: { ...diagResult.diagram, updatedAt: Date.now() }, lineDiagnostics: diagResult.diagnostics });
    get().saveHistory();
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

  toggleDiagnostics: () => {
    set((state) => ({
      canvas: {
        ...state.canvas,
        showDiagnostics: !state.canvas.showDiagnostics,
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
      'toggle-diagnostics': () => get().toggleDiagnostics(),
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
