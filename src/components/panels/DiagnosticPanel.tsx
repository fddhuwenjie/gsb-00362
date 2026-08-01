import React, { useMemo, useState } from 'react';
import {
  X,
  Activity,
  MapPin,
  Square,
  Anchor,
  AlertTriangle,
  GitBranch,
  Clock,
  Zap,
  ChevronDown,
  ChevronRight,
  Copy,
  Check,
  GitCompare,
} from 'lucide-react';
import { useFlowStore } from '@/store/useFlowStore';
import {
  computeLineDiagnostics,
  compareSnapshots,
  serializeDiagnostics,
} from '@/utils/routingDiagnostics';
import type { LineDiagnostics, LineDiagnosticComparison, RerouteTrigger, VersionSnapshot } from '@/types';

const TRIGGER_LABELS: Record<RerouteTrigger, string> = {
  'initial': '初始化',
  'line-add': '添加连线',
  'node-drag': '拖拽节点',
  'group-toggle': '折叠/展开分组',
  'group-create': '创建/编辑分组',
  'group-delete': '删除/移出分组',
  'waypoint-add': '添加折点',
  'waypoint-remove': '删除折点',
  'waypoint-move': '移动折点',
  'remote-op': '远程操作',
  'manual-recalc': '手动重算',
  'import': '导入/加载',
  'auto-layout': '自动布局',
  'node-delete': '删除节点',
  'undo-redo': '撤销/重做',
};

const Section: React.FC<{
  title: string;
  icon: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
  badge?: string | number;
}> = ({ title, icon, defaultOpen = true, children, badge }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-gray-100">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-2 px-4 py-2.5 text-left hover:bg-gray-50 transition-colors"
      >
        {open ? <ChevronDown className="w-3.5 h-3.5 text-gray-400" /> : <ChevronRight className="w-3.5 h-3.5 text-gray-400" />}
        <span className="text-gray-600">{icon}</span>
        <span className="text-sm font-medium text-gray-700 flex-1">{title}</span>
        {badge !== undefined && (
          <span className="text-xs px-1.5 py-0.5 bg-gray-100 text-gray-600 rounded">{badge}</span>
        )}
      </button>
      {open && <div className="px-4 pb-3 text-xs text-gray-600 space-y-1.5">{children}</div>}
    </div>
  );
};

const Row: React.FC<{ label: string; value: React.ReactNode; mono?: boolean; color?: string }> = ({
  label,
  value,
  mono,
  color,
}) => (
  <div className="flex justify-between gap-2">
    <span className="text-gray-400 shrink-0">{label}</span>
    <span className={`text-right break-all ${mono ? 'font-mono' : ''} ${color || 'text-gray-700'}`}>
      {value}
    </span>
  </div>
);

