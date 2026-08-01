import React, { useState } from 'react';
import { X } from 'lucide-react';
import { FlowLine, FlowNode } from '@/types';
import { getLinePath } from '@/utils/geometry';
import { useFlowStore } from '@/store/useFlowStore';

interface LineRendererProps {
  line: FlowLine;
  nodes: FlowNode[];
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

export const LineRenderer: React.FC<LineRendererProps> = ({ line, nodes, isSelected, zoom, interactive = true }) => {
  const { selectLine, updateLine, startDrag, addWaypoint, removeWaypoint } = useFlowStore();
  const [isEditingLabel, setIsEditingLabel] = useState(false);
  const [labelText, setLabelText] = useState(line.label);

  const { path, labelPosition } = getLinePath(line, nodes);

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
    const svgPoint = (e.target as SVGPathElement).ownerSVGElement?.createSVGPoint();
    if (svgPoint) {
      svgPoint.x = e.clientX;
      svgPoint.y = e.clientY;
      const ctm = (e.target as SVGPathElement).ownerSVGElement?.getScreenCTM();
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
        stroke={isSelected ? '#3b82f6' : line.color}
        strokeWidth={isSelected ? line.width + 1 : line.width}
        markerEnd={markerEndId ? `url(#${markerEndId})` : ''}
        markerStart={markerStartId ? `url(#${markerStartId})` : ''}
        className="transition-colors duration-150"
        style={{ pointerEvents: 'none' }}
        onDoubleClick={interactive ? handleLineDoubleClick : undefined}
      />

      {interactive && isSelected && line.type === 'polyline' && line.waypoints && line.waypoints.map((wp, index) => (
        <g key={index} transform={`translate(${wp.x}, ${wp.y})`}>
          <rect
            x={-waypointSize}
            y={-waypointSize}
            width={waypointSize * 2}
            height={waypointSize * 2}
            fill="#ffffff"
            stroke="#3b82f6"
            strokeWidth={2 / zoom}
            rx={2 / zoom}
            style={{ cursor: 'move', pointerEvents: 'auto' }}
            onMouseDown={(e) => handleWaypointMouseDown(index, e)}
          />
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
      ))}

      {/* 固定折点冲突标记：折点进入障碍区时红色告警 */}
      {line.conflicts && line.conflicts.map((conflict, index) => (
        <g
          key={`conflict-${index}`}
          transform={`translate(${conflict.x}, ${conflict.y})`}
          style={{ pointerEvents: 'none' }}
        >
          <circle
            r={8 / zoom}
            fill="#ef4444"
            stroke="#ffffff"
            strokeWidth={1.5 / zoom}
          />
          <text
            y={4 / zoom}
            textAnchor="middle"
            fontSize={11 / zoom}
            fontWeight={700}
            fill="#ffffff"
          >
            !
          </text>
        </g>
      ))}

      {line.routeFallback && (
        <g style={{ pointerEvents: 'none' }}>
          <path
            d={path}
            fill="none"
            stroke="#f59e0b"
            strokeWidth={1 / zoom}
            strokeDasharray={`${4 / zoom},${4 / zoom}`}
            opacity={0.8}
          />
        </g>
      )}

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
