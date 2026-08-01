import { useEffect, useCallback } from 'react';
import { useFlowStore } from '@/store/useFlowStore';

export function useKeyboard() {
  const {
    undo,
    redo,
    deleteSelected,
    selectAll,
    addMindMapSibling,
    addMindMapChild,
    diagram,
    canvas,
    setEditingNode,
    saveVersion,
    setShowCommandPalette,
    previewVersion,
    toggleVersionPanel,
    toggleCommentPanel,
    copy,
    paste,
    autoLayout,
    exportSVG,
    exportJSON,
    importJSON,
    zoomIn,
    zoomOut,
    resetZoom,
    fitToView,
    clearSelection,
    createGroup,
    deleteGroup,
    toggleGroupCollapse,
    setMode,
  } = useFlowStore();

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isEditing =
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable ||
        canvas.editingNodeId !== null ||
        canvas.showCommandPalette;

      if (e.key === 'Escape') {
        if (canvas.showCommandPalette) {
          setShowCommandPalette(false);
        } else if (canvas.previewVersionId) {
          previewVersion(null);
        } else {
          setEditingNode(null);
          clearSelection();
        }
        return;
      }

      if (canvas.showCommandPalette) return;

      if (isEditing) return;

      if (e.ctrlKey || e.metaKey) {
        switch (e.key.toLowerCase()) {
          case 'k':
            e.preventDefault();
            setShowCommandPalette(true);
            break;
          case 'z':
            e.preventDefault();
            if (e.shiftKey) {
              redo();
            } else {
              undo();
            }
            break;
          case 'y':
            e.preventDefault();
            redo();
            break;
          case 'a':
            e.preventDefault();
            selectAll();
            break;
          case 's':
            e.preventDefault();
            saveVersion();
            break;
          case 'c':
            e.preventDefault();
            copy();
            break;
          case 'v':
            e.preventDefault();
            paste();
            break;
          case 'g':
            e.preventDefault();
            if (e.shiftKey) {
              if (canvas.selectedNodeIds.length > 0) {
                createGroup();
              }
            }
            break;
          case 'e':
            e.preventDefault();
            exportJSON();
            break;
          case 'i':
            e.preventDefault();
            importJSON();
            break;
          case '=':
          case '+':
            e.preventDefault();
            zoomIn();
            break;
          case '-':
            e.preventDefault();
            zoomOut();
            break;
          case '0':
            e.preventDefault();
            resetZoom();
            break;
          default:
            break;
        }
        return;
      }

      switch (e.key) {
        case 'Delete':
        case 'Backspace':
          e.preventDefault();
          if (canvas.selectedGroupIds.length > 0) {
            deleteGroup();
          } else {
            deleteSelected();
          }
          break;
        case 'Tab':
          if (diagram.mode === 'mindmap') {
            e.preventDefault();
            addMindMapSibling();
          }
          break;
        case 'Enter':
          if (diagram.mode === 'mindmap') {
            e.preventDefault();
            addMindMapChild();
          }
          break;
        case 'f':
          if (!e.ctrlKey && !e.metaKey) {
            e.preventDefault();
            fitToView();
          }
          break;
        case 'l':
          if (!e.ctrlKey && !e.metaKey) {
            e.preventDefault();
            autoLayout();
          }
          break;
        case 'v':
          if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
            e.preventDefault();
            toggleVersionPanel();
          }
          break;
        case 'h':
          if (!e.ctrlKey && !e.metaKey) {
            e.preventDefault();
            toggleCommentPanel();
          }
          break;
        case ' ':
          e.preventDefault();
          if (canvas.selectedGroupIds.length === 1) {
            const groupId = canvas.selectedGroupIds[0];
            toggleGroupCollapse(groupId);
          }
          break;
        case '1':
          if (!e.ctrlKey && !e.metaKey) {
            e.preventDefault();
            setMode('flowchart');
          }
          break;
        case '2':
          if (!e.ctrlKey && !e.metaKey) {
            e.preventDefault();
            setMode('mindmap');
          }
          break;
        default:
          break;
      }
    },
    [
      undo,
      redo,
      deleteSelected,
      selectAll,
      addMindMapSibling,
      addMindMapChild,
      diagram.mode,
      canvas.editingNodeId,
      canvas.showCommandPalette,
      canvas.previewVersionId,
      canvas.selectedNodeIds,
      canvas.selectedGroupIds,
      setEditingNode,
      clearSelection,
      saveVersion,
      setShowCommandPalette,
      previewVersion,
      toggleVersionPanel,
      toggleCommentPanel,
      copy,
      paste,
      autoLayout,
      exportJSON,
      importJSON,
      zoomIn,
      zoomOut,
      resetZoom,
      fitToView,
      createGroup,
      deleteGroup,
      toggleGroupCollapse,
      setMode,
    ]
  );

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleKeyDown]);
}
