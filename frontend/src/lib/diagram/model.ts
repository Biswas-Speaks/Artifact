/**
 * Diagram model (version 2), geometry and templates for the diagram editor.
 * The catalogue (shapes, icons, colours, limits) is shared with the server
 * validator: shared/diagram-catalog.json.
 */
import catalog from '@shared/diagram-catalog.json';

export const CATALOG = catalog;
export type ShapeId = typeof catalog.shapes[number]['id'];
export type Side = 'top' | 'right' | 'bottom' | 'left';
export type EdgeStyle = 'solid' | 'dashed' | 'dotted';
export type Arrow = 'end' | 'start' | 'both' | 'none';
export type Routing = 'orthogonal' | 'straight' | 'curved';

export interface DNode {
  id: string; shape: ShapeId; icon?: string; label: string;
  x: number; y: number; w: number; h: number;
  fill?: string; stroke?: string; textColor?: string; fontSize?: number;
  meta?: { ip?: string; model?: string; url?: string; notes?: string };
}
export interface DEdge {
  id: string; from: string; to: string; label: string;
  style: EdgeStyle; arrow: Arrow; routing: Routing; color?: string;
  fromSide?: Side; toSide?: Side;
}
export interface Diagram { version: 2; nodes: DNode[]; edges: DEdge[] }

export const GRID = 10;
export const snap = (v: number, on = true) => (on ? Math.round(v / GRID) * GRID : Math.round(v));
export const uid = (prefix: string) => `${prefix}${Math.random().toString(36).slice(2, 9)}`;
export const shapeDef = (id: string) => catalog.shapes.find(s => s.id === id) ?? catalog.shapes[1];
export const emptyDiagram = (): Diagram => ({ version: 2, nodes: [], edges: [] });

export function newNode(shape: ShapeId, x: number, y: number, icon?: string, label?: string): DNode {
  const def = shapeDef(shape);
  const iconLabel = icon ? catalog.icons.find(i => i.id === icon)?.label : undefined;
  return {
    id: uid('n'), shape, ...(shape === 'icon' ? { icon: icon ?? 'server' } : {}),
    label: label ?? iconLabel ?? (shape === 'text' ? 'Text' : shape === 'note' ? 'Note' : def.label),
    x: snap(x - def.w / 2), y: snap(y - def.h / 2), w: def.w, h: def.h,
  };
}

// ── Geometry ─────────────────────────────────────────────────────────────────

export interface Point { x: number; y: number }
export const center = (n: DNode): Point => ({ x: n.x + n.w / 2, y: n.y + n.h / 2 });

export function anchor(n: DNode, side: Side): Point {
  switch (side) {
    case 'top': return { x: n.x + n.w / 2, y: n.y };
    case 'bottom': return { x: n.x + n.w / 2, y: n.y + n.h };
    case 'left': return { x: n.x, y: n.y + n.h / 2 };
    default: return { x: n.x + n.w, y: n.y + n.h / 2 };
  }
}

/** Choose facing sides for an edge from the relative position of the nodes. */
export function autoSides(a: DNode, b: DNode): [Side, Side] {
  const ca = center(a), cb = center(b);
  const dx = cb.x - ca.x, dy = cb.y - ca.y;
  if (Math.abs(dx) * (a.h + b.h) >= Math.abs(dy) * (a.w + b.w)) return dx >= 0 ? ['right', 'left'] : ['left', 'right'];
  return dy >= 0 ? ['bottom', 'top'] : ['top', 'bottom'];
}

const OUT: Record<Side, Point> = { top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };

export interface EdgeGeometry {
  d: string; mid: Point;
  /** Arrow tips and the point each arrow comes from (for the head direction). */
  end: Point; endFrom: Point; start: Point; startFrom: Point;
}

