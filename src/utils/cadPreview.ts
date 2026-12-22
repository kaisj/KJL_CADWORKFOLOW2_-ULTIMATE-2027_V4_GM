import type { CadEnt, LayerRow } from '../catalog';

export interface CadPoint2 {
  x: number;
  y: number;
}

export interface CadBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface CadPreviewPrimitive {
  kind: 'path' | 'text';
  handle: string;
  type: string;
  layer: string;
  color: string;
  highlighted: boolean;
  strokeWidth: number;
  dash?: string;
  d?: string;
  x?: number;
  y?: number;
  text?: string;
  fontSize?: number;
  rotate?: number;
  anchor?: 'start' | 'middle' | 'end';
  title: string;
}

export interface CadPreviewScene {
  width: number;
  height: number;
  bounds: CadBounds;
  geometryBounds: CadBounds | null;
  docBounds: CadBounds | null;
  label: string;
  hasGeometry: boolean;
  visibleCount: number;
  hiddenCount: number;
  primitives: CadPreviewPrimitive[];
}

export interface CadPreviewOptions {
  width?: number;
  height?: number;
  padding?: number;
  highlighted?: Set<string>;
  layers?: LayerRow[];
  extentsMin?: { x?: number; y?: number } | null;
  extentsMax?: { x?: number; y?: number } | null;
  units?: string;
  showAnnotations?: boolean;
}

interface Vertex extends CadPoint2 {
  bulge?: number;
}

interface ArcGeometry {
  cx: number;
  cy: number;
  radius: number;
  startRad: number;
  sweepRad: number;
  sweepDeg: number;
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function fmtNum(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) || rounded === 0 ? '0' : String(rounded);
}

function point(x: number, y: number): string {
  return `${fmtNum(x)} ${fmtNum(y)}`;
}

export function formatCadCoord(value: number): string {
  if (!Number.isFinite(value)) return '?';
  const factor = Math.abs(value) >= 1000 ? 10 : 100;
  const rounded = Math.round(value * factor) / factor;
  if (Object.is(rounded, -0) || rounded === 0) return '0';
  return String(rounded);
}

export function shortUnitsLabel(units?: string): string {
  const raw = (units || '').trim();
  if (!raw) return 'unités';
  const paren = raw.match(/\(([^)]+)\)/);
  if (paren && paren[1].trim()) return paren[1].trim().toLowerCase();
  const aliases: Record<string, string> = {
    millimeters: 'mm', millimeter: 'mm', millimetres: 'mm', millimetre: 'mm',
    centimeters: 'cm', centimeter: 'cm', centimetres: 'cm', centimetre: 'cm',
    meters: 'm', meter: 'm', metres: 'm', metre: 'm',
    kilometers: 'km', kilometer: 'km', inches: 'in', inch: 'in', feet: 'ft', foot: 'ft',
    unitless: 'unités', none: 'unités',
  };
  return aliases[raw.toLowerCase()] || raw;
}

function emptyBounds(): CadBounds {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}

function isBoundsValid(b: CadBounds | null): b is CadBounds {
  return Boolean(b && Number.isFinite(b.minX) && Number.isFinite(b.minY) && Number.isFinite(b.maxX) && Number.isFinite(b.maxY)
    && b.maxX >= b.minX && b.maxY >= b.minY);
}

function extendBounds(bounds: CadBounds, x: number, y: number): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  if (x < bounds.minX) bounds.minX = x;
  if (x > bounds.maxX) bounds.maxX = x;
  if (y < bounds.minY) bounds.minY = y;
  if (y > bounds.maxY) bounds.maxY = y;
}

