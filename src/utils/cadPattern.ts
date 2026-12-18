import { PRIMARY_DXF_TYPES } from '../cadEntities';
import type { CadEnt, LayerRow } from '../catalog';
import type { BlockOption } from './blockOptions';

export type CadTargetKind = 'layer' | 'block' | 'etype' | 'mark';
export type CadMatchMode = 'exact' | 'prefix' | 'contains';

export interface CadTargetOption {
  name: string;
  count: number;
  color?: string;
  locked?: boolean;
  frozen?: boolean;
  off?: boolean;
  dyn?: boolean;
  isXref?: boolean;
  unused?: boolean;
  meta?: string;
  source: 'autocad' | 'dwg' | 'catalog' | 'demo';
}

export interface CadSelectorContext {
  layerOptions: CadTargetOption[];
  blockOptions: CadTargetOption[];
  typeOptions: CadTargetOption[];
  markOptions: CadTargetOption[];
  isLive: boolean;
  connected: boolean;
  onRefreshLive?: () => Promise<unknown>;
}

export interface CadMatchOptions {
  caseSensitive?: boolean;
  defaultMode?: CadMatchMode;
}

/** Détecte si un motif utilise les jokers AutoCAD (* ou ?). */
export function hasWildcard(pattern: string): boolean {
  return /[*?]/.test(pattern);
}

