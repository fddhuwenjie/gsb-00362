import { Diagram } from '@/types';
import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';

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
  const jsonString = JSON.stringify(diagram, null, 2);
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
        const diagram = JSON.parse(content) as Diagram;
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
