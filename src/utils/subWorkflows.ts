import type { WEdge, WNode } from '../engine';

export interface SubWorkflowDef {
  id: string;
  name: string;
  description?: string;
  nodes: WNode[];
  edges: WEdge[];
  createdAt: string;
  entryNodeId?: string;
  exitNodeId?: string;
}

const STORAGE_KEY = 'kjl_subworkflows_v1';

export function loadSubWorkflows(): SubWorkflowDef[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is SubWorkflowDef => (
      Boolean(x && typeof x === 'object' && typeof x.id === 'string' && typeof x.name === 'string' && Array.isArray(x.nodes) && Array.isArray(x.edges))
    ));
  } catch {
    return [];
  }
}

export function saveSubWorkflows(list: SubWorkflowDef[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

export function findSubWorkflowById(list: SubWorkflowDef[], id: string): SubWorkflowDef | undefined {
  return list.find(sw => sw.id === id);
}

/**
 * Crée un sous-workflow réutilisable à partir d'une sélection de nœuds et capture
 * les liens internes + les liens entrants/sortants externes vers la frontière.
 */
export function createSubWorkflowFromSelection(
  selectedNodes: WNode[],
  allEdges: WEdge[],
  name: string,
  description?: string,
): {
  def: SubWorkflowDef;
  centerX: number;
  centerY: number;
  incomingEdges: WEdge[];
  outgoingEdges: WEdge[];
} {
  const idSet = new Set(selectedNodes.map(n => n.id));
  const minX = Math.min(...selectedNodes.map(n => n.x));
  const minY = Math.min(...selectedNodes.map(n => n.y));
  const maxX = Math.max(...selectedNodes.map(n => n.x));
  const maxY = Math.max(...selectedNodes.map(n => n.y));

  const internalEdges = allEdges.filter(e => idSet.has(e.from) && idSet.has(e.to));
  const incomingEdges = allEdges.filter(e => !idSet.has(e.from) && idSet.has(e.to));
  const outgoingEdges = allEdges.filter(e => idSet.has(e.from) && !idSet.has(e.to));

  const normalizedNodes: WNode[] = selectedNodes.map(n => ({
    ...n,
    x: n.x - minX,
    y: n.y - minY,
    state: 'idle',
    inputs: {},
    outputs: {},
    ms: undefined,
    error: undefined,
    brickTraces: undefined,
    bricks: (n.bricks || []).map(b => ({ ...b, params: { ...b.params } })),
    params: { ...n.params },
  }));

  const hasInternalIn = new Set(internalEdges.map(e => e.to));
  const hasInternalOut = new Set(internalEdges.map(e => e.from));
  const entryNodeId = (incomingEdges[0]?.to) || normalizedNodes.find(n => !hasInternalIn.has(n.id))?.id || normalizedNodes[0]?.id;
  const exitNodeId = (outgoingEdges[0]?.from) || normalizedNodes.find(n => !hasInternalOut.has(n.id))?.id || normalizedNodes[normalizedNodes.length - 1]?.id;

  const def: SubWorkflowDef = {
    id: `sw_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim() || 'Sous-workflow',
    description: description?.trim() || `${normalizedNodes.length} nœuds · ${internalEdges.length} liens internes`,
    nodes: normalizedNodes,
    edges: internalEdges.map(e => ({ ...e })),
    createdAt: new Date().toISOString(),
    entryNodeId,
    exitNodeId,
  };

  return {
    def,
    centerX: Math.round((minX + maxX) / 2),
    centerY: Math.round((minY + maxY) / 2),
    incomingEdges,
    outgoingEdges,
  };
}

/**
 * Instancie un sous-workflow stocké avec des identifiants uniques pour éviter toute collision.
 */
export function expandSubWorkflowInstance(
  def: SubWorkflowDef,
  originX: number,
  originY: number,
  uidFn: () => string,
): { nodes: WNode[]; edges: WEdge[]; idMap: Map<string, string> } {
  const idMap = new Map<string, string>();
  const nodes: WNode[] = def.nodes.map(n => {
    const newId = `n_${uidFn()}`;
    idMap.set(n.id, newId);
    return {
      ...n,
      id: newId,
      x: originX + n.x,
      y: originY + n.y,
      state: 'idle',
      inputs: {},
      outputs: {},
      ms: undefined,
      error: undefined,
      brickTraces: undefined,
      params: { ...n.params },
      bricks: (n.bricks || []).map(b => ({ ...b, id: `brk_${uidFn()}`, params: { ...b.params } })),
    };
  });

  const edges: WEdge[] = def.edges
    .filter(e => idMap.has(e.from) && idMap.has(e.to))
    .map(e => ({
      ...e,
      id: `e_${uidFn()}`,
      from: idMap.get(e.from)!,
      to: idMap.get(e.to)!,
    }));

  return { nodes, edges, idMap };
}
