import type { CadEnt } from '../catalog';
import { matchesAnyCadPattern, splitPatterns } from './cadPattern';

export interface Vec3 { x: number; y: number; z: number }

export interface LineIntersectionOptions {
  layerFilter?: string;
  types?: string;
  tolerance?: number;
  decimals?: number;
  prefix?: string;
  markerLayer?: string;
}

export interface LineIntersectionResult {
  points: Vec3[];
  count: number;
  table: { __type: 'DataTable'; rows: Record<string, string | number>[] };
  entities: CadEnt[];
  skipped: number;
  candidates: number;
}

interface AxisSource { handle: string; layer: string }
interface PointWithBulge extends Vec3 { bulge?: number }
interface SegmentPrimitive {
  kind: 'seg';
  owner: number;
  source: AxisSource;
  a: Vec3;
  b: Vec3;
  minX: number; maxX: number; minY: number; maxY: number;
}
interface ArcPrimitive {
  kind: 'arc';
  owner: number;
  source: AxisSource;
  cx: number; cy: number; r: number; z: number;
  startAngle: number;
  sweep: number;
  minX: number; maxX: number; minY: number; maxY: number;
}
type Primitive = SegmentPrimitive | ArcPrimitive;
interface Hit { x: number; y: number; z: number; sources: AxisSource[] }

const MAX_SEGMENTS = 20000;
const MAX_INTERSECTIONS = 5000;
const TAU = Math.PI * 2;

function finite(v: unknown, fallback = 0): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function readPoint(raw: unknown): PointWithBulge | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const x = finite(o.x, Number.NaN);
  const y = finite(o.y, Number.NaN);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y, z: finite(o.z, 0), bulge: finite(o.bulge, 0) };
}

function normalizeAngle(a: number): number {
  const x = a % TAU;
  return x < 0 ? x + TAU : x;
}

function makeSegment(owner: number, source: AxisSource, a: Vec3, b: Vec3, tol: number): SegmentPrimitive | null {
  if (Math.hypot(b.x - a.x, b.y - a.y) <= 1e-9) return null;
  return {
    kind: 'seg',
    owner, source, a, b,
    minX: Math.min(a.x, b.x) - tol, maxX: Math.max(a.x, b.x) + tol,
    minY: Math.min(a.y, b.y) - tol, maxY: Math.max(a.y, b.y) + tol,
  };
}

/** Convertit un segment de LWPOLYLINE en segment droit ou en arc exact selon le bulge DXF. */
function makePolylineEdge(
  owner: number, source: AxisSource, a: PointWithBulge, b: PointWithBulge, rawBulge: unknown, tol: number,
): Primitive | null {
  const bulge = finite(rawBulge, 0);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const chord = Math.hypot(dx, dy);
  if (chord <= 1e-9) return null;
  if (Math.abs(bulge) <= 1e-9) return makeSegment(owner, source, a, b, tol);

  const theta = 4 * Math.atan(bulge);
  const ux = dx / chord;
  const uy = dy / chord;
  const nx = -uy;
  const ny = ux;
  const offset = chord * (1 - bulge * bulge) / (4 * bulge);
  const cx = (a.x + b.x) / 2 + nx * offset;
  const cy = (a.y + b.y) / 2 + ny * offset;
  const r = Math.hypot(a.x - cx, a.y - cy);
  if (!(r > 1e-9) || !Number.isFinite(r)) return makeSegment(owner, source, a, b, tol);
  const startAngle = Math.atan2(a.y - cy, a.x - cx);
  return {
    kind: 'arc',
    owner, source, cx, cy, r,
    z: (a.z + b.z) / 2,
    startAngle,
    sweep: theta,
    minX: cx - r - tol, maxX: cx + r + tol,
    minY: cy - r - tol, maxY: cy + r + tol,
  };
}

function pointOnArc(arc: ArcPrimitive, x: number, y: number, tol: number): boolean {
  if (!(arc.r > 0)) return false;
  const angTol = Math.max(1e-9, tol / arc.r);
  const ang = Math.atan2(y - arc.cy, x - arc.cx);
  const delta = arc.sweep >= 0
    ? normalizeAngle(ang - arc.startAngle)
    : normalizeAngle(arc.startAngle - ang);
  const sweepAbs = Math.abs(arc.sweep);
  return delta <= sweepAbs + angTol || delta >= TAU - angTol;
}

