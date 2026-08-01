import React, { useMemo } from 'react';
import { X, Route, AlertTriangle, Anchor, Boxes, GitCompare, Zap } from 'lucide-react';
import { useFlowStore } from '@/store/useFlowStore';
import { compareVersionRouting } from '@/utils/routeDiagnostics';
import type { LineRoutingDiagnostics } from '@/utils/routing';
import type { RouteTriggerSource } from '@/types';

const TRIGGER_LABEL: Record<RouteTriggerSource, string> = {
  'none': '（无）',
  'add-line': '新增连线',
  'drag': '拖动节点（增量重路由）',
  'group-collapse': '分组折叠/展开',
  'waypoint': '固定折点修改',
  'auto-layout': '自动布局',
  'full-recalc': '全量重算',
  'explain': '按需解释',
};

const DEGRADE_LABEL: Record<string, string> = {
  'no-path-found': '未找到无碰撞路径',
  'iteration-limit': '搜索超出迭代上限',
  'start-blocked': '起点端口被障碍封堵',
  'goal-blocked': '终点端口被障碍封堵',
};

const DIR_LABEL: Record<string, string> = {
  up: '上', down: '下', left: '左', right: '右',
};

function fmtPoint(p: { x: number; y: number }): string {
  return `(${Math.round(p.x)}, ${Math.round(p.y)})`;
}

const EndpointBlock: React.FC<{ title: string; ep: LineRoutingDiagnostics['from'] }> = ({ title, ep }) => (
  <div className="flex-1 rounded border border-gray-200 p-2 bg-gray-50">
    <div className="text-xs font-medium text-gray-500 mb-1">{title}</div>
    <div className="text-xs text-gray-700">节点: <span className="font-mono">{ep.nodeId || '—'}</span></div>
    <div className="text-xs text-gray-700">
      端口: <span className="font-mono">{ep.usedAnchor}</span>
      {ep.usedAnchor !== ep.requestedAnchor && (
        <span className="text-amber-600"> （请求 {ep.requestedAnchor}）</span>
      )}
    </div>
    {ep.isProxy && (
      <div className="text-xs text-blue-600 mt-0.5">代理端口 → 分组 {ep.proxyGroupId}</div>
    )}
    <div className="text-xs text-gray-500 font-mono mt-0.5">{fmtPoint(ep.point)}</div>
  </div>
);

