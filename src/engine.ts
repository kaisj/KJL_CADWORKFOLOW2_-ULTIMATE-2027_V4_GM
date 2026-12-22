import { BLOCK_ROWS, CadEnt, DOCUMENT, INITIAL_LAYERS, LayerRow, nodeDef } from './catalog';
import {
  BrickTrace, NodeBrick, applyBricksToEntities, applyPostBricksToOutputs, brickDef,
  compileBricksToBridgeOptions, compileBricksToPipelinePayload, formatAcadPrompt, getRetryConfig,
  makeBrick,
} from './bricks';
import type { BridgeSettings } from './bridge/acadMatrix';
import { BridgeCallResult, callFlaskDeployer, callLiveEndpoint, downloadXlsxFromBackend, mapDtoToCadEnt, sanitizeXlsxFilename } from './bridge/bridgeClient';
import { runRealBridgeTestSuite } from './bridge/realBridgeVerifier';
import { hasWildcard, matchesAnyCadPattern } from './utils/cadPattern';
import { decodeColorValue, layerAutoCreateColorPayload, layerColorPayload } from './utils/colorValue';
import { compileUserRegex } from './utils/safeRegex';
import { computeLineIntersections } from './utils/intersections';
import {
  type GridAxisScheme, type GridTaggingResultDetail, applyGridTaggingResult, buildGridAxesPlan,
  formatGridAxisLabel, gridConfigFromParams,
} from './utils/gridAxes';
import { normalizeDataTable } from './utils/tableData';
import type { LiveBlockRow } from './bridge/bridgeClient';
import {
  type SequenceTargetKind, compileSequenceToBridgePayload, expandTargetList,
  parseSequenceSteps, runAtomicForEachList, runAtomicSequence,
} from './utils/sequenceChain';
import type { SubWorkflowDef } from './utils/subWorkflows';

export type ExecSource = 'live-direct' | 'live-flask' | 'local-core' | 'demo';

export interface WNode {
  id: string; defId: string; x: number; y: number;
  params: Record<string, string | number | boolean>;
  bricks?: NodeBrick[];
  brickTraces?: BrickTrace[];
  bricksCollapsed?: boolean;
  breakpoint?: boolean;
  execSource?: ExecSource;
  lastPrompt?: string;
  state: 'idle' | 'ready' | 'running' | 'success' | 'warning' | 'error' | 'skipped';
  outputs: Record<string, unknown>; inputs: Record<string, unknown>;
  ms?: number; error?: string;
}
export interface WEdge { id: string; from: string; fromPort: string; to: string; toPort: string }

export const asEnts = (v: unknown): CadEnt[] => {
  if (Array.isArray(v)) return v.filter(x => x && typeof x === 'object' && 'handle' in (x as object)) as CadEnt[];
  if (v && typeof v === 'object' && Array.isArray((v as { entities?: unknown }).entities)) return (v as { entities: CadEnt[] }).entities;
  if (v && typeof v === 'object' && 'handle' in (v as object)) return [v as CadEnt];
  return [];
};
export const asList = (v: unknown): unknown[] => Array.isArray(v) ? v : v == null || v === '' ? [] : [v];
const num = (v: unknown, d = 0): number => (typeof v === 'number' && isFinite(v) ? v : v != null && String(v).trim() !== '' && !isNaN(Number(v)) ? Number(v) : d);

function pickAutoCreateLayerColor(
  prm: Record<string, unknown>,
  bOpts: Record<string, unknown>,
): { layerColorIndex: number; layerTrueColor?: string } {
  if (prm.layerColor !== undefined && String(prm.layerColor).trim() !== '') {
    return layerAutoCreateColorPayload(prm.layerColor);
  }
  if (bOpts.layerColorIndex !== undefined) {
    const aci = Math.max(0, Math.min(256, Math.round(num(bOpts.layerColorIndex, 7))));
    const tc = typeof bOpts.layerTrueColor === 'string' && bOpts.layerTrueColor.trim() ? bOpts.layerTrueColor.trim() : undefined;
    return tc ? { layerColorIndex: aci, layerTrueColor: tc } : { layerColorIndex: aci };
  }
  return layerAutoCreateColorPayload('aci:7');
}
const pt = (v: unknown, fallback = { x: 250, y: 180, z: 0 }) => {
  if (v && typeof v === 'object' && 'x' in (v as object)) { const o = v as { x: number; y: number; z?: number }; return { x: num(o.x), y: num(o.y), z: num(o.z) }; }
  if (typeof v === 'string') { const m = v.match(/-?\d+(\.\d+)?/g); if (m && m.length >= 2) return { x: +m[0], y: +m[1], z: +(m[2] || 0) }; }
  return fallback;
};
const sel = (list: CadEnt[]) => ({ __type: 'SelectionSet', entities: list, count: list.length });
const isObj = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v));

interface BlockRenameConfig {
  prefix: string; suffix: string; start: number; padding: number;
  scale: number; rotation: number; offsetX: number; offsetY: number;
}
function readBlockRenameConfig(prm: Record<string, string | number | boolean>): BlockRenameConfig {
  const scale = num(prm.scale, 1);
  if (!(scale > 0)) throw new Error('Facteur d’échelle invalide : saisissez une valeur > 0.');
  return {
    prefix: String(prm.prefix ?? 'BLOC-'),
    suffix: String(prm.suffix ?? ''),
    start: Math.trunc(num(prm.start, 1)),
    padding: Math.max(1, Math.min(8, Math.trunc(num(prm.padding, 2)))),
    scale,
    rotation: num(prm.rotation, 0),
    offsetX: num(prm.offsetX, 0),
    offsetY: num(prm.offsetY, 0),
  };
}
function formatBlockRename(cfg: BlockRenameConfig, index: number): string {
  return `${cfg.prefix}${String(cfg.start + index).padStart(cfg.padding, '0')}${cfg.suffix}`;
}
interface TargetPoint { x: number; y: number; z: number }
type AxisOrientation = 'V' | 'H' | 'D' | 'I';
interface PointMeta { orientation?: AxisOrientation; side?: string; handle?: string; axisId?: string; axisCoord?: number }
interface TargetPointDetail extends TargetPoint {
  orientation: AxisOrientation;
  side: string;
  handle?: string;
  axisId?: string;
  axisCoord?: number;
}
interface TargetEntry { point: TargetPoint; meta: PointMeta }
interface BlockPlanItem {
  point: TargetPoint;
  label?: string;
  attrs?: Record<string, string>;
  rotation?: number;
  orientation?: AxisOrientation;
  side?: string;
}
interface AxisGroup {
  orientation: 'V' | 'H';
  axisId?: string;
  coord: number;
  coordSum: number;
  coordCount: number;
  explicitCoord: boolean;
  firstIndex: number;
  indexes: number[];
}

function readTargetVec(raw: unknown): TargetPoint | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (o.x === undefined || o.y === undefined) return null;
  const x = num(o.x, Number.NaN);
  const y = num(o.y, Number.NaN);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y, z: num(o.z, 0) };
}

function readPointMeta(raw: unknown): PointMeta {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const o = raw as Record<string, unknown>;
  const hiddenRaw = o.__axisMeta;
  const hidden = hiddenRaw && typeof hiddenRaw === 'object' && !Array.isArray(hiddenRaw)
    ? hiddenRaw as Record<string, unknown>
    : {};
  const field = (key: string): unknown => (o[key] !== undefined ? o[key] : hidden[key]);
  const rawOrient = String(field('orientation') ?? field('axisOrientation') ?? field('axis') ?? '').trim().toUpperCase();
  let orientation: AxisOrientation | undefined;
  if (rawOrient === 'V' || rawOrient.includes('VERT')) orientation = 'V';
  else if (rawOrient === 'H' || rawOrient.includes('HORIZ')) orientation = 'H';
  else if (rawOrient === 'I') orientation = 'I';
  else if (rawOrient === 'D') orientation = 'D';
  const side = typeof field('side') === 'string' && String(field('side')).trim() ? String(field('side')).trim() : undefined;
  const handle = typeof field('handle') === 'string' && String(field('handle')).trim() ? String(field('handle')).trim() : undefined;
  const rawAxisId = field('axisId') ?? field('entityId') ?? field('sourceId');
  const axisId = typeof rawAxisId === 'string' && rawAxisId.trim() ? rawAxisId.trim() : undefined;
  const rawAxisCoord = field('axisCoord');
  const axisCoord = rawAxisCoord === undefined || rawAxisCoord === null || rawAxisCoord === ''
    ? undefined
    : num(rawAxisCoord, Number.NaN);
  return {
    ...(orientation ? { orientation } : {}),
    ...(side ? { side } : {}),
    ...(handle ? { handle } : {}),
    ...(axisId ? { axisId } : {}),
    ...(axisCoord !== undefined && Number.isFinite(axisCoord) ? { axisCoord } : {}),
  };
}

// Métadonnées non énumérables : les points restent strictement {x,y,z} pour les nœuds et tests existants.
function withPointMeta(point: TargetPoint, meta: PointMeta): TargetPoint {
  try {
    Object.defineProperty(point, '__axisMeta', { value: meta, enumerable: false, configurable: true, writable: true });
  } catch { /* ignore */ }
  return point;
}

const AXIS_ANGLE_TOLERANCE_DEG = 5;

function axisOrientationFromDelta(dx: number, dy: number, tolDeg = AXIS_ANGLE_TOLERANCE_DEG): AxisOrientation {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (Math.hypot(ax, ay) <= 1e-9) return 'D';
  const deg = Math.atan2(ay, ax) * 180 / Math.PI;
  if (Math.abs(90 - deg) <= tolDeg) return 'V';
  if (deg <= tolDeg) return 'H';
  return 'D';
}

function axisOrientationFromPoints(pts: TargetPoint[]): AxisOrientation {
  if (pts.length < 2) return 'D';
  let minX = pts[0].x, maxX = pts[0].x, minY = pts[0].y, maxY = pts[0].y;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return axisOrientationFromDelta(maxX - minX, maxY - minY);
}

function readLineTargetPoints(e: CadEnt): [TargetPoint, TargetPoint] {
  const start = readTargetVec(e.start) || { x: num(e.x, 0), y: num(e.y, 0), z: num(e.z, 0) };
  let end = readTargetVec(e.end);
  if (!end) {
    const len = Math.max(0, num(e.length, 0));
    const rad = num(e.rot, 0) * Math.PI / 180;
    end = { x: start.x + Math.cos(rad) * len, y: start.y + Math.sin(rad) * len, z: start.z };
  }
  return [start, end];
}

function readPolylineTargetPoints(e: CadEnt): TargetPoint[] {
  if (!Array.isArray(e.points)) return [];
  const out: TargetPoint[] = [];
  for (const raw of e.points) {
    const p = readTargetVec(raw);
    if (p) out.push(p);
  }
  return out;
}

function pickSideEntries<T>(entries: T[], sideMode: string): T[] {
  if (!entries.length) return [];
  const mode = sideMode.toLowerCase();
  if (mode.includes('début et fin') || mode.includes('debut et fin')) {
    return entries.length === 1 ? [entries[0]] : [entries[0], entries[entries.length - 1]];
  }
  if (mode.includes('début uniquement') || mode.includes('debut uniquement')) return [entries[0]];
  if (mode.includes('fin uniquement')) return [entries[entries.length - 1]];
  return entries;
}

function mergeTargetEntries(entries: TargetEntry[], tol: number): TargetEntry[] {
  const cell = Math.max(tol, 1e-6);
  const buckets = new Map<string, TargetEntry[]>();
  const out: TargetEntry[] = [];
  const keyOf = (ix: number, iy: number) => `${ix}|${iy}`;
  for (const entry of entries) {
    const p = entry.point;
    const gx = Math.floor(p.x / cell);
    const gy = Math.floor(p.y / cell);
    let dup = false;
    for (let dx = -1; dx <= 1 && !dup; dx++) {
      for (let dy = -1; dy <= 1 && !dup; dy++) {
        const bucket = buckets.get(keyOf(gx + dx, gy + dy));
        if (!bucket) continue;
        if (bucket.some(q => Math.hypot(q.point.x - p.x, q.point.y - p.y) <= cell && Math.abs(q.point.z - p.z) <= cell)) dup = true;
      }
    }
    if (dup) continue;
    out.push(entry);
    const k = keyOf(gx, gy);
    const list = buckets.get(k);
    if (list) list.push(entry); else buckets.set(k, [entry]);
  }
  return out;
}

