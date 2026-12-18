/**
 * Utilitaires pour le débogueur pas-à-pas, les points d'arrêt sur nœuds
 * et l'inspecteur détaillé des ports / données (SelectionSet, DataTable, JSON).
 */
import type { WEdge, WNode } from '../engine';
import { nodeDef } from '../catalog';

export type DebugState = 'idle' | 'running' | 'paused';

export interface DebugStepItem {
  id: string;
  code: string;
  name: string;
  state: WNode['state'];
  hasBreakpoint: boolean;
  isPaused: boolean;
  ms?: number;
}

export interface InspectedPortTable {
  kind: 'entities' | 'table' | 'list' | 'object' | 'scalar';
  title: string;
  columns: string[];
  rows: Record<string, unknown>[];
  rawJson: string;
  totalCount: number;
}

export function buildDebugQueue(
  order: string[],
  nodes: WNode[],
  pausedNodeId: string | null,
): DebugStepItem[] {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const items: DebugStepItem[] = [];
  for (const id of order) {
    const n = byId.get(id);
    if (!n) continue;
    const def = nodeDef(n.defId);
    items.push({
      id: n.id,
      code: def.code,
      name: def.name,
      state: n.state,
      hasBreakpoint: Boolean(n.breakpoint),
      isPaused: pausedNodeId === n.id,
      ms: n.ms,
    });
  }
  return items;
}

export function toggleNodeBreakpoint(nodes: WNode[], nodeId: string): WNode[] {
  return nodes.map(n => (n.id === nodeId ? { ...n, breakpoint: !n.breakpoint } : n));
}

export function clearAllBreakpoints(nodes: WNode[]): WNode[] {
  return nodes.map(n => (n.breakpoint ? { ...n, breakpoint: false } : n));
}

export function countBreakpoints(nodes: WNode[]): number {
  return nodes.reduce((acc, n) => acc + (n.breakpoint ? 1 : 0), 0);
}

export function inspectPortPayload(val: unknown): InspectedPortTable {
  let rawJson = '';
  try {
    rawJson = JSON.stringify(val, null, 2) ?? String(val);
  } catch {
    rawJson = String(val);
  }

  if (val && typeof val === 'object' && !Array.isArray(val)) {
    const o = val as Record<string, unknown>;
    if (Array.isArray(o.entities)) {
      const ents = o.entities.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
      return {
        kind: 'entities',
        title: `SelectionSet (${ents.length} entité(s))`,
        columns: ['handle', 'type', 'layer', 'block', 'mark', 'x', 'y', 'length'],
        rows: ents,
        rawJson,
        totalCount: ents.length,
      };
    }
    if (Array.isArray(o.rows)) {
      const rows = o.rows.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
      const cols = rows.length ? Object.keys(rows[0]) : [];
      return {
        kind: 'table',
        title: `DataTable (${rows.length} ligne(s))`,
        columns: cols,
        rows,
        rawJson,
        totalCount: rows.length,
      };
    }
    const keys = Object.keys(o);
    return {
      kind: 'object',
      title: `Objet (${keys.length} clé(s))`,
      columns: ['Clé', 'Valeur'],
      rows: keys.map(k => ({ Clé: k, Valeur: typeof o[k] === 'object' ? JSON.stringify(o[k]) : o[k] })),
      rawJson,
      totalCount: keys.length,
    };
  }

  if (Array.isArray(val)) {
    if (val.length > 0 && typeof val[0] === 'object' && val[0] !== null) {
      const rows = val as Record<string, unknown>[];
      const cols = Array.from(new Set(rows.slice(0, 10).flatMap(r => Object.keys(r))));
      return {
        kind: 'list',
        title: `Liste (${val.length} élément(s))`,
        columns: cols,
        rows,
        rawJson,
        totalCount: val.length,
      };
    }
    return {
      kind: 'list',
      title: `Liste (${val.length} élément(s))`,
      columns: ['#', 'Valeur'],
      rows: val.map((v, i) => ({ '#': i + 1, Valeur: v })),
      rawJson,
      totalCount: val.length,
    };
  }

  return {
    kind: 'scalar',
    title: typeof val,
    columns: ['Valeur'],
    rows: [{ Valeur: val ?? null }],
    rawJson,
    totalCount: val === undefined ? 0 : 1,
  };
}

export function getDownstreamNodeIds(startId: string, edges: WEdge[]): string[] {
  const visited = new Set<string>();
  const queue = [startId];
  while (queue.length) {
    const id = queue.shift()!;
    for (const e of edges) {
      if (e.from === id && !visited.has(e.to)) {
        visited.add(e.to);
        queue.push(e.to);
      }
    }
  }
  return Array.from(visited);
}
