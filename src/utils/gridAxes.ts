/**
 * Moteur pur « Renumérotation & Étiquetage des Axes » (Grid Tagging & Renumbering).
 * Aucune dépendance React/AutoCAD : filtrage, orientation, tri, séquences, aperçu,
 * plan d'actions, alertes QA/QC, exports CSV/JSON et persistance localStorage assainie.
 */
import type { CadEnt } from '../catalog';
import { matchesAnyCadPattern, splitPatterns } from './cadPattern';

export type GridAxisOrientation = 'V' | 'H' | 'I';
export type GridSequenceMode = 'numeric' | 'numeric-pad' | 'alpha';
export type GridAlphaOverflow = 'spreadsheet' | 'repeat' | 'indexed-suffix' | 'indexed-prefix';
export type GridExistingAction = 'update' | 'ignore' | 'replace';
export type GridBlockOrientation = 'aligned' | 'horizontal';
export type GridHorizontalSort = 'bottom-up' | 'top-down';
export type GridTypesFilter = 'line+poly' | 'line' | 'poly';
export type GridEndpointKind = 'left' | 'right' | 'top' | 'bottom' | 'start' | 'end';
export type GridEndpointAction = 'INSERT' | 'UPDATE' | 'IGNORE' | 'REPLACE';

export interface GridAxisScheme {
  mode: GridSequenceMode;
  prefix: string;
  suffix: string;
  start: number;
  padding: number;
  alphaOverflow: GridAlphaOverflow;
  excludedLetters: string;
}

export interface GridEndpointsConfig {
  left: boolean;
  right: boolean;
  top: boolean;
  bottom: boolean;
  start: boolean;
  end: boolean;
}

export interface GridAxesConfig {
  layerFilter: string;
  includeAllLayers: boolean;
  confirmAllLayers: boolean;
  types: GridTypesFilter;
  blockName: string;
  attributeTag: string;
  toleranceDeg: number;
  includeInclined: boolean;
  horizontalSort: GridHorizontalSort;
  endpoints: GridEndpointsConfig;
  offset: number;
  blockOrientation: GridBlockOrientation;
  blockScale: number;
  existingAction: GridExistingAction;
  detectRadius: number;
  overlapTolerance: number;
  vertical: GridAxisScheme;
  horizontal: GridAxisScheme;
  labelLayer: string;
  autoCreateLayer: boolean;
  overridesJson: string;
}

export interface GridAxisOverrides {
  exclude: string[];
  order: string[];
  labels: Record<string, string>;
}

export interface GridEndpointPlan {
  id: string;
  kind: GridEndpointKind;
  x: number;
  y: number;
  z: number;
  rotation: number;
  layer: string;
  action: GridEndpointAction;
  existingHandle?: string;
  existingBlock?: string;
  oldTag: string;
  reason?: string;
}

export interface GridTaggingItem {
  action: GridEndpointAction;
  axisId: string;
  axisHandle: string;
  axisLabel: string;
  endpoint: GridEndpointKind;
  handle?: string;
  layer: string;
  x: number;
  y: number;
  z: number;
  rotation: number;
  scale: number;
  oldTag?: string;
}

export interface GridAxisPlanRow {
  id: string;
  handle: string;
  layer: string;
  orientation: GridAxisOrientation;
  orientationLabel: string;
  sortCoord: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  length: number;
  angleDeg: number;
  label: string;
  oldTag: string;
  newTag: string;
  action: GridEndpointAction | 'MIXTE' | 'EXCLU';
  actionLabel: string;
  status: string;
  alerts: string[];
  excluded: boolean;
  endpoints: GridEndpointPlan[];
}

export interface GridAxesSummary {
  totalSelected: number;
  axesCount: number;
  excludedAxes: number;
  ignoredEntities: number;
  tagsToInsert: number;
  tagsToUpdate: number;
  tagsToReplace: number;
  tagsIgnored: number;
  alerts: number;
}

export interface GridAxesReport {
  generatedAt: string;
  document?: string;
  blockName: string;
  attributeTag: string;
  layerFilter: string;
  usedAllLayers: boolean;
  summary: GridAxesSummary;
  axes: Array<{
    handle: string;
    layer: string;
    orientation: string;
    sortCoord: number;
    start: { x: number; y: number; z: number };
    end: { x: number; y: number; z: number };
    label: string;
    oldTag: string;
    newTag: string;
    action: string;
    status: string;
    alerts: string[];
    endpoints: Array<{ kind: string; x: number; y: number; z: number; rotation: number; action: string; existingHandle?: string; oldTag: string; reason?: string }>;
  }>;
}

export interface GridAxesPlan {
  config: GridAxesConfig;
  detectedLayers: string[];
  effectiveLayerPatterns: string[];
  usedAllLayers: boolean;
  axes: GridAxisPlanRow[];
  items: GridTaggingItem[];
  table: { __type: 'DataTable'; rows: Record<string, unknown>[] };
  warnings: string[];
  summary: GridAxesSummary;
  report: GridAxesReport;
}

export const GRID_AXES_PROFILE_KEY = 'kjl-grid-axes-profile-v1';
const FULL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const DEFAULT_VERTICAL_SCHEME: GridAxisScheme = {
  mode: 'numeric',
  prefix: '',
  suffix: '',
  start: 1,
  padding: 2,
  alphaOverflow: 'spreadsheet',
  excludedLetters: 'I, O, Q',
};

export const DEFAULT_HORIZONTAL_SCHEME: GridAxisScheme = {
  mode: 'alpha',
  prefix: '',
  suffix: '',
  start: 1,
  padding: 2,
  alphaOverflow: 'spreadsheet',
  excludedLetters: 'I, O, Q',
};

export const DEFAULT_GRID_AXES_CONFIG: GridAxesConfig = {
  layerFilter: 'AXES, GRID, AXIS, AXE POTEAU, COLUMN GRID, AXES-POTEAUX',
  includeAllLayers: false,
  confirmAllLayers: false,
  types: 'line+poly',
  blockName: 'KJL_TAG_AXE',
  attributeTag: 'AXE_LABEL',
  toleranceDeg: 2,
  includeInclined: false,
  horizontalSort: 'bottom-up',
  endpoints: { left: true, right: false, top: false, bottom: true, start: false, end: false },
  offset: 18,
  blockOrientation: 'aligned',
  blockScale: 1,
  existingAction: 'update',
  detectRadius: 24,
  overlapTolerance: 1,
  vertical: { ...DEFAULT_VERTICAL_SCHEME },
  horizontal: { ...DEFAULT_HORIZONTAL_SCHEME },
  labelLayer: '',
  autoCreateLayer: true,
  overridesJson: '{"exclude":[],"order":[],"labels":{}}',
};

function str(value: unknown, fallback: string, maxLen = 200): string {
  if (typeof value !== 'string') return fallback;
  return value.slice(0, maxLen);
}

function finiteNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.max(min, Math.min(max, value)));
}

function bool(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === 1 || value === '1') return true;
  if (value === 'false' || value === 0 || value === '0') return false;
  return fallback;
}