function mergeBounds(a: CadBounds, b: CadBounds): CadBounds {
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

function normalizeFrame(bounds: CadBounds): CadBounds {
  let { minX, minY, maxX, maxY } = bounds;
  const width = maxX - minX;
  const height = maxY - minY;
  if (width < 1e-6 && height < 1e-6) {
    return { minX: minX - 10, minY: minY - 10, maxX: maxX + 10, maxY: maxY + 10 };
  }
  if (width < 1e-6) {
    const pad = Math.max(height * 0.5, 1);
    minX -= pad;
    maxX += pad;
  }
  if (height < 1e-6) {
    const pad = Math.max(width * 0.5, 1);
    minY -= pad;
    maxY += pad;
  }
  return { minX, minY, maxX, maxY };
}

function readBounds(raw: CadEnt['bounds']): CadBounds | null {
  if (!raw || !raw.min || !raw.max) return null;
  const minX = num(raw.min.x);
  const minY = num(raw.min.y);
  const maxX = num(raw.max.x);
  const maxY = num(raw.max.y);
  if (minX === null || minY === null || maxX === null || maxY === null) return null;
  const b = { minX, minY, maxX, maxY };
  return isBoundsValid(b) ? b : null;
}

function readDocBounds(
  extentsMin?: { x?: number; y?: number } | null,
  extentsMax?: { x?: number; y?: number } | null,
): CadBounds | null {
  if (!extentsMin || !extentsMax) return null;
  const minX = num(extentsMin.x);
  const minY = num(extentsMin.y);
  const maxX = num(extentsMax.x);
  const maxY = num(extentsMax.y);
  if (minX === null || minY === null || maxX === null || maxY === null) return null;
  if (maxX < minX || maxY < minY) return null;
  if (maxX - minX < 1e-6 && maxY - minY < 1e-6) return null;
  return { minX, minY, maxX, maxY };
}

function getVertices(e: CadEnt): Vertex[] {
  if (!Array.isArray(e.points)) return [];
  const out: Vertex[] = [];
  for (const p of e.points) {
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
      out.push({
        x: p.x,
        y: p.y,
        ...(typeof p.bulge === 'number' && Number.isFinite(p.bulge) ? { bulge: p.bulge } : {}),
      });
    }
  }
  return out;
}

function getRadius(e: CadEnt): number | null {
  const explicit = num(e.radius);
  if (explicit !== null && explicit > 0) return explicit;
  const area = num(e.area);
  if (area !== null && area > 0) {
    const derived = Math.sqrt(area / Math.PI);
    if (Number.isFinite(derived) && derived > 0) return derived;
  }
  return null;
}

function getLineSegment(e: CadEnt): [CadPoint2, CadPoint2] | null {
  const sx = num(e.start?.x), sy = num(e.start?.y);
  const ex = num(e.end?.x), ey = num(e.end?.y);
  if (sx !== null && sy !== null && ex !== null && ey !== null) {
    return [{ x: sx, y: sy }, { x: ex, y: ey }];
  }
  const x = num(e.x), y = num(e.y);
  if (x === null || y === null) return null;
  const length = Math.abs(num(e.length) ?? 0);
  const angle = (num(e.rot) ?? 0) * Math.PI / 180;
  return [{ x, y }, { x: x + length * Math.cos(angle), y: y + length * Math.sin(angle) }];
}

function getArcGeometry(e: CadEnt): ArcGeometry | null {
  const radius = getRadius(e);
  const cx = num(e.cx), cy = num(e.cy);
  const startDeg = num(e.startAngle), endDeg = num(e.endAngle);
  if (radius === null || radius <= 0 || cx === null || cy === null || startDeg === null || endDeg === null) return null;
  let sweepDeg = endDeg - startDeg;
  while (sweepDeg <= 1e-9) sweepDeg += 360;
  while (sweepDeg > 360 + 1e-9) sweepDeg -= 360;
  return {
    cx,
    cy,
    radius,
    startRad: startDeg * Math.PI / 180,
    sweepRad: sweepDeg * Math.PI / 180,
    sweepDeg,
  };
}