const PathMiniMap: React.FC<{ diag: LineDiagnostics }> = ({ diag }) => {
  const { pathPoints, obstacles, endpoints, fixedWaypoints } = diag;
  if (pathPoints.length < 2) return null;

  const padding = 30;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pathPoints) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  for (const o of obstacles) {
    minX = Math.min(minX, o.left);
    minY = Math.min(minY, o.top);
    maxX = Math.max(maxX, o.right);
    maxY = Math.max(maxY, o.bottom);
  }
  const w = maxX - minX || 1;
  const h = maxY - minY || 1;
  const svgW = 280;
  const svgH = Math.max(120, Math.min(200, (h / w) * svgW));
  const sx = (x: number) => padding + ((x - minX) / w) * (svgW - padding * 2);
  const sy = (y: number) => padding + ((y - minY) / h) * (svgH - padding * 2);

  const pathD = pathPoints
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`)
    .join(' ');

  return (
    <svg width={svgW} height={svgH} className="bg-gray-50 rounded border border-gray-200">
      {obstacles.slice(0, 30).map((o, i) => (
        <rect
          key={i}
          x={sx(o.left)}
          y={sy(o.top)}
          width={Math.max(1, sx(o.right) - sx(o.left))}
          height={Math.max(1, sy(o.bottom) - sy(o.top))}
          fill={o.kind === 'node' ? 'rgba(239,68,68,0.15)' : o.kind === 'group' ? 'rgba(59,130,246,0.12)' : 'rgba(245,158,11,0.12)'}
          stroke={o.kind === 'node' ? '#ef4444' : o.kind === 'group' ? '#3b82f6' : '#f59e0b'}
          strokeWidth={0.5}
          strokeDasharray={o.kind === 'label' ? '2,1' : undefined}
        />
      ))}
      <path d={pathD} fill="none" stroke="#2563eb" strokeWidth={1.5} strokeLinejoin="round" />
      <circle cx={sx(endpoints.from.point.x)} cy={sy(endpoints.from.point.y)} r={3} fill="#16a34a" />
      <circle cx={sx(endpoints.to.point.x)} cy={sy(endpoints.to.point.y)} r={3} fill="#dc2626" />
      {fixedWaypoints.map((wp, i) => (
        <rect
          key={i}
          x={sx(wp.x) - 2.5}
          y={sy(wp.y) - 2.5}
          width={5}
          height={5}
          fill={wp.inObstacle ? '#ef4444' : '#f59e0b'}
          stroke="#fff"
          strokeWidth={0.5}
        />
      ))}
    </svg>
  );
};

const ComparisonView: React.FC<{
  comparison: LineDiagnosticComparison;
  oldSnap: VersionSnapshot;
  newSnap: VersionSnapshot;
  lineId: string;
}> = ({ comparison, oldSnap, newSnap, lineId }) => {
  const oldLine = oldSnap.lines.find((l) => l.id === lineId);
  const newLine = newSnap.lines.find((l) => l.id === lineId);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm font-medium text-gray-700">
        <GitCompare className="w-4 h-4 text-blue-600" />
        <span>版本对比</span>
        <span className="text-xs text-gray-400">
          v{comparison.oldVersion} → v{comparison.newVersion}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs">
        <div
          className={`p-2 rounded border ${
            comparison.pathChanged ? 'border-amber-300 bg-amber-50' : 'border-gray-200 bg-gray-50'
          }`}
        >
          <div className="text-gray-500 mb-1">路径变化</div>
          <div className={comparison.pathChanged ? 'text-amber-700 font-medium' : 'text-gray-400'}>
            {comparison.pathChanged ? '已改变' : '未改变'}
          </div>
        </div>
        <div
          className={`p-2 rounded border ${
            comparison.obstaclesChanged ? 'border-amber-300 bg-amber-50' : 'border-gray-200 bg-gray-50'
          }`}
        >
          <div className="text-gray-500 mb-1">障碍变化</div>
          <div className={comparison.obstaclesChanged ? 'text-amber-700 font-medium' : 'text-gray-400'}>
            {comparison.obstaclesChanged ? '已改变' : '未改变'}
          </div>
        </div>
        <div
          className={`p-2 rounded border ${
            comparison.fixedWaypointsChanged ? 'border-amber-300 bg-amber-50' : 'border-gray-200 bg-gray-50'
          }`}
        >
          <div className="text-gray-500 mb-1">折点变化</div>
          <div className={comparison.fixedWaypointsChanged ? 'text-amber-700 font-medium' : 'text-gray-400'}>
            {comparison.fixedWaypointsChanged ? '已改变' : '未改变'}
          </div>
        </div>
        <div
          className={`p-2 rounded border ${
            comparison.degradationChanged ? 'border-red-300 bg-red-50' : 'border-gray-200 bg-gray-50'
          }`}
        >
          <div className="text-gray-500 mb-1">降级状态</div>
          <div className={comparison.degradationChanged ? 'text-red-700 font-medium' : 'text-gray-400'}>
            {comparison.degradationChanged ? '已变化' : '未变化'}
          </div>
        </div>
      </div>

      {comparison.changedSegments.length > 0 && (
        <div>
          <div className="text-xs font-medium text-gray-600 mb-1.5">
            变化路径段 ({comparison.changedSegments.length})
          </div>
          <div className="space-y-1 max-h-32 overflow-y-auto">
            {comparison.changedSegments.map((seg) => (
              <div key={seg.index} className="text-xs bg-amber-50 border border-amber-200 rounded p-1.5">
                <div className="text-amber-700 font-medium">段 {seg.index}</div>
                {seg.oldStart && seg.oldEnd && (
                  <div className="text-gray-500 line-through">
                    ({seg.oldStart.x.toFixed(0)},{seg.oldStart.y.toFixed(0)}) → ({seg.oldEnd.x.toFixed(0)},{seg.oldEnd.y.toFixed(0)})
                  </div>
                )}
                {seg.newStart && seg.newEnd && (
                  <div className="text-amber-800">
                    ({seg.newStart.x.toFixed(0)},{seg.newStart.y.toFixed(0)}) → ({seg.newEnd.x.toFixed(0)},{seg.newEnd.y.toFixed(0)})
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {(comparison.addedConflicts.length > 0 || comparison.removedConflicts.length > 0) && (
        <div className="space-y-1.5">
          {comparison.addedConflicts.length > 0 && (
            <div>
              <div className="text-xs font-medium text-red-600 mb-1">新增冲突</div>
              {comparison.addedConflicts.map((c) => (
                <div key={c} className="text-xs text-red-700 bg-red-50 px-2 py-1 rounded">+ {c}</div>
              ))}
            </div>
          )}
          {comparison.removedConflicts.length > 0 && (
            <div>
              <div className="text-xs font-medium text-green-600 mb-1">消除冲突</div>
              {comparison.removedConflicts.map((c) => (
                <div key={c} className="text-xs text-green-700 bg-green-50 px-2 py-1 rounded">- {c}</div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="p-2 bg-gray-50 rounded">
          <div className="text-gray-400 mb-0.5">旧路径哈希</div>
          <div className="font-mono text-gray-600 text-[10px] break-all">{comparison.oldPathHash}</div>
        </div>
        <div className="p-2 bg-gray-50 rounded">
          <div className="text-gray-400 mb-0.5">新路径哈希</div>
          <div className="font-mono text-gray-600 text-[10px] break-all">{comparison.newPathHash}</div>
        </div>
      </div>

      {oldLine?.label !== newLine?.label && (
        <div className="text-xs text-gray-500">
          标签: &quot;{oldLine?.label || ''}&quot; → &quot;{newLine?.label || ''}&quot;
        </div>
      )}
    </div>
  );
};

export const DiagnosticPanel: React.FC = () => {
  const { diagram, canvas, lineDiagnostics, toggleDiagnostics } = useFlowStore();
  const [copied, setCopied] = useState(false);
  const [compareVersionA, setCompareVersionA] = useState<string>('');
  const [compareVersionB, setCompareVersionB] = useState<string>('');

  const selectedLineId = canvas.selectedLineIds[0];
  const selectedLine = diagram.lines.find((l) => l.id === selectedLineId);

  const liveDiag = useMemo<LineDiagnostics | null>(() => {
    if (!selectedLineId) return null;
    const cached = lineDiagnostics.get(selectedLineId);
    if (cached) return cached;
    if (selectedLine) {
      return computeLineDiagnostics(diagram, selectedLineId, 'manual-recalc');
    }
    return null;
  }, [selectedLineId, lineDiagnostics, diagram, selectedLine]);

  const versions = diagram.versions;

  const comparison = useMemo<LineDiagnosticComparison | null>(() => {
    if (!compareVersionA || !compareVersionB || !selectedLineId) return null;
    const snapA = versions.find((v) => v.id === compareVersionA);
    const snapB = versions.find((v) => v.id === compareVersionB);
    if (!snapA || !snapB) return null;
    return compareSnapshots(snapA, snapB, selectedLineId);
  }, [compareVersionA, compareVersionB, selectedLineId, versions]);

  const handleCopy = () => {
    if (!liveDiag) return;
    navigator.clipboard.writeText(serializeDiagnostics(liveDiag));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!selectedLineId || !selectedLine) {
    return (
      <div className="w-80 bg-white border-l border-gray-200 flex flex-col h-full">
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-blue-600" />
            <h3 className="font-semibold text-gray-800">路由诊断</h3>
          </div>
          <button onClick={toggleDiagnostics} className="p-1.5 rounded-md text-gray-600 hover:bg-gray-100">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 flex items-center justify-center text-gray-400 text-sm p-8 text-center">
          <div>
            <Anchor className="w-10 h-10 mx-auto mb-3 opacity-40" />
            <p>选择一条连线以查看</p>
            <p className="text-xs mt-1">端口、障碍、评分和降级原因</p>
          </div>
        </div>
      </div>
    );
  }

  const d = liveDiag;

  return (
    <div className="w-80 bg-white border-l border-gray-200 flex flex-col h-full">
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
        <div className="flex items-center gap-2 min-w-0">
          <Activity className="w-5 h-5 text-blue-600 shrink-0" />
          <h3 className="font-semibold text-gray-800 truncate">路由诊断</h3>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={handleCopy}
            className="p-1.5 rounded-md text-gray-500 hover:bg-gray-100 transition-colors"
            title="复制诊断 JSON"
          >
            {copied ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
          </button>
          <button onClick={toggleDiagnostics} className="p-1.5 rounded-md text-gray-600 hover:bg-gray-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {d ? (
          <>
            <div className="px-4 py-3 bg-blue-50 border-b border-blue-100">
              <div className="flex items-center gap-2 text-sm text-blue-800">
                <span className="font-mono text-xs">{d.lineId}</span>
                {d.selfLoop && (
                  <span className="px-1.5 py-0.5 bg-purple-100 text-purple-700 text-[10px] rounded">自环</span>
                )}
                {d.hidden && (
                  <span className="px-1.5 py-0.5 bg-gray-200 text-gray-600 text-[10px] rounded">隐藏</span>
                )}
                {d.degraded && (
                  <span className="px-1.5 py-0.5 bg-red-100 text-red-700 text-[10px] rounded flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" /> 降级
                  </span>
                )}
                {d.parallelTotal > 1 && (
                  <span className="px-1.5 py-0.5 bg-blue-100 text-blue-700 text-[10px] rounded">
                    并行 {d.parallelLane + 1}/{d.parallelTotal}
                  </span>
                )}
              </div>
              <div className="mt-2">
                <PathMiniMap diag={d} />
              </div>
            </div>

            {d.degraded && d.degradationReason && (
              <div className="px-4 py-2.5 bg-red-50 border-b border-red-100 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-red-500 mt-0.5 shrink-0" />
                <div className="text-xs text-red-700">{d.degradationReason}</div>
              </div>
            )}

            <Section title="端口" icon={<MapPin className="w-3.5 h-3.5" />}>
              <div className="space-y-2">
                <div className="p-2 bg-green-50 rounded border border-green-100">
                  <div className="font-medium text-green-800 mb-1">起点</div>
                  <Row label="节点" value={d.endpoints.from.nodeId} mono />
                  <Row label="锚点" value={d.endpoints.from.anchor} />
                  <Row label="方向" value={d.endpoints.from.direction} />
                  <Row label="坐标" value={`(${d.endpoints.from.point.x.toFixed(1)}, ${d.endpoints.from.point.y.toFixed(1)})`} mono />
                  <Row
                    label="代理端口"
                    value={d.endpoints.from.viaProxy ? `是 (${d.endpoints.from.proxyGroupId})` : '否'}
                    color={d.endpoints.from.viaProxy ? 'text-blue-600' : undefined}
                  />
                </div>
                <div className="p-2 bg-red-50 rounded border border-red-100">
                  <div className="font-medium text-red-800 mb-1">终点</div>
                  <Row label="节点" value={d.endpoints.to.nodeId} mono />
                  <Row label="锚点" value={d.endpoints.to.anchor} />
                  <Row label="方向" value={d.endpoints.to.direction} />
                  <Row label="坐标" value={`(${d.endpoints.to.point.x.toFixed(1)}, ${d.endpoints.to.point.y.toFixed(1)})`} mono />
                  <Row
                    label="代理端口"
                    value={d.endpoints.to.viaProxy ? `是 (${d.endpoints.to.proxyGroupId})` : '否'}
                    color={d.endpoints.to.viaProxy ? 'text-blue-600' : undefined}
                  />
                </div>
              </div>
            </Section>

            <Section title="障碍集合" icon={<Square className="w-3.5 h-3.5" />} badge={d.obstacles.length}>
              {d.obstacles.length === 0 ? (
                <div className="text-gray-400">无</div>
              ) : (
                <div className="space-y-1 max-h-40 overflow-y-auto">
                  {d.obstacles.map((o, i) => (
                    <div key={i} className="flex items-center gap-2 p-1.5 bg-gray-50 rounded">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          o.kind === 'node' ? 'bg-red-400' : o.kind === 'group' ? 'bg-blue-400' : 'bg-amber-400'
                        }`}
                      />
                      <span className="font-mono text-[10px] text-gray-500">{o.kind}</span>
                      <span className="font-mono text-xs text-gray-700 flex-1 truncate">{o.id}</span>
                    </div>
                  ))}
                </div>
              )}
            </Section>

            <Section title="固定折点" icon={<Anchor className="w-3.5 h-3.5" />} badge={d.fixedWaypoints.length}>
              {d.fixedWaypoints.length === 0 ? (
                <div className="text-gray-400">无固定折点</div>
              ) : (
                <div className="space-y-1">
                  {d.fixedWaypoints.map((wp, i) => (
                    <div
                      key={i}
                      className={`p-1.5 rounded border ${
                        wp.inObstacle ? 'border-red-200 bg-red-50' : 'border-amber-200 bg-amber-50'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-gray-700">
                          ({wp.x.toFixed(1)}, {wp.y.toFixed(1)})
                        </span>
                        {wp.inObstacle && (
                          <span className="text-[10px] text-red-600 flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3" />
                            在障碍 {wp.obstacleKind}:{wp.obstacleId} 内
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Section>

            <Section title="候选路线评分" icon={<Zap className="w-3.5 h-3.5" />} defaultOpen={true}>
              <div className="space-y-2">
                <Row label="总转折数" value={d.totalBends} />
                <Row label="总路径长度" value={`${d.totalLength.toFixed(1)}px`} />
                <Row label="A* 迭代次数" value={d.totalIterations} />
                <Row label="探索状态数" value={d.totalStatesExplored} />
              </div>
              {d.segments.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  <div className="text-[10px] text-gray-400 uppercase tracking-wide">子段明细</div>
                  {d.segments.map((seg) => (
                    <div
                      key={seg.index}
                      className={`p-2 rounded border text-[11px] ${
                        seg.degraded ? 'border-red-200 bg-red-50' : 'border-gray-200 bg-gray-50'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-medium text-gray-700">段 {seg.index}</span>
                        <span className={seg.found ? 'text-green-600' : 'text-red-600'}>
                          {seg.found ? '可达' : '不可达'}
                        </span>
                      </div>
                      <Row label="转折" value={seg.bends} />
                      <Row label="长度" value={`${seg.length.toFixed(1)}`} />
                      <Row label="f值" value={seg.f.toFixed(0)} />
                      <Row label="迭代" value={seg.iterations} />
                      {seg.fallbackReason && (
                        <div className="text-red-600 mt-1 text-[10px]">{seg.fallbackReason}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Section>

            <Section title="版本与触发源" icon={<GitBranch className="w-3.5 h-3.5" />} defaultOpen={true}>
              <Row label="路径版本" value={d.pathVersion} mono />
              <Row label="折点版本" value={d.waypointsVersion} mono />
              <Row label="输入哈希" value={d.routingInputHash} mono />
              <Row label="路径哈希" value={d.pathHash} mono />
              <div className="pt-1.5 mt-1.5 border-t border-gray-100">
                <Row
                  label="最近触发源"
                  value={
                    <span className="px-1.5 py-0.5 bg-blue-100 text-blue-700 rounded text-[11px]">
                      {TRIGGER_LABELS[d.lastTrigger] || d.lastTrigger}
                    </span>
                  }
                />
                <Row label="重算时间" value={new Date(d.routedAt).toLocaleTimeString('zh-CN')} />
              </div>
            </Section>

            {versions.length >= 2 && (
              <Section title="版本对比" icon={<GitCompare className="w-3.5 h-3.5" />} defaultOpen={false}>
                <div className="space-y-2">
                  <div>
                    <label className="block text-[10px] text-gray-400 mb-1">旧版本</label>
                    <select
                      value={compareVersionA}
                      onChange={(e) => setCompareVersionA(e.target.value)}
                      className="w-full px-2 py-1 border border-gray-200 rounded text-xs"
                    >
                      <option value="">选择版本...</option>
                      {versions.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.description || v.id.slice(0, 8)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-gray-400 mb-1">新版本</label>
                    <select
                      value={compareVersionB}
                      onChange={(e) => setCompareVersionB(e.target.value)}
                      className="w-full px-2 py-1 border border-gray-200 rounded text-xs"
                    >
                      <option value="">选择版本...</option>
                      {versions.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.description || v.id.slice(0, 8)}
                        </option>
                      ))}
                    </select>
                  </div>
                  {comparison && compareVersionA && compareVersionB && (
                    <ComparisonView
                      comparison={comparison}
                      oldSnap={versions.find((v) => v.id === compareVersionA)!}
                      newSnap={versions.find((v) => v.id === compareVersionB)!}
                      lineId={selectedLineId}
                    />
                  )}
                </div>
              </Section>
            )}

            <Section title="路径点序列" icon={<Clock className="w-3.5 h-3.5" />} defaultOpen={false}>
              <div className="space-y-0.5 max-h-40 overflow-y-auto font-mono text-[10px]">
                {d.pathPoints.map((p, i) => (
                  <div key={i} className="flex gap-2 text-gray-600">
                    <span className="text-gray-400 w-6">{i}</span>
                    <span>
                      ({p.x.toFixed(1)}, {p.y.toFixed(1)})
                    </span>
                  </div>
                ))}
              </div>
            </Section>
          </>
        ) : (
          <div className="p-8 text-center text-gray-400 text-sm">正在计算诊断...</div>
        )}
      </div>
    </div>
  );
};
