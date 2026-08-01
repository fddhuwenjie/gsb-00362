import React from 'react';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
import { NodeGroup } from '@/types';
import { useFlowStore } from '@/store/useFlowStore';
import { COLLAPSED_GROUP_HEIGHT } from '@/utils/routing';

interface GroupRendererProps {
  group: NodeGroup;
  isSelected: boolean;
  zoom: number;
  interactive?: boolean;
  diffType?: 'added' | 'removed' | 'modified' | 'moved' | null;
}

export const GroupRenderer: React.FC<GroupRendererProps> = ({ group, isSelected, interactive = true }) => {
  const {
    selectGroup,
    toggleGroupCollapse,
    startDrag,
    deleteGroup,
  } = useFlowStore();

  const handleHeaderClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    selectGroup(group.id, e.shiftKey);
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (!interactive) return;
    if (e.button === 0) {
      e.stopPropagation();
      selectGroup(group.id, e.shiftKey);
      startDrag('group', e.clientX, e.clientY, undefined, undefined, group.id);
    }
  };

  const handleToggleCollapse = (e: React.MouseEvent) => {
    e.stopPropagation();
    toggleGroupCollapse(group.id);
  };

  const handleDelete = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirm('确定要解散此分组吗？')) {
      deleteGroup(group.id);
    }
  };

  const headerHeight = 28;
  const fontSize = 12;
  const iconSize = 14;
  const collapsedHeight = COLLAPSED_GROUP_HEIGHT;

  if (group.isCollapsed) {
    return (
      <g
        className="node-group"
        data-group-id={group.id}
        style={{ cursor: interactive ? 'move' : 'default' }}
      >
        <rect
          x={group.x}
          y={group.y}
          width={group.width}
          height={collapsedHeight}
          rx={6}
          fill={`${group.color}20`}
          stroke={group.color}
          strokeWidth={isSelected ? 3 : 2}
          strokeDasharray={isSelected ? 'none' : '8,4'}
          className="transition-colors duration-150"
          style={{
            filter: isSelected ? `drop-shadow(0 4px 6px ${group.color}40)` : 'none',
            pointerEvents: 'auto',
          }}
          onClick={interactive ? handleHeaderClick : undefined}
          onMouseDown={interactive ? handleMouseDown : undefined}
        />

        <g transform={`translate(${group.x + 8}, ${group.y + headerHeight / 2})`}>
          <g
            onClick={interactive ? handleToggleCollapse : undefined}
            style={{ cursor: 'pointer', pointerEvents: 'auto' }}
          >
            {group.isCollapsed ? (
              <ChevronRight
                x={-iconSize / 2}
                y={-iconSize / 2}
                width={iconSize}
                height={iconSize}
                color={group.color}
              />
            ) : (
              <ChevronDown
                x={-iconSize / 2}
                y={-iconSize / 2}
                width={iconSize}
                height={iconSize}
                color={group.color}
              />
            )}
          </g>
        </g>

        <text
          x={group.x + 28}
          y={group.y + headerHeight / 2 + fontSize / 3}
          fontSize={fontSize}
          fill="#374151"
          fontWeight={500}
          style={{ pointerEvents: 'none', userSelect: 'none' }}
        >
          {group.name}
          <tspan fill="#9ca3af" fontSize={fontSize * 0.8}>
            {' '}({group.nodeIds.length} 个节点)
          </tspan>
        </text>

        {interactive && isSelected && (
          <g transform={`translate(${group.x + group.width - 24}, ${group.y + 4})`}>
            <rect
              x={0}
              y={0}
              width={20}
              height={20}
              rx={4}
              fill="#ffffff"
              stroke="#e5e7eb"
              strokeWidth={1}
              style={{ cursor: 'pointer', pointerEvents: 'auto' }}
              onClick={handleDelete}
            />
            <X
              x={3}
              y={3}
              width={14}
              height={14}
              color="#6b7280"
            />
          </g>
        )}
      </g>
    );
  }

  return (
    <g
      className="node-group"
      data-group-id={group.id}
      style={{ cursor: interactive ? 'move' : 'default' }}
    >
      <rect
        x={group.x}
        y={group.y}
        width={group.width}
        height={group.height}
        rx={8}
        fill={`${group.color}10`}
        stroke={group.color}
        strokeWidth={isSelected ? 3 : 2}
        strokeDasharray={isSelected ? 'none' : '8,4'}
        className="transition-colors duration-150"
        style={{
          filter: isSelected ? `drop-shadow(0 4px 6px ${group.color}40)` : 'none',
          pointerEvents: 'auto',
        }}
        onClick={interactive ? handleHeaderClick : undefined}
        onMouseDown={interactive ? handleMouseDown : undefined}
      />

      <rect
        x={group.x}
        y={group.y}
        width={group.width}
        height={headerHeight}
        rx={8}
        fill={`${group.color}30`}
        stroke="none"
        style={{ pointerEvents: 'none' }}
      />

      <g transform={`translate(${group.x + 8}, ${group.y + headerHeight / 2})`}>
        <g
          onClick={interactive ? handleToggleCollapse : undefined}
          style={{ cursor: 'pointer', pointerEvents: 'auto' }}
        >
          {group.isCollapsed ? (
            <ChevronRight
              x={-iconSize / 2}
              y={-iconSize / 2}
              width={iconSize}
              height={iconSize}
              color={group.color}
            />
          ) : (
            <ChevronDown
              x={-iconSize / 2}
              y={-iconSize / 2}
              width={iconSize}
              height={iconSize}
              color={group.color}
            />
          )}
        </g>
      </g>

      <text
        x={group.x + 28}
        y={group.y + headerHeight / 2 + fontSize / 3}
        fontSize={fontSize}
        fill="#374151"
        fontWeight={500}
        style={{ pointerEvents: 'none', userSelect: 'none' }}
      >
        {group.name}
        <tspan fill="#9ca3af" fontSize={fontSize * 0.8}>
          {' '}({group.nodeIds.length} 个节点)
        </tspan>
      </text>

      {interactive && isSelected && (
        <g transform={`translate(${group.x + group.width - 24}, ${group.y + 4})`}>
          <rect
            x={0}
            y={0}
            width={20}
            height={20}
            rx={4}
            fill="#ffffff"
            stroke="#e5e7eb"
            strokeWidth={1}
            style={{ cursor: 'pointer', pointerEvents: 'auto' }}
            onClick={handleDelete}
          />
          <X
            x={3}
            y={3}
            width={14}
            height={14}
            color="#6b7280"
          />
        </g>
      )}
    </g>
  );
};
