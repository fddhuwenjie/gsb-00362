import React from 'react';
import { X, AlertTriangle, GitBranch, Ban } from 'lucide-react';
import { useFlowStore } from '@/store/useFlowStore';
import { RouteCandidate } from '@/types';

const TRIGGER_LABELS: Record<string, string> = {
  'add-line': '创建连线',
  'update-line': '修改连线',
  'drag-node': '拖动节点',
  'drag-selection': '拖动选区',
  'drag-group': '拖动分组',
  'update-node': '更新节点',
  'waypoint': '固定折点编辑',
  'group-collapse': '分组折叠/展开',
  'group-change': '分组变更',
  'apply-ops': '远端操作合并',
  'load': '加载图表',
  'manual-recalc': '手动重算',
  'auto-layout': '自动布局',
  'explain': '诊断解释',
};

const KIND_LABELS: Record<string, string> = {
  node: '节点',
  group: '分组',
  label: '标签',
};

const DIR_LABELS: Record<string, string> = {
  top: '上',
  right: '右',
  bottom: '下',
  left: '左',
};

function CandidateRow({ candidate }: { candidate: RouteCandidate }) {
  return (
    <tr className={candidate.chosen ? 'bg-green-50 text-green-900' : 'text-gray-600'}>
      <td className="px-2 py-1">段 {candidate.segmentIndex + 1}</td>
      <td className="px-2 py-1 text-right">{candidate.bends}</td>
      <td className="px-2 py-1 text-right">{Math.round(candidate.length)}</td>
      <td className="px-2 py-1 text-right">{Math.round(candidate.score)}</td>
      <td className="px-2 py-1 text-center">{candidate.chosen ? '✓' : ''}</td>
    </tr>
  );
}