function extractTargetPoints(
  list: CadEnt[],
  prm: Record<string, string | number | boolean>,
): { points: TargetPoint[]; details: TargetPointDetail[]; polylines: number; lines: number; intersections: TargetPoint[]; skipped: number } {
  const sourceTypes = String(prm.sourceTypes ?? 'Lignes + polylignes');
  const onlyLines = /^\s*lignes?\s+uniquement/i.test(sourceTypes);
  const onlyPolys = /^\s*polylignes?\s+uniquement/i.test(sourceTypes);
  const mode = String(prm.pointMode ?? 'Sommets / extrémités').toLowerCase();
  const wantIntersections = mode.includes('intersection');
  const wantVertices = !wantIntersections || mode.includes('sommet');
  const sideMode = String(prm.sideMode ?? 'Tous les sommets');
  const layerFilter = String(prm.layerFilter ?? '').trim();
  const hasLayerFilter = layerFilter.length > 0;
  const tol = Math.max(0, num(prm.tolerance, 0.001));

  const filtered: CadEnt[] = [];
  let lines = 0;
  let polylines = 0;
  let skipped = 0;
  const vertexEntries: TargetEntry[] = [];

  for (let entityIndex = 0; entityIndex < list.length; entityIndex++) {
    const e = list[entityIndex];
    const type = String(e?.type || '').toUpperCase();
    const isLine = /^LINE$/.test(type);
    const isPoly = /POLYLINE$/.test(type);
    if (!isLine && !isPoly) { skipped++; continue; }
    if (onlyLines && !isLine) { skipped++; continue; }
    if (onlyPolys && !isPoly) { skipped++; continue; }
    if (hasLayerFilter && !matchesAnyCadPattern(String(e.layer || ''), layerFilter, { caseSensitive: false })) {
      skipped++; continue;
    }
    const handle = String(e.handle || '');
    const axisId = handle || `E${entityIndex}`;
    if (isLine) {
      lines++;
      filtered.push(e);
      if (wantVertices) {
        const [a, b] = readLineTargetPoints(e);
        const orientation = axisOrientationFromDelta(b.x - a.x, b.y - a.y);
        const axisCoord = orientation === 'V'
          ? (a.x + b.x) / 2
          : orientation === 'H' ? (a.y + b.y) / 2 : undefined;
        const baseMeta: Omit<PointMeta, 'side'> = {
          orientation, handle, axisId,
          ...(axisCoord !== undefined ? { axisCoord } : {}),
        };
        const entries: TargetEntry[] = (['start', 'end'] as const).map((side, i) => {
          const srcPoint = i === 0 ? a : b;
          const meta: PointMeta = { ...baseMeta, side };
          return { point: withPointMeta({ ...srcPoint }, meta), meta };
        });
        vertexEntries.push(...pickSideEntries(entries, sideMode));
      }
    } else if (isPoly) {
      const pts = readPolylineTargetPoints(e);
      if (!pts.length) { skipped++; continue; }
      polylines++;
      filtered.push(e);
      if (wantVertices) {
        const closed = e.closed === true;
        const orientation = axisOrientationFromPoints(pts);
        let minX = pts[0].x, maxX = pts[0].x, minY = pts[0].y, maxY = pts[0].y;
        for (const p of pts) {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
        const axisCoord = orientation === 'V'
          ? (minX + maxX) / 2
          : orientation === 'H' ? (minY + maxY) / 2 : undefined;
        const baseMeta: Omit<PointMeta, 'side'> = {
          orientation, handle, axisId,
          ...(axisCoord !== undefined ? { axisCoord } : {}),
        };
        const sideAt = (i: number): string => {
          if (!closed && i === 0) return 'start';
          if (!closed && i === pts.length - 1) return 'end';
          return 'vertex';
        };
        const entries: TargetEntry[] = pts.map((p, i) => {
          const meta: PointMeta = { ...baseMeta, side: sideAt(i) };
          return { point: withPointMeta({ x: p.x, y: p.y, z: p.z }, meta), meta };
        });
        vertexEntries.push(...pickSideEntries(entries, sideMode));
      }
    }
  }

  let intersections: TargetPoint[] = [];
  const intersectionEntries: TargetEntry[] = [];
  if (wantIntersections) {
    if (!filtered.length) {
      throw new Error(hasLayerFilter
        ? `Aucune ligne ou polyligne retenue après filtrage des calques « ${layerFilter} ».`
        : 'Aucune ligne ou polyligne exploitable dans la sélection.');
    }
    try {
      const res = computeLineIntersections(filtered, {
        types: sourceTypes,
        tolerance: tol,
        decimals: 6,
      });
      intersections = res.points.map(p => ({ x: p.x, y: p.y, z: p.z }));
      for (const p of intersections) {
        intersectionEntries.push({
          point: { x: p.x, y: p.y, z: p.z },
          meta: { orientation: 'I', side: 'intersection' },
        });
      }
    } catch (err) {
      if (!wantVertices) throw err;
    }
  }

  const merged = mergeTargetEntries([...vertexEntries, ...intersectionEntries], tol);
  if (!merged.length) {
    if (list.length === 0) throw new Error('Aucune entité fournie : sélectionnez des lignes ou polylignes.');
    if (wantIntersections && !wantVertices) {
      throw new Error('Aucune intersection détectée entre les lignes/polylignes sélectionnées (axes parallèles ou disjoints).');
    }
    throw new Error('Aucun sommet ou extrémité extrait : vérifiez les types d’entités, le mode d’extrémités et le filtre de calque.');
  }
  const points = merged.map(e => e.point);
  const details: TargetPointDetail[] = merged.map(e => ({
    x: e.point.x, y: e.point.y, z: e.point.z,
    orientation: e.meta.orientation || 'D',
    side: e.meta.side || 'vertex',
    ...(e.meta.handle ? { handle: e.meta.handle } : {}),
    ...(e.meta.axisId ? { axisId: e.meta.axisId } : {}),
    ...(e.meta.axisCoord !== undefined ? { axisCoord: e.meta.axisCoord } : {}),
  }));
  return { points, details, polylines, lines, intersections, skipped };
}

function parseSortDirections(orderRaw: string): { xDir: number; yDir: number } {
  const order = String(orderRaw ?? '').toLowerCase();
  if (!order || order.includes('extraction') || order.includes('aucun')) return { xDir: 0, yDir: 0 };
  let yDir = 0;
  let xDir = 0;
  if (order.includes('haut') && order.includes('bas')) yDir = order.indexOf('haut') < order.indexOf('bas') ? -1 : 1;
  if (order.includes('gauche') && order.includes('droite')) xDir = order.indexOf('gauche') < order.indexOf('droite') ? 1 : -1;
  return { xDir, yDir };
}

function sortTargetEntries(entries: TargetEntry[], orderRaw: string): TargetEntry[] {
  const { xDir, yDir } = parseSortDirections(orderRaw);
  if (!yDir && !xDir) return entries;
  const eps = 1e-9;
  return entries
    .map((entry, i) => ({ entry, i }))
    .sort((A, B) => {
      const a = A.entry.point, b = B.entry.point;
      if (yDir) {
        const dy = (a.y - b.y) * yDir;
        if (Math.abs(dy) > eps) return dy;
      }
      if (xDir) {
        const dx = (a.x - b.x) * xDir;
        if (Math.abs(dx) > eps) return dx;
      }
      return A.i - B.i;
    })
    .map(x => x.entry);
}

function safeAttrTag(tag: string): string {
  return tag === '__proto__' || tag === 'constructor' || tag === 'prototype' ? '' : tag;
}

function blockAttrNames(block: string): string[] {
  const row = BLOCK_ROWS.find(b => b.name.toLowerCase() === block.trim().toLowerCase());
  if (!row || !row.attrs || row.attrs === '—') return [];
  return row.attrs.split(',').map(s => s.trim()).filter(Boolean);
}

function parseLabelKind(raw: unknown): 'numeric' | 'alpha' {
  const s = String(raw ?? '').toLowerCase();
  return s.includes('alpha') || s.includes('lettre') ? 'alpha' : 'numeric';
}

function parseOrientationRotationMode(raw: unknown): 'fixed' | 'v0h90' | 'v90h0' {
  const s = String(raw ?? '').toLowerCase();
  if (!s.includes('auto')) return 'fixed';
  if (s.includes('vertical 90') || s.includes('vertical 90°')) return 'v90h0';
  if (s.includes('horizontal 90') || s.includes('horizontal 90°')) return 'v0h90';
  return 'fixed';
}

function normalizeRotation(deg: number): number {
  const r = ((deg % 360) + 360) % 360;
  return Object.is(r, -0) ? 0 : r;
}

function formatSequentialLabel(
  kind: 'numeric' | 'alpha', ordinal: number, start: number, pad: number, prefix: string, suffix: string,
): string {
  if (kind === 'alpha') {
    const scheme: GridAxisScheme = {
      mode: 'alpha',
      prefix,
      suffix,
      start: Math.max(1, Math.trunc(start)),
      padding: Math.max(1, pad),
      alphaOverflow: 'spreadsheet',
      excludedLetters: '',
    };
    return formatGridAxisLabel(scheme, ordinal);
  }
  const value = start + ordinal;
  const serial = pad > 0 ? String(value).padStart(pad, '0') : String(value);
  return `${prefix}${serial}${suffix}`;
}

function rotationForOrientation(
  orientation: AxisOrientation | undefined, baseRot: number, mode: 'fixed' | 'v0h90' | 'v90h0',
): number {
  if (mode === 'v0h90') {
    if (orientation === 'H') return normalizeRotation(baseRot + 90);
    return normalizeRotation(baseRot);
  }
  if (mode === 'v90h0') {
    if (orientation === 'V') return normalizeRotation(baseRot + 90);
    return normalizeRotation(baseRot);
  }
  return normalizeRotation(baseRot);
}

function buildBlockPointPlan(
  pointsRaw: unknown[],
  detailsRaw: unknown[],
  prm: Record<string, string | number | boolean>,
  block: string,
  rotationOverride?: number,
): BlockPlanItem[] {
  const pts = pointsRaw.map(raw => pt(raw, { x: 0, y: 0, z: 0 }));
  const details = Array.isArray(detailsRaw) ? detailsRaw : [];
  const entries: TargetEntry[] = pts.map((point, i) => ({
    point,
    meta: { ...readPointMeta(details[i]), ...readPointMeta(pointsRaw[i]) },
  }));
  const sorted = sortTargetEntries(entries, String(prm.sortOrder ?? ''));
  const tag = safeAttrTag(String(prm.attributeTag ?? '').trim());
  const fillMissing = prm.fillMissingAttrs === true;
  const prefix = String(prm.numberPrefix ?? 'PT-');
  const suffix = String(prm.numberSuffix ?? '');
  const start = Math.trunc(num(prm.numberStart, 1));
  const pad = Math.max(0, Math.min(10, Math.trunc(num(prm.numberPadding, 3))));
  const verticalType = parseLabelKind(prm.verticalLabelType);
  const horizontalType = parseLabelKind(prm.horizontalLabelType);
  const rotMode = parseOrientationRotationMode(prm.orientationRotation);
  const baseRot = rotationOverride !== undefined ? rotationOverride : num(prm.rotation, 0);
  const defAttrs = fillMissing ? blockAttrNames(block) : [];
  const { xDir, yDir } = parseSortDirections(String(prm.sortOrder ?? ''));
  const labelsByIndex: (string | undefined)[] = new Array(sorted.length);

  const axisGroups: AxisGroup[] = [];
  const axisCoordEps = 1e-3;
  for (let i = 0; i < sorted.length; i++) {
    const entry = sorted[i];
    const orientation = entry.meta.orientation;
    if (orientation !== 'V' && orientation !== 'H') continue;
    const explicitCoord = entry.meta.axisCoord !== undefined && Number.isFinite(entry.meta.axisCoord);
    const coordHint = explicitCoord
      ? entry.meta.axisCoord!
      : orientation === 'V' ? entry.point.x : entry.point.y;
    let group = entry.meta.axisId
      ? axisGroups.find(g => g.orientation === orientation && g.axisId === entry.meta.axisId)
      : axisGroups.find(g => g.orientation === orientation && !g.axisId && Math.abs(g.coord - coordHint) <= axisCoordEps);
    if (!group) {
      group = {
        orientation,
        ...(entry.meta.axisId ? { axisId: entry.meta.axisId } : {}),
        coord: coordHint,
        coordSum: coordHint,
        coordCount: 1,
        explicitCoord,
        firstIndex: i,
        indexes: [],
      };
      axisGroups.push(group);
    } else if (!group.explicitCoord) {
      group.coordSum += coordHint;
      group.coordCount++;
      group.coord = group.coordSum / group.coordCount;
    }
    group.indexes.push(i);
  }

  const sortGroups = (groups: AxisGroup[], dir: number): AxisGroup[] =>
    groups
      .map((group, i) => ({ group, i }))
      .sort((A, B) => {
        if (dir) {
          const d = (A.group.coord - B.group.coord) * dir;
          if (Math.abs(d) > 1e-9) return d;
        }
        return A.group.firstIndex - B.group.firstIndex;
      })
      .map(x => x.group);

  if (tag) {
    const verticalGroups = sortGroups(axisGroups.filter(g => g.orientation === 'V'), xDir);
    const horizontalGroups = sortGroups(axisGroups.filter(g => g.orientation === 'H'), yDir);
    let verticalOrdinal = 0;
    for (const group of verticalGroups) {
      const label = formatSequentialLabel(verticalType, verticalOrdinal++, start, pad, prefix, suffix);
      for (const index of group.indexes) labelsByIndex[index] = label;
    }
    let horizontalOrdinal = 0;
    for (const group of horizontalGroups) {
      const label = formatSequentialLabel(horizontalType, horizontalOrdinal++, start, pad, prefix, suffix);
      for (const index of group.indexes) labelsByIndex[index] = label;
    }
    let otherOrdinal = 0;
    for (let i = 0; i < sorted.length; i++) {
      const orientation = sorted[i].meta.orientation;
      if (orientation === 'V' || orientation === 'H') continue;
      labelsByIndex[i] = formatSequentialLabel('numeric', otherOrdinal++, start, pad, prefix, suffix);
    }
  }

  return sorted.map((entry, index) => {
    const { point, meta } = entry;
    const orientation = meta.orientation;
    const item: BlockPlanItem = {
      point,
      rotation: rotationForOrientation(orientation, baseRot, rotMode),
      ...(orientation ? { orientation } : {}),
      ...(meta.side ? { side: meta.side } : {}),
    };
    if (tag) {
      const label = labelsByIndex[index] ?? formatSequentialLabel('numeric', 0, start, pad, prefix, suffix);
      item.label = label;
      const attrs: Record<string, string> = {};
      for (const name of defAttrs) attrs[name] = '';
      attrs[tag] = label;
      item.attrs = attrs;
    } else if (fillMissing && defAttrs.length) {
      const attrs: Record<string, string> = {};
      for (const name of defAttrs) attrs[name] = '';
      item.attrs = attrs;
    }
    return item;
  });
}

/** Tri de lecture : lignes de haut en bas (Y décroissant), puis gauche → droite (X croissant). */
function sortBlocksForReading(list: CadEnt[]): CadEnt[] {
  return [...list].sort((a, b) =>
    (b.y - a.y) || (a.x - b.x) || String(a.handle || '').localeCompare(String(b.handle || '')));
}
function buildBlockRenameRows(
  blocks: CadEnt[], names: string[], cfg: BlockRenameConfig, details: Record<string, unknown>[],
  statusDefault: string,
): { __type: 'DataTable'; rows: Record<string, string | number>[] } {
  return {
    __type: 'DataTable',
    rows: blocks.map((e, i) => {
      const det = isObj(details[i]) ? details[i] : {};
      const skipped = /ignore|skipp|sans mark/i.test(String(det.status || ''));
      const rawStatus = String(det.status || statusDefault);
      return {
        'N°': i + 1,
        Handle: e.handle,
        'Ancien nom': e.mark || '',
        'Nouveau nom': skipped ? (e.mark || '') : names[i],
        Bloc: e.block || '',
        Calque: e.layer,
        X: skipped ? e.x : e.x + cfg.offsetX,
        Y: skipped ? e.y : e.y + cfg.offsetY,
        'Échelle': skipped ? (e.scale ?? 1) : Math.round(((e.scale ?? 1) * cfg.scale) * 10000) / 10000,
        Rotation: skipped ? e.rot : Math.round((e.rot + cfg.rotation) * 100) / 100,
        Statut: rawStatus,
      };
    }),
  };
}
function applyBlockRenameLocally(
  blocks: CadEnt[], names: string[], cfg: BlockRenameConfig, status: string,
): { entities: CadEnt[]; table: { __type: 'DataTable'; rows: Record<string, string | number>[] } } {
  const details = blocks.map(() => ({ status }));
  const table = buildBlockRenameRows(blocks, names, cfg, details, status);
  const entities = blocks.map((e, i) => ({
    ...e,
    mark: names[i],
    x: Math.round((e.x + cfg.offsetX) * 1000) / 1000,
    y: Math.round((e.y + cfg.offsetY) * 1000) / 1000,
    rot: Math.round((e.rot + cfg.rotation) * 100) / 100,
    scale: Math.round(((e.scale ?? 1) * cfg.scale) * 10000) / 10000,
  }));
  return { entities, table };
}

const ACI_HEX: Record<number, string> = {
  1: '#f87171', 2: '#fde047', 3: '#4ade80', 4: '#22d3ee', 5: '#60a5fa', 6: '#f472b6', 7: '#e2e8f0',
  30: '#fb923c', 40: '#fbbf24', 80: '#a3e635',
};

export function topoSort(nodes: WNode[], edges: WEdge[]): string[] | null {
  const indeg = new Map(nodes.map(n => [n.id, 0]));
  const adj = new Map<string, string[]>(nodes.map(n => [n.id, []]));
  edges.forEach(e => {
    if (!indeg.has(e.from) || !indeg.has(e.to)) return;
    adj.get(e.from)?.push(e.to);
    indeg.set(e.to, (indeg.get(e.to) || 0) + 1);
  });
  const q = nodes.filter(n => !indeg.get(n.id)).map(n => n.id);
  const out: string[] = [];
  while (q.length) { const id = q.shift()!; out.push(id); (adj.get(id) || []).forEach(t => { indeg.set(t, (indeg.get(t) || 0) - 1); if (!indeg.get(t)) q.push(t); }); }
  return out.length === nodes.length ? out : null;
}

export interface ExecCtx {
  entities: CadEnt[];
  layers?: LayerRow[];
  blocks?: LiveBlockRow[];
  simulation: boolean;
  confirmDestructive?: boolean;
  subWorkflows?: SubWorkflowDef[];
  bridge?: { version: string; port: number; target: string; verified: boolean };
  bridgeSettings?: BridgeSettings;
  signal?: AbortSignal;
}

export interface NodeExecResult {
  outputs: Record<string, unknown>;
  inputs: Record<string, unknown>;
  brickTraces: BrickTrace[];
  hasWarning: boolean;
  execSource: ExecSource;
  lastPrompt: string;
  highlightHandles?: string[];
  zoomRequested?: boolean;
}

function resolveInputs(node: WNode, edges: WEdge[], byId: Map<string, WNode>): Record<string, unknown> {
  const def = nodeDef(node.defId);
  const inp: Record<string, unknown> = {};
  const prm = node.params;
  def.ins.forEach(p => {
    const e = edges.find(x => x.to === node.id && x.toPort === p.name);
    if (e) { const src = byId.get(e.from); inp[p.name] = src ? src.outputs[e.fromPort] : undefined; }
    else if (prm['in:' + p.name] !== undefined) inp[p.name] = prm['in:' + p.name];
    else if (p.def !== undefined) inp[p.name] = p.def;
  });
  return inp;
}

function optionTraces(bricks: NodeBrick[]): BrickTrace[] {
  return bricks
    .filter(b => (b.phase || brickDef(b.brickId)?.phase) === 'option')
    .map(b => {
      const bd = brickDef(b.brickId);
      return {
        id: b.id, brickId: b.brickId, key: bd?.key || '?', name: bd?.name || b.brickId,
        phase: 'option' as const, status: b.enabled ? 'ok' as const : 'skipped' as const,
        inCount: 0, outCount: 0,
        summary: b.enabled ? (bd ? bd.summary(b.params) : 'actif') : 'Désactivée',
        ms: 0,
      };
    });
}

function buildExcelRows(inp: Record<string, unknown>, entities: CadEnt[]): Record<string, string | number>[] {
  const srcTable = Object.values(inp).find(v => v && typeof v === 'object' && Array.isArray((v as { rows?: unknown }).rows)) as { rows: Record<string, string | number>[] } | undefined;
  const isCadEnt = (o: unknown) => isObj(o) && 'handle' in o && 'layer' in o && 'type' in o;
  const plainList = Object.values(inp).find(v => Array.isArray(v) && v.length > 0 && v.every(isObj) && !isCadEnt(v[0])) as Record<string, unknown>[] | undefined;
  const plainRows = plainList ? plainList.map(o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? v : (v && typeof v === 'object') ? JSON.stringify(v) : String(v ?? '')]))) as Record<string, string | number>[] : undefined;
  return srcTable ? srcTable.rows : plainRows ? plainRows : entities.map(e => ({ Handle: e.handle, Type: e.type, Layer: e.layer, Block: e.block || '', MARK: e.mark || '', X: Math.round(e.x), Y: Math.round(e.y), Z: e.z, Length: e.length, Area: e.area }));
}

