/**
 * Gestionnaire de sauvegarde locale & d'export/import JSON de projets complets (.kjlproject.json).
 * Regroupe dans un même bundle :
 *   - Workflow actif (nœuds, briques, paramètres, points d'arrêt, connexions)
 *   - Profils & tolérances QA/QC personnalisés
 *   - Presets Batch Rename de blocs
 *   - Règles apprises de l'assistant NLP
 *   - Préférences Batch Multi-DWG et configuration Bridge non-sensible (sans aucun jeton secret)
 */
import { NODE_CATALOG } from '../catalog';
import { brickDef, type NodeBrick } from '../bricks';
import type { WEdge, WNode } from '../engine';
import type { BridgeSettings } from '../bridge/acadMatrix';
import type { BlockRenamePreset } from './blockRenameEngine';
import {
  DEFAULT_BATCH_JOB_CONFIG,
  type BatchJobConfig,
} from './batchWorkflow';
import {
  BUILTIN_QA_PROFILES,
  type QaProfile,
  sanitizeQaProfile,
} from './qaEngine';
import { sanitizeBusinessRules, type BusinessRule } from './businessRules';
import type { LearnedRule } from '../nlp/nlpEngine';

export const PROJECT_SCHEMA = 'kjl-project-v1';
const SNAPSHOTS_KEY = 'kjl-project-snapshots-v1';
const MAX_SNAPSHOTS = 15;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface SerializedWorkflowNode {
  id: string;
  def: string;
  x: number;
  y: number;
  breakpoint?: boolean;
  params: Record<string, string | number | boolean>;
  bricks: NodeBrick[];
}

export interface ProjectBridgePrefs {
  activeAcadYear: number;
  port: number;
  flaskPort: number;
  bundleName: string;
  appId: string;
  commandGroup: string;
  commandPrefix: string;
  runMode: 'simulation' | 'live';
  viaFlask: boolean;
}

export interface KjlProjectBundle {
  schema: typeof PROJECT_SCHEMA;
  appVersion: string;
  exportedAt: string;
  projectName: string;
  workflow: {
    name: string;
    nodes: SerializedWorkflowNode[];
    connections: WEdge[];
  };
  qaProfiles: QaProfile[];
  businessRules: BusinessRule[];
  activeQaProfileId: string;
  batchRenamePresets: BlockRenamePreset[];
  nlpRules: LearnedRule[];
  batchConfig: BatchJobConfig;
  bridgePreferences: ProjectBridgePrefs;
}

export interface ProjectSnapshotRecord {
  id: string;
  name: string;
  savedAt: string;
  nodeCount: number;
  edgeCount: number;
  breakpointCount: number;
  bundle: KjlProjectBundle;
}

export interface ParsedProjectResult {
  ok: true;
  kind: 'project' | 'workflow-legacy';
  workflowName: string;
  nodes: WNode[];
  edges: WEdge[];
  qaProfiles?: QaProfile[];
  businessRules?: BusinessRule[];
  activeQaProfileId?: string;
  batchRenamePresets?: BlockRenamePreset[];
  nlpRules?: LearnedRule[];
  batchConfig?: BatchJobConfig;
  bridgePreferences?: Partial<ProjectBridgePrefs>;
}

const uid = () => Math.random().toString(36).slice(2, 10);

function sanitizeParams(raw: unknown): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (UNSAFE_KEYS.has(k)) continue;
    if (typeof v === 'string' || typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
  }
  return out;
}

function sanitizeBricks(raw: unknown): NodeBrick[] {
  if (!Array.isArray(raw)) return [];
  const out: NodeBrick[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const b = item as Partial<NodeBrick>;
    if (typeof b.brickId !== 'string' || !brickDef(b.brickId)) continue;
    out.push({
      id: typeof b.id === 'string' && b.id.trim() ? b.id.slice(0, 64) : uid(),
      brickId: b.brickId,
      enabled: b.enabled !== false,
      onError: b.onError === 'skip' || b.onError === 'warn' || b.onError === 'stop' ? b.onError : 'stop',
      params: sanitizeParams(b.params),
    });
  }
  return out;
}

