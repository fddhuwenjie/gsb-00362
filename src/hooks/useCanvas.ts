import { useCallback, useRef } from 'react';
import { useFlowStore } from '@/store/useFlowStore';
import {
  isPointInNode,
  isPointNearLine,
  getSelectionBox,
  isNodeInSelectionBox,
  checkAlignment,
  getNearestAnchor,
  getAnchorPoint,
} from '@/utils/geometry';
import { ANCHOR_POSITIONS, AnchorPosition } from '@/types';

export function useCanvas() {
  const {
    diagram,
    canvas,
    isDragging,
    dragType,
    tempLine,
    selectionBox,
    alignmentGuides,
    selectNode,
    selectLine,
    clearSelection,
    startDrag,
    updateDrag,
    endDrag,
    setTempLine,
    setSelectionBox,
    setAlignmentGuides,
    addLine,
    setZoom,
    setEditingNode,
    setRightClick,
    recalculateAllLinePaths,
  } = useFlowStore();

  const svgRef = useRef<SVGSVGElement>(null);

  const getSvgPoint = useCallback(
    (clientX: number, clientY: number) => {
      if (!svgRef.current) return { x: 0, y: 0 };
      const rect = svgRef.current.getBoundingClientRect();
      return {
        x: (clientX - rect.left - canvas.panX) / canvas.zoom,
        y: (clientY - rect.top - canvas.panY) / canvas.zoom,
      };
    },
    [canvas.panX, canvas.panY, canvas.zoom]
  );

  const findNodeAtPoint = useCallback(
    (x: number, y: number) => {
      for (let i = diagram.nodes.length - 1; i >= 0; i--) {
        const node = diagram.nodes[i];
        if (isPointInNode({ x, y }, node)) {
          return node;
        }
      }
      return null;
    },
    [diagram.nodes]
  );

  const findAnchorAtPoint = useCallback(
    (x: number, y: number, threshold: number = 10) => {
      for (const node of diagram.nodes) {
        for (const anchor of ANCHOR_POSITIONS) {
          const anchorPoint = getAnchorPoint(node, anchor);
          const distance = Math.hypot(x - anchorPoint.x, y - anchorPoint.y);
          if (distance <= threshold / canvas.zoom) {
            return { node, anchor };
          }
        }
      }
      return null;
    },
    [diagram.nodes, canvas.zoom]
  );

  const findLineAtPoint = useCallback(
    (x: number, y: number) => {
      for (let i = diagram.lines.length - 1; i >= 0; i--) {
        const line = diagram.lines[i];
        if (isPointNearLine({ x, y }, line, diagram.nodes, 8 / canvas.zoom)) {
          return line;
        }
      }
      return null;
    },
    [diagram.lines, diagram.nodes, canvas.zoom]
  );

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (e.button !== 0) return;

      const svgPoint = getSvgPoint(e.clientX, e.clientY);
      const anchorInfo = findAnchorAtPoint(svgPoint.x, svgPoint.y);

      if (anchorInfo) {
        const { node, anchor } = anchorInfo;
        const anchorPoint = getAnchorPoint(node, anchor);
        startDrag('line', e.clientX, e.clientY);
        setTempLine({
          fromNodeId: node.id,
          fromAnchor: anchor,
          toX: anchorPoint.x,
          toY: anchorPoint.y,
        });
        return;
      }

      const node = findNodeAtPoint(svgPoint.x, svgPoint.y);
      if (node) {
        const isSelected = canvas.selectedNodeIds.includes(node.id);
        if (!isSelected) {
          selectNode(node.id, e.shiftKey);
        } else if (!e.shiftKey && canvas.selectedNodeIds.length === 1) {
          selectNode(node.id, false);
        }

        if (e.detail === 2) {
          setEditingNode(node.id);
          return;
        }

        const dragNodeType = canvas.selectedNodeIds.length > 1 ? 'selection' : 'node';
        startDrag(dragNodeType, e.clientX, e.clientY);
        return;
      }

      const line = findLineAtPoint(svgPoint.x, svgPoint.y);
      if (line) {
        selectLine(line.id, e.shiftKey);
        return;
      }

      clearSelection();
      startDrag('selection', e.clientX, e.clientY);
      setSelectionBox({
        startX: svgPoint.x,
        startY: svgPoint.y,
        endX: svgPoint.x,
        endY: svgPoint.y,
      });
    },
    [
      getSvgPoint,
      findAnchorAtPoint,
      findNodeAtPoint,
      findLineAtPoint,
      canvas.selectedNodeIds,
      selectNode,
      selectLine,
      clearSelection,
      startDrag,
      setTempLine,
      setSelectionBox,
      setEditingNode,
    ]
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (!isDragging) {
        const svgPoint = getSvgPoint(e.clientX, e.clientY);
        const anchorInfo = findAnchorAtPoint(svgPoint.x, svgPoint.y);
        if (anchorInfo) {
          (e.target as HTMLElement).style.cursor = 'crosshair';
        } else {
          const node = findNodeAtPoint(svgPoint.x, svgPoint.y);
          (e.target as HTMLElement).style.cursor = node ? 'move' : 'default';
        }
        return;
      }

      updateDrag(e.clientX, e.clientY);

      if (dragType === 'selection' && selectionBox) {
        const svgPoint = getSvgPoint(e.clientX, e.clientY);
        setSelectionBox({
          ...selectionBox,
          endX: svgPoint.x,
          endY: svgPoint.y,
        });

        const box = getSelectionBox(
          selectionBox.startX,
          selectionBox.startY,
          svgPoint.x,
          svgPoint.y
        );

        const selectedIds = diagram.nodes
          .filter((node) => isNodeInSelectionBox(node, box))
          .map((n) => n.id);

        useFlowStore.setState((state) => ({
          canvas: {
            ...state.canvas,
            selectedNodeIds: selectedIds,
          },
        }));
      }

      if ((dragType === 'node' || dragType === 'selection') && canvas.selectedNodeIds.length > 0) {
        const movingNodes = diagram.nodes.filter((n) =>
          canvas.selectedNodeIds.includes(n.id)
        );
        const guides = checkAlignment(movingNodes, diagram.nodes);
        setAlignmentGuides(guides);
      }
    },
    [
      isDragging,
      dragType,
      selectionBox,
      canvas.selectedNodeIds,
      diagram.nodes,
      getSvgPoint,
      findAnchorAtPoint,
      findNodeAtPoint,
      updateDrag,
      setSelectionBox,
      setAlignmentGuides,
    ]
  );

  const handleMouseUp = useCallback(
    (e: React.MouseEvent) => {
      if (dragType === 'line' && tempLine) {
        const svgPoint = getSvgPoint(e.clientX, e.clientY);
        const targetNode = findNodeAtPoint(svgPoint.x, svgPoint.y);

        if (targetNode && targetNode.id !== tempLine.fromNodeId) {
          const nearestAnchor = getNearestAnchor(targetNode, svgPoint);
          addLine(
            tempLine.fromNodeId,
            tempLine.fromAnchor,
            targetNode.id,
            nearestAnchor.anchor
          );
        }
      }

      if (dragType === 'selection') {
        setSelectionBox(null);
      }

      if (dragType === 'node' || dragType === 'selection' || dragType === 'group') {
        recalculateAllLinePaths();
      }

      endDrag();
    },
    [dragType, tempLine, getSvgPoint, findNodeAtPoint, addLine, setSelectionBox, recalculateAllLinePaths, endDrag]
  );

  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY > 0 ? 0.9 : 1.1;
      const newZoom = Math.max(0.25, Math.min(3, canvas.zoom * delta));
      setZoom(newZoom);
    },
    [canvas.zoom, setZoom]
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();

      const svgPoint = getSvgPoint(e.clientX, e.clientY);

      const line = findLineAtPoint(svgPoint.x, svgPoint.y);
      if (line) {
        setRightClick({ x: e.clientX, y: e.clientY, targetType: 'line', targetId: line.id });
        return;
      }

      const node = findNodeAtPoint(svgPoint.x, svgPoint.y);
      if (node) {
        setRightClick({ x: e.clientX, y: e.clientY, targetType: 'node', targetId: node.id });
        return;
      }

      setRightClick({ x: e.clientX, y: e.clientY, targetType: 'canvas', targetId: null });
    },
    [getSvgPoint, findNodeAtPoint, findLineAtPoint, setRightClick]
  );

  const handleMiddleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (e.button === 1) {
        e.preventDefault();
        startDrag('canvas', e.clientX, e.clientY);
      }
    },
    [startDrag]
  );

  return {
    svgRef,
    handleMouseDown,
    handleMouseMove,
    handleMouseUp,
    handleWheel,
    handleContextMenu,
    handleMiddleMouseDown,
    getSvgPoint,
  };
}
