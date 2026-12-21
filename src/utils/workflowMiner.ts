import { NODE_CATALOG, type NodeDef, type PortDef } from '../catalog';
import { brickDef } from '../bricks';
import { topoSort, type WEdge, type WNode } from '../engine';

export type MinerParams = Record<string, string | number | boolean>;

export interface MinerTransition {
  fromDefId: string;
  fromPort: string;
  toDefId: string;
  toPort: string;
}

export interface MinerRunNode {
  defId: string;
  params: MinerParams;
  bricks: { brickId: string; params: MinerParams }[];
}

export interface MinerRunObservation {
  id: string;
  at: string;
  status: 'ok' | 'partial' | 'failed';
  okCount: number;
  failCount: number;
  simulated: boolean;
  live: boolean;
  trigger: 'all' | 'step' | 'selected';
  sequence: string[];
  nodes: MinerRunNode[];
  transitions: MinerTransition[];
}

export interface BuildMinerObservationInput {
  nodes: WNode[];
  edges: WEdge[];
  executedIds?: string[];
  ok: number;
  fail: number;
  simulated: boolean;
  live: boolean;
  trigger: 'all' | 'step' | 'selected';
}

export const MINER_STORAGE_KEY = 'kjl_workflow_miner_v1';
export const MAX_MINER_OBSERVATIONS = 80;

function sanitizeParams(raw?: Record<string, unknown>): MinerParams {
  const out: MinerParams = {};
  for (const [key, value] of Object.entries(raw || {})) {
    if (typeof value === 'number' || typeof value === 'boolean') out[key] = value;
    else if (typeof value === 'string' && value.length <= 160) out[key] = value;
  }
  return out;
}

