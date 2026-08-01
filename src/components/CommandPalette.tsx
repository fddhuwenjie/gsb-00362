import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Search, X, Square, Circle, Diamond, Hexagon, RectangleHorizontal, Undo2, Redo2, Trash2, Layers, Grid3X3, ZoomIn, ZoomOut, Maximize2, Share2, Download, GitBranch, ListTree, Network, Clock, MessageSquare, Route, Keyboard } from 'lucide-react';
import { useFlowStore } from '@/store/useFlowStore';

interface Command {
  id: string;
  label: string;
  description: string;
  icon: React.ReactNode;
  category: string;
  shortcut?: string;
}

export const CommandPalette: React.FC = () => {
  const { canvas, setShowCommandPalette, executeCommand } = useFlowStore();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const commands: Command[] = useMemo(() => [
    {
      id: 'add-rectangle',
      label: '添加矩形节点',
      description: '在画布中心创建一个矩形节点',
      icon: <RectangleHorizontal className="w-4 h-4" />,
      category: '节点',
    },
    {
      id: 'add-diamond',
      label: '添加菱形节点',
      description: '在画布中心创建一个菱形节点',
      icon: <Diamond className="w-4 h-4" />,
      category: '节点',
    },
    {
      id: 'add-ellipse',
      label: '添加椭圆节点',
      description: '在画布中心创建一个椭圆节点',
      icon: <Circle className="w-4 h-4" />,
      category: '节点',
    },
    {
      id: 'add-parallelogram',
      label: '添加平行四边形节点',
      description: '在画布中心创建一个平行四边形节点',
      icon: <Hexagon className="w-4 h-4" />,
      category: '节点',
    },
    {
      id: 'add-rounded-rect',
      label: '添加圆角矩形节点',
      description: '在画布中心创建一个圆角矩形节点',
      icon: <Square className="w-4 h-4" />,
      category: '节点',
    },
    {
      id: 'undo',
      label: '撤销',
      description: '撤销上一步操作',
      icon: <Undo2 className="w-4 h-4" />,
      category: '编辑',
      shortcut: 'Ctrl+Z',
    },
    {
      id: 'redo',
      label: '重做',
      description: '重做已撤销的操作',
      icon: <Redo2 className="w-4 h-4" />,
      category: '编辑',
      shortcut: 'Ctrl+Y',
    },
    {
      id: 'delete-selected',
      label: '删除选中项',
      description: '删除当前选中的节点或连线',
      icon: <Trash2 className="w-4 h-4" />,
      category: '编辑',
      shortcut: 'Delete',
    },
    {
      id: 'select-all',
      label: '全选',
      description: '选择所有节点',
      icon: <Layers className="w-4 h-4" />,
      category: '编辑',
      shortcut: 'Ctrl+A',
    },
    {
      id: 'create-group',
      label: '创建分组',
      description: '将选中的多个节点创建为分组',
      icon: <Layers className="w-4 h-4" />,
      category: '分组',
    },
    {
      id: 'toggle-grid',
      label: '切换网格',
      description: '显示或隐藏画布网格',
      icon: <Grid3X3 className="w-4 h-4" />,
      category: '视图',
    },
    {
      id: 'zoom-in',
      label: '放大',
      description: '放大画布视图',
      icon: <ZoomIn className="w-4 h-4" />,
      category: '视图',
      shortcut: 'Ctrl+',
    },
    {
      id: 'zoom-out',
      label: '缩小',
      description: '缩小画布视图',
      icon: <ZoomOut className="w-4 h-4" />,
      category: '视图',
      shortcut: 'Ctrl-',
    },
    {
      id: 'zoom-reset',
      label: '重置缩放',
      description: '将画布缩放重置为 100%',
      icon: <Maximize2 className="w-4 h-4" />,
      category: '视图',
    },
    {
      id: 'auto-layout-tree',
      label: '树形布局',
      description: '自动排列节点为树形结构',
      icon: <ListTree className="w-4 h-4" />,
      category: '布局',
    },
    {
      id: 'auto-layout-hierarchy',
      label: '层级布局',
      description: '自动排列节点为层级结构',
      icon: <Network className="w-4 h-4" />,
      category: '布局',
    },
    {
      id: 'auto-layout-force',
      label: '力导向布局',
      description: '使用力导向算法自动排列节点',
      icon: <Network className="w-4 h-4" />,
      category: '布局',
    },
    {
      id: 'mode-flowchart',
      label: '切换到流程图模式',
      description: '切换编辑器到流程图模式',
      icon: <GitBranch className="w-4 h-4" />,
      category: '模式',
    },
    {
      id: 'mode-mindmap',
      label: '切换到思维导图模式',
      description: '切换编辑器到思维导图模式',
      icon: <ListTree className="w-4 h-4" />,
      category: '模式',
    },
    {
      id: 'toggle-comment-panel',
      label: '切换评论面板',
      description: '显示或隐藏评论面板',
      icon: <MessageSquare className="w-4 h-4" />,
      category: '面板',
    },
    {
      id: 'toggle-version-panel',
      label: '切换版本历史面板',
      description: '显示或隐藏版本历史面板',
      icon: <Clock className="w-4 h-4" />,
      category: '面板',
    },
    {
      id: 'save-version',
      label: '保存版本',
      description: '保存当前状态为一个版本快照',
      icon: <Clock className="w-4 h-4" />,
      category: '版本',
    },
    {
      id: 'recalculate-paths',
      label: '重新计算连线路径',
      description: '使用 A* 算法自动优化所有折线的路径',
      icon: <Route className="w-4 h-4" />,
      category: '连线',
    },
    {
      id: 'export',
      label: '导出',
      description: '导出图表为图片或 PDF',
      icon: <Download className="w-4 h-4" />,
      category: '文件',
    },
    {
      id: 'share',
      label: '分享',
      description: '生成分享链接',
      icon: <Share2 className="w-4 h-4" />,
      category: '文件',
    },
  ], []);

  const filteredCommands = useMemo(() => {
    if (!query.trim()) return commands;

    const lowerQuery = query.toLowerCase();
    return commands.filter(cmd =>
      cmd.label.toLowerCase().includes(lowerQuery) ||
      cmd.description.toLowerCase().includes(lowerQuery) ||
      cmd.category.toLowerCase().includes(lowerQuery)
    );
  }, [query, commands]);

  const groupedCommands = useMemo(() => {
    const groups: Record<string, Command[]> = {};
    filteredCommands.forEach(cmd => {
      if (!groups[cmd.category]) {
        groups[cmd.category] = [];
      }
      groups[cmd.category].push(cmd);
    });
    return groups;
  }, [filteredCommands]);

  const flatCommands = useMemo(() => {
    return Object.values(groupedCommands).flat();
  }, [groupedCommands]);

  useEffect(() => {
    if (canvas.showCommandPalette) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [canvas.showCommandPalette]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(prev =>
        prev < flatCommands.length - 1 ? prev + 1 : 0
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev =>
        prev > 0 ? prev - 1 : flatCommands.length - 1
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (flatCommands[selectedIndex]) {
        executeCommand(flatCommands[selectedIndex].id);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setShowCommandPalette(false);
    }
  };

  if (!canvas.showCommandPalette) return null;

  return (
    <div className="fixed inset-0 z-[200] flex items-start justify-center pt-[15vh]">
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        onClick={() => setShowCommandPalette(false)}
      />
      <div className="relative w-full max-w-xl bg-white rounded-xl shadow-2xl border border-gray-200 overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-gray-200">
          <Search className="w-5 h-5 text-gray-400 flex-shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="输入命令或搜索..."
            className="flex-1 bg-transparent border-none outline-none text-gray-800 placeholder-gray-400 text-lg"
          />
          <div className="flex items-center gap-1 text-xs text-gray-400">
            <kbd className="px-1.5 py-0.5 bg-gray-100 rounded border border-gray-200">↑↓</kbd>
            <kbd className="px-1.5 py-0.5 bg-gray-100 rounded border border-gray-200">Enter</kbd>
            <kbd className="px-1.5 py-0.5 bg-gray-100 rounded border border-gray-200">Esc</kbd>
          </div>
          <button
            onClick={() => setShowCommandPalette(false)}
            className="p-1 hover:bg-gray-100 rounded transition-colors"
          >
            <X className="w-5 h-5 text-gray-400" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto py-2">
          {flatCommands.length === 0 ? (
            <div className="px-4 py-8 text-center text-gray-500">
              <Keyboard className="w-12 h-12 mx-auto mb-3 opacity-50" />
              <p>没有找到匹配的命令</p>
              <p className="text-sm mt-1">尝试使用其他关键词</p>
            </div>
          ) : (
            Object.entries(groupedCommands).map(([category, categoryCommands]) => (
              <div key={category}>
                <div className="px-4 py-1.5 text-xs font-semibold text-gray-500 uppercase tracking-wide">
                  {category}
                </div>
                {categoryCommands.map(cmd => {
                  const globalIndex = flatCommands.indexOf(cmd);
                  const isSelected = globalIndex === selectedIndex;

                  return (
                    <button
                      key={cmd.id}
                      onClick={() => executeCommand(cmd.id)}
                      onMouseEnter={() => setSelectedIndex(globalIndex)}
                      className={`w-full px-4 py-2 flex items-center gap-3 transition-colors ${
                        isSelected
                          ? 'bg-blue-50 text-blue-700'
                          : 'text-gray-700 hover:bg-gray-50'
                      }`}
                    >
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                        isSelected ? 'bg-blue-100' : 'bg-gray-100'
                      }`}>
                        {cmd.icon}
                      </div>
                      <div className="flex-1 text-left min-w-0">
                        <div className="font-medium truncate">{cmd.label}</div>
                        <div className="text-xs text-gray-500 truncate">{cmd.description}</div>
                      </div>
                      {cmd.shortcut && (
                        <div className="flex items-center gap-1 flex-shrink-0">
                          {cmd.shortcut.split('+').map((key, i) => (
                            <React.Fragment key={i}>
                              {i > 0 && <span className="text-gray-400">+</span>}
                              <kbd className="px-1.5 py-0.5 text-xs bg-gray-100 rounded border border-gray-200">
                                {key}
                              </kbd>
                            </React.Fragment>
                          ))}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="px-4 py-2 bg-gray-50 border-t border-gray-200 text-xs text-gray-500 flex items-center justify-between">
          <span>共 {flatCommands.length} 个命令</span>
          <span className="flex items-center gap-1">
            按 <kbd className="px-1 py-0.5 bg-white rounded border border-gray-200">Ctrl</kbd>
            <span>+</span>
            <kbd className="px-1 py-0.5 bg-white rounded border border-gray-200">K</kbd>
            <span> 随时打开</span>
          </span>
        </div>
      </div>
    </div>
  );
};