/** Convertit un motif joker AutoCAD (* = 0..N car., ? = 1 car.) en RegExp ancrée. */
export function wildcardToRegExp(pattern: string, caseSensitive = false): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  const body = escaped.replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${body}$`, caseSensitive ? '' : 'i');
}

/** Découpe une liste de motifs séparés par virgule ou point-virgule. */
export function splitPatterns(raw: string): string[] {
  return String(raw ?? '')
    .split(/[,;]/)
    .map(s => s.trim())
    .filter(Boolean);
}

/**
 * Teste une valeur contre un motif AutoCAD :
 * - Si le motif contient `*` ou `?`, applique la correspondance joker intégrale (ex: `PT-*`, `*-STRUCT`, `*n*`, `COL-3??`).
 * - Sinon, applique `defaultMode` ('exact' par défaut, ou 'prefix' / 'contains').
 */
export function matchesCadPattern(
  value: string,
  pattern: string,
  opts: CadMatchOptions = {},
): boolean {
  const p = String(pattern ?? '').trim();
  if (!p) return false;
  const v = String(value ?? '').trim();
  const caseSensitive = Boolean(opts.caseSensitive);
  if (hasWildcard(p)) {
    return wildcardToRegExp(p, caseSensitive).test(v);
  }
  const left = caseSensitive ? v : v.toLowerCase();
  const right = caseSensitive ? p : p.toLowerCase();
  const mode = opts.defaultMode || 'exact';
  if (mode === 'prefix') return left.startsWith(right);
  if (mode === 'contains') return left.includes(right);
  return left === right;
}

/** Teste une valeur contre un ou plusieurs motifs séparés par virgule ou point-virgule. */
export function matchesAnyCadPattern(
  value: string,
  rawCsv: string,
  opts: CadMatchOptions = {},
): boolean {
  const parts = splitPatterns(rawCsv);
  if (!parts.length) return false;
  return parts.some(part => matchesCadPattern(value, part, opts));
}

/** Retourne vrai si la saisie contient un joker (`*`, `?`) ou plusieurs motifs séparés par `,` / `;`. */
export function isPatternOrList(raw: string): boolean {
  return /[*?,;]/.test(String(raw ?? ''));
}

/** Extrait le jeton actif (après la dernière virgule) pour filtrer en mode multi-valeurs. */
export function getActiveCsvToken(raw: string): string {
  const s = String(raw ?? '');
  const idx = Math.max(s.lastIndexOf(','), s.lastIndexOf(';'));
  return (idx >= 0 ? s.slice(idx + 1) : s).trim();
}

/** Bascule un nom dans une liste CSV tout en préservant les éventuels jokers déjà saisis. */
export function toggleCsvToken(raw: string, token: string): string {
  const parts = splitPatterns(raw);
  const idx = parts.findIndex(p => p.toLowerCase() === token.toLowerCase());
  if (idx >= 0) {
    parts.splice(idx, 1);
  } else {
    parts.push(token);
  }
  return parts.join(', ');
}

/** Construit la liste des calques réels disponibles (AutoCAD Live ou dessin actif). */
export function buildAvailableLayerOptions({
  layers,
  entities,
  isLive,
}: {
  layers: LayerRow[];
  entities: CadEnt[];
  isLive: boolean;
}): CadTargetOption[] {
  const byKey = new Map<string, CadTargetOption>();
  const entityCounts = new Map<string, number>();
  const entityNames = new Map<string, string>();

  for (const e of entities) {
    const raw = (e.layer || '').trim();
    if (!raw) continue;
    const key = raw.toLowerCase();
    entityCounts.set(key, (entityCounts.get(key) || 0) + 1);
    if (!entityNames.has(key)) entityNames.set(key, raw);
  }

  for (const l of layers) {
    const raw = (l.name || '').trim();
    if (!raw) continue;
    const key = raw.toLowerCase();
    const count = typeof l.count === 'number' && Number.isFinite(l.count)
      ? l.count
      : (entityCounts.get(key) || 0);
    byKey.set(key, {
      name: raw,
      count,
      color: l.color,
      locked: Boolean(l.locked),
      frozen: Boolean(l.frozen),
      off: l.on === false,
      unused: count === 0,
      source: isLive ? 'autocad' : 'dwg',
    });
  }

  for (const [key, count] of entityCounts) {
    if (!byKey.has(key)) {
      byKey.set(key, {
        name: entityNames.get(key) || key,
        count,
        unused: count === 0,
        source: isLive ? 'autocad' : 'dwg',
      });
    }
  }

  return Array.from(byKey.values()).sort((a, b) => {
    const aUsed = a.count > 0;
    const bUsed = b.count > 0;
    if (aUsed !== bUsed) return aUsed ? -1 : 1;
    return a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });
  });
}

/** Construit la liste des types DXF (types présents dans le DWG actif en tête, puis catalogue DXF complet). */
export function buildAvailableTypeOptions({
  entities,
  isLive,
}: {
  entities: CadEnt[];
  isLive: boolean;
}): CadTargetOption[] {
  const byKey = new Map<string, CadTargetOption>();
  const counts = new Map<string, number>();

  for (const e of entities) {
    const raw = (e.type || '').trim().toUpperCase();
    if (!raw) continue;
    counts.set(raw, (counts.get(raw) || 0) + 1);
  }

  for (const [name, count] of counts) {
    byKey.set(name, {
      name,
      count,
      unused: false,
      source: isLive ? 'autocad' : 'dwg',
    });
  }

  for (const t of PRIMARY_DXF_TYPES) {
    const up = t.trim().toUpperCase();
    if (!up || byKey.has(up)) continue;
    byKey.set(up, {
      name: up,
      count: 0,
      unused: true,
      source: 'catalog',
    });
  }

  return Array.from(byKey.values()).sort((a, b) => {
    const aUsed = a.count > 0;
    const bUsed = b.count > 0;
    if (aUsed !== bUsed) return aUsed ? -1 : 1;
    if (aUsed && bUsed && a.count !== b.count) return b.count - a.count;
    return a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });
  });
}

/** Construit la liste des repères/attributs MARK présents dans le dessin actif. */
export function buildAvailableMarkOptions({
  entities,
  isLive = false,
}: {
  entities: CadEnt[];
  isLive?: boolean;
}): CadTargetOption[] {
  const counts = new Map<string, { name: string; count: number }>();
  for (const e of entities) {
    const raw = (e.mark || '').trim();
    if (!raw) continue;
    const key = raw.toLowerCase();
    const cur = counts.get(key);
    if (cur) cur.count += 1;
    else counts.set(key, { name: raw, count: 1 });
  }
  return Array.from(counts.values())
    .map(item => ({
      name: item.name,
      count: item.count,
      unused: false,
      source: isLive ? 'autocad' as const : 'dwg' as const,
    }))
    .sort((a, b) => {
      if (a.count !== b.count) return b.count - a.count;
      return a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });
    });
}

/** Convertit les options de blocs existantes vers le format unifié. */
export function blockOptionsToTargetOptions(blocks: BlockOption[]): CadTargetOption[] {
  return blocks.map(b => ({
    name: b.name,
    count: b.count,
    dyn: b.dyn,
    isXref: b.isXref,
    unused: b.unused,
    source: b.source,
  }));
}

/** Retourne les options correspondant au type cible demandé. */
export function getTargetOptionsByKind(ctx: CadSelectorContext | undefined, kind: CadTargetKind): CadTargetOption[] {
  if (!ctx) return [];
  if (kind === 'layer') return ctx.layerOptions;
  if (kind === 'block') return ctx.blockOptions;
  if (kind === 'etype') return ctx.typeOptions;
  return ctx.markOptions;
}

/** Filtre la liste déroulante selon la saisie (prend en charge les jokers * / ? et les listes CSV). */
export function filterTargetOptions(
  options: CadTargetOption[],
  query: string,
  opts: { multi?: boolean; defaultMode?: CadMatchMode } = {},
): CadTargetOption[] {
  const raw = opts.multi ? getActiveCsvToken(query) : query.trim();
  if (!raw) return options;

  if (hasWildcard(raw)) {
    const rx = wildcardToRegExp(raw, false);
    return options.filter(o => rx.test(o.name));
  }

  const q = raw.toLowerCase();
  const starts: CadTargetOption[] = [];
  const contains: CadTargetOption[] = [];
  for (const opt of options) {
    const low = opt.name.toLowerCase();
    if (low.startsWith(q)) starts.push(opt);
    else if (low.includes(q)) contains.push(opt);
  }
  return [...starts, ...contains];
}

/** Calcule le nombre d'éléments réels et d'entités correspondants à une saisie ou un motif joker/CSV. */
export function countMatchingOptions(
  options: CadTargetOption[],
  rawPattern: string,
  defaultMode: CadMatchMode = 'exact',
): { matchedOptions: CadTargetOption[]; matchedEntities: number } {
  const parts = splitPatterns(rawPattern);
  if (!parts.length) return { matchedOptions: [], matchedEntities: 0 };
  const matchedOptions = options.filter(o => matchesAnyCadPattern(o.name, rawPattern, { defaultMode }));
  const matchedEntities = matchedOptions.reduce((sum, o) => sum + (o.count || 0), 0);
  return { matchedOptions, matchedEntities };
}

/** Transforme rapidement un texte brut en motif joker (préfixe*, *suffixe, *contient*). */
export function applyWildcardHelper(raw: string, mode: 'prefix' | 'suffix' | 'contains', multi = false): string {
  const wrap = (token: string) => {
    const clean = token.replace(/^\*+|\*+$/g, '').trim();
    if (!clean) return mode === 'contains' ? '*n*' : mode === 'prefix' ? 'PT-*' : '*-STRUCT';
    if (mode === 'prefix') return `${clean}*`;
    if (mode === 'suffix') return `*${clean}`;
    return `*${clean}*`;
  };
  if (!multi) return wrap(raw);
  const idx = Math.max(raw.lastIndexOf(','), raw.lastIndexOf(';'));
  if (idx < 0) return wrap(raw);
  const before = raw.slice(0, idx + 1);
  const active = raw.slice(idx + 1);
  return `${before} ${wrap(active)}`;
}
