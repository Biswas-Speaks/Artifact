'use strict';

/**
 * Diagram data model (version 2) — validation and normalisation.
 *
 *   {
 *     "version": 2,
 *     "nodes": [{ "id", "shape", "icon"?, "label", "x", "y", "w", "h",
 *                 "fill"?, "stroke"?, "textColor"?, "fontSize"?,
 *                 "meta"?: { "ip", "model", "url", "notes" } }],
 *     "edges": [{ "id", "from", "to", "fromSide"?, "toSide"?, "label"?,
 *                 "style"?, "arrow"?, "routing"?, "color"? }]
 *   }
 *
 * Allowed shapes/icons/styles come from shared/diagram-catalog.json, which the
 * editor, MCP tool docs and this validator all read. Version-1 diagrams (the
 * old editor's {nodes:[{icon:"📷",kind,…}],edges:[{s,t,…}]}) are converted.
 */

const CATALOG = require('../../shared/diagram-catalog.json');

const SHAPES = new Map(CATALOG.shapes.map(s => [s.id, s]));
const ICONS = new Set(CATALOG.icons.map(i => i.id));
const L = CATALOG.limits;
const HEX = /^#[0-9a-f]{6}$/i;
const ID = /^[A-Za-z0-9_-]{1,40}$/;

class DiagramError extends Error {
  constructor(message) { super(message); this.status = 400; }
}
const fail = (m) => { throw new DiagramError(m); };
const list = (iter) => [...iter].join(', ');

const str = (v, max, field) => {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') fail(`${field} must be a string`);
  return v.slice(0, max);
};
const num = (v, field, min, max, fallback) => {
  if (v === undefined || v === null) return fallback;
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(`${field} must be a number`);
  return Math.round(Math.min(max, Math.max(min, v)) * 10) / 10;
};
const color = (v, field) => {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string' || !HEX.test(v)) fail(`${field} must be a hex colour like #3b82f6`);
  return v.toLowerCase();
};
const oneOf = (v, allowed, field, fallback) => {
  if (v === undefined || v === null || v === '') return fallback;
  if (!allowed.includes(v)) fail(`${field} must be one of: ${allowed.join(', ')}`);
  return v;
};

// ── Version 1 (legacy editor) conversion ─────────────────────────────────────

const LEGACY_ICON = { '📷': 'camera', '🎥': 'camera', '🔭': 'camera', '📹': 'camera', '🗄️': 'recorder', '🔀': 'switch',
  '📡': 'wifi', '☁️': 'cloud', '🌐': 'internet', '💻': 'laptop', '🖥️': 'desktop', '📦': 'storage', '🔥': 'firewall', '📱': 'phone' };
const LEGACY_KIND = { CCTV: 'camera', Recording: 'recorder', Network: 'switch', Cloud: 'cloud', Storage: 'storage', Compute: 'server' };

function legacyIcon(n) {
  const label = String(n.label || '').toLowerCase();
  if (LEGACY_ICON[n.icon]) return LEGACY_ICON[n.icon];
  for (const id of ICONS) if (label.includes(id.replace('-', ' '))) return id;
  return LEGACY_KIND[n.kind] || 'server';
}

/** Old-editor data: edges use s/t, or nodes carry a "kind" / emoji icon and no shape. */
function isLegacy(data) {
  if (data.version) return false;
  const edges = Array.isArray(data.edges) ? data.edges : [];
  const nodes = Array.isArray(data.nodes) ? data.nodes : [];
  return edges.some(e => e && ('s' in e || 't' in e)) ||
    nodes.some(n => n && !('shape' in n) && ('kind' in n || (typeof n.icon === 'string' && !ICONS.has(n.icon))));
}

function fromLegacy(data) {
  return {
    version: 2,
    nodes: (data.nodes || []).map(n => ({
      id: String(n.id), shape: 'icon', icon: legacyIcon(n), label: String(n.label || ''),
      x: Number(n.x) || 0, y: Number(n.y) || 0, w: 120, h: 96,
      meta: { ip: n.ip || '', model: n.model || '', notes: n.notes || '' },
    })),
    edges: (data.edges || []).map(e => ({
      id: String(e.id), from: String(e.s), to: String(e.t), label: String(e.label || e.bw || ''),
      style: 'solid', arrow: 'end', routing: 'orthogonal',
    })),
  };
}

// ── Version 2 validation ─────────────────────────────────────────────────────

/**
 * Validate and normalise diagram data. Throws DiagramError (status 400) with a
 * precise message for the first problem found.
 */
