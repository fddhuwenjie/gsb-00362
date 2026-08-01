import React, { useState } from 'react';
import { X, MessageSquare, Check, Trash2, Send, ChevronDown, ChevronUp, User } from 'lucide-react';
import { useFlowStore } from '@/store/useFlowStore';
import { formatTimestamp } from '@/utils/diffUtils';
import { Comment } from '@/types';

export const CommentPanel: React.FC = () => {
  const {
    diagram,
    canvas,
    toggleCommentPanel,
    navigateToComment,
    resolveComment,
    deleteComment,
    addCommentReply,
  } = useFlowStore();

  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [showResolved, setShowResolved] = useState(true);
  const [expandedComments, setExpandedComments] = useState<Set<string>>(new Set());

  const handleSendReply = (commentId: string) => {
    if (replyText.trim()) {
      addCommentReply(commentId, replyText.trim());
      setReplyText('');
      setReplyingTo(null);
    }
  };

  const toggleExpand = (commentId: string) => {
    setExpandedComments(prev => {
      const next = new Set(prev);
      if (next.has(commentId)) {
        next.delete(commentId);
      } else {
        next.add(commentId);
      }
      return next;
    });
  };

  const getTargetLabel = (comment: Comment) => {
    if (comment.targetType === 'node') {
      const node = diagram.nodes.find(n => n.id === comment.targetId);
      return node?.text || '已删除的节点';
    } else {
      const line = diagram.lines.find(l => l.id === comment.targetId);
      return line?.label || '连线';
    }
  };

  const activeComments = diagram.comments.filter(c => !c.resolved);
  const resolvedComments = diagram.comments.filter(c => c.resolved);

  const sortedComments = [...diagram.comments].sort(
    (a, b) => b.updatedAt - a.updatedAt
  );

  return (
    <div className="absolute right-0 top-0 h-full w-80 bg-white border-l border-gray-200 shadow-lg z-50 flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-5 h-5 text-blue-600" />
          <h3 className="font-semibold text-gray-800">评论</h3>
          <span className="px-1.5 py-0.5 bg-blue-100 text-blue-700 text-xs rounded-full font-medium">
            {activeComments.length}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setShowResolved(!showResolved)}
            className={`p-1.5 rounded-md transition-colors ${
              showResolved ? 'bg-blue-100 text-blue-600' : 'text-gray-600 hover:bg-gray-100'
            }`}
            title={showResolved ? '隐藏已解决' : '显示已解决'}
          >
            <Check className="w-4 h-4" />
          </button>
          <button
            onClick={toggleCommentPanel}
            className="p-1.5 rounded-md text-gray-600 hover:bg-gray-100 transition-colors"
            title="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {sortedComments.length === 0 ? (
          <div className="text-center py-12 text-gray-400 text-sm">
            <MessageSquare className="w-12 h-12 mx-auto mb-3 opacity-50" />
            <p>暂无评论</p>
            <p className="text-xs mt-1">右键节点或连线添加评论</p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {sortedComments
              .filter(c => showResolved || !c.resolved)
              .map(comment => {
                const isExpanded = expandedComments.has(comment.id);
                const hasReplies = comment.replies.length > 0;

                return (
                  <div
                    key={comment.id}
                    className={`px-4 py-3 transition-colors ${
                      comment.resolved ? 'bg-gray-50 opacity-60' : 'hover:bg-gray-50'
                    }`}
                  >
                    <div
                      className="flex items-start justify-between gap-2 cursor-pointer"
                      onClick={() => navigateToComment(comment.id)}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <div className="w-6 h-6 rounded-full bg-blue-500 flex items-center justify-center">
                            <User className="w-3.5 h-3.5 text-white" />
                          </div>
                          <span className="text-sm font-medium text-gray-800">
                            {comment.author}
                          </span>
                          <span className="text-xs text-gray-500">
                            {formatTimestamp(comment.createdAt)}
                          </span>
                          {comment.resolved && (
                            <span className="px-1.5 py-0.5 bg-green-100 text-green-700 text-xs rounded font-medium">
                              已解决
                            </span>
                          )}
                        </div>

                        <div className="ml-8">
                          <div className="text-xs text-gray-500 mb-1">
                            {comment.targetType === 'node' ? '📦 节点' : '🔗 连线'}：
                            {getTargetLabel(comment)}
                          </div>
                          <p className="text-sm text-gray-700">{comment.content}</p>
                        </div>

                        {hasReplies && (
                          <div className="ml-8 mt-2">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleExpand(comment.id);
                              }}
                              className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800"
                            >
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                              {comment.replies.length} 条回复
                            </button>

                            {isExpanded && (
                              <div className="mt-2 space-y-2">
                                {comment.replies.map(reply => (
                                  <div
                                    key={reply.id}
                                    className="pl-3 border-l-2 border-gray-200"
                                  >
                                    <div className="flex items-center gap-2 mb-1">
                                      <div className="w-5 h-5 rounded-full bg-gray-400 flex items-center justify-center">
                                        <User className="w-2.5 h-2.5 text-white" />
                                      </div>
                                      <span className="text-xs font-medium text-gray-700">
                                        {reply.author}
                                      </span>
                                      <span className="text-xs text-gray-400">
                                        {formatTimestamp(reply.createdAt)}
                                      </span>
                                    </div>
                                    <p className="text-xs text-gray-600 ml-7">
                                      {reply.content}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 mt-2 ml-8">
                      {!comment.resolved && (
                        <>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              if (replyingTo === comment.id) {
                                setReplyingTo(null);
                                setReplyText('');
                              } else {
                                setReplyingTo(comment.id);
                              }
                            }}
                            className="text-xs text-blue-600 hover:text-blue-800 px-2 py-1 rounded hover:bg-blue-50"
                          >
                            回复
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              resolveComment(comment.id, true);
                            }}
                            className="text-xs text-green-600 hover:text-green-800 px-2 py-1 rounded hover:bg-green-50"
                          >
                            解决
                          </button>
                        </>
                      )}
                      {comment.resolved && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            resolveComment(comment.id, false);
                          }}
                          className="text-xs text-orange-600 hover:text-orange-800 px-2 py-1 rounded hover:bg-orange-50"
                        >
                          重新打开
                        </button>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (confirm('确定要删除这条评论吗？')) {
                            deleteComment(comment.id);
                          }
                        }}
                        className="text-xs text-red-600 hover:text-red-800 px-2 py-1 rounded hover:bg-red-50"
                      >
                        删除
                      </button>
                    </div>

                    {replyingTo === comment.id && (
                      <div className="mt-2 ml-8 flex items-center gap-2">
                        <input
                          type="text"
                          value={replyText}
                          onChange={(e) => setReplyText(e.target.value)}
                          placeholder="输入回复..."
                          className="flex-1 px-3 py-1.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-200 focus:border-blue-400"
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              handleSendReply(comment.id);
                            }
                            if (e.key === 'Escape') {
                              setReplyingTo(null);
                              setReplyText('');
                            }
                          }}
                          autoFocus
                        />
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSendReply(comment.id);
                          }}
                          disabled={!replyText.trim()}
                          className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Send className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        )}
      </div>
    </div>
  );
};
