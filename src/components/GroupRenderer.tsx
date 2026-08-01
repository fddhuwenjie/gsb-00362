import React from 'react';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
import { NodeGroup } from '@/types';
import { COLLAPSED_GROUP_HEIGHT } from '@/utils/routing';
import { useFlowStore } from '@/store/useFlowStore';

interface GroupRendererProps {
  group: NodeGroup;
  isSelected: boolean;
  zoom: number;
  interactive?: boolean;
  diffType?: 'added' | 'removed' | 'modified' | 'moved' | null;
}

export const GroupRenderer: React.FC<GroupRendererProps> = ({ group, isSelected, zoom, interactive = true, diffType = null }) => {
  const {
    selectGroup,
    toggleGroupCollapse,
    startDrag,
    updateGroup,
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

  const headerHeight = 28 / zoom;
  const collapsedHeight = COLLAPSED_GROUP_HEIGHT;
  const fontSize = 12 / zoom;
  const iconSize = 14 / zoom;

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
          rx={6 / zoom}
          fill={`${group.color}20`}
          stroke={group.color}
          strokeWidth={isSelected ? 3 / zoom : 2 / zoom}
          strokeDasharray={isSelected ? 'none' : '8,4'}
          className="transition-colors duration-150"
          style={{
            filter: isSelected ? `drop-shadow(0 4px 6px ${group.color}40)` : 'none',
            pointerEvents: 'auto',
          }}
          onClick={interactive ? handleHeaderClick : undefined}
          onMouseDown={interactive ? handleMouseDown : undefined}
        />

        <g transform={`translate(${group.x + 8 / zoom}, ${group.y + headerHeight / 2})`}>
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
          x={group.x + 28 / zoom}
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
          <g transform={`translate(${group.x + group.width - 24 / zoom}, ${group.y + 4 / zoom})`}>
            <rect
              x={0}
              y={0}
              width={20 / zoom}
              height={20 / zoom}
              rx={4 / zoom}
              fill="#ffffff"
              stroke="#e5e7eb"
              strokeWidth={1 / zoom}
              style={{ cursor: 'pointer', pointerEvents: 'auto' }}
              onClick={handleDelete}
            />
            <X
              x={3 / zoom}
              y={3 / zoom}
              width={14 / zoom}
              height={14 / zoom}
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
        rx={8 / zoom}
        fill={`${group.color}10`}
        stroke={group.color}
        strokeWidth={isSelected ? 3 / zoom : 2 / zoom}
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
        rx={[8 / zoom, 8 / zoom, 0, 0] as any}
        fill={`${group.color}30`}
        stroke="none"
        style={{ pointerEvents: 'none' }}
      />

      <g transform={`translate(${group.x + 8 / zoom}, ${group.y + headerHeight / 2})`}>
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
        x={group.x + 28 / zoom}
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
        <g transform={`translate(${group.x + group.width - 24 / zoom}, ${group.y + 4 / zoom})`}>
          <rect
            x={0}
            y={0}
            width={20 / zoom}
            height={20 / zoom}
            rx={4 / zoom}
            fill="#ffffff"
            stroke="#e5e7eb"
            strokeWidth={1 / zoom}
            style={{ cursor: 'pointer', pointerEvents: 'auto' }}
            onClick={handleDelete}
          />
          <X
            x={3 / zoom}
            y={3 / zoom}
            width={14 / zoom}
            height={14 / zoom}
            color="#6b7280"
          />
        </g>
      )}
    </g>
  );
};
