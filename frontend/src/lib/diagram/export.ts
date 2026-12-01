/**
 * Diagram export: SVG, PNG (2×), PDF (bundled jsPDF, lazy-loaded — no CDN)
 * and JSON. Every format is drawn by the same DiagramSvg component used on
 * screen; the free-plan watermark is included when `watermark` is set.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DiagramSvg } from '@/components/diagram/DiagramSvg';
import { bounds, type Diagram } from './model';

const safeName = (title: string) => (title || 'diagram').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'diagram';

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function toSvgString(diagram: Diagram, watermark?: string | null): { svg: string; w: number; h: number } {
  const b = bounds(diagram, 48);
  const svg = renderToStaticMarkup(createElement(DiagramSvg, {
    diagram, viewBox: b, width: b.w, height: b.h, background: '#ffffff', watermark: watermark || null,
  }));
  return { svg: `<?xml version="1.0" encoding="UTF-8"?>\n${svg}`, w: b.w, h: b.h };
}

async function toCanvas(diagram: Diagram, watermark?: string | null, scale = 2): Promise<HTMLCanvasElement> {
  const { svg, w, h } = toSvgString(diagram, watermark);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i); i.onerror = () => reject(new Error('Could not render the diagram image'));
      i.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(w * scale); canvas.height = Math.ceil(h * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(scale, scale); ctx.drawImage(img, 0, 0, w, h);
    return canvas;
  } finally { URL.revokeObjectURL(url); }
}

export type ExportFormat = 'png' | 'svg' | 'pdf' | 'json';

export async function exportDiagram(format: ExportFormat, diagram: Diagram, title: string, watermark?: string | null) {
  const name = safeName(title);
  if (format === 'json') {
    download(new Blob([JSON.stringify({ title, ...diagram }, null, 2)], { type: 'application/json' }), `${name}.json`);
  } else if (format === 'svg') {
    download(new Blob([toSvgString(diagram, watermark).svg], { type: 'image/svg+xml' }), `${name}.svg`);
  } else if (format === 'png') {
    const canvas = await toCanvas(diagram, watermark);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png'));
    download(blob, `${name}.png`);
  } else {
    const [{ jsPDF }, canvas] = await Promise.all([import('jspdf'), toCanvas(diagram, watermark)]);
    const w = canvas.width / 2, h = canvas.height / 2;
    const pdf = new jsPDF({ orientation: w >= h ? 'landscape' : 'portrait', unit: 'pt', format: [w, h], compress: true });
    pdf.setProperties({ title, creator: 'Biswa Artifacts' });
    pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, w, h);
    pdf.save(`${name}.pdf`);
  }
}

/** Parse an exported JSON file back into diagram data (validated by the server on save). */
export async function readDiagramFile(file: File): Promise<{ title?: string; data: Diagram }> {
  if (file.size > 2_000_000) throw new Error('File is too large (max 2 MB)');
  const json = JSON.parse(await file.text());
  return { title: typeof json.title === 'string' ? json.title : undefined, data: { version: 2, nodes: json.nodes ?? [], edges: json.edges ?? [] } };
}
