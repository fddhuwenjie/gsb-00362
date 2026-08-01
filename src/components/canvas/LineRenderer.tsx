import React, { useState } from 'react';
import { X, Lock } from 'lucide-react';
import { FlowLine, FlowNode, NodeGroup } from '@/types';
import { getLinePath } from '@/utils/geometry';
import { useFlowStore } from '@/store/useFlowStore';
import type { Point } from '@/utils/routing';

interface LineRendererProps {
  line: FlowLine;
  nodes: FlowNode[];
  groups: NodeGroup[];
  proxyMap?: Map<string, Point>;
  isSelected: boolean;
  zoom: number;
  interactive?: boolean;
}

function ArrowMarker({ id, type, color }: { id: string; type: 'solid' | 'hollow'; color: string }) {
  if (type === 'solid') {
    return (
      <marker
        id={id}
        viewBox="0 0 10 10"
        refX="9"
        refY="5"
        markerWidth="6"
        markerHeight="6"
        orient="auto-start-reverse"
      >
        <path d="M 0 0 L 10 5 L 0 10 z" fill={color} />
      </marker>
    );
  }

  return (
    <marker
      id={id}
      viewBox="0 0 10 10"
      refX="9"
      refY="5"
      markerWidth="6"
      markerHeight="6"
      orient="auto-start-reverse"
      fill="none"
    >
      <path d="M 0 0 L 10 5 L 0 10 z" fill="#ffffff" stroke={color} strokeWidth="2" />
    </marker>
  );
}