function withNoOverwrite(path: string, bricks: NodeBrick[]): string {
  const b = bricks.find(x => x.enabled && x.brickId === 'io.noOverwrite');
  if (!b) return path;
  const mode = String(b.params.suffix || 'horodatage');
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const suf = mode === 'horodatage'
    ? `_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`
    : mode;
  const dot = path.lastIndexOf('.');
  return dot > 0 ? `${path.slice(0, dot)}${suf}${path.slice(dot)}` : `${path}${suf}`;
}

async function callWithRetryImpl(
  settings: BridgeSettings,
  method: 'GET' | 'POST',
  path: string,
  payload: Record<string, unknown> | undefined,
  bricks: NodeBrick[],
  signal?: AbortSignal,
  override?: Partial<{ attempts: number; delayMs: number; timeoutMs: number }>,
): Promise<BridgeCallResult> {
  const base = getRetryConfig(bricks);
  const attempts = override?.attempts ?? base.attempts;
  const delayMs = override?.delayMs ?? base.delayMs;
  const timeoutMs = override?.timeoutMs ?? base.timeoutMs;
  const viaFlask = Boolean(settings.viaFlask);
  const body = method === 'POST' ? JSON.stringify(payload ?? {}) : undefined;
  let last: BridgeCallResult | null = null;
  for (let i = 0; i < attempts; i++) {
    if (signal?.aborted) throw new Error('Exécution annulée par l’utilisateur.');
    last = await callLiveEndpoint(settings, method, path, body, viaFlask, undefined, timeoutMs, signal);
    if (signal?.aborted) throw new Error('Exécution annulée par l’utilisateur.');
    if (last.ok || (last.status >= 400 && last.status < 500)) break;
    if (i < attempts - 1 && delayMs > 0) await new Promise(r => globalThis.setTimeout(r, delayMs));
  }
  const res = last!;
  if (!res.ok) {
    const errObj = isObj(res.data) && isObj(res.data.error) ? res.data.error : null;
    const msg = errObj ? `${String(errObj.code || 'ERR')}: ${String(errObj.message || '')}` : `HTTP ${res.status || 'UNREACHABLE'}`;
    throw new Error(`[BRIDGE RÉEL ${res.url}] ${msg}`);
  }
  if (isObj(res.data) && res.data.simulated === true) {
    throw new Error(`[BRIDGE RÉEL] Réponse mock rejetée (simulated=true) sur ${res.url}`);
  }
  if (isObj(res.data)) {
    const gotService = typeof res.data.service === 'string' ? res.data.service : '';
    const gotAppId = typeof res.data.appId === 'string' ? res.data.appId : '';
    if ((gotService && settings.bundleName && gotService !== settings.bundleName) ||
        (gotAppId && settings.appId && gotAppId !== settings.appId)) {
      throw new Error(`[CONFLIT PLUGIN] ${gotService || '?'} (${gotAppId || '?'}) répond sur ${res.url} au lieu de ${settings.bundleName} (${settings.appId})`);
    }
  }
  return res;
}

