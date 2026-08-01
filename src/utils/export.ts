import { Diagram, FlowLine, RouteDiagnostics } from '@/types';
import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';

function compareById(a: { id: string }, b: { id: string }): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * 递归规范化：对象键按字典序排列；
 * 元素全部带字符串 id 的数组按 id 排序（节点/连线/分组/评论/版本等）。
 * 相同输入必然产生字节级一致的输出。
 */
function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    const items = value.map(canonicalize);
    const sortable =
      items.length > 0 &&
      items.every(
        it => it !== null && typeof it === 'object' && typeof (it as { id?: unknown }).id === 'string'
      );
    if (sortable) {
      items.sort((a, b) => compareById(a as { id: string }, b as { id: string }));
    }
    return items;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v === undefined) continue;
      out[key] = canonicalize(v);
    }
    return out;
  }
  return value;
}

/** 确定性序列化：相同图表对象导出字节级一致的 JSON */
export function serializeDiagram(diagram: Diagram): string {
  return JSON.stringify(canonicalize(diagram), null, 2);
}

/** 诊断数据确定性序列化（与 diagram 导出相互独立） */
export function serializeDiagnostics(data: Record<string, RouteDiagnostics>): string {
  return JSON.stringify(canonicalize(data), null, 2);
}

/** 诊断数据回放：反序列化并按 lineId 索引 */
export function deserializeDiagnostics(json: string): Record<string, RouteDiagnostics> {
  const parsed = JSON.parse(json);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid diagnostics JSON');
  }
  return parsed as Record<string, RouteDiagnostics>;
}

function normalizeLine(line: Partial<FlowLine> & { id: string }): FlowLine {
  return {
    fromNodeId: '',
    fromAnchor: 'right',
    toNodeId: '',
    toAnchor: 'left',
    type: 'polyline',
    arrowStart: 'none',
    arrowEnd: 'solid',
    label: '',
    color: '#1e40af',
    width: 2,
    ...line,
    waypoints: line.waypoints?.map(wp => ({ x: wp.x, y: wp.y, fixed: wp.fixed !== false })),
    route: line.route?.map(p => ({ x: p.x, y: p.y })),
    conflicts: line.conflicts?.map(c => ({ index: c.index, x: c.x, y: c.y, reason: c.reason })),
    routeFallback: line.routeFallback ?? undefined,
  };
}

/** 导入时规范化：补齐缺省字段、保留路径/端口/固定折点/冲突状态 */
export function normalizeDiagram(raw: Diagram): Diagram {
  const diagram: Diagram = {
    id: raw.id ?? Math.random().toString(36).substr(2, 9),
    title: raw.title ?? '未命名图表',
    mode: raw.mode ?? 'flowchart',
    nodes: (raw.nodes ?? []).map(n => ({ ...n })),
    lines: (raw.lines ?? []).map(normalizeLine),
    groups: (raw.groups ?? []).map(g => ({ ...g })),
    comments: (raw.comments ?? []).map(c => ({ ...c })),
    versions: (raw.versions ?? []).map(v => ({ ...v })),
    createdAt: raw.createdAt ?? Date.now(),
    updatedAt: raw.updatedAt ?? Date.now(),
  };
  return diagram;
}

export async function exportToPNG(containerId: string, filename: string = 'diagram.png'): Promise<void> {
  const container = document.getElementById(containerId);
  if (!container) throw new Error('Container not found');

  const canvas = await html2canvas(container, {
    backgroundColor: '#ffffff',
    scale: 2,
    useCORS: true,
  });

  const link = document.createElement('a');
  link.download = filename;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export function exportToSVG(containerId: string, filename: string = 'diagram.svg'): void {
  const container = document.getElementById(containerId);
  if (!container) throw new Error('Container not found');

  const svgElement = container.querySelector('svg');
  if (!svgElement) throw new Error('SVG element not found');

  const serializer = new XMLSerializer();
  let svgString = serializer.serializeToString(svgElement);
  
  if (!svgString.match(/^<svg[^>]+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)) {
    svgString = svgString.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (!svgString.match(/^<svg[^>]+xmlns:xlink/)) {
    svgString = svgString.replace(/^<svg/, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
  }

  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  
  const link = document.createElement('a');
  link.download = filename;
  link.href = url;
  link.click();
  
  URL.revokeObjectURL(url);
}

export function exportToJSON(diagram: Diagram, filename: string = 'diagram.json'): void {
  const jsonString = serializeDiagram(diagram);
  const blob = new Blob([jsonString], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  
  const link = document.createElement('a');
  link.download = filename;
  link.href = url;
  link.click();
  
  URL.revokeObjectURL(url);
}

export function importFromJSON(file: File): Promise<Diagram> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const content = e.target?.result as string;
        const diagram = normalizeDiagram(JSON.parse(content) as Diagram);
        resolve(diagram);
      } catch (error) {
        reject(new Error('Invalid JSON file'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsText(file);
  });
}

export async function exportToPDF(containerId: string, filename: string = 'diagram.pdf'): Promise<void> {
  const container = document.getElementById(containerId);
  if (!container) throw new Error('Container not found');

  const canvas = await html2canvas(container, {
    backgroundColor: '#ffffff',
    scale: 2,
    useCORS: true,
  });

  const imgData = canvas.toDataURL('image/png');
  const pdf = new jsPDF({
    orientation: canvas.width > canvas.height ? 'landscape' : 'portrait',
    unit: 'px',
    format: [canvas.width, canvas.height],
  });

  pdf.addImage(imgData, 'PNG', 0, 0, canvas.width, canvas.height);
  pdf.save(filename);
}

export function generateShareLink(shareId: string, baseUrl: string = 'http://localhost:3362'): string {
  return `${baseUrl}/share/${shareId}`;
}

export function generateIframeEmbed(shareUrl: string, width: number = 800, height: number = 600): string {
  return `<iframe src="${shareUrl}" width="${width}" height="${height}" frameborder="0" allowfullscreen></iframe>`;
}

export async function saveToBackend(diagram: Diagram): Promise<{ id: string }> {
  const response = await fetch('/api/diagrams', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(diagram),
  });

  if (!response.ok) {
    throw new Error('Failed to save diagram');
  }

  return response.json();
}

export async function loadFromBackend(id: string): Promise<Diagram> {
  const response = await fetch(`/api/diagrams/${id}`);
  
  if (!response.ok) {
    throw new Error('Failed to load diagram');
  }

  return response.json();
}

export async function generateShare(diagramId: string): Promise<{ shareId: string; shareUrl: string }> {
  const response = await fetch('/api/share', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ diagramId }),
  });

  if (!response.ok) {
    throw new Error('Failed to generate share link');
  }

  return response.json();
}

export async function loadShare(shareId: string): Promise<Diagram> {
  const response = await fetch(`/api/share/${shareId}`);
  
  if (!response.ok) {
    throw new Error('Failed to load shared diagram');
  }

  return response.json();
}