function sampleBulgeArc(p1: CadPoint2, p2: CadPoint2, bulge: number, segments = 20): CadPoint2[] {
  if (!Number.isFinite(bulge) || Math.abs(bulge) < 1e-9) return [p1, p2];
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-12) return [p1];
  const theta = 4 * Math.atan(bulge);
  const tanHalf = Math.tan(theta / 2);
  const h = Number.isFinite(tanHalf) && Math.abs(tanHalf) > 1e-12 ? (chord / 2) / tanHalf : 0;
  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;
  const nx = -dy / chord;
  const ny = dx / chord;
  const cx = mx + nx * h;
  const cy = my + ny * h;
  const radius = Math.hypot(p1.x - cx, p1.y - cy);
  const start = Math.atan2(p1.y - cy, p1.x - cx);
  const out: CadPoint2[] = [];
  for (let i = 0; i <= segments; i++) {
    const angle = start + theta * (i / segments);
    out.push({ x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) });
  }
  return out;
}

function getEntityBounds(e: CadEnt): CadBounds | null {
  const explicit = readBounds(e.bounds);
  const bounds = explicit ? { ...explicit } : null;
  const target = bounds ?? emptyBounds();
  const addPoint = (x: number, y: number) => extendBounds(target, x, y);
  const addRect = (minX: number, minY: number, maxX: number, maxY: number) => {
    addPoint(minX, minY);
    addPoint(maxX, maxY);
  };
  const baseX = num(e.x), baseY = num(e.y);
  if (baseX !== null && baseY !== null) addPoint(baseX, baseY);

  const type = (e.type || '').toUpperCase();
  if (type === 'LINE') {
    const seg = getLineSegment(e);
    if (seg) seg.forEach(p => addPoint(p.x, p.y));
  } else if (type === 'LWPOLYLINE' || type === 'POLYLINE') {
    const verts = getVertices(e);
    if (verts.length >= 2) {
      verts.forEach(p => addPoint(p.x, p.y));
      const closed = Boolean(e.closed);
      const segments = closed ? verts.length : verts.length - 1;
      for (let i = 0; i < segments; i++) {
        const p1 = verts[i];
        const p2 = verts[(i + 1) % verts.length];
        const bulge = p1.bulge ?? 0;
        if (Math.abs(bulge) > 1e-9) sampleBulgeArc(p1, p2, bulge, 18).forEach(p => addPoint(p.x, p.y));
      }
    }
  } else if (type === 'CIRCLE') {
    const radius = getRadius(e);
    if (radius !== null && baseX !== null && baseY !== null) {
      addRect(baseX - radius, baseY - radius, baseX + radius, baseY + radius);
    }
  } else if (type === 'ARC') {
    const arc = getArcGeometry(e);
    if (arc) {
      for (let i = 0; i <= 24; i++) {
        const angle = arc.startRad + arc.sweepRad * (i / 24);
        addPoint(arc.cx + arc.radius * Math.cos(angle), arc.cy + arc.radius * Math.sin(angle));
      }
    }
  } else if ((type === 'TEXT' || type === 'MTEXT') && !explicit) {
    const h = num(e.hText) ?? 0;
    const text = (e.text || ' ').trim() || ' ';
    if (h > 0 && baseX !== null && baseY !== null) {
      const width = text.length * h * 0.62;
      const rot = (num(e.rot) ?? 0) * Math.PI / 180;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      for (const [lx, ly] of [[0, 0], [width, 0], [width, h], [0, h]]) {
        addPoint(baseX + lx * cos - ly * sin, baseY + lx * sin + ly * cos);
      }
    }
  } else if (type === 'DIMENSION' && !explicit && baseX !== null && baseY !== null) {
    const len = Math.max(20, Math.min(Math.abs(num(e.length) ?? 0) || 120, 300));
    addPoint(baseX + len, baseY);
  }

  if (!isBoundsValid(target)) return null;
  return target;
}