/** SVG path, label position and arrow directions for an edge. */
export function edgeGeometry(e: DEdge, nodes: Map<string, DNode>): EdgeGeometry | null {
  const a = nodes.get(e.from), b = nodes.get(e.to);
  if (!a || !b || a === b) return null;
  const [sa, sb] = autoSides(a, b);
  const fromSide = e.fromSide ?? sa, toSide = e.toSide ?? sb;
  const p1 = anchor(a, fromSide), p2 = anchor(b, toSide);
  if (e.routing === 'straight') {
    return { d: `M${p1.x},${p1.y} L${p2.x},${p2.y}`, mid: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 },
      end: p2, endFrom: p1, start: p1, startFrom: p2 };
  }
  const o1 = OUT[fromSide], o2 = OUT[toSide];
  if (e.routing === 'curved') {
    const k = Math.max(40, Math.hypot(p2.x - p1.x, p2.y - p1.y) / 3);
    const c1 = { x: p1.x + o1.x * k, y: p1.y + o1.y * k }, c2 = { x: p2.x + o2.x * k, y: p2.y + o2.y * k };
    return { d: `M${p1.x},${p1.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${p2.x},${p2.y}`,
      mid: { x: (p1.x + 3 * c1.x + 3 * c2.x + p2.x) / 8, y: (p1.y + 3 * c1.y + 3 * c2.y + p2.y) / 8 },
      end: p2, endFrom: c2, start: p1, startFrom: c1 };
  }
  // Orthogonal: leave each node perpendicular to its side, meet in the middle.
  const g = 20;
  const s1 = { x: p1.x + o1.x * g, y: p1.y + o1.y * g }, s2 = { x: p2.x + o2.x * g, y: p2.y + o2.y * g };
  const h1 = o1.x !== 0, h2 = o2.x !== 0;
  let pts: Point[];
  if (h1 !== h2) {
    // One horizontal and one vertical side: a single L-turn.
    const corner = h1 ? { x: s2.x, y: s1.y } : { x: s1.x, y: s2.y };
    pts = [p1, s1, corner, corner, s2, p2];
  } else if (h1) { const mx = (s1.x + s2.x) / 2; pts = [p1, s1, { x: mx, y: s1.y }, { x: mx, y: s2.y }, s2, p2]; }
  else { const my = (s1.y + s2.y) / 2; pts = [p1, s1, { x: s1.x, y: my }, { x: s2.x, y: my }, s2, p2]; }
  const d = pts.filter((p, i) => i === 0 || p.x !== pts[i - 1].x || p.y !== pts[i - 1].y).map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' ');
  const mid = h1 !== h2 ? { x: (pts[1].x + pts[2].x) / 2, y: (pts[1].y + pts[2].y) / 2 } : { x: (pts[2].x + pts[3].x) / 2, y: (pts[2].y + pts[3].y) / 2 };
  return { d, mid, end: p2, endFrom: s2, start: p1, startFrom: s1 };
}

/** Bounding box of all nodes (with padding); used for fit-to-screen and export. */
export function bounds(d: Diagram, pad = 40) {
  if (!d.nodes.length) return { x: 0, y: 0, w: 800, h: 500 };
  const xs = d.nodes.flatMap(n => [n.x, n.x + n.w]), ys = d.nodes.flatMap(n => [n.y, n.y + n.h]);
  const x = Math.min(...xs) - pad, y = Math.min(...ys) - pad;
  return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y };
}

/** Greedy word wrap for SVG text (no DOM measuring, so it also works for export). */
export function wrapText(text: string, maxWidth: number, fontSize: number, maxLines = 6): string[] {
  const charW = fontSize * 0.56;
  const perLine = Math.max(4, Math.floor(maxWidth / charW));
  const lines: string[] = [];
  for (const para of (text || '').split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      if (!word) continue;
      const candidate = line ? `${line} ${word}` : word;
      if (candidate.length <= perLine) line = candidate;
      else {
        if (line) lines.push(line);
        line = word.length > perLine ? `${word.slice(0, perLine - 1)}…` : word;
      }
    }
    lines.push(line);
  }
  if (lines.length > maxLines) return [...lines.slice(0, maxLines - 1), `${lines[maxLines - 1]}…`];
  return lines;
}

// ── Templates ────────────────────────────────────────────────────────────────

const n = (id: string, shape: ShapeId, label: string, x: number, y: number, extra: Partial<DNode> = {}): DNode => {
  const def = shapeDef(shape);
  return { id, shape, label, x, y, w: def.w, h: def.h, ...extra };
};
const e = (id: string, from: string, to: string, label = '', extra: Partial<DEdge> = {}): DEdge =>
  ({ id, from, to, label, style: 'solid', arrow: 'end', routing: 'orthogonal', ...extra });

