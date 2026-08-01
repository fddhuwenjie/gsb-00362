import React, { useMemo } from 'react';
import { useFlowStore } from '@/store/useFlowStore';
import { useCanvas } from '@/hooks/useCanvas';
import { useKeyboard } from '@/hooks/useKeyboard';
import { GridBackground } from './GridBackground';
import { NodeRenderer } from './NodeRenderer';
import { LineRenderer } from './LineRenderer';
import { AlignmentGuides } from './AlignmentGuides';
import { GroupRenderer } from '../GroupRenderer';
import { CommentBubble } from '../CommentBubble';
import { ContextMenu } from '../ContextMenu';
import { getTempLinePath, getSelectionBox } from '@/utils/geometry';
import { buildProxyMap } from '@/utils/routing';

interface CanvasProps {
  interactive?: boolean;
}

export const Canvas: React.FC<CanvasProps> = ({ interactive = true }) => {
  const {
    diagram,
    canvas,
    tempLine,
    selectionBox,
    alignmentGuides,
    addNode,
    diffResults,
  } = useFlowStore();

  const previewVersionId = canvas.previewVersionId;
  const versions = diagram.versions;

  const activeNodes = previewVersionId && versions.length > 0
    ? versions.find(v => v.id === previewVersionId)?.nodes || diagram.nodes
    : diagram.nodes;
  const activeLines = previewVersionId && versions.length > 0
    ? versions.find(v => v.id === previewVersionId)?.lines || diagram.lines
    : diagram.lines;
  const activeGroups = previewVersionId && versions.length > 0
    ? versions.find(v => v.id === previewVersionId)?.groups || diagram.groups
    : diagram.groups;

  const proxyMap = useMemo(
    () => buildProxyMap(activeLines, activeNodes, activeGroups),
    [activeLines, activeNodes, activeGroups]
  );

  const getDiffType = (type: 'node' | 'line' | 'group', id: string): 'added' | 'removed' | 'modified' | 'moved' | null => {
    const diff = diffResults.find(d => d.type === type && d.id === id);
    return diff?.diffType || null;
  };

  const canvasHook = useCanvas();
  const {
    svgRef,
    handleMouseDown,
    handleMouseMove,
    handleMouseUp,
    handleWheel,
    handleContextMenu,
    handleMiddleMouseDown,
    getSvgPoint,
  } = canvasHook;

  if (interactive) {
    useKeyboard();
  }

  const handleDoubleClick = (e: React.MouseEvent) => {
    if (!interactive) return;
    if (e.detail === 2) {
      const svgPoint = getSvgPoint(e.clientX, e.clientY);
      const clickedOnNode = diagram.nodes.some(
        (node) =>
          svgPoint.x >= node.x &&
          svgPoint.x <= node.x + node.width &&
          svgPoint.y >= node.y &&
          svgPoint.y <= node.y + node.height
      );

      if (!clickedOnNode && diagram.mode === 'flowchart') {
        addNode('rectangle', svgPoint.x - 70, svgPoint.y - 30);
      }
    }
  };

  const bounds = useMemo(() => {
    if (diagram.nodes.length === 0) {
      return { minX: 0, minY: 0, maxX: 800, maxY: 600 };
    }

    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;

    diagram.nodes.forEach((node) => {
      minX = Math.min(minX, node.x);
      minY = Math.min(minY, node.y);
      maxX = Math.max(maxX, node.x + node.width);
      maxY = Math.max(maxY, node.y + node.height);
    });

    return { minX, minY, maxX, maxY };
  }, [diagram.nodes]);

  const tempLinePath = tempLine
    ? getTempLinePath(
        (() => {
          const fromNode = diagram.nodes.find((n) => n.id === tempLine.fromNodeId);
          if (!fromNode) return { x: 0, y: 0 };
          const centerX = fromNode.x + fromNode.width / 2;
          const centerY = fromNode.y + fromNode.height / 2;
          switch (tempLine.fromAnchor) {
            case 'top':
              return { x: centerX, y: fromNode.y };
            case 'right':
              return { x: fromNode.x + fromNode.width, y: centerY };
            case 'bottom':
              return { x: centerX, y: fromNode.y + fromNode.height };
            case 'left':
              return { x: fromNode.x, y: centerY };
          }
        })().x,
        (() => {
          const fromNode = diagram.nodes.find((n) => n.id === tempLine.fromNodeId);
          if (!fromNode) return { x: 0, y: 0 };
          const centerX = fromNode.x + fromNode.width / 2;
          const centerY = fromNode.y + fromNode.height / 2;
          switch (tempLine.fromAnchor) {
            case 'top':
              return { x: centerX, y: fromNode.y };
            case 'right':
              return { x: fromNode.x + fromNode.width, y: centerY };
            case 'bottom':
              return { x: centerX, y: fromNode.y + fromNode.height };
            case 'left':
              return { x: fromNode.x, y: centerY };
          }
        })().y,
        tempLine.toX,
        tempLine.toY,
        'polyline',
        tempLine.fromAnchor
      )
    : '';

  return (
    <div
      id="canvas-container"
      className="relative w-full h-full overflow-hidden bg-slate-50"
      style={{ cursor: tempLine ? 'crosshair' : 'default' }}
    >
      <svg
        ref={svgRef}
        className="w-full h-full"
        onMouseDown={(e) => {
          if (!interactive) return;
          if (e.button === 1) {
            handleMiddleMouseDown(e);
          } else {
            handleMouseDown(e);
            handleDoubleClick(e);
          }
        }}
        onMouseMove={(e) => interactive && handleMouseMove(e)}
        onMouseUp={(e) => interactive && handleMouseUp(e)}
        onMouseLeave={(e) => interactive && handleMouseUp(e)}
        onWheel={(e) => interactive && handleWheel(e)}
        onContextMenu={(e) => interactive && handleContextMenu(e)}
        style={{
          cursor: interactive ? (tempLine ? 'crosshair' : 'default') : 'default',
        }}
      >
        <defs>
          <GridBackground showGrid={canvas.showGrid} zoom={canvas.zoom} />
        </defs>

        {canvas.showGrid && (
          <rect
            x="-10000"
            y="-10000"
            width="20000"
            height="20000"
            fill="url(#grid)"
          />
        )}

        <g
          style={{
            transform: `translate(${canvas.panX}px, ${canvas.panY}px) scale(${canvas.zoom})`,
            transformOrigin: '0 0',
          }}
        >
          <g className="groups-layer">
            {activeGroups.map((group) => (
              <GroupRenderer
                key={group.id}
                group={group}
                isSelected={interactive && !previewVersionId && canvas.selectedGroupIds.includes(group.id)}
                zoom={canvas.zoom}
                interactive={interactive && !previewVersionId}
                diffType={getDiffType('group', group.id)}
              />
            ))}
          </g>

          <g className="lines-layer">
            {activeLines.map((line) => (
              <LineRenderer
                key={line.id}
                line={line}
                nodes={activeNodes}
                groups={activeGroups}
                proxyMap={proxyMap}
                isSelected={interactive && !previewVersionId && canvas.selectedLineIds.includes(line.id)}
                zoom={canvas.zoom}
                interactive={interactive && !previewVersionId}
              />
            ))}
          </g>

          <g className="nodes-layer">
            {activeNodes
              .filter(node => {
                const group = node.groupId ? activeGroups.find(g => g.id === node.groupId) : null;
                return !group || !group.isCollapsed;
              })
              .map((node) => (
                <NodeRenderer
                  key={node.id}
                  node={node}
                  isSelected={interactive && !previewVersionId && canvas.selectedNodeIds.includes(node.id)}
                  zoom={canvas.zoom}
                  interactive={interactive && !previewVersionId}
                  isInDiff={diffResults.length > 0}
                  diffType={getDiffType('node', node.id)}
                />
              ))}
          </g>

          {interactive && !previewVersionId && tempLine && (
            <path
              d={tempLinePath}
              fill="none"
              stroke="#3b82f6"
              strokeWidth="2"
              strokeDasharray="8,4"
              opacity="0.8"
            />
          )}

          {interactive && !previewVersionId && selectionBox && (
            <rect
              x={getSelectionBox(
                selectionBox.startX,
                selectionBox.startY,
                selectionBox.endX,
                selectionBox.endY
              ).x}
              y={getSelectionBox(
                selectionBox.startX,
                selectionBox.startY,
                selectionBox.endX,
                selectionBox.endY
              ).y}
              width={getSelectionBox(
                selectionBox.startX,
                selectionBox.startY,
                selectionBox.endX,
                selectionBox.endY
              ).width}
              height={getSelectionBox(
                selectionBox.startX,
                selectionBox.startY,
                selectionBox.endX,
                selectionBox.endY
              ).height}
              fill="rgba(59, 130, 246, 0.1)"
              stroke="#3b82f6"
              strokeWidth="1"
              strokeDasharray="4,4"
            />
          )}

          {interactive && !previewVersionId && (
            <AlignmentGuides
              vertical={alignmentGuides.vertical}
              horizontal={alignmentGuides.horizontal}
              minX={bounds.minX}
              minY={bounds.minY}
              maxX={bounds.maxX}
              maxY={bounds.maxY}
            />
          )}

          <g className="comments-layer">
            {interactive && !previewVersionId && diagram.comments
              .filter(c => !c.resolved)
              .map((comment) => (
                <CommentBubble
                  key={comment.id}
                  comment={comment}
                  zoom={canvas.zoom}
                />
              ))}
          </g>
        </g>
      </svg>

      {interactive && canvas.rightClickPosition && !previewVersionId && (
        <ContextMenu />
      )}

      {previewVersionId && (
        <div className="absolute top-4 left-1/2 transform -translate-x-1/2 bg-amber-100 border border-amber-300 text-amber-800 px-4 py-2 rounded-lg shadow-md z-50">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 bg-amber-500 rounded-full animate-pulse" />
            <span className="font-medium">
              正在预览版本: {versions.find(v => v.id === previewVersionId)?.description || previewVersionId}
            </span>
            <span className="text-sm text-amber-600">(只读模式)</span>
          </div>
        </div>
      )}
    </div>
  );
};
