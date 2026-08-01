import React from 'react';
import { TopToolbar } from '@/components/toolbar/TopToolbar';
import { LeftToolbar } from '@/components/toolbar/LeftToolbar';
import { PropertyPanel } from '@/components/toolbar/PropertyPanel';
import { Canvas } from '@/components/canvas/Canvas';
import { VersionPanel } from '@/components/panels/VersionPanel';
import { CommentPanel } from '@/components/panels/CommentPanel';
import { DiagnosticsPanel } from '@/components/panels/DiagnosticsPanel';
import { CommandPalette } from '@/components/CommandPalette';
import { useFlowStore } from '@/store/useFlowStore';

export const EditorPage: React.FC = () => {
  const { canvas, diagnosticsEnabled } = useFlowStore();

  return (
    <div className="h-screen flex flex-col bg-gray-100 overflow-hidden">
      <TopToolbar />

      <div className="flex-1 flex overflow-hidden">
        <LeftToolbar />

        <div className="flex-1 relative overflow-hidden" id="canvas-container">
          <Canvas />
        </div>

        <div className="flex h-full">
          {canvas.showVersionPanel && (
            <div className="w-80 border-l border-gray-200 bg-white">
              <VersionPanel />
            </div>
          )}
          {canvas.showCommentPanel && (
            <div className="w-96 border-l border-gray-200 bg-white">
              <CommentPanel />
            </div>
          )}
          {!canvas.showVersionPanel && !canvas.showCommentPanel && diagnosticsEnabled && (
            <DiagnosticsPanel />
          )}
          {!canvas.showVersionPanel && !canvas.showCommentPanel && !diagnosticsEnabled && (
            <PropertyPanel />
          )}
        </div>
      </div>

      {canvas.showCommandPalette && <CommandPalette />}
    </div>
  );
};
