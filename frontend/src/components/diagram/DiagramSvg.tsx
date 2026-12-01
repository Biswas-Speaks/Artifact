/**
 * Pure SVG rendering of a diagram — shared by the editor canvas, exports
 * (SVG/PNG/PDF via renderToStaticMarkup) and the public share viewer, so all
 * three always look identical. Interactive handlers are optional.
 */
import type { PointerEvent as RPointerEvent, ReactNode } from 'react';
import { CATALOG, edgeGeometry, wrapText, type DEdge, type DNode, type Diagram, type Point, type Side } from '@/lib/diagram/model';
import { ICON_PATHS, ICON_TINT } from './icons';

export const DEFAULTS = { fill: '#ffffff', stroke: '#334155', text: '#0f172a', edge: '#64748b', note: '#fef9c3', font: 14 };
const FONT = 'Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif';
const SIDES: Side[] = ['top', 'right', 'bottom', 'left'];

function outline(n: DNode, fill: string, stroke: string, dashed: boolean): ReactNode {
  const { w, h } = n;
  const common = { fill, stroke, strokeWidth: 1.6, strokeDasharray: dashed ? '5 4' : undefined };
  switch (n.shape) {
    case 'rect': return <rect width={w} height={h} rx={2} {...common} />;
    case 'rounded': return <rect width={w} height={h} rx={Math.min(14, h / 3)} {...common} />;
    case 'ellipse': return <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} {...common} />;
    case 'diamond': return <polygon points={`${w / 2},0 ${w},${h / 2} ${w / 2},${h} 0,${h / 2}`} {...common} />;
    case 'parallelogram': { const k = Math.min(24, w / 6); return <polygon points={`${k},0 ${w},0 ${w - k},${h} 0,${h}`} {...common} />; }
    case 'hexagon': { const k = Math.min(24, w / 5); return <polygon points={`${k},0 ${w - k},0 ${w},${h / 2} ${w - k},${h} ${k},${h} 0,${h / 2}`} {...common} />; }
    case 'cylinder': {
      const ry = Math.min(14, h / 6);
      return <g {...common}><path d={`M0,${ry} A${w / 2},${ry} 0 0 1 ${w},${ry} V${h - ry} A${w / 2},${ry} 0 0 1 0,${h - ry} Z`} />
        <path d={`M0,${ry} A${w / 2},${ry} 0 0 0 ${w},${ry}`} fill="none" /></g>;
    }
    case 'document': { const k = Math.min(14, h / 6); return <path d={`M0,0 H${w} V${h - k} C${w * 0.75},${h - 2.5 * k} ${w * 0.25},${h + k} 0,${h - k} Z`} {...common} />; }
    case 'cloud': return <path d={`M${w * 0.25},${h * 0.85} C${w * 0.02},${h * 0.85} ${w * 0.02},${h * 0.48} ${w * 0.22},${h * 0.45} C${w * 0.2},${h * 0.15} ${w * 0.5},${h * 0.05} ${w * 0.58},${h * 0.28} C${w * 0.7},${h * 0.12} ${w * 0.92},${h * 0.25} ${w * 0.85},${h * 0.48} C${w * 1.02},${h * 0.52} ${w * 0.98},${h * 0.85} ${w * 0.78},${h * 0.85} Z`} {...common} />;
    case 'note': { const k = 16; return <g {...common}><path d={`M0,0 H${w - k} L${w},${k} V${h} H0 Z`} /><path d={`M${w - k},0 V${k} H${w}`} fill="none" /></g>; }
    case 'text': return <rect width={w} height={h} fill="transparent" stroke={dashed ? stroke : 'none'} strokeDasharray="4 4" strokeWidth={1} />;
    case 'icon': return <rect width={w} height={h} rx={14} {...common} />;
    default: return <rect width={w} height={h} rx={10} {...common} />;
  }
}

function Label({ n, color }: { n: DNode; color: string }) {
  const fs = n.fontSize ?? (n.shape === 'icon' ? 13 : DEFAULTS.font);
  const iconArea = n.shape === 'icon' ? Math.min(n.h * 0.55, 54) : 0;
  const pad = n.shape === 'diamond' || n.shape === 'hexagon' ? n.w * 0.18 : n.shape === 'parallelogram' ? 24 : 10;
  const lines = wrapText(n.label, n.w - pad * 2, fs, n.shape === 'icon' ? 2 : 6);
  const sub = n.shape === 'icon' ? [n.meta?.ip, n.meta?.model].filter(Boolean).join(' · ') : '';
  const lh = fs * 1.25;
  const top = n.shape === 'icon' ? iconArea + 8 + fs : n.h / 2 - ((lines.length - 1) * lh) / 2 + fs * 0.35;
  return (
    <text x={n.w / 2} y={top} textAnchor="middle" fontFamily={FONT} fontSize={fs} fill={color} fontWeight={n.shape === 'icon' ? 600 : 500}>
      {lines.map((l, i) => <tspan key={i} x={n.w / 2} dy={i ? lh : 0}>{l}</tspan>)}
      {sub && <tspan x={n.w / 2} dy={lh} fontSize={fs - 2} fontWeight={400} opacity={0.65}>{sub}</tspan>}
    </text>
  );
}