const SingleLineDiagnostics: React.FC<{ diag: LineRoutingDiagnostics }> = ({ diag }) => {
  return (
    <div className="space-y-3">
      {/* Ports */}
      <div>
        <div className="flex items-center gap-1 text-xs font-semibold text-gray-600 mb-1">
          <Anchor className="w-3.5 h-3.5" /> 端口
        </div>
        <div className="flex gap-2">
          <EndpointBlock title="起点" ep={diag.from} />
          <EndpointBlock title="终点" ep={diag.to} />
        </div>
      </div>

      {/* Degrade reason */}
      {diag.degraded && (
        <div className="flex items-start gap-2 rounded border border-orange-200 bg-orange-50 p-2">
          <AlertTriangle className="w-4 h-4 text-orange-500 mt-0.5 shrink-0" />
          <div className="text-xs text-orange-700">
            <div className="font-medium">路径降级</div>
            <div>{diag.degradeReason ? DEGRADE_LABEL[diag.degradeReason] ?? diag.degradeReason : '使用确定性降级路线'}</div>
          </div>
        </div>
      )}

      {/* Candidate routes */}
      <div>
        <div className="flex items-center gap-1 text-xs font-semibold text-gray-600 mb-1">
          <Route className="w-3.5 h-3.5" /> 候选路线评分
        </div>
        {diag.candidates.length === 0 ? (
          <div className="text-xs text-gray-400">
            {diag.kind === 'self-loop' ? '自环边（固定回路，无候选评分）' : '无候选数据'}
          </div>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-gray-400 text-left">
                <th className="font-normal py-0.5">进入方向</th>
                <th className="font-normal">折点</th>
                <th className="font-normal">长度</th>
                <th className="font-normal">代价</th>
              </tr>
            </thead>
            <tbody>
              {diag.candidates.map((c, i) => (
                <tr key={i} className={c.chosen ? 'text-blue-700 font-medium' : 'text-gray-600'}>
                  <td className="py-0.5">
                    {c.chosen && '✓ '}{DIR_LABEL[c.approachDir] ?? c.approachDir}
                  </td>
                  <td>{c.bends}</td>
                  <td>{Math.round(c.length)}</td>
                  <td>{Math.round(c.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Fixed waypoints + conflicts */}
      {diag.fixedWaypoints.length > 0 && (
        <div>
          <div className="text-xs font-semibold text-gray-600 mb-1">固定折点</div>
          <ul className="text-xs space-y-0.5">
            {diag.fixedWaypoints.map((wp, i) => {
              const conflict = diag.conflictWaypoints.includes(i);
              return (
                <li key={i} className={conflict ? 'text-red-600' : 'text-gray-600'}>
                  <span className="font-mono">#{i} {fmtPoint(wp)}</span>
                  {conflict && <span className="ml-1">⚠ 位于障碍区（冲突）</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Obstacle set */}
      <div>
        <div className="flex items-center gap-1 text-xs font-semibold text-gray-600 mb-1">
          <Boxes className="w-3.5 h-3.5" /> 障碍集合 ({diag.obstacleIds.length})
        </div>
        {diag.obstacleIds.length === 0 ? (
          <div className="text-xs text-gray-400">无</div>
        ) : (
          <div className="flex flex-wrap gap-1">
            {diag.obstacleIds.map((id) => (
              <span key={id} className="text-[10px] font-mono bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded">
                {id}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Search stats */}
      {diag.search && (
        <div className="text-[11px] text-gray-400">
          搜索: {diag.search.iterations} 次迭代 · 展开 {diag.search.expanded} 节点 ·
          网格 {diag.search.gridSize.x}×{diag.search.gridSize.y} · 间距 {diag.padding} · 引出 {diag.egress}
          {diag.parallel.total > 1 && ` · 平行道 ${diag.parallel.index + 1}/${diag.parallel.total}`}
        </div>
      )}
    </div>
  );
};

const VersionCompareView: React.FC = () => {
  const { diagram, canvas } = useFlowStore();
  const ids = canvas.compareVersionIds;
  const comparison = useMemo(() => {
    if (!ids) return null;
    const a = diagram.versions.find((v) => v.id === ids[0]);
    const b = diagram.versions.find((v) => v.id === ids[1]);
    if (!a || !b) return null;
    return compareVersionRouting(a, b);
  }, [ids, diagram.versions]);

  if (!comparison) return null;

  const { routeDiffs, conflictDiffs, addedLineIds, removedLineIds } = comparison;
  const changed = routeDiffs.filter((d) => d.changed);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1 text-xs font-semibold text-gray-600">
        <GitCompare className="w-3.5 h-3.5" /> 版本路径差异
      </div>
      {changed.length === 0 && conflictDiffs.length === 0 && addedLineIds.length === 0 && removedLineIds.length === 0 ? (
        <div className="text-xs text-gray-400">两个版本的路径完全一致</div>
      ) : (
        <>
          {changed.map((d) => (
            <div key={d.lineId} className="rounded border border-amber-200 bg-amber-50 p-2 text-xs">
              <div className="font-mono font-medium text-amber-800">{d.lineId}</div>
              <div className="text-amber-700">
                变化路径段: {d.changedSegments.length} / {Math.max(d.newPoints.length - 1, 0)}
                （段索引 {d.changedSegments.join(', ') || '—'}）
              </div>
            </div>
          ))}
          {conflictDiffs.map((c) => (
            <div key={c.lineId} className="rounded border border-red-200 bg-red-50 p-2 text-xs">
              <div className="font-mono font-medium text-red-700">{c.lineId} 冲突变化</div>
              {c.introduced.length > 0 && <div className="text-red-600">新增冲突折点: {c.introduced.join(', ')}</div>}
              {c.resolved.length > 0 && <div className="text-green-600">已解决冲突折点: {c.resolved.join(', ')}</div>}
              {c.persistent.length > 0 && <div className="text-gray-500">持续冲突折点: {c.persistent.join(', ')}</div>}
            </div>
          ))}
          {addedLineIds.length > 0 && (
            <div className="text-xs text-green-600">新增连线: {addedLineIds.join(', ')}</div>
          )}
          {removedLineIds.length > 0 && (
            <div className="text-xs text-red-600">删除连线: {removedLineIds.join(', ')}</div>
          )}
        </>
      )}
    </div>
  );
};

export const DiagnosticsPanel: React.FC = () => {
  const { canvas, diagram, lastRouteTrigger, getLineDiagnostics, toggleDiagnostics } = useFlowStore();

  const selectedLineId = canvas.selectedLineIds[0];
  // Pull diagnostics straight from the captured routing pass (or lazily explain).
  const diag = selectedLineId ? getLineDiagnostics(selectedLineId) : null;
  const isComparing = !!canvas.compareVersionIds;

  return (
    <div className="w-80 border-l border-gray-200 bg-white h-full flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
        <div className="flex items-center gap-2 font-semibold text-gray-800">
          <Route className="w-4 h-4 text-blue-600" /> 路由诊断
        </div>
        <button onClick={toggleDiagnostics} className="p-1 hover:bg-gray-100 rounded" title="关闭">
          <X className="w-4 h-4 text-gray-500" />
        </button>
      </div>

      <div className="px-4 py-2 border-b border-gray-100 flex items-center gap-1.5 text-xs text-gray-500">
        <Zap className="w-3.5 h-3.5 text-amber-500" />
        最近重算触发源: <span className="font-medium text-gray-700">{TRIGGER_LABEL[lastRouteTrigger]}</span>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {isComparing && <VersionCompareView />}

        {!isComparing && !selectedLineId && (
          <div className="text-sm text-gray-400 text-center mt-8">
            选中一条连线以查看它的端口、障碍集合、候选路线评分与降级原因。
          </div>
        )}

        {!isComparing && selectedLineId && !diag && (
          <div className="text-sm text-gray-400">无法解释该连线（端点缺失）。</div>
        )}

        {!isComparing && diag && (
          <>
            <div className="text-xs font-mono text-gray-400">连线 {diag.lineId}</div>
            <SingleLineDiagnostics diag={diag} />
          </>
        )}
      </div>
    </div>
  );
};