/** Exécute un nœud sur le VRAI bridge HTTP C# (retourne null si c'est un nœud purement local/Core). */
async function tryExecuteLive(
  node: WNode,
  inp: Record<string, unknown>,
  firstEnts: CadEnt[],
  bricks: NodeBrick[],
  ctx: ExecCtx,
  hasEntInput = false,
): Promise<{ outputs: Record<string, unknown>; source: ExecSource; traces?: BrickTrace[]; hasWarning?: boolean } | null> {
  const settings = ctx.bridgeSettings;
  if (!settings || settings.runMode !== 'live') return null;
  const callWithRetry = (
    s: BridgeSettings, m: 'GET' | 'POST', p: string, payload: Record<string, unknown> | undefined, b: NodeBrick[],
    override?: Partial<{ attempts: number; delayMs: number; timeoutMs: number }>,
  ) => callWithRetryImpl(s, m, p, payload, b, ctx.signal, override);
  const id = node.defId;
  const prm = node.params;
  const bOpts = compileBricksToBridgeOptions(bricks);
  const src: ExecSource = settings.viaFlask ? 'live-flask' : 'live-direct';

  if (id === 'py.script') {
    const res = await callFlaskDeployer(settings, '/api/bridge/python/execute', 'POST', {
      code: String(prm.code || ''), entities: firstEnts,
    }, 15000, ctx.signal);
    if (!res.ok) {
      const error = res.data.error as { message?: string; code?: string } | string | undefined;
      const message = typeof error === 'string' ? error : error?.message || `HTTP ${res.status}`;
      throw new Error(`[PYTHON RÉEL] ${message}`);
    }
    return { outputs: { result: res.data.result, stdout: res.data.stdout || '', simulated: false }, source: 'live-flask' };
  }

  if (id === 'xl.export') {
    const rows = buildExcelRows(inp, firstEnts);
    const requestedPath = String(inp.path || 'inventaire_R+2.xlsx');
    const rawName = requestedPath.split(/[\\/]/).pop() || 'inventaire_R+2.xlsx';
    const finalName = sanitizeXlsxFilename(withNoOverwrite(rawName, bricks));
    const table = { __type: 'DataTable', rows };
    if (ctx.simulation) {
      return { outputs: { table, rows: rows.length, workbook: `${finalName} (aperçu — aucun fichier téléchargé)`, simulation: true, requestedPath, outputMode: 'dry-run' }, source: 'live-flask' };
    }
    if (rows.length === 0) {
      return {
        outputs: { table, rows: 0, workbook: `${finalName} (0 ligne — export ignoré)`, downloaded: false, simulated: false, empty: true, requestedPath, outputMode: 'empty-skipped' },
        source: 'live-flask',
        hasWarning: true,
      };
    }
    const result = await downloadXlsxFromBackend(settings, [{ name: 'Inventaire', rows }], finalName, ctx.signal);
    if (!result.ok) throw new Error(`[XLSX RÉEL] ${result.error || 'Export impossible'}`);
    return {
      outputs: { table, rows: result.rows ?? rows.length, workbook: result.filename || finalName, downloaded: true, simulated: false, requestedPath, outputMode: 'browser-download' },
      source: 'live-flask',
    };
  }
  if (id === 'xl.readCell') {
    const filename = String(prm.filename || inp.path || '').trim();
    const sheet = String(prm.sheet || '').trim();
    const cell = String(inp.cell || 'B4').trim();
    const payload: Record<string, unknown> = { cell, sheet };
    if (filename) {
      payload.filename = filename;
    } else {
      payload.rows = buildExcelRows(inp, firstEnts.length ? firstEnts : ctx.entities);
    }
    const res = await callFlaskDeployer(settings, '/api/bridge/excel/read-cell', 'POST', payload, 15000, ctx.signal);
    if (!res.ok) {
      const error = res.data.error as { message?: string } | string | undefined;
      const message = typeof error === 'string' ? error : error?.message || `HTTP ${res.status}`;
      throw new Error(`[XLSX RÉEL] ${message}`);
    }
    return { outputs: { value: res.data.value ?? null, sheet: res.data.sheet, cell: res.data.cell, simulated: false }, source: 'live-flask' };
  }

  if (id === 'cs.bridgeHealth') {
    const r = await callWithRetry(settings, 'GET', '/health', undefined, bricks);
    return { outputs: { status: r.data, ok: true }, source: src };
  }
  if (id === 'cs.bridgeSelfTest') {
    const r = await callWithRetry(settings, 'POST', '/api/v1/selftest', {}, bricks);
    const d = isObj(r.data) ? r.data : {};
    if (d.passed !== true) throw new Error(`${settings.commandPrefix || 'KJLASTUDIO_'}SELFTEST FAIL : ${JSON.stringify(d.checks || d)}`);
    return { outputs: { report: d, passed: true }, source: src };
  }
  if (id === 'cs.bridgeCommand') {
    const cmd = String(inp.command || `${settings.commandPrefix || 'KJLASTUDIO_'}STATUS`);
    const r = await callWithRetry(settings, 'POST', '/api/v1/command/execute', { command: cmd, simulation: ctx.simulation }, bricks);
    const d = isObj(r.data) ? r.data : {};
    return { outputs: { status: ctx.simulation ? `DRY-RUN LIVE : ${String(d.queued || cmd)}` : `ENVOYÉE LIVE : ${String(d.queued || cmd)}` }, source: src };
  }
  if (id === 'doc.list') {
    const r = await callWithRetry(settings, 'GET', '/api/v1/documents', undefined, bricks);
    const d = isObj(r.data) ? r.data : {};
    const names = Array.isArray(d.names)
      ? d.names.map(x => String(x))
      : (Array.isArray(d.documents) ? d.documents.map(x => isObj(x) ? String(x.name || x.path || '') : String(x)) : []);
    return { outputs: { documents: names, details: Array.isArray(d.documents) ? d.documents : [] }, source: src };
  }
  if (id === 'doc.switch') {
    const docIn = inp.document;
    const payload: Record<string, unknown> = isObj(docIn)
      ? { document: docIn, identity: docIn.identity, path: docIn.path, name: docIn.name, simulation: ctx.simulation }
      : { name: String(docIn || ''), simulation: ctx.simulation };
    const r = await callWithRetry(settings, 'POST', '/api/v1/document/switch', payload, bricks);
    const d = isObj(r.data) ? r.data : {};
    return { outputs: { document: d.document || {}, switched: Boolean(d.switched) }, source: src };
  }
  if (id === 'doc.open') {
    const r = await callWithRetry(settings, 'POST', '/api/v1/document/open', {
      path: String(inp.path || ''),
      readOnly: Boolean(prm.readOnly),
      simulation: ctx.simulation,
    }, bricks);
    const d = isObj(r.data) ? r.data : {};
    return { outputs: { document: d.document || {}, opened: Boolean(d.opened) }, source: src };
  }
  if (id === 'doc.active' || id === 'doc.info' || id === 'doc.units' || id === 'doc.layout' || id === 'doc.extents') {
    const r = await callWithRetry(settings, 'GET', '/api/v1/document/active', undefined, bricks);
    const d = (isObj(r.data) && isObj(r.data.document) ? r.data.document : {}) as Record<string, unknown>;
    if (id === 'doc.active') return { outputs: { document: d }, source: src };
    if (id === 'doc.info') return { outputs: { info: d }, source: src };
    if (id === 'doc.units') return { outputs: { units: String(d.units || '') }, source: src };
    if (id === 'doc.layout') return { outputs: { layout: String(d.layout || 'Model') }, source: src };
    return { outputs: { min: d.extentsMin, max: d.extentsMax }, source: src };
  }
  if (id === 'doc.regen') {
    await callWithRetry(settings, 'POST', '/api/v1/command/execute', { command: '_.REGEN', simulation: ctx.simulation }, bricks);
    return { outputs: { status: ctx.simulation ? 'REGEN (dry-run live)' : 'REGEN envoyé à AutoCAD' }, source: src };
  }
  if (id === 'sel.interactive') {
    const mode = String(prm.selectionMode || '').trim();
    if (/^tout\b/i.test(mode)) {
      const r = await callWithRetry(settings, 'POST', '/api/v1/selection/query', {
        space: 'Model', limit: 5000, ...bOpts,
      }, bricks);
      const d = isObj(r.data) ? r.data : {};
      const list = (Array.isArray(d.entities) ? d.entities : []).map(x => mapDtoToCadEnt(x as Record<string, unknown>));
      return {
        outputs: { selection: sel(list), status: `Sélection « Tout le dessin » : ${list.length} entité(s)` },
        source: src,
      };
    }
    // Une seule tentative et un délai large : l'utilisateur doit cliquer dans AutoCAD sans être relancé ni coupé.
    const r = await callWithRetry(settings, 'POST', '/api/v1/selection/interactive', {
      message: String(prm.message || 'Sélectionnez les entités dans AutoCAD :'),
    }, bricks, { attempts: 1, timeoutMs: 300000 });
    const d = isObj(r.data) ? r.data : {};
    const list = (Array.isArray(d.entities) ? d.entities : []).map(x => mapDtoToCadEnt(x as Record<string, unknown>));
    return {
      outputs: { selection: sel(list), status: String(d.status || `Sélection interactive : ${list.length} entité(s)`) },
      source: src,
      hasWarning: Boolean(d.cancelled),
    };
  }
  if (id === 'sel.previous') {
    const r = await callWithRetry(settings, 'POST', '/api/v1/selection/previous', {}, bricks);
    const d = isObj(r.data) ? r.data : {};
    const list = (Array.isArray(d.entities) ? d.entities : []).map(x => mapDtoToCadEnt(x as Record<string, unknown>));
    return { outputs: { selection: sel(list) }, source: src };
  }
  if (id === 'sel.all' || id === 'sel.byLayer' || id === 'sel.byType' || id === 'sel.byBlock' ||
      id === 'sel.byHandle' || id === 'sel.window' || id === 'sel.crossing' || id === 'sel.advanced' ||
      id === 'cs.nativeSelection') {
    const payload: Record<string, unknown> = { limit: 1000, ...bOpts };
    if (id === 'sel.byLayer' || id === 'cs.nativeSelection') payload.layer = String(prm.layer || inp.layer || 'STRUCTURE');
    if (id === 'sel.byType') payload.etype = String(prm.etype || 'INSERT');
    if (id === 'sel.byBlock') payload.blockPrefix = String(prm.prefix || 'PT-');
    if (id === 'sel.byHandle') payload.handle = String(inp.handle || '');
    if (id === 'sel.window' || id === 'sel.crossing') {
      payload.xMin = num(inp.xMin); payload.xMax = num(inp.xMax, 600);
      payload.yMin = num(inp.yMin); payload.yMax = num(inp.yMax, 400);
    }
    if (id === 'sel.advanced') {
      payload.logic = String(prm.logic || 'AND');
      if (prm.layer) payload.layer = String(prm.layer);
      if (prm.etype) payload.etype = String(prm.etype);
      if (prm.blockPrefix) payload.blockPrefix = String(prm.blockPrefix);
      if (prm.markContains) payload.markContains = String(prm.markContains);
      if (prm.xMin !== '' && prm.xMin != null) payload.xMin = num(prm.xMin);
      if (prm.xMax !== '' && prm.xMax != null) payload.xMax = num(prm.xMax);
      if (prm.zMin !== '' && prm.zMin != null) payload.zMin = num(prm.zMin);
    }
    const r = await callWithRetry(settings, 'POST', '/api/v1/selection/query', payload, bricks);
    const d = isObj(r.data) ? r.data : {};
    const list = (Array.isArray(d.entities) ? d.entities : []).map(x => mapDtoToCadEnt(x as Record<string, unknown>));
    return {
      outputs: id === 'sel.advanced'
        ? { selection: sel(list), explanation: `LIVE : ${list.length}/${String(d.totalMatched ?? list.length)} entité(s) · doc=${String(d.documentIdentity || '').slice(0, 12)}` }
        : { selection: sel(list) },
      source: src,
    };
  }
  if (id === 'layer.list') {
    const r = await callWithRetry(settings, 'GET', '/api/v1/layers', undefined, bricks);
    return { outputs: { layers: isObj(r.data) ? (r.data.layers || []) : [] }, source: src };
  }
  if (id === 'layer.create') {
    const rawColor = prm.color ?? bOpts.layerColor ?? 'aci:4';
    const color = layerColorPayload(rawColor);
    const r = await callWithRetry(settings, 'POST', '/api/v1/layers', { ...bOpts, name: String(inp.name || 'KJL-NOUVEAU'), simulation: ctx.simulation, ...color }, bricks);
    return { outputs: { layer: r.data }, source: src };
  }
  if (id === 'layer.current') {
    const name = String(inp.layer || bOpts.layer || 'STRUCTURE');
    await callWithRetry(settings, 'POST', '/api/v1/layers/state', { name, setCurrent: true, simulation: ctx.simulation }, bricks);
    return { outputs: { status: `CLAYER = ${name}${ctx.simulation ? ' (dry-run)' : ' (LIVE)'}` }, source: src };
  }
  if (id === 'layer.audit') {
    const r = await callWithRetry(settings, 'POST', '/api/v1/layers/audit', { ...bOpts }, bricks);
    const d = isObj(r.data) ? r.data : {};
    return { outputs: { issues: Array.isArray(d.issues) ? d.issues : [] }, source: src };
  }
  if (id === 'block.list' || id === 'block.unused') {
    const r = await callWithRetry(settings, 'GET', '/api/v1/blocks', undefined, bricks);
    const blks = (isObj(r.data) && Array.isArray(r.data.blocks) ? r.data.blocks : []) as Record<string, unknown>[];
    return {
      outputs: { blocks: (id === 'block.unused' ? blks.filter(b => b.unused) : blks).map(b => String(b.name || '')) },
      source: src,
    };
  }
  if (id === 'block.count') {
    const hasPreFilter = Boolean(bOpts.regex) || bricks.some(b => b.enabled && (b.phase || brickDef(b.brickId)?.phase) === 'pre');
    if (hasEntInput || hasPreFilter) return null;
    const target = String(prm.blockName ?? inp.blockName ?? 'PT-A1').trim();
    const r = await callWithRetry(settings, 'GET', '/api/v1/blocks', undefined, bricks);
    const blks = (isObj(r.data) && Array.isArray(r.data.blocks) ? r.data.blocks : []) as Record<string, unknown>[];
    if (!target) return { outputs: { count: 0 }, source: src };
    const matchedTotal = blks.reduce((sum, b) => {
      const bName = String(b.name || '').trim();
      if (!bName || /^(\*model_space|\*paper_space)/i.test(bName)) return sum;
      return matchesAnyCadPattern(bName, target) ? sum + Number(b.count ?? 0) : sum;
    }, 0);
    return { outputs: { count: matchedTotal }, source: src };
  }
  if (id === 'block.replace') {
    const r = await callWithRetry(settings, 'POST', '/api/v1/blocks/replace', {
      handles: firstEnts.map(e => e.handle),
      newBlock: String(inp.newBlock || 'PT-A2'),
      confirmDestructive: Boolean(ctx.confirmDestructive),
      simulation: ctx.simulation,
    }, bricks);
    const d = isObj(r.data) ? r.data : {};
    return { outputs: { count: Number(d.count ?? 0) }, source: src };
  }
  if (id === 'block.renameSelected') {
    if (!firstEnts.length) throw new Error('Aucune entité en entrée : sélectionnez des blocs dans AutoCAD.');
    const blocks = firstEnts.filter(e => /^INSERT$/i.test(String(e.type || '')));
    if (!blocks.length) throw new Error('Aucun bloc (INSERT) trouvé dans la sélection.');
    const cfg = readBlockRenameConfig(prm);
    const sorted = sortBlocksForReading(blocks);
    const names = sorted.map((_, i) => formatBlockRename(cfg, i));
    const items = sorted.map((e, i) => ({
      handle: e.handle, name: names[i], dx: cfg.offsetX, dy: cfg.offsetY,
      scale: cfg.scale, rotation: cfg.rotation,
    }));
    const r = await callWithRetry(settings, 'POST', '/api/v1/blocks/rename-selected', {
      items,
      attributeTag: 'MARK',
      createMissingAttribute: true,
      skipLocked: bOpts.skipLocked !== false,
      simulation: ctx.simulation,
    }, bricks);
    const d = isObj(r.data) ? r.data : {};
    const details = Array.isArray(d.items) ? (d.items as Record<string, unknown>[]) : [];
    const table = buildBlockRenameRows(sorted, names, cfg, details, ctx.simulation ? 'DRY-RUN' : 'OK');
    const entities = sorted.map((e, i) => {
      const det = isObj(details[i]) ? details[i] : {};
      if (/ignore|skipp|sans mark/i.test(String(det.status || ''))) return e;
      return {
        ...e,
        mark: names[i],
        x: Math.round((e.x + cfg.offsetX) * 1000) / 1000,
        y: Math.round((e.y + cfg.offsetY) * 1000) / 1000,
        rot: Math.round((e.rot + cfg.rotation) * 100) / 100,
        scale: Math.round(((e.scale ?? 1) * cfg.scale) * 10000) / 10000,
      };
    });
    const ignored = sorted.length - entities.filter((_, i) => !/ignore|skipp|sans mark/i.test(String((isObj(details[i]) ? details[i] : {}).status || ''))).length;
    const last = names[names.length - 1];
    return {
      outputs: {
        table,
        count: Number(d.count ?? (sorted.length - ignored)),
        status: `${ctx.simulation ? 'DRY-RUN LIVE' : 'LIVE'} : ${names.length - ignored} bloc(s) renommé(s)${ignored ? ` · ${ignored} ignoré(s)` : ''} — ${names[0]} … ${last}${ctx.simulation ? ' (aucune écriture)' : ''}`,
        entities: sel(entities),
      },
      source: src,
    };
  }
  if (id === 'block.gridTagging') {
    if (!firstEnts.length) throw new Error('Aucune entité en entrée : sélectionnez les axes (lignes/polylignes) dans AutoCAD.');
    const cfg = gridConfigFromParams(prm);
    const exRes = await callWithRetry(settings, 'POST', '/api/v1/selection/query', {
      space: 'Model', etype: 'INSERT', limit: 5000,
    }, bricks);
    const exData = isObj(exRes.data) ? exRes.data : {};
    const existingBlocks = (Array.isArray(exData.entities) ? exData.entities : [])
      .filter(isObj)
      .map(raw => mapDtoToCadEnt(raw as Record<string, unknown>));
    const plan = buildGridAxesPlan(firstEnts, existingBlocks, cfg, { documentName: String(prm.documentName || '') || undefined });
    const needsBlockDef = plan.items.some(it => it.action === 'INSERT' || it.action === 'REPLACE');
    if (needsBlockDef) {
      const blkRes = await callWithRetry(settings, 'GET', '/api/v1/blocks', undefined, bricks);
      const blkData = isObj(blkRes.data) ? blkRes.data : {};
      const names = (Array.isArray(blkData.blocks) ? blkData.blocks : [])
        .map(b => (isObj(b) ? String(b.name || '') : ''));
      if (!names.some(n => n.toLowerCase() === cfg.blockName.toLowerCase())) {
        throw new Error(`Bloc d’étiquette introuvable dans le DWG : « ${cfg.blockName} ». Créez la définition du bloc ou choisissez un bloc existant.`);
      }
    }
    const res = await callWithRetry(settings, 'POST', '/api/v1/blocks/grid-tagging', {
      simulation: ctx.simulation,
      blockName: cfg.blockName,
      attributeTag: cfg.attributeTag,
      autoCreateLayer: cfg.autoCreateLayer,
      skipLocked: bOpts.skipLocked !== false,
      items: plan.items,
    }, bricks);
    const d = isObj(res.data) ? res.data : {};
    const details = (Array.isArray(d.items) ? d.items : []).filter(isObj) as GridTaggingResultDetail[];
    const applied = applyGridTaggingResult(plan, details, { simulation: ctx.simulation, live: true });
    const liveCount = typeof d.count === 'number' && Number.isFinite(d.count) ? d.count : applied.count;
    const liveStatus = `${ctx.simulation ? 'DRY-RUN LIVE' : 'LIVE'} : ${liveCount} étiquette(s) ${ctx.simulation ? 'préparée(s) — aucune écriture' : 'écrite(s)'} · ${applied.status}`;
    return {
      outputs: {
        table: applied.table,
        count: liveCount,
        status: liveStatus,
        entities: sel(applied.entities),
        report: applied.report,
        detectedLayers: plan.detectedLayers,
        items: plan.items,
      },
      source: src,
      hasWarning: applied.hasWarning,
    };
  }
  if (id === 'anno.findReplace') {
    const r = await callWithRetry(settings, 'POST', '/api/v1/annotations/find-replace', {
      handles: firstEnts.map(e => e.handle),
      find: String(inp.find || 'PT-'),
      replace: String(inp.replace ?? 'PT-NEW-'),
      caseSensitive: bOpts.caseSensitive !== undefined ? Boolean(bOpts.caseSensitive) : true,
      simulation: ctx.simulation,
    }, bricks);
    const d = isObj(r.data) ? r.data : {};
    return { outputs: { count: Number(d.count ?? 0) }, source: src };
  }
  if (id === 'anno.audit') {
    const r = await callWithRetry(settings, 'POST', '/api/v1/annotations/audit', {
      handles: firstEnts.map(e => e.handle),
      minTextHeight: bOpts.minTextHeight !== undefined ? num(bOpts.minTextHeight, 15) : 15,
      ...bOpts,
    }, bricks);
    const d = isObj(r.data) ? r.data : {};
    return { outputs: { issues: Array.isArray(d.issues) ? d.issues : [] }, source: src };
  }
  if (id === 'create.table') {
    const norm = normalizeDataTable(inp.table);
    const layer = String(bOpts.layer || prm.layer || 'AXES-POTEAUX');
    const title = String(prm.title ?? 'Coordonnées').trim();
    const pointMode = String(prm.pointMode || 'Point cliqué dans AutoCAD');
    const interactivePoint = !/coordonn/i.test(pointMode);
    let x = num(prm.x, 50);
    let y = num(prm.y, 40);
    let z = num(bOpts.elevation !== undefined ? bOpts.elevation : prm.z, 0);
    const textHeight = num(prm.textHeight, 2.5);
    const rowHeight = num(prm.rowHeight, 8);
    const columnWidth = Math.max(0, num(prm.columnWidth, 0));
    const includeHeader = prm.includeHeader !== false;
    if (!(textHeight > 0)) throw new Error('Hauteur de texte invalide : saisissez une valeur > 0.');
    if (!(rowHeight > 0)) throw new Error('Hauteur de ligne invalide : saisissez une valeur > 0.');
    const echo = { __type: 'DataTable', rows: norm.tableRows };
    const pointLabel = interactivePoint ? 'point cliqué dans AutoCAD' : `(${x}, ${y})`;
    const label = `${norm.rows.length} ligne(s) × ${norm.columns.length} colonne(s) — calque ${layer} — ${pointLabel}`;
    if (ctx.simulation) {
      return {
        outputs: {
          status: `Aperçu tableau AutoCAD (dry-run, aucune écriture) : ${label}${interactivePoint ? ' — le point sera demandé dans AutoCAD en Live' : ''}`,
          rows: norm.rows.length, table: echo, simulation: true,
        },
        source: src,
      };
    }
    if (interactivePoint) {
      const pr = await callWithRetry(settings, 'POST', '/api/v1/selection/point', {
        message: 'Cliquez le point d’insertion du tableau dans AutoCAD :',
      }, bricks, { attempts: 1, timeoutMs: 300000 });
      const pd = isObj(pr.data) ? pr.data : {};
      if (pd.cancelled === true || pd.ok === false || pd.status === 'cancelled' || pd.status === 'canceled') {
        const why = pd.error ? String(pd.error) : 'sélection du point annulée dans AutoCAD';
        throw new Error(`[TABLE LIVE] ${why} : aucun tableau inséré.`);
      }
      const px = num(pd.x, Number.NaN);
      const py = num(pd.y, Number.NaN);
      if (!Number.isFinite(px) || !Number.isFinite(py)) {
        throw new Error('[TABLE LIVE] Le bridge n’a retourné aucun point d’insertion valide.');
      }
      x = px;
      y = py;
      z = num(pd.z, z);
    }
    const payload: Record<string, unknown> = {
      kind: 'TABLE', layer,
      title,
      x, y, z, x1: x, y1: y, z1: z,
      columns: norm.columns,
      rows: norm.rows.map(r => r.map(v => String(v))),
      header: includeHeader,
      textHeight, rowHeight, columnWidth,
      ...bOpts,
      simulation: false,
    };
    payload.kind = 'TABLE';
    payload.layer = layer;
    payload.title = title;
    payload.x = x; payload.y = y; payload.z = z;
    payload.x1 = x; payload.y1 = y; payload.z1 = z;
    payload.columns = norm.columns;
    payload.rows = norm.rows.map(r => r.map(v => String(v)));
    payload.header = includeHeader;
    payload.textHeight = textHeight;
    payload.rowHeight = rowHeight;
    payload.columnWidth = columnWidth;
    payload.autoCreateLayer = bOpts.autoCreateLayer !== undefined ? Boolean(bOpts.autoCreateLayer) : true;
    const r = await callWithRetry(settings, 'POST', '/api/v1/entities/create', payload, bricks);
    const d = isObj(r.data) ? r.data : {};
    if (d.ok === false) throw new Error(`[TABLE LIVE] ${String(d.error || d.message || 'création du tableau refusée')}`);
    return {
      outputs: {
        status: `Tableau AutoCAD inséré : ${norm.rows.length} ligne(s) × ${norm.columns.length} colonne(s) — calque ${layer} — (${x}, ${y})${d.handle ? ` — handle ${String(d.handle)}` : ''}`,
        rows: norm.rows.length,
        table: echo,
      },
      source: src,
    };
  }
  if (id === 'create.blocksAtPoints') {
    const points = asList(inp.points);
    if (!points.length) throw new Error('Aucun point fourni : impossible d’insérer les blocs.');
    if (points.length > 5000) throw new Error(`Trop de points (${points.length} > 5000).`);
    const details = asList(inp.details);
    const block = String(inp.block || 'PT-A1');
    const layer = String(bOpts.layer || inp.layer || 'STRUCTURE');
    const rot = num(bOpts.rotation !== undefined ? bOpts.rotation : prm.rotation, 0);
    const scale = num(bOpts.scale !== undefined ? bOpts.scale : prm.scale, 1);
    if (!Number.isFinite(scale) || Math.abs(scale) < 1e-6) {
      throw new Error('Échelle du bloc invalide : saisissez un facteur non nul (ex. 1, 0.5, 2).');
    }
    const plan = buildBlockPointPlan(points, details, prm, block, rot);
    const fillMissing = prm.fillMissingAttrs === true;
    if (ctx.simulation) {
      const preview = plan.map((item, i) => {
        const c = item.point;
        return mapDtoToCadEnt({
          handle: `DRY-${i + 1}`, type: 'INSERT', layer, block,
          x: c.x, y: c.y, z: c.z, rot: item.rotation !== undefined ? item.rotation : rot, scale,
          mark: item.label || (bOpts.mark ? String(bOpts.mark) : ''),
          attributes: item.attrs,
        });
      });
      return { outputs: { entities: sel(preview), count: preview.length, simulation: true }, source: src };
    }
    const blkRes = await callWithRetry(settings, 'GET', '/api/v1/blocks', undefined, bricks);
    const defs = (isObj(blkRes.data) && Array.isArray(blkRes.data.blocks) ? blkRes.data.blocks : []) as Record<string, unknown>[];
    const blockDef = defs.find(b => String(b.name || '').trim().toLowerCase() === block.trim().toLowerCase());
    if (defs.length > 0 && !blockDef) {
      throw new Error(`Bloc « ${block} » introuvable dans le DWG (définitions : ${defs.slice(0, 8).map(b => String(b.name || '?')).join(', ')}).`);
    }
    const detectedAttrTags: string[] = [];
    if (blockDef) {
      const rawDefs = Array.isArray(blockDef.attributes) ? blockDef.attributes : Array.isArray(blockDef.attributeDefs) ? blockDef.attributeDefs : [];
      for (const raw of rawDefs) {
        if (!isObj(raw)) continue;
        if (raw.constant === true) continue;
        const attrTag = String(raw.tag ?? raw.name ?? '').trim();
        if (!attrTag || safeAttrTag(attrTag) !== attrTag) continue;
        if (!detectedAttrTags.some(t => t.toLowerCase() === attrTag.toLowerCase())) detectedAttrTags.push(attrTag);
      }
    }
    const requestedTag = safeAttrTag(String(prm.attributeTag ?? '').trim());
    if (requestedTag && detectedAttrTags.length && !detectedAttrTags.some(t => t.toLowerCase() === requestedTag.toLowerCase())) {
      throw new Error(`L’attribut « ${requestedTag} » n’existe pas dans le bloc « ${block} ». Attributs détectés : ${detectedAttrTags.join(', ')}. Choisissez l’attribut à renseigner dans « Insérer un bloc aux sommets ».`);
    }
    const created: CadEnt[] = [];
    for (const item of plan) {
      const c = item.point;
      const itemRot = item.rotation !== undefined ? item.rotation : rot;
      const payload: Record<string, unknown> = {
        kind: 'INSERT', block, layer,
        x: c.x, y: c.y, z: c.z, x1: c.x, y1: c.y, z1: c.z,
        rotation: itemRot, scale,
        ...bOpts,
        simulation: false,
      };
      payload.kind = 'INSERT'; payload.block = block; payload.layer = layer;
      payload.x = c.x; payload.y = c.y; payload.z = c.z;
      payload.rotation = itemRot;
      payload.scale = scale;
      payload.autoCreateLayer = bOpts.autoCreateLayer !== undefined ? Boolean(bOpts.autoCreateLayer) : true;
      Object.assign(payload, pickAutoCreateLayerColor(prm, bOpts));
      if (item.attrs && Object.keys(item.attrs).length) payload.attributes = item.attrs;
      if (fillMissing) payload.fillMissingAttrs = true;
      const r = await callWithRetry(settings, 'POST', '/api/v1/entities/create', payload, bricks);
      const d = isObj(r.data) ? r.data : {};
      const returnedAttrs = isObj(d.attributes) ? d.attributes : item.attrs;
      created.push(mapDtoToCadEnt({
        handle: d.handle ? String(d.handle) : `NEW${created.length + 1}`,
        type: 'INSERT', layer: d.layer ? String(d.layer) : layer, block,
        x: c.x, y: c.y, z: c.z, rot: itemRot, scale,
        mark: item.label || (bOpts.mark ? String(bOpts.mark) : ''),
        attributes: returnedAttrs,
      }));
    }
    return { outputs: { entities: sel(created), count: created.length }, source: src };
  }
  if (id.startsWith('create.')) {
    const kindMap: Record<string, string> = {
      'create.line': 'LINE', 'create.polyline': 'LWPOLYLINE', 'create.circle': 'CIRCLE',
      'create.text': 'TEXT', 'create.blockref': 'INSERT', 'create.rectangle': 'RECTANGLE',
    };
    const c = pt(inp.center || inp.position || inp.start || inp.corner1, { x: 0, y: 0, z: 0 });
    const c2 = pt(inp.end || inp.corner2, { x: c.x + 100, y: c.y + 60, z: c.z });
    const payload: Record<string, unknown> = {
      kind: kindMap[id] || 'LINE',
      layer: String(inp.layer || '0'),
      x: c.x, y: c.y, z: c.z, x1: c.x, y1: c.y, z1: c.z, x2: c2.x, y2: c2.y, z2: c2.z,
      radius: num(inp.radius, 75),
      text: inp.text !== undefined ? String(inp.text) : undefined,
      height: num(inp.height, 25),
      block: inp.block !== undefined ? String(inp.block) : undefined,
      closed: inp.closed !== undefined ? Boolean(inp.closed) : true,
      points: Array.isArray(inp.points) ? inp.points : undefined,
      ...bOpts,
      simulation: ctx.simulation,
    };
    payload.autoCreateLayer = bOpts.autoCreateLayer !== undefined ? Boolean(bOpts.autoCreateLayer) : Boolean(String(inp.layer || '').trim());
    Object.assign(payload, pickAutoCreateLayerColor(prm, bOpts));
    const r = await callWithRetry(settings, 'POST', '/api/v1/entities/create', payload, bricks);
    const d = isObj(r.data) ? r.data : {};
    return {
      outputs: { entity: d.handle ? mapDtoToCadEnt({ handle: d.handle, type: payload.kind, layer: d.layer || payload.layer, x: c.x, y: c.y, z: bOpts.elevation ?? c.z }) : d },
      source: src,
    };
  }
  if (id === 'mod.move' || id === 'mod.copy' || id === 'mod.rotate' || id === 'mod.scale' || id === 'mod.mirror' || id === 'mod.changeLayer' || id === 'mod.erase') {
    const opMap: Record<string, string> = {
      'mod.move': 'MOVE', 'mod.copy': 'COPY', 'mod.rotate': 'ROTATE', 'mod.scale': 'SCALE',
      'mod.mirror': 'MIRROR', 'mod.changeLayer': 'CHANGE_LAYER', 'mod.erase': 'ERASE',
    };
    const handles = firstEnts.map(e => e.handle);
    const payload: Record<string, unknown> = {
      op: opMap[id],
      handles,
      dx: num(inp.dx, 0), dy: num(inp.dy, 0),
      angle: num(inp.angle, 0), factor: num(inp.factor, 1),
      mirrorX: num(inp.mirrorX, 0), mirrorY: num(inp.mirrorY, 100),
      layer: id === 'mod.changeLayer' ? String(prm.layer || 'STRUCTURE') : undefined,
      confirmDestructive: Boolean(ctx.confirmDestructive),
      ...bOpts,
      simulation: ctx.simulation,
    };
    const r = await callWithRetry(settings, 'POST', '/api/v1/entities/modify', payload, bricks);
    const d = isObj(r.data) ? r.data : {};
    if (id === 'mod.erase') {
      return { outputs: { status: ctx.simulation ? `DRY-RUN LIVE : ${String(d.modified ?? 0)} ciblée(s), 0 supprimée` : `LIVE : ${String(d.modified ?? 0)} supprimée(s)` }, source: src };
    }
    return { outputs: { entities: sel(firstEnts), modified: d.modified, createdHandles: d.createdHandles }, source: src };
  }
  if (id === 'cs.transaction') {
    const r = await callWithRetry(settings, 'POST', '/api/v1/transaction/execute', {
      handles: firstEnts.map(e => e.handle),
      ...bOpts,
      simulation: ctx.simulation,
    }, bricks);
    const d = isObj(r.data) ? r.data : {};
    return { outputs: { status: String(d.status || `Transaction C# (${Number(d.count ?? firstEnts.length)} entité(s))`) }, source: src };
  }
  if (id === 'file.batch') {
    const compiled = compileBricksToPipelinePayload('BatchSideDb', bricks, { simulation: ctx.simulation });
    const r = await callWithRetry(settings, 'POST', '/api/v1/batch/process', {
      folder: String(inp.folder || ''),
      limit: num(prm.limit, 25),
      runQa: prm.runQa !== false,
      autoFix: Boolean(prm.autoFix),
      fallbackLayer: String(prm.fallbackLayer || bOpts.fallbackLayer || 'STRUCTURE'),
      steps: Array.isArray(compiled.steps) ? compiled.steps : [],
      simulation: ctx.simulation,
    }, bricks);
    const d = isObj(r.data) ? r.data : {};
    return {
      outputs: { report: { __type: 'DataTable', rows: Array.isArray(d.rows) ? d.rows : [] } },
      source: src,
    };
  }
  if (id === 'file.exportPdf' || id === 'file.exportDxf') {
    const isPdf = id === 'file.exportPdf';
    const docIn = isObj(inp.document) ? inp.document : null;
    const rawOut = typeof prm.outputPath === 'string' && prm.outputPath.trim()
      ? prm.outputPath.trim()
      : (docIn && typeof docIn.path === 'string' && docIn.path.toLowerCase().endsWith('.dwg')
        ? docIn.path.slice(0, -4) + (isPdf ? '.pdf' : '.dxf')
        : '');
    const finalOut = rawOut ? withNoOverwrite(rawOut, bricks) : '';
    const r = await callWithRetry(
      settings,
      'POST',
      isPdf ? '/api/v1/document/export-pdf' : '/api/v1/document/export-dxf',
      { ...(finalOut ? { outputPath: finalOut } : {}), simulation: ctx.simulation },
      bricks,
    );
    const d = isObj(r.data) ? r.data : {};
    return { outputs: { path: String(d.path || ''), exported: Boolean(d.exported) }, source: src };
  }
  if (id === 'qa.audit' || id === 'qa.duplicates' || id === 'cs.validate') {
    const payload: Record<string, unknown> = {
      checkDuplicates: id === 'qa.duplicates',
      ...bOpts,
      simulation: ctx.simulation,
    };
    const r = await callWithRetry(settings, 'POST', '/api/v1/qa/audit', payload, bricks);
    const d = isObj(r.data) ? r.data : {};
    return { outputs: { issues: d.issues || [], score: d.score ?? 100 }, source: src };
  }
  if (id === 'pipe.chain' || id === 'pipe.transaction') {
    const payload = compileBricksToPipelinePayload(String(prm.name || node.defId), bricks, {
      simulation: ctx.simulation,
      handles: firstEnts.map(e => e.handle),
      atomic: prm.atomic !== false,
      stopOnError: prm.stopOnError !== false,
      rollbackOnError: prm.rollbackOnError !== false,
    });
    const r = await callWithRetry(settings, 'POST', '/api/v1/pipeline/execute', payload, bricks);
    const d = isObj(r.data) ? r.data : {};
    const rawSteps = (Array.isArray(d.steps) ? d.steps : []) as Record<string, unknown>[];
    const traces: BrickTrace[] = rawSteps.map((s, i) => {
      const b = bricks[i];
      const bd = b ? brickDef(b.brickId) : undefined;
      const st = String(s.status || 'ok') as BrickTrace['status'];
      return {
        id: String(s.id || `s${i + 1}`), brickId: b?.brickId || String(s.op || 'step'),
        key: bd?.key || 'St', name: String(s.label || s.op || 'Étape'),
        phase: 'post', status: st, inCount: Number(s.inCount ?? 0), outCount: Number(s.outCount ?? 0),
        summary: String(s.summary || 'OK'), ms: Number(s.elapsedMs ?? 0),
      };
    });
    if (d.ok !== true) {
      const err = new Error(`Pipeline LIVE échoué${d.rolledBack ? ' (ROLLBACK effectué)' : ''} : ${traces.find(t => t.status === 'error')?.summary || 'erreur étape'}`) as Error & { brickTraces?: BrickTrace[] };
      err.brickTraces = traces;
      throw err;
    }
    const list = (Array.isArray(d.entities) ? d.entities : []).map(x => mapDtoToCadEnt(x as Record<string, unknown>));
    const traceTable = { __type: 'DataTable', rows: traces.map((t, i) => ({ '#': i + 1, Brique: `[${t.key}] ${t.name}`, Statut: t.status, In: t.inCount, Out: t.outCount, 'ms': t.ms, Résumé: t.summary })) };
    return {
      outputs: id === 'pipe.chain'
        ? { entities: sel(list), trace: traceTable, ok: true }
        : { entities: sel(list), status: d.committed ? `TX LIVE commitée (${list.length} ent.)` : `TX LIVE dry-run annulée (${list.length} ent.)` },
      source: src,
      traces,
      hasWarning: traces.some(t => t.status === 'warn'),
    };
  }
  if (id === 'pipe.sequence') {
    const steps = parseSequenceSteps(prm.sequenceJson);
    const hasCountOrAudit = steps.some(s => s.enabled && (s.op === 'count' || s.op === 'audit'));
    if (hasCountOrAudit) return null;
    const payload = compileSequenceToBridgePayload(String(prm.name || 'Séquence-CAO'), steps, {
      simulation: ctx.simulation,
      handles: firstEnts.map(e => e.handle),
      rollbackOnError: prm.rollbackOnError !== false,
    });
    const r = await callWithRetry(settings, 'POST', '/api/v1/pipeline/execute', payload, bricks);
    const d = isObj(r.data) ? r.data : {};
    const rawSteps = (Array.isArray(d.steps) ? d.steps : []) as Record<string, unknown>[];
    const traces: BrickTrace[] = rawSteps.map((s, i) => ({
      id: String(s.id || `seq_${i + 1}`),
      brickId: String(s.op || 'seq'),
      key: 'SEQ',
      name: String(s.label || s.op || 'Étape'),
      phase: 'post',
      status: String(s.status || 'ok') as BrickTrace['status'],
      inCount: Number(s.inCount ?? 0),
      outCount: Number(s.outCount ?? 0),
      summary: String(s.summary || 'OK'),
      ms: Number(s.elapsedMs ?? 0),
    }));
    const traceTable = {
      __type: 'DataTable',
      rows: traces.map((t, i) => ({
        '#': i + 1, Étape: t.name, Élément: '*', Action: t.key,
        Entrée: t.inCount, Sortie: t.outCount, Statut: d.rolledBack ? 'rollback' : t.status,
        ms: t.ms, Détail: t.summary,
      })),
    };
    const ok = d.ok === true;
    const rolledBack = Boolean(d.rolledBack);
    if (!ok && !rolledBack) {
      const err = new Error(`Séquence LIVE échouée : ${traces.find(t => t.status === 'error')?.summary || 'erreur étape'}`) as Error & { brickTraces?: BrickTrace[] };
      err.brickTraces = traces;
      throw err;
    }
    const list = (Array.isArray(d.entities) ? d.entities : []).map(x => mapDtoToCadEnt(x as Record<string, unknown>));
    return {
      outputs: { entities: sel(list), trace: traceTable, ok, rolledBack },
      source: src,
      traces,
      hasWarning: !ok || traces.some(t => t.status === 'warn'),
    };
  }
  return null;
}

