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
  entryPort?: string;
  exitPort?: string;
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
 * Renomme un sous-workflow de façon immuable (ignore les noms vides).
 */
export function renameSubWorkflow(list: SubWorkflowDef[], id: string, newName: string): SubWorkflowDef[] {
  const trimmed = newName.trim();
  if (!trimmed) return list;
  return list.map(sw => (sw.id === id ? { ...sw, name: trimmed } : sw));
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
  const entryPort = incomingEdges.find(e => e.to === entryNodeId)?.toPort;
  const exitPort = outgoingEdges.find(e => e.from === exitNodeId)?.fromPort;

  const def: SubWorkflowDef = {
    id: `sw_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim() || 'Sous-workflow',
    description: description?.trim() || `${normalizedNodes.length} nœuds · ${internalEdges.length} liens internes`,
    nodes: normalizedNodes,
    edges: internalEdges.map(e => ({ ...e })),
    createdAt: new Date().toISOString(),
    entryNodeId,
    exitNodeId,
    entryPort,
    exitPort,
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
 * Résout de manière sûre les nœuds d'entrée/sortie d'un sous-workflow (compatible anciens enregistrements).
 */
export function resolveSubWorkflowBoundary(def: SubWorkflowDef): {
  entryNodeId?: string;
  exitNodeId?: string;
  entryPort?: string;
  exitPort?: string;
} {
  const nodeIds = new Set(def.nodes.map(n => n.id));
  const hasInternalIn = new Set(def.edges.map(e => e.to));
  const hasInternalOut = new Set(def.edges.map(e => e.from));
  const entryNodeId = (def.entryNodeId && nodeIds.has(def.entryNodeId))
    ? def.entryNodeId
    : (def.nodes.find(n => !hasInternalIn.has(n.id))?.id || def.nodes[0]?.id);
  const exitNodeId = (def.exitNodeId && nodeIds.has(def.exitNodeId))
    ? def.exitNodeId
    : (def.nodes.find(n => !hasInternalOut.has(n.id))?.id || def.nodes[def.nodes.length - 1]?.id);
  return { entryNodeId, exitNodeId, entryPort: def.entryPort, exitPort: def.exitPort };
}

/**
 * Instancie un sous-workflow stocké avec des identifiants uniques pour éviter toute collision.
 */
export function expandSubWorkflowInstance(
  def: SubWorkflowDef,
  originX: number,
  originY: number,
  uidFn: () => string,
  options?: { centerOnOrigin?: boolean },
): {
  nodes: WNode[];
  edges: WEdge[];
  idMap: Map<string, string>;
  mappedEntryNodeId?: string;
  mappedExitNodeId?: string;
  entryPort?: string;
  exitPort?: string;
} {
  let offsetX = originX;
  let offsetY = originY;
  if (options?.centerOnOrigin && def.nodes.length > 0) {
    const minX = Math.min(...def.nodes.map(n => n.x));
    const maxX = Math.max(...def.nodes.map(n => n.x));
    const minY = Math.min(...def.nodes.map(n => n.y));
    const maxY = Math.max(...def.nodes.map(n => n.y));
    offsetX = Math.round(originX - (minX + maxX) / 2);
    offsetY = Math.round(originY - (minY + maxY) / 2);
  }

  const idMap = new Map<string, string>();
  const nodes: WNode[] = def.nodes.map(n => {
    const newId = `n_${uidFn()}`;
    idMap.set(n.id, newId);
    return {
      ...n,
      id: newId,
      x: offsetX + n.x,
      y: offsetY + n.y,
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

  const boundary = resolveSubWorkflowBoundary(def);
  return {
    nodes,
    edges,
    idMap,
    mappedEntryNodeId: boundary.entryNodeId ? idMap.get(boundary.entryNodeId) : undefined,
    mappedExitNodeId: boundary.exitNodeId ? idMap.get(boundary.exitNodeId) : undefined,
    entryPort: boundary.entryPort,
    exitPort: boundary.exitPort,
  };
}

/**
 * Reconnecte les liens externes attachés au nœud wrapper `core.subworkflow`
 * vers les nœuds d'entrée et de sortie restaurés lors d'un décompactage.
 */
export function reconnectSubWorkflowBoundaryEdges(
  allEdges: WEdge[],
  wrapperNodeId: string,
  expanded: {
    nodes: WNode[];
    edges: WEdge[];
    mappedEntryNodeId?: string;
    mappedExitNodeId?: string;
    entryPort?: string;
    exitPort?: string;
  },
  uidFn: () => string,
  resolveDefaultPort: (defId: string, direction: 'in' | 'out') => string | undefined,
): { edges: WEdge[]; reconnectedIn: number; reconnectedOut: number } {
  const keptEdges = allEdges.filter(e => e.from !== wrapperNodeId && e.to !== wrapperNodeId);
  const incomingExternal = allEdges.filter(e => e.to === wrapperNodeId && e.from !== wrapperNodeId);
  const outgoingExternal = allEdges.filter(e => e.from === wrapperNodeId && e.to !== wrapperNodeId);

  const entryNode = expanded.mappedEntryNodeId ? expanded.nodes.find(n => n.id === expanded.mappedEntryNodeId) : undefined;
  const exitNode = expanded.mappedExitNodeId ? expanded.nodes.find(n => n.id === expanded.mappedExitNodeId) : undefined;
  const targetInPort = expanded.entryPort || (entryNode ? resolveDefaultPort(entryNode.defId, 'in') : undefined);
  const sourceOutPort = expanded.exitPort || (exitNode ? resolveDefaultPort(exitNode.defId, 'out') : undefined);

  const existingKeys = new Set([...keptEdges, ...expanded.edges].map(e => `${e.from}:${e.fromPort}->${e.to}:${e.toPort}`));
  const reconnected: WEdge[] = [];
  let reconnectedIn = 0;
  let reconnectedOut = 0;

  if (entryNode && targetInPort) {
    for (const e of incomingExternal) {
      const key = `${e.from}:${e.fromPort}->${entryNode.id}:${targetInPort}`;
      if (existingKeys.has(key)) continue;
      existingKeys.add(key);
      reconnected.push({ id: `e_${uidFn()}`, from: e.from, fromPort: e.fromPort, to: entryNode.id, toPort: targetInPort });
      reconnectedIn += 1;
    }
  }

  if (exitNode && sourceOutPort) {
    for (const e of outgoingExternal) {
      const key = `${exitNode.id}:${sourceOutPort}->${e.to}:${e.toPort}`;
      if (existingKeys.has(key)) continue;
      existingKeys.add(key);
      reconnected.push({ id: `e_${uidFn()}`, from: exitNode.id, fromPort: sourceOutPort, to: e.to, toPort: e.toPort });
      reconnectedOut += 1;
    }
  }

  return {
    edges: [...keptEdges, ...expanded.edges, ...reconnected],
    reconnectedIn,
    reconnectedOut,
  };
}
