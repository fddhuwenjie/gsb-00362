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

export interface Waypoint {
  id?: string;
  x: number;
  y: number;
  fixed?: boolean;
  conflict?: boolean;
}

export type RoutingConflictType =
  | 'unroutable'
  | 'fixed-waypoint-in-obstacle'
  | 'segment-crosses-obstacle';

export interface RoutingConflict {
  type: RoutingConflictType;
  waypointIndex?: number;
  segmentIndex?: number;
  message: string;
}

export interface LineRoutingVersions {
  routingInputHash: string;
  pathVersion: number;
  waypointsVersion: number;
  author?: string;
  timestamp?: number;
}

export type RerouteTrigger =
  | 'initial'
  | 'line-add'
  | 'node-drag'
  | 'group-toggle'
  | 'group-create'
  | 'group-delete'
  | 'waypoint-add'
  | 'waypoint-remove'
  | 'waypoint-move'
  | 'remote-op'
  | 'manual-recalc'
  | 'import'
  | 'auto-layout'
  | 'node-delete'
  | 'undo-redo';

export interface DiagnosticEndpoint {
  nodeId: string;
  anchor: AnchorPosition;
  point: { x: number; y: number };
  direction: string;
  viaProxy: boolean;
  proxyGroupId?: string;
}

export interface DiagnosticObstacle {
  id: string;
  kind: 'node' | 'group' | 'label';
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface DiagnosticSegmentScore {
  index: number;
  start: { x: number; y: number };
  end: { x: number; y: number };
  startDir: string | null;
  endDir: string | null;
  found: boolean;
  bends: number;
  length: number;
  f: number;
  iterations: number;
  statesExplored: number;
  degraded: boolean;
  fallbackReason: string | null;
}

export interface DiagnosticFixedWaypoint {
  id: string | null;
  x: number;
  y: number;
  inObstacle: boolean;
  obstacleId: string | null;
  obstacleKind: string | null;
}

export interface LineDiagnostics {
  lineId: string;
  schemaVersion: 1;
  endpoints: {
    from: DiagnosticEndpoint;
    to: DiagnosticEndpoint;
  };
  obstacles: DiagnosticObstacle[];
  fixedWaypoints: DiagnosticFixedWaypoint[];
  segments: DiagnosticSegmentScore[];
  degraded: boolean;
  degradationReason: string | null;
  parallelLane: number;
  parallelTotal: number;
  selfLoop: boolean;
  hidden: boolean;
  totalBends: number;
  totalLength: number;
  totalIterations: number;
  totalStatesExplored: number;
  pathPoints: { x: number; y: number }[];
  pathHash: string;
  routingInputHash: string;
  pathVersion: number;
  waypointsVersion: number;
  lastTrigger: RerouteTrigger;
  routedAt: number;
}

export interface PathSegmentDiff {
  index: number;
  changed: boolean;
  oldStart?: { x: number; y: number };
  newStart?: { x: number; y: number };
  oldEnd?: { x: number; y: number };
  newEnd?: { x: number; y: number };
}

export interface LineDiagnosticComparison {
  lineId: string;
  oldVersion: number;
  newVersion: number;
  pathChanged: boolean;
  obstaclesChanged: boolean;
  fixedWaypointsChanged: boolean;
  degradationChanged: boolean;
  triggerChanged: boolean;
  changedSegments: PathSegmentDiff[];
  oldConflicts: string[];
  newConflicts: string[];
  addedConflicts: string[];
  removedConflicts: string[];
  oldPathHash: string;
  newPathHash: string;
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
  waypoints?: Waypoint[];
  conflicts?: RoutingConflict[];
  routing?: LineRoutingVersions;
}

export type RemoteOperationType =
  | 'move-node'
  | 'group-collapse'
  | 'add-waypoint'
  | 'remove-waypoint'
  | 'move-waypoint'
  | 'set-waypoint-fixed';

export interface RemoteOperation {
  opId: string;
  type: RemoteOperationType;
  lineId?: string;
  nodeId?: string;
  groupId?: string;
  position?: { x: number; y: number };
  fromPosition?: { x: number; y: number };
  toPosition?: { x: number; y: number };
  index?: number;
  waypointId?: string;
  fixed?: boolean;
  isCollapsed?: boolean;
  author: string;
  seq: number;
  basePathVersion?: number;
  baseWaypointsVersion?: number;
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
  showDiagnostics: boolean;
  previewVersionId: string | null;
  compareVersionIds: [string, string] | null;
}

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
