import React from 'react';
import { Palette, Type, Minus, ArrowRight } from 'lucide-react';
import { useFlowStore } from '@/store/useFlowStore';
import { LineType, ArrowType } from '@/types';

const colorPresets = [
  '#ffffff', '#fef2f2', '#fef3c7', '#fef9c3', '#dcfce7',
  '#dbeafe', '#f3e8ff', '#fce7f3', '#fee2e2', '#fde68a',
  '#1e40af', '#dc2626', '#d97706', '#16a34a', '#9333ea',
];

const lineTypes: { value: LineType; label: string }[] = [
  { value: 'straight', label: '直线' },
  { value: 'polyline', label: '折线' },
  { value: 'curve', label: '曲线' },
];

const arrowTypes: { value: ArrowType; label: string }[] = [
  { value: 'none', label: '无' },
  { value: 'solid', label: '实心' },
  { value: 'hollow', label: '空心' },
];

export const PropertyPanel: React.FC = () => {
  const { diagram, canvas, updateNode, updateLine, saveHistory } = useFlowStore();

  const selectedNode = diagram.nodes.find(
    (n) => n.id === canvas.selectedNodeIds[0]
  );
  const selectedLine = diagram.lines.find(
    (l) => l.id === canvas.selectedLineIds[0]
  );

  const hasSelection =
    canvas.selectedNodeIds.length > 0 || canvas.selectedLineIds.length > 0;

  const handleNodeUpdate = (updates: Partial<typeof selectedNode>) => {
    if (selectedNode) {
      updateNode(selectedNode.id, updates);
    }
  };

  const handleLineUpdate = (updates: Partial<typeof selectedLine>) => {
    if (selectedLine) {
      updateLine(selectedLine.id, updates);
    }
  };

  const handleBlur = () => {
    saveHistory();
  };

  if (!hasSelection) {
    return (
      <div className="w-72 bg-white border-l border-gray-200 p-4">
        <h3 className="text-sm font-semibold text-gray-700 mb-3">属性面板</h3>
        <div className="text-center py-8 text-gray-400 text-sm">
          选择节点或连线查看属性
        </div>
      </div>
    );
  }

  return (
    <div className="w-72 bg-white border-l border-gray-200 p-4 overflow-y-auto">
      <h3 className="text-sm font-semibold text-gray-700 mb-4">属性面板</h3>

      {selectedNode && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-xs text-gray-500 uppercase tracking-wide">
            <Type className="w-3.5 h-3.5" />
            <span>文字</span>
          </div>

          <div>
            <label className="block text-xs text-gray-500 mb-1.5">文字内容</label>
            <textarea
              value={selectedNode.text}
              onChange={(e) => handleNodeUpdate({ text: e.target.value })}
              onBlur={handleBlur}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-200 focus:border-blue-400"
              rows={3}
              placeholder="输入节点文字"
            />
          </div>

          <div>
            <label className="block text-xs text-gray-500 mb-1.5">字体大小</label>
            <select
              value={selectedNode.fontSize}
              onChange={(e) => handleNodeUpdate({ fontSize: Number(e.target.value) })}
              onBlur={handleBlur}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-200 focus:border-blue-400"
            >
              {[10, 12, 14, 16, 18, 20, 24, 28, 32].map((size) => (
                <option key={size} value={size}>
                  {size}px
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 text-xs text-gray-500 uppercase tracking-wide pt-2">
            <Palette className="w-3.5 h-3.5" />
            <span>样式</span>
          </div>

          <div>
            <label className="block text-xs text-gray-500 mb-1.5">背景颜色</label>
            <div className="grid grid-cols-5 gap-1.5">
              {colorPresets.map((color) => (
                <button
                  key={color}
                  onClick={() => {
                    handleNodeUpdate({ bgColor: color });
                    saveHistory();
                  }}
                  className={`w-8 h-8 rounded-lg border-2 transition-all hover:scale-110 ${
                    selectedNode.bgColor === color
                      ? 'border-blue-500 ring-2 ring-blue-200'
                      : 'border-gray-200'
                  }`}
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs text-gray-500 mb-1.5">边框颜色</label>
            <div className="grid grid-cols-5 gap-1.5">
              {colorPresets.map((color) => (
                <button
                  key={color}
                  onClick={() => {
                    handleNodeUpdate({ borderColor: color });
                    saveHistory();
                  }}
                  className={`w-8 h-8 rounded-lg border-2 transition-all hover:scale-110 ${
                    selectedNode.borderColor === color
                      ? 'border-blue-500 ring-2 ring-blue-200'
                      : 'border-gray-200'
                  }`}
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs text-gray-500 mb-1.5">边框宽度</label>
            <select
              value={selectedNode.borderWidth}
              onChange={(e) => handleNodeUpdate({ borderWidth: Number(e.target.value) })}
              onBlur={handleBlur}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-200 focus:border-blue-400"
            >
              {[1, 2, 3, 4, 5].map((width) => (
                <option key={width} value={width}>
                  {width}px
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 text-xs text-gray-500 uppercase tracking-wide pt-2">
            <Minus className="w-3.5 h-3.5" />
            <span>尺寸</span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-gray-500 mb-1.5">宽度</label>
              <input
                type="number"
                value={selectedNode.width}
                onChange={(e) => handleNodeUpdate({ width: Number(e.target.value) })}
                onBlur={handleBlur}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-200 focus:border-blue-400"
                min={40}
              />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1.5">高度</label>
              <input
                type="number"
                value={selectedNode.height}
                onChange={(e) => handleNodeUpdate({ height: Number(e.target.value) })}
                onBlur={handleBlur}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-200 focus:border-blue-400"
                min={30}
              />
            </div>
          </div>
        </div>
      )}

      {selectedLine && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-xs text-gray-500 uppercase tracking-wide">
            <ArrowRight className="w-3.5 h-3.5" />
            <span>连线</span>
          </div>

          <div>
            <label className="block text-xs text-gray-500 mb-1.5">连线样式</label>
            <div className="flex gap-2">
              {lineTypes.map(({ value, label }) => (
                <button
                  key={value}
                  onClick={() => {
                    handleLineUpdate({ type: value });
                    saveHistory();
                  }}
                  className={`flex-1 px-3 py-2 rounded-lg text-sm font-medium transition-all ${
                    selectedLine.type === value
                      ? 'bg-blue-100 text-blue-700'
                      : 'bg-gray-50 text-gray-600 hover:bg-gray-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs text-gray-500 mb-1.5">开始箭头</label>
            <div className="flex gap-2">
              {arrowTypes.map(({ value, label }) => (
                <button
                  key={value}
                  onClick={() => {
                    handleLineUpdate({ arrowStart: value });
                    saveHistory();
                  }}
                  className={`flex-1 px-3 py-2 rounded-lg text-sm font-medium transition-all ${
                    selectedLine.arrowStart === value
                      ? 'bg-blue-100 text-blue-700'
                      : 'bg-gray-50 text-gray-600 hover:bg-gray-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs text-gray-500 mb-1.5">结束箭头</label>
            <div className="flex gap-2">
              {arrowTypes.map(({ value, label }) => (
                <button
                  key={value}
                  onClick={() => {
                    handleLineUpdate({ arrowEnd: value });
                    saveHistory();
                  }}
                  className={`flex-1 px-3 py-2 rounded-lg text-sm font-medium transition-all ${
                    selectedLine.arrowEnd === value
                      ? 'bg-blue-100 text-blue-700'
                      : 'bg-gray-50 text-gray-600 hover:bg-gray-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs text-gray-500 mb-1.5">连线颜色</label>
            <div className="grid grid-cols-5 gap-1.5">
              {colorPresets.slice(-5).concat(colorPresets.slice(0, 5)).map((color) => (
                <button
                  key={color}
                  onClick={() => {
                    handleLineUpdate({ color });
                    saveHistory();
                  }}
                  className={`w-8 h-8 rounded-lg border-2 transition-all hover:scale-110 ${
                    selectedLine.color === color
                      ? 'border-blue-500 ring-2 ring-blue-200'
                      : 'border-gray-200'
                  }`}
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs text-gray-500 mb-1.5">连线宽度</label>
            <select
              value={selectedLine.width}
              onChange={(e) => handleLineUpdate({ width: Number(e.target.value) })}
              onBlur={handleBlur}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-200 focus:border-blue-400"
            >
              {[1, 2, 3, 4, 5].map((width) => (
                <option key={width} value={width}>
                  {width}px
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-gray-500 mb-1.5">文字标签</label>
            <input
              type="text"
              value={selectedLine.label}
              onChange={(e) => handleLineUpdate({ label: e.target.value })}
              onBlur={handleBlur}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-200 focus:border-blue-400"
              placeholder="如：是/否"
            />
          </div>
        </div>
      )}
    </div>
  );
};
