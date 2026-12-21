import {
  type CadEnt, type LayerRow, fmtVal, nodeDef,
} from '../catalog';
import {
  type ExecCtx, type WEdge, type WNode, asEnts, executeNodeAsync, topoSort,
} from '../engine';
import type { LiveBlockRow } from '../bridge/bridgeClient';
import { resolveNodeParams, type WorkflowVariable } from './workflowVariables';
import type { SubWorkflowDef } from './subWorkflows';

export type TwinSource = 'live' | 'demo';

export interface TwinPoint {
  x: number;
  y: number;
  z: number;
}

export interface TwinDocument {
  name: string;
  path: string;
  identity: string;
  units: string;
  layout: string;
  isLive?: boolean;
  extentsMin?: TwinPoint;
  extentsMax?: TwinPoint;
}

export interface TwinSnapshot {
  capturedAt: string;
  source: TwinSource;
  document: TwinDocument;
  entities: CadEnt[];
  layers: LayerRow[];
  blocks: LiveBlockRow[];
  fingerprint: string;
}

export interface TwinModifiedEntity {
  handle: string;
  before: CadEnt;
  after: CadEnt;
  fields: string[];
}

export interface TwinChangeSet {
  added: CadEnt[];
  removed: CadEnt[];
  modified: TwinModifiedEntity[];
  unchanged: number;
  totalBefore: number;
  totalAfter: number;
}

export type TwinConflictSeverity = 'error' | 'warning' | 'info';

export interface TwinConflict {
  id: string;
  severity: TwinConflictSeverity;
  code: string;
  title: string;
  detail: string;
  nodeId?: string;
  nodeCode?: string;
  handles?: string[];
  weight: number;
}

export type TwinStepStatus = 'ok' | 'warning' | 'error' | 'skipped';

export interface TwinNodeStep {
  nodeId: string;
  defId: string;
  code: string;
  name: string;
  status: TwinStepStatus;
  ms: number;
  summary: string;
  error?: string;
  inputCount?: number;
  outputCount?: number;
}

export type TwinRiskLevel = 'faible' | 'moyen' | 'élevé' | 'critique';

export interface TwinPreflightReport {
  ok: boolean;
  snapshotFingerprint: string;
  source: TwinSource;
  capturedAt: string;
  simulatedAt: string;
  durationMs: number;
  document: TwinDocument;
  changes: TwinChangeSet;
  conflicts: TwinConflict[];
  steps: TwinNodeStep[];
  riskScore: number;
  riskLevel: TwinRiskLevel;
  finalEntities: CadEnt[];
  finalLayers: LayerRow[];
  counts: {
    errors: number;
    warnings: number;
    infos: number;
    stepsOk: number;
    stepsWarning: number;
    stepsError: number;
    stepsSkipped: number;
  };
}

export interface CaptureTwinInput {
  entities: CadEnt[];
  layers: LayerRow[];
  blocks?: LiveBlockRow[];
  document?: Partial<TwinDocument>;
  source?: TwinSource;
}

