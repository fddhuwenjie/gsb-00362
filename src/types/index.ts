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

export interface RoutePoint {
  x: number;
  y: number;
}

export interface LineWaypoint extends RoutePoint {
  fixed?: boolean;
}

export interface WaypointConflict {
  index: number;
  x: number;
  y: number;
  reason: 'inside-obstacle';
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
  /** 用户手动添加的固定折点（重路由时必须保留） */
  waypoints?: LineWaypoint[];
  /** 计算得到的完整正交路径（含端点），确定性路由结果 */
  route?: RoutePoint[];
  /** 固定折点进入障碍区时产生的冲突标记 */
  conflicts?: WaypointConflict[];
  /** 无可行路线时为 true，route 为确定性降级结果 */
  routeFallback?: boolean;
  /** 路由输入摘要：端点/方向/代理/固定折点/障碍集合的确定性哈希 */
  routeInputHash?: string;
  /** 自动路径版本：仅当路由输入实际变化时递增 */
  routeVersion?: number;
  /** 固定折点版本：每次折点编辑递增 */
  waypointVersion?: number;
}

/** 多人编辑操作：携带逻辑序号与去重标识，按稳定规则合并 */
export type EditOpType =
  | 'moveNode'
  | 'setGroupCollapsed'
  | 'addWaypoint'
  | 'removeWaypoint'
  | 'updateWaypoint';

export interface EditOp {
  /** 去重标识：相同 opId 的操作只应用一次 */
  opId: string;
  /** 逻辑序号：同一目标上序号大者获胜（LWW） */
  seq: number;
  type: EditOpType;
  nodeId?: string;
  x?: number;
  y?: number;
  groupId?: string;
  collapsed?: boolean;
  lineId?: string;
  waypointIndex?: number;
  position?: { x: number; y: number };
}

/** 异步寻路票据：应用结果时校验，过期票据不得覆盖较新编辑 */
export interface RouteRequestTicket {
  lineId: string;
  routeVersion: number;
  waypointVersion: number;
  routeInputHash: string;
}

/** 路由诊断：障碍类型 */
export type ObstacleKind = 'node' | 'group' | 'label';

export interface RouteObstacleInfo {
  id: string;
  kind: ObstacleKind;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 寻路过程中实际评估过的候选路线 */
export interface RouteCandidate {
  segmentIndex: number;
  points: RoutePoint[];
  length: number;
  bends: number;
  score: number;
  chosen: boolean;
}

export type RouteFallbackReason = 'no-route' | 'port-blocked' | null;

export type RouteTriggerKind =
  | 'add-line'
  | 'update-line'
  | 'drag-node'
  | 'drag-selection'
  | 'drag-group'
  | 'update-node'
  | 'waypoint'
  | 'group-collapse'
  | 'group-change'
  | 'apply-ops'
  | 'load'
  | 'manual-recalc'
  | 'auto-layout'
  | 'explain';

export interface RouteTrigger {
  kind: RouteTriggerKind;
  detail?: string;
  seq?: number;
}

/**
 * 路由诊断数据：全部来自实际寻路过程（端口解析、障碍构建、A* 候选评估、
 * 降级标记），不在 UI 中重新推导。存储于 diagram 之外，不影响导出字节。
 */
export interface RouteDiagnostics {
  lineId: string;
  from: { point: RoutePoint; dir: AnchorPosition; proxyGroupId?: string };
  to: { point: RoutePoint; dir: AnchorPosition; proxyGroupId?: string };
  hidden: boolean;
  obstacles: RouteObstacleInfo[];
  fixedWaypoints: LineWaypoint[];
  conflicts: WaypointConflict[];
  candidates: RouteCandidate[];
  fallback: boolean;
  fallbackReason: RouteFallbackReason;
  inputHash: string;
  routeVersion: number;
  trigger?: RouteTrigger;
}

/** 两版本间路径段的差异：公共前缀/后缀之外的真正变化段 */
export interface RouteSegmentDiff {
  prefixLength: number;
  suffixLength: number;
  oldChanged: RoutePoint[];
  newChanged: RoutePoint[];
  changed: boolean;
}

export interface ConflictDiff {
  added: WaypointConflict[];
  removed: WaypointConflict[];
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
