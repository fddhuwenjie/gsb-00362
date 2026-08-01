import React, { useState } from 'react';
import { X, Clock, Eye, RotateCcw, Trash2, GitCompare, Plus, Check, CheckCircle2 } from 'lucide-react';
import { useFlowStore } from '@/store/useFlowStore';
import { formatTimestamp } from '@/utils/diffUtils';
import { VersionSnapshot, DiffResult } from '@/types';

export const VersionPanel: React.FC = () => {
  const {
    diagram,
    canvas,
    diffResults,
    saveVersion,
    previewVersion,
    rollbackVersion,
    compareVersions,
    deleteVersion,
    toggleVersionPanel,
  } = useFlowStore();

  const [compareMode, setCompareMode] = useState(false);
  const [selectedForCompare, setSelectedForCompare] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDescription, setEditDescription] = useState('');

  const handleSaveVersion = () => {
    const description = prompt('请输入版本描述：');
    saveVersion(description || undefined);
  };

  const handlePreview = (version: VersionSnapshot) => {
    if (compareMode) return;
    if (canvas.previewVersionId === version.id) {
      previewVersion(null);
    } else {
      previewVersion(version.id);
    }
  };

  const handleRollback = (versionId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirm('确定要回滚到此版本吗？当前内容将被替换。')) {
      rollbackVersion(versionId);
    }
  };

  const handleDelete = (versionId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirm('确定要删除此版本吗？')) {
      deleteVersion(versionId);
    }
  };

  const handleCompareSelect = (versionId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!compareMode) return;

    if (selectedForCompare.includes(versionId)) {
      setSelectedForCompare(selectedForCompare.filter(id => id !== versionId));
    } else if (selectedForCompare.length < 2) {
      const newSelected = [...selectedForCompare, versionId];
      setSelectedForCompare(newSelected);
      if (newSelected.length === 2) {
        compareVersions(newSelected[0], newSelected[1]);
      }
    }
  };

  const exitCompareMode = () => {
    setCompareMode(false);
    setSelectedForCompare([]);
    compareVersions(null, null);
  };

  const startEditDescription = (version: VersionSnapshot, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingId(version.id);
    setEditDescription(version.description);
  };

  const saveDescription = (versionId: string) => {
    const updatedVersions = diagram.versions.map(v =>
      v.id === versionId ? { ...v, description: editDescription } : v
    );
    useFlowStore.setState(state => ({
      diagram: { ...state.diagram, versions: updatedVersions },
    }));
    setEditingId(null);
  };

  const getDiffColor = (diff: DiffResult) => {
    switch (diff.diffType) {
      case 'added': return 'bg-green-100 text-green-800 border-green-300';
      case 'removed': return 'bg-red-100 text-red-800 border-red-300';
      case 'moved': return 'bg-blue-100 text-blue-800 border-blue-300';
      case 'modified': return 'bg-yellow-100 text-yellow-800 border-yellow-300';
      default: return 'bg-gray-100 text-gray-800 border-gray-300';
    }
  };

  const getDiffLabel = (diff: DiffResult) => {
    switch (diff.diffType) {
      case 'added': return '新增';
      case 'removed': return '删除';
      case 'moved': return '移动';
      case 'modified': return '修改';
      default: return diff.diffType;
    }
  };

  const getTypeLabel = (type: 'node' | 'line' | 'group') => {
    switch (type) {
      case 'node': return '节点';
      case 'line': return '连线';
      case 'group': return '分组';
    }
  };

  const reversedVersions = [...diagram.versions].reverse();

  return (
    <div className="absolute right-0 top-0 h-full w-80 bg-white border-l border-gray-200 shadow-lg z-50 flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
        <div className="flex items-center gap-2">
          <Clock className="w-5 h-5 text-blue-600" />
          <h3 className="font-semibold text-gray-800">版本历史</h3>
          <span className="text-xs text-gray-500">({diagram.versions.length}/20)</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={handleSaveVersion}
            className="p-1.5 rounded-md text-blue-600 hover:bg-blue-50 transition-colors"
            title="保存版本"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              if (compareMode) {
                exitCompareMode();
              } else {
                setCompareMode(true);
                setSelectedForCompare([]);
              }
            }}
            className={`p-1.5 rounded-md transition-colors ${
              compareMode ? 'bg-blue-100 text-blue-600' : 'text-gray-600 hover:bg-gray-100'
            }`}
            title={compareMode ? '退出对比' : '对比版本'}
          >
            <GitCompare className="w-4 h-4" />
          </button>
          <button
            onClick={toggleVersionPanel}
            className="p-1.5 rounded-md text-gray-600 hover:bg-gray-100 transition-colors"
            title="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {compareMode && (
        <div className="px-4 py-2 bg-blue-50 border-b border-blue-100 text-sm text-blue-700">
          {selectedForCompare.length === 0
            ? '请选择两个版本进行对比'
            : selectedForCompare.length === 1
            ? '请选择第二个版本'
            : '对比中，点击退出对比返回'}
        </div>
      )}

      {canvas.previewVersionId && (
        <div className="px-4 py-2 bg-purple-50 border-b border-purple-100 text-sm text-purple-700 flex items-center justify-between">
          <span className="flex items-center gap-1">
            <Eye className="w-4 h-4" />
            正在预览历史版本
          </span>
          <button
            onClick={() => previewVersion(null)}
            className="text-purple-600 hover:text-purple-800"
          >
            退出预览
          </button>
        </div>
      )}

      {diffResults.length > 0 && (
        <div className="px-4 py-3 border-b border-gray-200 max-h-48 overflow-y-auto">
          <h4 className="text-sm font-semibold text-gray-700 mb-2">差异对比</h4>
          <div className="space-y-1">
            {diffResults.map((diff, idx) => (
              <div
                key={idx}
                className={`text-xs px-2 py-1.5 rounded border ${getDiffColor(diff)}`}
              >
                <span className="font-medium">{getDiffLabel(diff)}</span>
                <span className="mx-1">·</span>
                <span>{getTypeLabel(diff.type)}</span>
                <span className="mx-1">·</span>
                <span className="truncate inline-block max-w-[100px] align-bottom">
                  {diff.type === 'node'
                    ? (diff.newValue as any)?.text || (diff.oldValue as any)?.text
                    : diff.type === 'line'
                    ? (diff.newValue as any)?.label || (diff.oldValue as any)?.label
                    : (diff.newValue as any)?.name || (diff.oldValue as any)?.name || diff.id}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto">
        {reversedVersions.length === 0 ? (
          <div className="text-center py-12 text-gray-400 text-sm">
            <Clock className="w-12 h-12 mx-auto mb-3 opacity-50" />
            <p>暂无版本记录</p>
            <p className="text-xs mt-1">点击 + 按钮保存当前版本</p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {reversedVersions.map((version, idx) => {
              const isPreviewing = canvas.previewVersionId === version.id;
              const isSelectedForCompare = selectedForCompare.includes(version.id);
              const isCurrent = idx === 0 && !canvas.previewVersionId;

              return (
                <div
                  key={version.id}
                  onClick={(e) => {
                    if (compareMode) {
                      handleCompareSelect(version.id, e);
                    } else {
                      handlePreview(version);
                    }
                  }}
                  className={`px-4 py-3 cursor-pointer transition-colors ${
                    isPreviewing
                      ? 'bg-purple-50'
                      : isSelectedForCompare
                      ? 'bg-blue-50'
                      : 'hover:bg-gray-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        {isCurrent && !isPreviewing && (
                          <span className="px-1.5 py-0.5 bg-green-100 text-green-700 text-xs rounded font-medium">
                            当前
                          </span>
                        )}
                        {isPreviewing && (
                          <span className="px-1.5 py-0.5 bg-purple-100 text-purple-700 text-xs rounded font-medium">
                            预览中
                          </span>
                        )}
                        {isSelectedForCompare && (
                          <CheckCircle2 className="w-4 h-4 text-blue-600" />
                        )}
                        <span className="text-xs text-gray-500">
                          {formatTimestamp(version.timestamp)}
                        </span>
                      </div>
                      {editingId === version.id ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            value={editDescription}
                            onChange={(e) => setEditDescription(e.target.value)}
                            className="flex-1 px-2 py-1 text-sm border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-500"
                            onClick={(e) => e.stopPropagation()}
                            autoFocus
                          />
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              saveDescription(version.id);
                            }}
                            className="p-1 text-green-600 hover:bg-green-50 rounded"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <p
                          className="text-sm text-gray-700 truncate"
                          onDoubleClick={(e) => startEditDescription(version, e)}
                          title="双击编辑描述"
                        >
                          {version.description}
                        </p>
                      )}
                      <div className="text-xs text-gray-400 mt-1">
                        {version.nodes.length} 个节点 · {version.lines.length} 条连线
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 hover:opacity-100">
                      <button
                        onClick={(e) => handlePreview(version)}
                        className="p-1.5 rounded text-gray-500 hover:bg-gray-100 hover:text-blue-600 transition-colors"
                        title={isPreviewing ? '退出预览' : '预览此版本'}
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      <button
                        onClick={(e) => handleRollback(version.id, e)}
                        className="p-1.5 rounded text-gray-500 hover:bg-gray-100 hover:text-green-600 transition-colors"
                        title="回滚到此版本"
                      >
                        <RotateCcw className="w-4 h-4" />
                      </button>
                      <button
                        onClick={(e) => handleDelete(version.id, e)}
                        className="p-1.5 rounded text-gray-500 hover:bg-gray-100 hover:text-red-600 transition-colors"
                        title="删除此版本"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