function IconGlyph({ n }: { n: DNode }) {
  const group = CATALOG.icons.find(i => i.id === n.icon)?.group ?? 'General';
  const tint = n.stroke ?? ICON_TINT[group] ?? '#3b82f6';
  const size = Math.min(n.h * 0.55, 54) - 14;
  const cx = n.w / 2, cy = 8 + (size + 14) / 2;
  return (
    <g>
      <circle cx={cx} cy={cy} r={(size + 12) / 2} fill={tint} opacity={0.12} />
      <g transform={`translate(${cx - size / 2},${cy - size / 2}) scale(${size / 24})`} fill="none" stroke={tint} strokeWidth={1.8}
        strokeLinecap="round" strokeLinejoin="round">{ICON_PATHS[n.icon ?? 'server'] ?? ICON_PATHS.server}</g>
    </g>
  );
}

function arrowHead(tip: Point, from: Point, color: string) {
  const ang = Math.atan2(tip.y - from.y, tip.x - from.x), L = 10, W = 5;
  const bx = tip.x - L * Math.cos(ang), by = tip.y - L * Math.sin(ang);
  return <polygon points={`${tip.x},${tip.y} ${bx + W * Math.sin(ang)},${by - W * Math.cos(ang)} ${bx - W * Math.sin(ang)},${by + W * Math.cos(ang)}`} fill={color} />;
}

export interface DiagramSvgProps {
  diagram: Diagram;
  /** Visible area in diagram coordinates (export: content bounds; editor: viewport). */
  viewBox: { x: number; y: number; w: number; h: number };
  width?: number | string; height?: number | string;
  background?: string;
  watermark?: string | null;
  selected?: Set<string>;
  hovered?: string | null;
  editingId?: string | null;
  showPorts?: boolean;
  overlay?: ReactNode;
  onNodeDown?: (e: RPointerEvent, n: DNode) => void;
  onEdgeDown?: (e: RPointerEvent, edge: DEdge) => void;
  onPortDown?: (e: RPointerEvent, n: DNode, side: Side) => void;
  onNodeEnter?: (n: DNode) => void;
  onNodeLeave?: (n: DNode) => void;
  onResizeDown?: (e: RPointerEvent, n: DNode) => void;
  svgRef?: React.Ref<SVGSVGElement>;
  className?: string;
  onBackgroundDown?: (e: RPointerEvent) => void;
}