export const LineRenderer: React.FC<LineRendererProps> = ({ line, nodes, groups, proxyMap, isSelected, zoom, interactive = true }) => {
  const { selectLine, updateLine, startDrag, addWaypoint, removeWaypoint } = useFlowStore();
  const [isEditingLabel, setIsEditingLabel] = useState(false);
  const [labelText, setLabelText] = useState(line.label);

  const { path, labelPosition, hidden, conflicts } = getLinePath(line, nodes, groups, proxyMap);

  if (hidden || !path) {
    return null;
  }

  const hasConflict = conflicts > 0 || (line.conflicts && line.conflicts.length > 0);
  const lineColor = hasConflict ? '#ef4444' : line.color;

  const markerEndId = line.arrowEnd !== 'none' ? `arrow-end-${line.id}` : '';
  const markerStartId = line.arrowStart !== 'none' ? `arrow-start-${line.id}` : '';

  const handleLabelClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsEditingLabel(true);
  };

  const handleLabelBlur = () => {
    updateLine(line.id, { label: labelText });
    setIsEditingLabel(false);
  };

  const handleLabelKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleLabelBlur();
    }
    if (e.key === 'Escape') {
      setLabelText(line.label);
      setIsEditingLabel(false);
    }
  };

  const handleLineDoubleClick = (e: React.MouseEvent) => {
    if (!interactive || line.type !== 'polyline') return;
    e.stopPropagation();
    const svg = (e.target as SVGPathElement).ownerSVGElement;
    const svgPoint = svg?.createSVGPoint();
    if (svgPoint && svg) {
      svgPoint.x = e.clientX;
      svgPoint.y = e.clientY;
      const ctm = svg.getScreenCTM();
      if (ctm) {
        const point = svgPoint.matrixTransform(ctm.inverse());
        addWaypoint(line.id, { x: point.x, y: point.y });
      }
    }
  };

  const handleWaypointMouseDown = (index: number, e: React.MouseEvent) => {
    if (!interactive) return;
    e.stopPropagation();
    startDrag('waypoint', e.clientX, e.clientY, undefined, undefined, undefined, line.id, index);
  };

  const handleRemoveWaypoint = (index: number, e: React.MouseEvent) => {
    e.stopPropagation();
    removeWaypoint(line.id, index);
  };

  const waypointSize = 8 / zoom;
  const buttonSize = 14 / zoom;

  return (
    <g className="flow-line" data-line-id={line.id}>
      <defs>
        {line.arrowEnd !== 'none' && (
          <ArrowMarker id={markerEndId} type={line.arrowEnd} color={line.color} />
        )}
        {line.arrowStart !== 'none' && (
          <ArrowMarker id={markerStartId} type={line.arrowStart} color={line.color} />
        )}
      </defs>

      <path
        d={path}
        fill="none"
        stroke="transparent"
        strokeWidth={20 / zoom}
        style={{ cursor: interactive ? 'pointer' : 'default' }}
        onClick={interactive ? (e) => {
          e.stopPropagation();
          selectLine(line.id, e.shiftKey);
        } : undefined}
        onDoubleClick={interactive ? handleLineDoubleClick : undefined}
      />

      <path
        d={path}
        fill="none"
        stroke={isSelected ? '#3b82f6' : lineColor}
        strokeWidth={isSelected ? line.width + 1 : line.width}
        strokeDasharray={hasConflict ? '6,3' : undefined}
        markerEnd={markerEndId ? `url(#${markerEndId})` : ''}
        markerStart={markerStartId ? `url(#${markerStartId})` : ''}
        className="transition-colors duration-150"
        style={{ pointerEvents: 'none' }}
        onDoubleClick={interactive ? handleLineDoubleClick : undefined}
      />

      {interactive && isSelected && line.type === 'polyline' && line.waypoints && line.waypoints.map((wp, index) => {
        const wpColor = wp.conflict ? '#ef4444' : wp.fixed ? '#f59e0b' : '#3b82f6';
        return (
        <g key={index} transform={`translate(${wp.x}, ${wp.y})`}>
          <rect
            x={-waypointSize}
            y={-waypointSize}
            width={waypointSize * 2}
            height={waypointSize * 2}
            fill={wp.conflict ? '#fee2e2' : '#ffffff'}
            stroke={wpColor}
            strokeWidth={2 / zoom}
            rx={2 / zoom}
            style={{ cursor: 'move', pointerEvents: 'auto' }}
            onMouseDown={(e) => handleWaypointMouseDown(index, e)}
          />
          {wp.fixed && (
            <Lock
              x={-waypointSize / 2}
              y={-waypointSize / 2}
              width={waypointSize}
              height={waypointSize}
              color={wpColor}
            />
          )}
          <rect
            x={buttonSize / 2}
            y={-buttonSize}
            width={buttonSize}
            height={buttonSize}
            fill="#ef4444"
            rx={2 / zoom}
            style={{ cursor: 'pointer', pointerEvents: 'auto' }}
            onClick={(e) => handleRemoveWaypoint(index, e)}
          />
          <X
            x={buttonSize / 2 + 2 / zoom}
            y={-buttonSize + 2 / zoom}
            width={buttonSize - 4 / zoom}
            height={buttonSize - 4 / zoom}
            color="#ffffff"
          />
        </g>
        );
      })}

      {line.label && (
        <g className="line-label">
          <rect
            x={labelPosition.x - 30 / zoom}
            y={labelPosition.y - 12 / zoom}
            width={60 / zoom}
            height={24 / zoom}
            rx={4 / zoom}
            fill="#ffffff"
            stroke={isSelected ? '#3b82f6' : '#e2e8f0'}
            strokeWidth={1 / zoom}
            style={{ cursor: interactive ? 'pointer' : 'default' }}
            onClick={interactive ? handleLabelClick : undefined}
          />
          {interactive && isEditingLabel ? (
            <foreignObject
              x={labelPosition.x - 28 / zoom}
              y={labelPosition.y - 10 / zoom}
              width={56 / zoom}
              height={20 / zoom}
            >
              <input
                type="text"
                value={labelText}
                onChange={(e) => setLabelText(e.target.value)}
                onBlur={handleLabelBlur}
                onKeyDown={handleLabelKeyDown}
                autoFocus
                className="w-full h-full text-center text-xs bg-transparent border-none outline-none"
                style={{ fontSize: 12 / zoom }}
              />
            </foreignObject>
          ) : (
            <text
              x={labelPosition.x}
              y={labelPosition.y}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize={12 / zoom}
              fill="#475569"
              style={{ pointerEvents: 'none', userSelect: 'none' }}
            >
              {line.label}
            </text>
          )}
        </g>
      )}
    </g>
  );
};