function asRecord(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

/** Extrait les lettres autorisées uniques (A-Z) à partir d'une saisie libre « I, O, Q ». */
export function normalizeExcludedLetters(raw: unknown): string[] {
  const text = typeof raw === 'string' ? raw : '';
  const seen = new Set<string>();
  for (const ch of text.toUpperCase()) {
    if (ch >= 'A' && ch <= 'Z') seen.add(ch);
  }
  return Array.from(seen).sort();
}

/** Alphabet disponible après exclusions. Au moins une lettre est conservée. */
export function allowedAlphabet(excludedLetters: unknown): string[] {
  const excluded = new Set(normalizeExcludedLetters(excludedLetters));
  const allowed = FULL_ALPHABET.filter(ch => !excluded.has(ch));
  return allowed.length ? allowed : [...FULL_ALPHABET];
}

function sanitizeScheme(raw: unknown, fallback: GridAxisScheme): GridAxisScheme {
  const r = asRecord(raw);
  const modeRaw = str(r.mode, fallback.mode, 20);
  const mode: GridSequenceMode = modeRaw === 'numeric' || modeRaw === 'numeric-pad' || modeRaw === 'alpha' ? modeRaw : fallback.mode;
  const overflowRaw = str(r.alphaOverflow, fallback.alphaOverflow, 30);
  const alphaOverflow: GridAlphaOverflow = overflowRaw === 'spreadsheet' || overflowRaw === 'repeat' || overflowRaw === 'indexed-suffix' || overflowRaw === 'indexed-prefix'
    ? overflowRaw
    : fallback.alphaOverflow;
  const excluded = normalizeExcludedLetters(typeof r.excludedLetters === 'string' ? r.excludedLetters : fallback.excludedLetters);
  const keptExcluded = excluded.length >= FULL_ALPHABET.length ? [] : excluded;
  return {
    mode,
    prefix: str(r.prefix, fallback.prefix, 24),
    suffix: str(r.suffix, fallback.suffix, 24),
    start: Math.trunc(clamp(finiteNumber(r.start, fallback.start), 0, 999999)),
    padding: Math.trunc(clamp(finiteNumber(r.padding, fallback.padding), 1, 8)),
    alphaOverflow,
    excludedLetters: keptExcluded.join(', '),
  };
}

export function sanitizeGridOverrides(raw: unknown): GridAxisOverrides {
  const r = asRecord(raw);
  const uniqStrings = (value: unknown, maxLen: number): string[] => {
    if (!Array.isArray(value)) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const item of value.slice(0, 5000)) {
      if (typeof item !== 'string') continue;
      const s = item.trim().slice(0, maxLen);
      if (!s || UNSAFE_KEYS.has(s) || seen.has(s)) continue;
      seen.add(s);
      out.push(s);
    }
    return out;
  };
  const labels: Record<string, string> = {};
  const rawLabels = asRecord(r.labels);
  for (const [key, val] of Object.entries(rawLabels)) {
    if (UNSAFE_KEYS.has(key) || typeof val !== 'string') continue;
    const clean = val.trim().slice(0, 40);
    if (clean) labels[key.slice(0, 160)] = clean;
  }
  return {
    exclude: uniqStrings(r.exclude, 160),
    order: uniqStrings(r.order, 160),
    labels,
  };
}

export function parseGridOverrides(raw: unknown): GridAxisOverrides {
  if (typeof raw !== 'string' || !raw.trim()) return { exclude: [], order: [], labels: {} };
  try {
    return sanitizeGridOverrides(JSON.parse(raw));
  } catch {
    return { exclude: [], order: [], labels: {} };
  }
}

export function serializeGridOverrides(overrides: GridAxisOverrides): string {
  return JSON.stringify(sanitizeGridOverrides(overrides));
}

export function sanitizeGridAxesConfig(raw: unknown): GridAxesConfig {
  const r = asRecord(raw);
  const def = DEFAULT_GRID_AXES_CONFIG;
  const ep = asRecord(r.endpoints);
  const typesRaw = str(r.types, def.types, 20);
  const types: GridTypesFilter = typesRaw === 'line+poly' || typesRaw === 'line' || typesRaw === 'poly' ? typesRaw : def.types;
  const sortRaw = str(r.horizontalSort, def.horizontalSort, 20);
  const horizontalSort: GridHorizontalSort = sortRaw === 'top-down' ? 'top-down' : 'bottom-up';
  const orientRaw = str(r.blockOrientation, def.blockOrientation, 20);
  const blockOrientation: GridBlockOrientation = orientRaw === 'horizontal' ? 'horizontal' : 'aligned';
  const existingRaw = str(r.existingAction, def.existingAction, 20);
  const existingAction: GridExistingAction = existingRaw === 'ignore' || existingRaw === 'replace' ? existingRaw : 'update';
  const overrides = parseGridOverrides(str(r.overridesJson, def.overridesJson, 20000));
  return {
    layerFilter: str(r.layerFilter, def.layerFilter, 500),
    includeAllLayers: bool(r.includeAllLayers, def.includeAllLayers),
    confirmAllLayers: bool(r.confirmAllLayers, def.confirmAllLayers),
    types,
    blockName: str(r.blockName, def.blockName, 120).trim() || def.blockName,
    attributeTag: (str(r.attributeTag, def.attributeTag, 120).trim() || def.attributeTag).toUpperCase(),
    toleranceDeg: clamp(finiteNumber(r.toleranceDeg, def.toleranceDeg), 0, 45),
    includeInclined: bool(r.includeInclined, def.includeInclined),
    horizontalSort,
    endpoints: {
      left: bool(ep.left, def.endpoints.left),
      right: bool(ep.right, def.endpoints.right),
      top: bool(ep.top, def.endpoints.top),
      bottom: bool(ep.bottom, def.endpoints.bottom),
      start: bool(ep.start, def.endpoints.start),
      end: bool(ep.end, def.endpoints.end),
    },
    offset: clamp(finiteNumber(r.offset, def.offset), 0, 1e6),
    blockOrientation,
    blockScale: clamp(finiteNumber(r.blockScale, def.blockScale), 0.001, 10000),
    existingAction,
    detectRadius: clamp(finiteNumber(r.detectRadius, def.detectRadius), 0, 1e5),
    overlapTolerance: clamp(finiteNumber(r.overlapTolerance, def.overlapTolerance), 0, 1e5),
    vertical: sanitizeScheme(r.vertical, def.vertical),
    horizontal: sanitizeScheme(r.horizontal, def.horizontal),
    labelLayer: str(r.labelLayer, def.labelLayer, 120).trim(),
    autoCreateLayer: bool(r.autoCreateLayer, def.autoCreateLayer),
    overridesJson: serializeGridOverrides(overrides),
  };
}

/* ---------------- Séquences & prévisualisation ---------------- */

function alphaLabelAt(ordinal: number, scheme: GridAxisScheme): string {
  const alphabet = allowedAlphabet(scheme.excludedLetters);
  const B = alphabet.length;
  const n = Math.max(0, Math.trunc(ordinal));
  if (scheme.alphaOverflow === 'repeat') {
    const level = Math.floor(n / B) + 1;
    return alphabet[n % B].repeat(level);
  }
  if (scheme.alphaOverflow === 'indexed-suffix') {
    if (n < B) return alphabet[n];
    return `${Math.floor(n / B)}${alphabet[n % B]}`;
  }
  if (scheme.alphaOverflow === 'indexed-prefix') {
    if (n < B) return alphabet[n];
    const j = n - B;
    return `${alphabet[j % B]}${Math.floor(j / B) + 1}`;
  }
  // Tableur : numérotation bijective A..Z, AA, AB… sur l'alphabet autorisé.
  let x = n + 1;
  let out = '';
  while (x > 0) {
    const rem = (x - 1) % B;
    out = alphabet[rem] + out;
    x = Math.floor((x - 1) / B);
  }
  return out;
}