function segmentIntersection(s1: SegmentPrimitive, s2: SegmentPrimitive, tol: number): Vec3 | null {
  const px = s1.a.x, py = s1.a.y;
  const rx = s1.b.x - px, ry = s1.b.y - py;
  const qx = s2.a.x, qy = s2.a.y;
  const sx = s2.b.x - qx, sy = s2.b.y - qy;
  const r2 = rx * rx + ry * ry;
  const s2Len = sx * sx + sy * sy;
  if (r2 <= 1e-18 || s2Len <= 1e-18) return null;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) <= 1e-10 * Math.sqrt(r2 * s2Len)) return null;
  const qpx = qx - px, qpy = qy - py;
  let t = (qpx * sy - qpy * sx) / denom;
  let u = (qpx * ry - qpy * rx) / denom;
  const mt = tol > 0 ? tol / Math.sqrt(r2) : 1e-9;
  const mu = tol > 0 ? tol / Math.sqrt(s2Len) : 1e-9;
  if (t < -mt - 1e-9 || t > 1 + mt + 1e-9 || u < -mu - 1e-9 || u > 1 + mu + 1e-9) return null;
  t = Math.max(0, Math.min(1, t));
  u = Math.max(0, Math.min(1, u));
  const z1 = s1.a.z + (s1.b.z - s1.a.z) * t;
  const z2 = s2.a.z + (s2.b.z - s2.a.z) * u;
  return { x: px + rx * t, y: py + ry * t, z: (z1 + z2) / 2 };
}

function segmentArcIntersections(seg: SegmentPrimitive, arc: ArcPrimitive, tol: number): Vec3[] {
  const dx = seg.b.x - seg.a.x;
  const dy = seg.b.y - seg.a.y;
  const a = dx * dx + dy * dy;
  if (a <= 1e-18) return [];
  const fx = seg.a.x - arc.cx;
  const fy = seg.a.y - arc.cy;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - arc.r * arc.r;
  const disc = b * b - 4 * a * c;
  const discEps = 1e-9 * a * Math.max(1, arc.r * arc.r);
  if (disc < -discEps) return [];
  const len = Math.sqrt(a);
  const mt = tol > 0 ? tol / len : 1e-9;
  const ts: number[] = [];
  if (disc <= discEps) {
    ts.push(-b / (2 * a));
  } else {
    const root = Math.sqrt(disc);
    ts.push((-b - root) / (2 * a), (-b + root) / (2 * a));
  }
  const out: Vec3[] = [];
  for (const t of ts) {
    if (t < -mt - 1e-9 || t > 1 + mt + 1e-9) continue;
    const tc = Math.max(0, Math.min(1, t));
    const x = seg.a.x + dx * tc;
    const y = seg.a.y + dy * tc;
    if (!pointOnArc(arc, x, y, tol)) continue;
    if (out.some(q => Math.hypot(q.x - x, q.y - y) <= Math.max(tol, 1e-9))) continue;
    const zLine = seg.a.z + (seg.b.z - seg.a.z) * tc;
    out.push({ x, y, z: (zLine + arc.z) / 2 });
  }
  return out;
}

function arcArcIntersections(a1: ArcPrimitive, a2: ArcPrimitive, tol: number): Vec3[] {
  const dx = a2.cx - a1.cx;
  const dy = a2.cy - a1.cy;
  const d = Math.hypot(dx, dy);
  const eps = 1e-9 * Math.max(1, a1.r, a2.r, d);
  if (d <= eps) return [];
  if (d > a1.r + a2.r + eps) return [];
  if (d < Math.abs(a1.r - a2.r) - eps) return [];
  const along = (a1.r * a1.r - a2.r * a2.r + d * d) / (2 * d);
  const h2 = a1.r * a1.r - along * along;
  if (h2 < -eps * Math.max(1, a1.r * a1.r)) return [];
  const h = h2 > 0 ? Math.sqrt(h2) : 0;
  const baseX = a1.cx + (dx * along) / d;
  const baseY = a1.cy + (dy * along) / d;
  const ox = (-dy / d) * h;
  const oy = (dx / d) * h;
  const candidates: { x: number; y: number }[] = h <= eps
    ? [{ x: baseX, y: baseY }]
    : [{ x: baseX + ox, y: baseY + oy }, { x: baseX - ox, y: baseY - oy }];
  const out: Vec3[] = [];
  const z = (a1.z + a2.z) / 2;
  for (const p of candidates) {
    if (!pointOnArc(a1, p.x, p.y, tol) || !pointOnArc(a2, p.x, p.y, tol)) continue;
    if (out.some(q => Math.hypot(q.x - p.x, q.y - p.y) <= Math.max(tol, 1e-9))) continue;
    out.push({ x: p.x, y: p.y, z });
  }
  return out;
}