export const TEMPLATES: { id: string; name: string; description: string; build: () => Diagram }[] = [
  { id: 'blank', name: 'Blank canvas', description: 'Start from scratch', build: emptyDiagram },
  {
    id: 'flowchart', name: 'Flowchart', description: 'Start, steps, a decision and outcomes',
    build: () => ({ version: 2, nodes: [
      n('start', 'ellipse', 'Start', 40, 160, { fill: '#dcfce7' }),
      n('step', 'rounded', 'Receive request', 240, 164),
      n('check', 'diamond', 'Valid?', 460, 150, { fill: '#fef9c3' }),
      n('ok', 'rounded', 'Process', 680, 80), n('no', 'rounded', 'Show error', 680, 250, { fill: '#fee2e2' }),
      n('end', 'ellipse', 'End', 900, 160, { fill: '#dcfce7' }),
    ], edges: [e('e1', 'start', 'step'), e('e2', 'step', 'check'), e('e3', 'check', 'ok', 'yes'), e('e4', 'check', 'no', 'no'),
      e('e5', 'ok', 'end'), e('e6', 'no', 'end', '', { style: 'dashed' })] }),
  },
  {
    id: 'network', name: 'Home network', description: 'Internet, router, switch and devices',
    build: () => ({ version: 2, nodes: [
      n('inet', 'icon', 'Internet', 40, 160, { icon: 'internet' }), n('router', 'icon', 'Router', 240, 160, { icon: 'router', meta: { ip: '192.168.1.1' } }),
      n('fw', 'icon', 'Firewall', 240, 20, { icon: 'firewall' }), n('switch', 'icon', 'Switch', 440, 160, { icon: 'switch' }),
      n('nas', 'icon', 'NAS', 660, 20, { icon: 'storage' }), n('pc', 'icon', 'Desktop', 660, 160, { icon: 'desktop' }),
      n('ap', 'icon', 'Wi-Fi', 660, 300, { icon: 'wifi' }), n('phone', 'icon', 'Phone', 860, 300, { icon: 'phone' }),
    ], edges: [e('e1', 'inet', 'router', 'Fiber', { arrow: 'none' }), e('e2', 'router', 'fw', '', { arrow: 'none', style: 'dashed' }),
      e('e3', 'router', 'switch', '1 Gbps', { arrow: 'none' }), e('e4', 'switch', 'nas', '', { arrow: 'none' }),
      e('e5', 'switch', 'pc', '', { arrow: 'none' }), e('e6', 'switch', 'ap', '', { arrow: 'none' }),
      e('e7', 'ap', 'phone', 'Wi-Fi', { arrow: 'none', style: 'dotted' })] }),
  },
  {
    id: 'architecture', name: 'Web architecture', description: 'Users, CDN, app servers, database and queue',
    build: () => ({ version: 2, nodes: [
      n('users', 'icon', 'Users', 20, 150, { icon: 'users' }), n('cdn', 'icon', 'CDN', 200, 150, { icon: 'globe' }),
      n('lb', 'icon', 'Load balancer', 380, 150, { icon: 'load-balancer' }),
      n('app1', 'icon', 'App server', 580, 60, { icon: 'server' }), n('app2', 'icon', 'App server', 580, 240, { icon: 'server' }),
      n('db', 'cylinder', 'PostgreSQL', 800, 60), n('q', 'icon', 'Job queue', 800, 240, { icon: 'queue' }),
      n('worker', 'icon', 'Worker', 1000, 240, { icon: 'function' }),
    ], edges: [e('e1', 'users', 'cdn', 'HTTPS'), e('e2', 'cdn', 'lb'), e('e3', 'lb', 'app1'), e('e4', 'lb', 'app2'),
      e('e5', 'app1', 'db', 'SQL'), e('e6', 'app2', 'db', 'SQL'), e('e7', 'app2', 'q', 'enqueue', { style: 'dashed' }),
      e('e8', 'q', 'worker')] }),
  },
];

/** Accept the server's v2 data (the server converts older formats). */
export function asDiagram(data: unknown): Diagram {
  const d = (data ?? {}) as Partial<Diagram>;
  return { version: 2, nodes: Array.isArray(d.nodes) ? d.nodes : [], edges: Array.isArray(d.edges) ? d.edges : [] };
}