function normalizeDiagram(input) {
  if (input === undefined || input === null) return { version: 2, nodes: [], edges: [] };
  if (typeof input !== 'object' || Array.isArray(input)) fail('data must be an object with "nodes" and "edges"');
  const data = isLegacy(input) ? fromLegacy(input) : input;
  const nodesIn = data.nodes ?? [];
  const edgesIn = data.edges ?? [];
  if (!Array.isArray(nodesIn)) fail('data.nodes must be an array');
  if (!Array.isArray(edgesIn)) fail('data.edges must be an array');
  if (nodesIn.length > L.nodes) fail(`A diagram can have at most ${L.nodes} nodes`);
  if (edgesIn.length > L.edges) fail(`A diagram can have at most ${L.edges} edges`);

  const ids = new Set();
  const nodes = nodesIn.map((n, i) => {
    const f = `nodes[${i}]`;
    if (!n || typeof n !== 'object') fail(`${f} must be an object`);
    if (typeof n.id !== 'string' || !ID.test(n.id)) fail(`${f}.id must be 1–40 letters, digits, "_" or "-"`);
    if (ids.has(n.id)) fail(`${f}.id "${n.id}" is duplicated`);
    ids.add(n.id);
    const shape = oneOf(n.shape, [...SHAPES.keys()], `${f}.shape`, n.icon ? 'icon' : 'rounded');
    const def = SHAPES.get(shape);
    let icon;
    if (shape === 'icon') {
      if (!ICONS.has(n.icon)) fail(`${f}.icon must be one of: ${list(ICONS)}`);
      icon = n.icon;
    }
    const meta = n.meta && typeof n.meta === 'object' ? {
      ip: str(n.meta.ip, 100, `${f}.meta.ip`), model: str(n.meta.model, 120, `${f}.meta.model`),
      url: str(n.meta.url, 500, `${f}.meta.url`), notes: str(n.meta.notes, L.meta, `${f}.meta.notes`),
    } : undefined;
    if (meta?.url && !/^https?:\/\//i.test(meta.url)) fail(`${f}.meta.url must start with http:// or https://`);
    const out = {
      id: n.id, shape, ...(icon ? { icon } : {}), label: str(n.label, L.label, `${f}.label`),
      x: num(n.x, `${f}.x`, -L.coord, L.coord, 0), y: num(n.y, `${f}.y`, -L.coord, L.coord, 0),
      w: num(n.w, `${f}.w`, L.minSize, L.maxSize, def.w), h: num(n.h, `${f}.h`, L.minSize, L.maxSize, def.h),
    };
    const fill = color(n.fill, `${f}.fill`); if (fill) out.fill = fill;
    const stroke = color(n.stroke, `${f}.stroke`); if (stroke) out.stroke = stroke;
    const textColor = color(n.textColor, `${f}.textColor`); if (textColor) out.textColor = textColor;
    if (n.fontSize !== undefined) out.fontSize = num(n.fontSize, `${f}.fontSize`, 8, 72, 14);
    if (meta && Object.values(meta).some(Boolean)) out.meta = Object.fromEntries(Object.entries(meta).filter(([, v]) => v));
    return out;
  });

  const edgeIds = new Set();
  const edges = edgesIn.map((e, i) => {
    const f = `edges[${i}]`;
    if (!e || typeof e !== 'object') fail(`${f} must be an object`);
    if (typeof e.id !== 'string' || !ID.test(e.id)) fail(`${f}.id must be 1–40 letters, digits, "_" or "-"`);
    if (edgeIds.has(e.id) || ids.has(e.id)) fail(`${f}.id "${e.id}" is duplicated`);
    edgeIds.add(e.id);
    if (!ids.has(e.from)) fail(`${f}.from must be the id of a node in this diagram`);
    if (!ids.has(e.to)) fail(`${f}.to must be the id of a node in this diagram`);
    const out = {
      id: e.id, from: e.from, to: e.to, label: str(e.label, L.label, `${f}.label`),
      style: oneOf(e.style, CATALOG.edgeStyles, `${f}.style`, 'solid'),
      arrow: oneOf(e.arrow, CATALOG.arrows, `${f}.arrow`, 'end'),
      routing: oneOf(e.routing, CATALOG.routings, `${f}.routing`, 'orthogonal'),
    };
    const fromSide = oneOf(e.fromSide, CATALOG.sides, `${f}.fromSide`, undefined); if (fromSide) out.fromSide = fromSide;
    const toSide = oneOf(e.toSide, CATALOG.sides, `${f}.toSide`, undefined); if (toSide) out.toSide = toSide;
    const c = color(e.color, `${f}.color`); if (c) out.color = c;
    return out;
  });

  return { version: 2, nodes, edges };
}

/** Short schema description for API docs / MCP tool descriptions. */
const DESCRIPTION =
  'Diagram content (version 2): {"nodes":[{"id","shape","icon"?,"label","x","y","w"?,"h"?,"fill"?,"stroke"?,"textColor"?,"fontSize"?,' +
  '"meta"?:{"ip","model","url","notes"}}],"edges":[{"id","from","to","label"?,"style"?,"arrow"?,"routing"?,"color"?,"fromSide"?,"toSide"?}]}. ' +
  `shape: ${list(SHAPES.keys())}. When shape is "icon", icon is required: ${list(ICONS)}. ` +
  `style: ${CATALOG.edgeStyles.join('/')}; arrow: ${CATALOG.arrows.join('/')}; routing: ${CATALOG.routings.join('/')}; ` +
  'colours are hex (#rrggbb). Node ids/edge ids: letters, digits, _ or -. x/y are the top-left corner in canvas pixels; ' +
  `space nodes ~200px apart. Limits: ${L.nodes} nodes, ${L.edges} edges. Old-format diagrams are converted automatically.`;

module.exports = { normalizeDiagram, DiagramError, DESCRIPTION, CATALOG };