function sanitizeEdges(raw: unknown, validNodeIds: Set<string>): WEdge[] {
  if (!Array.isArray(raw)) return [];
  const out: WEdge[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const e = item as Partial<WEdge>;
    if (
      typeof e.from === 'string'
      && typeof e.to === 'string'
      && typeof e.fromPort === 'string'
      && typeof e.toPort === 'string'
      && validNodeIds.has(e.from)
      && validNodeIds.has(e.to)
    ) {
      out.push({
        id: typeof e.id === 'string' && e.id.trim() ? e.id.slice(0, 64) : uid(),
        from: e.from,
        fromPort: e.fromPort.slice(0, 64),
        to: e.to,
        toPort: e.toPort.slice(0, 64),
      });
    }
  }
  return out;
}

function hasUnsafeKeyDeep(val: unknown, depth = 0, seen = new WeakSet<object>()): boolean {
  if (!val || typeof val !== 'object') return false;
  if (depth > 20) return true;
  if (seen.has(val as object)) return false;
  seen.add(val as object);
  if (Array.isArray(val)) return val.some(v => hasUnsafeKeyDeep(v, depth + 1, seen));
  for (const k of Object.keys(val as Record<string, unknown>)) {
    if (UNSAFE_KEYS.has(k)) return true;
    if (hasUnsafeKeyDeep((val as Record<string, unknown>)[k], depth + 1, seen)) return true;
  }
  return false;
}

export function buildProjectBundle(params: {
  workflowName: string;
  nodes: WNode[];
  edges: WEdge[];
  qaProfiles: QaProfile[];
  businessRules?: BusinessRule[];
  activeQaProfileId: string;
  batchRenamePresets: BlockRenamePreset[];
  nlpRules: LearnedRule[];
  batchConfig: BatchJobConfig;
  bridgeSettings: BridgeSettings;
}): KjlProjectBundle {
  return {
    schema: PROJECT_SCHEMA,
    appVersion: '3.0.0',
    exportedAt: new Date().toISOString(),
    projectName: params.workflowName.trim() || 'Projet KJL AutoCAD Studio',
    workflow: {
      name: params.workflowName.trim() || 'Workflow sans nom',
      nodes: params.nodes.map(n => ({
        id: n.id,
        def: n.defId,
        x: Math.round(n.x),
        y: Math.round(n.y),
        ...(n.breakpoint ? { breakpoint: true } : {}),
        params: sanitizeParams(n.params),
        bricks: n.bricks || [],
      })),
      connections: params.edges.map(e => ({ ...e })),
    },
    qaProfiles: params.qaProfiles.filter(p => !p.builtin),
    businessRules: sanitizeBusinessRules(params.businessRules ?? []),
    activeQaProfileId: params.activeQaProfileId || BUILTIN_QA_PROFILES[0].id,
    batchRenamePresets: params.batchRenamePresets.filter(p => !p.builtin),
    nlpRules: params.nlpRules,
    batchConfig: { ...params.batchConfig },
    bridgePreferences: {
      activeAcadYear: params.bridgeSettings.activeAcadYear,
      port: params.bridgeSettings.port,
      flaskPort: params.bridgeSettings.flaskPort,
      bundleName: params.bridgeSettings.bundleName,
      appId: params.bridgeSettings.appId,
      commandGroup: params.bridgeSettings.commandGroup,
      commandPrefix: params.bridgeSettings.commandPrefix,
      runMode: params.bridgeSettings.runMode,
      viaFlask: Boolean(params.bridgeSettings.viaFlask),
    },
  };
}