function circlePath(cx: number, cy: number, radius: number): string {
  const r = Math.max(radius, 0.6);
  return `M${point(cx - r, cy)}A${fmtNum(r)} ${fmtNum(r)} 0 1 1 ${point(cx + r, cy)}A${fmtNum(r)} ${fmtNum(r)} 0 1 1 ${point(cx - r, cy)}Z`;
}

function pointMarkerPath(x: number, y: number, size = 2.5): string {
  return `M${point(x - size, y)}L${point(x + size, y)}M${point(x, y - size)}L${point(x, y + size)}`;
}

function rectPathWorld(b: CadBounds, tx: (x: number) => number, ty: (y: number) => number): string {
  const x1 = tx(b.minX);
  const x2 = tx(b.maxX);
  const yTop = ty(b.maxY);
  const yBottom = ty(b.minY);
  return `M${point(x1, yTop)}L${point(x2, yTop)}L${point(x2, yBottom)}L${point(x1, yBottom)}Z`;
}

function polylinePath(
  verts: Vertex[],
  closed: boolean,
  tx: (x: number) => number,
  ty: (y: number) => number,
  scale: number,
): string {
  const first = verts[0];
  let d = `M${point(tx(first.x), ty(first.y))}`;
  const segments = closed ? verts.length : verts.length - 1;
  for (let i = 0; i < segments; i++) {
    const p1 = verts[i];
    const p2 = verts[(i + 1) % verts.length];
    const sx = tx(p2.x);
    const sy = ty(p2.y);
    const bulge = p1.bulge ?? 0;
    if (Math.abs(bulge) > 1e-9) {
      const chord = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const radius = chord * (1 + bulge * bulge) / (4 * Math.abs(bulge));
      const theta = 4 * Math.atan(bulge);
      const largeArc = Math.abs(theta) > Math.PI ? 1 : 0;
      const sweep = bulge > 0 ? 0 : 1;
      const rpx = Math.max(radius * scale, 0.6);
      d += `A${fmtNum(rpx)} ${fmtNum(rpx)} 0 ${largeArc} ${sweep} ${point(sx, sy)}`;
    } else {
      d += `L${point(sx, sy)}`;
    }
  }
  if (closed) d += 'Z';
  return d;
}

function entityTitle(e: CadEnt): string {
  return `${e.handle} · ${e.type} · ${e.layer}${e.block ? ' · ' + e.block : ''}${e.mark ? ' · MARK=' + e.mark : ''}`;
}