export interface SimulateTwinInput {
  nodes: WNode[];
  edges: WEdge[];
  snapshot: TwinSnapshot;
  subWorkflows?: SubWorkflowDef[];
  workflowVars?: WorkflowVariable[];
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj).sort().filter(k => obj[k] !== undefined).map(k => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

function hash32(text: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function fingerprintTwinData(data: Pick<TwinSnapshot, 'entities' | 'layers' | 'blocks' | 'document'>): string {
  const canonical = stableStringify({
    document: data.document,
    entities: data.entities,
    layers: data.layers,
    blocks: data.blocks,
  });
  const a = hash32(canonical, 0x811c9dc5).toString(16).padStart(8, '0');
  const b = hash32(canonical, 0x9e3779b9).toString(16).padStart(8, '0');
  return `${a}${b}`.toUpperCase();
}

export function captureDigitalTwin(input: CaptureTwinInput): TwinSnapshot {
  const entities = clone(input.entities || []);
  const layers = clone(input.layers || []);
  const blocks = clone(input.blocks || []);
  const docIn = input.document || {};
  const document: TwinDocument = {
    name: String(docIn.name || 'Document sans nom'),
    path: String(docIn.path || ''),
    identity: String(docIn.identity || ''),
    units: String(docIn.units || '—'),
    layout: String(docIn.layout || 'Model'),
    isLive: Boolean(docIn.isLive),
    extentsMin: docIn.extentsMin ? { ...docIn.extentsMin } : undefined,
    extentsMax: docIn.extentsMax ? { ...docIn.extentsMax } : undefined,
  };
  const source: TwinSource = input.source || (document.isLive ? 'live' : 'demo');
  return {
    capturedAt: new Date().toISOString(),
    source,
    document,
    entities,
    layers,
    blocks,
    fingerprint: fingerprintTwinData({ entities, layers, blocks, document }),
  };
}

function extractInputEntities(inputs: Record<string, unknown>): CadEnt[] {
  for (const value of Object.values(inputs || {})) {
    if (!value || typeof value !== 'object') continue;
    const obj = value as Record<string, unknown>;
    if (Array.isArray(obj.entities) || 'handle' in obj) return asEnts(value);
    if (Array.isArray(value) && value.length && typeof value[0] === 'object' && value[0] && 'handle' in (value[0] as object)) return asEnts(value);
  }
  return [];
}

function countSelected(outputs: Record<string, unknown>): number {
  for (const value of Object.values(outputs || {})) {
    if (!value || typeof value !== 'object') continue;
    const obj = value as Record<string, unknown>;
    if (Array.isArray(obj.entities)) return obj.entities.length;
    if (Array.isArray(value)) {
      if (!value.length) return 0;
      if (typeof value[0] === 'object' && value[0] && 'handle' in (value[0] as object)) return value.length;
    }
  }
  return 0;
}

const ENTITY_FIELDS: (keyof CadEnt)[] = [
  'type', 'layer', 'block', 'text', 'mark', 'x', 'y', 'z', 'length', 'area', 'rot', 'color', 'lt', 'hText',
];

function normField(value: unknown): unknown {
  if (typeof value === 'number') return Math.round(value * 1e6) / 1e6;
  return value ?? null;
}

function changedFields(before: CadEnt, after: CadEnt): (keyof CadEnt)[] {
  const out: (keyof CadEnt)[] = [];
  for (const f of ENTITY_FIELDS) {
    if (normField(before[f]) !== normField(after[f])) out.push(f);
  }
  return out;
}

function computeChanges(before: CadEnt[], after: CadEnt[]): TwinChangeSet {
  const beforeByHandle = new Map(before.map(e => [e.handle, e]));
  const afterByHandle = new Map(after.map(e => [e.handle, e]));
  const added = after.filter(e => !beforeByHandle.has(e.handle));
  const removed = before.filter(e => !afterByHandle.has(e.handle));
  const modified: TwinModifiedEntity[] = [];
  let unchanged = 0;
  for (const e of after) {
    const prev = beforeByHandle.get(e.handle);
    if (!prev) continue;
    const fields = changedFields(prev, e);
    if (fields.length) modified.push({ handle: e.handle, before: prev, after: e, fields });
    else unchanged++;
  }
  return { added, removed, modified, unchanged, totalBefore: before.length, totalAfter: after.length };
}

function resolveExtents(snapshot: TwinSnapshot): { min: TwinPoint; max: TwinPoint } | null {
  if (snapshot.document.extentsMin && snapshot.document.extentsMax) {
    return { min: snapshot.document.extentsMin, max: snapshot.document.extentsMax };
  }
  if (!snapshot.entities.length) return null;
  const xs = snapshot.entities.map(e => e.x);
  const ys = snapshot.entities.map(e => e.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const margin = Math.max(10, Math.max(maxX - minX, maxY - minY) * 0.1);
  return { min: { x: minX - margin, y: minY - margin, z: 0 }, max: { x: maxX + margin, y: maxY + margin, z: Number.POSITIVE_INFINITY } };
}

function riskLevel(score: number): TwinRiskLevel {
  if (score >= 75) return 'critique';
  if (score >= 50) return 'élevé';
  if (score >= 25) return 'moyen';
  return 'faible';
}

function summarizeOutputs(outputs: Record<string, unknown>): string {
  const first = Object.entries(outputs || {})[0];
  if (!first) return 'Aucune sortie';
  return `${first[0]} = ${fmtVal(first[1])}`;
}

function mergeEntities(work: CadEnt[], incoming: CadEnt[]): void {
  for (const e of incoming) {
    const idx = work.findIndex(x => x.handle === e.handle);
    if (idx >= 0) work[idx] = e;
    else work.push(e);
  }
}

function layerTargets(node: WNode): string[] {
  const out = new Set<string>();
  const params = node.params || {};
  for (const key of ['layer', 'in:layer']) {
    const val = params[key];
    if (typeof val === 'string' && val.trim()) out.add(val.trim());
  }
  for (const brick of node.bricks || []) {
    if (!brick.enabled) continue;
    const val = (brick.params || {}).layer;
    if (typeof val === 'string' && val.trim()) out.add(val.trim());
  }
  return Array.from(out);
}

function isLayerTargetNode(defId: string): boolean {
  return defId.startsWith('create.') || defId === 'mod.changeLayer';
}

export async function simulateWorkflowOnTwin(input: SimulateTwinInput): Promise<TwinPreflightReport> {
  const startedAt = performance.now();
  const snapshot = input.snapshot;
  const initialEntities = clone(snapshot.entities);
  const work = {
    entities: clone(snapshot.entities),
    layers: clone(snapshot.layers),
    blocks: clone(snapshot.blocks),
  };
  const conflicts: TwinConflict[] = [];
  const steps: TwinNodeStep[] = [];
  let conflictSeq = 0;
  const addConflict = (
    severity: TwinConflictSeverity,
    code: string,
    title: string,
    detail: string,
    weight: number,
    extra: Partial<Pick<TwinConflict, 'nodeId' | 'nodeCode' | 'handles'>> = {},
  ) => {
    conflicts.push({ id: `twin_c${++conflictSeq}`, severity, code, title, detail, weight, ...extra });
  };

  if (snapshot.source === 'demo') {
    addConflict(
      'warning',
      'TWIN-DEMO',
      'Jumeau sur données de démonstration',
      'Le pré-vol simule le plan de démonstration, pas un DWG réel synchronisé. Synchronisez le Bridge puis relancez l’analyse.',
      5,
    );
  }

  const order = topoSort(input.nodes, input.edges);
  if (!order) {
    addConflict(
      'error',
      'TWIN-CYCLE',
      'Cycle dans le workflow',
      'Le graphe contient une boucle : aucune simulation prédictive fiable n’est possible.',
      70,
    );
    steps.push({
      nodeId: input.nodes[0]?.id || 'cycle',
      defId: 'dag.cycle',
      code: 'DAG.Cycle',
      name: 'Graphe global',
      status: 'error',
      ms: Math.round(performance.now() - startedAt),
      summary: 'Simulation impossible (cycle)',
      error: 'Cycle détecté',
    });
  }

  const byId = new Map<string, WNode>();
  for (const n of input.nodes) {
    byId.set(n.id, {
      ...n,
      params: { ...(n.params || {}) },
      outputs: {},
      inputs: {},
      state: 'idle',
      error: undefined,
      brickTraces: undefined,
    });
  }

  const vars = input.workflowVars || [];

  if (order) {
    for (const id of order) {
      const cur = byId.get(id);
      if (!cur) continue;
      const def = nodeDef(cur.defId);
      const nodeStart = performance.now();
      const resolved = resolveNodeParams(cur.params, vars);

      if (resolved.missing.length) {
        addConflict(
          'warning',
          'TWIN-VAR',
          'Variable introuvable',
          `Variable(s) non résolue(s) : ${resolved.missing.map(m => `\${${m}}`).join(', ')}. La valeur brute est utilisée en pré-vol.`,
          12,
          { nodeId: id, nodeCode: def.code },
        );
      }

      const runNode: WNode = { ...cur, params: resolved.params };
      if (def.id === 'pipe.confirm' && cur.params.autoApproveDryRun === false) {
        addConflict(
          'warning',
          'TWIN-CONFIRM',
          'Confirmation utilisateur requise',
          'Ce nœud demandera une validation en exécution réelle. Le pré-vol suppose qu’elle sera acceptée.',
          6,
          { nodeId: id, nodeCode: def.code },
        );
      }
      if (def.id === 'cs.bridgeVerify') {
        addConflict(
          'info',
          'TWIN-BRIDGE',
          'Sonde Bridge non exécutée',
          'Le jumeau numérique reste hors-ligne : la vérification HTTP réelle du Bridge n’est pas lancée ici.',
          0,
          { nodeId: id, nodeCode: def.code },
        );
      }

      for (const target of isLayerTargetNode(def.id) ? layerTargets(runNode) : []) {
        if (target.includes('*') || target.includes('?')) continue;
        if (!work.layers.some(l => l.name === target)) {
          addConflict(
            'error',
            'TWIN-LAYER-MISSING',
            `Calque cible inexistant : ${target}`,
            `Le nœud ${def.code} cible un calque absent du jumeau. L’écriture réelle échouerait ou créerait un calque implicite.`,
            25,
            { nodeId: id, nodeCode: def.code, handles: [] },
          );
        }
      }

      const ctx: ExecCtx = {
        entities: work.entities,
        layers: work.layers,
        blocks: work.blocks,
        simulation: true,
        confirmDestructive: true,
        subWorkflows: input.subWorkflows,
      };

      try {
        const res = await executeNodeAsync(runNode, input.edges, byId, ctx);
        const ms = Math.max(0.1, Math.round((performance.now() - nodeStart) * 10) / 10);
        const outs = res.outputs || {};
        const inputEnts = extractInputEntities(res.inputs || {});
        const outputCount = countSelected(outs);
        let stepWarning = false;

        byId.set(id, {
          ...runNode,
          outputs: outs,
          inputs: res.inputs,
          brickTraces: res.brickTraces,
          state: res.hasWarning ? 'warning' : 'success',
          error: undefined,
          ms,
        });

        if (def.id === 'mod.erase') {
          const eraseCount = inputEnts.length;
          if (eraseCount > 0) {
            addConflict(
              'warning',
              'TWIN-DESTRUCTIVE',
              'Opération destructive prédite',
              `Suppression de ${eraseCount} entité(s) par ${def.code}. Vérifiez la sélection amont avant d’exécuter en écriture.`,
              8 + Math.min(22, eraseCount * 2),
              { nodeId: id, nodeCode: def.code, handles: inputEnts.map(e => e.handle).slice(0, 200) },
            );
          }
          const eraseHandles = new Set(inputEnts.map(e => e.handle));
          work.entities = work.entities.filter(e => !eraseHandles.has(e.handle));
        } else if (def.id === 'mod.mirror') {
          const eraseBrick = (runNode.bricks || []).find(b => b.enabled && b.brickId === 'mod.eraseSource' && b.params?.eraseSource);
          if (eraseBrick && inputEnts.length) {
            addConflict(
              'warning',
              'TWIN-DESTRUCTIVE',
              'Miroir avec effacement des sources',
              `${inputEnts.length} entité(s) source seront écrasées par le miroir.`,
              8 + Math.min(22, inputEnts.length * 2),
              { nodeId: id, nodeCode: def.code, handles: inputEnts.map(e => e.handle).slice(0, 200) },
            );
          }
        }

        if ((def.cat === 'selection' || def.id === 'cs.nativeSelection') && outputCount === 0) {
          addConflict(
            'warning',
            'TWIN-EMPTY-SELECTION',
            'Sélection vide',
            `Le nœud ${def.code} ne sélectionne aucune entité dans le jumeau.`,
            8,
            { nodeId: id, nodeCode: def.code, handles: [] },
          );
        }

        if (def.id.startsWith('mod.') && inputEnts.length === 0) {
          addConflict(
            'warning',
            'TWIN-EMPTY-INPUT',
            'Aucune entité en entrée',
            `Le nœud ${def.code} reçoit 0 entité : la modification prédite sera sans effet.`,
            8,
            { nodeId: id, nodeCode: def.code, handles: [] },
          );
        }

        const rolledBack = outs.rolledBack === true || outs.ok === false;
        if (!rolledBack) {
          if (outs.entity && typeof outs.entity === 'object' && 'handle' in (outs.entity as object)) {
            mergeEntities(work.entities, [outs.entity as CadEnt]);
          }
          if (outs.entities) {
            mergeEntities(work.entities, asEnts(outs.entities));
          }
          const createdLayer = outs.layer as unknown as LayerRow | undefined;
          if (createdLayer && typeof createdLayer === 'object' && createdLayer.name && !work.layers.some(l => l.name === createdLayer.name)) {
            work.layers.push({ ...createdLayer });
          }
        }

        if (res.hasWarning) {
          stepWarning = true;
          const warnTrace = (res.brickTraces || []).find(t => t.status === 'warn' || t.status === 'error');
          addConflict(
            'warning',
            'TWIN-NODE-WARNING',
            'Avertissement du nœud',
            warnTrace ? `${warnTrace.name} : ${warnTrace.summary}` : `Le nœud ${def.code} remonte un avertissement.`,
            warnTrace?.status === 'error' ? 25 : 12,
            { nodeId: id, nodeCode: def.code },
          );
        }

        steps.push({
          nodeId: id,
          defId: def.id,
          code: def.code,
          name: def.name,
          status: stepWarning ? 'warning' : 'ok',
          ms,
          summary: summarizeOutputs(outs),
          inputCount: inputEnts.length || undefined,
          outputCount: outputCount || undefined,
        });
      } catch (err) {
        const ms = Math.max(0.1, Math.round((performance.now() - nodeStart) * 10) / 10);
        const msg = err instanceof Error ? err.message : 'Erreur inconnue';
        byId.set(id, { ...runNode, outputs: {}, inputs: {}, state: 'error', error: msg, ms });
        addConflict(
          'error',
          'TWIN-NODE-ERROR',
          'Échec prédit du nœud',
          `${def.code} échouerait : ${msg}`,
          35,
          { nodeId: id, nodeCode: def.code },
        );
        steps.push({
          nodeId: id,
          defId: def.id,
          code: def.code,
          name: def.name,
          status: 'error',
          ms,
          summary: msg,
          error: msg,
        });
      }
    }
  }

  const changes = computeChanges(initialEntities, work.entities);

  // Collisions de handles dans le résultat prédit
  const handleCounts = new Map<string, number>();
  for (const e of work.entities) handleCounts.set(e.handle, (handleCounts.get(e.handle) || 0) + 1);
  const duplicates = Array.from(handleCounts.entries()).filter(([, n]) => n > 1).map(([h]) => h);
  if (duplicates.length) {
    addConflict(
      'error',
      'TWIN-HANDLE-COLLISION',
      'Collision de handles prédite',
      `${duplicates.length} handle(s) apparaissent plusieurs fois après simulation : l’identité des entités deviendrait ambiguë.`,
      30,
      { handles: duplicates.slice(0, 200) },
    );
  }

  // Conflits de calques / limites sur les entités touchées
  const touchedHandles = new Set<string>([
    ...changes.added.map(e => e.handle),
    ...changes.modified.map(m => m.handle),
  ]);
  const missingLayer = new Map<string, string[]>();
  const lockedLayer = new Map<string, string[]>();
  const frozenLayer = new Map<string, string[]>();
  const offLayer = new Map<string, string[]>();
  const outOfBounds: string[] = [];
  const extents = resolveExtents(snapshot);
  for (const e of work.entities) {
    if (!touchedHandles.has(e.handle)) continue;
    const layer = work.layers.find(l => l.name === e.layer);
    if (!layer) {
      const arr = missingLayer.get(e.layer) || []; arr.push(e.handle); missingLayer.set(e.layer, arr);
    } else {
      if (layer.locked) { const arr = lockedLayer.get(layer.name) || []; arr.push(e.handle); lockedLayer.set(layer.name, arr); }
      if (layer.frozen) { const arr = frozenLayer.get(layer.name) || []; arr.push(e.handle); frozenLayer.set(layer.name, arr); }
      if (!layer.on) { const arr = offLayer.get(layer.name) || []; arr.push(e.handle); offLayer.set(layer.name, arr); }
    }
    if (extents && (e.x < extents.min.x || e.x > extents.max.x || e.y < extents.min.y || e.y > extents.max.y)) {
      outOfBounds.push(e.handle);
    }
  }
  for (const [name, handles] of missingLayer) {
    addConflict(
      'error',
      'TWIN-LAYER-MISSING',
      `Entités sur calque inexistant : ${name}`,
      `${handles.length} entité(s) modifiée(s) ou créée(s) référencent un calque absent du jumeau.`,
      25,
      { handles: handles.slice(0, 200) },
    );
  }
  for (const [name, handles] of lockedLayer) {
    addConflict(
      'warning',
      'TWIN-LAYER-LOCKED',
      `Calque verrouillé : ${name}`,
      `${handles.length} entité(s) seraient modifiées sur un calque verrouillé.`,
      18,
      { handles: handles.slice(0, 200) },
    );
  }
  for (const [name, handles] of frozenLayer) {
    addConflict(
      'warning',
      'TWIN-LAYER-FROZEN',
      `Calque gelé : ${name}`,
      `${handles.length} entité(s) seraient modifiées sur un calque gelé.`,
      14,
      { handles: handles.slice(0, 200) },
    );
  }
  for (const [name, handles] of offLayer) {
    addConflict(
      'warning',
      'TWIN-LAYER-OFF',
      `Calque éteint : ${name}`,
      `${handles.length} entité(s) seraient modifiées sur un calque désactivé.`,
      10,
      { handles: handles.slice(0, 200) },
    );
  }
  if (outOfBounds.length) {
    addConflict(
      'warning',
      'TWIN-OUT-OF-BOUNDS',
      'Entités hors limites du dessin',
      `${outOfBounds.length} entité(s) modifiée(s) ou créée(s) sortent des limites prédites du plan.`,
      12,
      { handles: outOfBounds.slice(0, 200) },
    );
  }

  const riskScore = Math.min(100, conflicts.reduce((sum, c) => sum + c.weight, 0));
  const counts = {
    errors: conflicts.filter(c => c.severity === 'error').length,
    warnings: conflicts.filter(c => c.severity === 'warning').length,
    infos: conflicts.filter(c => c.severity === 'info').length,
    stepsOk: steps.filter(s => s.status === 'ok').length,
    stepsWarning: steps.filter(s => s.status === 'warning').length,
    stepsError: steps.filter(s => s.status === 'error').length,
    stepsSkipped: steps.filter(s => s.status === 'skipped').length,
  };
  const durationMs = Math.max(0.1, Math.round((performance.now() - startedAt) * 10) / 10);
  return {
    ok: counts.errors === 0,
    snapshotFingerprint: snapshot.fingerprint,
    source: snapshot.source,
    capturedAt: snapshot.capturedAt,
    simulatedAt: new Date().toISOString(),
    durationMs,
    document: clone(snapshot.document),
    changes,
    conflicts,
    steps,
    riskScore,
    riskLevel: riskLevel(riskScore),
    finalEntities: clone(work.entities),
    finalLayers: clone(work.layers),
    counts,
  };
}
