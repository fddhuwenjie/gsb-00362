import React, { useState, useRef } from 'react';
import { X, FileImage, FileText, Code, FileJson, Upload } from 'lucide-react';
import { useFlowStore } from '@/store/useFlowStore';
import {
  exportToPNG,
  exportToSVG,
  exportToJSON,
  exportToPDF,
  importFromJSON,
} from '@/utils/export';

interface ExportModalProps {
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({ onClose }) => {
  const { diagram, loadDiagram } = useFlowStore();
  const [exporting, setExporting] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleExport = async (type: 'png' | 'svg' | 'json' | 'pdf') => {
    setExporting(type);
    setMessage(null);

    try {
      const filename = `${diagram.title || 'diagram'}.${type}`;

      switch (type) {
        case 'png':
          await exportToPNG('canvas-container', filename);
          break;
        case 'svg':
          exportToSVG('canvas-container', filename);
          break;
        case 'json':
          exportToJSON(diagram, filename);
          break;
        case 'pdf':
          await exportToPDF('canvas-container', filename);
          break;
      }

      setMessage({ type: 'success', text: '导出成功！' });
    } catch (error) {
      setMessage({ type: 'error', text: '导出失败，请重试' });
    } finally {
      setTimeout(() => setExporting(null), 500);
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const importedDiagram = await importFromJSON(file);
      loadDiagram(importedDiagram);
      setMessage({ type: 'success', text: '导入成功！' });
      setTimeout(() => onClose(), 1000);
    } catch (error) {
      setMessage({ type: 'error', text: '导入失败，请检查文件格式' });
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const exportOptions = [
    { type: 'png' as const, label: 'PNG 图片', desc: '高清位图，适合分享', icon: FileImage },
    { type: 'svg' as const, label: 'SVG 矢量', desc: '可缩放矢量图', icon: FileImage },
    { type: 'json' as const, label: 'JSON 数据', desc: '可重新导入编辑', icon: Code },
    { type: 'pdf' as const, label: 'PDF 文档', desc: '适合打印存档', icon: FileText },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        onClick={onClose}
      />

      <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 animate-in fade-in zoom-in duration-200">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        <h2 className="text-xl font-bold text-gray-800 mb-1">导出图表</h2>
        <p className="text-sm text-gray-500 mb-6">选择导出格式</p>

        {message && (
          <div
            className={`mb-4 px-4 py-3 rounded-lg text-sm ${
              message.type === 'success'
                ? 'bg-green-50 text-green-700'
                : 'bg-red-50 text-red-700'
            }`}
          >
            {message.text}
          </div>
        )}

        <div className="space-y-3 mb-6">
          {exportOptions.map(({ type, label, desc, icon: Icon }) => (
            <button
              key={type}
              onClick={() => handleExport(type)}
              disabled={exporting !== null}
              className="w-full flex items-center gap-4 p-4 rounded-xl border border-gray-200 hover:border-blue-300 hover:bg-blue-50 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <div className="w-12 h-12 rounded-xl bg-blue-100 flex items-center justify-center">
                <Icon className="w-6 h-6 text-blue-600" />
              </div>
              <div className="text-left flex-1">
                <div className="font-medium text-gray-800">{label}</div>
                <div className="text-xs text-gray-500">{desc}</div>
              </div>
              {exporting === type && (
                <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
              )}
            </button>
          ))}
        </div>

        <div className="border-t border-gray-100 pt-4">
          <p className="text-sm text-gray-500 mb-3">或导入 JSON 文件</p>
          <label className="flex items-center justify-center gap-2 w-full px-4 py-3 rounded-xl border-2 border-dashed border-gray-200 hover:border-blue-400 hover:bg-blue-50 cursor-pointer transition-all">
            <Upload className="w-5 h-5 text-gray-400" />
            <span className="text-sm text-gray-600">点击选择 JSON 文件</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              onChange={handleImport}
              className="hidden"
            />
          </label>
        </div>
      </div>
    </div>
  );
};
