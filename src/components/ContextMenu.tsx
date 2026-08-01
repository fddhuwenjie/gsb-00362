import React, { useState, useEffect, useRef } from 'react';
import { MessageSquare, Layers, Ungroup, Trash2, Copy, ClipboardPaste, RotateCcw } from 'lucide-react';
import { useFlowStore } from '@/store/useFlowStore';

export const ContextMenu: React.FC = () => {
  const {
    canvas,
    setRightClick,
    addComment,
    createGroup,
    deleteGroup,
    toggleGroupCollapse,
    deleteSelected,
  } = useFlowStore();

  const [showCommentInput, setShowCommentInput] = useState(false);
  const [commentText, setCommentText] = useState('');
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setRightClick(null);
        setShowCommentInput(false);
      }
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setRightClick(null);
        setShowCommentInput(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [setRightClick]);

  if (!canvas.rightClickPosition || !canvas.rightClickTarget) return null;

  const { x, y } = canvas.rightClickPosition;
  const target = canvas.rightClickTarget;

  const handleAddComment = () => {
    if (target.type !== 'canvas' && target.id && commentText.trim()) {
      addComment(
        target.type as 'node' | 'line',
        target.id,
        commentText.trim(),
        { x, y }
      );
      setCommentText('');
      setShowCommentInput(false);
      setRightClick(null);
    } else {
      setShowCommentInput(true);
    }
  };

  const handleCreateGroup = () => {
    const selectedNodes = useFlowStore.getState().canvas.selectedNodeIds;
    if (selectedNodes.length >= 2) {
      createGroup(selectedNodes);
    }
    setRightClick(null);
  };

  const handleUngroup = () => {
    if (target.type === 'canvas') {
      const selectedGroupIds = useFlowStore.getState().canvas.selectedGroupIds;
      selectedGroupIds.forEach(id => deleteGroup(id));
    } else if (target.id) {
      const node = useFlowStore.getState().diagram.nodes.find(n => n.id === target.id);
      if (node?.groupId) {
        deleteGroup(node.groupId);
      }
    }
    setRightClick(null);
  };

  const handleToggleCollapse = () => {
    if (target.type === 'canvas') {
      const selectedGroupIds = useFlowStore.getState().canvas.selectedGroupIds;
      selectedGroupIds.forEach(id => toggleGroupCollapse(id));
    } else if (target.id) {
      const node = useFlowStore.getState().diagram.nodes.find(n => n.id === target.id);
      if (node?.groupId) {
        toggleGroupCollapse(node.groupId);
      }
    }
    setRightClick(null);
  };

  const handleDelete = () => {
    deleteSelected();
    setRightClick(null);
  };

  const getTargetName = () => {
    if (target.type === 'node') {
      const node = useFlowStore.getState().diagram.nodes.find(n => n.id === target.id);
      return node?.text || '节点';
    }
    if (target.type === 'line') {
      return '连线';
    }
    return '画布';
  };

  const hasGroupSelection = () => {
    const state = useFlowStore.getState();
    if (state.canvas.selectedGroupIds.length > 0) return true;
    if (target.id) {
      const node = state.diagram.nodes.find(n => n.id === target.id);
      return !!node?.groupId;
    }
    return false;
  };

  const selectedNodeCount = useFlowStore.getState().canvas.selectedNodeIds.length;

  return (
    <div
      ref={menuRef}
      className="fixed z-[100] min-w-48 bg-white rounded-lg shadow-xl border border-gray-200 py-1"
      style={{
        left: Math.min(x, window.innerWidth - 200),
        top: Math.min(y, window.innerHeight - 300),
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {showCommentInput && target.type !== 'canvas' ? (
        <div className="px-3 py-2">
          <div className="text-xs text-gray-500 mb-2">添加评论到：{getTargetName()}</div>
          <textarea
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder="输入评论内容..."
            className="w-full px-2 py-1.5 text-sm border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-200 focus:border-blue-400 resize-none"
            rows={3}
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Enter' && e.ctrlKey) {
                handleAddComment();
              }
              if (e.key === 'Escape') {
                setShowCommentInput(false);
                setCommentText('');
              }
            }}
          />
          <div className="flex justify-end gap-2 mt-2">
            <button
              onClick={() => {
                setShowCommentInput(false);
                setCommentText('');
              }}
              className="px-3 py-1 text-xs text-gray-600 hover:bg-gray-100 rounded"
            >
              取消
            </button>
            <button
              onClick={handleAddComment}
              disabled={!commentText.trim()}
              className="px-3 py-1 text-xs bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              添加 (Ctrl+Enter)
            </button>
          </div>
        </div>
      ) : (
        <>
          {target.type !== 'canvas' && (
            <button
              onClick={handleAddComment}
              className="w-full px-3 py-2 text-sm text-left flex items-center gap-2 hover:bg-gray-100 transition-colors"
            >
              <MessageSquare className="w-4 h-4 text-blue-600" />
              添加评论
            </button>
          )}

          {target.type === 'canvas' && selectedNodeCount >= 2 && (
            <>
              <div className="border-t border-gray-100 my-1" />
              <button
                onClick={handleCreateGroup}
                className="w-full px-3 py-2 text-sm text-left flex items-center gap-2 hover:bg-gray-100 transition-colors"
              >
                <Layers className="w-4 h-4 text-purple-600" />
                创建分组 ({selectedNodeCount} 个节点)
              </button>
            </>
          )}

          {hasGroupSelection() && (
            <>
              <div className="border-t border-gray-100 my-1" />
              <button
                onClick={handleToggleCollapse}
                className="w-full px-3 py-2 text-sm text-left flex items-center gap-2 hover:bg-gray-100 transition-colors"
              >
                <RotateCcw className="w-4 h-4 text-orange-600" />
                折叠/展开分组
              </button>
              <button
                onClick={handleUngroup}
                className="w-full px-3 py-2 text-sm text-left flex items-center gap-2 hover:bg-gray-100 transition-colors"
              >
                <Ungroup className="w-4 h-4 text-red-600" />
                解散分组
              </button>
            </>
          )}

          {(target.type !== 'canvas' || useFlowStore.getState().canvas.selectedNodeIds.length > 0 || useFlowStore.getState().canvas.selectedLineIds.length > 0) && (
            <>
              <div className="border-t border-gray-100 my-1" />
              <button
                onClick={() => {
                  document.execCommand('copy');
                  setRightClick(null);
                }}
                className="w-full px-3 py-2 text-sm text-left flex items-center gap-2 hover:bg-gray-100 transition-colors"
              >
                <Copy className="w-4 h-4 text-gray-600" />
                复制
              </button>
              <button
                onClick={() => {
                  document.execCommand('paste');
                  setRightClick(null);
                }}
                className="w-full px-3 py-2 text-sm text-left flex items-center gap-2 hover:bg-gray-100 transition-colors"
              >
                <ClipboardPaste className="w-4 h-4 text-gray-600" />
                粘贴
              </button>
              <div className="border-t border-gray-100 my-1" />
              <button
                onClick={handleDelete}
                className="w-full px-3 py-2 text-sm text-left flex items-center gap-2 hover:bg-red-50 hover:text-red-600 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                删除
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
};