function primitiveIntersections(p1: Primitive, p2: Primitive, tol: number): Vec3[] {
  if (p1.kind === 'seg' && p2.kind === 'seg') {
    const p = segmentIntersection(p1, p2, tol);
    return p ? [p] : [];
  }
  if (p1.kind === 'seg' && p2.kind === 'arc') return segmentArcIntersections(p1, p2, tol);
  if (p1.kind === 'arc' && p2.kind === 'seg') return segmentArcIntersections(p2, p1, tol);
  if (p1.kind === 'arc' && p2.kind === 'arc') return arcArcIntersections(p1, p2, tol);
  return [];
}

function addSource(hit: Hit, src: AxisSource): void {
  if (hit.sources.some(s => s.handle === src.handle && s.layer === src.layer)) return;
  if (hit.sources.length < 8) hit.sources.push(src);
}

/**
 * Détecte toutes les intersections entre les LINE / LWPOLYLINE sélectionnées.
 * Les arcs de polyligne (bulges DXF) sont résolus analytiquement (droite/arc, arc/arc).
 * Les segments d'une même entité ne sont jamais croisés entre eux ; les points multiples sont fusionnés
 * dans la tolérance ; les axes parallèles ou colinéaires ne produisent pas de point indéterminé.
 */
export function computeLineIntersections(entities: CadEnt[], opts: LineIntersectionOptions = {}): LineIntersectionResult {
  const list = Array.isArray(entities) ? entities : [];
  const tol = Math.max(0, finite(opts.tolerance, 0.001));
  const rawDigits = Math.trunc(finite(opts.decimals, 3));
  const digits = Math.max(0, Math.min(6, rawDigits));
  const factor = 10 ** digits;
  const layerFilter = String(opts.layerFilter ?? '').trim();
  const hasLayerFilter = splitPatterns(layerFilter).length > 0;
  const typeMode = String(opts.types ?? 'Lignes + polylignes').toLowerCase();
  const onlyLines = /^\s*lignes?\s+uniquement/.test(typeMode);
  const onlyPolys = /^\s*polylignes?\s+uniquement/.test(typeMode);

  const primitives: Primitive[] = [];
  let skipped = 0;
  let candidates = 0;
  let owner = 0;

  for (const e of list) {
    const type = String(e?.type || '').toUpperCase();
    const isLine = /^LINE$/.test(type);
    const isPoly = /POLYLINE$/.test(type);
    if (!isLine && !isPoly) { skipped++; continue; }
    if (onlyLines && !isLine) { skipped++; continue; }
    if (onlyPolys && !isPoly) { skipped++; continue; }
    if (hasLayerFilter && !matchesAnyCadPattern(String(e.layer || ''), layerFilter, { caseSensitive: false })) {
      skipped++; continue;
    }

    const src: AxisSource = { handle: String(e.handle || ''), layer: String(e.layer || '0') };
    const local: Primitive[] = [];
    const currentOwner = owner++;

    if (isLine) {
      const start = readPoint(e.start) || { x: finite(e.x), y: finite(e.y), z: finite(e.z) };
      let end = readPoint(e.end);
      if (!end) {
        const length = Math.max(0, finite(e.length));
        const rad = finite(e.rot) * Math.PI / 180;
        end = { x: start.x + Math.cos(rad) * length, y: start.y + Math.sin(rad) * length, z: start.z };
      }
      const seg = makeSegment(currentOwner, src, start, end, tol);
      if (seg) local.push(seg);
    } else {
      const pts = (Array.isArray(e.points) ? e.points : [])
        .map(p => readPoint(p))
        .filter((p): p is PointWithBulge => Boolean(p));
      if (pts.length >= 2) {
        const closed = e.closed === true;
        const edgeCount = closed ? pts.length : pts.length - 1;
        for (let i = 0; i < edgeCount; i++) {
          const p1 = pts[i];
          const p2 = pts[(i + 1) % pts.length];
          const edge = makePolylineEdge(currentOwner, src, p1, p2, p1.bulge, tol);
          if (edge) local.push(edge);
        }
      }
    }

    if (!local.length) { skipped++; continue; }
    candidates++;
    primitives.push(...local);
    if (primitives.length > MAX_SEGMENTS) {
      throw new Error(`Trop de segments à analyser (${primitives.length} > ${MAX_SEGMENTS}) : limitez la sélection ou le calque.`);
    }
  }

  if (!list.length) throw new Error('Aucune entité fournie : sélectionnez des lignes ou polylignes.');
  if (!candidates) {
    throw new Error(hasLayerFilter
      ? `Aucune ligne ou polyligne retenue après filtrage des calques « ${layerFilter} ».`
      : 'Aucune ligne ou polyligne exploitable dans la sélection.');
  }

  const hits: Hit[] = [];
  const mergeTol = Math.max(tol, 1e-6);
  primitives.sort((a, b) => a.minX - b.minX);
  for (let i = 0; i < primitives.length; i++) {
    const s1 = primitives[i];
    for (let j = i + 1; j < primitives.length; j++) {
      const s2 = primitives[j];
      if (s2.minX > s1.maxX) break;
      if (s1.owner === s2.owner) continue;
      if (s1.maxY < s2.minY || s2.maxY < s1.minY) continue;
      const foundPoints = primitiveIntersections(s1, s2, tol);
      for (const p of foundPoints) {
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
        let found: Hit | null = null;
        for (const h of hits) {
          if (Math.hypot(h.x - p.x, h.y - p.y) <= mergeTol) { found = h; break; }
        }
        if (found) {
          addSource(found, s1.source);
          addSource(found, s2.source);
        } else {
          if (hits.length >= MAX_INTERSECTIONS) {
            throw new Error(`Trop d’intersections détectées (> ${MAX_INTERSECTIONS}) : filtrez par calque ou limitez la sélection.`);
          }
          hits.push({ x: p.x, y: p.y, z: p.z, sources: [s1.source, s2.source] });
        }
      }
    }
  }

  if (!hits.length) {
    throw new Error('Aucune intersection détectée entre les lignes/polylignes sélectionnées (axes parallèles ou disjoints).');
  }

  const roundCoord = (v: number) => {
    const r = Math.round(v * factor) / factor;
    return r === 0 ? 0 : r;
  };
  const rounded = hits.map(h => ({
    x: roundCoord(h.x), y: roundCoord(h.y), z: roundCoord(h.z),
    sources: h.sources,
  }));
  rounded.sort((a, b) => (b.y - a.y) || (a.x - b.x) || (a.z - b.z));

  const prefix = String(opts.prefix ?? 'POT-');
  const markerLayer = String(opts.markerLayer || 'AXES-POTEAUX');
  const pad = Math.max(2, String(rounded.length).length);
  const labels = rounded.map((_, i) => `${prefix}${String(i + 1).padStart(pad, '0')}`);

  const rows = rounded.map((p, i) => {
    const a = p.sources[0] || { handle: '', layer: '' };
    const b = p.sources.find(s => s.handle !== a.handle || s.layer !== a.layer) || p.sources[0] || a;
    return {
      'N°': i + 1,
      'Repère': labels[i],
      X: p.x,
      Y: p.y,
      Z: p.z,
      'Calque A': a.layer,
      'Calque B': b.layer,
    };
  });

  const points: Vec3[] = rounded.map(p => ({ x: p.x, y: p.y, z: p.z }));
  const markers: CadEnt[] = rounded.map((p, i) => ({
    handle: `IX${String(i + 1).padStart(4, '0')}`,
    type: 'POINT',
    layer: markerLayer,
    x: p.x, y: p.y, z: p.z,
    length: 0, area: 0,
    color: '#fb923c',
    lt: 'Continuous',
    mark: labels[i],
    rot: 0,
  }));

  return {
    points,
    count: points.length,
    table: { __type: 'DataTable', rows },
    entities: markers,
    skipped,
    candidates,
  };
}