export function parseProjectOrWorkflowJson(
  rawText: string,
): ParsedProjectResult | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'JSON malformé ou illisible.' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || hasUnsafeKeyDeep(parsed)) {
    return { ok: false, error: 'Structure JSON invalide ou clés interdites détectées.' };
  }

  const obj = parsed as Record<string, unknown>;
  const isFullProject = obj.schema === PROJECT_SCHEMA && obj.workflow && typeof obj.workflow === 'object';
  const wfObj = isFullProject ? (obj.workflow as Record<string, unknown>) : obj;

  if (!Array.isArray(wfObj.nodes)) {
    return { ok: false, error: 'Tableau nodes manquant dans le fichier importé.' };
  }

  const cleanNodes: WNode[] = [];
  const seenIds = new Set<string>();
  for (const rawNode of wfObj.nodes.slice(0, 500)) {
    if (!rawNode || typeof rawNode !== 'object' || Array.isArray(rawNode)) continue;
    const n = rawNode as Record<string, unknown>;
    const defId = typeof n.def === 'string' ? n.def : typeof n.defId === 'string' ? n.defId : '';
    if (!NODE_CATALOG.some(d => d.id === defId)) continue;
    const id = typeof n.id === 'string' && n.id.trim() ? n.id.trim().slice(0, 64) : uid();
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const x = Number(n.x);
    const y = Number(n.y);
    cleanNodes.push({
      id,
      defId,
      x: Number.isFinite(x) ? Math.round(x) : 40,
      y: Number.isFinite(y) ? Math.round(y) : 40,
      breakpoint: Boolean(n.breakpoint),
      params: sanitizeParams(n.params),
      bricks: sanitizeBricks(n.bricks),
      state: 'idle',
      outputs: {},
      inputs: {},
    });
  }

  const cleanEdges = sanitizeEdges(wfObj.connections ?? wfObj.edges, seenIds);
  const workflowName = typeof wfObj.name === 'string' && wfObj.name.trim()
    ? wfObj.name.trim().slice(0, 120)
    : typeof obj.projectName === 'string' && obj.projectName.trim()
      ? obj.projectName.trim().slice(0, 120)
      : 'Workflow importé';

  if (!isFullProject) {
    return {
      ok: true,
      kind: 'workflow-legacy',
      workflowName,
      nodes: cleanNodes,
      edges: cleanEdges,
    };
  }

  const qaProfiles = Array.isArray(obj.qaProfiles)
    ? obj.qaProfiles.map(sanitizeQaProfile).filter((p): p is QaProfile => p !== null && !p.builtin)
    : undefined;
  const activeQaProfileId = typeof obj.activeQaProfileId === 'string' && obj.activeQaProfileId.trim()
    ? obj.activeQaProfileId.trim().slice(0, 64)
    : undefined;
  const businessRules = Array.isArray(obj.businessRules)
    ? sanitizeBusinessRules(obj.businessRules)
    : undefined;

  const batchRenamePresets = Array.isArray(obj.batchRenamePresets)
    ? obj.batchRenamePresets.filter((p): p is BlockRenamePreset => Boolean(p && typeof p === 'object' && 'id' in p && 'name' in p && 'config' in p))
    : undefined;

  const nlpRules = Array.isArray(obj.nlpRules)
    ? obj.nlpRules.filter((r): r is LearnedRule => Boolean(r && typeof r === 'object' && 'id' in r && 'pattern' in r && 'steps' in r))
    : undefined;

  let batchConfig: BatchJobConfig | undefined;
  if (obj.batchConfig && typeof obj.batchConfig === 'object' && !Array.isArray(obj.batchConfig)) {
    const bc = obj.batchConfig as Record<string, unknown>;
    batchConfig = {
      folder: typeof bc.folder === 'string' ? bc.folder.slice(0, 260) : DEFAULT_BATCH_JOB_CONFIG.folder,
      outputFolder: typeof bc.outputFolder === 'string' ? bc.outputFolder.slice(0, 260) : '',
      limit: Math.max(1, Math.min(50, Number(bc.limit ?? 25) || 25)),
      mode: bc.mode === 'qa_only' || bc.mode === 'workflow_only' || bc.mode === 'workflow_and_qa' ? bc.mode : 'workflow_and_qa',
      autoFix: Boolean(bc.autoFix),
      saveInPlace: Boolean(bc.saveInPlace),
      qaProfileId: typeof bc.qaProfileId === 'string' && bc.qaProfileId.trim() ? bc.qaProfileId : BUILTIN_QA_PROFILES[0].id,
    };
  }

  let bridgePreferences: Partial<ProjectBridgePrefs> | undefined;
  if (obj.bridgePreferences && typeof obj.bridgePreferences === 'object' && !Array.isArray(obj.bridgePreferences)) {
    const bp = obj.bridgePreferences as Record<string, unknown>;
    bridgePreferences = {
      ...(typeof bp.activeAcadYear === 'number' && Number.isFinite(bp.activeAcadYear) ? { activeAcadYear: bp.activeAcadYear } : {}),
      ...(typeof bp.port === 'number' && Number.isFinite(bp.port) ? { port: bp.port } : {}),
      ...(typeof bp.flaskPort === 'number' && Number.isFinite(bp.flaskPort) ? { flaskPort: bp.flaskPort } : {}),
      ...(typeof bp.bundleName === 'string' && bp.bundleName.trim() ? { bundleName: bp.bundleName.trim().slice(0, 64) } : {}),
      ...(typeof bp.appId === 'string' && bp.appId.trim() ? { appId: bp.appId.trim().slice(0, 64) } : {}),
      ...(typeof bp.commandGroup === 'string' && bp.commandGroup.trim() ? { commandGroup: bp.commandGroup.trim().slice(0, 32) } : {}),
      ...(typeof bp.commandPrefix === 'string' && bp.commandPrefix.trim() ? { commandPrefix: bp.commandPrefix.trim().slice(0, 32) } : {}),
      ...(bp.runMode === 'live' || bp.runMode === 'simulation' ? { runMode: bp.runMode } : {}),
      ...(typeof bp.viaFlask === 'boolean' ? { viaFlask: bp.viaFlask } : {}),
    };
  }

  return {
    ok: true,
    kind: 'project',
    workflowName,
    nodes: cleanNodes,
    edges: cleanEdges,
    qaProfiles,
    businessRules,
    activeQaProfileId,
    batchRenamePresets,
    nlpRules,
    batchConfig,
    bridgePreferences,
  };
}