function newObservationId(): string {
  return `obs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function buildMinerObservation(input: BuildMinerObservationInput): MinerRunObservation | null {
  const byId = new Map(input.nodes.map(n => [n.id, n]));
  const order = topoSort(input.nodes, input.edges) || input.nodes.map(n => n.id);
  const allowed = input.executedIds && input.executedIds.length ? new Set(input.executedIds) : null;
  const orderedIds = order.filter(id => byId.has(id) && (!allowed || allowed.has(id)));
  if (!orderedIds.length) return null;

  const executedSet = new Set(orderedIds);
  const sequence = orderedIds.map(id => byId.get(id)!.defId);
  const nodes: MinerRunNode[] = orderedIds.map(id => {
    const n = byId.get(id)!;
    return {
      defId: n.defId,
      params: sanitizeParams(n.params),
      bricks: (n.bricks || []).map(b => ({ brickId: b.brickId, params: sanitizeParams(b.params) })),
    };
  });
  const seenEdges = new Set<string>();
  const transitions: MinerTransition[] = [];
  for (const e of input.edges) {
    if (!executedSet.has(e.from) || !executedSet.has(e.to)) continue;
    const from = byId.get(e.from);
    const to = byId.get(e.to);
    if (!from || !to) continue;
    const key = `${from.defId}\0${e.fromPort}\0${to.defId}\0${e.toPort}`;
    if (seenEdges.has(key)) continue;
    seenEdges.add(key);
    transitions.push({ fromDefId: from.defId, fromPort: e.fromPort, toDefId: to.defId, toPort: e.toPort });
  }

  return {
    id: newObservationId(),
    at: new Date().toISOString(),
    status: input.fail === 0 ? 'ok' : input.ok > 0 ? 'partial' : 'failed',
    okCount: input.ok,
    failCount: input.fail,
    simulated: input.simulated,
    live: input.live,
    trigger: input.trigger,
    sequence,
    nodes,
    transitions,
  };
}

function isObservation(value: unknown): value is MinerRunObservation {
  if (!value || typeof value !== 'object') return false;
  const o = value as Partial<MinerRunObservation>;
  return typeof o.id === 'string' && typeof o.at === 'string'
    && Array.isArray(o.sequence) && Array.isArray(o.nodes) && Array.isArray(o.transitions)
    && (o.status === 'ok' || o.status === 'partial' || o.status === 'failed')
    && (o.trigger === 'all' || o.trigger === 'step' || o.trigger === 'selected');
}

export function loadMinerObservations(): MinerRunObservation[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(MINER_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isObservation).slice(-MAX_MINER_OBSERVATIONS);
  } catch {
    return [];
  }
}

export function saveMinerObservations(observations: MinerRunObservation[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const bounded = observations.slice(-MAX_MINER_OBSERVATIONS);
    try {
      localStorage.setItem(MINER_STORAGE_KEY, JSON.stringify(bounded));
    } catch {
      localStorage.setItem(MINER_STORAGE_KEY, JSON.stringify(bounded.slice(-Math.floor(MAX_MINER_OBSERVATIONS / 2))));
    }
  } catch { /* stockage indisponible */ }
}

export function clearStoredMinerObservations(): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(MINER_STORAGE_KEY);
  } catch { /* ignore */ }
}

export function appendMinerObservation(list: MinerRunObservation[], obs: MinerRunObservation): MinerRunObservation[] {
  return [...list, obs].slice(-MAX_MINER_OBSERVATIONS);
}

/* ---------------- mining ---------------- */

interface Counter {
  count: number;
  success: number;
  lastAt: string;
}

export interface MinedTransitionStat extends MinerTransition {
  count: number;
  success: number;
  successRate: number;
  score: number;
  lastAt: string;
}

export interface MinedBrickStat {
  defId: string;
  brickId: string;
  count: number;
  success: number;
  successRate: number;
  score: number;
  lastAt: string;
  params: MinerParams;
}

export interface MinedSequenceStat {
  key: string;
  sequence: string[];
  count: number;
  success: number;
  successRate: number;
  score: number;
  lastAt: string;
}

export interface MinedStats {
  totalRuns: number;
  successfulRuns: number;
  transitions: MinedTransitionStat[];
  bricks: MinedBrickStat[];
  sequences: MinedSequenceStat[];
  paramsByDef: Map<string, MinerParams>;
}

function scoreOf(count: number, success: number): number {
  const rate = count > 0 ? success / count : 0;
  const frequency = Math.min(1, count / 4);
  return 0.65 * rate + 0.35 * frequency;
}

function stableKey(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function bumpCounter<T extends Counter>(map: Map<string, T>, key: string, success: boolean, at: string, make: () => T): void {
  let item = map.get(key);
  if (!item) {
    item = make();
    map.set(key, item);
  }
  item.count += 1;
  if (success) item.success += 1;
  if (at > item.lastAt) item.lastAt = at;
}

export function mineObservations(observations: MinerRunObservation[]): MinedStats {
  const transitionMap = new Map<string, MinerTransition & Counter>();
  const brickMap = new Map<string, { defId: string; brickId: string } & Counter>();
  const sequenceMap = new Map<string, { sequence: string[] } & Counter>();
  const paramAgg = new Map<string, Map<string, { params: MinerParams; count: number; success: number; lastAt: string }>>();
  const brickParamAgg = new Map<string, { params: MinerParams; count: number; success: number; lastAt: string }>();

  let successfulRuns = 0;
  for (const obs of observations) {
    const okRun = obs.status === 'ok';
    if (okRun) successfulRuns += 1;
    const at = obs.at || '';
    const success = okRun ? 1 : 0;

    for (const tr of obs.transitions || []) {
      const key = `${tr.fromDefId}\0${tr.fromPort}\0${tr.toDefId}\0${tr.toPort}`;
      bumpCounter(transitionMap, key, okRun, at, () => ({ ...tr, count: 0, success: 0, lastAt: '' }));
    }

    const seenBricks = new Set<string>();
    for (const node of obs.nodes || []) {
      const sig = stableKey(node.params || {});
      let agg = paramAgg.get(node.defId);
      if (!agg) { agg = new Map(); paramAgg.set(node.defId, agg); }
      let bucket = agg.get(sig);
      if (!bucket) { bucket = { params: node.params || {}, count: 0, success: 0, lastAt: '' }; agg.set(sig, bucket); }
      bucket.count += 1;
      bucket.success += success;
      if (at > bucket.lastAt) bucket.lastAt = at;

      for (const brick of node.bricks || []) {
        const bKey = `${node.defId}\0${brick.brickId}`;
        if (!seenBricks.has(bKey)) {
          seenBricks.add(bKey);
          bumpCounter(brickMap, bKey, okRun, at, () => ({ defId: node.defId, brickId: brick.brickId, count: 0, success: 0, lastAt: '' }));
        }
        const params = brick.params || {};
        const bpKey = `${node.defId}\0${brick.brickId}\0${stableKey(params)}`;
        let bpBucket = brickParamAgg.get(bpKey);
        if (!bpBucket) { bpBucket = { params, count: 0, success: 0, lastAt: '' }; brickParamAgg.set(bpKey, bpBucket); }
        bpBucket.count += 1;
        bpBucket.success += success;
        if (at > bpBucket.lastAt) bpBucket.lastAt = at;
      }
    }

    const seq = obs.sequence || [];
    if (seq.length >= 2) {
      const maxWindow = Math.min(5, seq.length);
      for (let size = 2; size <= maxWindow; size++) {
        for (let start = 0; start + size <= seq.length; start++) {
          const window = seq.slice(start, start + size);
          const key = window.join('>');
          bumpCounter(sequenceMap, key, okRun, at, () => ({ sequence: window, count: 0, success: 0, lastAt: '' }));
        }
      }
    }
  }

  const transitions: MinedTransitionStat[] = Array.from(transitionMap.entries()).map(([key, v]) => {
    const [fromDefId, fromPort, toDefId, toPort] = key.split('\0');
    return {
      fromDefId, fromPort, toDefId, toPort,
      count: v.count, success: v.success,
      successRate: v.count ? v.success / v.count : 0,
      score: scoreOf(v.count, v.success),
      lastAt: v.lastAt,
    };
  }).sort((a, b) => b.score - a.score || b.count - a.count || a.fromDefId.localeCompare(b.fromDefId));

  const paramsByDef = new Map<string, MinerParams>();
  for (const [defId, agg] of paramAgg) {
    const best = Array.from(agg.values()).sort((a, b) => b.count - a.count || b.success - a.success || (a.lastAt < b.lastAt ? 1 : -1))[0];
    if (best) paramsByDef.set(defId, best.params);
  }

  const bricks: MinedBrickStat[] = Array.from(brickMap.values()).map(v => {
    const prefix = `${v.defId}\0${v.brickId}\0`;
    let bestParams: MinerParams = {};
    let bestCount = -1;
    let bestSuccess = -1;
    for (const [key, candidate] of brickParamAgg) {
      if (!key.startsWith(prefix)) continue;
      if (candidate.count > bestCount || (candidate.count === bestCount && candidate.success > bestSuccess)) {
        bestCount = candidate.count;
        bestSuccess = candidate.success;
        bestParams = candidate.params;
      }
    }
    return {
      defId: v.defId,
      brickId: v.brickId,
      count: v.count,
      success: v.success,
      successRate: v.count ? v.success / v.count : 0,
      score: scoreOf(v.count, v.success),
      lastAt: v.lastAt,
      params: bestParams,
    };
  }).sort((a, b) => b.score - a.score || b.count - a.count || a.brickId.localeCompare(b.brickId));

  const sequences: MinedSequenceStat[] = Array.from(sequenceMap.entries()).map(([, v]) => ({
    key: v.sequence.join('>'),
    sequence: v.sequence,
    count: v.count,
    success: v.success,
    successRate: v.count ? v.success / v.count : 0,
    score: scoreOf(v.count, v.success),
    lastAt: v.lastAt,
  })).sort((a, b) => b.score - a.score || b.count - a.count || b.sequence.length - a.sequence.length || a.key.localeCompare(b.key));

  return {
    totalRuns: observations.length,
    successfulRuns,
    transitions,
    bricks,
    sequences,
    paramsByDef,
  };
}

/* ---------------- suggestions ---------------- */

export type MinerSuggestionKind = 'next-node' | 'brick' | 'chain' | 'heuristic';

export interface MinerChainStep {
  defId: string;
  params: MinerParams;
  bricks?: { brickId: string; params: MinerParams }[];
}

export type MinerSuggestionAction =
  | {
    type: 'add-node';
    anchorNodeId: string;
    defId: string;
    fromPort: string;
    toPort: string;
    params: MinerParams;
  }
  | {
    type: 'add-brick';
    nodeId: string;
    brickId: string;
    params: MinerParams;
  }
  | {
    type: 'add-chain';
    anchorNodeId?: string;
    anchorLink?: { fromPort: string; toPort: string };
    steps: MinerChainStep[];
    links: { fromIndex: number; fromPort: string; toIndex: number; toPort: string }[];
  };

export interface MinerSuggestion {
  id: string;
  kind: MinerSuggestionKind;
  title: string;
  description: string;
  reason: string;
  confidence: number;
  score: number;
  action: MinerSuggestionAction;
}

export interface MinerSuggestionInput {
  observations: MinerRunObservation[];
  nodes: WNode[];
  edges: WEdge[];
  selectedId?: string | null;
}

export interface MinerEngineResult {
  suggestions: MinerSuggestion[];
  totalRuns: number;
  successfulRuns: number;
  patterns: { transitions: number; bricks: number; sequences: number };
}

const ENTITY_TYPES = new Set(['CadEntity', 'CadEntityCollection', 'SelectionSet']);

function typesCompatible(outType: PortDef['type'], inType: PortDef['type']): boolean {
  if (outType === inType) return true;
  if (outType === 'Any' || inType === 'Any') return true;
  if (ENTITY_TYPES.has(outType) && ENTITY_TYPES.has(inType)) return true;
  if (outType === 'List' && inType === 'List') return true;
  return false;
}

function findDef(defId: string): NodeDef | undefined {
  return NODE_CATALOG.find(n => n.id === defId);
}

function resolvePorts(
  fromDef: NodeDef,
  toDef: NodeDef,
  preferredFrom?: string,
  preferredTo?: string,
): { fromPort: string; toPort: string } | null {
  if (preferredFrom && preferredTo) {
    const outPort = fromDef.outs.find(p => p.name === preferredFrom);
    const inPort = toDef.ins.find(p => p.name === preferredTo);
    if (outPort && inPort) return { fromPort: outPort.name, toPort: inPort.name };
  }
  for (const outPort of fromDef.outs) {
    for (const inPort of toDef.ins) {
      if (typesCompatible(outPort.type, inPort.type)) {
        return { fromPort: outPort.name, toPort: inPort.name };
      }
    }
  }
  return null;
}

function paramHint(def: NodeDef, params: MinerParams): string {
  const hints: string[] = [];
  for (const p of def.params || []) {
    const value = params[p.key];
    if (value !== undefined && String(value) !== String(p.def)) hints.push(`${p.key}=${value}`);
  }
  for (const [key, value] of Object.entries(params)) {
    if (key.startsWith('in:') && value !== undefined && hints.length < 2) hints.push(`${key.slice(3)}=${value}`);
  }
  return hints.slice(0, 2).join(' · ');
}

function percent(rate: number): number {
  return Math.round(Math.max(0, Math.min(1, rate)) * 100);
}

function findTransition(
  stats: MinedStats,
  fromDefId: string,
  toDefId: string,
): MinedTransitionStat | undefined {
  return stats.transitions.find(t => t.fromDefId === fromDefId && t.toDefId === toDefId);
}

function buildChainAction(
  defIds: string[],
  stats: MinedStats,
  anchor?: WNode,
): MinerSuggestionAction | null {
  if (!defIds.length) return null;
  const defs: NodeDef[] = [];
  for (const defId of defIds) {
    const def = findDef(defId);
    if (!def) return null;
    defs.push(def);
  }
  let anchorLink: { fromPort: string; toPort: string } | undefined;
  if (anchor) {
    const anchorDef = findDef(anchor.defId);
    if (!anchorDef) return null;
    const tr = findTransition(stats, anchor.defId, defIds[0]);
    const ports = resolvePorts(anchorDef, defs[0], tr?.fromPort, tr?.toPort);
    if (!ports) return null;
    anchorLink = ports;
  }
  const links: { fromIndex: number; fromPort: string; toIndex: number; toPort: string }[] = [];
  for (let i = 0; i < defs.length - 1; i++) {
    const tr = findTransition(stats, defIds[i], defIds[i + 1]);
    const ports = resolvePorts(defs[i], defs[i + 1], tr?.fromPort, tr?.toPort);
    if (!ports) return null;
    links.push({ fromIndex: i, fromPort: ports.fromPort, toIndex: i + 1, toPort: ports.toPort });
  }
  return {
    type: 'add-chain',
    anchorNodeId: anchor?.id,
    anchorLink,
    steps: defIds.map(defId => ({ defId, params: { ...(stats.paramsByDef.get(defId) || {}) } })),
    links,
  };
}

function traceExistingChain(nodes: WNode[], edges: WEdge[], anchor: WNode, defIds: string[]): { prefixLen: number; lastNode: WNode } {
  const byId = new Map(nodes.map(n => [n.id, n]));
  let current = anchor;
  let prefixLen = 0;
  for (const defId of defIds) {
    const edge = edges.find(e => e.from === current.id && byId.get(e.to)?.defId === defId);
    if (!edge) break;
    const next = byId.get(edge.to);
    if (!next) break;
    current = next;
    prefixLen += 1;
  }
  return { prefixLen, lastNode: current };
}

const HEURISTIC_TARGETS: Record<string, string[]> = {
  selection: ['mod.changeLayer', 'qa.audit', 'xl.export'],
  modification: ['qa.audit', 'xl.export'],
  creation: ['qa.audit', 'xl.export'],
  qaqc: ['xl.export'],
  pipeline: ['qa.audit', 'xl.export'],
  file: ['xl.export'],
};

export function buildMinerSuggestions(input: MinerSuggestionInput): MinerEngineResult {
  const stats = mineObservations(input.observations);
  const nodes = input.nodes;
  const edges = input.edges;
  const byId = new Map(nodes.map(n => [n.id, n]));
  const selected = input.selectedId ? nodes.find(n => n.id === input.selectedId) || null : null;
  const leaves = nodes.filter(n => !edges.some(e => e.from === n.id))
    .sort((a, b) => a.x - b.x || a.y - b.y)
    .slice(0, 3);
  const anchors = selected ? [selected] : leaves;
  const suggestions: MinerSuggestion[] = [];
  const seenNext = new Set<string>();

  // 1) Enchaînements appris après le nœud sélectionné (ou après les feuilles du graphe)
  for (const anchor of anchors) {
    const anchorDef = findDef(anchor.defId);
    if (!anchorDef) continue;
    const candidates = stats.transitions.filter(t => t.fromDefId === anchor.defId);
    let count = 0;
    for (const tr of candidates) {
      if (count >= (selected ? 4 : 2)) break;
      const targetDef = findDef(tr.toDefId);
      if (!targetDef) continue;
      const ports = resolvePorts(anchorDef, targetDef, tr.fromPort, tr.toPort);
      if (!ports) continue;
      const alreadyConnected = edges.some(e => e.from === anchor.id && byId.get(e.to)?.defId === tr.toDefId);
      if (alreadyConnected) continue;
      const id = `next_${anchor.id}_${tr.toDefId}_${ports.toPort}`;
      if (seenNext.has(id)) continue;
      seenNext.add(id);
      const params = { ...(stats.paramsByDef.get(tr.toDefId) || {}) };
      const hint = paramHint(targetDef, params);
      suggestions.push({
        id,
        kind: 'next-node',
        title: `Ajouter ${targetDef.name} après ${anchorDef.code}`,
        description: `${anchorDef.code} → ${targetDef.code}${hint ? ` (${hint})` : ''}`,
        reason: `Observé ${tr.count} fois dans vos exécutions · ${percent(tr.successRate)}% de réussite`,
        confidence: percent(tr.score),
        score: tr.score,
        action: {
          type: 'add-node',
          anchorNodeId: anchor.id,
          defId: tr.toDefId,
          fromPort: ports.fromPort,
          toPort: ports.toPort,
          params,
        },
      });
      count += 1;
    }
  }

  // 2) Briques récurrentes sur le nœud sélectionné
  if (selected) {
    const attached = new Set((selected.bricks || []).map(b => b.brickId));
    let count = 0;
    for (const br of stats.bricks) {
      if (count >= 3) break;
      if (br.defId !== selected.defId || attached.has(br.brickId)) continue;
      const def = brickDef(br.brickId);
      if (!def) continue;
      suggestions.push({
        id: `brick_${selected.id}_${br.brickId}`,
        kind: 'brick',
        title: `Attacher [${def.key}] ${def.name}`,
        description: `Brique utilisée avec ${findDef(selected.defId)?.code || selected.defId}`,
        reason: `Observée ${br.count} fois · ${percent(br.successRate)}% de réussite`,
        confidence: percent(br.score),
        score: br.score,
        action: {
          type: 'add-brick',
          nodeId: selected.id,
          brickId: br.brickId,
          params: { ...br.params },
        },
      });
      count += 1;
    }
  }

  // 3) Chaînes apprises : après le nœud sélectionné, ou comme workflow complet si le canvas est vide
  const chainCandidates = stats.sequences.filter(s => s.sequence.length >= 2);
  if (selected) {
    let count = 0;
    for (const seq of chainCandidates) {
      if (count >= 2) break;
      if (seq.sequence.length < 3 || seq.sequence[0] !== selected.defId) continue;
      const tail = seq.sequence.slice(1);
      const traced = traceExistingChain(nodes, edges, selected, tail);
      if (traced.prefixLen >= tail.length) continue;
      const remaining = tail.slice(traced.prefixLen);
      if (remaining.length < 2) continue;
      const chainAnchor = traced.prefixLen > 0 ? traced.lastNode : selected;
      const action = buildChainAction(remaining, stats, chainAnchor);
      if (!action) continue;
      const names = remaining.map(id => findDef(id)?.name || id);
      const anchorDef = findDef(chainAnchor.defId);
      suggestions.push({
        id: `chain_${chainAnchor.id}_${seq.key}`,
        kind: 'chain',
        title: `Enchaînement appris : + ${names.join(' → ')}`,
        description: `${anchorDef?.code || chainAnchor.defId} → ${remaining.map(id => findDef(id)?.code || id).join(' → ')}`,
        reason: `Séquence observée ${seq.count} fois · ${percent(seq.successRate)}% de réussite`,
        confidence: percent(seq.score),
        score: seq.score,
        action,
      });
      count += 1;
    }
  } else if (!nodes.length) {
    const seenSeq = new Set<string>();
    let count = 0;
    for (const seq of chainCandidates) {
      if (count >= 2) break;
      if (seenSeq.has(seq.key)) continue;
      const action = buildChainAction(seq.sequence, stats);
      if (!action) continue;
      seenSeq.add(seq.key);
      const names = seq.sequence.map(id => findDef(id)?.name || id);
      suggestions.push({
        id: `chain_empty_${seq.key}`,
        kind: 'chain',
        title: `Workflow appris : ${names.slice(0, 3).join(' → ')}${names.length > 3 ? '…' : ''}`,
        description: seq.sequence.map(id => findDef(id)?.code || id).join(' → '),
        reason: `Séquence récurrente (${seq.count} exécution(s), ${percent(seq.successRate)}% de réussite)`,
        confidence: percent(seq.score),
        score: seq.score,
        action,
      });
      count += 1;
    }
  }

  // 4) Heuristiques de départ (toujours disponibles, classées après l'apprentissage)
  if (!nodes.length) {
    const starterDefs = ['doc.active', 'sel.byLayer', 'mod.changeLayer', 'qa.audit'];
    const starterAction = buildChainAction(starterDefs, { ...stats, paramsByDef: new Map([
      ['sel.byLayer', { layer: 'STRUCTURE' }],
      ['mod.changeLayer', { layer: 'ARCHI' }],
    ]) });
    if (starterAction) {
      suggestions.push({
        id: 'heur_starter_chain',
        kind: 'heuristic',
        title: 'Workflow de départ conseillé',
        description: 'Document.Active → Selection.ByLayer → Entity.ChangeLayer → QAQC.AuditDrawing',
        reason: 'Modèle intégré — idéal pour commencer sans historique d’exécution',
        confidence: 35,
        score: 0.35,
        action: starterAction,
      });
    }
  } else {
    let heuristicCount = 0;
    for (const anchor of anchors) {
      if (heuristicCount >= 3) break;
      const anchorDef = findDef(anchor.defId);
      if (!anchorDef) continue;
      const targets = HEURISTIC_TARGETS[anchorDef.cat] || [];
      for (const targetDefId of targets) {
        if (heuristicCount >= 3) break;
        const targetDef = findDef(targetDefId);
        if (!targetDef) continue;
        const ports = resolvePorts(anchorDef, targetDef);
        if (!ports) continue;
        if (edges.some(e => e.from === anchor.id && byId.get(e.to)?.defId === targetDefId)) continue;
        const duplicate = suggestions.some(s => s.action.type === 'add-node'
          && s.action.anchorNodeId === anchor.id && s.action.defId === targetDefId);
        if (duplicate) continue;
        suggestions.push({
          id: `heur_${anchor.id}_${targetDefId}`,
          kind: 'heuristic',
          title: `Ajouter ${targetDef.name} après ${anchorDef.code}`,
          description: `${anchorDef.code} → ${targetDef.code}`,
          reason: 'Suggestion intégrée selon le type du nœud — aucune donnée apprise requise',
          confidence: 32,
          score: 0.32,
          action: {
            type: 'add-node',
            anchorNodeId: anchor.id,
            defId: targetDefId,
            fromPort: ports.fromPort,
            toPort: ports.toPort,
            params: {},
          },
        });
        heuristicCount += 1;
      }
    }
  }

  suggestions.sort((a, b) => b.score - a.score || b.confidence - a.confidence);
  const deduped: MinerSuggestion[] = [];
  const seenIds = new Set<string>();
  for (const s of suggestions) {
    if (seenIds.has(s.id)) continue;
    seenIds.add(s.id);
    deduped.push(s);
  }

  return {
    suggestions: deduped.slice(0, 8),
    totalRuns: stats.totalRuns,
    successfulRuns: stats.successfulRuns,
    patterns: {
      transitions: stats.transitions.length,
      bricks: stats.bricks.length,
      sequences: stats.sequences.length,
    },
  };
}
