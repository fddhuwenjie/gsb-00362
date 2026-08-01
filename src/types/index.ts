export type NodeType = 'rectangle' | 'diamond' | 'ellipse' | 'parallelogram' | 'rounded-rect' | 'group';
export type LineType = 'straight' | 'polyline' | 'curve';
export type ArrowType = 'solid' | 'hollow' | 'none';
export type AnchorPosition = 'top' | 'right' | 'bottom' | 'left';
export type EditorMode = 'flowchart' | 'mindmap';
export type LayoutType = 'tree' | 'hierarchy' | 'force';
export type DiffType = 'added' | 'removed' | 'modified' | 'moved';

export interface FlowNode {
  id: string;
  type: NodeType;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  fontSize: number;
  bgColor: string;
  borderColor: string;
  borderWidth: number;
  parentId?: string;
  children?: string[];
  groupId?: string;
  isCollapsed?: boolean;
}

export interface FlowLine {
  id: string;
  fromNodeId: string;
  fromAnchor: AnchorPosition;
  toNodeId: string;
  toAnchor: AnchorPosition;
  type: LineType;
  arrowStart: ArrowType;
  arrowEnd: ArrowType;
  label: string;
  color: string;
  width: number;
  /** User-managed bend points that the router must preserve. */
  waypoints?: { x: number; y: number }[];
  /** Full deterministic orthogonal route (start..end) computed by the router. */
  routePoints?: { x: number; y: number }[];
  /** Indices into `waypoints` that currently sit inside an obstacle. */
  conflictWaypoints?: number[];
  /** True when the router had to fall back to a deterministic degraded path. */
  degraded?: boolean;
  /**
   * Deterministic digest of the routing *inputs* for this edge (endpoints,
   * anchors, resolved proxy rects, fixed waypoints, parallel lane). Obstacle
   * environment is intentionally excluded – spatial relevance is handled by
   * incremental re-routing, not by this hash.
   */
  routeInputHash?: string;
  /** Monotonic version bumped only when the computed path actually changes. */
  routeVersion?: number;
  /** Monotonic version bumped only when the fixed waypoints actually change. */
  waypointVersion?: number;
  /** Deterministic digest of the resulting `routePoints` (+ conflict/degraded). */
  pathHash?: string;
}

export interface NodeGroup {
  id: string;
  name: string;
  nodeIds: string[];
  parentGroupId?: string;
  isCollapsed: boolean;
  color: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Comment {
  id: string;
  author: string;
  content: string;
  createdAt: number;
  updatedAt: number;
  targetType: 'node' | 'line';
  targetId: string;
  position: { x: number; y: number };
  resolved: boolean;
  replies: CommentReply[];
}

export interface CommentReply {
  id: string;
  author: string;
  content: string;
  createdAt: number;
}

export interface VersionSnapshot {
  id: string;
  timestamp: number;
  description: string;
  nodes: FlowNode[];
  lines: FlowLine[];
  groups: NodeGroup[];
  comments: Comment[];
}

export interface DiffResult {
  diffType: DiffType;
  type: 'node' | 'line' | 'group';
  id: string;
  oldValue?: FlowNode | FlowLine | NodeGroup;
  newValue?: FlowNode | FlowLine | NodeGroup;
}

export interface Diagram {
  id: string;
  title: string;
  mode: EditorMode;
  nodes: FlowNode[];
  lines: FlowLine[];
  groups: NodeGroup[];
  comments: Comment[];
  versions: VersionSnapshot[];
  createdAt: number;
  updatedAt: number;
}

export interface CanvasState {
  zoom: number;
  panX: number;
  panY: number;
  showGrid: boolean;
  selectedNodeIds: string[];
  selectedLineIds: string[];
  selectedGroupIds: string[];
  editingNodeId: string | null;
  rightClickPosition: { x: number; y: number } | null;
  rightClickTarget: { type: 'node' | 'line' | 'canvas'; id?: string } | null;
  showCommentPanel: boolean;
  showVersionPanel: boolean;
  showCommandPalette: boolean;
  previewVersionId: string | null;
  compareVersionIds: [string, string] | null;
  /** Whether the routing diagnostics panel/overlay is visible. */
  showDiagnostics: boolean;
}

/** How the most recent routing recompute was triggered. */
export type RouteTriggerSource =
  | 'none'
  | 'add-line'
  | 'drag'
  | 'group-collapse'
  | 'waypoint'
  | 'auto-layout'
  | 'full-recalc'
  | 'explain';

export interface HistoryState {
  past: Diagram[];
  future: Diagram[];
}

export interface AlignmentGuide {
  type: 'vertical' | 'horizontal';
  position: number;
}

export interface DragState {
  isDragging: boolean;
  dragType: 'node' | 'canvas' | 'selection' | 'line' | 'anchor' | null;
  startX: number;
  startY: number;
  nodeStartPositions?: Map<string, { x: number; y: number }>;
  draggingLineId?: string;
  tempLine?: {
    fromNodeId: string;
    fromAnchor: AnchorPosition;
    toX: number;
    toY: number;
  };
}

export interface NodeDefaults {
  width: number;
  height: number;
  fontSize: number;
  bgColor: string;
  borderColor: string;
  borderWidth: number;
}

export const NODE_DEFAULTS: Record<NodeType, NodeDefaults> = {
  'rectangle': {
    width: 140,
    height: 60,
    fontSize: 14,
    bgColor: '#ffffff',
    borderColor: '#1e40af',
    borderWidth: 2,
  },
  'diamond': {
    width: 120,
    height: 80,
    fontSize: 14,
    bgColor: '#fef3c7',
    borderColor: '#d97706',
    borderWidth: 2,
  },
  'ellipse': {
    width: 140,
    height: 60,
    fontSize: 14,
    bgColor: '#dcfce7',
    borderColor: '#16a34a',
    borderWidth: 2,
  },
  'parallelogram': {
    width: 140,
    height: 60,
    fontSize: 14,
    bgColor: '#dbeafe',
    borderColor: '#2563eb',
    borderWidth: 2,
  },
  'rounded-rect': {
    width: 140,
    height: 60,
    fontSize: 14,
    bgColor: '#f3e8ff',
    borderColor: '#9333ea',
    borderWidth: 2,
  },
  'group': {
    width: 200,
    height: 150,
    fontSize: 14,
    bgColor: 'rgba(219, 234, 254, 0.3)',
    borderColor: '#3b82f6',
    borderWidth: 2,
  },
};

export const LINE_DEFAULTS = {
  type: 'polyline' as LineType,
  arrowStart: 'none' as ArrowType,
  arrowEnd: 'solid' as ArrowType,
  color: '#1e40af',
  width: 2,
  label: '',
};

export const ANCHOR_POSITIONS: AnchorPosition[] = ['top', 'right', 'bottom', 'left'];