export function buildCadPreviewScene(entities: CadEnt[], options: CadPreviewOptions = {}): CadPreviewScene {
  const width = options.width ?? 324;
  const height = options.height ?? 168;
  const padding = options.padding ?? 12;
  const highlighted = options.highlighted ?? new Set<string>();
  const showAnnotations = options.showAnnotations ?? true;

  const hiddenLayers = new Set<string>();
  for (const layer of options.layers ?? []) {
    if (!layer.on || layer.frozen) hiddenLayers.add(String(layer.name || '').toLowerCase());
  }
  const visible: CadEnt[] = [];
  let hiddenCount = 0;
  for (const e of entities) {
    if (hiddenLayers.has(String(e.layer || '').toLowerCase())) hiddenCount++;
    else visible.push(e);
  }

  let geometryBounds: CadBounds | null = null;
  for (const e of visible) {
    const b = getEntityBounds(e);
    if (!b) continue;
    geometryBounds = geometryBounds ? mergeBounds(geometryBounds, b) : b;
  }
  const docBounds = readDocBounds(options.extentsMin, options.extentsMax);
  const displayBounds = geometryBounds && docBounds
    ? mergeBounds(geometryBounds, docBounds)
    : (docBounds || geometryBounds);
  const frame = normalizeFrame(displayBounds ?? { minX: 0, minY: 0, maxX: 100, maxY: 100 });
  const worldW = Math.max(frame.maxX - frame.minX, 1e-9);
  const worldH = Math.max(frame.maxY - frame.minY, 1e-9);
  const availW = Math.max(width - padding * 2, 10);
  const availH = Math.max(height - padding * 2, 10);
  const scale = Math.min(availW / worldW, availH / worldH);
  const offsetX = padding + (availW - worldW * scale) / 2;
  const offsetY = padding + (availH - worldH * scale) / 2;
  const tx = (x: number) => offsetX + (x - frame.minX) * scale;
  const ty = (y: number) => offsetY + (frame.maxY - y) * scale;

  const units = shortUnitsLabel(options.units);
  const label = displayBounds
    ? `EXTMIN (${formatCadCoord(displayBounds.minX)},${formatCadCoord(displayBounds.minY)}) — EXTMAX (${formatCadCoord(displayBounds.maxX)},${formatCadCoord(displayBounds.maxY)}) · ${units}`
    : `Aucune géométrie DWG · ${units}`;

  const primitives: CadPreviewPrimitive[] = [];
  const ordered = [...visible].sort((a, b) => Number(highlighted.has(a.handle)) - Number(highlighted.has(b.handle)));

  for (const e of ordered) {
    const type = (e.type || '').toUpperCase();
    const hl = highlighted.has(e.handle);
    const color = e.color || '#38bdf8';
    const strokeWidth = hl ? 2.4 : 1.15;
    const title = entityTitle(e);
    const explicit = readBounds(e.bounds);
    const pushPath = (d: string, sw = strokeWidth, dash?: string) => {
      primitives.push({
        kind: 'path', handle: e.handle, type: e.type, layer: e.layer, color, highlighted: hl,
        strokeWidth: sw, ...(dash ? { dash } : {}), d, title,
      });
    };
    const pushText = (
      text: string,
      x: number,
      y: number,
      fontSize: number,
      rotate = 0,
      anchor: 'start' | 'middle' | 'end' = 'start',
    ) => {
      primitives.push({
        kind: 'text', handle: e.handle, type: e.type, layer: e.layer, color, highlighted: hl,
        strokeWidth: 0, x, y, text, fontSize, rotate, anchor, title,
      });
    };
    const baseX = num(e.x), baseY = num(e.y);
    const px = baseX !== null ? tx(baseX) : null;
    const py = baseY !== null ? ty(baseY) : null;

    if (type === 'LINE') {
      const seg = getLineSegment(e);
      if (seg) {
        const x1 = tx(seg[0].x), y1 = ty(seg[0].y);
        const x2 = tx(seg[1].x), y2 = ty(seg[1].y);
        if (Math.hypot(x2 - x1, y2 - y1) < 0.5) pushPath(pointMarkerPath(x1, y1), 1.1);
        else pushPath(`M${point(x1, y1)}L${point(x2, y2)}`);
      } else if (px !== null && py !== null) {
        pushPath(pointMarkerPath(px, py), 1.1);
      }
    } else if (type === 'LWPOLYLINE' || type === 'POLYLINE') {
      const verts = getVertices(e);
      if (verts.length >= 2) {
        pushPath(polylinePath(verts, Boolean(e.closed), tx, ty, scale));
      } else if (explicit) {
        pushPath(rectPathWorld(explicit, tx, ty), 1);
      } else if (px !== null && py !== null) {
        pushPath(pointMarkerPath(px, py), 1.1);
      }
    } else if (type === 'CIRCLE') {
      const radius = getRadius(e);
      if (radius !== null && baseX !== null && baseY !== null) {
        pushPath(circlePath(tx(baseX), ty(baseY), radius * scale));
      } else if (explicit) {
        pushPath(rectPathWorld(explicit, tx, ty), 1, '3 2');
      } else if (px !== null && py !== null) {
        pushPath(pointMarkerPath(px, py), 1.1);
      }
    } else if (type === 'ARC') {
      const arc = getArcGeometry(e);
      if (arc) {
        const startX = tx(arc.cx + arc.radius * Math.cos(arc.startRad));
        const startY = ty(arc.cy + arc.radius * Math.sin(arc.startRad));
        const endAngle = arc.startRad + arc.sweepRad;
        const endX = tx(arc.cx + arc.radius * Math.cos(endAngle));
        const endY = ty(arc.cy + arc.radius * Math.sin(endAngle));
        const rpx = Math.max(arc.radius * scale, 0.6);
        const largeArc = arc.sweepDeg > 180 ? 1 : 0;
        pushPath(`M${point(startX, startY)}A${fmtNum(rpx)} ${fmtNum(rpx)} 0 ${largeArc} 0 ${point(endX, endY)}`);
      } else if (explicit) {
        pushPath(rectPathWorld(explicit, tx, ty), 1, '3 2');
      } else if (px !== null && py !== null) {
        pushPath(pointMarkerPath(px, py), 1.1);
      }
    } else if (type === 'INSERT') {
      if (explicit) pushPath(rectPathWorld(explicit, tx, ty), 0.8, '3 2');
      if (px !== null && py !== null) {
        const s = 4.2;
        pushPath(pointMarkerPath(px, py, s), 1.25);
        pushPath(`M${point(px, py - s * 0.85)}L${point(px + s * 0.85, py)}L${point(px, py + s * 0.85)}L${point(px - s * 0.85, py)}Z`, 1.05);
        if ((showAnnotations || hl) && e.block) pushText(e.block, px + 6, py - 4, 7.5);
      }
    } else if (type === 'TEXT' || type === 'MTEXT') {
      const raw = (e.text || '').trim() || (showAnnotations ? '∅ vide' : '');
      if (raw && px !== null && py !== null) {
        const h = num(e.hText) ?? 0;
        const fontSize = Math.max(7, Math.min(15, h > 0 ? h * scale : 8));
        const clipped = raw.length > 64 ? `${raw.slice(0, 61)}…` : raw;
        pushText(clipped, px, py, fontSize, -(num(e.rot) ?? 0));
      } else if (px !== null && py !== null) {
        pushPath(pointMarkerPath(px, py, 1.8), 1);
      }
    } else if (type === 'DIMENSION') {
      if (explicit) {
        const x1 = tx(explicit.minX), x2 = tx(explicit.maxX);
        const yTop = ty(explicit.maxY), yBottom = ty(explicit.minY);
        pushPath(
          `M${point(x1, yBottom)}L${point(x2, yBottom)}M${point(x1, yBottom - 3)}L${point(x1, yBottom + 3)}M${point(x2, yBottom - 3)}L${point(x2, yBottom + 3)}`,
          1,
        );
        if (e.text) pushText(e.text, (x1 + x2) / 2, yTop - 2, 7.5, 0, 'middle');
      } else if (baseX !== null && baseY !== null) {
        const len = Math.max(20, Math.min(Math.abs(num(e.length) ?? 0) || 120, 300));
        const x1 = tx(baseX), x2 = tx(baseX + len), yy = ty(baseY);
        pushPath(
          `M${point(x1, yy)}L${point(x2, yy)}M${point(x1, yy - 3)}L${point(x1, yy + 3)}M${point(x2, yy - 3)}L${point(x2, yy + 3)}`,
          1.1,
        );
        if (e.text) pushText(e.text, (x1 + x2) / 2, yy - 4, 8, 0, 'middle');
      }
    } else if (explicit) {
      pushPath(rectPathWorld(explicit, tx, ty), 0.9, '3 2');
    } else if (px !== null && py !== null) {
      pushPath(pointMarkerPath(px, py, 2.2), 1);
    }
  }

  return {
    width,
    height,
    bounds: frame,
    geometryBounds,
    docBounds,
    label,
    hasGeometry: Boolean(geometryBounds),
    visibleCount: visible.length,
    hiddenCount,
    primitives,
  };
}
