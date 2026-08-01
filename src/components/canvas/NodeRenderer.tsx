import React, { useState, useRef, useEffect } from 'react';
import { MessageCircle } from 'lucide-react';
import { FlowNode, ANCHOR_POSITIONS } from '@/types';
import { getNodeShapePath, getAnchorPoint } from '@/utils/geometry';
import { useFlowStore } from '@/store/useFlowStore';

interface NodeRendererProps {
  node: FlowNode;
  isSelected: boolean;
  zoom: number;
  interactive?: boolean;
  isInDiff?: boolean;
  diffType?: 'added' | 'removed' | 'modified' | 'moved' | null;
}

export const NodeRenderer: React.FC<NodeRendererProps> = ({ node, isSelected, zoom, interactive = true, isInDiff = false, diffType = null }) => {
  const { updateNode, setEditingNode, canvas, selectNode, startDrag, setRightClick, diagram } = useFlowStore();
  const [isEditing, setIsEditing] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const nodeComments = diagram.comments.filter(c => c.targetType === 'node' && c.targetId === node.id && !c.resolved);
  const hasComments = nodeComments.length > 0;
  const group = node.groupId ? diagram.groups.find(g => g.id === node.groupId) : null;

  useEffect(() => {
    if (canvas.editingNodeId === node.id && !isEditing) {
      setIsEditing(true);
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 50);
    }
  }, [canvas.editingNodeId, node.id, isEditing]);

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    updateNode(node.id, { text: e.target.value });
  };

  const handleBlur = () => {
    setIsEditing(false);
    if (canvas.editingNodeId === node.id) {
      setEditingNode(null);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleBlur();
    }
    if (e.key === 'Escape') {
      handleBlur();
    }
  };

  const shapePath = getNodeShapePath(node);
  const centerX = node.x + node.width / 2;
  const centerY = node.y + node.height / 2;

  const anchorSize = 8 / zoom;
  const anchorStrokeWidth = 2 / zoom;

  let strokeColor = isSelected ? '#3b82f6' : node.borderColor;
  let strokeWidth = isSelected ? node.borderWidth + 2 : node.borderWidth;
  let filter = isSelected ? 'drop-shadow(0 4px 6px rgba(59, 130, 246, 0.3))' : 'none';

  if (diffType === 'added') {
    strokeColor = '#10b981';
    filter = 'drop-shadow(0 0 8px rgba(16, 185, 129, 0.6))';
  } else if (diffType === 'removed') {
    strokeColor = '#ef4444';
    filter = 'drop-shadow(0 0 8px rgba(239, 68, 68, 0.6))';
  } else if (diffType === 'modified') {
    strokeColor = '#f59e0b';
    filter = 'drop-shadow(0 0 8px rgba(245, 158, 11, 0.6))';
  } else if (diffType === 'moved') {
    strokeColor = '#8b5cf6';
    filter = 'drop-shadow(0 0 8px rgba(139, 92, 246, 0.6))';
  }

  const handleContextMenu = (e: React.MouseEvent) => {
    if (!interactive) return;
    e.preventDefault();
    e.stopPropagation();
    setRightClick({ x: e.clientX, y: e.clientY, targetType: 'node', targetId: node.id });
  };

  return (
    <g className="flow-node" data-node-id={node.id}>
      {group && (
        <path
          d={shapePath}
          fill="none"
          stroke={group.color}
          strokeWidth={4 / zoom}
          strokeDasharray="4 4"
          opacity={0.3}
          style={{ pointerEvents: 'none' }}
        />
      )}

      <path
        d={shapePath}
        fill={node.bgColor}
        stroke={strokeColor}
        strokeWidth={strokeWidth}
        className="transition-colors duration-150"
        style={{
          filter,
          cursor: interactive ? 'move' : 'default',
          pointerEvents: 'auto',
        }}
        onClick={interactive ? (e) => {
          e.stopPropagation();
          selectNode(node.id, e.shiftKey);
        } : undefined}
        onMouseDown={interactive ? (e) => {
          if (e.button === 0 && !isEditing) {
            e.stopPropagation();
            startDrag('node', e.clientX, e.clientY, node.id);
          }
        } : undefined}
        onDoubleClick={interactive ? (e) => {
          e.stopPropagation();
          setIsEditing(true);
          setEditingNode(node.id);
        } : undefined}
        onContextMenu={interactive ? handleContextMenu : undefined}
      />

      {isEditing ? (
        <foreignObject
          x={node.x + 5}
          y={node.y + 5}
          width={node.width - 10}
          height={node.height - 10}
        >
          <textarea
            ref={inputRef}
            value={node.text}
            onChange={handleTextChange}
            onBlur={handleBlur}
            onKeyDown={handleKeyDown}
            className="w-full h-full bg-transparent text-center resize-none outline-none border-none"
            style={{
              fontSize: node.fontSize,
              lineHeight: 1.4,
              fontFamily: 'inherit',
              color: '#1e293b',
            }}
          />
        </foreignObject>
      ) : (
        <text
          x={centerX}
          y={centerY}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={node.fontSize}
          fill="#1e293b"
          style={{
            pointerEvents: 'none',
            userSelect: 'none',
            whiteSpace: 'pre-wrap',
          }}
        >
          {node.text.split('\n').map((line, i) => (
            <tspan key={i} x={centerX} dy={i === 0 ? 0 : node.fontSize * 1.4}>
              {line}
            </tspan>
          ))}
        </text>
      )}

      {interactive && isSelected && !isEditing && (
        <g className="anchors">
          {ANCHOR_POSITIONS.map((anchor) => {
            const point = getAnchorPoint(node, anchor);
            return (
              <circle
                key={anchor}
                cx={point.x}
                cy={point.y}
                r={anchorSize}
                fill="#ffffff"
                stroke="#3b82f6"
                strokeWidth={anchorStrokeWidth}
                className="cursor-crosshair hover:fill-blue-100 transition-colors"
                style={{ pointerEvents: 'auto' }}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  startDrag('anchor', e.clientX, e.clientY, node.id, anchor);
                }}
              />
            );
          })}
        </g>
      )}

      {interactive && hasComments && (
        <g
          transform={`translate(${node.x + node.width - 10}, ${node.y - 5})`}
          style={{ cursor: 'pointer', pointerEvents: 'auto' }}
          onContextMenu={handleContextMenu}
        >
          <circle
            r={14 / zoom}
            fill="#3b82f6"
            stroke="#ffffff"
            strokeWidth={2 / zoom}
          />
          <MessageCircle
            x={-7 / zoom}
            y={-7 / zoom}
            width={14 / zoom}
            height={14 / zoom}
            color="#ffffff"
            fill="currentColor"
          />
          {nodeComments.length > 1 && (
            <text
              x={0}
              y={5 / zoom}
              textAnchor="middle"
              fontSize={10 / zoom}
              fill="#ffffff"
              fontWeight="bold"
              style={{ pointerEvents: 'none' }}
            >
              {nodeComments.length}
            </text>
          )}
        </g>
      )}
    </g>
  );
};
