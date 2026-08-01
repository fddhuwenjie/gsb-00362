import React, { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { Canvas } from '@/components/canvas/Canvas';
import { useFlowStore } from '@/store/useFlowStore';
import { loadShare } from '@/utils/export';
import { FileText, Loader2 } from 'lucide-react';

export const SharePage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { loadDiagram } = useFlowStore();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [diagramTitle, setDiagramTitle] = useState('');

  useEffect(() => {
    const loadSharedDiagram = async () => {
      if (!id) return;

      try {
        const diagram = await loadShare(id);
        loadDiagram(diagram);
        setDiagramTitle(diagram.title);
      } catch (err) {
        setError('加载失败，图表可能已被删除或不存在');
      } finally {
        setLoading(false);
      }
    };

    loadSharedDiagram();
  }, [id, loadDiagram]);

  if (loading) {
    return (
      <div className="h-screen flex flex-col items-center justify-center bg-gray-50">
        <Loader2 className="w-12 h-12 text-blue-600 animate-spin mb-4" />
        <p className="text-gray-600">加载中...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="h-screen flex flex-col items-center justify-center bg-gray-50">
        <div className="w-20 h-20 rounded-full bg-red-100 flex items-center justify-center mb-4">
          <FileText className="w-10 h-10 text-red-500" />
        </div>
        <h2 className="text-xl font-semibold text-gray-800 mb-2">
          无法加载图表
        </h2>
        <p className="text-gray-500">{error}</p>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-gray-100 overflow-hidden">
      <div className="h-14 bg-white border-b border-gray-200 flex items-center justify-between px-6 shadow-sm">
        <div className="flex items-center gap-3">
          <FileText className="w-6 h-6 text-blue-600" />
          <h1 className="text-lg font-semibold text-gray-800">
            {diagramTitle}
          </h1>
        </div>
        <div className="text-sm text-gray-500">
          这是一个共享的流程图
        </div>
      </div>

      <div className="flex-1 relative overflow-hidden" id="canvas-container">
        <Canvas interactive={false} />
      </div>
    </div>
  );
};