export function listProjectSnapshots(
  storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): ProjectSnapshotRecord[] {
  try {
    const raw = storage?.getItem(SNAPSHOTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((s): s is ProjectSnapshotRecord =>
      Boolean(s && typeof s === 'object' && typeof s.id === 'string' && typeof s.name === 'string' && s.bundle),
    ).slice(0, MAX_SNAPSHOTS);
  } catch {
    return [];
  }
}

export function saveProjectSnapshot(
  bundle: KjlProjectBundle,
  label?: string,
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): ProjectSnapshotRecord[] {
  const existing = listProjectSnapshots(storage);
  const name = (label || bundle.projectName || 'Instantane KJL').trim().slice(0, 80);
  const record: ProjectSnapshotRecord = {
    id: 'snap-' + uid(),
    name,
    savedAt: new Date().toISOString(),
    nodeCount: bundle.workflow.nodes.length,
    edgeCount: bundle.workflow.connections.length,
    breakpointCount: bundle.workflow.nodes.filter(n => n.breakpoint).length,
    bundle,
  };
  const next = [record, ...existing].slice(0, MAX_SNAPSHOTS);
  try {
    storage?.setItem(SNAPSHOTS_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage quota */
  }
  return next;
}

export function deleteProjectSnapshot(
  id: string,
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): ProjectSnapshotRecord[] {
  const next = listProjectSnapshots(storage).filter(s => s.id !== id);
  try {
    storage?.setItem(SNAPSHOTS_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  return next;
}