export const DiagnosticsPanel: React.FC = () => {
  const { canvas, diagram, lineDiagnostics, toggleDiagnostics } = useFlowStore();
  const lineId = canvas.selectedLineIds.length === 1 ? canvas.selectedLineIds[0] : null;
  const line = lineId ? diagram.lines.find(l => l.id === lineId) : null;
  const diagnostics = lineId ? lineDiagnostics[lineId] : null;

  if (!line) {
    return (
      <div className="w-80 border-l border-gray-200 bg-white p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-semibold text-gray-800">路由诊断</h3>
          <button onClick={toggleDiagnostics} className="text-gray-400 hover:text-gray-600">
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-sm text-gray-500">选中一条折线以查看诊断信息。</p>
      </div>
    );
  }

  return (
    <div className="w-80 border-l border-gray-200 bg-white p-4 overflow-y-auto">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold text-gray-800">路由诊断</h3>
        <button onClick={toggleDiagnostics} className="text-gray-400 hover:text-gray-600">
          <X className="w-4 h-4" />
        </button>
      </div>

      {!diagnostics ? (
        <p className="text-sm text-gray-500">该连线暂无诊断数据。</p>
      ) : (
        <div className="space-y-4 text-sm">
          {/* 端口 */}
          <section>
            <h4 className="font-medium text-gray-700 mb-1 flex items-center gap-1">
              <GitBranch className="w-4 h-4" /> 端口
            </h4>
            <div className="text-gray-600 space-y-0.5">
              <div>
                起点：{DIR_LABELS[diagnostics.from.dir]}侧 (
                {Math.round(diagnostics.from.point.x)}, {Math.round(diagnostics.from.point.y)})
                {diagnostics.from.proxyGroupId && (
                  <span className="ml-1 text-xs text-blue-600">
                    代理自分组 {diagnostics.from.proxyGroupId}
                  </span>
                )}
              </div>
              <div>
                终点：{DIR_LABELS[diagnostics.to.dir]}侧 (
                {Math.round(diagnostics.to.point.x)}, {Math.round(diagnostics.to.point.y)})
                {diagnostics.to.proxyGroupId && (
                  <span className="ml-1 text-xs text-blue-600">
                    代理自分组 {diagnostics.to.proxyGroupId}
                  </span>
                )}
              </div>
              <div className="text-xs text-gray-400">
                输入摘要 {diagnostics.inputHash} · 路径版本 v{diagnostics.routeVersion}
              </div>
            </div>
          </section>

          {/* 降级原因 */}
          {diagnostics.fallback && (
            <section className="rounded-md bg-amber-50 border border-amber-200 p-2 text-amber-800 flex items-start gap-2">
              <Ban className="w-4 h-4 mt-0.5 shrink-0" />
              <div>
                <div className="font-medium">已降级</div>
                <div className="text-xs">
                  {diagnostics.fallbackReason === 'no-route'
                    ? '无可行路线：障碍完全阻断，返回确定性降级折线'
                    : diagnostics.fallbackReason === 'port-blocked'
                      ? '端口被障碍封堵，返回确定性降级折线'
                      : '未知原因'}
                </div>
              </div>
            </section>
          )}

          {/* 障碍集合 */}
          <section>
            <h4 className="font-medium text-gray-700 mb-1">障碍集合（{diagnostics.obstacles.length}）</h4>
            {diagnostics.obstacles.length === 0 ? (
              <div className="text-xs text-gray-400">无</div>
            ) : (
              <ul className="text-xs text-gray-600 space-y-0.5 max-h-32 overflow-y-auto">
                {diagnostics.obstacles.map(o => (
                  <li key={`${o.kind}:${o.id}`} className="flex justify-between gap-2">
                    <span className="truncate">
                      <span className="inline-block w-10 text-gray-400">{KIND_LABELS[o.kind]}</span>
                      {o.id}
                    </span>
                    <span className="text-gray-400 shrink-0">
                      {Math.round(o.x)},{Math.round(o.y)} {Math.round(o.width)}×{Math.round(o.height)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* 固定折点与冲突 */}
          <section>
            <h4 className="font-medium text-gray-700 mb-1">
              固定折点（{diagnostics.fixedWaypoints.length}）
            </h4>
            {diagnostics.fixedWaypoints.length === 0 ? (
              <div className="text-xs text-gray-400">无</div>
            ) : (
              <ul className="text-xs text-gray-600 space-y-0.5">
                {diagnostics.fixedWaypoints.map((wp, i) => {
                  const conflict = diagnostics.conflicts.find(c => c.index === i);
                  return (
                    <li key={i} className="flex items-center gap-1">
                      {conflict && <AlertTriangle className="w-3 h-3 text-red-500" />}
                      ({Math.round(wp.x)}, {Math.round(wp.y)})
                      {conflict && <span className="text-red-600">冲突：位于障碍区内</span>}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* 候选路线评分 */}
          <section>
            <h4 className="font-medium text-gray-700 mb-1">候选路线评分</h4>
            {diagnostics.candidates.length === 0 ? (
              <div className="text-xs text-gray-400">无</div>
            ) : (
              <table className="w-full text-xs border border-gray-200 rounded">
                <thead className="bg-gray-50 text-gray-500">
                  <tr>
                    <th className="px-2 py-1 text-left">段</th>
                    <th className="px-2 py-1 text-right">折弯</th>
                    <th className="px-2 py-1 text-right">长度</th>
                    <th className="px-2 py-1 text-right">评分</th>
                    <th className="px-2 py-1">选中</th>
                  </tr>
                </thead>
                <tbody>
                  {diagnostics.candidates.map((c, i) => (
                    <CandidateRow key={i} candidate={c} />
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {/* 最近触发源 */}
          <section>
            <h4 className="font-medium text-gray-700 mb-1">最近重算触发源</h4>
            {diagnostics.trigger ? (
              <div className="text-gray-600">
                {TRIGGER_LABELS[diagnostics.trigger.kind] ?? diagnostics.trigger.kind}
                {diagnostics.trigger.detail && (
                  <span className="text-xs text-gray-400 ml-1">{diagnostics.trigger.detail}</span>
                )}
                {diagnostics.trigger.seq !== undefined && (
                  <span className="text-xs text-gray-400 ml-1">seq={diagnostics.trigger.seq}</span>
                )}
              </div>
            ) : (
              <div className="text-xs text-gray-400">无记录</div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