/** Génère le libellé d'un axe pour un index 0-based selon le schéma fourni. */
export function formatGridAxisLabel(scheme: GridAxisScheme, index: number): string {
  const safe = sanitizeScheme(scheme, DEFAULT_VERTICAL_SCHEME);
  const i = Math.max(0, Math.trunc(index));
  if (safe.mode === 'numeric') {
    return `${safe.prefix}${safe.start + i}${safe.suffix}`;
  }
  if (safe.mode === 'numeric-pad') {
    const n = safe.start + i;
    return `${safe.prefix}${String(n).padStart(safe.padding, '0')}${safe.suffix}`;
  }
  const startOrdinal = Math.max(0, safe.start - 1);
  return `${safe.prefix}${alphaLabelAt(startOrdinal + i, safe)}${safe.suffix}`;
}

export function generateGridLabels(scheme: GridAxisScheme, count: number): string[] {
  const n = Math.max(0, Math.trunc(finiteNumber(count, 0)));
  const safe = sanitizeScheme(scheme, DEFAULT_VERTICAL_SCHEME);
  const out: string[] = [];
  for (let i = 0; i < n; i++) out.push(formatGridAxisLabel(safe, i));
  return out;
}

export interface GridLabelPreview {
  first: string[];
  last: string[];
  sample: string[];
  count: number;
  overflowed: boolean;
}

/** Prévisualise les 3 premiers et 3 derniers libellés (les libellés peuvent contenir préfixe/suffixe). */
export function previewGridLabels(scheme: GridAxisScheme, count = 29): GridLabelPreview {
  const safeCount = Math.max(1, Math.trunc(finiteNumber(count, 29)));
  const labels = generateGridLabels(scheme, safeCount);
  const safe = sanitizeScheme(scheme, DEFAULT_VERTICAL_SCHEME);
  const alphabet = allowedAlphabet(safe.excludedLetters);
  const overflowed = safe.mode === 'alpha' && safeCount > alphabet.length;
  return {
    first: labels.slice(0, 3),
    last: labels.slice(-3),
    sample: labels,
    count: safeCount,
    overflowed,
  };
}

/* ---------------- Géométrie des axes ---------------- */

export const GRID_AXIS_TYPES = new Set(['LINE', 'LWPOLYLINE', 'POLYLINE']);

function normalizeType(raw: unknown): string {
  return String(raw ?? '').trim().toUpperCase();
}

export function isAxisEntity(e: CadEnt, types: GridTypesFilter = 'line+poly'): boolean {
  const t = normalizeType(e.type);
  if (types === 'line') return t === 'LINE';
  if (types === 'poly') return t === 'LWPOLYLINE' || t === 'POLYLINE';
  return t === 'LINE' || t === 'LWPOLYLINE' || t === 'POLYLINE';
}

/** Calques détectés parmi les axes (lignes/polylignes) de la sélection. */
export function detectAxisLayers(entities: CadEnt[], types: GridTypesFilter = 'line+poly'): string[] {
  const seen = new Map<string, string>();
  for (const e of entities) {
    if (!isAxisEntity(e, types)) continue;
    const layer = String(e.layer || '').trim();
    if (!layer) continue;
    const key = layer.toLowerCase();
    if (!seen.has(key)) seen.set(key, layer);
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }));
}

export function matchesLayerFilter(layer: string, filter: string): boolean {
  const patterns = splitPatterns(filter);
  if (!patterns.length) return false;
  return patterns.some(p => matchesAnyCadPattern(layer, p, { defaultMode: 'exact' }));
}

interface AxisGeometry {
  x1: number; y1: number; z1: number;
  x2: number; y2: number; z2: number;
}

function finitePt(p: unknown): { x: number; y: number; z: number } | null {
  if (!p || typeof p !== 'object') return null;
  const r = p as Record<string, unknown>;
  const x = finiteNumber(r.x, NaN);
  const y = finiteNumber(r.y, NaN);
  const z = finiteNumber(r.z, 0);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y, z: Number.isFinite(z) ? z : 0 };
}

/** Extrait les extrémités réelles d'une LINE ou d'une LWPOLYLINE/POLYLINE. */
export function extractAxisGeometry(e: CadEnt): AxisGeometry | null {
  const type = normalizeType(e.type);
  if (type === 'LINE') {
    const s = finitePt(e.start);
    const en = finitePt(e.end);
    if (s && en) return { x1: s.x, y1: s.y, z1: s.z, x2: en.x, y2: en.y, z2: en.z };
  }
  if (type === 'LWPOLYLINE' || type === 'POLYLINE') {
    const pts = Array.isArray(e.points) ? e.points.map(finitePt).filter((p): p is { x: number; y: number; z: number } => Boolean(p)) : [];
    if (pts.length >= 2) {
      const a = pts[0];
      const b = pts[pts.length - 1];
      return { x1: a.x, y1: a.y, z1: a.z, x2: b.x, y2: b.y, z2: b.z };
    }
    const s = finitePt(e.start);
    const en = finitePt(e.end);
    if (s && en) return { x1: s.x, y1: s.y, z1: s.z, x2: en.x, y2: en.y, z2: en.z };
  }
  const len = finiteNumber(e.length, 0);
  const x = finiteNumber(e.x, NaN);
  const y = finiteNumber(e.y, NaN);
  if (Number.isFinite(x) && Number.isFinite(y)) {
    if (len > 0) {
      const rad = finiteNumber(e.rot, 0) * Math.PI / 180;
      return { x1: x, y1: y, z1: finiteNumber(e.z, 0), x2: x + Math.cos(rad) * len, y2: y + Math.sin(rad) * len, z2: finiteNumber(e.z, 0) };
    }
    return null;
  }
  return null;
}

function normAngle180(deg: number): number {
  let a = deg % 180;
  if (a < 0) a += 180;
  return a;
}

export function classifyOrientation(angleDeg: number, toleranceDeg: number, includeInclined: boolean): GridAxisOrientation | null {
  const tol = Math.max(0, finiteNumber(toleranceDeg, 2));
  const a = normAngle180(angleDeg);
  if (Math.abs(a - 90) <= tol) return 'V';
  if (a <= tol || Math.abs(a - 180) <= tol || Math.abs(a) <= tol) return 'H';
  return includeInclined ? 'I' : null;
}

