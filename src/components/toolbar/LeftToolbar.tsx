import React, { useState } from 'react';
import {
  Square,
  Diamond,
  Circle,
  Hexagon,
  RectangleHorizontal,
  Plus,
  Trash2,
} from 'lucide-react';
import { useFlowStore } from '@/store/useFlowStore';
import { NodeType, NODE_DEFAULTS } from '@/types';
import { getNodeShapePath } from '@/utils/geometry';

const nodeTypes: { type: NodeType; icon: React.ReactNode; label: string }[] = [
  {
    type: 'rectangle',
    icon: <Square className="w-5 h-5" />,
    label: '矩形',
  },
  {
    type: 'diamond',
    icon: <Diamond className="w-5 h-5" />,
    label: '菱形',
  },
  {
    type: 'ellipse',
    icon: <Circle className="w-5 h-5" />,
    label: '椭圆',
  },
  {
    type: 'parallelogram',
    icon: <Hexagon className="w-5 h-5" />,
    label: '平行四边形',
  },
  {
    type: 'rounded-rect',
    icon: <RectangleHorizontal className="w-5 h-5" />,
    label: '圆角矩形',
  },
];

export const LeftToolbar: React.FC = () => {
  const { diagram, addNode, deleteSelected, canvas } = useFlowStore();
  const [selectedTool, setSelectedTool] = useState<NodeType | null>(null);
  const [showColorPicker, setShowColorPicker] = useState(false);

  const handleAddNode = (type: NodeType) => {
    if (diagram.mode !== 'flowchart') return;
    setSelectedTool(type);
    addNode(type, 300, 200);
    setTimeout(() => setSelectedTool(null), 200);
  };

  const NodePreview = ({ type }: { type: NodeType }) => {
    const defaults = NODE_DEFAULTS[type];
    const previewNode = {
      id: 'preview',
      type,
      x: 5,
      y: 5,
      width: 30,
      height: 25,
      text: '',
      fontSize: 14,
      bgColor: defaults.bgColor,
      borderColor: defaults.borderColor,
      borderWidth: 1.5,
    };
    const path = getNodeShapePath(previewNode);

    return (
      <svg width="40" height="35" className="shrink-0">
        <path
          d={path}
          fill={defaults.bgColor}
          stroke={defaults.borderColor}
          strokeWidth="1.5"
        />
      </svg>
    );
  };

  return (
    <div className="w-64 bg-white border-r border-gray-200 flex flex-col">
      <div className="p-4 border-b border-gray-100">
        <h3 className="text-sm font-semibold text-gray-700 mb-3">节点工具</h3>
        <div className="space-y-1">
          {nodeTypes.map(({ type, icon, label }) => (
            <button
              key={type}
              onClick={() => handleAddNode(type)}
              disabled={diagram.mode !== 'flowchart'}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-all ${
                selectedTool === type
                  ? 'bg-blue-50 text-blue-600 ring-2 ring-blue-200'
                  : diagram.mode === 'flowchart'
                  ? 'hover:bg-gray-50 text-gray-700'
                  : 'opacity-40 cursor-not-allowed text-gray-400'
              }`}
            >
              <NodePreview type={type} />
              <span className="text-sm font-medium">{label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="p-4 border-b border-gray-100">
        <h3 className="text-sm font-semibold text-gray-700 mb-3">操作</h3>
        <div className="space-y-2">
          <button
            onClick={deleteSelected}
            disabled={
              canvas.selectedNodeIds.length === 0 &&
              canvas.selectedLineIds.length === 0
            }
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-red-600 hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <Trash2 className="w-4 h-4" />
            <span className="text-sm">删除选中</span>
          </button>
        </div>
      </div>

      {diagram.mode === 'mindmap' && (
        <div className="p-4 border-b border-gray-100 bg-blue-50">
          <h3 className="text-sm font-semibold text-blue-700 mb-3">
            思维导图快捷键
          </h3>
          <div className="space-y-2 text-xs text-blue-800">
            <div className="flex items-center justify-between">
              <span>添加同级节点</span>
              <kbd className="px-2 py-1 bg-white rounded border border-blue-200 font-mono">
                Tab
              </kbd>
            </div>
            <div className="flex items-center justify-between">
              <span>添加子节点</span>
              <kbd className="px-2 py-1 bg-white rounded border border-blue-200 font-mono">
                Enter
              </kbd>
            </div>
            <div className="flex items-center justify-between">
              <span>删除节点</span>
              <kbd className="px-2 py-1 bg-white rounded border border-blue-200 font-mono">
                Delete
              </kbd>
            </div>
            <div className="flex items-center justify-between">
              <span>撤销</span>
              <kbd className="px-2 py-1 bg-white rounded border border-blue-200 font-mono">
                Ctrl+Z
              </kbd>
            </div>
            <div className="flex items-center justify-between">
              <span>全选</span>
              <kbd className="px-2 py-1 bg-white rounded border border-blue-200 font-mono">
                Ctrl+A
              </kbd>
            </div>
          </div>
        </div>
      )}

      <div className="p-4 flex-1">
        <h3 className="text-sm font-semibold text-gray-700 mb-3">使用提示</h3>
        <ul className="text-xs text-gray-500 space-y-2">
          <li className="flex items-start gap-2">
            <span className="text-blue-500 mt-0.5">•</span>
            <span>点击选中节点，双击编辑文字</span>
          </li>
          <li className="flex items-start gap-2">
            <span className="text-blue-500 mt-0.5">•</span>
            <span>拖拽节点锚点创建连线</span>
          </li>
          <li className="flex items-start gap-2">
            <span className="text-blue-500 mt-0.5">•</span>
            <span>鼠标滚轮缩放画布</span>
          </li>
          <li className="flex items-start gap-2">
            <span className="text-blue-500 mt-0.5">•</span>
            <span>中键拖拽或空白处拖拽平移画布</span>
          </li>
          <li className="flex items-start gap-2">
            <span className="text-blue-500 mt-0.5">•</span>
            <span>拖拽框选多个节点</span>
          </li>
          <li className="flex items-start gap-2">
            <span className="text-blue-500 mt-0.5">•</span>
            <span>双击空白处快速添加矩形节点</span>
          </li>
        </ul>
      </div>
    </div>
  );
};
