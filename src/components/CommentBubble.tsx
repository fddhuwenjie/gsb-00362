import React, { useState } from 'react';
import { MessageSquare, Check, X, User, ChevronDown, ChevronUp, Send } from 'lucide-react';
import { useFlowStore } from '@/store/useFlowStore';
import { formatTimestamp } from '@/utils/diffUtils';
import { Comment } from '@/types';

interface CommentBubbleProps {
  comment: Comment;
  zoom: number;
}

export const CommentBubble: React.FC<CommentBubbleProps> = ({ comment, zoom }) => {
  const {
    resolveComment,
    deleteComment,
    addCommentReply,
    navigateToComment,
  } = useFlowStore();

  const [isExpanded, setIsExpanded] = useState(false);
  const [showReply, setShowReply] = useState(false);
  const [replyText, setReplyText] = useState('');

  const handleSendReply = () => {
    if (replyText.trim()) {
      addCommentReply(comment.id, replyText.trim());
      setReplyText('');
      setShowReply(false);
      setIsExpanded(true);
    }
  };

  const bubbleSize = 24 / zoom;
  const fontSize = 10 / zoom;

  if (comment.resolved && !isExpanded) {
    return (
      <g
        transform={`translate(${comment.position.x - bubbleSize / 2}, ${comment.position.y - bubbleSize / 2})`}
        className="comment-bubble"
        style={{ cursor: 'pointer' }}
        onClick={() => {
          setIsExpanded(true);
          navigateToComment(comment.id);
        }}
      >
        <circle
          r={bubbleSize / 2}
          fill="#d1fae5"
          stroke="#10b981"
          strokeWidth={2 / zoom}
        />
        <Check
          x={-bubbleSize / 4}
          y={-bubbleSize / 4}
          width={bubbleSize / 2}
          height={bubbleSize / 2}
          color="#059669"
        />
      </g>
    );
  }

  return (
    <g
      transform={`translate(${comment.position.x}, ${comment.position.y})`}
      className="comment-bubble"
      style={{ cursor: 'pointer' }}
    >
      {!isExpanded ? (
        <g
          onClick={(e) => {
            e.stopPropagation();
            setIsExpanded(true);
            navigateToComment(comment.id);
          }}
        >
          <circle
            r={bubbleSize / 2}
            fill="#3b82f6"
            stroke="#1d4ed8"
            strokeWidth={2 / zoom}
            className="hover:fill-blue-500 transition-colors"
          />
          <MessageSquare
            x={-bubbleSize / 3}
            y={-bubbleSize / 3}
            width={bubbleSize / 1.5}
            height={bubbleSize / 1.5}
            color="#ffffff"
          />
          {comment.replies.length > 0 && (
            <g transform={`translate(${bubbleSize / 3}, ${-bubbleSize / 3})`}>
              <circle
                r={bubbleSize / 3}
                fill="#ef4444"
              />
              <text
                x={0}
                y={bubbleSize / 9}
                textAnchor="middle"
                dominantBaseline="middle"
                fill="#ffffff"
                fontSize={fontSize}
                fontWeight="bold"
              >
                {comment.replies.length}
              </text>
            </g>
          )}
        </g>
      ) : (
        <foreignObject
          x={-140}
          y={-80}
          width={280}
          height={200}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="bg-white rounded-lg shadow-xl border border-gray-200 overflow-hidden">
            <div className="px-3 py-2 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-5 h-5 rounded-full bg-blue-500 flex items-center justify-center">
                  <User className="w-3 h-3 text-white" />
                </div>
                <span className="text-xs font-medium text-gray-700">{comment.author}</span>
                <span className="text-xs text-gray-400">{formatTimestamp(comment.createdAt)}</span>
              </div>
              <button
                onClick={() => setIsExpanded(false)}
                className="p-0.5 hover:bg-gray-200 rounded"
              >
                <X className="w-3.5 h-3.5 text-gray-500" />
              </button>
            </div>

            <div className="px-3 py-2 max-h-24 overflow-y-auto">
              <p className="text-sm text-gray-700">{comment.content}</p>
            </div>

            {comment.replies.length > 0 && (
              <div className="px-3 py-1 border-t border-gray-100">
                <button
                  onClick={() => setIsExpanded(!isExpanded)}
                  className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800"
                >
                  {isExpanded ? (
                    <ChevronUp className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                  {comment.replies.length} 条回复
                </button>
                {isExpanded && (
                  <div className="mt-2 space-y-2 max-h-20 overflow-y-auto">
                    {comment.replies.map(reply => (
                      <div key={reply.id} className="pl-2 border-l-2 border-gray-200">
                        <div className="flex items-center gap-1 mb-1">
                          <div className="w-4 h-4 rounded-full bg-gray-400 flex items-center justify-center">
                            <User className="w-2 h-2 text-white" />
                          </div>
                          <span className="text-xs font-medium text-gray-600">{reply.author}</span>
                          <span className="text-xs text-gray-400">{formatTimestamp(reply.createdAt)}</span>
                        </div>
                        <p className="text-xs text-gray-600 ml-5">{reply.content}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="px-3 py-2 border-t border-gray-200 flex items-center gap-1">
              {!comment.resolved ? (
                <>
                  <button
                    onClick={() => resolveComment(comment.id, true)}
                    className="flex-1 flex items-center justify-center gap-1 px-2 py-1 text-xs bg-green-50 text-green-700 rounded hover:bg-green-100"
                  >
                    <Check className="w-3 h-3" />
                    解决
                  </button>
                  <button
                    onClick={() => setShowReply(!showReply)}
                    className="flex-1 flex items-center justify-center gap-1 px-2 py-1 text-xs bg-blue-50 text-blue-700 rounded hover:bg-blue-100"
                  >
                    <MessageSquare className="w-3 h-3" />
                    回复
                  </button>
                </>
              ) : (
                <button
                  onClick={() => resolveComment(comment.id, false)}
                  className="flex-1 flex items-center justify-center gap-1 px-2 py-1 text-xs bg-orange-50 text-orange-700 rounded hover:bg-orange-100"
                >
                  <ChevronUp className="w-3 h-3" />
                  重新打开
                </button>
              )}
              <button
                onClick={() => {
                  if (confirm('确定删除这条评论？')) {
                    deleteComment(comment.id);
                  }
                }}
                className="flex-1 flex items-center justify-center gap-1 px-2 py-1 text-xs bg-red-50 text-red-700 rounded hover:bg-red-100"
              >
                <X className="w-3 h-3" />
                删除
              </button>
            </div>

            {showReply && (
              <div className="px-3 py-2 border-t border-gray-200 flex items-center gap-2">
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="输入回复..."
                  className="flex-1 px-2 py-1 text-xs border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-500"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      handleSendReply();
                    }
                    if (e.key === 'Escape') {
                      setShowReply(false);
                      setReplyText('');
                    }
                  }}
                  autoFocus
                />
                <button
                  onClick={handleSendReply}
                  disabled={!replyText.trim()}
                  className="p-1 text-blue-600 hover:bg-blue-50 rounded disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </foreignObject>
      )}
    </g>
  );
};