function blockRotationFor(angleDeg: number, mode: GridBlockOrientation): number {
  if (mode === 'horizontal') return 0;
  let a = angleDeg % 180;
  if (a <= -90) a += 180;
  if (a > 90) a -= 180;
  if (a <= -90) a += 180;
  return Math.round(a * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function getEntityAttr(e: CadEnt, tag: string): string {
  const wanted = tag.trim().toUpperCase();
  const attrs = (e as CadEnt & { attrs?: Record<string, string> }).attrs;
  if (attrs && typeof attrs === 'object') {
    for (const [k, v] of Object.entries(attrs)) {
      if (k.trim().toUpperCase() === wanted) return String(v ?? '');
    }
    return '';
  }
  if (wanted === 'MARK') return String(e.mark ?? '');
  return String(e.mark ?? '');
}

interface RawAxis {
  id: string;
  entity: CadEnt;
  geom: AxisGeometry;
  orientation: GridAxisOrientation;
  orientationLabel: string;
  angleDeg: number;
  length: number;
  sortCoord: number;
  midX: number;
  midY: number;
}

const ORIENTATION_LABEL: Record<GridAxisOrientation, string> = {
  V: 'Verticale',
  H: 'Horizontale',
  I: 'Inclinée',
};

function buildEndpointPlans(
  axis: RawAxis,
  rowId: string,
  cfg: GridAxesConfig,
  existingBlocks: CadEnt[],
): { endpoints: GridEndpointPlan[]; alerts: string[] } {
  const g = axis.geom;
  const a = finitePt({ x: g.x1, y: g.y1, z: g.z1 })!;
  const b = finitePt({ x: g.x2, y: g.y2, z: g.z2 })!;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
  const offset = Math.max(0, cfg.offset);
  const rotation = blockRotationFor(axis.angleDeg, cfg.blockOrientation);
  const layer = cfg.labelLayer || axis.entity.layer;
  const endpoints: GridEndpointPlan[] = [];
  const alerts: string[] = [];
  const seenKinds = new Set<GridEndpointKind>();

  const addEndpoint = (kind: GridEndpointKind, base: { x: number; y: number; z: number }, ux: number, uy: number) => {
    if (seenKinds.has(kind)) return;
    seenKinds.add(kind);
    const tx = round3(base.x + ux * offset);
    const ty = round3(base.y + uy * offset);
    const tz = round3(base.z);
    const epId = `${rowId}:${kind}`;
    const ep: GridEndpointPlan = {
      id: epId,
      kind,
      x: tx,
      y: ty,
      z: tz,
      rotation,
      layer,
      action: 'INSERT',
      oldTag: '',
    };
    if (cfg.detectRadius > 0 && existingBlocks.length) {
      const matches: Array<{ ent: CadEnt; dist: number; tag: string }> = [];
      const wantedBlock = cfg.blockName.trim().toLowerCase();
      for (const candidate of existingBlocks) {
        if (normalizeType(candidate.type) !== 'INSERT') continue;
        if (wantedBlock && String(candidate.block || '').trim().toLowerCase() !== wantedBlock) continue;
        const cx = finiteNumber(candidate.x, NaN);
        const cy = finiteNumber(candidate.y, NaN);
        if (!Number.isFinite(cx) || !Number.isFinite(cy)) continue;
        const dist = Math.hypot(cx - tx, cy - ty);
        if (dist <= cfg.detectRadius) matches.push({ ent: candidate, dist, tag: getEntityAttr(candidate, cfg.attributeTag) });
      }
      matches.sort((m1, m2) => m1.dist - m2.dist || String(m1.ent.handle).localeCompare(String(m2.ent.handle)));
      if (matches.length > 1) alerts.push('BLOCS_MULTIPLES');
      if (matches.length > 0) {
        const m = matches[0];
        ep.existingHandle = m.ent.handle;
        ep.existingBlock = m.ent.block || '';
        ep.oldTag = m.tag;
        if (cfg.existingAction === 'ignore') {
          ep.action = 'IGNORE';
          ep.reason = 'EXISTANT_IGNORE';
        } else if (cfg.existingAction === 'replace') {
          ep.action = 'REPLACE';
        } else {
          ep.action = 'UPDATE';
        }
      }
    }
    endpoints.push(ep);
  };

  if (axis.orientation === 'V') {
    const low = a.y <= b.y ? a : b;
    const high = a.y <= b.y ? b : a;
    if (cfg.endpoints.bottom) addEndpoint('bottom', low, 0, -1);
    if (cfg.endpoints.top) addEndpoint('top', high, 0, 1);
  } else if (axis.orientation === 'H') {
    const low = a.x <= b.x ? a : b;
    const high = a.x <= b.x ? b : a;
    if (cfg.endpoints.left) addEndpoint('left', low, -1, 0);
    if (cfg.endpoints.right) addEndpoint('right', high, 1, 0);
  } else {
    const len = Math.hypot(a.x - mid.x, a.y - mid.y) || 1;
    const uxStart = (a.x - mid.x) / len;
    const uyStart = (a.y - mid.y) / len;
    const uxEnd = (b.x - mid.x) / len;
    const uyEnd = (b.y - mid.y) / len;
    if (cfg.endpoints.start) addEndpoint('start', a, uxStart, uyStart);
    if (cfg.endpoints.end) addEndpoint('end', b, uxEnd, uyEnd);
    if (cfg.endpoints.bottom) addEndpoint('bottom', a.y <= b.y ? a : b, 0, -1);
    if (cfg.endpoints.top) addEndpoint('top', a.y <= b.y ? b : a, 0, 1);
    if (cfg.endpoints.left) addEndpoint('left', a.x <= b.x ? a : b, -1, 0);
    if (cfg.endpoints.right) addEndpoint('right', a.x <= b.x ? b : a, 1, 0);
  }

  if (!endpoints.length) alerts.push('AUCUNE_EXTREMITE');
  return { endpoints, alerts };
}

const ENDPOINT_ACTION_LABEL: Record<GridEndpointAction | 'MIXTE' | 'EXCLU', string> = {
  INSERT: 'À insérer',
  UPDATE: 'À mettre à jour',
  REPLACE: 'À remplacer',
  IGNORE: 'Ignorer',
  MIXTE: 'Mixte',
  EXCLU: 'Exclu',
};

function tableRowFor(row: GridAxisPlanRow): Record<string, unknown> {
  return {
    Handle: row.handle,
    Calque: row.layer,
    Orientation: row.orientationLabel,
    'Coordonnée de tri': round3(row.sortCoord),
    'Ancien Tag': row.oldTag || '—',
    'Nouveau Tag': row.newTag || '—',
    Action: row.actionLabel,
    'Statut / Alerte': row.alerts.length ? `${row.status} · ${row.alerts.join(', ')}` : row.status,
  };
}

/**
 * Construit le plan complet dry-run : axes triés, libellés, extrémités, actions sur blocs existants,
 * alertes doublons/quasi-superposition, tableau récapitulatif et éléments transactionnels.
 */
export function buildGridAxesPlan(
  selection: CadEnt[],
  existingBlocks: CadEnt[],
  rawConfig: unknown,
  options: { documentName?: string; generatedAt?: string } = {},
): GridAxesPlan {
  const cfg = sanitizeGridAxesConfig(rawConfig);
  const overrides = parseGridOverrides(cfg.overridesJson);
  const excludedSet = new Set(overrides.exclude.map(s => s.toUpperCase()));
  const orderIndex = new Map<string, number>();
  overrides.order.forEach((id, idx) => { if (!orderIndex.has(id.toUpperCase())) orderIndex.set(id.toUpperCase(), idx); });
  const manualLabels = new Map<string, string>();
  for (const [k, v] of Object.entries(overrides.labels)) manualLabels.set(k.toUpperCase(), v);

  const detectedLayers = detectAxisLayers(selection, cfg.types);
  const warnings: string[] = [];
  let usedAllLayers = false;
  let effectiveLayerPatterns: string[] = [];

  if (cfg.includeAllLayers) {
    if (cfg.confirmAllLayers) {
      usedAllLayers = true;
      warnings.push('TOUS_CALQUES: tous les calques de la sélection sont traités (confirmation active).');
    } else {
      warnings.push('CONFIRMATION_TOUS_CALQUES_REQUISE: cochez la confirmation pour traiter tous les calques ; filtrage strict appliqué.');
      effectiveLayerPatterns = splitPatterns(cfg.layerFilter);
    }
  } else {
    effectiveLayerPatterns = splitPatterns(cfg.layerFilter);
  }
  if (!usedAllLayers && !effectiveLayerPatterns.length) {
    warnings.push('AUCUN_CALQUE_CIBLE: renseignez un calque/motif ou activez « Tous les calques » avec confirmation.');
  }

  const rawAxes: RawAxis[] = [];
  let ignoredEntities = 0;
  for (const e of selection) {
    if (!isAxisEntity(e, cfg.types)) { ignoredEntities++; continue; }
    if (usedAllLayers) {
      if (!String(e.layer || '').trim()) { ignoredEntities++; continue; }
    } else if (!effectiveLayerPatterns.length || !matchesLayerFilter(String(e.layer || ''), cfg.layerFilter)) {
      ignoredEntities++; continue;
    }
    const geom = extractAxisGeometry(e);
    if (!geom) { ignoredEntities++; continue; }
    const dx = geom.x2 - geom.x1;
    const dy = geom.y2 - geom.y1;
    const length = Math.hypot(dx, dy);
    if (length <= 1e-9) { ignoredEntities++; continue; }
    const angleDeg = Math.atan2(dy, dx) * 180 / Math.PI;
    const orientation = classifyOrientation(angleDeg, cfg.toleranceDeg, cfg.includeInclined);
    if (!orientation) { ignoredEntities++; continue; }
    const sortCoord = orientation === 'V'
      ? (geom.x1 + geom.x2) / 2
      : orientation === 'H'
        ? (geom.y1 + geom.y2) / 2
        : (geom.y1 + geom.y2) / 2;
    rawAxes.push({
      id: String(e.handle || '') || `axis-${rawAxes.length + 1}`,
      entity: e,
      geom,
      orientation,
      orientationLabel: ORIENTATION_LABEL[orientation],
      angleDeg,
      length,
      sortCoord,
      midX: (geom.x1 + geom.x2) / 2,
      midY: (geom.y1 + geom.y2) / 2,
    });
  }

  const compareWithin = (orientation: GridAxisOrientation) => (a: RawAxis, b: RawAxis): number => {
    const oa = orderIndex.get(a.id.toUpperCase());
    const ob = orderIndex.get(b.id.toUpperCase());
    if (oa !== undefined || ob !== undefined) {
      if (oa === undefined) return 1;
      if (ob === undefined) return -1;
      if (oa !== ob) return oa - ob;
    }
    if (orientation === 'H') {
      const dir = cfg.horizontalSort === 'top-down' ? -1 : 1;
      return (a.sortCoord - b.sortCoord) * dir || a.midX - b.midX || a.id.localeCompare(b.id);
    }
    if (orientation === 'V') return a.sortCoord - b.sortCoord || a.midY - b.midY || a.id.localeCompare(b.id);
    return a.midY - b.midY || a.midX - b.midX || a.id.localeCompare(b.id);
  };

  const groups: Record<GridAxisOrientation, RawAxis[]> = { V: [], H: [], I: [] };
  for (const a of rawAxes) groups[a.orientation].push(a);
  groups.V.sort(compareWithin('V'));
  groups.H.sort(compareWithin('H'));
  groups.I.sort(compareWithin('I'));

  // Labels générés par groupe, en sauté les axes exclus.
  const assigned = new Map<string, string>();
  for (const orientation of ['V', 'H', 'I'] as GridAxisOrientation[]) {
    const scheme = orientation === 'V' ? cfg.vertical : cfg.horizontal;
    const ordered = groups[orientation];
    const included = ordered.filter(a => !excludedSet.has(a.id.toUpperCase()));
    let seqIdx = 0;
    // Les surcharges manuelles ne consomment pas la séquence automatique.
    for (const a of included) {
      const idUp = a.id.toUpperCase();
      if (manualLabels.has(idUp)) {
        assigned.set(a.id, manualLabels.get(idUp)!);
      } else {
        assigned.set(a.id, formatGridAxisLabel(scheme, seqIdx));
        seqIdx++;
      }
    }
  }

  // Préconstruit les lignes, puis détecte doublons et quasi-superpositions.
  const rowsById = new Map<string, GridAxisPlanRow>();
  const allRows: GridAxisPlanRow[] = [];
  const orderedAll = [...groups.V, ...groups.H, ...groups.I];
  const globalOrder = new Map<string, number>();
  orderedAll.forEach((a, i) => globalOrder.set(a.id.toUpperCase(), i));

  for (const axis of orderedAll) {
    const idUp = axis.id.toUpperCase();
    const excluded = excludedSet.has(idUp);
    const label = excluded ? '' : (assigned.get(axis.id) || '');
    const built = excluded
      ? { endpoints: [], alerts: [] as string[] }
      : buildEndpointPlans(axis, axis.id, cfg, existingBlocks);
    const alerts = [...built.alerts];
    if (excluded) alerts.push('AXE_EXCLU');
    const endpoints = built.endpoints.map(ep => (excluded ? { ...ep, action: 'IGNORE' as GridEndpointAction, reason: 'AXE_EXCLU' } : ep));
    const oldTags = Array.from(new Set(endpoints.map(ep => ep.oldTag).filter(Boolean)));
    const ops = endpoints.filter(ep => ep.action !== 'IGNORE');
    let action: GridAxisPlanRow['action'];
    if (excluded) action = 'EXCLU';
    else if (!ops.length) action = 'IGNORE';
    else {
      const kinds = new Set(ops.map(ep => ep.action));
      action = kinds.size === 1 ? ops[0].action : 'MIXTE';
    }
    const actionLabel = ENDPOINT_ACTION_LABEL[action];
    const status = excluded
      ? 'Exclu de la renumérotation'
      : !endpoints.length
        ? 'Aucune extrémité sélectionnée'
        : action === 'IGNORE'
          ? 'Blocs existants conservés'
          : action === 'MIXTE'
            ? `${actionLabel} (${ops.length} extrémité${ops.length > 1 ? 's' : ''})`
            : `${actionLabel} (${ops.length || endpoints.length} extrémité${(ops.length || endpoints.length) > 1 ? 's' : ''})`;
    const row: GridAxisPlanRow = {
      id: axis.id,
      handle: String(axis.entity.handle || axis.id),
      layer: axis.entity.layer,
      orientation: axis.orientation,
      orientationLabel: axis.orientationLabel,
      sortCoord: axis.sortCoord,
      x1: round3(axis.geom.x1),
      y1: round3(axis.geom.y1),
      x2: round3(axis.geom.x2),
      y2: round3(axis.geom.y2),
      length: round3(axis.length),
      angleDeg: round2(axis.angleDeg),
      label,
      oldTag: oldTags.length ? oldTags.join(' / ') : '—',
      newTag: excluded ? '—' : label,
      action,
      actionLabel,
      status,
      alerts,
      excluded,
      endpoints,
    };
    rowsById.set(axis.id, row);
    allRows.push(row);
  }

  // Doublons de libellés.
  const labelCounts = new Map<string, GridAxisPlanRow[]>();
  for (const r of allRows) {
    if (r.excluded || !r.label) continue;
    const key = r.label.toUpperCase();
    const list = labelCounts.get(key) || [];
    list.push(r);
    labelCounts.set(key, list);
  }
  for (const list of labelCounts.values()) {
    if (list.length > 1) {
      for (const r of list) if (!r.alerts.includes('DOUBLON_LABEL')) r.alerts.push('DOUBLON_LABEL');
    }
  }

  // Quasi-superposition entre axes de même orientation.
  const tol = cfg.overlapTolerance;
  if (tol > 0) {
    for (let i = 0; i < allRows.length; i++) {
      for (let j = i + 1; j < allRows.length; j++) {
        const a = allRows[i];
        const b = allRows[j];
        if (a.excluded || b.excluded) continue;
        if (a.orientation !== b.orientation) continue;
        let near = false;
        if (a.orientation === 'V') {
          const overlap = Math.min(Math.max(a.y1, a.y2), Math.max(b.y1, b.y2)) - Math.max(Math.min(a.y1, a.y2), Math.min(b.y1, b.y2));
          near = Math.abs(a.sortCoord - b.sortCoord) <= tol && overlap > 0;
        } else if (a.orientation === 'H') {
          const overlap = Math.min(Math.max(a.x1, a.x2), Math.max(b.x1, b.x2)) - Math.max(Math.min(a.x1, a.x2), Math.min(b.x1, b.x2));
          near = Math.abs(a.sortCoord - b.sortCoord) <= tol && overlap > 0;
        } else {
          const midDist = Math.hypot(a.sortCoord - b.sortCoord, ((a.x1 + a.x2) - (b.x1 + b.x2)) / 2);
          near = midDist <= tol && Math.abs(a.angleDeg - b.angleDeg) <= Math.max(cfg.toleranceDeg, 0.5);
        }
        if (near) {
          if (!a.alerts.includes('QUASI_SUPERPOSE')) a.alerts.push('QUASI_SUPERPOSE');
          if (!b.alerts.includes('QUASI_SUPERPOSE')) b.alerts.push('QUASI_SUPERPOSE');
        }
      }
    }
  }

  // Tableau & items transactionnels.
  const tableRows: Record<string, unknown>[] = [];
  const items: GridTaggingItem[] = [];
  const summary: GridAxesSummary = {
    totalSelected: selection.length,
    axesCount: allRows.length,
    excludedAxes: allRows.filter(r => r.excluded).length,
    ignoredEntities,
    tagsToInsert: 0,
    tagsToUpdate: 0,
    tagsToReplace: 0,
    tagsIgnored: 0,
    alerts: 0,
  };

  for (const row of allRows) {
    if (row.alerts.length) summary.alerts += row.alerts.filter(a => a !== 'AXE_EXCLU').length;
    for (const ep of row.endpoints) {
      if (ep.action === 'INSERT') summary.tagsToInsert++;
      else if (ep.action === 'UPDATE') summary.tagsToUpdate++;
      else if (ep.action === 'REPLACE') summary.tagsToReplace++;
      else summary.tagsIgnored++;
      if (!row.excluded && ep.action !== 'IGNORE') {
        items.push({
          action: ep.action,
          axisId: row.id,
          axisHandle: row.handle,
          axisLabel: row.label,
          endpoint: ep.kind,
          ...(ep.existingHandle ? { handle: ep.existingHandle } : {}),
          layer: ep.layer,
          x: ep.x,
          y: ep.y,
          z: ep.z,
          rotation: ep.rotation,
          scale: cfg.blockScale,
          ...(ep.oldTag ? { oldTag: ep.oldTag } : {}),
        });
      }
    }
    tableRows.push(tableRowFor(row));
  }

  const report: GridAxesReport = {
    generatedAt: options.generatedAt || new Date().toISOString(),
    ...(options.documentName ? { document: options.documentName } : {}),
    blockName: cfg.blockName,
    attributeTag: cfg.attributeTag,
    layerFilter: cfg.layerFilter,
    usedAllLayers,
    summary,
    axes: allRows.map(r => ({
      handle: r.handle,
      layer: r.layer,
      orientation: r.orientationLabel,
      sortCoord: round3(r.sortCoord),
      start: { x: r.x1, y: r.y1, z: 0 },
      end: { x: r.x2, y: r.y2, z: 0 },
      label: r.label,
      oldTag: r.oldTag,
      newTag: r.newTag,
      action: r.action,
      status: r.status,
      alerts: [...r.alerts],
      endpoints: r.endpoints.map(ep => ({
        kind: ep.kind, x: ep.x, y: ep.y, z: ep.z, rotation: ep.rotation,
        action: ep.action, ...(ep.existingHandle ? { existingHandle: ep.existingHandle } : {}),
        oldTag: ep.oldTag, ...(ep.reason ? { reason: ep.reason } : {}),
      })),
    })),
  };

  if (!allRows.length) warnings.push('AUCUN_AXE: aucune ligne/polyligne d’axe ne correspond au filtre.');
  if (!items.length && allRows.length) warnings.push('AUCUNE_ECRITURE: aucun bloc à insérer, mettre à jour ou remplacer.');

  return {
    config: cfg,
    detectedLayers,
    effectiveLayerPatterns,
    usedAllLayers,
    axes: allRows,
    items,
    table: { __type: 'DataTable', rows: tableRows },
    warnings,
    summary,
    report,
  };
}

/* ---------------- Exports & persistance ---------------- */

function csvCell(value: unknown): string {
  const s = value === undefined || value === null ? '' : String(value);
  if (/[";\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** Export CSV (séparateur `;` compatible Excel FR) des lignes du plan. */
export function serializeGridAxesCsv(rows: Record<string, unknown>[]): string {
  const headers = ['Handle', 'Calque', 'Orientation', 'CoordonneeTri', 'AncienTag', 'NouveauTag', 'Action', 'Statut', 'Alertes'];
  const lines = [headers.join(';')];
  for (const r of rows) {
    lines.push([
      r.Handle ?? r.handle,
      r['Calque'] ?? r.layer,
      r['Orientation'] ?? r.orientation,
      r['Coordonnée de tri'] ?? r.sortCoord,
      r['Ancien Tag'] ?? r.oldTag,
      r['Nouveau Tag'] ?? r.newTag,
      r['Action'] ?? r.action,
      r['Statut / Alerte'] ?? r.status,
      Array.isArray(r.alerts) ? (r.alerts as string[]).join(', ') : '',
    ].map(csvCell).join(';'));
  }
  return lines.join('\r\n');
}

export function serializeGridAxesReportJson(reportOrPlan: GridAxesReport | GridAxesPlan): string {
  const report = 'report' in reportOrPlan ? reportOrPlan.report : reportOrPlan;
  return JSON.stringify(report, null, 2);
}

function readStorage(storage?: Pick<Storage, 'getItem'> | null): string | null {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    return store ? store.getItem(GRID_AXES_PROFILE_KEY) : null;
  } catch {
    return null;
  }
}

export function loadGridAxesProfile(storage?: Pick<Storage, 'getItem'> | null): GridAxesConfig {
  const raw = readStorage(storage);
  if (!raw) return sanitizeGridAxesConfig(DEFAULT_GRID_AXES_CONFIG);
  try {
    return sanitizeGridAxesConfig(JSON.parse(raw));
  } catch {
    return sanitizeGridAxesConfig(DEFAULT_GRID_AXES_CONFIG);
  }
}

export function saveGridAxesProfile(config: unknown, storage?: Pick<Storage, 'setItem'> | null): void {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store) return;
    store.setItem(GRID_AXES_PROFILE_KEY, JSON.stringify(sanitizeGridAxesConfig(config)));
  } catch {
    // stockage indisponible ou quota dépassé : l'app continue sans persister
  }
}

function parseTypesOption(value: unknown): GridTypesFilter {
  const s = typeof value === 'string' ? value : '';
  if (s === 'line+poly' || s === 'poly' || s === 'line') return s;
  if (/polylignes uniquement/i.test(s)) return 'poly';
  if (/lignes uniquement/i.test(s)) return 'line';
  return 'line+poly';
}

function parseSortOption(value: unknown): GridHorizontalSort {
  const s = typeof value === 'string' ? value : '';
  if (s === 'top-down' || /haut/i.test(s)) return 'top-down';
  return 'bottom-up';
}

function parseOrientationOption(value: unknown): GridBlockOrientation {
  const s = typeof value === 'string' ? value : '';
  if (s === 'horizontal' || /horizontale/i.test(s)) return 'horizontal';
  return 'aligned';
}

function parseExistingActionOption(value: unknown): GridExistingAction {
  const s = typeof value === 'string' ? value : '';
  if (s === 'ignore' || /ignorer/i.test(s)) return 'ignore';
  if (s === 'replace' || /remplacer/i.test(s)) return 'replace';
  return 'update';
}

function parseModeOption(value: unknown): GridSequenceMode {
  const s = typeof value === 'string' ? value : '';
  if (s === 'numeric' || s === 'numeric-pad' || s === 'alpha') return s;
  if (/zéro-padd|zero-padd|01/i.test(s)) return 'numeric-pad';
  if (/alphab/i.test(s)) return 'alpha';
  return 'numeric';
}

function parseOverflowOption(value: unknown): GridAlphaOverflow {
  const s = typeof value === 'string' ? value : '';
  if (s === 'spreadsheet' || s === 'repeat' || s === 'indexed-suffix' || s === 'indexed-prefix') return s;
  if (/répétition|repetition/i.test(s)) return 'repeat';
  if (/1A|indexé[^,]*Z,\s*1/i.test(s)) return 'indexed-suffix';
  if (/A1|indexé[^,]*Z,\s*A/i.test(s)) return 'indexed-prefix';
  return 'spreadsheet';
}

/** Convertit les paramètres du nœud (libellés UI ou clés internes) vers la configuration typée. */
export function gridConfigFromParams(params: Record<string, unknown>): GridAxesConfig {
  const p = params || {};
  const raw: Record<string, unknown> = {
    ...p,
    types: parseTypesOption(p.types),
    horizontalSort: parseSortOption(p.horizontalSort),
    blockOrientation: parseOrientationOption(p.blockOrientation),
    existingAction: parseExistingActionOption(p.existingAction),
    endpoints: p.endpoints && typeof p.endpoints === 'object' ? p.endpoints : {
      left: p.tagLeft,
      right: p.tagRight,
      top: p.tagTop,
      bottom: p.tagBottom,
      start: p.tagStart,
      end: p.tagEnd,
    },
    vertical: p.vertical && typeof p.vertical === 'object' ? p.vertical : {
      mode: parseModeOption(p.verticalMode),
      prefix: p.verticalPrefix,
      suffix: p.verticalSuffix,
      start: p.verticalStart,
      padding: p.verticalPadding,
      alphaOverflow: parseOverflowOption(p.verticalOverflow),
      excludedLetters: p.verticalExcluded,
    },
    horizontal: p.horizontal && typeof p.horizontal === 'object' ? p.horizontal : {
      mode: parseModeOption(p.horizontalMode),
      prefix: p.horizontalPrefix,
      suffix: p.horizontalSuffix,
      start: p.horizontalStart,
      padding: p.horizontalPadding,
      alphaOverflow: parseOverflowOption(p.horizontalOverflow),
      excludedLetters: p.horizontalExcluded,
    },
  };
  return sanitizeGridAxesConfig(raw);
}

const TYPE_OPTION: Record<GridTypesFilter, string> = {
  'line+poly': 'Lignes + polylignes',
  line: 'Lignes uniquement',
  poly: 'Polylignes uniquement',
};
const SORT_OPTION: Record<GridHorizontalSort, string> = {
  'bottom-up': 'Bas → haut (Y croissant)',
  'top-down': 'Haut → bas (Y décroissant)',
};
const ORIENTATION_OPTION: Record<GridBlockOrientation, string> = {
  aligned: 'Alignée sur l’axe',
  horizontal: 'Horizontale fixe (0°)',
};
const EXISTING_OPTION: Record<GridExistingAction, string> = {
  update: 'Mettre à jour l’attribut',
  ignore: 'Ignorer',
  replace: 'Remplacer',
};
const MODE_OPTION: Record<GridSequenceMode, string> = {
  numeric: 'Numérique (1, 2, 3…)',
  'numeric-pad': 'Numérique zéro-paddé (01, 02…)',
  alpha: 'Alphabétique (A, B, C…)',
};
const OVERFLOW_OPTION: Record<GridAlphaOverflow, string> = {
  spreadsheet: 'Tableur (…, Y, Z, AA, AB…)',
  repeat: 'Répétition simple (…, Y, Z, AA, BB…)',
  'indexed-suffix': 'Alphanumérique indexé (…, Z, 1A, 1B…)',
  'indexed-prefix': 'Alphanumérique indexé (…, Z, A1, B1…)',
};

/** Convertit une configuration typée vers les paramètres du nœud (libellés du catalogue). */
export function gridParamsFromConfig(raw: unknown): Record<string, string | number | boolean> {
  const cfg = sanitizeGridAxesConfig(raw);
  return {
    layerFilter: cfg.layerFilter,
    includeAllLayers: cfg.includeAllLayers,
    confirmAllLayers: cfg.confirmAllLayers,
    types: TYPE_OPTION[cfg.types],
    blockName: cfg.blockName,
    attributeTag: cfg.attributeTag,
    toleranceDeg: cfg.toleranceDeg,
    includeInclined: cfg.includeInclined,
    horizontalSort: SORT_OPTION[cfg.horizontalSort],
    tagBottom: cfg.endpoints.bottom,
    tagTop: cfg.endpoints.top,
    tagLeft: cfg.endpoints.left,
    tagRight: cfg.endpoints.right,
    tagStart: cfg.endpoints.start,
    tagEnd: cfg.endpoints.end,
    offset: cfg.offset,
    blockOrientation: ORIENTATION_OPTION[cfg.blockOrientation],
    blockScale: cfg.blockScale,
    existingAction: EXISTING_OPTION[cfg.existingAction],
    detectRadius: cfg.detectRadius,
    overlapTolerance: cfg.overlapTolerance,
    verticalMode: MODE_OPTION[cfg.vertical.mode],
    verticalPrefix: cfg.vertical.prefix,
    verticalSuffix: cfg.vertical.suffix,
    verticalStart: cfg.vertical.start,
    verticalPadding: cfg.vertical.padding,
    verticalOverflow: OVERFLOW_OPTION[cfg.vertical.alphaOverflow],
    verticalExcluded: cfg.vertical.excludedLetters,
    horizontalMode: MODE_OPTION[cfg.horizontal.mode],
    horizontalPrefix: cfg.horizontal.prefix,
    horizontalSuffix: cfg.horizontal.suffix,
    horizontalStart: cfg.horizontal.start,
    horizontalPadding: cfg.horizontal.padding,
    horizontalOverflow: OVERFLOW_OPTION[cfg.horizontal.alphaOverflow],
    horizontalExcluded: cfg.horizontal.excludedLetters,
    labelLayer: cfg.labelLayer,
    autoCreateLayer: cfg.autoCreateLayer,
    overridesJson: cfg.overridesJson,
  };
}

/* ---------------- Application du résultat transactionnel ---------------- */

export interface GridTaggingResultDetail {
  action?: string;
  axisHandle?: string;
  endpoint?: string;
  handle?: string;
  label?: string;
  name?: string;
  status?: string;
  reason?: string;
}

export interface GridTaggingApplied {
  table: { __type: 'DataTable'; rows: Record<string, unknown>[] };
  count: number;
  status: string;
  entities: CadEnt[];
  report: GridAxesReport;
  hasWarning: boolean;
}

/** Fusionne les statuts renvoyés par le bridge (ou la démo) avec le plan dry-run. */
export function applyGridTaggingResult(
  plan: GridAxesPlan,
  details: GridTaggingResultDetail[],
  opts: { simulation: boolean; live?: boolean },
): GridTaggingApplied {
  const cfg = plan.config;
  const byAxis = new Map<string, GridTaggingResultDetail[]>();
  const detailsByIndex = Array.isArray(details) ? details : [];
  plan.items.forEach((item, i) => {
    const det = detailsByIndex[i] || { action: item.action, axisHandle: item.axisHandle, endpoint: item.endpoint, status: opts.simulation ? 'DRY-RUN' : 'OK' };
    const axisKey = String(det.axisHandle || item.axisHandle || '').toUpperCase();
    const list = byAxis.get(axisKey) || [];
    list.push({ ...det, axisHandle: axisKey, endpoint: det.endpoint || item.endpoint });
    byAxis.set(axisKey, list);
  });

  let hasWarning = plan.warnings.length > 0;
  let okCount = 0;
  let failCount = 0;
  const rows: Record<string, unknown>[] = [];
  const labelEntities: CadEnt[] = [];

  for (const row of plan.axes) {
    const alerts = [...row.alerts];
    let status = row.status;
    if (!row.excluded && row.endpoints.length) {
      const dets = byAxis.get(row.handle.toUpperCase()) || [];
      const ops = row.endpoints.filter(ep => ep.action !== 'IGNORE');
      if (ops.length) {
        const ok = dets.filter(d => /^(ok|dry-run|simul)/i.test(String(d.status || '')) || !d.status);
        const failed = dets.filter(d => /ignore|skip|error|échec|echec/i.test(String(d.status || '')));
        if (failed.length) {
          hasWarning = true;
          failCount += failed.length;
          for (const f of failed) {
            const reason = String(f.reason || f.status || 'IGNORÉ');
            if (!alerts.includes(reason)) alerts.push(reason);
          }
        }
        okCount += ok.length;
        if (failed.length) status = `Partiel (${ok.length}/${ops.length})`;
        else if (opts.simulation) status = `DRY-RUN prêt (${ops.length} extrémité${ops.length > 1 ? 's' : ''})`;
        else status = `OK (${ok.length || ops.length} étiquette${(ok.length || ops.length) > 1 ? 's' : ''})`;
      }
    }
    rows.push({
      Handle: row.handle,
      Calque: row.layer,
      Orientation: row.orientationLabel,
      'Coordonnée de tri': round3(row.sortCoord),
      'Ancien Tag': row.oldTag || '—',
      'Nouveau Tag': row.newTag || '—',
      Action: row.actionLabel,
      'Statut / Alerte': alerts.length ? `${status} · ${alerts.join(', ')}` : status,
    });
  }

  plan.items.forEach((item, i) => {
    const det = detailsByIndex[i] || { status: opts.simulation ? 'DRY-RUN' : 'OK' };
    if (/ignore|skip|error|échec|echec/i.test(String(det.status || ''))) return;
    const handle = String(det.handle || item.handle || `AXE-${i + 1}`);
    labelEntities.push({
      handle,
      type: 'INSERT',
      layer: item.layer,
      block: cfg.blockName,
      attrs: { [cfg.attributeTag]: item.axisLabel },
      x: item.x,
      y: item.y,
      z: item.z,
      length: 0,
      area: 0,
      color: '#f472b6',
      lt: 'Continuous',
      rot: item.rotation,
      scale: item.scale,
    });
  });

  const activeRows = plan.axes.filter(r => !r.excluded);
  const labels = activeRows.map(r => r.label).filter(Boolean);
  const plannedCount = plan.items.length;
  const count = opts.simulation ? plannedCount : Math.max(0, plannedCount - failCount);
  const first = labels[0] || '—';
  const last = labels[labels.length - 1] || '—';
  const modeLabel = opts.simulation ? 'DRY-RUN' : opts.live ? 'LIVE' : 'DÉMO';
  const status = `${modeLabel} : ${activeRows.length} axe(s), ${count} étiquette(s) ${opts.simulation ? 'préparée(s) — aucune écriture' : 'écrite(s)'}${first !== '—' ? ` — ${first} … ${last}` : ''}${failCount ? ` · ${failCount} ignorée(s)/échec(s)` : ''}`;

  const report: GridAxesReport = {
    ...plan.report,
    summary: { ...plan.summary, alerts: plan.axes.reduce((n, r) => n + r.alerts.filter(a => a !== 'AXE_EXCLU').length, 0) },
    axes: plan.report.axes.map(a => {
      const row = plan.axes.find(r => r.handle === a.handle);
      const dets = row ? (byAxis.get(row.handle.toUpperCase()) || []) : [];
      const failed = dets.filter(d => /ignore|skip|error|échec|echec/i.test(String(d.status || '')));
      const alerts = row ? [...row.alerts] : [...a.alerts];
      for (const f of failed) {
        const reason = String(f.reason || f.status || 'IGNORÉ');
        if (!alerts.includes(reason)) alerts.push(reason);
      }
      const statusForRow = row && !row.excluded && row.endpoints.length
        ? failed.length
          ? `Partiel (${dets.length - failed.length}/${row.endpoints.filter(ep => ep.action !== 'IGNORE').length})`
          : opts.simulation ? 'DRY-RUN prêt' : 'OK'
        : a.status;
      return { ...a, alerts, status: statusForRow };
    }),
  };

  return {
    table: { __type: 'DataTable', rows },
    count,
    status,
    entities: labelEntities,
    report,
    hasWarning,
  };
}