export function DiagramSvg(p: DiagramSvgProps) {
  const { diagram, viewBox: vb } = p;
  const nodeMap = new Map(diagram.nodes.map(n => [n.id, n]));
  const sel = p.selected ?? new Set<string>();
  const interactive = !!p.onNodeDown;
  return (
    <svg ref={p.svgRef} xmlns="http://www.w3.org/2000/svg" viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
      width={p.width ?? vb.w} height={p.height ?? vb.h} className={p.className} style={{ fontFamily: FONT }}>
      {p.background && <rect x={vb.x} y={vb.y} width={vb.w} height={vb.h} fill={p.background} onPointerDown={p.onBackgroundDown} />}

      {/* edges below nodes */}
      {diagram.edges.map(e => {
        const g = edgeGeometry(e, nodeMap);
        if (!g) return null;
        const color = e.color ?? DEFAULTS.edge;
        const isSel = sel.has(e.id);
        const dash = e.style === 'dashed' ? '8 6' : e.style === 'dotted' ? '2 5' : undefined;
        const labelW = Math.min(220, Math.max(24, e.label.length * 6.6 + 14));
        return (
          <g key={e.id} data-edge={e.id}>
            {interactive && <path d={g.d} fill="none" stroke="transparent" strokeWidth={14} style={{ cursor: 'pointer' }} onPointerDown={ev => p.onEdgeDown?.(ev, e)} />}
            {isSel && <path d={g.d} fill="none" stroke="#3b82f6" strokeOpacity={0.35} strokeWidth={7} pointerEvents="none" />}
            <path d={g.d} fill="none" stroke={color} strokeWidth={1.8} strokeDasharray={dash} strokeLinecap="round" strokeLinejoin="round" pointerEvents="none" />
            {(e.arrow === 'end' || e.arrow === 'both') && arrowHead(g.end, g.endFrom, color)}
            {(e.arrow === 'start' || e.arrow === 'both') && arrowHead(g.start, g.startFrom, color)}
            {e.label && (
              <g pointerEvents={interactive ? 'all' : 'none'} onPointerDown={ev => p.onEdgeDown?.(ev, e)}>
                <rect x={g.mid.x - labelW / 2} y={g.mid.y - 10} width={labelW} height={20} rx={10} fill="#ffffff" stroke={isSel ? '#3b82f6' : '#e2e8f0'} />
                <text x={g.mid.x} y={g.mid.y + 4} textAnchor="middle" fontSize={11.5} fill="#334155" fontFamily={FONT}>{e.label.slice(0, 32)}</text>
              </g>
            )}
          </g>
        );
      })}

      {diagram.nodes.map(n => {
        const isSel = sel.has(n.id);
        const fill = n.fill ?? (n.shape === 'note' ? DEFAULTS.note : DEFAULTS.fill);
        const stroke = n.shape === 'icon' ? (n.stroke ? `${n.stroke}` : '#e2e8f0') : (n.stroke ?? DEFAULTS.stroke);
        const showPorts = p.showPorts && (p.hovered === n.id || isSel) && n.shape !== 'text';
        return (
          <g key={n.id} data-node={n.id} transform={`translate(${n.x},${n.y})`}
            onPointerDown={ev => p.onNodeDown?.(ev, n)} onPointerEnter={() => p.onNodeEnter?.(n)} onPointerLeave={() => p.onNodeLeave?.(n)}
            style={interactive ? { cursor: 'move' } : undefined}>
            {n.shape === 'note' && <rect x={3} y={4} width={n.w} height={n.h} fill="#000" opacity={0.06} rx={2} />}
            {outline(n, fill, stroke, n.shape === 'text' && isSel)}
            {n.shape === 'icon' && <IconGlyph n={n} />}
            {p.editingId !== n.id && <Label n={n} color={n.textColor ?? DEFAULTS.text} />}
            {isSel && <rect x={-4} y={-4} width={n.w + 8} height={n.h + 8} rx={8} fill="none" stroke="#3b82f6" strokeWidth={1.5} strokeDasharray="4 3" pointerEvents="none" />}
            {isSel && p.onResizeDown && sel.size === 1 && (
              <rect x={n.w - 5} y={n.h - 5} width={10} height={10} rx={2} fill="#ffffff" stroke="#3b82f6" strokeWidth={1.5}
                style={{ cursor: 'nwse-resize' }} onPointerDown={ev => { ev.stopPropagation(); p.onResizeDown?.(ev, n); }} />
            )}
            {showPorts && SIDES.map(side => {
              const pt = side === 'top' ? [n.w / 2, 0] : side === 'bottom' ? [n.w / 2, n.h] : side === 'left' ? [0, n.h / 2] : [n.w, n.h / 2];
              return <circle key={side} cx={pt[0]} cy={pt[1]} r={6} fill="#ffffff" stroke="#3b82f6" strokeWidth={2}
                style={{ cursor: 'crosshair' }} onPointerDown={ev => { ev.stopPropagation(); p.onPortDown?.(ev, n, side); }} />;
            })}
          </g>
        );
      })}

      {p.overlay}

      {p.watermark && (
        <g pointerEvents="none" aria-hidden="true">
          {Array.from({ length: Math.ceil(vb.w / 260) + 2 }).flatMap((_, i) =>
            Array.from({ length: Math.ceil(vb.h / 140) + 2 }).map((__, j) => (
              <text key={`${i}-${j}`} x={vb.x + i * 260 - 60} y={vb.y + j * 140} fontSize={16} fontWeight={700} fill="#64748b" opacity={0.07}
                transform={`rotate(-24 ${vb.x + i * 260 - 60} ${vb.y + j * 140})`} fontFamily={FONT}>{p.watermark}</text>
            )))}
          <g transform={`translate(${vb.x + vb.w - 150},${vb.y + vb.h - 30})`}>
            <rect width={140} height={22} rx={11} fill="#ffffff" stroke="#e2e8f0" />
            <text x={70} y={15} textAnchor="middle" fontSize={11} fill="#475569" fontFamily={FONT}>Made with {p.watermark}</text>
          </g>
        </g>
      )}
    </svg>
  );
}
