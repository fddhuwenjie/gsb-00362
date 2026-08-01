import React, { useState } from 'react';
import {
  Undo2,
  Redo2,
  Grid3X3,
  Download,
  Share2,
  LayoutGrid,
  GitBranch,
  Network,
  FileText,
  ListTree,
  Save,
  Clock,
  MessageSquare,
  Command,
  ScanSearch,
} from 'lucide-react';
import { useFlowStore } from '@/store/useFlowStore';
import { templates } from '@/utils/templates';
import { EditorMode, LayoutType } from '@/types';
import { ExportModal } from '../export/ExportModal';
import { ShareModal } from '../export/ShareModal';

export const TopToolbar: React.FC = () => {
  const {
    diagram,
    canvas,
    history,
    undo,
    redo,
    toggleGrid,
    setMode,
    autoLayout,
    loadTemplate,
    saveHistory,
    saveVersion,
    toggleVersionPanel,
    toggleCommentPanel,
    setShowCommandPalette,
    diagnosticsEnabled,
    toggleDiagnostics,
  } = useFlowStore();

  const handleSaveVersion = () => {
    const desc = prompt('请输入版本描述:', `版本 ${new Date().toLocaleString('zh-CN')}`);
    if (desc !== null) {
      saveVersion(desc || undefined);
    }
  };

  const [showExportModal, setShowExportModal] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showLayoutMenu, setShowLayoutMenu] = useState(false);

  const handleModeChange = (mode: EditorMode) => {
    setMode(mode);
    saveHistory();
  };

  const handleLoadTemplate = (templateId: string) => {
    loadTemplate(templateId);
    setShowTemplates(false);
  };

  const handleAutoLayout = (type: LayoutType) => {
    autoLayout(type);
    setShowLayoutMenu(false);
  };

  return (
    <>
      <div className="h-14 bg-white border-b border-gray-200 flex items-center justify-between px-4 shadow-sm">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 mr-4">
            <FileText className="w-6 h-6 text-blue-600" />
            <input
              type="text"
              value={diagram.title}
              onChange={(e) =>
                useFlowStore.setState((state) => ({
                  diagram: { ...state.diagram, title: e.target.value },
                }))
              }
              className="text-lg font-semibold text-gray-800 bg-transparent border-none outline-none focus:ring-2 focus:ring-blue-200 rounded px-2 py-1 w-48"
            />
          </div>

          <div className="flex items-center gap-1 bg-gray-100 rounded-lg p-1">
            <button
              onClick={() => handleModeChange('flowchart')}
              className={`flex items-center gap-1 px-3 py-1.5 rounded-md text-sm font-medium transition-all ${
                diagram.mode === 'flowchart'
                  ? 'bg-white text-blue-600 shadow-sm'
                  : 'text-gray-600 hover:text-gray-800'
              }`}
            >
              <GitBranch className="w-4 h-4" />
              流程图
            </button>
            <button
              onClick={() => handleModeChange('mindmap')}
              className={`flex items-center gap-1 px-3 py-1.5 rounded-md text-sm font-medium transition-all ${
                diagram.mode === 'mindmap'
                  ? 'bg-white text-blue-600 shadow-sm'
                  : 'text-gray-600 hover:text-gray-800'
              }`}
            >
              <ListTree className="w-4 h-4" />
              思维导图
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={undo}
            disabled={history.past.length === 0}
            className="p-2 rounded-lg text-gray-600 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            title="撤销 (Ctrl+Z)"
          >
            <Undo2 className="w-5 h-5" />
          </button>
          <button
            onClick={redo}
            disabled={history.future.length === 0}
            className="p-2 rounded-lg text-gray-600 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            title="重做 (Ctrl+Y)"
          >
            <Redo2 className="w-5 h-5" />
          </button>

          <div className="w-px h-6 bg-gray-200 mx-2" />

          <div className="relative">
            <button
              onClick={() => setShowTemplates(!showTemplates)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-gray-600 hover:bg-gray-100 transition-colors"
              title="模板"
            >
              <LayoutGrid className="w-5 h-5" />
              <span className="text-sm">模板</span>
            </button>

            {showTemplates && (
              <div className="absolute top-full left-0 mt-1 w-64 bg-white rounded-lg shadow-lg border border-gray-200 py-2 z-50">
                <div className="px-3 py-2 text-xs font-semibold text-gray-500 uppercase">
                  选择模板
                </div>
                {templates.map((template) => (
                  <button
                    key={template.id}
                    onClick={() => handleLoadTemplate(template.id)}
                    className="w-full px-3 py-2 text-left hover:bg-gray-50 transition-colors"
                  >
                    <div className="font-medium text-gray-800">
                      {template.name}
                    </div>
                    <div className="text-xs text-gray-500">
                      {template.description}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="relative">
            <button
              onClick={() => setShowLayoutMenu(!showLayoutMenu)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-gray-600 hover:bg-gray-100 transition-colors"
              title="自动布局"
            >
              <Network className="w-5 h-5" />
              <span className="text-sm">自动布局</span>
            </button>

            {showLayoutMenu && (
              <div className="absolute top-full left-0 mt-1 w-48 bg-white rounded-lg shadow-lg border border-gray-200 py-2 z-50">
                <button
                  onClick={() => handleAutoLayout('tree')}
                  className="w-full px-4 py-2 text-left hover:bg-gray-50 transition-colors text-gray-700"
                >
                  树形布局
                </button>
                <button
                  onClick={() => handleAutoLayout('hierarchy')}
                  className="w-full px-4 py-2 text-left hover:bg-gray-50 transition-colors text-gray-700"
                >
                  层级布局
                </button>
                <button
                  onClick={() => handleAutoLayout('force')}
                  className="w-full px-4 py-2 text-left hover:bg-gray-50 transition-colors text-gray-700"
                >
                  力导向布局
                </button>
              </div>
            )}
          </div>

          <button
            onClick={handleSaveVersion}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-gray-600 hover:bg-gray-100 transition-colors"
            title="保存版本 (Ctrl+S)"
          >
            <Save className="w-5 h-5" />
            <span className="text-sm">保存版本</span>
          </button>

          <button
            onClick={toggleVersionPanel}
            className={`p-2 rounded-lg transition-colors ${
              canvas.showVersionPanel
                ? 'bg-blue-100 text-blue-600'
                : 'text-gray-600 hover:bg-gray-100'
            }`}
            title="版本历史 (V)"
          >
            <Clock className="w-5 h-5" />
          </button>

          <button
            onClick={toggleCommentPanel}
            className={`p-2 rounded-lg transition-colors ${
              canvas.showCommentPanel
                ? 'bg-blue-100 text-blue-600'
                : 'text-gray-600 hover:bg-gray-100'
            }`}
            title="评论 (H)"
          >
            <MessageSquare className="w-5 h-5" />
          </button>

          <button
            onClick={toggleDiagnostics}
            className={`p-2 rounded-lg transition-colors ${
              diagnosticsEnabled
                ? 'bg-blue-100 text-blue-600'
                : 'text-gray-600 hover:bg-gray-100'
            }`}
            title="路由诊断"
          >
            <ScanSearch className="w-5 h-5" />
          </button>

          <button
            onClick={() => setShowCommandPalette(true)}
            className="p-2 rounded-lg text-gray-600 hover:bg-gray-100 transition-colors"
            title="命令面板 (Ctrl+K)"
          >
            <Command className="w-5 h-5" />
          </button>

          <div className="w-px h-6 bg-gray-200 mx-2" />

          <button
            onClick={toggleGrid}
            className={`p-2 rounded-lg transition-colors ${
              canvas.showGrid
                ? 'bg-blue-100 text-blue-600'
                : 'text-gray-600 hover:bg-gray-100'
            }`}
            title="显示网格"
          >
            <Grid3X3 className="w-5 h-5" />
          </button>

          <div className="w-px h-6 bg-gray-200 mx-2" />

          <div className="flex items-center gap-1 bg-gray-100 rounded-lg px-2 py-1">
            <button
              onClick={() =>
                useFlowStore.setState((state) => ({
                  canvas: {
                    ...state.canvas,
                    zoom: Math.max(0.25, state.canvas.zoom - 0.1),
                  },
                }))
              }
              className="p-1 text-gray-600 hover:text-gray-800"
            >
              −
            </button>
            <span className="text-sm font-medium text-gray-700 w-14 text-center">
              {Math.round(canvas.zoom * 100)}%
            </span>
            <button
              onClick={() =>
                useFlowStore.setState((state) => ({
                  canvas: {
                    ...state.canvas,
                    zoom: Math.min(3, state.canvas.zoom + 0.1),
                  },
                }))
              }
              className="p-1 text-gray-600 hover:text-gray-800"
            >
              +
            </button>
          </div>

          <div className="w-px h-6 bg-gray-200 mx-2" />

          <button
            onClick={() => setShowExportModal(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors"
          >
            <Download className="w-5 h-5" />
            <span className="text-sm">导出</span>
          </button>

          <button
            onClick={() => setShowShareModal(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-gray-600 hover:bg-gray-100 transition-colors"
          >
            <Share2 className="w-5 h-5" />
            <span className="text-sm">分享</span>
          </button>
        </div>
      </div>

      {showTemplates && (
        <div
          className="fixed inset-0 z-40"
          onClick={() => setShowTemplates(false)}
        />
      )}
      {showLayoutMenu && (
        <div
          className="fixed inset-0 z-40"
          onClick={() => setShowLayoutMenu(false)}
        />
      )}

      {showExportModal && (
        <ExportModal onClose={() => setShowExportModal(false)} />
      )}
      {showShareModal && (
        <ShareModal onClose={() => setShowShareModal(false)} />
      )}
    </>
  );
};