function executeCoreLocal(
  node: WNode,
  inp: Record<string, unknown>,
  ctx: ExecCtx,
  bricks: NodeBrick[],
): { outputs: Record<string, unknown>; traces: BrickTrace[]; hasWarning: boolean; highlightHandles?: string[]; zoomRequested?: boolean; isPureCore: boolean } {
  const def = nodeDef(node.defId);
  const prm = node.params;
  const layers = ctx.layers || INITIAL_LAYERS;
  const bOpts = compileBricksToBridgeOptions(bricks);
  const id = def.id;
  const isPipelineNode = id === 'pipe.chain' || id === 'pipe.transaction' || id === 'pipe.foreach' || id === 'pipe.forEachList' || id === 'pipe.sequence';
  const traces: BrickTrace[] = [];
  let hasWarning = false;
  let highlightHandles: string[] | undefined;
  let zoomRequested = false;
  let regexOpt: RegExp | null = null;
  if (bOpts.regex) {
    const compiled = compileUserRegex(String(bOpts.regex), bOpts.caseSensitive ? '' : 'i');
    if (compiled.ok) {
      regexOpt = compiled.regex;
    } else {
      hasWarning = true;
      traces.push({
        id: 'regex-option', brickId: 'sel.filterSub', key: 'Rx', name: 'Motif Regex',
        phase: 'option', status: 'warn', inCount: 0, outCount: 0,
        summary: compiled.error, ms: 0,
      });
    }
  }

  // Pré-briques (sur les entités sources ou en entrée)
  const preBricks = isPipelineNode ? [] : bricks.filter(b => (b.phase || brickDef(b.brickId)?.phase) === 'pre');
  let ents: CadEnt[] = ctx.entities;
  let rawFirst: CadEnt[] = [];
  let hasEntInput = false;
  for (const k of Object.keys(inp)) {
    const v = inp[k];
    if (v && typeof v === 'object' && (Array.isArray((v as { entities?: unknown }).entities) || 'handle' in (v as object) || (Array.isArray(v) && v.length && isObj(v[0]) && 'handle' in v[0]))) {
      rawFirst = asEnts(v);
      hasEntInput = true;
      break;
    }
  }

  if (preBricks.length) {
    if (hasEntInput) {
      const pr = applyBricksToEntities(rawFirst, preBricks, { layers });
      rawFirst = pr.entities; traces.push(...pr.traces); hasWarning = hasWarning || pr.hasWarning;
    } else if (def.cat === 'selection' || id === 'cs.nativeSelection' || id === 'qa.audit') {
      const pr = applyBricksToEntities(ents, preBricks, { layers });
      ents = pr.entities; traces.push(...pr.traces); hasWarning = hasWarning || pr.hasWarning;
    }
  }
  if (!isPipelineNode) traces.push(...optionTraces(bricks));

  const firstEntInput = (): CadEnt[] => rawFirst;
  const out: Record<string, unknown> = {};
  const isPureCore = def.engine === 'Core' || def.cat === 'reader' || def.cat === 'geometry' || def.cat === 'excel' || id === 'file.quantity' || id === 'layer.groupBy' || id === 'block.groupBy' || id === 'block.attributes' || id === 'block.count' || id === 'aux.overkill' || id === 'aux.flatten';

  const applyRegexOpt = (list: CadEnt[]) => {
    if (!bOpts.regex || !regexOpt) return list;
    const rx = regexOpt;
    return list.filter(e => rx.test(e.block || '') || rx.test(e.mark || '') || rx.test(e.text || '') || rx.test(e.layer));
  };

  switch (id) {
    case 'doc.active': case 'doc.open': case 'doc.switch':
      out.document = { ...DOCUMENT, identity: 'DEMO-9F3C-AUTO2026' }; break;
    case 'doc.list': out.documents = [DOCUMENT.name, '_recup.dwg', 'XREF_PLAN.dwg']; break;
    case 'doc.info': out.info = { name: DOCUMENT.name, units: DOCUMENT.units, layout: DOCUMENT.layout, entities: ents.length, version: DOCUMENT.version }; break;
    case 'doc.units': out.units = DOCUMENT.units; break;
    case 'doc.layout': out.layout = DOCUMENT.layout; break;
    case 'doc.extents': out.min = DOCUMENT.extentsMin; out.max = DOCUMENT.extentsMax; break;
    case 'doc.regen': out.status = 'REGEN OK (démo locale)'; break;
    case 'sel.all': out.selection = sel(applyRegexOpt(ents)); break;
    case 'sel.interactive': {
      const blocked = new Set(layers.filter(l => l.locked || l.frozen).map(l => l.name.toUpperCase()));
      const msg = String(prm.message || '');
      const mode = String(prm.selectionMode || '').trim();
      if (/^tout\b/i.test(mode)) {
        out.selection = sel(applyRegexOpt(ents));
        out.status = `Sélection « Tout le dessin » (démo) : ${asEnts(out.selection).length} entité(s)`;
        break;
      }
      const wantsAxes = /axe|poteau|intersection|implantation/i.test(msg);
      const wantsBlocks = /bloc|block|renomm/i.test(msg);
      let picked: CadEnt[] = [];
      if (wantsAxes) {
        const axisLike = ents.filter(e => /^(LINE|.*POLYLINE)$/i.test(e.type) && !blocked.has(e.layer.toUpperCase()));
        const onAxisLayer = axisLike.filter(e => /AXE|POTEAU/i.test(e.layer));
        picked = onAxisLayer.length ? onAxisLayer : axisLike.slice(0, 4);
      } else if (wantsBlocks) {
        picked = ents.filter(e => /^INSERT$/i.test(e.type) && !blocked.has(e.layer.toUpperCase()));
      } else {
        const pickedPoly = ents.find(e => /POLYLINE/i.test(e.type) && Array.isArray(e.points) && e.points.length > 0 && !blocked.has(e.layer.toUpperCase()));
        picked = pickedPoly ? [pickedPoly] : ents.filter(e => e.layer === 'STRUCTURE').slice(0, 1);
      }
      out.selection = sel(picked);
      out.status = `Sélection interactive (démo) : ${picked.length} entité(s) simulée(s) — en Live, cliquez dans AutoCAD`;
      break;
    }
    case 'sel.byLayer': {
      const pat = String(prm.layer || inp.layer || 'STRUCTURE');
      const cs = Boolean(bOpts.caseSensitive);
      out.selection = sel(applyRegexOpt(ents.filter(e => matchesAnyCadPattern(e.layer, pat, { caseSensitive: cs }))));
      break;
    }
    case 'sel.byType': {
      const pat = String(prm.etype || 'INSERT');
      out.selection = sel(applyRegexOpt(ents.filter(e => matchesAnyCadPattern(e.type, pat))));
      break;
    }
    case 'sel.byBlock': {
      const pfx = String(prm.prefix || 'PT-');
      const cs = Boolean(bOpts.caseSensitive);
      out.selection = sel(applyRegexOpt(ents.filter(e => matchesAnyCadPattern(e.block || '', pfx, { caseSensitive: cs, defaultMode: 'prefix' }))));
      break;
    }
    case 'sel.byHandle': out.selection = sel(ents.filter(e => e.handle === String(inp.handle || '2A1F'))); break;
    case 'sel.previous': out.selection = sel(ents.filter(e => e.layer === 'ARCHI')); break;
    case 'sel.window': case 'sel.crossing': {
      const x0 = num(inp.xMin), x1 = num(inp.xMax, 600), y0 = num(inp.yMin);
      const y1 = num(inp.yMax, 400);
      out.selection = sel(applyRegexOpt(ents.filter(e => e.x >= x0 && e.x <= x1 && e.y >= y0 && e.y <= y1))); break;
    }
    case 'sel.advanced': {
      const logic = String(prm.logic || 'AND');
      const cs = Boolean(bOpts.caseSensitive);
      const crits: ((e: CadEnt) => boolean)[] = [];
      if (prm.layer) crits.push(e => matchesAnyCadPattern(e.layer, String(prm.layer), { caseSensitive: cs }));
      if (prm.etype) crits.push(e => matchesAnyCadPattern(e.type, String(prm.etype)));
      if (prm.blockPrefix) crits.push(e => matchesAnyCadPattern(e.block || '', String(prm.blockPrefix), { caseSensitive: cs, defaultMode: 'prefix' }));
      if (prm.markContains) crits.push(e => matchesAnyCadPattern(e.mark || '', String(prm.markContains), { caseSensitive: cs, defaultMode: 'contains' }));
      if (prm.xMin !== '' && prm.xMin != null) crits.push(e => e.x >= num(prm.xMin));
      if (prm.xMax !== '' && prm.xMax != null) crits.push(e => e.x <= num(prm.xMax, 9999));
      if (prm.zMin !== '' && prm.zMin != null) crits.push(e => e.z > num(prm.zMin));
      const list = applyRegexOpt(!crits.length ? ents : ents.filter(e => logic === 'OR' ? crits.some(c => c(e)) : crits.every(c => c(e))));
      out.selection = sel(list);
      out.explanation = `${list.length} résultat(s) — logique ${logic} · ${crits.length} critère(s)${bricks.filter(b => b.enabled).length ? ` · ${bricks.filter(b => b.enabled).length} brique(s)` : ''}`;
      break;
    }
    case 'read.property': case 'read.handle': case 'read.text': {
      const list = firstEntInput(); const prop = String(prm.property || (id === 'read.handle' ? 'Handle' : id === 'read.text' ? 'Text' : 'Center'));
      out.values = list.map(e => prop === 'Handle' ? e.handle : prop === 'Layer' ? e.layer : prop === 'Type' ? e.type :
        prop === 'Center' ? { x: e.x, y: e.y, z: e.z } : prop === 'Length' ? e.length : prop === 'Area' ? e.area :
        prop === 'Text' ? (e.text || '') : prop === 'BlockName' ? (e.block || '—') : prop === 'Mark' ? (e.mark || '—') :
        prop === 'Color' ? e.color : e.lt);
      if (id === 'read.handle') out.handles = out.values;
      if (id === 'read.text') out.texts = out.values;
      break;
    }
    case 'read.bbox': {
      const l = firstEntInput(); if (!l.length) { out.min = DOCUMENT.extentsMin; out.max = DOCUMENT.extentsMax; break; }
      out.min = { x: Math.min(...l.map(e => e.x)), y: Math.min(...l.map(e => e.y)), z: Math.min(...l.map(e => e.z)) };
      out.max = { x: Math.max(...l.map(e => e.x)), y: Math.max(...l.map(e => e.y)), z: Math.max(...l.map(e => e.z)) };
      break;
    }
    case 'read.geometry': { const l = firstEntInput(); out.geometry = l[0] || { type: 'LINE', x: 0, y: 0 }; break; }
    case 'read.attributes': out.attributes = firstEntInput().filter(e => e.block).map(e => ({ handle: e.handle, MARK: e.mark || '—', BLOCK: e.block })); break;
    case 'geo.point': {
      const g = num(bOpts.osnapGrid, 0);
      const sn = (v: number) => g > 0 ? Math.round(v / g) * g : v;
      out.point = { x: sn(num(inp.x, 250)), y: sn(num(inp.y, 180)), z: bOpts.elevation !== undefined ? num(bOpts.elevation) : num(inp.z) };
      break;
    }
    case 'geo.distance': case 'geo.angle': {
      const a = pt(inp.a), b = pt(inp.b, { x: 400, y: 300, z: 0 });
      if (id === 'geo.distance') out.distance = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      else { const ang = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI; out.angle = ang < 0 ? ang + 360 : ang; }
      break;
    }
    case 'geo.centroid': { const l = firstEntInput(); out.centroid = l.length ? { x: l.reduce((s, e) => s + e.x, 0) / l.length, y: l.reduce((s, e) => s + e.y, 0) / l.length, z: l.reduce((s, e) => s + e.z, 0) / l.length } : { x: 0, y: 0, z: 0 }; break; }
    case 'geo.area': out.area = firstEntInput().reduce((s, e) => s + e.area, 0); break;
    case 'geo.length': out.length = firstEntInput().reduce((s, e) => s + e.length, 0); break;
    case 'geo.offset': out.geometry = firstEntInput().map(e => ({ ...e, layer: bOpts.layer ? String(bOpts.layer) : e.layer, length: e.type === 'LINE' ? e.length + num(inp.distance, 50) * 2 : e.length })); break;
    case 'geo.transform': { const dx = num(inp.dx, 100), dy = num(inp.dy); out.geometry = firstEntInput().map(e => ({ ...e, x: e.x + dx, y: e.y + dy })); break; }
    case 'geo.divide': {
      const a = pt(inp.start, { x: 0, y: 0, z: 0 }), b = pt(inp.end, { x: 100, y: 0, z: 0 });
      const step = num(inp.step, 5);
      if (!(step > 0)) throw new Error('Le pas doit être strictement positif');
      const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      const n = Math.floor(len / step + 1e-9);
      if (n > 5000) throw new Error(`Trop de points (${n} > 5000) : augmentez le pas`);
      const pts: { x: number; y: number; z: number }[] = [];
      for (let i = 0; i <= n; i++) {
        const t = len === 0 ? 0 : (i * step) / len;
        pts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
      }
      if (prm.includeEnd !== false && len > 0 && len - n * step > 1e-6) pts.push({ ...b });
      const pfx = String(prm.prefix ?? 'PT-'), first = num(prm.firstNumber, 1);
      out.points = pts; out.count = pts.length; out.labels = pts.map((_, i) => `${pfx}${first + i}`);
      break;
    }
    case 'geo.polylineVertices': {
      const list = firstEntInput();
      const extracted = extractTargetPoints(list, prm);
      out.points = extracted.points;
      out.details = extracted.details;
      out.count = extracted.points.length;
      out.polylines = extracted.polylines;
      out.lines = extracted.lines;
      out.intersections = extracted.intersections;
      out.skipped = extracted.skipped;
      if (out.skipped) hasWarning = true;
      break;
    }
    case 'geo.lineIntersections': {
      const res = computeLineIntersections(firstEntInput(), {
        layerFilter: String(prm.layerFilter ?? ''),
        types: String(prm.types ?? 'Lignes + polylignes'),
        tolerance: num(prm.tolerance, 0.001),
        decimals: num(prm.decimals, 3),
        prefix: String(prm.prefix ?? 'POT-'),
        markerLayer: String(prm.markerLayer || 'AXES-POTEAUX'),
      });
      out.points = res.points;
      out.count = res.count;
      out.table = res.table;
      out.entities = sel(res.entities);
      out.skipped = res.skipped;
      if (res.skipped) hasWarning = true;
      break;
    }
    case 'pipe.confirm': out.entities = sel(firstEntInput()); out.confirmed = true; break;
    case 'geo.closest': { const p = pt(inp.point); const l = firstEntInput(); let best = p, bd = 1e18; l.forEach(e => { const d = Math.hypot(e.x - p.x, e.y - p.y); if (d < bd) { bd = d; best = { x: e.x, y: e.y, z: e.z }; } }); out.point = best; break; }
    case 'create.line': case 'create.rectangle': case 'create.polyline': case 'create.circle': case 'create.text': case 'create.blockref': {
      const layer = String(bOpts.layer || inp.layer || 'STRUCTURE');
      const g = num(bOpts.osnapGrid, 0);
      const sn = (v: number) => g > 0 ? Math.round(v / g) * g : v;
      const c = pt(inp.center || inp.position || inp.start || inp.corner1, { x: 300, y: 220, z: 0 });
      const ci = num(bOpts.colorIndex, 256);
      const created: CadEnt = {
        handle: 'NEW' + Math.floor(Math.random() * 0xFFFF).toString(16).toUpperCase(),
        type: id.includes('text') ? 'TEXT' : id.includes('circle') ? 'CIRCLE' : id.includes('block') ? 'INSERT' : id.includes('polyline') || id.includes('rectangle') ? 'LWPOLYLINE' : 'LINE',
        layer,
        block: inp.block ? String(inp.block) : undefined,
        text: inp.text ? String(inp.text) : undefined,
        x: sn(c.x), y: sn(c.y), z: bOpts.elevation !== undefined ? num(bOpts.elevation) : c.z,
        length: id === 'create.line' ? 250 : 0,
        area: id.includes('circle') ? Math.PI * num(inp.radius, 75) ** 2 : (id.includes('rectangle') || (id.includes('polyline') && bOpts.closed !== false)) ? 18000 : 0,
        color: ci !== 256 ? (ACI_HEX[ci] || '#34d399') : '#34d399',
        lt: String(bOpts.linetype || 'Continuous'),
        mark: bOpts.mark ? String(bOpts.mark) : (inp.text ? String(inp.text) : undefined),
        rot: num(bOpts.rotation, 0),
      };
      out.entity = created; break;
    }
    case 'create.blocksAtPoints': {
      const pts = asList(inp.points);
      if (!pts.length) throw new Error('Aucun point fourni : impossible d’insérer les blocs.');
      if (pts.length > 5000) throw new Error(`Trop de points (${pts.length} > 5000).`);
      const details = asList(inp.details);
      const block = String(inp.block || 'PT-A1');
      const layer = String(bOpts.layer || inp.layer || 'STRUCTURE');
      const g = num(bOpts.osnapGrid, 0);
      const sn = (v: number) => g > 0 ? Math.round(v / g) * g : v;
      const ci = num(bOpts.colorIndex, 256);
      const rot = num(bOpts.rotation !== undefined ? bOpts.rotation : prm.rotation, 0);
      const scale = num(bOpts.scale !== undefined ? bOpts.scale : prm.scale, 1);
      if (!Number.isFinite(scale) || Math.abs(scale) < 1e-6) {
        throw new Error('Échelle du bloc invalide : saisissez un facteur non nul (ex. 1, 0.5, 2).');
      }
      const plan = buildBlockPointPlan(pts, details, prm, block, rot);
      const created: CadEnt[] = plan.map((item, i) => {
        const c = item.point;
        return {
          handle: `NEW${Math.floor(Math.random() * 0xFFFF).toString(16).toUpperCase()}-${i + 1}`,
          type: 'INSERT', layer, block,
          x: sn(c.x), y: sn(c.y), z: bOpts.elevation !== undefined ? num(bOpts.elevation) : c.z,
          length: 0, area: 0,
          color: ci !== 256 ? (ACI_HEX[ci] || '#34d399') : '#34d399',
          lt: String(bOpts.linetype || 'Continuous'),
          mark: item.label || (bOpts.mark ? String(bOpts.mark) : undefined),
          rot: item.rotation !== undefined ? item.rotation : rot,
          scale,
          ...(item.attrs ? { attrs: item.attrs } : {}),
        };
      });
      out.entities = sel(created); out.count = created.length; break;
    }
    case 'create.table': {
      const norm = normalizeDataTable(inp.table);
      const layer = String(bOpts.layer || prm.layer || 'AXES-POTEAUX');
      const title = String(prm.title ?? 'Coordonnées').trim();
      const pointMode = String(prm.pointMode || 'Point cliqué dans AutoCAD');
      const interactivePoint = !/coordonn/i.test(pointMode);
      const x = num(prm.x, 50);
      const y = num(prm.y, 40);
      const textHeight = num(prm.textHeight, 2.5);
      const rowHeight = num(prm.rowHeight, 8);
      if (!(textHeight > 0)) throw new Error('Hauteur de texte invalide : saisissez une valeur > 0.');
      if (!(rowHeight > 0)) throw new Error('Hauteur de ligne invalide : saisissez une valeur > 0.');
      const pointLabel = interactivePoint ? 'point cliqué dans AutoCAD en Live' : `(${x}, ${y})`;
      const label = `${norm.rows.length} ligne(s) × ${norm.columns.length} colonne(s) — calque ${layer} — ${pointLabel}`;
      out.table = { __type: 'DataTable', rows: norm.tableRows };
      out.rows = norm.rows.length;
      out.title = title;
      out.status = ctx.simulation
        ? `Aperçu tableau AutoCAD (dry-run, aucune écriture) : ${label}`
        : `Tableau AutoCAD créé (démo, titre « ${title} » + en-têtes) : ${label}`;
      break;
    }
    case 'mod.move': case 'mod.copy': {
      const dx = bOpts.dx !== undefined ? num(bOpts.dx) : num(inp.dx, id === 'mod.copy' ? 0 : 100);
      const dy = bOpts.dy !== undefined ? num(bOpts.dy) : num(inp.dy, id === 'mod.copy' ? 200 : 0);
      const copies = Math.max(1, Math.min(50, num(bOpts.copies, 1)));
      const keep = id === 'mod.copy' || Boolean(bOpts.keepSource);
      const src = firstEntInput();
      const res: CadEnt[] = keep && bOpts.keepSource ? [...src] : [];
      for (let c = 1; c <= copies; c++) {
        for (const e of src) {
          res.push({
            ...e,
            handle: keep ? `${e.handle}_C${c}` : e.handle,
            layer: bOpts.layer ? String(bOpts.layer) : e.layer,
            x: e.x + dx * c, y: e.y + dy * c,
            z: bOpts.elevation !== undefined ? num(bOpts.elevation) : e.z,
          });
        }
      }
      out.entities = sel(res); break;
    }
    case 'mod.changeLayer': out.entities = sel(firstEntInput().map(e => ({ ...e, layer: String(bOpts.layer || prm.layer || 'STRUCTURE') }))); break;
    case 'mod.rotate': {
      const ang = num(inp.angle, 15) - num(bOpts.refAngle, 0);
      const bx = num(bOpts.baseX, 0), by = num(bOpts.baseY, 0);
      const rad = ang * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
      const src = firstEntInput();
      const rotated = src.map(e => ({
        ...e,
        handle: bOpts.keepSource ? `${e.handle}_R` : e.handle,
        x: bOpts.baseX !== undefined || bOpts.baseY !== undefined ? bx + (e.x - bx) * cos - (e.y - by) * sin : e.x,
        y: bOpts.baseX !== undefined || bOpts.baseY !== undefined ? by + (e.x - bx) * sin + (e.y - by) * cos : e.y,
        rot: ((e.rot + ang) % 360 + 360) % 360,
      }));
      out.entities = sel(bOpts.keepSource ? [...src, ...rotated] : rotated); break;
    }
    case 'mod.scale': {
      const f = num(inp.factor, 1.5);
      const bx = num(bOpts.baseX, 0), by = num(bOpts.baseY, 0);
      const src = firstEntInput();
      const scaled = src.map(e => ({
        ...e,
        handle: bOpts.keepSource ? `${e.handle}_S` : e.handle,
        x: bOpts.baseX !== undefined ? bx + (e.x - bx) * f : e.x,
        y: bOpts.baseY !== undefined ? by + (e.y - by) * f : e.y,
        length: e.length * f, area: e.area * f * f,
      }));
      out.entities = sel(bOpts.keepSource ? [...src, ...scaled] : scaled); break;
    }
    case 'mod.mirror': {
      const axis = String(prm.axis || 'Vertical (X)');
      const mx = num(bOpts.baseX ?? inp.mirrorX, 300);
      const my = num(bOpts.baseY ?? inp.mirrorY, 200);
      const erase = Boolean(bOpts.eraseSource);
      const src = firstEntInput();
      const mirrored = src.map(e => ({
        ...e,
        handle: erase ? e.handle : `${e.handle}_M`,
        layer: bOpts.layer ? String(bOpts.layer) : e.layer,
        x: axis.startsWith('Vertical') ? 2 * mx - e.x : e.x,
        y: axis.startsWith('Horizontal') ? 2 * my - e.y : e.y,
      }));
      out.entities = sel(erase ? mirrored : [...src, ...mirrored]); break;
    }
    case 'mod.erase': out.status = ctx.simulation ? 'SIMULATION — suppression non appliquée (0 entité supprimée)' : `Supprimé : ${firstEntInput().length} entité(s)`; break;
    case 'layer.list': out.layers = layers.map(l => ({ ...l })); break;
    case 'layer.create': {
      const col = decodeColorValue(prm.color ?? 'aci:4');
      out.layer = { name: String(inp.name || 'KJL-NOUVEAU'), color: col.hex, on: true, locked: false, frozen: false, count: 0 };
      break;
    }
    case 'layer.current': out.status = `CLAYER = ${inp.layer || bOpts.layer || 'STRUCTURE'}`; break;
    case 'layer.audit': out.issues = [{ rule: 'LAY-01', msg: 'Calque « 0 » utilisé pour une polyligne (zone)', severity: 'Majeure' }, { rule: 'LAY-02', msg: 'DEFPOINTS présent avec entité', severity: 'Mineure' }]; break;
    case 'layer.groupBy': { const g: Record<string, number> = {}; firstEntInput().forEach(e => { g[e.layer] = (g[e.layer] || 0) + 1; }); out.groups = g; break; }
    case 'block.list': out.blocks = BLOCK_ROWS.map(b => b.name); break;
    case 'block.count': {
      const target = String(prm.blockName ?? inp.blockName ?? 'PT-A1').trim();
      const pool = hasEntInput ? firstEntInput() : ents;
      out.count = target
        ? pool.filter(e => matchesAnyCadPattern(e.block || '', target)).length
        : 0;
      break;
    }
    case 'block.groupBy': { const g: Record<string, number> = {}; firstEntInput().forEach(e => { if (e.block) g[e.block] = (g[e.block] || 0) + 1; }); out.groups = g; break; }
    case 'block.attributes': case 'anno.numbering': out.table = { __type: 'DataTable', rows: firstEntInput().filter(e => e.block || e.mark).map((e, i) => ({ Handle: e.handle, MARK: id === 'anno.numbering' ? `${inp.prefix || 'PT-'}${201 + i}` : (e.mark || '—'), Block: e.block || '—', Layer: e.layer, X: Math.round(e.x), Y: Math.round(e.y) })) }; break;
    case 'block.unused': out.blocks = BLOCK_ROWS.filter(b => b.unused).map(b => b.name); break;
    case 'block.replace': out.count = firstEntInput().filter(e => e.block).length; break;
    case 'block.gridTagging': {
      const src = firstEntInput();
      if (!src.length) throw new Error('Aucune entité en entrée : sélectionnez les axes (lignes/polylignes) dans AutoCAD.');
      const cfg = gridConfigFromParams(prm);
      const existingBlocks = ents.filter(e => /^INSERT$/i.test(String(e.type || '')));
      const plan = buildGridAxesPlan(src, existingBlocks, cfg, { documentName: DOCUMENT.name });
      const details: GridTaggingResultDetail[] = plan.items.map((it, i) => ({
        action: it.action,
        axisHandle: it.axisHandle,
        endpoint: it.endpoint,
        handle: it.handle || `AXE-${i + 1}`,
        label: it.axisLabel,
        status: ctx.simulation ? 'DRY-RUN' : 'OK',
      }));
      const applied = applyGridTaggingResult(plan, details, { simulation: ctx.simulation, live: false });
      out.table = applied.table;
      out.count = applied.count;
      out.status = applied.status;
      out.entities = sel(applied.entities);
      out.report = applied.report;
      out.detectedLayers = plan.detectedLayers;
      out.items = plan.items;
      hasWarning = hasWarning || applied.hasWarning;
      break;
    }
    case 'block.renameSelected': {
      const src = firstEntInput();
      if (!src.length) throw new Error('Aucune entité en entrée : sélectionnez des blocs dans AutoCAD.');
      const blocks = src.filter(e => /^INSERT$/i.test(e.type));
      if (!blocks.length) throw new Error('Aucun bloc (INSERT) trouvé dans la sélection.');
      const cfg = readBlockRenameConfig(prm);
      const sorted = sortBlocksForReading(blocks);
      const names = sorted.map((_, i) => formatBlockRename(cfg, i));
      const done = applyBlockRenameLocally(sorted, names, cfg, 'DÉMO');
      out.table = done.table;
      out.count = done.entities.length;
      out.status = `Renommage (démo) : ${done.entities.length} bloc(s) — ${names[0]} … ${names[names.length - 1]}`;
      out.entities = sel(done.entities);
      break;
    }
    case 'anno.findReplace': { const f = String(inp.find || 'PT-'); out.count = firstEntInput().filter(e => (e.text || e.mark || '').includes(f)).length; break; }
    case 'anno.audit': out.issues = (hasEntInput ? firstEntInput() : ents).filter(e => e.type === 'TEXT' && ((e.hText || 25) < 15 || !e.text)).map(e => ({ handle: e.handle, msg: !e.text ? 'Texte vide' : `Hauteur ${e.hText} < standard 25`, severity: 'Mineure' })); break;
    case 'core.count': out.count = (inp.list && typeof inp.list === 'object' && Array.isArray((inp.list as { entities?: unknown }).entities)) ? ((inp.list as { entities: unknown[] }).entities.length) : Array.isArray(inp.list) ? inp.list.length : asEnts(inp.list).length || asList(inp.list).length; break;
    case 'core.sum': { const l = firstEntInput(); out.sum = l.length ? l.reduce((s, e) => s + e.length, 0) : asList(inp.list).reduce((s: number, x) => s + num(x), 0); break; }
    case 'core.sort': { const by = String(prm.by || 'X'); out.sorted = [...firstEntInput()].sort((a, b) => by === 'Length' ? a.length - b.length : by === 'Area' ? a.area - b.area : by === 'Handle' ? a.handle.localeCompare(b.handle) : a.x - b.x); break; }
    case 'core.math': { const a = num(inp.a, 12), b = num(inp.b, 3), op = String(prm.op || '+'); out.result = op === '+' ? a + b : op === '−' ? a - b : op === '×' ? a * b : op === '÷' ? (b ? a / b : 0) : op === 'min' ? Math.min(a, b) : Math.max(a, b); break; }
    case 'core.if': out.result = (inp.condition !== false ? inp.ifTrue : inp.ifFalse) ?? inp.ifTrue ?? inp.ifFalse ?? '—'; break;
    case 'core.watch': out.value = inp.value; break;
    case 'core.string': out.result = `${inp.text ?? ''}${inp.value !== undefined ? (Array.isArray((inp.value as { entities?: unknown })?.entities) ? ((inp.value as { entities: unknown[] }).entities.length + ' entités') : String(inp.value)) : ''}`; break;
    case 'core.subworkflow': {
      const swId = String(prm.subworkflowId || '').trim();
      const sw = (ctx.subWorkflows || []).find(s => s.id === swId);
      if (!sw) {
        throw new Error(swId ? `Sous-workflow « ${swId} » introuvable.` : 'Aucun sous-workflow associé.');
      }
      const order = topoSort(sw.nodes, sw.edges);
      if (!order) {
        throw new Error(`Cycle détecté dans le sous-workflow « ${sw.name} ».`);
      }
      const localMap = new Map<string, WNode>(sw.nodes.map(n => [n.id, { ...n, outputs: {}, inputs: {}, state: 'idle' }]));
      let lastOut: unknown = inp.input;
      for (const sid of order) {
        const sn = localMap.get(sid);
        if (!sn) continue;
        const rOuts = executeNode(sn, sw.edges, localMap, ctx);
        const updated: WNode = { ...sn, outputs: rOuts, state: 'success' };
        localMap.set(sid, updated);
        const vals = Object.values(rOuts);
        if (vals.length) lastOut = vals[0];
      }
      if (sw.exitNodeId && localMap.has(sw.exitNodeId)) {
        const exVals = Object.values(localMap.get(sw.exitNodeId)!.outputs);
        if (exVals.length) lastOut = exVals[0];
      }
      out.result = lastOut;
      out.summary = `${sw.name} (${sw.nodes.length} nœuds)`;
      break;
    }
    case 'list.fromPattern': {
      const kind = (String(prm.source || 'layer') as SequenceTargetKind);
      const pattern = String(prm.pattern ?? '*');
      const excludeEmpty = Boolean(prm.excludeEmpty);
      const items = expandTargetList(kind, pattern, {
        layers,
        blocks: ctx.blocks,
        entities: ents,
        excludeEmpty,
      });
      out.list = items;
      out.count = items.length;
      break;
    }
    case 'py.script': {
      const code = String(prm.code || ''); const l = firstEntInput();
      if (/STRUCTURE/.test(code)) out.result = sel(l.filter(e => e.layer === 'STRUCTURE'));
      else if (/sum\(/i.test(code) || /longueur/i.test(code)) out.result = l.reduce((s, e) => s + e.length, 0);
      else if (/centroid/i.test(code)) out.result = l.length ? { x: l.reduce((s, e) => s + e.x, 0) / l.length, y: l.reduce((s, e) => s + e.y, 0) / l.length, z: 0 } : { x: 0, y: 0, z: 0 };
      else out.result = sel(l);
      break;
    }
    case 'py.filter': {
      const expr = String(prm.expr || "layer == 'STRUCTURE'"); const l = firstEntInput();
      const f = expr.includes('STRUCTURE') ? l.filter(e => e.layer === 'STRUCTURE') : expr.includes('length') ? l.filter(e => e.length > 100) : expr.includes('INSERT') ? l.filter(e => e.type === 'INSERT') : expr.includes('z >') ? l.filter(e => e.z > 0) : l.filter(e => e.x > 250);
      out.filtered = sel(f); break;
    }
    case 'py.stats': { const vals = firstEntInput().length ? firstEntInput().map(e => e.length).filter(v => v > 0) : asList(inp.values).map(v => num(v)); const s = [...vals].sort((a, b) => a - b); out.stats = vals.length ? { n: vals.length, moyenne: +(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1), médiane: s[Math.floor(s.length / 2)], min: s[0], max: s[s.length - 1] } : { n: 0 }; break; }
    case 'py.json': out.json = JSON.stringify(inp.value ?? sel(firstEntInput()), null, 1).slice(0, 400); break;
    case 'cs.nativeSelection': out.selection = sel(ents.filter(e => matchesAnyCadPattern(e.layer, String(prm.layer || 'PT-STRUCT')))); break;
    case 'cs.transaction': out.status = `Transaction C# (démo) — ${firstEntInput().length} entité(s)`; break;
    case 'cs.validate': out.issues = [{ rule: 'CS-01', msg: '1 référence externe résolue (démo)', severity: 'Info' }]; break;
    case 'cs.bridgeHealth': {
      const b = ctx.bridge || { version: '3.0.0', port: 5280, target: 'R25.1 (2026 / net8.0-windows)', verified: false };
      out.status = { ok: false, simulated: true, mode: 'demo-offline', note: 'Passez en Bridge Réel (Live) pour interroger 127.0.0.1', endpoint: `127.0.0.1:${b.port}`, version: b.version };
      out.ok = false;
      hasWarning = true;
      break;
    }
    case 'cs.bridgeSelfTest':
      out.report = { passed: false, simulated: true, note: 'Non exécuté dans AutoCAD (mode démo hors-ligne)' };
      out.passed = false;
      hasWarning = true;
      break;
    case 'cs.bridgeCommand': {
      const cmd = String(inp.command || 'KJLASTUDIO_STATUS');
      out.status = `DÉMO HORS-LIGNE — non envoyée à AutoCAD : ${cmd}`;
      hasWarning = true;
      break;
    }
    case 'cs.bridgeVerify':
      out.report = { ok: false, note: 'Utilisez executeNodeAsync pour lancer les 12 vraies sondes HTTP.' };
      out.ok = false;
      break;
    case 'xl.export': case 'xl.table': case 'xl.merge': {
      const rows = buildExcelRows(inp, firstEntInput());
      const requestedPath = String(inp.path || 'inventaire_R+2.xlsx');
      const rawName = requestedPath.split(/[\\/]/).pop() || 'inventaire_R+2.xlsx';
      const finalName = withNoOverwrite(rawName, bricks);
      out.table = { __type: 'DataTable', rows }; out.rows = rows.length; out.workbook = `${finalName} (${rows.length} lignes)`;
      out.downloaded = false; out.requestedPath = requestedPath; out.outputMode = 'demo';
      if (rows.length === 0) { out.empty = true; hasWarning = true; }
      break;
    }
    case 'xl.readCell': out.value = ({ B4: 'PT-104', C2: 'STRUCTURE' } as Record<string, string>)[String(inp.cell || 'B4')] || '—'; break;
    case 'qa.audit': {
      const tol = num(bOpts.tolerance, 0.01);
      const minH = num(bOpts.minTextHeight, 0);
      const pool = hasEntInput && firstEntInput().length && prm.scope === 'input' ? firstEntInput() : ents;
      const issues: { rule: string; handle: string; msg: string; severity: string; expected: string; actual: string; fix: string }[] = [];
      const seen = new Set<string>();
      pool.forEach(e => {
        if (bOpts.checkDefpoints !== false && e.layer === 'DEFPOINTS') issues.push({ rule: 'QA-01', handle: e.handle, msg: 'Entité sur DEFPOINTS', severity: 'Majeure', expected: 'Calque métier', actual: 'DEFPOINTS', fix: `Déplacer vers ${String(bOpts.fallbackLayer || 'STRUCTURE')}` });
        if (bOpts.checkLayer0 !== false && e.layer === '0' && e.type === 'LWPOLYLINE') issues.push({ rule: 'QA-02', handle: e.handle, msg: 'Zone sur calque 0', severity: 'Majeure', expected: 'ELECTRICITE', actual: '0', fix: 'Changer de calque' });
        if (bOpts.checkEmptyText !== false && e.type === 'TEXT' && !e.text) issues.push({ rule: 'QA-03', handle: e.handle, msg: 'Texte vide', severity: 'Mineure', expected: 'Contenu texte', actual: '(vide)', fix: 'Supprimer ou compléter' });
        if (minH > 0 && e.type === 'TEXT' && e.text && (e.hText || 25) < minH) issues.push({ rule: 'QA-07', handle: e.handle, msg: `Hauteur texte ${e.hText} < ${minH}`, severity: 'Mineure', expected: `≥ ${minH}`, actual: String(e.hText), fix: 'Ajuster hauteur' });
        if (bOpts.checkZeroLength !== false && e.type === 'LINE' && e.length <= tol) issues.push({ rule: 'QA-04', handle: e.handle, msg: 'Longueur nulle', severity: 'Majeure', expected: `> ${tol}`, actual: String(e.length), fix: 'Supprimer' });
        if (bOpts.checkMissingMark !== false && e.type === 'INSERT' && !e.mark) issues.push({ rule: 'QA-05', handle: e.handle, msg: 'Attribut MARK manquant', severity: 'Majeure', expected: 'MARK renseigné', actual: '(manquant)', fix: 'Compléter attribut' });
        if (e.x > 600 || e.y > 400) issues.push({ rule: 'QA-06', handle: e.handle, msg: 'Hors limites du dessin', severity: 'Critique', expected: '0–600 / 0–400', actual: `${Math.round(e.x)}, ${Math.round(e.y)}`, fix: 'Repositionner' });
        if (bOpts.checkDuplicates) {
          const k = `${e.type}|${e.layer}|${Math.round(e.x / tol)}|${Math.round(e.y / tol)}|${Math.round(e.length / tol)}`;
          if (seen.has(k)) issues.push({ rule: 'CL-01', handle: e.handle, msg: `Doublon (tol=${tol})`, severity: 'Majeure', expected: 'Unique', actual: 'Doublon', fix: 'OVERKILL' });
          else seen.add(k);
        }
      });
      out.issues = issues; out.score = Math.max(0, 100 - issues.length * 9); break;
    }
    case 'qa.duplicates': {
      const tol = num(bOpts.tolerance, 0.01);
      const pool = hasEntInput ? firstEntInput() : ents;
      const r = applyBricksToEntities(pool, [makeBrick('aux.overkill', { tolerance: tol })], { layers });
      const kept = new Set(r.entities.map(e => e.handle));
      out.issues = pool.filter(e => !kept.has(e.handle)).map(e => ({ rule: 'CL-01', handle: e.handle, msg: `Doublon géométrique (tol=${tol})`, severity: 'Majeure' }));
      break;
    }
    case 'qa.purgeReport': out.report = { unusedLayers: layers.filter(l => !ents.some(e => e.layer === l.name)).length, unusedBlocks: BLOCK_ROWS.filter(b => b.unused).length, zeroLength: ents.filter(e => e.type === 'LINE' && e.length === 0).length, emptyText: ents.filter(e => e.type === 'TEXT' && !e.text).length }; break;
    case 'file.batch': out.report = { __type: 'DataTable', rows: [{ Fichier: 'PLAN_R+2.dwg', Statut: 'OK', Entités: 248 }, { Fichier: 'PLAN_R+3.dwg', Statut: 'OK', Entités: 231 }, { Fichier: 'COUPE_A.dwg', Statut: 'Échec — XREF manquante', Entités: 0 }] }; break;
    case 'file.exportPdf': out.path = withNoOverwrite('C:\\Exports\\PLAN_ETAGE_R+2.pdf', bricks); break;
    case 'file.exportDxf': out.path = withNoOverwrite('C:\\Exports\\PLAN_ETAGE_R+2.dxf', bricks); break;
    case 'file.quantity': {
      const byLayer: Record<string, { n: number; len: number; area: number }> = {};
      firstEntInput().forEach(e => { byLayer[e.layer] = byLayer[e.layer] || { n: 0, len: 0, area: 0 }; byLayer[e.layer].n++; byLayer[e.layer].len += e.length; byLayer[e.layer].area += e.area; });
      out.quantities = { __type: 'DataTable', rows: Object.entries(byLayer).map(([layer, v]) => ({ Layer: layer, Count: v.n, Length: Math.round(v.len * 100) / 100, Area: Math.round(v.area * 100) / 100 })) };
      break;
    }
    // ===== PIPELINES & AUXILIAIRES =====
    case 'pipe.chain':
    case 'pipe.transaction': {
      const seed = hasEntInput ? firstEntInput() : ents;
      const res = applyBricksToEntities(seed, bricks, {
        layers,
        stopOnError: prm.stopOnError !== false,
        rollbackOnError: prm.rollbackOnError !== false,
      });
      traces.push(...res.traces);
      hasWarning = hasWarning || res.hasWarning;
      highlightHandles = res.highlightHandles;
      zoomRequested = Boolean(res.zoomRequested);
      out.entities = sel(res.entities);
      if (id === 'pipe.chain') {
        out.trace = { __type: 'DataTable', rows: res.traces.map((t, i) => ({ '#': i + 1, Brique: `[${t.key}] ${t.name}`, Statut: t.status, In: t.inCount, Out: t.outCount, ms: t.ms, Résumé: t.summary })) };
        out.ok = true;
      } else {
        out.status = `${String(prm.name || 'TX-KJL')} : ${res.traces.filter(t => t.status === 'ok').length} étape(s) · ${res.entities.length} ent. (${ctx.simulation ? 'dry-run' : 'commit'})`;
      }
      break;
    }
    case 'pipe.branch': {
      const field = String(prm.field || 'layer');
      const op = String(prm.op || 'equals');
      const val = String(prm.value || '');
      const matched: CadEnt[] = [];
      const rejected: CadEnt[] = [];
      for (const e of firstEntInput()) {
        const raw = String(field === 'layer' ? e.layer : field === 'type' ? e.type : field === 'block' ? (e.block || '') : (e.mark || ''));
        const ok = op === 'notEmpty' ? raw.trim().length > 0
          : (op === 'wildcard' || (op === 'equals' && (hasWildcard(val) || /[,;]/.test(val)))) ? matchesAnyCadPattern(raw, val)
          : op === 'startsWith' ? matchesAnyCadPattern(raw, val, { defaultMode: 'prefix' })
          : op === 'contains' ? matchesAnyCadPattern(raw, val, { defaultMode: 'contains' })
          : raw.trim().toLowerCase() === val.trim().toLowerCase();
        (ok ? matched : rejected).push(e);
      }
      out.matched = sel(matched); out.rejected = sel(rejected); break;
    }
    case 'pipe.merge': {
      const a = asEnts(inp.a), b = asEnts(inp.b);
      const mode = String(prm.mode || 'Union');
      const setB = new Set(b.map(e => e.handle));
      if (mode === 'Intersection') out.selection = sel(a.filter(e => setB.has(e.handle)));
      else if (mode.startsWith('Diff')) out.selection = sel(a.filter(e => !setB.has(e.handle)));
      else {
        const map = new Map<string, CadEnt>();
        [...a, ...b].forEach(e => map.set(e.handle, e));
        out.selection = sel(Array.from(map.values()));
      }
      break;
    }
    case 'pipe.guard': {
      const l = firstEntInput();
      const mn = num(prm.min, 1), mx = num(prm.max, 0);
      const valid = l.length >= mn && (mx <= 0 || l.length <= mx);
      if (!valid && String(prm.onFail || 'Bloquer') === 'Bloquer') {
        throw new Error(`Garde bloquée : ${l.length} entité(s) hors [${mn}, ${mx > 0 ? mx : '∞'}]`);
      }
      if (!valid) hasWarning = true;
      out.entities = sel(l); out.valid = valid; break;
    }
    case 'pipe.foreach': {
      const seed = hasEntInput ? firstEntInput() : ents;
      const layerNames = Array.from(new Set(seed.map(e => e.layer)));
      const res = runAtomicForEachList(seed, layerNames, 'layer', bricks, {
        layers,
        rollbackOnError: prm.rollbackOnError !== false,
      });
      traces.push(...res.traces);
      hasWarning = hasWarning || res.hasWarning || !res.ok;
      out.entities = sel(res.entities);
      out.summary = { __type: 'DataTable', rows: res.rows };
      out.ok = res.ok;
      break;
    }
    case 'pipe.forEachList': {
      const seed = hasEntInput ? firstEntInput() : ents;
      const kind = (String(prm.targetKind || 'layer') as SequenceTargetKind);
      const upstream = Array.isArray(inp.list)
        ? inp.list.map(x => String(x)).filter(Boolean)
        : [];
      const items = upstream.length > 0
        ? upstream
        : expandTargetList(kind, String(prm.targetPattern ?? '*'), {
            layers,
            blocks: ctx.blocks,
            entities: seed,
          });
      const res = runAtomicForEachList(seed, items, kind, bricks, {
        layers,
        rollbackOnError: prm.rollbackOnError !== false,
      });
      traces.push(...res.traces);
      hasWarning = hasWarning || res.hasWarning || !res.ok;
      out.entities = sel(res.entities);
      out.summary = { __type: 'DataTable', rows: res.rows };
      out.ok = res.ok;
      if (!res.ok && res.rolledBack && prm.rollbackOnError === false) {
        throw new Error(res.error || 'Erreur dans la boucle sur liste');
      }
      break;
    }
    case 'pipe.sequence': {
      const seed = hasEntInput ? firstEntInput() : ents;
      const steps = parseSequenceSteps(prm.sequenceJson);
      const upstreamList = Array.isArray(inp.list)
        ? inp.list.map(x => String(x)).filter(Boolean)
        : undefined;
      const res = runAtomicSequence(seed, steps, {
        layers,
        blocks: ctx.blocks,
        upstreamList,
        rollbackOnError: prm.rollbackOnError !== false,
      });
      traces.push(...res.traces);
      hasWarning = hasWarning || res.hasWarning || !res.ok;
      out.entities = sel(res.entities);
      out.trace = { __type: 'DataTable', rows: res.rows };
      out.ok = res.ok;
      out.rolledBack = res.rolledBack;
      break;
    }
    case 'aux.osnap': {
      const r = applyBricksToEntities(firstEntInput(), [makeBrick('aux.osnap', { grid: num(prm.grid, 10), snapZ: Boolean(prm.snapZ) })], { layers });
      out.entities = sel(r.entities); break;
    }
    case 'aux.ucs': {
      const r = applyBricksToEntities(firstEntInput(), [makeBrick('aux.ucs', { dir: String(prm.dir || 'WCS→UCS'), ox: num(prm.ox), oy: num(prm.oy), angle: num(prm.angle) })], { layers });
      out.entities = sel(r.entities); break;
    }
    case 'aux.units': {
      const r = applyBricksToEntities(firstEntInput(), [makeBrick('aux.units', { from: String(prm.from || 'mm'), to: String(prm.to || 'm'), scaleCoords: false })], { layers });
      out.entities = sel(r.entities); break;
    }
    case 'aux.overkill': {
      const src = firstEntInput();
      const r = applyBricksToEntities(src, [makeBrick('aux.overkill', { tolerance: num(prm.tolerance, 0.01), ignoreLayer: Boolean(prm.ignoreLayer) })], { layers });
      out.entities = sel(r.entities); out.removed = src.length - r.entities.length; break;
    }
    case 'aux.flatten': {
      const r = applyBricksToEntities(firstEntInput(), [makeBrick('mod.flatten', { targetZ: num(prm.targetZ, 0) })], { layers });
      out.entities = sel(r.entities); break;
    }
    default: {
      def.outs.forEach(o => {
        const same = Object.values(inp).find(v => v !== undefined);
        out[o.name] = o.type === 'String' ? `${def.name} — OK` : o.type === 'Integer' || o.type === 'Float' ? firstEntInput().length : o.type === 'SelectionSet' || o.type === 'List' ? sel(firstEntInput()) : same;
      });
    }
  }

  let finalOut = out;
  if (!isPipelineNode) {
    const post = applyPostBricksToOutputs(out, bricks, layers);
    finalOut = post.outputs;
    traces.push(...post.traces);
    hasWarning = hasWarning || post.hasWarning;
    if (post.highlightHandles) highlightHandles = post.highlightHandles;
    if (post.zoomRequested) zoomRequested = true;
  }

  return { outputs: finalOut, traces, hasWarning, highlightHandles, zoomRequested, isPureCore };
}

/** Exécution synchrone rétro-compatible (mode démo/local + briques). */
export function executeNode(node: WNode, edges: WEdge[], byId: Map<string, WNode>, ctx: ExecCtx): Record<string, unknown> {
  const def = nodeDef(node.defId);
  const inp = resolveInputs(node, edges, byId);
  const bricks = node.bricks || [];
  try {
    const res = executeCoreLocal(node, inp, ctx, bricks);
    node.inputs = inp;
    node.brickTraces = res.traces;
    node.lastPrompt = formatAcadPrompt(def, bricks);
    return res.outputs;
  } catch (err) {
    throw new Error(def.code + ' : ' + (err instanceof Error ? err.message : 'erreur d’exécution'));
  }
}

/**
 * Exécution asynchrone complète :
 * - En mode `live` (Bridge Réel), appelle réellement KJLAutomationStudioBridge sur 127.0.0.1:5280 (zéro fallback mock).
 * - Exécute les briques AutoCAD (PRÉ / OPTION / POST) et les pipelines atomiques.
 */
export async function executeNodeAsync(
  node: WNode,
  edges: WEdge[],
  byId: Map<string, WNode>,
  ctx: ExecCtx,
): Promise<NodeExecResult> {
  const def = nodeDef(node.defId);
  const inp = resolveInputs(node, edges, byId);
  const bricks = node.bricks || [];
  const layers = ctx.layers || INITIAL_LAYERS;
  const lastPrompt = formatAcadPrompt(def, bricks);

  try {
    // cs.bridgeVerify est TOUJOURS une vraie sonde HTTP (jamais un mock)
    if (def.id === 'cs.bridgeVerify' && ctx.bridgeSettings) {
      const rep = await runRealBridgeTestSuite(ctx.bridgeSettings, { viaFlask: ctx.bridgeSettings.viaFlask, checkFlask: Boolean(ctx.bridgeSettings.viaFlask) });
      if (!rep.ok) {
        throw new Error(`Vérification réelle échouée (${rep.passed}/${rep.total} PASS, ${rep.failed} ÉCHEC) sur ${rep.endpoint}`);
      }
      return {
        outputs: { report: { ok: rep.ok, passed: rep.passed, total: rep.total, pid: rep.serverInfo?.pid, version: rep.serverInfo?.version }, ok: true },
        inputs: inp, brickTraces: optionTraces(bricks), hasWarning: rep.warnings > 0,
        execSource: ctx.bridgeSettings.viaFlask ? 'live-flask' : 'live-direct', lastPrompt,
      };
    }

    // Mode Bridge Réel (Live)
    if (ctx.bridgeSettings?.runMode === 'live') {
      let firstEnts: CadEnt[] = [];
      let hasEntInput = false;
      for (const k of Object.keys(inp)) {
        const v = inp[k];
        if (v && typeof v === 'object' && (Array.isArray((v as { entities?: unknown }).entities) || 'handle' in (v as object) || (Array.isArray(v) && v.length > 0 && isObj(v[0]) && 'handle' in v[0]))) {
          firstEnts = asEnts(v);
          hasEntInput = true;
          break;
        }
      }
      const live = await tryExecuteLive(node, inp, firstEnts, bricks, ctx, hasEntInput);
      if (live) {
        let outputs = live.outputs;
        const traces: BrickTrace[] = live.traces ? [...live.traces] : [...optionTraces(bricks)];
        let hasWarning = Boolean(live.hasWarning);
        let highlightHandles: string[] | undefined;
        let zoomRequested = false;
        // Applique les briques post client-side (ex. units, round, renumber, guard, highlight) sur les nœuds hors pipeline
        if (!live.traces && bricks.length) {
          const post = applyPostBricksToOutputs(outputs, bricks, layers);
          outputs = post.outputs;
          traces.push(...post.traces);
          hasWarning = hasWarning || post.hasWarning;
          highlightHandles = post.highlightHandles;
          zoomRequested = Boolean(post.zoomRequested);
        }
        return { outputs, inputs: inp, brickTraces: traces, hasWarning, execSource: live.source, lastPrompt, highlightHandles, zoomRequested };
      }
    }

    const res = executeCoreLocal(node, inp, ctx, bricks);
    return {
      outputs: res.outputs,
      inputs: inp,
      brickTraces: res.traces,
      hasWarning: res.hasWarning,
      execSource: res.isPureCore ? 'local-core' : 'demo',
      lastPrompt,
      highlightHandles: res.highlightHandles,
      zoomRequested: res.zoomRequested,
    };
  } catch (err) {
    const wrapped = new Error(def.code + ' : ' + (err instanceof Error ? err.message : 'erreur d’exécution')) as Error & { brickTraces?: BrickTrace[] };
    if (err && typeof err === 'object' && 'brickTraces' in err) {
      wrapped.brickTraces = (err as { brickTraces?: BrickTrace[] }).brickTraces;
    }
    throw wrapped;
  }
}
