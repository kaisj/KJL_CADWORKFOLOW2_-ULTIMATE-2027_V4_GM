import { BLOCK_ROWS, CadEnt } from '../catalog';
import type { LiveBlockRow } from '../bridge/bridgeClient';

export interface BlockOption {
  name: string;
  count: number;
  dyn: boolean;
  isXref: boolean;
  unused: boolean;
  attrs: string[];
  source: 'autocad' | 'dwg' | 'demo';
}

function parseAttrsList(raw: unknown): string[] {
  const row = BLOCK_ROWS.find(b => b.name.toLowerCase() === String(raw ?? '').trim().toLowerCase());
  if (row && row.attrs && row.attrs !== '—') {
    return Array.from(new Set(row.attrs.split(',').map(s => s.trim()).filter(Boolean)));
  }
  return [];
}

export function isLayoutPseudoBlock(name: string): boolean {
  const low = name.trim().toLowerCase();
  return low.startsWith('*model_space') || low.startsWith('*paper_space');
}

/**
 * Construit la liste dédupliquée et triée des blocs disponibles :
 * - En mode Live : utilise les définitions renvoyées par AutoCAD (/api/v1/blocks) + les blocs vus dans les entités.
 * - En mode Démo : fusionne les entités actives du dessin et BLOCK_ROWS (sans injecter de démo en mode Live).
 */
export function buildAvailableBlockOptions({
  blocks,
  entities,
  isLive,
}: {
  blocks: LiveBlockRow[];
  entities: CadEnt[];
  isLive: boolean;
}): BlockOption[] {
  const byKey = new Map<string, BlockOption>();

  const entityCounts = new Map<string, number>();
  const entityDisplayNames = new Map<string, string>();
  for (const e of entities) {
    const raw = (e.block || '').trim();
    if (!raw || isLayoutPseudoBlock(raw)) continue;
    const key = raw.toLowerCase();
    entityCounts.set(key, (entityCounts.get(key) || 0) + 1);
    if (!entityDisplayNames.has(key)) entityDisplayNames.set(key, raw);
  }

  for (const b of blocks) {
    const raw = (b.name || '').trim();
    if (!raw || isLayoutPseudoBlock(raw)) continue;
    const key = raw.toLowerCase();
    const count = typeof b.count === 'number' && Number.isFinite(b.count)
      ? b.count
      : (entityCounts.get(key) || 0);
    const liveAttrs = Array.isArray(b.attributeDefs)
      ? Array.from(new Set(b.attributeDefs.filter(d => d.tag && !d.constant).map(d => d.tag)))
      : [];
    const textAttrs = b.attrs && b.attrs !== '—' ? b.attrs.split(',').map(s => s.trim()).filter(Boolean) : [];
    const attrs = liveAttrs.length ? liveAttrs : (textAttrs.length ? textAttrs : parseAttrsList(raw));
    byKey.set(key, {
      name: raw,
      count,
      dyn: Boolean(b.dyn),
      isXref: Boolean(b.isXref),
      unused: b.unused !== undefined ? Boolean(b.unused) : count === 0,
      attrs,
      source: 'autocad',
    });
  }

  for (const [key, count] of entityCounts) {
    if (!byKey.has(key)) {
      const sample = entities.find(e => (e.block || '').trim().toLowerCase() === key);
      const attrs = Array.from(new Set([
        ...(sample?.attrs ? Object.keys(sample.attrs) : []),
        ...parseAttrsList(entityDisplayNames.get(key) || key),
      ]));
      byKey.set(key, {
        name: entityDisplayNames.get(key) || key,
        count,
        dyn: false,
        isXref: false,
        unused: count === 0,
        attrs,
        source: isLive ? 'autocad' : 'dwg',
      });
    }
  }

  if (!isLive) {
    for (const b of BLOCK_ROWS) {
      const raw = (b.name || '').trim();
      if (!raw || isLayoutPseudoBlock(raw)) continue;
      const key = raw.toLowerCase();
      if (!byKey.has(key)) {
        const count = entityCounts.get(key) ?? b.count ?? 0;
        byKey.set(key, {
          name: raw,
          count,
          dyn: Boolean(b.dyn),
          isXref: false,
          unused: count === 0,
          attrs: parseAttrsList(raw),
          source: 'demo',
        });
      }
    }
  }

  return Array.from(byKey.values()).sort((a, b) => {
    if (a.unused !== b.unused) return a.unused ? 1 : -1;
    return a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });
  });
}

/** Filtre les blocs disponibles par motif texte (préfixes en tête). */
export function filterBlockOptions(options: BlockOption[], query: string): BlockOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  const starts: BlockOption[] = [];
  const contains: BlockOption[] = [];
  for (const opt of options) {
    const low = opt.name.toLowerCase();
    if (low.startsWith(q)) starts.push(opt);
    else if (low.includes(q)) contains.push(opt);
  }
  return [...starts, ...contains];
}
