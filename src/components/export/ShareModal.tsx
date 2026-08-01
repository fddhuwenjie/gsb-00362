import React, { useState } from 'react';
import { X, Copy, Check, Link, Code } from 'lucide-react';
import { useFlowStore } from '@/store/useFlowStore';
import { generateShareLink, generateIframeEmbed, generateShare, saveToBackend } from '@/utils/export';

interface ShareModalProps {
  onClose: () => void;
}

export const ShareModal: React.FC<ShareModalProps> = ({ onClose }) => {
  const { diagram } = useFlowStore();
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [iframeCode, setIframeCode] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const generateLink = async () => {
    setLoading(true);
    setError(null);

    try {
      const saveResult = await saveToBackend(diagram);
      const shareResult = await generateShare(saveResult.id);
      
      const url = shareResult.shareUrl;
      setShareUrl(url);
      setIframeCode(generateIframeEmbed(url, 800, 600));
    } catch (err) {
      setError('生成分享链接失败，请确保后端服务已启动');
    } finally {
      setLoading(false);
    }
  };

  const copyToClipboard = async (text: string, type: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(type);
      setTimeout(() => setCopied(null), 2000);
    } catch (err) {
      setError('复制失败，请手动复制');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        onClick={onClose}
      />

      <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6 animate-in fade-in zoom-in duration-200">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        <h2 className="text-xl font-bold text-gray-800 mb-1">分享图表</h2>
        <p className="text-sm text-gray-500 mb-6">
          生成分享链接或嵌入代码
        </p>

        {error && (
          <div className="mb-4 px-4 py-3 rounded-lg bg-red-50 text-red-700 text-sm">
            {error}
          </div>
        )}

        {!shareUrl && (
          <button
            onClick={generateLink}
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 px-6 py-4 rounded-xl bg-blue-600 text-white font-medium hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? (
              <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <Link className="w-5 h-5" />
            )}
            {loading ? '生成中...' : '生成分享链接'}
          </button>
        )}

        {shareUrl && (
          <div className="space-y-4">
            <div>
              <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                <Link className="w-4 h-4" />
                分享链接
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={shareUrl}
                  readOnly
                  className="flex-1 px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none"
                />
                <button
                  onClick={() => copyToClipboard(shareUrl, 'url')}
                  className="px-4 py-3 rounded-xl bg-blue-100 text-blue-600 hover:bg-blue-200 transition-colors"
                >
                  {copied === 'url' ? (
                    <Check className="w-5 h-5" />
                  ) : (
                    <Copy className="w-5 h-5" />
                  )}
                </button>
              </div>
            </div>

            {iframeCode && (
              <div>
                <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                  <Code className="w-4 h-4" />
                  嵌入代码 (iframe)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={iframeCode}
                    readOnly
                    className="flex-1 px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-mono focus:outline-none"
                  />
                  <button
                    onClick={() => copyToClipboard(iframeCode, 'iframe')}
                    className="px-4 py-3 rounded-xl bg-blue-100 text-blue-600 hover:bg-blue-200 transition-colors"
                  >
                    {copied === 'iframe' ? (
                      <Check className="w-5 h-5" />
                    ) : (
                      <Copy className="w-5 h-5" />
                    )}
                  </button>
                </div>
              </div>
            )}

            <div className="p-4 bg-blue-50 rounded-xl">
              <p className="text-sm text-blue-700">
                <strong>提示：</strong>分享链接包含当前图表的完整数据，
                任何人访问该链接都可以查看图表。
              </p>
            </div>

            <button
              onClick={generateLink}
              className="w-full px-4 py-2 rounded-xl border border-gray-200 text-gray-600 text-sm hover:bg-gray-50 transition-colors"
            >
              重新生成链接
            </button>
          </div>
        )}

        {copied && (
          <div className="fixed bottom-8 left-1/2 -translate-x-1/2 px-6 py-3 bg-gray-800 text-white rounded-xl shadow-lg animate-in slide-in-from-bottom-2 duration-300">
            已复制到剪贴板
          </div>
        )}
      </div>
    </div>
  );
};
