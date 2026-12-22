import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play, Square, Bug, Save, Undo2, Redo2, Upload, Search, Plus, Trash2, Copy, X,
  ChevronDown, ChevronRight, Eye, Maximize2, Minimize2, Crosshair,
  Layers, Box, Shapes, Wrench, Type, Braces, Code, Cpu, FileSpreadsheet, ShieldCheck, FolderOpen,
  File, Network, Workflow, Terminal, History, BarChart3, CheckCircle2,
  Clock, Zap, PlugZap, Server, Database, Sparkles, Info,
  FileText, GitBranch, Blocks, RefreshCw, Palette, PanelLeftClose, PanelLeftOpen, PanelRightClose,
  PanelRightOpen, FolderKanban, FilePlus2, Broom, CircleDot, FolderArchive, Gauge,
  HelpCircle, AlertTriangle, Pencil, Check, Monitor,
} from 'lucide-react';
import { runRealBridgeTestSuite } from './bridge/realBridgeVerifier';
import {
  NODE_CATALOG, CATEGORIES, TYPE_COLORS, DOCUMENT, INITIAL_ENTITIES, INITIAL_LAYERS,
  CadEnt, LayerRow, NodeDef, catColor, catLabel, nodeDef, fmtVal,
} from './catalog';
import { catalogService } from './utils/catalogService';
import {
  BRICK_CATALOG, BRICK_KIND_META, BrickKind, BrickTrace, NodeBrick, brickDef, getAcadCommandName, makeBrick,
} from './bricks';
import { WNode, WEdge, executeNodeAsync, topoSort, asEnts } from './engine';
import { NlpAssistant } from './components/NlpAssistant';
import { buildWorkflow, type NlpStep } from './nlp/nlpEngine';
import { loadMemory, saveMemory } from './nlp/nlpMemory';
import { BrickInspector } from './components/BrickInspector';
import { PipelineModal } from './components/PipelineModal';
import {
  ArchStudio, BatchStudio, BlockStudio, ExcelStudio, GeometryStudio, LayerStudio,
  PythonStudio, QaStudio, SelectionStudio,
} from './components/Studios';
import { StepDebuggerBar } from './components/StepDebuggerBar';
import { PortDataInspector } from './components/PortDataInspector';
import { ProjectManagerModal } from './components/ProjectManagerModal';
import { HelpCenter } from './components/HelpCenter';
import { GuidedTour } from './components/GuidedTour';
import { HelpTip } from './components/HelpTip';
import { NodeHoverHelp, type HoverHelpAnchor } from './components/NodeHoverHelp';
import { TemplateContextBanner } from './components/TemplateContextBanner';
import { buildTemplateCandidate, detectTemplateContext } from './utils/templateContext';
import { buildCadPreviewScene, type CadPreviewPrimitive } from './utils/cadPreview';
import { NodeStatusButton, type NodeStatusKey } from './components/NodeStatusButton';
import { WorkflowVariablesPanel } from './components/WorkflowVariablesPanel';
import { IssuesPanel } from './components/IssuesPanel';
import { DigitalTwinPanel } from './components/DigitalTwinPanel';
import { DiagnosticPanel } from './components/DiagnosticPanel';
import {
  buildExecutionDiagnostic, type DiagnosticAction, type ExecutionDiagnostic,
} from './utils/executionDiagnostics';
import {
  captureDigitalTwin, fingerprintTwinData, simulateWorkflowOnTwin, type TwinPreflightReport,
} from './utils/digitalTwin';
import { WorkflowMinerPanel } from './components/WorkflowMinerPanel';
import {
  appendMinerObservation, buildMinerObservation, buildMinerSuggestions,
  clearStoredMinerObservations, loadMinerObservations, saveMinerObservations,
  type MinerRunObservation, type MinerSuggestion,
} from './utils/workflowMiner';
import { SubWorkflowNameModal } from './components/SubWorkflowNameModal';
import {
  loadWorkflowVariables, resolveNodeParams, saveWorkflowVariables, type WorkflowVariable,
} from './utils/workflowVariables';
import {
  type SubWorkflowDef, createSubWorkflowFromSelection, expandSubWorkflowInstance,
  loadSubWorkflows, reconnectSubWorkflowBoundaryEdges, renameSubWorkflow, saveSubWorkflows,
} from './utils/subWorkflows';
import { computeWorkflowIssues } from './utils/workflowDiagnostics';
import {
  HELP_TOURS, loadHelpProgress, saveHelpProgress,
  type HelpActionId, type HelpProgress, type HelpSectionId, type HelpTour,
} from './help/helpData';
import {
  type QaProfile, BUILTIN_QA_PROFILES, cloneQaProfile, evaluateLocalQaWithProfile,
  loadActiveQaProfileId, loadAllQaProfiles, saveActiveQaProfileId, saveCustomQaProfiles,
} from './utils/qaEngine';
import { type BusinessRule, loadBusinessRules, saveBusinessRules } from './utils/businessRules';
import { type BatchJobConfig, DEFAULT_BATCH_JOB_CONFIG } from './utils/batchWorkflow';
import {
  type DebugState, buildDebugQueue, clearAllBreakpoints, countBreakpoints, toggleNodeBreakpoint,
} from './utils/workflowDebug';
import {
  type KjlProjectBundle, type ProjectSnapshotRecord, buildProjectBundle, deleteProjectSnapshot,
  listProjectSnapshots, parseProjectOrWorkflowJson, saveProjectSnapshot,
} from './utils/projectBundle';
import { loadRenamePresets, saveCustomRenamePresets } from './utils/blockRenameEngine';
import { BlockNameCombobox } from './components/BlockNameCombobox';
import { CadTargetCombobox } from './components/CadTargetCombobox';
import { ColorPickerField } from './components/ColorPickerField';
import { ColorPickerModal } from './design/components/ColorPickerModal';
import { buildAvailableBlockOptions } from './utils/blockOptions';
import {
  type CadSelectorContext, type CadTargetKind, blockOptionsToTargetOptions,
  buildAvailableLayerOptions, buildAvailableMarkOptions, buildAvailableTypeOptions,
  getTargetOptionsByKind,
} from './utils/cadPattern';
import { SimSpeedPopover } from './components/SimSpeedPopover';
import { SequenceChainEditor } from './components/SequenceChainEditor';
import { GridAxesPanel } from './components/GridAxesPanel';
import { gridParamsFromConfig, loadGridAxesProfile } from './utils/gridAxes';
import type { SequenceRunRow } from './utils/sequenceChain';
import { computeSimulationTimings, formatSpeedBadge, getWireFlowDurationSec } from './utils/simFlow';
import { BridgeStudio } from './bridge/BridgeStudio';
import { ACAD_RELEASES, BridgeSettings, DEFAULT_BRIDGE_PORT, migrateLegacyBridgeSettings, resolveEnvPluginsRoot } from './bridge/acadMatrix';
import {
  BRIDGE_PORT_SPAN, InstalledCadVersion, LiveBlockRow, LiveCadSession, LiveDwgSnapshot, LiveOpenDoc,
  UnbridgedCadProcess, callLiveEndpoint, discoverLiveSessions, focusUnbridgedCadProcess,
  launchInstalledAutoCad, switchLiveSessionDocument, syncDocumentFromLiveBridge,
} from './bridge/bridgeClient';
import { CadSessionSwitcher } from './components/CadSessionSwitcher';
import { AutoCadManagerModal } from './components/AutoCadManagerModal';
import { workspacePrefs, DEFAULT_WORKSPACE_PREFS } from './design/WorkspacePrefs';
import { edgeRouter } from './design/EdgeRouter';
import { dialogService } from './design/DialogService';
import { toastService } from './design/ToastService';
import { useTheme, useWorkspacePrefs } from './design/useDesignSystem';
import { ThemePopover } from './design/components/ThemePopover';
import { ConfirmModal } from './design/components/ConfirmModal';
import { ToastStack } from './design/components/ToastStack';
import { SmartCanvasDock } from './design/components/SmartCanvasDock';
import { CanvasContextMenu, type CanvasMenuState } from './design/components/CanvasContextMenu';
import { InteractiveMinimap } from './design/components/InteractiveMinimap';
import { TemplatesPopover, type TemplateEntry } from './design/components/TemplatesPopover';
import {
  type BoxSelectionMode, type WorldRect, computeBoxSelectedNodeIds,
  getMarqueeMode, mergeBoxSelectionIds, normalizeBoxRect,
} from './utils/canvasSelection';

/* ---------------- helpers ---------------- */
const uid = () => Math.random().toString(36).slice(2, 10);
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const NODE_W = 236;
type LogKind = 'info' | 'success' | 'error' | 'warn' | 'node';
interface LogLine { id: string; time: string; kind: LogKind; msg: string }
interface ExecRecord { id: string; time: string; mode: string; ok: number; fail: number; ms: number }
type Mode = 'workflow' | 'bridge' | 'selection' | 'layers' | 'blocks' | 'geometry' | 'python' | 'excel' | 'qaqc' | 'batch' | 'archi';

function makeNode(defId: string, x: number, y: number, overrides: Record<string, string | number | boolean> = {}, bricks: NodeBrick[] = []): WNode {
  const def = nodeDef(defId);
  const params: Record<string, string | number | boolean> = { ...overrides };
  (def.params || []).forEach(p => { if (params[p.key] === undefined) params[p.key] = p.def; });
  return { id: uid(), defId, x, y, params, bricks, state: 'idle', outputs: {}, inputs: {} };
}
const E = (from: string, fromPort: string, to: string, toPort: string): WEdge => ({ id: uid(), from, fromPort, to, toPort });
const portY = (idx: number) => 34 + 6 + idx * 20 + 10;
function nodeHeight(n: WNode): number {
  const def = nodeDef(n.defId);
  const rows = Math.max(def.ins.length, def.outs.length, 1);
  const chips = (def.params || []).some(p => p.type !== 'textarea') ? 22 : 0;
  const bCount = (n.bricks || []).length;
  const bricksH = bCount === 0 ? 18 : (n.bricksCollapsed ? 22 : 20 + Math.min(bCount, 4) * 19 + (bCount > 4 ? 14 : 0));
  return 34 + 10 + rows * 20 + chips + bricksH + 28;
}
function downloadFile(name: string, content: string, mime = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: mime }));
  a.download = name; a.click(); URL.revokeObjectURL(a.href);
}
const UNSAFE_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
function sanitizeWorkflowParams(raw: unknown): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (UNSAFE_JSON_KEYS.has(k)) continue;
    if (typeof v === 'string' || typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
  }
  return out;
}
function sanitizeWorkflowBricks(raw: unknown): NodeBrick[] {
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
      params: sanitizeWorkflowParams(b.params),
    });
  }
  return out;
}
function sanitizeWorkflowEdges(raw: unknown, validNodeIds: Set<string>): WEdge[] {
  if (!Array.isArray(raw)) return [];
  const out: WEdge[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const e = item as Partial<WEdge>;
    if (
      typeof e.from === 'string' && typeof e.to === 'string' &&
      typeof e.fromPort === 'string' && typeof e.toPort === 'string' &&
      validNodeIds.has(e.from) && validNodeIds.has(e.to)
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
function collectHandles(v: unknown, set: Set<string>) {
  if (!v || typeof v !== 'object') return;
  if (Array.isArray(v)) { v.forEach(x => collectHandles(x, set)); return; }
  const o = v as Record<string, unknown>;
  if (typeof o.handle === 'string' && 'type' in o) set.add(o.handle);
  Object.values(o).forEach(x => collectHandles(x, set));
}

/* ---------------- templates ---------------- */
interface Template { name: string; nodes: WNode[]; edges: WEdge[] }
function tplAudit(): Template {
  const a = makeNode('doc.active', 40, 130);
  const b = makeNode('sel.advanced', 320, 80, { layer: 'STRUCTURE', etype: 'INSERT', blockPrefix: 'PT-', markContains: 'PT', xMin: 100, xMax: 500, zMin: '', logic: 'AND' }, [
    makeBrick('sel.space', { space: 'Model' }),
    makeBrick('sel.skipLocked', { skipLocked: true, skipFrozen: true }),
    makeBrick('aux.sort', { by: 'X', dir: 'ASC' }),
  ]);
  const c = makeNode('core.count', 620, 40);
  const d = makeNode('block.attributes', 620, 170);
  const e = makeNode('qa.audit', 620, 300, {}, [
    makeBrick('qa.rules', { checkDefpoints: true, checkLayer0: true, checkZeroLength: true, checkEmptyText: true, checkMissingMark: true, checkDuplicates: true, minTextHeight: 15 }),
  ]);
  const f = makeNode('py.filter', 910, 50);
  const g = makeNode('xl.export', 910, 190, {}, [makeBrick('io.noOverwrite', { suffix: 'horodatage' })]);
  const h = makeNode('core.watch', 910, 340);
  return { name: 'Audit PT-struct → Excel', nodes: [a, b, c, d, e, f, g, h], edges: [
    E(a.id, 'document', b.id, 'document'), E(b.id, 'selection', c.id, 'list'), E(b.id, 'selection', d.id, 'entities'),
    E(b.id, 'selection', e.id, 'entities'), E(b.id, 'selection', f.id, 'entities'), E(d.id, 'table', g.id, 'entities'),
    E(e.id, 'issues', h.id, 'value')] };
}
function tplPipeline(): Template {
  const a = makeNode('doc.active', 30, 140);
  const b = makeNode('sel.all', 300, 120, {}, [
    makeBrick('sel.space', { space: 'Model' }),
    makeBrick('sel.skipLocked', { skipLocked: true, skipFrozen: true }),
  ]);
  const p = makeNode('pipe.chain', 580, 70, { name: 'Nettoyage-2D-Atomique', atomic: true, stopOnError: true, rollbackOnError: true }, [
    makeBrick('sel.exclude', { excludeLayers: 'DEFPOINTS, 0', excludeTypes: '' }),
    makeBrick('aux.overkill', { tolerance: 0.01, ignoreLayer: false }),
    makeBrick('mod.flatten', { targetZ: 0 }),
    makeBrick('aux.sort', { by: 'X', dir: 'ASC' }),
    makeBrick('pipe.guard', { min: 1, max: 0, message: 'Pipeline vide' }),
    makeBrick('sel.highlight', { highlight: true, zoomTo: true }),
  ]);
  const br = makeNode('pipe.branch', 870, 50, { field: 'layer', op: 'equals', value: 'STRUCTURE' });
  const cp = makeNode('mod.copy', 1160, 40, {}, [
    makeBrick('mod.basePoint', { baseX: 0, baseY: 0, baseZ: 0 }),
    makeBrick('mod.array', { copies: 2, stepX: 60, stepY: 0 }),
    makeBrick('pipe.txAtomic', { atomic: true, rollbackOnError: true, stopOnError: true }),
  ]);
  const qt = makeNode('file.quantity', 870, 260, {}, [
    makeBrick('aux.units', { from: 'mm', to: 'm', scaleCoords: false }),
    makeBrick('aux.round', { decimals: 2 }),
  ]);
  const xl = makeNode('xl.export', 1160, 260, {}, [makeBrick('io.noOverwrite', { suffix: 'horodatage' })]);
  return {
    name: 'Pipeline & Briques AutoCAD',
    nodes: [a, b, p, br, cp, qt, xl],
    edges: [
      E(a.id, 'document', b.id, 'document'),
      E(b.id, 'selection', p.id, 'entities'),
      E(p.id, 'entities', br.id, 'entities'),
      E(br.id, 'matched', cp.id, 'entities'),
      E(p.id, 'entities', qt.id, 'entities'),
      E(qt.id, 'quantities', xl.id, 'entities'),
    ],
  };
}
function tplLayers(): Template {
  const a = makeNode('doc.active', 60, 140), b = makeNode('sel.byLayer', 330, 90, { layer: 'STRUCTURE' });
  const c = makeNode('mod.changeLayer', 600, 90, { layer: 'PT-STRUCT' }), d = makeNode('layer.audit', 330, 280);
  const e = makeNode('layer.groupBy', 600, 240), f = makeNode('xl.table', 870, 160);
  return { name: 'Standardisation des calques', nodes: [a, b, c, d, e, f], edges: [
    E(a.id, 'document', b.id, 'document'), E(a.id, 'document', d.id, 'document'), E(b.id, 'selection', c.id, 'entities'),
    E(c.id, 'entities', e.id, 'entities'), E(e.id, 'groups', f.id, 'entities')] };
}
function tplQuantity(): Template {
  const a = makeNode('doc.active', 60, 140), b = makeNode('sel.all', 330, 120);
  const c = makeNode('geo.length', 600, 50), d = makeNode('geo.area', 600, 150), e = makeNode('file.quantity', 600, 250);
  const f = makeNode('xl.export', 870, 150), g = makeNode('core.watch', 870, 270);
  return { name: 'Métré / Quantités BIM', nodes: [a, b, c, d, e, f, g], edges: [
    E(a.id, 'document', b.id, 'document'), E(b.id, 'selection', c.id, 'entities'), E(b.id, 'selection', d.id, 'entities'),
    E(b.id, 'selection', e.id, 'entities'), E(e.id, 'quantities', f.id, 'entities'), E(d.id, 'area', g.id, 'value')] };
}
function tplCleanup(): Template {
  const a = makeNode('doc.active', 60, 140), b = makeNode('sel.advanced', 330, 110, { layer: 'STRUCTURE', blockPrefix: '', markContains: '', xMin: '', xMax: '', zMin: '', etype: '', logic: 'AND' });
  const c = makeNode('qa.audit', 600, 70), d = makeNode('qa.duplicates', 600, 190), e = makeNode('qa.purgeReport', 600, 310);
  const f = makeNode('xl.export', 870, 180);
  return { name: 'Nettoyage & QA/QC', nodes: [a, b, c, d, e, f], edges: [
    E(a.id, 'document', b.id, 'document'), E(b.id, 'selection', c.id, 'entities'), E(b.id, 'selection', d.id, 'entities'),
    E(a.id, 'document', e.id, 'document'), E(c.id, 'issues', f.id, 'entities')] };
}
function tplExportXyz(): Template {
  const a = makeNode('doc.active', 40, 130);
  const b = makeNode('sel.byBlock', 320, 100, { prefix: 'PT-' }, [makeBrick('sel.skipLocked', { skipLocked: true, skipFrozen: true }), makeBrick('aux.sort', { by: 'X', dir: 'ASC' })]);
  const c = makeNode('core.count', 620, 40);
  const d = makeNode('xl.export', 620, 190, { 'in:path': 'C:\\Rapports\\coordonnees_PT.xlsx' }, [makeBrick('aux.round', { decimals: 2 }), makeBrick('io.noOverwrite', { suffix: 'horodatage' })]);
  const e = makeNode('core.watch', 920, 190);
  return { name: 'Export coordonnées XYZ → Excel', nodes: [a, b, c, d, e], edges: [
    E(a.id, 'document', b.id, 'document'), E(b.id, 'selection', c.id, 'list'), E(b.id, 'selection', d.id, 'entities'), E(d.id, 'workbook', e.id, 'value')] };
}
function tplReplaceSafe(): Template {
  const a = makeNode('doc.active', 40, 140);
  const b = makeNode('sel.byBlock', 320, 110, { prefix: 'OLD-' }, [makeBrick('sel.skipLocked', { skipLocked: true, skipFrozen: true })]);
  const c = makeNode('pipe.confirm', 600, 110, { message: 'Remplacer les blocs OLD- par PT-A2 ?' });
  const d = makeNode('block.replace', 880, 110, { 'in:newBlock': 'PT-A2' }, [makeBrick('pipe.txAtomic', { atomic: true, rollbackOnError: true, stopOnError: true })]);
  const e = makeNode('qa.purgeReport', 600, 340);
  const f = makeNode('core.watch', 1160, 110);
  return { name: 'Substitution de blocs sécurisée', nodes: [a, b, c, d, e, f], edges: [
    E(a.id, 'document', b.id, 'document'), E(b.id, 'selection', c.id, 'entities'), E(c.id, 'entities', d.id, 'entities'),
    E(a.id, 'document', e.id, 'document'), E(d.id, 'count', f.id, 'value')] };
}
function tplAuditFix(): Template {
  const a = makeNode('doc.active', 40, 200);
  const b = makeNode('sel.all', 320, 50, {}, [makeBrick('sel.skipLocked', { skipLocked: true, skipFrozen: true })]);
  const c = makeNode('qa.audit', 600, 50, {}, [makeBrick('qa.rules', { checkDefpoints: true, checkLayer0: true, checkZeroLength: true, checkEmptyText: true, checkMissingMark: true, checkDuplicates: true, minTextHeight: 15 })]);
  const d = makeNode('core.watch', 900, 50);
  const e = makeNode('sel.byLayer', 320, 360, { layer: 'DEFPOINTS' });
  const f = makeNode('pipe.confirm', 600, 360, { message: 'Déplacer les entités de DEFPOINTS vers STRUCTURE ?' });
  const g = makeNode('mod.changeLayer', 880, 360, { layer: 'STRUCTURE' }, [makeBrick('prop.layer', { layer: 'STRUCTURE', autoCreateLayer: true })]);
  const h = makeNode('core.count', 1160, 360);
  return { name: 'Audit QA/QC + correction confirmée', nodes: [a, b, c, d, e, f, g, h], edges: [
    E(a.id, 'document', b.id, 'document'), E(b.id, 'selection', c.id, 'entities'), E(c.id, 'issues', d.id, 'value'),
    E(a.id, 'document', e.id, 'document'), E(e.id, 'selection', f.id, 'entities'), E(f.id, 'entities', g.id, 'entities'), E(g.id, 'entities', h.id, 'list')] };
}
function tplCalepinage(): Template {
  const a = makeNode('geo.point', 40, 50, { 'in:x': 0, 'in:y': 0, 'in:z': 0 });
  const b = makeNode('geo.point', 40, 270, { 'in:x': 23, 'in:y': 0, 'in:z': 0 });
  const c = makeNode('geo.divide', 340, 140, { 'in:step': 5, prefix: 'PT-', firstNumber: 1, includeEnd: true });
  const d = makeNode('core.watch', 650, 50);
  const e = makeNode('core.watch', 650, 250);
  return { name: 'Calepinage tous les 5 unités', nodes: [a, b, c, d, e], edges: [
    E(a.id, 'point', c.id, 'start'), E(b.id, 'point', c.id, 'end'), E(c.id, 'points', d.id, 'value'), E(c.id, 'count', e.id, 'value')] };
}
function tplBlockAtPolylineVertices(): Template {
  const a = makeNode('doc.active', 40, 140);
  const b = makeNode('sel.interactive', 320, 110, { message: 'Sélectionnez les lignes et/ou polylignes dans AutoCAD :' });
  const g = makeNode('pipe.guard', 600, 110, { min: 1, max: 0, onFail: 'Bloquer' });
  const c = makeNode('geo.polylineVertices', 880, 110, {
    sourceTypes: 'Lignes + polylignes',
    pointMode: 'Sommets / extrémités',
    sideMode: 'Tous les sommets',
    layerFilter: '',
    tolerance: 0.001,
  });
  const d = makeNode('create.blocksAtPoints', 1160, 110, {
    'in:block': 'PT-A1', 'in:layer': 'STRUCTURE', scale: 1, rotation: 0,
    orientationRotation: 'Auto : vertical 0° / horizontal 90°',
    sortOrder: 'Haut → bas, gauche → droite',
    attributeTag: 'MARK', numberPrefix: '', numberSuffix: '', numberStart: 1, numberPadding: 0,
    verticalLabelType: 'Alphabétique (lettres)', horizontalLabelType: 'Numérique (chiffres)',
    fillMissingAttrs: true,
  });
  const e = makeNode('core.watch', 1440, 50);
  const f = makeNode('core.watch', 1440, 220);
  return {
    name: 'Bloc aux sommets / intersections (lignes & polylignes)',
    nodes: [a, b, g, c, d, e, f],
    edges: [
      E(a.id, 'document', b.id, 'document'),
      E(b.id, 'selection', g.id, 'entities'),
      E(g.id, 'entities', c.id, 'entities'),
      E(c.id, 'points', d.id, 'points'),
      E(c.id, 'details', d.id, 'details'),
      E(d.id, 'entities', e.id, 'value'),
      E(d.id, 'count', f.id, 'value'),
    ],
  };
}
function tplPoteauLayout(): Template {
  const a = makeNode('doc.active', 40, 160);
  const b = makeNode('sel.interactive', 310, 130, { message: 'Sélectionnez les axes poteaux (lignes/polylignes) — clic, fenêtre, capture, ALL… puis Entrée :' });
  const g = makeNode('pipe.guard', 580, 130, { min: 1, max: 0, onFail: 'Bloquer' });
  const i = makeNode('geo.lineIntersections', 850, 110, {
    layerFilter: '', types: 'Lignes + polylignes', tolerance: 0.001, decimals: 3, prefix: 'POT-', markerLayer: 'AXES-POTEAUX',
  });
  const blk = makeNode('create.blocksAtPoints', 1160, 40, { 'in:block': 'COL-300', 'in:layer': 'STRUCTURE', scale: 1, rotation: 0 });
  const xl = makeNode('xl.export', 1160, 230, { 'in:path': 'C:\\Rapports\\implantation_poteaux.xlsx' }, [makeBrick('io.noOverwrite', { suffix: 'horodatage' })]);
  const tb = makeNode('create.table', 1460, 230, {
    pointMode: 'Point cliqué dans AutoCAD', title: 'Implantation poteaux - coordonnées',
    x: 50, y: 40, layer: 'AXES-POTEAUX', textHeight: 2.5, rowHeight: 8, columnWidth: 0, includeHeader: true,
  });
  const w = makeNode('core.watch', 1460, 40);
  return {
    name: 'Implantation poteaux',
    nodes: [a, b, g, i, blk, xl, tb, w],
    edges: [
      E(a.id, 'document', b.id, 'document'),
      E(b.id, 'selection', g.id, 'entities'),
      E(g.id, 'entities', i.id, 'entities'),
      E(i.id, 'points', blk.id, 'points'),
      E(i.id, 'table', xl.id, 'entities'),
      E(i.id, 'table', tb.id, 'table'),
      E(blk.id, 'count', w.id, 'value'),
    ],
  };
}
function tplRenommageBlocSelectionne(): Template {
  const a = makeNode('doc.active', 40, 160);
  const b = makeNode('sel.interactive', 310, 130, {
    message: 'Sélectionnez les blocs dans AutoCAD — clic, fenêtre, capture, ALL (tout sélectionner), puis Entrée :',
    selectionMode: 'Interactif AutoCAD (clic, fenêtre, capture, ALL)',
  });
  const g = makeNode('pipe.guard', 580, 130, { min: 1, max: 0, onFail: 'Bloquer' });
  const r = makeNode('block.renameSelected', 850, 110, {
    prefix: 'BLOC-', suffix: '', start: 1, padding: 2, scale: 1, rotation: 0, offsetX: 0, offsetY: 0,
  });
  const xl = makeNode('xl.export', 1160, 230, { 'in:path': 'C:\\Rapports\\renommage_blocs.xlsx' }, [makeBrick('io.noOverwrite', { suffix: 'horodatage' })]);
  const w = makeNode('core.watch', 1160, 40);
  return {
    name: 'Renommage bloc sélectionné',
    nodes: [a, b, g, r, xl, w],
    edges: [
      E(a.id, 'document', b.id, 'document'),
      E(b.id, 'selection', g.id, 'entities'),
      E(g.id, 'entities', r.id, 'entities'),
      E(r.id, 'table', xl.id, 'entities'),
      E(r.id, 'count', w.id, 'value'),
    ],
  };
}
function tplGridAxesTagging(): Template {
  const a = makeNode('doc.active', 40, 160);
  const b = makeNode('sel.interactive', 310, 130, {
    message: 'Sélectionnez les axes (lignes/polylignes) dans AutoCAD — clic, fenêtre, capture, ALL (tout sélectionner), puis Entrée :',
    selectionMode: 'Interactif AutoCAD (clic, fenêtre, capture, ALL)',
  });
  const g = makeNode('pipe.guard', 580, 130, { min: 1, max: 0, onFail: 'Bloquer' });
  const profile = loadGridAxesProfile();
  const tag = makeNode('block.gridTagging', 850, 110, gridParamsFromConfig(profile));
  const xl = makeNode('xl.export', 1160, 230, { 'in:path': 'C:\\Rapports\\axes_renumerotation.xlsx' }, [makeBrick('io.noOverwrite', { suffix: 'horodatage' })]);
  const w = makeNode('core.watch', 1160, 40);
  return {
    name: 'Renumérotation & Étiquetage des Axes',
    nodes: [a, b, g, tag, xl, w],
    edges: [
      E(a.id, 'document', b.id, 'document'),
      E(b.id, 'selection', g.id, 'entities'),
      E(g.id, 'entities', tag.id, 'entities'),
      E(tag.id, 'table', xl.id, 'entities'),
      E(tag.id, 'count', w.id, 'value'),
    ],
  };
}
function tplRenumberPt(): Template {
  const a = makeNode('doc.active', 40, 140);
  const b = makeNode('sel.byBlock', 320, 100, { prefix: 'PT-' }, [
    makeBrick('sel.skipLocked', { skipLocked: true, skipFrozen: true }),
    makeBrick('aux.sort', { by: 'X', dir: 'ASC' }),
  ]);
  const c = makeNode('anno.numbering', 620, 100, { 'in:prefix': 'PT-' });
  const d = makeNode('xl.export', 920, 100, { 'in:path': 'C:\\Rapports\\reperes_PT.xlsx' }, [makeBrick('io.noOverwrite', { suffix: 'horodatage' })]);
  const e = makeNode('core.watch', 1220, 100);
  return {
    name: 'Renuméroter les repères PT',
    nodes: [a, b, c, d, e],
    edges: [
      E(a.id, 'document', b.id, 'document'),
      E(b.id, 'selection', c.id, 'entities'),
      E(c.id, 'table', d.id, 'entities'),
      E(d.id, 'workbook', e.id, 'value'),
    ],
  };
}
interface TemplateSpec {
  id: string;
  label: string;
  group: TemplateEntry['group'];
  desc: string;
  accent: string;
  pinned?: boolean;
  build: () => Template;
}
const TEMPLATE_SPECS: TemplateSpec[] = [
  { id: 'audit', label: 'Audit PT → Excel', group: 'Workflow', desc: 'Filtre les blocs PT-, extrait les attributs, audite et exporte sans écrasement.', accent: '#22d3ee', pinned: true, build: tplAudit },
  { id: 'pipeline', label: 'Pipeline & Briques', group: 'Workflow', desc: 'Chaîne atomique OVERKILL + FLATTEN 2D + aiguillage + copie réseau ×2 + métré.', accent: '#2dd4bf', pinned: true, build: tplPipeline },
  { id: 'xyz', label: 'Export XYZ → Excel', group: 'Workflow', desc: 'Sélection PT- triée par X, arrondie à 2 décimales et exportée en tableur.', accent: '#4ade80', pinned: true, build: tplExportXyz },
  { id: 'layers', label: 'Standardisation calques', group: 'Workflow', desc: 'Bascule STRUCTURE → PT-STRUCT, audite les calques et génère un tableau groupé.', accent: '#a3e635', build: tplLayers },
  { id: 'replace', label: 'Substitution blocs (pause)', group: 'Qualité & Sécurité', desc: 'Remplacement OLD- → PT-A2 protégé par pause de confirmation + rapport purge.', accent: '#fbbf24', build: tplReplaceSafe },
  { id: 'auditfix', label: 'Audit + correction confirmée', group: 'Qualité & Sécurité', desc: 'Audit complet QA/QC puis déplacement DEFPOINTS → STRUCTURE après accord.', accent: '#fb7185', build: tplAuditFix },
  { id: 'cleanup', label: 'Nettoyage QA/QC', group: 'Qualité & Sécurité', desc: 'Détecte anomalies, doublons géométriques et éléments purgeables vers Excel.', accent: '#f43f5e', build: tplCleanup },
  { id: 'calepinage', label: 'Calepinage 5 m', group: 'Géométrie & BIM', desc: 'Divise un segment au pas de 5 unités avec numérotation automatique PT-1…', accent: '#c084fc', pinned: true, build: tplCalepinage },
  { id: 'polyline-vertices', label: 'Bloc aux sommets / intersections', group: 'Géométrie & BIM', desc: 'Sélection interactive des lignes et/ou polylignes dans AutoCAD : extrait les sommets/extrémités (tous, début+fin, début ou fin) et/ou les intersections (arcs inclus), trie selon l’ordre configuré (haut→bas ou bas→haut, gauche→droite ou droite→gauche) puis insère le bloc avec numérotation automatique dans ses attributs (MARK PT-001…).', accent: '#f472b6', pinned: true, build: tplBlockAtPolylineVertices },
  { id: 'implantation-poteaux', label: 'Implantation poteaux', group: 'Géométrie & BIM', desc: 'Sélection interactive des axes dans AutoCAD (clic, fenêtre, capture, ALL…), détection de toutes les intersections, insertion du bloc poteau (COL-300 par défaut), export Excel et tableau AutoCAD natif.', accent: '#f97316', pinned: true, build: tplPoteauLayout },
  { id: 'rename-selected-block', label: 'Renommage bloc sélectionné', group: 'Géométrie & BIM', desc: 'Sélection interactive des blocs dans AutoCAD (clic, fenêtre, capture, ALL ou tout le dessin), nommage automatique MARK de gauche à droite et de haut en bas, avec préfixe, suffixe, échelle, rotation et décalage X/Y au point de base.', accent: '#f472b6', pinned: true, build: tplRenommageBlocSelectionne },
  { id: 'grid-axes-tagging', label: 'Renumérotation & Étiquetage des Axes', group: 'Géométrie & BIM', desc: 'Sélection interactive des axes (lignes/polylignes), filtrage strict par calque, tri bâtiment V/H, séquences numériques ou alphabétiques (aperçu 3+3, dépassement > Z, lettres exclues I/O/Q), insertion/mise à jour/remplacement des blocs d’étiquettes avec Dry-Run, tableau QA/QC et exports CSV/JSON.', accent: '#eab308', pinned: true, build: tplGridAxesTagging },
  { id: 'renumber-pt', label: 'Renuméroter repères PT', group: 'Géométrie & BIM', desc: 'Trie les blocs PT- par X, renumérote MARK en PT-201… et exporte le tableau avec horodatage.', accent: '#fbbf24', build: tplRenumberPt },
  { id: 'quantity', label: 'Métré / Quantités BIM', group: 'Géométrie & BIM', desc: 'Calcule linéiques, surfaces et quantités par calque puis exporte vers Excel.', accent: '#38bdf8', build: tplQuantity },
];
const TEMPLATE_CANDIDATES = TEMPLATE_SPECS.map(spec => {
  const built = spec.build();
  return buildTemplateCandidate(spec, built.name, built.nodes, built.edges);
});
const catIcon = (cat: string) => ({
  document: File, selection: Crosshair, reader: Eye, geometry: Shapes, creation: Plus, modification: Wrench,
  layer: Layers, block: Box, annotation: Type, pipeline: Blocks, core: Braces, python: Code, csharp: Cpu,
  excel: FileSpreadsheet, qaqc: ShieldCheck, file: FolderOpen,
} as Record<string, typeof File>)[cat] || File;

/* ---------------- CAD preview ---------------- */
const LIGHT_ENTITY_COLOR: Record<string, string> = {
  '#e2e8f0': '#334155', '#fde047': '#a16207', '#94a3b8': '#475569',
  '#a3e635': '#4d7c0f', '#38bdf8': '#0284c7', '#fb923c': '#c2410c',
  '#f472b6': '#be185d', '#f87171': '#b91c1c', '#34d399': '#047857',
};
function CadPreview({
  entities, layers, highlighted, isLight, tall, extentsMin, extentsMax, units, isLive,
}: {
  entities: CadEnt[];
  layers: LayerRow[];
  highlighted: Set<string>;
  isLight: boolean;
  tall?: boolean;
  extentsMin?: { x: number; y: number } | null;
  extentsMax?: { x: number; y: number } | null;
  units?: string;
  isLive?: boolean;
}) {
  const width = tall ? 460 : 324;
  const height = tall ? 260 : 168;
  const showAnnotations = entities.length <= 160;
  const scene = useMemo(() => buildCadPreviewScene(entities, {
    width, height, padding: 12, highlighted, layers, extentsMin, extentsMax, units, showAnnotations,
  }), [entities, layers, highlighted, width, height, extentsMin, extentsMax, units, showAnnotations]);
  const hasHl = highlighted.size > 0;
  const colorOf = (p: CadPreviewPrimitive) => {
    if (p.highlighted) return 'var(--kjl-accent)';
    return isLight ? (LIGHT_ENTITY_COLOR[p.color.toLowerCase()] || p.color) : p.color;
  };
  const paths = scene.primitives.filter(p => p.kind === 'path');
  const texts = scene.primitives.filter(p => p.kind === 'text');
  const grouped = paths.length > 750;
  const groups: { key: string; d: string; color: string; width: number; opacity: number; dash?: string }[] = [];
  if (grouped) {
    const byKey = new Map<string, { key: string; d: string; color: string; width: number; opacity: number; dash?: string }>();
    for (const p of paths) {
      const color = colorOf(p);
      const opacity = hasHl && !p.highlighted ? 0.28 : 1;
      const widthPx = p.highlighted ? Math.max(2.1, p.strokeWidth) : p.strokeWidth;
      const key = `${color}|${opacity}|${widthPx}|${p.dash || ''}`;
      const existing = byKey.get(key);
      if (existing) existing.d += ` ${p.d || ''}`;
      else byKey.set(key, { key, d: p.d || '', color, width: widthPx, opacity, ...(p.dash ? { dash: p.dash } : {}) });
    }
    groups.push(...byKey.values());
  }
  const gridX = Math.ceil(width / 28);
  const gridY = Math.ceil(height / 28);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet" data-cad-preview={isLive ? 'live' : 'demo'} className={`w-full transition-all duration-200 ${tall ? 'h-[260px]' : 'h-[168px]'}`} onClick={e => e.stopPropagation()}>
      <title>{scene.label}</title>
      <rect width={width} height={height} fill="var(--kjl-cad-bg)" />
      {Array.from({ length: gridX + 1 }).map((_, i) => <line key={`v${i}`} x1={i * 28} y1="0" x2={i * 28} y2={height} stroke="var(--kjl-cad-grid)" strokeWidth="1" />)}
      {Array.from({ length: gridY + 1 }).map((_, i) => <line key={`h${i}`} x1="0" y1={i * 28} x2={width} y2={i * 28} stroke="var(--kjl-cad-grid)" strokeWidth="1" />)}
      <rect x="1.5" y="1.5" width={width - 3} height={height - 3} fill="none" stroke="var(--kjl-cad-frame)" strokeDasharray="5 4" />
      <text x="7" y="12" fill="var(--kjl-cad-label)" fontSize="8" fontFamily="monospace">{scene.label}</text>
      {scene.visibleCount === 0 && (
        <text x={width / 2} y={height / 2} textAnchor="middle" fill="var(--kjl-cad-label)" fontSize="9" fontFamily="monospace">
          {entities.length === 0 ? 'DWG sans entité visible' : 'Entités masquées (calques OFF/gelés)'}
        </text>
      )}
      {grouped ? (
        <>
          {groups.map(g => (
            <path key={g.key} d={g.d} fill="none" stroke={g.color} strokeWidth={g.width} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={g.dash} opacity={g.opacity} />
          ))}
          {texts.map((p, i) => (
            <g key={`${p.handle}-t-${i}`} opacity={hasHl && !p.highlighted ? 0.28 : 1}>
              <title>{p.title}</title>
              <text x={p.x} y={p.y} fill={colorOf(p)} fontSize={p.fontSize} fontFamily="monospace" textAnchor={p.anchor || 'start'} transform={p.rotate ? `rotate(${p.rotate} ${p.x} ${p.y})` : undefined}>{p.text}</text>
            </g>
          ))}
        </>
      ) : (
        scene.primitives.map((p, i) => {
          const color = colorOf(p);
          const opacity = hasHl && !p.highlighted ? 0.28 : 1;
          if (p.kind === 'text') {
            return (
              <g key={`${p.handle}-${i}`} opacity={opacity}>
                <title>{p.title}</title>
                <text x={p.x} y={p.y} fill={color} fontSize={p.fontSize} fontFamily="monospace" textAnchor={p.anchor || 'start'} transform={p.rotate ? `rotate(${p.rotate} ${p.x} ${p.y})` : undefined}>{p.text}</text>
              </g>
            );
          }
          return (
            <g key={`${p.handle}-${i}`} opacity={opacity}>
              <title>{p.title}</title>
              <path d={p.d} fill="none" stroke={color} strokeWidth={p.highlighted ? Math.max(2.1, p.strokeWidth) : p.strokeWidth} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={p.dash} />
            </g>
          );
        })
      )}
    </svg>
  );
}

/* ---------------- UI SHARED CLASSES ---------------- */
const inpCls = 'kjl-input';
const btnPrimary = 'kjl-btn kjl-btn-primary';
const btnGhost = 'kjl-btn kjl-btn-ghost';

/* ---------------- APP ---------------- */
export default function App() {
  const loadInitial = (): Template => {
    try {
      const raw = localStorage.getItem('kjl-workflow-v1');
      if (raw) {
        const wf = JSON.parse(raw) as Template;
        if (Array.isArray(wf.nodes) && wf.nodes.length && wf.nodes.every(n => n && typeof n.id === 'string' && NODE_CATALOG.some(d => d.id === n.defId))) {
          const cleanNodes: WNode[] = wf.nodes.map(n => ({
            ...n,
            x: Number.isFinite(Number(n.x)) ? Number(n.x) : 40,
            y: Number.isFinite(Number(n.y)) ? Number(n.y) : 40,
            breakpoint: Boolean(n.breakpoint),
            params: sanitizeWorkflowParams(n.params),
            bricks: sanitizeWorkflowBricks(n.bricks),
            state: 'idle' as const,
            outputs: {},
            inputs: {},
          }));
          const validIds = new Set(cleanNodes.map(n => n.id));
          return {
            name: typeof wf.name === 'string' && wf.name.trim() ? wf.name.trim().slice(0, 120) : 'Workflow restauré',
            nodes: cleanNodes,
            edges: sanitizeWorkflowEdges(wf.edges, validIds),
          };
        }
      }
    } catch { /* fallback template */ }
    return tplAudit();
  };
  const initial = useRef(loadInitial()).current;
  const [workflowName, setWorkflowName] = useState(initial.name);
  const [nodes, setNodes] = useState<WNode[]>(initial.nodes);
  const [edges, setEdges] = useState<WEdge[]>(initial.edges);
  const [mode, setMode] = useState<Mode>('workflow');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const selectedId = selectedIds.length ? selectedIds[selectedIds.length - 1] : null;
  const setSelectedId = (id: string | null) => setSelectedIds(id ? [id] : []);
  const [canvasTool, setCanvasTool] = useState<'select' | 'pan'>('select');
  const [spacePan, setSpacePan] = useState(false);
  const [selectionBox, setSelectionBox] = useState<{ mode: BoxSelectionMode; rect: WorldRect; count: number } | null>(null);
  const marqueeCleanupRef = useRef<(() => void) | null>(null);
  const [view, setView] = useState({ x: 24, y: 16, k: 0.82 });
  const [search, setSearch] = useState('');
  const [libTab, setLibTab] = useState<'nodes' | 'bricks'>('nodes');
  const [inspTab, setInspTab] = useState<'bricks' | 'params' | 'io'>('bricks');
  const [pipelineNodeId, setPipelineNodeId] = useState<string | null>(null);
  const [brickDropTarget, setBrickDropTarget] = useState<string | null>(null);
  const [showNlp, setShowNlp] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [helpSection, setHelpSection] = useState<HelpSectionId>('guides');
  const [helpGuideId, setHelpGuideId] = useState<string | undefined>(undefined);
  const [activeTourId, setActiveTourId] = useState<HelpTour['id'] | null>(null);
  const [helpProgress, setHelpProgress] = useState<HelpProgress>(() => loadHelpProgress());
  const openHelp = (section: HelpSectionId = 'guides', guideId?: string) => {
    setHelpSection(section);
    setHelpGuideId(guideId);
    setShowHelp(true);
  };
  const toggleGuideRead = (guideId: string) => {
    setHelpProgress(prev => {
      const exists = prev.readGuides.includes(guideId);
      const next: HelpProgress = {
        ...prev,
        readGuides: exists ? prev.readGuides.filter(id => id !== guideId) : [...prev.readGuides, guideId],
      };
      saveHelpProgress(next);
      return next;
    });
  };
  const completeTour = (tourId: HelpTour['id']) => {
    setActiveTourId(null);
    setHelpProgress(prev => {
      if (prev.completedTours.includes(tourId)) return prev;
      const next: HelpProgress = {
        ...prev,
        completedTours: [...prev.completedTours, tourId],
      };
      saveHelpProgress(next);
      return next;
    });
    log('Visite guidée terminée — rouvrez-la à tout moment via Aide (F1).', 'success');
  };
  const resetHelpProgress = () => {
    const next: HelpProgress = { readGuides: [], completedTours: [] };
    setHelpProgress(next);
    saveHelpProgress(next);
  };
  const handleHelpAction = (action: HelpActionId) => {
    if (action === 'open-nlp') { setShowNlp(true); return; }
    if (action === 'open-connector') { setShowConnector(true); return; }
    if (action === 'open-bridge') { setMode('bridge'); return; }
    if (action === 'open-projects') { setShowProjectModal(true); return; }
    if (action === 'open-sim-speed') { setShowTheme(false); setShowTemplates(false); setShowSimSpeed(true); return; }
    if (action === 'open-miner') { setMode('workflow'); setBottomTab('miner'); setIsBottomOpen(true); return; }
    if (action === 'open-twin') { setMode('workflow'); setBottomTab('twin'); setIsBottomOpen(true); return; }
    if (action === 'open-diagnostic') { setMode('workflow'); setBottomTab('diagnostic'); setIsBottomOpen(true); return; }
    if (action === 'open-qa-studio') { setMode('qaqc'); return; }
    if (action === 'open-blocks-studio') { setMode('blocks'); return; }
    if (action === 'open-templates') { setMode('workflow'); setShowTheme(false); setShowSimSpeed(false); setShowTemplates(true); return; }
    if (action === 'fit-view') { setMode('workflow'); fitView(); return; }
    if (action === 'start-tour-welcome' || action === 'start-tour-live' || action === 'start-tour-debug' || action === 'start-tour-smart') {
      setMode('workflow');
      if (action === 'start-tour-welcome') {
        workspacePrefs.update({ leftCollapsed: false, rightCollapsed: false });
        setActiveTourId('welcome');
      } else if (action === 'start-tour-live') {
        setActiveTourId('live-bridge');
      } else if (action === 'start-tour-smart') {
        setActiveTourId('smart');
      } else {
        setActiveTourId('debugger');
      }
    }
  };
  const [liveDocName, setLiveDocName] = useState<string | null>(null);
  const [liveSessions, setLiveSessions] = useState<LiveCadSession[]>([]);
  const [unbridgedProcesses, setUnbridgedProcesses] = useState<UnbridgedCadProcess[]>([]);
  const [installedVersions, setInstalledVersions] = useState<InstalledCadVersion[]>([]);
  const [scanningSessions, setScanningSessions] = useState(false);
  const [switchingSessionKey, setSwitchingSessionKey] = useState<string | null>(null);
  const [showCadManager, setShowCadManager] = useState(false);
  const [cadHostWindows, setCadHostWindows] = useState<boolean | null>(null);
  const [cadFlaskReachable, setCadFlaskReachable] = useState<boolean | null>(null);
  const [launchingCadKey, setLaunchingCadKey] = useState<string | null>(null);
  const [catOpen, setCatOpen] = useState<Record<string, boolean>>({ document: true, selection: true, pipeline: true, reader: true, geometry: true, core: true });
  const [favorites, setFavorites] = useState<Set<string>>(new Set(['pipe.chain', 'sel.advanced', 'cs.bridgeVerify', 'xl.export', 'qa.audit']));
  const [simulation, setSimulation] = useState(true);
  const [connected, setConnected] = useState(false); // true uniquement après vraie réponse HTTP /health (simulated !== true)
  const [activeDoc, setActiveDoc] = useState<{
    name: string; path: string; identity: string; units: string; layout: string; isLive: boolean;
    extentsMin?: { x: number; y: number; z?: number };
    extentsMax?: { x: number; y: number; z?: number };
  }>({
    name: DOCUMENT.name, path: DOCUMENT.path, identity: 'DEMO-9F3C-LOCAL', units: DOCUMENT.units, layout: DOCUMENT.layout, isLive: false,
    extentsMin: DOCUMENT.extentsMin, extentsMax: DOCUMENT.extentsMax,
  });
  const [liveEntityPage, setLiveEntityPage] = useState<{ returned: number; totalMatched: number; truncated: boolean } | null>(null);
  const [showConnector, setShowConnector] = useState(false);
  const [bridgeSettings, setBridgeSettings] = useState<BridgeSettings>(() => {
    try {
      const raw = localStorage.getItem('kjl-autostudio-bridge-settings-v2') || localStorage.getItem('kjl-bridge-settings-v1');
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<BridgeSettings>;
        if (parsed && typeof parsed === 'object') {
          const storedToken = typeof parsed.authToken === 'string' ? parsed.authToken.trim() : '';
          if (storedToken && storedToken.length >= 32 && storedToken !== 'kjl_autostudio_4d7a9c2e8f1b') parsed.authToken = storedToken;
          else delete parsed.authToken;
        }
        return migrateLegacyBridgeSettings(parsed);
      }
    } catch { /* fallback */ }
    return migrateLegacyBridgeSettings({});
  });
  const activePortRef = useRef(bridgeSettings.port);
  activePortRef.current = bridgeSettings.port;
  const discoveryBasePortRef = useRef(
    bridgeSettings.port >= DEFAULT_BRIDGE_PORT && bridgeSettings.port < DEFAULT_BRIDGE_PORT + BRIDGE_PORT_SPAN
      ? DEFAULT_BRIDGE_PORT
      : bridgeSettings.port,
  );
  if (bridgeSettings.port < discoveryBasePortRef.current || bridgeSettings.port >= discoveryBasePortRef.current + BRIDGE_PORT_SPAN) {
    discoveryBasePortRef.current = bridgeSettings.port;
  }
  const uiSwitchGraceUntilRef = useRef(0);
  const refreshSessionsFnRef = useRef<((forceFull?: boolean) => void) | null>(null);
  const [bridgeSummary, setBridgeSummary] = useState<{ verified: boolean; liveVerified: boolean; deployedVersion: string | null; deployedCount: number }>({
    verified: false, liveVerified: false, deployedVersion: null, deployedCount: 0,
  });
  const [bridgeMounted, setBridgeMounted] = useState(false);
  useEffect(() => { if (mode === 'bridge') setBridgeMounted(true); }, [mode]);
  useEffect(() => {
    try {
      localStorage.setItem('kjl-autostudio-bridge-settings-v2', JSON.stringify(bridgeSettings));
    } catch { /* ignore */ }
  }, [bridgeSettings]);
  const activeRelease = ACAD_RELEASES.find(r => r.year === bridgeSettings.activeAcadYear) || ACAD_RELEASES[11];
  const [showCad, setShowCad] = useState(true);
  const [running, setRunning] = useState(false);
  const [bottomTab, setBottomTab] = useState<'console' | 'history' | 'results' | 'issues' | 'diagnostic' | 'twin' | 'miner' | 'stats'>('console');
  const [diagnostics, setDiagnostics] = useState<ExecutionDiagnostic[]>([]);
  const [activeDiagnosticId, setActiveDiagnosticId] = useState<string | null>(null);
  const [twinReport, setTwinReport] = useState<TwinPreflightReport | null>(null);
  const [twinBusy, setTwinBusy] = useState(false);
  const [minerObservations, setMinerObservations] = useState<MinerRunObservation[]>(() => loadMinerObservations());
  useEffect(() => { saveMinerObservations(minerObservations); }, [minerObservations]);
  const minerResult = useMemo(
    () => buildMinerSuggestions({ observations: minerObservations, nodes, edges, selectedId }),
    [minerObservations, nodes, edges, selectedId],
  );
  const selectedMinerNode = useMemo(() => nodes.find(n => n.id === selectedId) || null, [nodes, selectedId]);
  const [workflowVars, setWorkflowVars] = useState<WorkflowVariable[]>(() => loadWorkflowVariables());
  const [subWorkflows, setSubWorkflows] = useState<SubWorkflowDef[]>(() => loadSubWorkflows());
  useEffect(() => { saveWorkflowVariables(workflowVars); }, [workflowVars]);
  useEffect(() => { saveSubWorkflows(subWorkflows); }, [subWorkflows]);
  const [swModal, setSwModal] = useState<
    | { mode: 'create'; nodeIds: string[]; defaultName: string; internalEdgeCount: number; externalEdgeCount: number }
    | { mode: 'rename'; subworkflowId: string; defaultName: string }
    | null
  >(null);
  const [editingSwLibId, setEditingSwLibId] = useState<string | null>(null);
  const [editingSwLibName, setEditingSwLibName] = useState('');
  const [editingSwInsp, setEditingSwInsp] = useState(false);
  const [editingSwInspName, setEditingSwInspName] = useState('');
  const swRenameCancelRef = useRef(false);
  useEffect(() => { setEditingSwInsp(false); }, [selectedId]);
  const [bottomOpen, setBottomOpen] = useState(true);
  const [bridgeBottomOpen, setBridgeBottomOpen] = useState(false);
  const isBottomOpen = mode === 'bridge' ? bridgeBottomOpen : bottomOpen;
  const setIsBottomOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    if (mode === 'bridge') setBridgeBottomOpen(next);
    else setBottomOpen(next);
  };
  const [entities, setEntities] = useState<CadEnt[]>(INITIAL_ENTITIES);
  const [layers, setLayers] = useState<LayerRow[]>(INITIAL_LAYERS);
  const [blocks, setBlocks] = useState<LiveBlockRow[]>([]);
  const twinDocument = useMemo(() => ({
    ...activeDoc,
    extentsMin: activeDoc.isLive ? undefined : DOCUMENT.extentsMin,
    extentsMax: activeDoc.isLive ? undefined : DOCUMENT.extentsMax,
  }), [activeDoc]);
  const twinStale = useMemo(() => {
    if (!twinReport) return false;
    return fingerprintTwinData({ entities, layers, blocks, document: twinDocument }) !== twinReport.snapshotFingerprint;
  }, [twinReport, entities, layers, blocks, twinDocument]);
  const [highlighted, setHighlighted] = useState<Set<string>>(new Set());
  const [excelRows, setExcelRows] = useState<Record<string, string | number>[]>([]);
  const [executions, setExecutions] = useState<ExecRecord[]>([]);
  const theme = useTheme();
  const prefs = useWorkspacePrefs();
  const [showTheme, setShowTheme] = useState(false);
  const [showSimSpeed, setShowSimSpeed] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [hoverHelp, setHoverHelp] = useState<{ nodeId: string; anchor: HoverHelpAnchor } | null>(null);
  const hoverHelpTimerRef = useRef<number | null>(null);
  const [waitingNodeId, setWaitingNodeId] = useState<string | null>(null);
  const [receivingNodeId, setReceivingNodeId] = useState<string | null>(null);
  const [flowingEdgeIds, setFlowingEdgeIds] = useState<Set<string>>(() => new Set());
  const [justStateMap, setJustStateMap] = useState<Record<string, 'success' | 'error'>>({});
  const [autoFollowActive, setAutoFollowActive] = useState(false);
  const [runProgress, setRunProgress] = useState(0);
  const [ctxMenu, setCtxMenu] = useState<CanvasMenuState | null>(null);
  const [logFilter, setLogFilter] = useState<'all' | LogKind>('all');
  const [cadExpanded, setCadExpanded] = useState(false);
  const [canvasSize, setCanvasSize] = useState({ w: 920, h: 560 });
  const [logs, setLogs] = useState<LogLine[]>([
    { id: uid(), time: '—', kind: 'info', msg: `KJL AutoCAD Automation Studio v3.0 · plugin dédié KJLAutomationStudioBridge (id: kjl-automation-studio-bridge, port 5280, cmd: KJLASTUDIO_*)` },
    { id: uid(), time: '—', kind: 'info', msg: 'Mode initial : démo locale (aucun faux « connecté »). Passez en « Bridge Réel (Live) » et lancez les 12 tests HTTP réels pour vérifier l’identité unique du plugin.' },
    { id: uid(), time: '—', kind: 'info', msg: 'Astuce : clic droit sur le canvas ou un nœud pour le menu rapide · Ctrl+K pour l’assistant NLP · F pour ajuster la vue.' },
  ]);
  const [qaProfiles, setQaProfiles] = useState<QaProfile[]>(() => loadAllQaProfiles());
  const [activeQaProfileId, setActiveQaProfileId] = useState<string>(() => loadActiveQaProfileId());
  const [businessRules, setBusinessRules] = useState<BusinessRule[]>(() => loadBusinessRules());
  useEffect(() => { saveBusinessRules(businessRules); }, [businessRules]);
  const [batchConfig, setBatchConfig] = useState<BatchJobConfig>(() => {
    try {
      const raw = localStorage.getItem('kjl-batch-config-v1');
      if (raw) {
        const p = JSON.parse(raw) as Partial<BatchJobConfig>;
        if (p && typeof p === 'object') return { ...DEFAULT_BATCH_JOB_CONFIG, ...p };
      }
    } catch { /* ignore */ }
    return { ...DEFAULT_BATCH_JOB_CONFIG };
  });
  useEffect(() => {
    try { localStorage.setItem('kjl-batch-config-v1', JSON.stringify(batchConfig)); } catch { /* quota */ }
  }, [batchConfig]);
  const [projectSnapshots, setProjectSnapshots] = useState<ProjectSnapshotRecord[]>(() => listProjectSnapshots());
  const [showProjectModal, setShowProjectModal] = useState(false);
  const [debugState, setDebugState] = useState<DebugState>('idle');
  const [pausedNodeId, setPausedNodeId] = useState<string | null>(null);
  const [pausedReason, setPausedReason] = useState<'step' | 'breakpoint' | null>(null);
  const [debugQueueIds, setDebugQueueIds] = useState<string[]>([]);
  const debugResumeRef = useRef<((choice: 'step' | 'continue' | 'stop') => void) | null>(null);
  const [savedAt, setSavedAt] = useState<string>('autosave activé');
  const [wire, setWire] = useState<{ from: string; fromPort: string; x: number; y: number } | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const justTimersRef = useRef<Record<string, number>>({});
  const followTimerRef = useRef<number | null>(null);
  const undoStack = useRef<string[]>([]); const redoStack = useRef<string[]>([]);
  const [, setHistTick] = useState(0);

  useEffect(() => () => {
    Object.values(justTimersRef.current).forEach(t => window.clearTimeout(t));
    if (followTimerRef.current !== null) window.clearTimeout(followTimerRef.current);
    if (hoverHelpTimerRef.current !== null) window.clearTimeout(hoverHelpTimerRef.current);
  }, []);

  const clearHoverHelpTimer = () => {
    if (hoverHelpTimerRef.current !== null) {
      window.clearTimeout(hoverHelpTimerRef.current);
      hoverHelpTimerRef.current = null;
    }
  };
  const hideHoverHelp = () => {
    clearHoverHelpTimer();
    setHoverHelp(null);
  };
  const scheduleHoverHelp = (e: React.MouseEvent, nodeId: string) => {
    clearHoverHelpTimer();
    const target = e.currentTarget as HTMLElement;
    const rect = target.getBoundingClientRect();
    hoverHelpTimerRef.current = window.setTimeout(() => {
      hoverHelpTimerRef.current = null;
      setHoverHelp({ nodeId, anchor: { left: rect.left, top: rect.top, width: rect.width, height: rect.height } });
    }, 380);
  };
  useEffect(() => { hideHoverHelp(); }, [draggingId, view.x, view.y, view.k]);

  const triggerJustState = (nodeId: string, kind: 'success' | 'error') => {
    if (!prefsRef.current.smartAnimations || prefsRef.current.motion === 'reduced') return;
    const prev = justTimersRef.current[nodeId];
    if (prev !== undefined) window.clearTimeout(prev);
    setJustStateMap(m => ({ ...m, [nodeId]: kind }));
    justTimersRef.current[nodeId] = window.setTimeout(() => {
      setJustStateMap(m => {
        if (!(nodeId in m)) return m;
        const next = { ...m };
        delete next[nodeId];
        return next;
      });
      delete justTimersRef.current[nodeId];
    }, 680);
  };

  const smoothEnsureNodeVisible = (node: WNode) => {
    if (!prefsRef.current.followActiveNode) return;
    const r = canvasRef.current?.getBoundingClientRect();
    if (!r || r.width < 200 || r.height < 160) return;
    const v = viewRef.current;
    const nh = nodeHeight(node);
    const sx1 = node.x * v.k + v.x;
    const sy1 = node.y * v.k + v.y;
    const sx2 = (node.x + NODE_W) * v.k + v.x;
    const sy2 = (node.y + nh) * v.k + v.y;
    const marginX = 72;
    const marginTop = 68;
    const marginBottom = 110;
    if (sx1 >= marginX && sx2 <= r.width - marginX && sy1 >= marginTop && sy2 <= r.height - marginBottom) {
      return;
    }
    const cx = node.x + NODE_W / 2;
    const cy = node.y + nh / 2;
    setAutoFollowActive(true);
    setView(prev => ({
      ...prev,
      x: Math.round(r.width / 2 - cx * prev.k),
      y: Math.round(r.height / 2 - cy * prev.k - 16),
    }));
    if (followTimerRef.current !== null) window.clearTimeout(followTimerRef.current);
    followTimerRef.current = window.setTimeout(() => {
      setAutoFollowActive(false);
      followTimerRef.current = null;
    }, 520);
  };

  const log = (msg: string, kind: LogKind = 'info') => {
    const time = new Date().toLocaleTimeString('fr-FR', { hour12: false });
    setLogs(ls => [...ls.slice(-260), { id: uid(), time, kind, msg }]);
    if (kind === 'error' || kind === 'success') toastService.push(msg, kind);
    else if (kind === 'warn' && /refus|annul|bloqué|échou/i.test(msg)) toastService.push(msg, 'warn');
  };
  useEffect(() => {
    const el = canvasRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(entries => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 0 && r.height > 0) setCanvasSize({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [mode]);
  useEffect(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [logs, bottomTab, logFilter]);
  // Inspecteur droit déployable : s'ouvre automatiquement à la sélection d'un nœud unique.
  useEffect(() => {
    if (selectedIds.length === 1 && mode === 'workflow' && prefs.rightCollapsed) {
      workspacePrefs.update({ rightCollapsed: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIds, mode]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const editing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setShowNlp(v => !v); return; }
      if (e.key === 'F1') { e.preventDefault(); setShowHelp(v => !v); return; }
      if (!editing && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === '?') { e.preventDefault(); setShowHelp(v => !v); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (mode !== 'workflow' || e.code !== 'Space') return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      setSpacePan(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePan(false);
    };
    const onBlur = () => setSpacePan(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      marqueeCleanupRef.current?.();
    };
  }, [mode]);
  // Surveillance temps réel multi-sessions (détection AutoCAD ⇄ Studio + sync DWG automatique).
  useEffect(() => {
    if (bridgeSettings.runMode !== 'live' || mode === 'bridge') {
      if (bridgeSettings.runMode !== 'live') {
        setLiveSessions([]);
        setUnbridgedProcesses([]);
      }
      refreshSessionsFnRef.current = null;
      return;
    }
    let alive = true;
    let inFlight = false;
    let prevStatusKey = '';
    let lastSyncedKey = '';
    let lastSyncAt = 0;
    let tickCount = 0;
    let knownPorts: number[] = [];
    const lastActivityByPort = new Map<number, number>();

    const probe = async (forceFull = false) => {
      if (!alive || inFlight) return;
      if (!forceFull && typeof document !== 'undefined' && document.hidden) return;
      inFlight = true;
      if (forceFull) setScanningSessions(true);
      try {
        const viaFlask = Boolean(bridgeSettings.viaFlask);
        const basePort = discoveryBasePortRef.current;
        const doFull = forceFull || viaFlask || tickCount % 4 === 0 || knownPorts.length === 0;
        tickCount++;
        const ports = doFull
          ? undefined
          : Array.from(new Set([basePort, activePortRef.current, ...knownPorts]));

        const disc = await discoverLiveSessions(bridgeSettings, viaFlask, {
          basePort,
          ports,
          timeoutMs: forceFull ? 1600 : 1000,
          force: forceFull,
          skipDirectRangeScan: viaFlask,
        });
        if (!alive) return;

        const sessions = disc.sessions;
        knownPorts = sessions.map(s => s.port);
        const flaskUnavailable = disc.flaskReachable === false;
        if (!(flaskUnavailable && viaFlask)) setLiveSessions(sessions);
        if (!flaskUnavailable) setUnbridgedProcesses(disc.unbridgedProcesses);
        if (disc.inventoryAvailable) setInstalledVersions(disc.installedVersions);
        if (typeof disc.windows === 'boolean') setCadHostWindows(disc.windows);
        if (typeof disc.flaskReachable === 'boolean') setCadFlaskReachable(disc.flaskReachable);

        if (sessions.length === 0) {
          setConnected(false);
          setLiveDocName(null);
          setLiveEntityPage(null);
          const conflict = disc.conflicts[0];
          const unbCount = disc.unbridgedProcesses.length;
          const nextKey = conflict
            ? `conflict:${conflict.port}:${conflict.appId}`
            : unbCount > 0
              ? `unbridged:${disc.unbridgedProcesses.map(p => p.pid).join(',')}`
              : 'down';
          if (nextKey !== prevStatusKey) {
            prevStatusKey = nextKey;
            if (conflict) {
              log(`Conflit de plugin sur :${conflict.port} — ${conflict.service || '?'} (${conflict.appId || '?'}) détecté au lieu de ${bridgeSettings.bundleName} !`, 'error');
            } else if (unbCount > 0) {
              log(`${unbCount} fenêtre(s) AutoCAD ouverte(s) sans Bridge détectée(s) — cliquez « Déployer → » ou tapez ${bridgeSettings.commandPrefix || 'KJLASTUDIO_'}START dans AutoCAD.`, 'warn');
            } else {
              log(`Bridge dédié injoignable sur 127.0.0.1:${basePort}–${Math.min(65535, basePort + BRIDGE_PORT_SPAN - 1)} (surveillance temps réel)`, 'warn');
            }
          }
          return;
        }

        const now = Date.now();
        let currentPort = activePortRef.current;
        let activeSess = sessions.find(s => s.port === currentPort);

        if (now >= uiSwitchGraceUntilRef.current) {
          // 1. Une autre session AutoCAD est passée au premier plan sous Windows
          const fgOther = sessions.find(s => s.isForeground && s.port !== currentPort);
          // 2. Ou une autre session vient d'enregistrer une activation de document plus récente
          let recentOther: LiveCadSession | undefined;
          let maxNewTs = -1;
          for (const s of sessions) {
            const prevTs = lastActivityByPort.get(s.port);
            if (s.port !== currentPort && prevTs !== undefined && s.lastActivityUtcMs > prevTs && s.lastActivityUtcMs > maxNewTs) {
              maxNewTs = s.lastActivityUtcMs;
              recentOther = s;
            }
          }
          const autoSwitchedTo = (!activeSess ? sessions[0] : (fgOther || recentOther));
          if (autoSwitchedTo && autoSwitchedTo.port !== currentPort) {
            activeSess = autoSwitchedTo;
            currentPort = autoSwitchedTo.port;
            activePortRef.current = currentPort;
            setBridgeSettings(s => ({
              ...s,
              port: autoSwitchedTo.port,
              ...(autoSwitchedTo.year ? { activeAcadYear: autoSwitchedTo.year } : {}),
            }));
            log(
              `Bascule temps réel depuis AutoCAD → ${autoSwitchedTo.year ? `AutoCAD ${autoSwitchedTo.year}` : autoSwitchedTo.target} (PID ${autoSwitchedTo.pid} · :${autoSwitchedTo.port})${autoSwitchedTo.activeDocument ? ` · ${autoSwitchedTo.activeDocument}` : ''}`,
              'info',
            );
          }
        }

        for (const s of sessions) {
          lastActivityByPort.set(s.port, s.lastActivityUtcMs);
        }

        const chosen = activeSess || sessions[0];
        const liveReady = !chosen.authFailed;
        setConnected(liveReady);
        setLiveDocName(liveReady ? chosen.activeDocument : null);

        const statusKey = chosen.authFailed
          ? `auth-401:${chosen.port}`
          : `up:${chosen.port}:${chosen.activeDocument ?? '-'}`;
        if (statusKey !== prevStatusKey) {
          prevStatusKey = statusKey;
          if (chosen.authFailed) {
            log(`${chosen.service} détecté (v${chosen.version || '?'} · PID ${chosen.pid} · :${chosen.port}) mais jeton ${bridgeSettings.authHeader || 'X-KJL-Studio-Token'} refusé (401 UNAUTHORIZED) — relancez « npm run dev » ou tapez ${bridgeSettings.commandPrefix || 'KJLASTUDIO_'}RESTART dans AutoCAD.`, 'error');
          } else {
            log(`${chosen.service} v${chosen.version || '?'} (PID ${chosen.pid} · :${chosen.port}) — ${chosen.activeDocument ? `document actif : ${chosen.activeDocument}` : 'aucun DWG ouvert'}`, 'info');
          }
        }

        const syncKey = `${chosen.port}|${chosen.activeDocument ?? ''}|${chosen.activeIdentity ?? ''}`;
        if (liveReady && chosen.activeDocument && (syncKey !== lastSyncedKey || (forceFull && Date.now() - lastSyncAt > 2500))) {
          const scopedSettings: BridgeSettings = { ...bridgeSettings, port: chosen.port };
          const snapRes = await syncDocumentFromLiveBridge(scopedSettings, viaFlask);
          if (alive && snapRes.ok) {
            lastSyncedKey = syncKey;
            lastSyncAt = Date.now();
            setEntities(snapRes.snapshot.entities);
            setLayers(snapRes.snapshot.layers);
            setBlocks(snapRes.snapshot.blocks);
            setLiveEntityPage(snapRes.snapshot.entityPage ?? {
              returned: snapRes.snapshot.entities.length,
              totalMatched: snapRes.snapshot.entities.length,
              truncated: false,
            });
            setActiveDoc({ ...snapRes.snapshot.document, isLive: true });
            log(`DWG actif synchronisé (${chosen.year ? `AutoCAD ${chosen.year}` : `:${chosen.port}`}) : ${snapRes.snapshot.document.name} (${snapRes.snapshot.entities.length} ent., ${snapRes.snapshot.layers.length} calques, ${snapRes.snapshot.blocks.length} blocs)`, 'success');
          }
        }
      } finally {
        inFlight = false;
        if (alive && forceFull) setScanningSessions(false);
      }
    };

    refreshSessionsFnRef.current = (forceFull = true) => { void probe(forceFull); };
    const onWindowFocus = () => {
      if (typeof document === 'undefined' || !document.hidden) {
        void probe(true);
      }
    };
    window.addEventListener('focus', onWindowFocus);
    document.addEventListener('visibilitychange', onWindowFocus);

    void probe(true);
    const t = window.setInterval(() => { void probe(false); }, 1200);
    return () => {
      alive = false;
      refreshSessionsFnRef.current = null;
      window.removeEventListener('focus', onWindowFocus);
      document.removeEventListener('visibilitychange', onWindowFocus);
      window.clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bridgeSettings.runMode, bridgeSettings.viaFlask, bridgeSettings.flaskPort, bridgeSettings.authToken, bridgeSettings.authHeader, bridgeSettings.bundleName, bridgeSettings.appId, mode]);
  useEffect(() => {
    const t = window.setTimeout(() => {
      try { localStorage.setItem('kjl-workflow-v1', JSON.stringify({ name: workflowName, nodes, edges })); setSavedAt('Enregistré · ' + new Date().toLocaleTimeString('fr-FR', { hour12: false })); } catch { /* stockage plein */ }
    }, 700);
    return () => window.clearTimeout(t);
  }, [nodes, edges, workflowName]);

  const snapshot = () => JSON.stringify({ nodes, edges });
  const pushHistory = () => { undoStack.current.push(snapshot()); if (undoStack.current.length > 60) undoStack.current.shift(); redoStack.current = []; setHistTick(t => t + 1); };
  const applySnap = (s: string) => { const wf = JSON.parse(s) as Template; setNodes(wf.nodes); setEdges(wf.edges); setSelectedId(null); };
  const undo = () => { const prev = undoStack.current.pop(); if (!prev) return; redoStack.current.push(snapshot()); applySnap(prev); setHistTick(t => t + 1); };
  const redo = () => { const nxt = redoStack.current.pop(); if (!nxt) return; undoStack.current.push(snapshot()); applySnap(nxt); setHistTick(t => t + 1); };

  const selected = selectedIds.length === 1 ? (nodes.find(n => n.id === selectedIds[0]) || null) : null;
  const selDef: NodeDef | null = selected ? nodeDef(selected.defId) : null;
  const selVariants = selDef?.variants || [];
  const selVariantId = selected && selDef ? (catalogService.findMatchingVariant(selected.defId, selected.params || {})?.id || '') : '';
  const selParamIssues = selected && selDef ? catalogService.validateNodeParams(selected.defId, selected.params || {}).issues : [];
  const selIssueByKey = new Map(selParamIssues.map(i => [i.paramKey, i]));

  const availableBlockOptions = useMemo(
    () => buildAvailableBlockOptions({ blocks, entities, isLive: bridgeSettings.runMode === 'live' }),
    [blocks, entities, bridgeSettings.runMode],
  );
  const availableLayerOptions = useMemo(
    () => buildAvailableLayerOptions({ layers, entities, isLive: bridgeSettings.runMode === 'live' }),
    [layers, entities, bridgeSettings.runMode],
  );
  const availableTypeOptions = useMemo(
    () => buildAvailableTypeOptions({ entities, isLive: bridgeSettings.runMode === 'live' }),
    [entities, bridgeSettings.runMode],
  );
  const availableMarkOptions = useMemo(
    () => buildAvailableMarkOptions({ entities, isLive: bridgeSettings.runMode === 'live' }),
    [entities, bridgeSettings.runMode],
  );
  const cadSelectorCtx = useMemo<CadSelectorContext>(() => ({
    layerOptions: availableLayerOptions,
    blockOptions: blockOptionsToTargetOptions(availableBlockOptions),
    typeOptions: availableTypeOptions,
    markOptions: availableMarkOptions,
    isLive: bridgeSettings.runMode === 'live',
    connected,
    onRefreshLive: bridgeSettings.runMode === 'live' ? () => syncLiveDwg() : undefined,
  }), [availableLayerOptions, availableBlockOptions, availableTypeOptions, availableMarkOptions, bridgeSettings.runMode, connected]);

  /* ----- workflow mutations ----- */
  const addNode = (defId: string, wx: number, wy: number) => {
    pushHistory();
    const n = makeNode(defId, Math.round(wx), Math.round(wy));
    if (defId === 'block.count' && availableBlockOptions.length > 0) {
      const curName = String(n.params.blockName || '').trim().toLowerCase();
      if (!availableBlockOptions.some(b => b.name.toLowerCase() === curName)) {
        n.params.blockName = availableBlockOptions[0].name;
      }
    }
    setNodes(ns => [...ns, n]); setSelectedId(n.id);
    log(`Nœud ajouté : ${nodeDef(defId).code}`, 'node');
    return n;
  };
  const deleteNodes = (ids: string[]) => {
    if (!ids.length) return;
    const idSet = new Set(ids);
    pushHistory();
    setNodes(ns => ns.filter(n => !idSet.has(n.id)));
    setEdges(es => es.filter(e => !idSet.has(e.from) && !idSet.has(e.to)));
    setSelectedIds(prev => prev.filter(id => !idSet.has(id)));
    log(ids.length > 1 ? `${ids.length} nœuds supprimés (et leurs connexions)` : 'Nœud supprimé (et ses connexions)');
  };
  const deleteNode = (id: string) => deleteNodes([id]);
  const duplicateNodes = (list: WNode[]) => {
    if (!list.length) return;
    pushHistory();
    const idMap = new Map<string, string>();
    const created = list.map(n => {
      const clonedBricks = (n.bricks || []).map(b => ({ ...b, id: 'brk_' + uid(), params: { ...b.params } }));
      const c = makeNode(n.defId, n.x + 36, n.y + 36, { ...n.params }, clonedBricks);
      idMap.set(n.id, c.id);
      return c;
    });
    const internalEdges = edges
      .filter(e => idMap.has(e.from) && idMap.has(e.to))
      .map(e => ({ ...e, id: uid(), from: idMap.get(e.from)!, to: idMap.get(e.to)! }));
    setNodes(ns => [...ns, ...created]);
    if (internalEdges.length) setEdges(es => [...es, ...internalEdges]);
    setSelectedIds(created.map(c => c.id));
    log(created.length > 1 ? `${created.length} nœuds dupliqués` : `Nœud dupliqué : ${nodeDef(list[0].defId).code}`);
  };
  const duplicateNode = (n: WNode) => duplicateNodes([n]);
  const renameSubWorkflowById = (swId: string, rawName: string, opts?: { silent?: boolean }) => {
    const trimmed = rawName.trim();
    if (!trimmed) return false;
    const existing = subWorkflows.find(x => x.id === swId);
    if (existing && existing.name === trimmed) return true;
    setSubWorkflows(prev => renameSubWorkflow(prev, swId, trimmed));
    setNodes(prev => prev.map(n => (
      n.defId === 'core.subworkflow' && String(n.params?.subworkflowId || '') === swId
        ? { ...n, params: { ...n.params, label: trimmed } }
        : n
    )));
    if (!opts?.silent) log(`Sous-workflow renommé en « ${trimmed} ».`, 'success');
    return true;
  };
  const openCompactSubWorkflowModal = (nodeIds: string[]) => {
    const selNodes = nodes.filter(n => nodeIds.includes(n.id));
    if (selNodes.length < 2) return;
    const idSet = new Set(selNodes.map(n => n.id));
    const internalEdgeCount = edges.filter(e => idSet.has(e.from) && idSet.has(e.to)).length;
    const externalEdgeCount = edges.filter(e => (idSet.has(e.from) && !idSet.has(e.to)) || (!idSet.has(e.from) && idSet.has(e.to))).length;
    const defaultName = `Sous-workflow ${subWorkflows.length + 1}`;
    setSwModal({ mode: 'create', nodeIds: selNodes.map(n => n.id), defaultName, internalEdgeCount, externalEdgeCount });
  };
  const executeCompactSubWorkflow = (nodeIds: string[], name: string, description: string) => {
    const selNodes = nodes.filter(n => nodeIds.includes(n.id));
    if (selNodes.length < 2) return;
    pushHistory();
    const res = createSubWorkflowFromSelection(selNodes, edges, name, description || undefined);
    setSubWorkflows(prev => [...prev, res.def]);
    const idSet = new Set(selNodes.map(n => n.id));
    const newNodeId = `n_${uid()}`;
    const swNode: WNode = {
      id: newNodeId,
      defId: 'core.subworkflow',
      x: workspacePrefs.snap(res.centerX),
      y: workspacePrefs.snap(res.centerY),
      params: { subworkflowId: res.def.id, label: res.def.name },
      state: 'idle',
      inputs: {},
      outputs: {},
    };
    const keptEdges = edges.filter(e => !idSet.has(e.from) && !idSet.has(e.to));
    const seenIn = new Set<string>();
    const boundaryIn: WEdge[] = [];
    for (const e of res.incomingEdges) {
      const k = `${e.from}:${e.fromPort}`;
      if (seenIn.has(k)) continue;
      seenIn.add(k);
      boundaryIn.push({ id: `e_${uid()}`, from: e.from, fromPort: e.fromPort, to: newNodeId, toPort: 'input' });
    }
    const seenOut = new Set<string>();
    const boundaryOut: WEdge[] = [];
    for (const e of res.outgoingEdges) {
      const k = `${e.to}:${e.toPort}`;
      if (seenOut.has(k)) continue;
      seenOut.add(k);
      boundaryOut.push({ id: `e_${uid()}`, from: newNodeId, fromPort: 'result', to: e.to, toPort: e.toPort });
    }
    setNodes(prev => [...prev.filter(n => !idSet.has(n.id)), swNode]);
    setEdges([...keptEdges, ...boundaryIn, ...boundaryOut]);
    setSelectedIds([newNodeId]);
    log(`${selNodes.length} nœuds compactés en « ${res.def.name} » (réutilisable depuis la bibliothèque).`, 'success');
  };
  const uncompactSubWorkflowNodes = (wrapperIds: string[]) => {
    const wrappers = nodes.filter(n => wrapperIds.includes(n.id) && n.defId === 'core.subworkflow');
    if (!wrappers.length) return;
    const resolvePort = (defId: string, dir: 'in' | 'out') => {
      const d = nodeDef(defId);
      return dir === 'in' ? d.ins[0]?.name : d.outs[0]?.name;
    };
    const validPairs: { wrapper: WNode; sw: SubWorkflowDef }[] = [];
    let missingCount = 0;
    for (const wrapper of wrappers) {
      const swId = String(wrapper.params?.subworkflowId || '');
      const sw = subWorkflows.find(x => x.id === swId);
      if (sw) validPairs.push({ wrapper, sw });
      else missingCount += 1;
    }
    if (!validPairs.length) {
      log('Sous-workflow introuvable — impossible de décompacter.', 'error');
      return;
    }
    pushHistory();
    let nextNodes = [...nodes];
    let nextEdges = [...edges];
    const restoredIds: string[] = [];
    let totalReconnected = 0;
    for (const { wrapper, sw } of validPairs) {
      const expanded = expandSubWorkflowInstance(sw, wrapper.x, wrapper.y, uid, { centerOnOrigin: true });
      const snappedNodes = expanded.nodes.map(rn => ({
        ...rn,
        x: workspacePrefs.snap(rn.x),
        y: workspacePrefs.snap(rn.y),
      }));
      const reconnected = reconnectSubWorkflowBoundaryEdges(
        nextEdges,
        wrapper.id,
        { ...expanded, nodes: snappedNodes },
        uid,
        resolvePort,
      );
      nextNodes = [...nextNodes.filter(x => x.id !== wrapper.id), ...snappedNodes];
      nextEdges = reconnected.edges;
      restoredIds.push(...snappedNodes.map(x => x.id));
      totalReconnected += reconnected.reconnectedIn + reconnected.reconnectedOut;
    }
    setNodes(nextNodes);
    setEdges(nextEdges);
    setSelectedIds(restoredIds);
    const labelSummary = validPairs.length === 1
      ? `« ${validPairs[0].sw.name} »`
      : `${validPairs.length} sous-workflows`;
    const linkInfo = totalReconnected > 0 ? ` · ${totalReconnected} lien${totalReconnected > 1 ? 's' : ''} externe${totalReconnected > 1 ? 's' : ''} reconnecté${totalReconnected > 1 ? 's' : ''}` : '';
    const missInfo = missingCount > 0 ? ` (${missingCount} introuvable${missingCount > 1 ? 's' : ''} ignoré${missingCount > 1 ? 's' : ''})` : '';
    log(`${labelSummary} décompacté${validPairs.length > 1 ? 's' : ''} (${restoredIds.length} nœuds restaurés${linkInfo})${missInfo}.`, missingCount > 0 ? 'warn' : 'success');
  };
  const uncompactSubWorkflowNode = (wrapperNodeId: string) => uncompactSubWorkflowNodes([wrapperNodeId]);
  const applyVariant = (id: string, variantId: string) => {
    const target = nodes.find(n => n.id === id);
    if (!target) return;
    const variant = catalogService.getVariant(target.defId, variantId);
    if (!variant) return;
    pushHistory();
    setNodes(ns => ns.map(n => n.id === id ? { ...n, params: { ...n.params, ...variant.overrides }, state: n.state === 'success' ? 'ready' : n.state } : n));
    log(`Variante « ${variant.label} » appliquée sur ${nodeDef(target.defId).name}`, 'success');
  };
  const updateParam = (id: string, key: string, val: string | number | boolean) => {
    const target = nodes.find(n => n.id === id);
    if (target?.defId === 'core.subworkflow' && key === 'label' && typeof val === 'string') {
      const swId = String(target.params?.subworkflowId || '');
      const trimmed = val.trim();
      setNodes(ns => ns.map(n => {
        if (n.id === id) return { ...n, params: { ...n.params, label: val }, state: n.state === 'success' ? 'ready' : n.state };
        if (swId && trimmed && n.defId === 'core.subworkflow' && String(n.params?.subworkflowId || '') === swId) {
          return { ...n, params: { ...n.params, label: trimmed } };
        }
        return n;
      }));
      if (swId && trimmed) {
        setSubWorkflows(prev => renameSubWorkflow(prev, swId, trimmed));
      }
      return;
    }
    setNodes(ns => ns.map(n => n.id === id ? { ...n, params: { ...n.params, [key]: val }, state: n.state === 'success' ? 'ready' : n.state } : n));
  };
  const updateParams = (id: string, patch: Record<string, string | number | boolean>) => {
    setNodes(ns => ns.map(n => n.id === id ? { ...n, params: { ...n.params, ...patch }, state: n.state === 'success' ? 'ready' : n.state } : n));
  };
  const updateBricks = (id: string, bricks: NodeBrick[]) => {
    pushHistory();
    setNodes(ns => ns.map(n => n.id === id ? { ...n, bricks, state: n.state === 'success' ? 'ready' : n.state } : n));
  };
  const attachBrickToNode = (nodeId: string, brickId: string) => {
    const bd = brickDef(brickId); if (!bd) return;
    pushHistory();
    const nb = makeBrick(brickId);
    setNodes(ns => ns.map(n => n.id === nodeId ? { ...n, bricks: [...(n.bricks || []), nb], bricksCollapsed: false, state: n.state === 'success' ? 'ready' : n.state } : n));
    setSelectedId(nodeId); setInspTab('bricks');
    log(`Brique [${bd.key}] ${bd.name} attachée au nœud`, 'node');
  };
  const applyMinerSuggestion = (suggestion: MinerSuggestion) => {
    const action = suggestion.action;
    if (action.type === 'add-node') {
      const anchor = nodes.find(n => n.id === action.anchorNodeId);
      if (!anchor || !NODE_CATALOG.some(d => d.id === action.defId)) {
        log('Suggestion ignorée : nœud ou définition introuvable.', 'warn');
        return;
      }
      pushHistory();
      const outgoing = edges.filter(e => e.from === anchor.id).length;
      const created = makeNode(action.defId, anchor.x + NODE_W + 72, anchor.y + outgoing * 26, action.params);
      setNodes(ns => [...ns, created]);
      setEdges(es => [...es, E(anchor.id, action.fromPort, created.id, action.toPort)]);
      setSelectedId(created.id);
      setMode('workflow');
      workspacePrefs.update({ rightCollapsed: false });
      log(`Workflow Miner : ${nodeDef(action.defId).code} ajouté après ${nodeDef(anchor.defId).code}`, 'success');
      return;
    }
    if (action.type === 'add-brick') {
      const target = nodes.find(n => n.id === action.nodeId);
      const bd = brickDef(action.brickId);
      if (!target || !bd) {
        log('Suggestion ignorée : nœud ou brique introuvable.', 'warn');
        return;
      }
      if ((target.bricks || []).some(b => b.brickId === action.brickId)) {
        log(`Workflow Miner : la brique [${bd.key}] ${bd.name} est déjà attachée.`, 'info');
        return;
      }
      pushHistory();
      const nb = makeBrick(action.brickId, action.params);
      setNodes(ns => ns.map(n => n.id === target.id
        ? { ...n, bricks: [...(n.bricks || []), nb], bricksCollapsed: false, state: n.state === 'success' ? 'ready' : n.state }
        : n));
      setSelectedId(target.id);
      setInspTab('bricks');
      setMode('workflow');
      workspacePrefs.update({ rightCollapsed: false });
      log(`Workflow Miner : brique [${bd.key}] ${bd.name} attachée à ${nodeDef(target.defId).code}`, 'success');
      return;
    }
    if (action.type === 'add-chain') {
      if (!action.steps.length) return;
      const missing = action.steps.find(step => !NODE_CATALOG.some(d => d.id === step.defId));
      if (missing) {
        log(`Suggestion ignorée : définition inconnue (${missing.defId}).`, 'warn');
        return;
      }
      const anchor = action.anchorNodeId ? nodes.find(n => n.id === action.anchorNodeId) : undefined;
      if (action.anchorNodeId && !anchor) {
        log('Suggestion ignorée : nœud d’ancrage introuvable.', 'warn');
        return;
      }
      let baseX = 60;
      let baseY = 80;
      if (anchor) {
        baseX = anchor.x + NODE_W + 72;
        baseY = anchor.y;
      } else if (nodes.length) {
        baseX = Math.min(...nodes.map(n => n.x));
        baseY = Math.max(...nodes.map(n => n.y + nodeHeight(n))) + 56;
      }
      const created: WNode[] = action.steps.map((step, idx) => {
        const bricks = (step.bricks || [])
          .filter(b => brickDef(b.brickId))
          .map(b => makeBrick(b.brickId, b.params));
        return makeNode(step.defId, baseX + idx * (NODE_W + 64), baseY, step.params, bricks);
      });
      const createdIds = created.map(n => n.id);
      const newEdges: WEdge[] = [];
      if (anchor && action.anchorLink) {
        newEdges.push(E(anchor.id, action.anchorLink.fromPort, createdIds[0], action.anchorLink.toPort));
      }
      for (const link of action.links) {
        const fromId = createdIds[link.fromIndex];
        const toId = createdIds[link.toIndex];
        if (fromId && toId) newEdges.push(E(fromId, link.fromPort, toId, link.toPort));
      }
      pushHistory();
      setNodes(ns => [...ns, ...created]);
      setEdges(es => [...es, ...newEdges]);
      setSelectedId(createdIds[0]);
      setMode('workflow');
      workspacePrefs.update({ rightCollapsed: false });
      if (anchor) smoothEnsureNodeVisible(anchor);
      const codes = created.map(n => nodeDef(n.defId).code).join(' → ');
      log(`Workflow Miner : chaîne de ${created.length} nœud(s) ajoutée (${codes})`, 'success');
    }
  };
  const clearMinerLearning = async () => {
    if (!minerObservations.length) return;
    const accepted = await dialogService.confirm({
      title: 'Effacer l’apprentissage du Workflow Miner ?',
      message: `${minerObservations.length} exécution(s) locale(s) seront oubliées.`,
      detail: 'Les workflows, briques et réglages existants ne sont pas modifiés. Les suggestions intégrées resteront disponibles.',
      confirmLabel: 'Effacer l’apprentissage',
      cancelLabel: 'Annuler',
      tone: 'warning',
    });
    if (!accepted) return;
    clearStoredMinerObservations();
    setMinerObservations([]);
    log('Workflow Miner : apprentissage local effacé.', 'info');
  };
  const toggleNodeBrick = (nodeId: string, brickInstanceId: string) => {
    setNodes(ns => ns.map(n => n.id === nodeId ? { ...n, bricks: (n.bricks || []).map(b => b.id === brickInstanceId ? { ...b, enabled: !b.enabled } : b), state: n.state === 'success' ? 'ready' : n.state } : n));
  };
  const applyLiveDwgSnapshot = (snap: LiveDwgSnapshot) => {
    setEntities(snap.entities);
    setLayers(snap.layers);
    setBlocks(snap.blocks);
    setLiveDocName(snap.document.name);
    setLiveEntityPage(snap.entityPage ?? {
      returned: snap.entities.length,
      totalMatched: snap.entities.length,
      truncated: false,
    });
    setActiveDoc({ ...snap.document, isLive: true });
    setConnected(true);
  };
  const syncLiveDwg = async (opts: { silent?: boolean } = {}) => {
    if (bridgeSettings.runMode !== 'live') return false;
    const r = await syncDocumentFromLiveBridge(bridgeSettings, Boolean(bridgeSettings.viaFlask));
    if (r.ok) {
      applyLiveDwgSnapshot(r.snapshot);
      if (!opts.silent) {
        log(`DWG réel synchronisé : ${r.snapshot.document.name} (${r.snapshot.entities.length} ent., ${r.snapshot.layers.length} calques, ${r.snapshot.blocks.length} blocs)`, 'success');
      }
      return true;
    }
    if (!opts.silent) log(r.error, 'error');
    return false;
  };
  const restoreDemoDwg = () => {
    setEntities(INITIAL_ENTITIES);
    setLayers(INITIAL_LAYERS);
    setBlocks([]);
    setLiveDocName(null);
    setLiveSessions([]);
    setLiveEntityPage(null);
    setActiveDoc({
      name: DOCUMENT.name, path: DOCUMENT.path, identity: 'DEMO-9F3C-LOCAL', units: DOCUMENT.units, layout: DOCUMENT.layout, isLive: false,
      extentsMin: DOCUMENT.extentsMin, extentsMax: DOCUMENT.extentsMax,
    });
  };
  const handleSelectSessionOrDoc = async (targetSession: LiveCadSession, doc?: LiveOpenDoc) => {
    const key = doc ? `${targetSession.port}:${doc.identity || doc.name}` : `${targetSession.port}:session`;
    if (switchingSessionKey !== null) return;
    setSwitchingSessionKey(key);
    uiSwitchGraceUntilRef.current = Date.now() + 2500;
    try {
      const sw = await switchLiveSessionDocument(
        bridgeSettings,
        targetSession.port,
        doc ? { identity: doc.identity, path: doc.path, name: doc.name } : undefined,
        Boolean(bridgeSettings.viaFlask),
      );
      if (!sw.ok) {
        log(`Bascule impossible (${targetSession.year ? `AutoCAD ${targetSession.year}` : `:${targetSession.port}`}) : ${sw.error}`, 'error');
        return;
      }
      activePortRef.current = targetSession.port;
      setBridgeSettings(s => ({
        ...s,
        port: targetSession.port,
        ...(targetSession.year ? { activeAcadYear: targetSession.year } : {}),
      }));
      setLiveSessions(prev => prev.map(s => {
        if (s.port !== targetSession.port) return { ...s, isForeground: false };
        const updatedDocs = doc
          ? s.documents.map(d => ({
              ...d,
              isActive: (doc.identity && d.identity === doc.identity) || (doc.path && d.path === doc.path) || d.name === doc.name,
            }))
          : s.documents;
        return {
          ...s,
          isForeground: true,
          activeDocument: doc ? doc.name : s.activeDocument,
          activeIdentity: doc ? doc.identity : s.activeIdentity,
          documents: updatedDocs,
        };
      }));

      const nextDocName = doc?.name || targetSession.activeDocument;
      if (nextDocName) {
        const snapRes = await syncDocumentFromLiveBridge(
          { ...bridgeSettings, port: targetSession.port },
          Boolean(bridgeSettings.viaFlask),
        );
        if (snapRes.ok) {
          applyLiveDwgSnapshot(snapRes.snapshot);
        } else {
          setLiveDocName(nextDocName);
          setConnected(true);
        }
      } else {
        setLiveDocName(null);
        setConnected(true);
      }
      log(
        `Basculé en temps réel → ${targetSession.year ? `AutoCAD ${targetSession.year}` : targetSession.target} (PID ${targetSession.pid} · :${targetSession.port})${nextDocName ? ` · ${nextDocName}` : ''}`,
        'success',
      );
      refreshSessionsFnRef.current?.(true);
    } finally {
      setSwitchingSessionKey(null);
    }
  };
  const handleFocusUnbridged = async (proc: UnbridgedCadProcess) => {
    const key = `pid:${proc.pid}`;
    if (switchingSessionKey !== null) return;
    setSwitchingSessionKey(key);
    try {
      const res = await focusUnbridgedCadProcess(bridgeSettings, proc.pid);
      const label = proc.year ? `AutoCAD ${proc.year}` : (proc.name || 'AutoCAD');
      if (!res.ok) {
        log(`Impossible d’activer ${label} (PID ${proc.pid}) : ${res.error}`, 'error');
        return;
      }
      log(
        `${label} (PID ${proc.pid}) mis au premier plan${proc.inferredDocument ? ` · ${proc.inferredDocument}` : ''}`
        + (proc.isLt ? ' — AutoCAD LT ne supporte pas le plugin .NET.' : proc.pluginForThisVersion ? ` — tapez ${bridgeSettings.commandPrefix || 'KJLASTUDIO_'}START dans AutoCAD pour activer le bridge.` : ' — ouvrez « Bridge C# » pour déployer le plugin.'),
        'info',
      );
      refreshSessionsFnRef.current?.(true);
    } finally {
      setSwitchingSessionKey(null);
    }
  };
  const refreshCadInventory = async (force = true) => {
    setScanningSessions(true);
    try {
      const disc = await discoverLiveSessions(bridgeSettings, true, {
        basePort: discoveryBasePortRef.current,
        timeoutMs: 2500,
        force,
        skipDirectRangeScan: true,
      });
      if (disc.flaskReachable !== false) {
        setLiveSessions(disc.sessions);
        setUnbridgedProcesses(disc.unbridgedProcesses);
      }
      if (disc.inventoryAvailable) setInstalledVersions(disc.installedVersions);
      if (typeof disc.windows === 'boolean') setCadHostWindows(disc.windows);
      if (typeof disc.flaskReachable === 'boolean') setCadFlaskReachable(disc.flaskReachable);
      if (disc.flaskReachable && disc.installedVersions.length > 0) {
        log(`Inventaire AutoCAD actualisé : ${disc.installedVersions.length} version(s) installée(s), ${disc.sessions.length + disc.unbridgedProcesses.length} session(s) ouverte(s).`, 'info');
      }
    } finally {
      setScanningSessions(false);
    }
  };
  const handleOpenCadManager = () => {
    setShowCadManager(true);
    if (refreshSessionsFnRef.current) {
      refreshSessionsFnRef.current(true);
    } else {
      void refreshCadInventory(true);
    }
  };
  const handleLaunchAutoCad = async (version: InstalledCadVersion, dwgPath?: string) => {
    const key = version.exePath || `year:${version.year ?? ''}`;
    if (launchingCadKey !== null) return;
    setLaunchingCadKey(key);
    try {
      const res = await launchInstalledAutoCad(bridgeSettings, {
        exePath: version.exePath,
        year: version.year,
        dwgPath,
      });
      const label = version.name || `AutoCAD ${version.year ?? ''}`.trim();
      if (!res.ok) {
        log(`Impossible d’ouvrir ${label} : ${res.error}`, 'error');
        return;
      }
      log(
        `${res.name || label} lancé (PID ${res.pid})${res.dwgPath ? ` · ${res.dwgPath}` : ''} — détection automatique de la session en cours…`,
        'success',
      );
      window.setTimeout(() => {
        if (refreshSessionsFnRef.current) refreshSessionsFnRef.current(true);
        else void refreshCadInventory(true);
      }, 3500);
      window.setTimeout(() => {
        if (refreshSessionsFnRef.current) refreshSessionsFnRef.current(true);
        else void refreshCadInventory(true);
      }, 8000);
    } finally {
      setLaunchingCadKey(null);
    }
  };
  const disconnect = (edgeId: string) => {
    pushHistory();
    setEdges(es => es.filter(e => e.id !== edgeId));
    if (selectedEdgeId === edgeId) setSelectedEdgeId(null);
    if (hoveredEdgeId === edgeId) setHoveredEdgeId(null);
    log('Connexion supprimée');
  };
  const disconnectNode = (nodeId: string) => {
    pushHistory();
    setEdges(es => es.filter(e => e.from !== nodeId && e.to !== nodeId));
    setSelectedEdgeId(null);
    log('Connexions du nœud coupées');
  };

  /* ----- sélection & inspecteur déployable (fermé par défaut) ----- */
  const clearSelectionAndCollapse = () => {
    setSelectedIds([]);
    setSelectedEdgeId(null);
    workspacePrefs.update({ rightCollapsed: true });
  };
  const clearCanvas = async (opts: { name?: string } = {}) => {
    if (!nodes.length && !edges.length) {
      log('Le canvas est déjà vide.', 'info');
      return;
    }
    const ok = await dialogService.confirm({
      title: 'Repartir de zéro ?',
      message: `Les ${nodes.length} nœud(s) et ${edges.length} connexion(s) seront retirés du canvas.`,
      detail: 'Annulable immédiatement avec Ctrl+Z.',
      confirmLabel: 'Tout effacer',
      tone: 'danger',
    });
    if (!ok) return;
    pushHistory();
    setNodes([]);
    setEdges([]);
    setSelectedId(null);
    setSelectedEdgeId(null);
    setHighlighted(new Set());
    setCtxMenu(null);
    setShowTemplates(false);
    if (opts.name) setWorkflowName(opts.name);
    setView({ x: 24, y: 16, k: 0.82 });
    log('Canvas effacé — prêt pour un nouveau workflow (Ctrl+Z pour annuler).', 'success');
  };
  const tidyView = () => {
    setSelectedId(null);
    setSelectedEdgeId(null);
    setCtxMenu(null);
    setShowTemplates(false);
    setShowTheme(false);
    workspacePrefs.update({ rightCollapsed: true });
    fitView();
    log('Vue nettoyée : sélection effacée, vue ajustée au graphe (nœuds conservés).', 'info');
  };

  const insertNlpWorkflow = (name: string, steps: NlpStep[], insertMode: 'append' | 'replace') => {
    const origin = insertMode === 'append' && nodes.length
      ? { x: Math.min(...nodes.map(n => n.x)), y: Math.max(...nodes.map(n => n.y + nodeHeight(n))) + 70 }
      : { x: 40, y: 60 };
    const wf = buildWorkflow(steps, { origin });
    pushHistory();
    if (insertMode === 'replace') { setNodes(wf.nodes); setEdges(wf.edges); setWorkflowName(name); }
    else { setNodes(ns => [...ns, ...wf.nodes]); setEdges(es => [...es, ...wf.edges]); }
    setSelectedId(null); setMode('workflow');
    setView({ x: 24, y: 16 - (origin.y - 60) * 0.82, k: 0.82 });
    wf.warnings.forEach(w => log(w, 'warn'));
  };
  const loadTemplate = (t: Template) => { pushHistory(); setNodes(t.nodes); setEdges(t.edges); setWorkflowName(t.name); setSelectedId(null); setView({ x: 24, y: 16, k: 0.82 }); log(`Template chargé : « ${t.name} » — ${t.nodes.length} nœuds, ${t.edges.length} connexions`, 'success'); };

  const autoLayout = () => {
    pushHistory();
    const order = topoSort(nodes, edges) || nodes.map(n => n.id);
    const depth = new Map<string, number>(nodes.map(n => [n.id, 0]));
    order.forEach(id => edges.filter(e => e.from === id).forEach(e => depth.set(e.to, Math.max(depth.get(e.to) || 0, (depth.get(id) || 0) + 1))));
    const nextY = new Map<number, number>();
    setNodes(ns => ns.map(n => {
      const d = depth.get(n.id) || 0;
      const y = nextY.get(d) ?? 48;
      nextY.set(d, y + nodeHeight(n) + 28);
      return { ...n, x: 48 + d * (NODE_W + 56), y };
    }));
    log('Layout automatique appliqué (par profondeur DAG + hauteur des briques)', 'success');
  };

  const fitView = () => {
    const r = canvasRef.current?.getBoundingClientRect();
    if (!r || !nodes.length) { setView({ x: 32, y: 28, k: 0.85 }); return; }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of nodes) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + NODE_W);
      maxY = Math.max(maxY, n.y + nodeHeight(n));
    }
    const padX = 72, padTop = 64, padBottom = showCad ? 200 : 88;
    const availW = Math.max(200, r.width - padX * 2);
    const availH = Math.max(160, r.height - padTop - padBottom);
    const k = Math.min(1.15, Math.max(0.28, Math.min(availW / Math.max(1, maxX - minX), availH / Math.max(1, maxY - minY))));
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    setView({ k, x: Math.round(r.width / 2 - cx * k), y: Math.round(padTop + availH / 2 - cy * k) });
  };

  const centerWorld = (wx: number, wy: number) => {
    const r = canvasRef.current?.getBoundingClientRect();
    if (!r) return;
    setView(v => ({ ...v, x: Math.round(r.width / 2 - wx * v.k), y: Math.round(r.height / 2 - wy * v.k) }));
  };

  const focusNodeFromMinimap = (node: WNode) => {
    setSelectedId(node.id);
    setCtxMenu(null);
    const r = canvasRef.current?.getBoundingClientRect();
    if (!r || r.width < 200 || r.height < 160) return;
    const nh = nodeHeight(node);
    const padX = 96;
    const padTop = 84;
    const padBottom = showCad ? 220 : 96;
    const availW = Math.max(160, r.width - padX * 2);
    const availH = Math.max(120, r.height - padTop - padBottom);
    const k = Math.min(1.35, Math.max(0.75, Math.min(availW / NODE_W, availH / Math.max(120, nh))));
    const cx = node.x + NODE_W / 2;
    const cy = node.y + nh / 2;
    setView({
      k,
      x: Math.round(r.width / 2 - cx * k),
      y: Math.round(padTop + availH / 2 - cy * k),
    });
  };

  const startPanelResize = (axis: 'left' | 'right' | 'bottom', e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX, startY = e.clientY;
    const initL = prefs.leftWidth, initR = prefs.rightWidth, initB = prefs.bottomHeight;
    document.body.style.cursor = axis === 'bottom' ? 'row-resize' : 'col-resize';
    const move = (ev: PointerEvent) => {
      if (axis === 'left') workspacePrefs.update({ leftWidth: initL + (ev.clientX - startX), leftCollapsed: false });
      else if (axis === 'right') workspacePrefs.update({ rightWidth: initR - (ev.clientX - startX), rightCollapsed: false });
      else workspacePrefs.update({ bottomHeight: initB - (ev.clientY - startY) });
    };
    const up = () => {
      document.body.style.cursor = '';
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /* ----- canvas interactions ----- */
  const toWorld = (cx: number, cy: number) => {
    const r = canvasRef.current?.getBoundingClientRect(); if (!r) return { x: 0, y: 0 };
    return { x: (cx - r.left - view.x) / view.k, y: (cy - r.top - view.y) / view.k };
  };
  const onWheel = (e: React.WheelEvent) => {
    if ((e.target as HTMLElement).closest('[data-overlay]')) return;
    const r = canvasRef.current?.getBoundingClientRect(); if (!r) return;
    const k2 = Math.min(2.2, Math.max(0.22, view.k * (e.deltaY < 0 ? 1.09 : 0.92)));
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const wx = (mx - view.x) / view.k, wy = (my - view.y) / view.k;
    setView({ k: k2, x: mx - wx * k2, y: my - wy * k2 });
  };
  const onCanvasPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-node],[data-overlay],[data-edge-hit]')) return;
    const wantsPan = e.button === 1 || (e.button === 0 && (canvasTool === 'pan' || spacePan));
    if (wantsPan) {
      if (e.button === 1) e.preventDefault();
      setCtxMenu(null);
      const sx = e.clientX, sy = e.clientY, ox = view.x, oy = view.y;
      const move = (ev: PointerEvent) => setView(v => ({ ...v, x: ox + ev.clientX - sx, y: oy + ev.clientY - sy }));
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      return;
    }
    if (e.button !== 0) return;

    setCtxMenu(null);
    const sx = e.clientX, sy = e.clientY;
    const startW = toWorld(sx, sy);
    const additive = e.shiftKey;
    const baseIds = additive ? [...selectedIds] : [];
    const nodesSnapshot = nodes;
    let activeMarquee = false;

    const cleanup = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      marqueeCleanupRef.current = null;
      setSelectionBox(null);
    };

    const move = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - sx, ev.clientY - sy);
      if (!activeMarquee && dist < 5) return;
      if (!activeMarquee) {
        activeMarquee = true;
        setSelectedEdgeId(null);
      }
      const curW = toWorld(ev.clientX, ev.clientY);
      const rect = normalizeBoxRect(startW, curW);
      const boxMode = getMarqueeMode(startW.x, curW.x);
      const matched = computeBoxSelectedNodeIds(nodesSnapshot, rect, boxMode, NODE_W, nodeHeight);
      setSelectionBox({ mode: boxMode, rect, count: matched.length });
      setSelectedIds(mergeBoxSelectionIds(baseIds, matched, additive));
    };

    const up = () => {
      cleanup();
      if (!activeMarquee && !additive) {
        clearSelectionAndCollapse();
      }
    };

    marqueeCleanupRef.current?.();
    marqueeCleanupRef.current = cleanup;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const onCanvasContextMenu = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('[data-overlay]')) return;
    e.preventDefault();
    const w = toWorld(e.clientX, e.clientY);
    const nodeEl = (e.target as HTMLElement).closest('[data-node]') as HTMLElement | null;
    const nodeId = nodeEl?.dataset.nodeid ?? null;
    if (nodeId && !selectedIds.includes(nodeId)) setSelectedId(nodeId);
    setCtxMenu({ x: e.clientX, y: e.clientY, worldX: Math.round(w.x), worldY: Math.round(w.y), nodeId });
  };
  const startNodeDrag = (e: React.PointerEvent, n: WNode) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('[data-port],[data-nodrag]')) return;
    hideHoverHelp();
    e.preventDefault();
    setSelectedEdgeId(null);
    setCtxMenu(null);

    const alreadySelected = selectedIds.includes(n.id);
    if (e.shiftKey) {
      setSelectedIds(prev => (prev.includes(n.id) ? prev.filter(id => id !== n.id) : [...prev, n.id]));
      return;
    }
    const dragIds = alreadySelected && selectedIds.length > 1 ? [...selectedIds] : [n.id];
    if (!alreadySelected) setSelectedId(n.id);

    const w0 = toWorld(e.clientX, e.clientY);
    const ox = n.x, oy = n.y;
    const dragOrigins = new Map(nodes.filter(x => dragIds.includes(x.id)).map(x => [x.id, { x: x.x, y: x.y }]));
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved) { moved = true; pushHistory(); setDraggingId(n.id); }
      const w = toWorld(ev.clientX, ev.clientY);
      const rawAnchorX = ox + w.x - w0.x;
      const rawAnchorY = oy + w.y - w0.y;
      const snappedAnchorX = ev.altKey ? Math.round(rawAnchorX) : workspacePrefs.snap(rawAnchorX);
      const snappedAnchorY = ev.altKey ? Math.round(rawAnchorY) : workspacePrefs.snap(rawAnchorY);
      const stepX = snappedAnchorX - ox;
      const stepY = snappedAnchorY - oy;
      setNodes(ns => ns.map(x => {
        const orig = dragOrigins.get(x.id);
        return orig ? { ...x, x: orig.x + stepX, y: orig.y + stepY } : x;
      }));
    };
    const up = () => {
      setDraggingId(null);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const startWire = (e: React.PointerEvent, nodeId: string, port: string, idx: number) => {
    e.preventDefault(); e.stopPropagation();
    const node = nodes.find(n => n.id === nodeId); if (!node) return;
    setWire({ from: nodeId, fromPort: port, x: node.x + NODE_W, y: node.y + portY(idx) });
    const move = (ev: PointerEvent) => { const w = toWorld(ev.clientX, ev.clientY); setWire({ from: nodeId, fromPort: port, x: w.x, y: w.y }); };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-inport]') as HTMLElement | null;
      if (el && el.dataset.node !== nodeId) {
        pushHistory();
        const toNode = el.dataset.node!, toPort = el.dataset.toport!;
        setEdges(es => [...es.filter(x => x.to !== toNode || x.toPort !== toPort), { id: uid(), from: nodeId, fromPort: port, to: toNode, toPort }]);
        log(`Connexion : ${nodeDef(node.defId).code}.${port} → ${nodeDef(nodes.find(n => n.id === toNode)?.defId || '').code}.${toPort}`, 'node');
      }
      setWire(null);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  /* ----- execution & step debugger ----- */
  const activeQaProfile = qaProfiles.find(p => p.id === activeQaProfileId) || qaProfiles[0] || BUILTIN_QA_PROFILES[0];
  const handleSelectQaProfile = (id: string) => {
    setActiveQaProfileId(id);
    saveActiveQaProfileId(id);
  };
  const handleSaveCustomQaProfile = (profile: QaProfile) => {
    const clean = cloneQaProfile({ ...profile, builtin: false });
    setQaProfiles(prev => {
      const exists = prev.some(p => p.id === clean.id);
      const next = exists ? prev.map(p => (p.id === clean.id ? clean : p)) : [...prev, clean];
      saveCustomQaProfiles(next);
      return next;
    });
    setActiveQaProfileId(clean.id);
    saveActiveQaProfileId(clean.id);
    log(`Profil QA/QC « ${clean.name} » enregistré`, 'success');
  };
  const handleDeleteCustomQaProfile = (id: string) => {
    setQaProfiles(prev => {
      const next = prev.filter(p => p.id !== id || p.builtin);
      saveCustomQaProfiles(next);
      if (activeQaProfileId === id && next[0]) {
        setActiveQaProfileId(next[0].id);
        saveActiveQaProfileId(next[0].id);
      }
      return next;
    });
    log('Profil QA/QC personnalisé supprimé', 'info');
  };

  const handleToggleBreakpoint = (id: string) => {
    const target = nodes.find(n => n.id === id);
    if (!target) return;
    const nextVal = !target.breakpoint;
    setNodes(ns => toggleNodeBreakpoint(ns, id));
    log(`${nextVal ? 'Point d’arrêt posé sur' : 'Point d’arrêt retiré de'} ${nodeDef(target.defId).code}`, 'info');
  };
  const handleClearAllBreakpoints = () => {
    setNodes(ns => clearAllBreakpoints(ns));
    log('Tous les points d’arrêt ont été supprimés.', 'info');
  };
  const stepNextDebug = () => { debugResumeRef.current?.('step'); };
  const continueDebug = () => { debugResumeRef.current?.('continue'); };
  const pauseForDebug = (nodeId: string, nodeCode: string, reason: 'step' | 'breakpoint'): Promise<'step' | 'continue' | 'stop'> => {
    setDebugState('paused');
    setPausedNodeId(nodeId);
    setPausedReason(reason);
    setSelectedId(nodeId);
    setInspTab('io');
    workspacePrefs.update({ rightCollapsed: false });
    log(
      reason === 'breakpoint'
        ? `⏸ Point d’arrêt atteint avant ${nodeCode} — inspectez I/O puis F10 (Pas suivant) ou F5 (Continuer)`
        : `⏸ Pause pas-à-pas avant ${nodeCode} — F10 pour exécuter, F5 pour continuer`,
      'warn',
    );
    return new Promise(resolve => {
      debugResumeRef.current = (choice) => {
        debugResumeRef.current = null;
        setPausedNodeId(null);
        setPausedReason(null);
        setDebugState(choice === 'stop' ? 'idle' : 'running');
        resolve(choice);
      };
    });
  };
  const resolveNodePreviewInputs = (node: WNode, byId: Map<string, WNode>): Record<string, unknown> => {
    const def = nodeDef(node.defId);
    const out: Record<string, unknown> = {};
    def.ins.forEach(p => { if (p.def !== undefined) out[p.name] = node.params['in:' + p.name] ?? p.def; });
    edges.filter(e => e.to === node.id).forEach(e => {
      const src = byId.get(e.from);
      if (src && src.outputs[e.fromPort] !== undefined) out[e.toPort] = src.outputs[e.fromPort];
    });
    return out;
  };

  const applyResults = (working: WNode[]) => {
    const handles = new Set<string>();
    working.forEach(n => Object.values(n.outputs).forEach(v => collectHandles(v, handles)));
    setHighlighted(handles);
    const xl = working.find(n => n.defId.startsWith('xl.') && n.outputs.table && Array.isArray((n.outputs.table as { rows?: unknown }).rows));
    if (xl) setExcelRows(((xl.outputs.table as { rows: Record<string, string | number>[] }).rows));
  };
  const runTwinPreflight = async () => {
    if (twinBusy) return;
    setTwinBusy(true);
    setBottomTab('twin');
    setIsBottomOpen(true);
    try {
      const snapshot = captureDigitalTwin({
        entities,
        layers,
        blocks,
        document: twinDocument,
        source: bridgeSettings.runMode === 'live' && activeDoc.isLive ? 'live' : 'demo',
      });
      const rep = await simulateWorkflowOnTwin({ nodes, edges, snapshot, subWorkflows, workflowVars });
      setTwinReport(rep);
      log(
        `Jumeau numérique : risque ${rep.riskScore}/100 (${rep.riskLevel}) · ${rep.changes.added.length} ajout(s), ${rep.changes.modified.length} modif., ${rep.changes.removed.length} suppr. · ${rep.counts.errors} erreur(s), ${rep.counts.warnings} avert. (${rep.durationMs} ms)`,
        rep.ok ? 'success' : 'warn',
      );
    } catch (err) {
      log(`Jumeau numérique : échec de l’analyse — ${err instanceof Error ? err.message : 'erreur inconnue'}`, 'error');
    } finally {
      setTwinBusy(false);
    }
  };
  const executeGraph = async (kind: 'all' | 'step' | 'selected', onlyId?: string) => {
    if (running) return;
    const isLive = bridgeSettings.runMode === 'live';
    const orderAll = topoSort(nodes, edges);
    if (!orderAll) { log('Cycle détecté dans le graphe — le DAG ne peut pas s’exécuter. Supprimez une connexion.', 'error'); return; }
    const targets = kind === 'selected'
      ? (onlyId ? [onlyId] : orderAll.filter(id => selectedIds.includes(id)))
      : orderAll;
    if (!targets.length) { log('Aucun nœud sélectionné à exécuter.', 'warn'); return; }
    const destructive = nodes.filter(n => targets.includes(n.id) && nodeDef(n.defId).destructive);
    let confirmDestructive = false;
    if (!simulation && destructive.length) {
      const accepted = await dialogService.confirm({
        title: `${destructive.length} opération(s) destructive(s) détectée(s)`,
        message: 'Le mode ÉCRITURE est actif. Ces nœuds peuvent modifier ou supprimer définitivement des entités du dessin.',
        detail: destructive.map(n => nodeDef(n.defId).code).join(' · '),
        confirmLabel: 'Continuer en écriture',
        cancelLabel: 'Annuler',
        tone: 'danger',
      });
      if (!accepted) {
        log('Exécution annulée par l’utilisateur (opérations destructives)', 'warn'); return;
      }
      confirmDestructive = true;
    }
    let stepMode = kind === 'step';
    const hasBreakpoints = kind !== 'selected' && targets.some(id => nodes.find(n => n.id === id)?.breakpoint);
    cancelRef.current = false;
    setRunning(true);
    setRunProgress(6);
    setDiagnostics([]);
    setActiveDiagnosticId(null);
    const runDiagnostics: ExecutionDiagnostic[] = [];
    const publishDiagnostic = (diag: ExecutionDiagnostic) => {
      runDiagnostics.push(diag);
      setDiagnostics([...runDiagnostics]);
      setActiveDiagnosticId(current => current ?? diag.id);
      setBottomTab('diagnostic');
      setBottomOpen(true);
    };
    setDebugQueueIds(stepMode || hasBreakpoints ? targets : []);
    setDebugState(stepMode || hasBreakpoints ? 'running' : 'idle');
    const t0 = performance.now();
    let working = nodes.map(n => targets.includes(n.id) ? { ...n, state: 'ready' as const, error: undefined } : n);
    setNodes(working);
    const runAbort = new AbortController();
    abortRef.current = runAbort;
    try {
    const transportLabel = isLive ? `BRIDGE RÉEL :${bridgeSettings.port}` : 'DÉMO LOCALE';
    log(kind === 'selected' ? `Exécution de ${targets.length} nœud(s) sélectionné(s) (${transportLabel})…` : `▶ Exécution ${stepMode ? 'pas à pas (Debug)' : 'complète'} — ${targets.length} nœuds · ${transportLabel} · ${simulation ? 'DRY-RUN' : 'ÉCRITURE'}`, 'node');
    let ok = 0, fail = 0, stepIdx = 0;
    let explicitHighlight: string[] | null = null;
    for (const id of targets) {
      stepIdx++;
      setRunProgress(Math.round((stepIdx / Math.max(1, targets.length)) * 94));
      if (cancelRef.current) {
        working = working.map(n => n.id === id ? { ...n, state: 'skipped' } : n); setNodes([...working]);
        log('Exécution interrompue par l’utilisateur — nœuds restants ignorés', 'warn'); break;
      }
      let cur = working.find(n => n.id === id)!;
      const def = nodeDef(cur.defId);
      const runtimeLabel = `${isLive ? `Bridge réel :${bridgeSettings.port}` : 'Démo locale'} · ${simulation ? 'Dry-run' : 'Écriture'}`;
      const connectedInputs = edges.filter(e => e.to === id).map(e => e.toPort);
      const byIdPre = new Map(working.map(n => [n.id, n]));
      const previewInputs = resolveNodePreviewInputs(cur, byIdPre);
      if ((stepMode && stepIdx > 1) || (cur.breakpoint && kind !== 'selected')) {
        working = working.map(n => n.id === id ? { ...n, inputs: previewInputs } : n);
        setNodes([...working]);
        setDebugQueueIds(targets);
        const choice = await pauseForDebug(id, def.code, cur.breakpoint && !stepMode ? 'breakpoint' : 'step');
        if (choice === 'stop' || cancelRef.current) {
          working = working.map(n => n.id === id ? { ...n, state: 'skipped' } : n);
          setNodes([...working]);
          log('Exécution arrêtée au point d’arrêt.', 'warn');
          break;
        }
        if (choice === 'step') stepMode = true;
        else if (choice === 'continue') stepMode = false;
        cur = working.find(n => n.id === id)!;
      }
      if (def.id === 'pipe.confirm') {
        const autoOk = simulation && cur.params.autoApproveDryRun !== false;
        let approved = autoOk;
        if (!autoOk) {
          setWaitingNodeId(id);
          approved = await dialogService.confirm({
            title: 'Pause de confirmation (WaitingForUser)',
            message: String(cur.params.message || 'Confirmer l’étape critique ?'),
            detail: `${def.code} · Annuler arrête le workflow ici sans exécuter les étapes suivantes.`,
            confirmLabel: 'Continuer le workflow',
            cancelLabel: 'Arrêter ici',
            tone: 'warning',
          });
          setWaitingNodeId(null);
        }
        if (!approved) {
          const rest = targets.slice(targets.indexOf(id) + 1);
          working = working.map(n => n.id === id ? { ...n, state: 'warning' as const, outputs: { confirmed: false }, error: undefined } : rest.includes(n.id) ? { ...n, state: 'skipped' as const } : n);
          setNodes([...working]);
          log(`${def.code} : confirmation refusée — workflow arrêté avant ${rest.length} étape(s) restante(s).`, 'warn');
          break;
        }
        if (autoOk) log(`${def.code} : confirmation auto-validée (dry-run, aucune écriture).`, 'info');
      }
      const inEdges = edges.filter(e => e.to === id);
      const timings = computeSimulationTimings(prefsRef.current.simStepMs, {
        simulation,
        isLive,
        stepMode,
        hasUpstreamFlow: inEdges.length > 0,
        smartAnimations: prefsRef.current.smartAnimations,
      });
      if (prefsRef.current.followActiveNode && (simulation || !isLive || stepMode)) {
        smoothEnsureNodeVisible(cur);
      }
      if (timings.signalTravelMs > 0) {
        setFlowingEdgeIds(new Set(inEdges.map(e => e.id)));
        setReceivingNodeId(id);
        await sleep(timings.signalTravelMs);
        setReceivingNodeId(null);
        if (cancelRef.current) {
          setFlowingEdgeIds(new Set());
          working = working.map(n => n.id === id ? { ...n, state: 'skipped' } : n); setNodes([...working]);
          log('Exécution interrompue par l’utilisateur — nœuds restants ignorés', 'warn'); break;
        }
      } else if (inEdges.length > 0 && prefsRef.current.smartAnimations && (simulation || !isLive || stepMode)) {
        setFlowingEdgeIds(new Set(inEdges.map(e => e.id)));
      }
      working = working.map(n => n.id === id ? { ...n, state: 'running', inputs: previewInputs } : n); setNodes([...working]);
      const byId = new Map(working.map(n => [n.id, n]));
      const started = performance.now();
      const pacePromise = timings.nodeRunMs > 0 ? sleep(timings.nodeRunMs) : Promise.resolve();
      const resolvedP = resolveNodeParams(cur.params, workflowVars);
      if (resolvedP.missing.length) {
        log(`${def.code} : variable(s) introuvable(s) : ${resolvedP.missing.map(m => `\${${m}}`).join(', ')}`, 'warn');
      } else if (resolvedP.used.length) {
        log(`${def.code} : variables résolues (${resolvedP.used.join(', ')})`, 'info');
      }
      const curResolved: WNode = resolvedP.used.length ? { ...cur, params: resolvedP.params } : cur;
      try {
        const res = await executeNodeAsync(curResolved, edges, byId, {
          entities,
          layers,
          blocks,
          simulation,
          confirmDestructive,
          subWorkflows,
          bridgeSettings,
          bridge: {
            version: bridgeSummary.deployedVersion || bridgeSettings.appVersion,
            port: bridgeSettings.port,
            target: `${activeRelease.series} (${activeRelease.year} / ${activeRelease.tfm})`,
            verified: bridgeSummary.liveVerified,
          },
          signal: runAbort.signal,
        });
        await pacePromise;
        const outs = res.outputs;
        const ms = Math.max(0.5, Math.round((performance.now() - started) * 10) / 10);
        const diag = buildExecutionDiagnostic({
          node: curResolved,
          nodeCode: def.code,
          nodeName: def.name,
          inputs: res.inputs,
          outputs: outs,
          connectedInputs,
          simulation,
          live: isLive,
          source: res.execSource,
          elapsedMs: ms,
          runtimeLabel,
        });
        const isWarn = Boolean((def.destructive && simulation) || res.hasWarning || diag);
        if (res.execSource === 'live-direct' || res.execSource === 'live-flask') setConnected(true);
        if (res.highlightHandles) explicitHighlight = res.highlightHandles;
        working = working.map(n => n.id === id ? {
          ...n, state: isWarn ? 'warning' : 'success', outputs: outs, inputs: res.inputs,
          brickTraces: res.brickTraces, execSource: res.execSource, lastPrompt: res.lastPrompt,
          ms, error: undefined,
        } : n);
        setNodes([...working]); ok++;
        triggerJustState(id, 'success');
        if (stepMode) {
          setSelectedId(id);
          setInspTab('io');
        }
        const firstOut = Object.entries(outs)[0];
        const bInfo = res.brickTraces.length ? ` · ${res.brickTraces.filter(t => t.status === 'ok').length}/${res.brickTraces.length} briques` : '';
        const srcTag = res.execSource.startsWith('live') ? 'LIVE' : res.execSource === 'local-core' ? 'CORE' : 'DÉMO';
        log(`${def.code} [${srcTag}] ${isWarn ? '⚠' : '✓'} ${firstOut ? firstOut[0] + ' = ' + fmtVal(firstOut[1]) : 'OK'} (${ms} ms${bInfo})`, isWarn ? 'warn' : 'node');
        if (diag) {
          publishDiagnostic(diag);
          log(`   ↳ [Diagnostic] ${diag.title} — ${diag.summary}`, 'warn');
        }
        for (const tr of res.brickTraces) {
          if (tr.status === 'warn' || tr.status === 'error' || def.id === 'pipe.chain') {
            log(`   ↳ [${tr.key}] ${tr.name} : ${tr.summary}${tr.inCount || tr.outCount ? ` (${tr.inCount}→${tr.outCount})` : ''}`, tr.status === 'error' ? 'error' : tr.status === 'warn' ? 'warn' : 'info');
          }
        }
        if (!simulation && !isLive && def.id === 'block.gridTagging' && outs.entities) {
          const tagged = asEnts(outs.entities);
          if (tagged.length) {
            setEntities(es => {
              const byHandle = new Map(es.map(e => [e.handle, e]));
              for (const t of tagged) {
                const prev = byHandle.get(t.handle);
                byHandle.set(t.handle, prev ? { ...prev, ...t } : { ...t });
              }
              return Array.from(byHandle.values());
            });
          }
        }
        if (!simulation && !isLive && def.cat === 'modification' && outs.entities) {
          const transformed = asEnts(outs.entities);
          if (transformed.length) setEntities(es => es.map(e => transformed.find(t => t.handle === e.handle) || e));
        }
        if (!simulation && !isLive && def.cat === 'creation' && outs.entity && typeof outs.entity === 'object' && 'handle' in (outs.entity as object)) {
          setEntities(es => [...es, outs.entity as CadEnt]);
        }
        if (!simulation && !isLive && def.cat === 'creation' && outs.entities) {
          const created = asEnts(outs.entities);
          if (created.length) setEntities(es => [...es, ...created]);
        }
      } catch (err) {
        await pacePromise;
        if (cancelRef.current) {
          working = working.map(n => n.id === id ? { ...n, state: 'skipped' as const, error: undefined } : n);
          setNodes([...working]);
          log('Exécution interrompue par l’utilisateur.', 'warn');
        } else {
          const msg = err instanceof Error ? err.message : 'Erreur';
          const errTraces = (err as { brickTraces?: BrickTrace[] })?.brickTraces;
          if (isLive && msg.includes('UNREACHABLE')) setConnected(false);
          working = working.map(n => n.id === id ? { ...n, state: 'error', error: msg, brickTraces: errTraces ?? n.brickTraces, ms: 0 } : n);
          setNodes([...working]); fail++;
          triggerJustState(id, 'error');
          log(`${def.code} ✗ ${msg}`, 'error');
          const diag = buildExecutionDiagnostic({
            node: curResolved,
            nodeCode: def.code,
            nodeName: def.name,
            inputs: previewInputs,
            outputs: {},
            connectedInputs,
            error: msg,
            simulation,
            live: isLive,
            runtimeLabel,
          });
          if (diag) publishDiagnostic(diag);
        }
      }
      setFlowingEdgeIds(new Set());
    }
    const totalMs = Math.round(performance.now() - t0);
    if (explicitHighlight) setHighlighted(new Set(explicitHighlight));
    else applyResults(working);
    if (isLive && ok > 0) {
      void syncLiveDwg({ silent: true });
    }
    setExecutions(ex => [{ id: uid(), time: new Date().toLocaleTimeString('fr-FR', { hour12: false }), mode: `${isLive ? 'LIVE' : 'Démo'} · ${simulation ? 'Dry-run' : 'Écriture'} · ${kind}`, ok, fail, ms: totalMs }, ...ex].slice(0, 20));
    setRunProgress(100);
    const diagCount = runDiagnostics.length;
    log(`Exécution terminée : ${ok} succès, ${fail} erreur(s)${diagCount ? `, ${diagCount} diagnostic(s)` : ''} en ${(totalMs / 1000).toFixed(2)} s (${transportLabel})`, fail ? 'error' : diagCount ? 'warn' : 'success');
    try {
      const obs = buildMinerObservation({
        nodes: working,
        edges,
        executedIds: targets,
        ok,
        fail,
        simulated: simulation,
        live: isLive,
        trigger: kind,
      });
      if (obs) setMinerObservations(prev => appendMinerObservation(prev, obs));
    } catch { /* l’apprentissage ne doit jamais bloquer l’exécution */ }
    } finally {
      debugResumeRef.current = null;
      setReceivingNodeId(null);
      setFlowingEdgeIds(new Set());
      setAutoFollowActive(false);
      setDebugState('idle');
      setPausedNodeId(null);
      setPausedReason(null);
      setDebugQueueIds([]);
      abortRef.current = null;
      cancelRef.current = false;
      setRunning(false);
      window.setTimeout(() => setRunProgress(0), 320);
    }
  };
  const stopRun = () => {
    cancelRef.current = true;
    abortRef.current?.abort();
    if (debugResumeRef.current) debugResumeRef.current('stop');
    log('Arrêt demandé — requête réseau annulée et prochain nœud ignoré…', 'warn');
  };
  const handleDiagnosticAction = (action: DiagnosticAction, diag: ExecutionDiagnostic) => {
    const target = nodes.find(n => n.id === diag.nodeId) || null;
    switch (action.id) {
      case 'select-node':
        setMode('workflow');
        setSelectedId(diag.nodeId);
        workspacePrefs.update({ rightCollapsed: false });
        if (target) smoothEnsureNodeVisible(target);
        break;
      case 'rerun-node':
        setMode('workflow');
        setSelectedId(diag.nodeId);
        void executeGraph('selected', diag.nodeId);
        break;
      case 'open-console':
        setBottomTab('console');
        setIsBottomOpen(true);
        break;
      case 'open-connector':
        setShowConnector(true);
        break;
      case 'open-help-troubleshoot':
        setShowConnector(false);
        openHelp('troubleshoot');
        break;
      case 'open-twin':
        void runTwinPreflight();
        break;
      default:
        break;
    }
  };

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (mode !== 'workflow') return;
      const tag = (e.target as HTMLElement)?.tagName;
      const editing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      const k = e.key.toLowerCase();
      if (e.key === 'Escape') {
        if (dialogService.getCurrent()) return;
        if (editing) { (e.target as HTMLElement).blur?.(); return; }
        if (selectionBox) { marqueeCleanupRef.current?.(); setSelectionBox(null); }
        else if (activeTourId) setActiveTourId(null);
        else if (showHelp) setShowHelp(false);
        else if (ctxMenu) setCtxMenu(null);
        else if (wire) setWire(null);
        else if (showProjectModal) setShowProjectModal(false);
        else if (showConnector) setShowConnector(false);
        else if (showTheme) setShowTheme(false);
        else if (showTemplates) setShowTemplates(false);
        else if (pipelineNodeId) setPipelineNodeId(null);
        else if (showNlp) setShowNlp(false);
        else if (selectedEdgeId) setSelectedEdgeId(null);
        else if (selectedIds.length) clearSelectionAndCollapse();
      } else if (!editing && e.key === 'F9' && selectedId) {
        e.preventDefault();
        handleToggleBreakpoint(selectedId);
      } else if (!editing && e.key === 'F10' && debugState === 'paused') {
        e.preventDefault();
        stepNextDebug();
      } else if (!editing && e.key === 'F5' && e.shiftKey && (running || debugState !== 'idle')) {
        e.preventDefault();
        stopRun();
      } else if (!editing && e.key === 'F5' && !e.shiftKey) {
        e.preventDefault();
        if (debugState === 'paused') continueDebug();
        else if (!running && !showNlp && !pipelineNodeId) void executeGraph('all');
      } else if (!editing && (e.ctrlKey || e.metaKey) && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if (!editing && (e.ctrlKey || e.metaKey) && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
      else if (!editing && (e.ctrlKey || e.metaKey) && k === 'a' && !showNlp && !pipelineNodeId) {
        e.preventDefault();
        setSelectedIds(nodes.map(n => n.id));
      } else if (!editing && (e.ctrlKey || e.metaKey) && k === 'd' && selectedIds.length) {
        e.preventDefault();
        const targets = nodes.filter(n => selectedIds.includes(n.id));
        if (targets.length) duplicateNodes(targets);
      } else if (!editing && (e.ctrlKey || e.metaKey) && k === 'b') {
        e.preventDefault();
        const bothClosed = prefs.leftCollapsed && prefs.rightCollapsed;
        workspacePrefs.update({ leftCollapsed: !bothClosed, rightCollapsed: !bothClosed });
      } else if (!editing && (e.key === 'Delete' || e.key === 'Backspace')) {
        if (selectedIds.length) deleteNodes(selectedIds);
        else if (selectedEdgeId) disconnect(selectedEdgeId);
      } else if (!editing && !e.ctrlKey && !e.metaKey && !e.altKey && k === 'f') { e.preventDefault(); fitView(); }
      else if (!editing && !e.ctrlKey && !e.metaKey && !e.altKey && k === 'l') { e.preventDefault(); autoLayout(); }
      else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !showNlp && !pipelineNodeId) { e.preventDefault(); void executeGraph('all'); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, selectedId, selectedIds, selectedEdgeId, selectionBox, nodes, edges, connected, simulation, running, debugState, ctxMenu, wire, showProjectModal, showConnector, showTheme, showTemplates, showNlp, showHelp, activeTourId, pipelineNodeId, prefs.leftCollapsed, prefs.rightCollapsed]);

  const buildCurrentProjectBundle = (): KjlProjectBundle => buildProjectBundle({
    workflowName,
    nodes,
    edges,
    qaProfiles,
    businessRules,
    activeQaProfileId,
    batchRenamePresets: loadRenamePresets(),
    nlpRules: loadMemory().rules,
    batchConfig,
    bridgeSettings,
  });
  const exportWorkflow = () => {
    downloadFile(
      workflowName.replace(/\s+/g, '_') + '.kjlflow.json',
      JSON.stringify({
        workflowId: 'wf-' + uid(),
        name: workflowName,
        version: '1.3',
        engine: 'KJL WorkflowEngine 3.0',
        created: new Date().toISOString(),
        nodes: nodes.map(n => ({ id: n.id, def: n.defId, x: n.x, y: n.y, ...(n.breakpoint ? { breakpoint: true } : {}), params: n.params, bricks: n.bricks || [] })),
        connections: edges,
      }, null, 2),
    );
    log('Workflow exporté en .kjlflow.json (nœuds + briques + points d’arrêt)', 'success');
  };
  const exportProject = () => {
    const bundle = buildCurrentProjectBundle();
    downloadFile(
      workflowName.replace(/\s+/g, '_') + '.kjlproject.json',
      JSON.stringify(bundle, null, 2),
    );
    log('Projet complet exporté en .kjlproject.json (workflow, QA/QC, Batch, presets, règles NLP — sans jeton)', 'success');
  };
  const applyImportedJsonText = (txt: string, fallbackName: string) => {
    const res = parseProjectOrWorkflowJson(txt);
    if (!res.ok) {
      log(`Import impossible : ${res.error}`, 'error');
      return;
    }
    pushHistory();
    setNodes(res.nodes);
    setEdges(res.edges);
    setWorkflowName(res.workflowName || fallbackName);
    setSelectedId(null);
    if (res.kind === 'project') {
      if (res.qaProfiles) {
        saveCustomQaProfiles(res.qaProfiles);
        setQaProfiles([...BUILTIN_QA_PROFILES.map(cloneQaProfile), ...res.qaProfiles]);
      }
      if (res.activeQaProfileId) {
        setActiveQaProfileId(res.activeQaProfileId);
        saveActiveQaProfileId(res.activeQaProfileId);
      }
      if (res.businessRules) {
        setBusinessRules(res.businessRules);
      }
      if (res.batchRenamePresets) {
        const existingCustom = loadRenamePresets().filter(p => !p.builtin);
        const byId = new Map(existingCustom.map(p => [p.id, p]));
        for (const p of res.batchRenamePresets) {
          if (!p.builtin) byId.set(p.id, p);
        }
        saveCustomRenamePresets(Array.from(byId.values()));
      }
      if (res.nlpRules) {
        const mem = loadMemory();
        const byPattern = new Map(mem.rules.map(r => [r.pattern.toLowerCase(), r]));
        for (const r of res.nlpRules) byPattern.set(r.pattern.toLowerCase(), r);
        saveMemory({ ...mem, rules: Array.from(byPattern.values()).slice(0, 50) });
      }
      if (res.batchConfig) setBatchConfig(res.batchConfig);
      if (res.bridgePreferences) setBridgeSettings(s => ({ ...s, ...res.bridgePreferences }));
      log(`Projet complet restauré : « ${res.workflowName} » (${res.nodes.length} nœuds, ${res.qaProfiles?.length ?? 0} profils QA, ${res.businessRules?.length ?? 0} règles métier, ${res.nlpRules?.length ?? 0} règles NLP)`, 'success');
    } else {
      log(`Workflow importé : ${res.workflowName} (${res.nodes.length} nœuds)`, 'success');
    }
  };
  const importWorkflow = (file: File) => {
    if (file.size > 4 * 1024 * 1024) {
      log('Import refusé : fichier JSON trop volumineux (> 4 Mo)', 'error');
      return;
    }
    file.text().then(txt => applyImportedJsonText(txt, file.name));
  };
  const handleSaveSnapshot = (label: string) => {
    const bundle = buildCurrentProjectBundle();
    const next = saveProjectSnapshot(bundle, label);
    setProjectSnapshots(next);
    log(`Instantané local sauvegardé : « ${label} »`, 'success');
  };
  const handleRestoreSnapshot = (snap: ProjectSnapshotRecord) => {
    applyImportedJsonText(JSON.stringify(snap.bundle), snap.name);
  };
  const handleDeleteSnapshot = (id: string) => {
    setProjectSnapshots(deleteProjectSnapshot(id));
    log('Instantané supprimé', 'info');
  };

  const addAtCenter = (defId: string) => {
    const c = canvasRef.current?.getBoundingClientRect();
    if (!c) return addNode(defId, 300, 200);
    const wx = (c.width / 2 - view.x) / view.k, wy = (c.height / 2 - view.y) / view.k;
    return addNode(defId, wx - NODE_W / 2 + (Math.random() * 90 - 45), wy - 50 + (Math.random() * 90 - 45));
  };
  const toggleFav = (id: string) => setFavorites(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const filteredCatalog = NODE_CATALOG.filter(d => !search || `${d.name} ${d.code} ${d.id} ${catLabel(d.cat)}`.toLowerCase().includes(search.toLowerCase()));
  const filteredBricks = BRICK_CATALOG.filter(b => !search || `${b.name} ${b.key} ${b.code} ${b.acadRef} ${b.desc}`.toLowerCase().includes(search.toLowerCase()));
  const totalBricks = nodes.reduce((s, n) => s + (n.bricks?.length || 0), 0);
  const pipelineNode = pipelineNodeId ? (nodes.find(n => n.id === pipelineNodeId) || null) : null;
  const isLiveMode = bridgeSettings.runMode === 'live';
  const successCount = nodes.filter(n => n.state === 'success' || n.state === 'warning').length;
  const qaTotal = evaluateLocalQaWithProfile(entities, activeQaProfile, new Set(), businessRules).totalIssues;
  const breakpointCount = countBreakpoints(nodes);
  const debugQueue = buildDebugQueue(
    debugQueueIds.length ? debugQueueIds : (topoSort(nodes, edges) || nodes.map(n => n.id)),
    nodes,
    pausedNodeId,
  );
  const inboundEdges = selected ? edges.filter(e => e.to === selected.id) : [];
  const outboundEdges = selected ? edges.filter(e => e.from === selected.id) : [];
  const gridPreviewSelection = selected?.defId === 'block.gridTagging'
    ? asEnts(resolveNodePreviewInputs(selected, new Map(nodes.map(n => [n.id, n]))).entities)
    : [];

  const railItems: { mode: Mode; icon: typeof File; label: string }[] = [
    { mode: 'workflow', icon: Workflow, label: 'Workflow' },
    { mode: 'bridge', icon: PlugZap, label: 'Bridge C#' },
    { mode: 'selection', icon: Crosshair, label: 'Sélection' },
    { mode: 'layers', icon: Layers, label: 'Calques' },
    { mode: 'blocks', icon: Box, label: 'Blocs' },
    { mode: 'geometry', icon: Shapes, label: 'Géométrie' },
    { mode: 'python', icon: Code, label: 'Python' },
    { mode: 'excel', icon: FileSpreadsheet, label: 'Excel' },
    { mode: 'qaqc', icon: ShieldCheck, label: 'QA/QC' },
    { mode: 'batch', icon: FolderOpen, label: 'Batch' },
    { mode: 'archi', icon: Network, label: 'Architecture' },
  ];
  const stateDot = (s: WNode['state']) => s === 'success' ? '#34d399' : s === 'running' ? '#22d3ee' : s === 'error' ? '#f87171' : s === 'warning' ? '#fbbf24' : s === 'skipped' ? '#64748b' : s === 'ready' ? '#a78bfa' : '#475569';
  const isLight = theme.mode === 'light';
  const visibleLogs = logFilter === 'all' ? logs : logs.filter(l => l.kind === logFilter);
  const errorLogCount = logs.filter(l => l.kind === 'error').length;
  const warnLogCount = logs.filter(l => l.kind === 'warn').length;
  const templateEntries: TemplateEntry[] = TEMPLATE_SPECS.map(spec => ({
    id: spec.id, label: spec.label, group: spec.group, desc: spec.desc, accent: spec.accent, pinned: spec.pinned,
    onSelect: () => loadTemplate(spec.build()),
  }));
  const activeTemplateContext = useMemo(
    () => detectTemplateContext({ name: workflowName, nodes, edges }, TEMPLATE_CANDIDATES, id => NODE_CATALOG.find(d => d.id === id)?.name || id),
    [workflowName, nodes, edges],
  );
  const gridStep = Math.max(10, Math.min(64, 24 * view.k));
  const canvasStyle = {
    '--kjl-gx': `${view.x}px`,
    '--kjl-gy': `${view.y}px`,
    '--kjl-g-step': `${gridStep}px`,
    '--kjl-g-major': `${gridStep * 5}px`,
  } as React.CSSProperties;

  return (
    <div className="h-screen flex flex-col bg-[#070b14] text-slate-200 overflow-hidden select-none">
      {/* ---------- TOP BAR ---------- */}
      <header className="kjl-header shrink-0 flex items-center gap-2 px-3 z-30 overflow-x-auto">
        <div className="flex items-center gap-2.5 min-w-0 shrink-0">
          <div className="kjl-logo w-9 h-9 rounded-xl flex items-center justify-center font-display font-bold text-[13px] tracking-tight shrink-0">KJL</div>
          <div className="leading-tight hidden md:block">
            <div className="font-display font-bold text-[13.5px] tracking-tight text-slate-50">KJL AutoCAD Studio</div>
            <div className="text-[10px] text-slate-500">Visual Programming · AutoCAD 2015–2027</div>
          </div>
        </div>
        <div className="h-7 w-px bg-slate-800 mx-0.5 hidden lg:block shrink-0" />
        <div className="hidden lg:block leading-tight shrink-0">
          <input value={workflowName} onChange={e => setWorkflowName(e.target.value)} className="bg-transparent font-bold text-[12.5px] text-slate-100 outline-none w-40 xl:w-52 hover:bg-slate-800/60 rounded-md px-1.5 py-0.5 focus:bg-slate-800 transition-colors" />
          <div className="text-[9.5px] text-emerald-400 flex items-center gap-1 px-1.5 tabular-nums"><CheckCircle2 size={10} />{savedAt}</div>
        </div>
        <div className="flex items-center gap-0.5 p-0.5 rounded-xl bg-[#070d19] border border-slate-800 ml-1 shrink-0">
          <button title="Annuler (Ctrl+Z)" disabled={!undoStack.current.length} onClick={undo} className="kjl-btn-icon !w-7 !h-7"><Undo2 size={14} /></button>
          <button title="Rétablir (Ctrl+Y)" disabled={!redoStack.current.length} onClick={redo} className="kjl-btn-icon !w-7 !h-7"><Redo2 size={14} /></button>
          <span className="w-px h-4 bg-slate-800 mx-0.5" />
          <button title="Nouveau workflow vierge — efface le canvas (annulable Ctrl+Z)" onClick={() => void clearCanvas({ name: 'Nouveau workflow' })} className="kjl-btn-icon !w-7 !h-7"><FilePlus2 size={14} /></button>
          <button title="Exporter .kjlflow.json (workflow seul)" onClick={exportWorkflow} className="kjl-btn-icon !w-7 !h-7"><Save size={14} /></button>
          <button title="Importer .kjlproject.json ou .kjlflow.json" onClick={() => fileRef.current?.click()} className="kjl-btn-icon !w-7 !h-7"><Upload size={14} /></button>
          <button
            data-tour="header-project"
            title="Projet complet (.kjlproject.json) & Instantanés locaux"
            onClick={() => setShowProjectModal(true)}
            className={`kjl-btn-icon !w-auto !px-2 !h-7 gap-1 text-[10.5px] font-bold ${showProjectModal ? 'bg-cyan-500/20 text-cyan-200' : 'text-cyan-300'}`}
          >
            <FolderArchive size={13} />
            <span className="hidden xl:inline">Projet</span>
            {projectSnapshots.length > 0 && (
              <span className="font-mono text-[9.5px] text-slate-400 tabular-nums">({projectSnapshots.length})</span>
            )}
          </button>
          <input ref={fileRef} type="file" accept=".json,.kjlflow.json,.kjlproject.json" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) importWorkflow(f); e.target.value = ''; }} />
        </div>
        <div className="flex-1 min-w-2" />
        <button data-tour="header-dryrun" onClick={() => setSimulation(s => { log(s ? 'Mode ÉCRITURE activé — les écritures DWG seront transactionnelles et confirmées si destructives' : 'Mode DRY-RUN — aucune modification du DWG', s ? 'warn' : 'info'); return !s; })}
          className={`kjl-btn hidden sm:inline-flex !py-1.5 !px-2.5 !text-[10.5px] ${simulation ? 'bg-amber-500/14 text-amber-300 border-amber-500/40 hover:bg-amber-500/22' : 'bg-rose-500/14 text-rose-300 border-rose-500/40 hover:bg-rose-500/22'}`}
          title="Dry-run ne modifie jamais le dessin">
          {simulation ? <Eye size={12} /> : <Zap size={12} />}{simulation ? 'DRY-RUN' : 'ÉCRITURE'}
        </button>
        <button
          data-tour="header-speed"
          onClick={() => { setShowTheme(false); setShowTemplates(false); setShowSimSpeed(v => !v); }}
          className={`kjl-btn hidden sm:inline-flex !py-1.5 !px-2 !text-[10.5px] font-mono tabular-nums shrink-0 ${
            showSimSpeed ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200' : 'kjl-btn-ghost text-slate-300'
          }`}
          title={`Vitesse de simulation : ${prefs.simStepMs} ms/nœud · smart animations ${prefs.smartAnimations ? 'ON' : 'OFF'}`}
          aria-label="Configurer la vitesse de simulation"
        >
          <Gauge size={12} className="text-cyan-300" />
          <span>{formatSpeedBadge(prefs.simStepMs)}</span>
        </button>
        <button data-tour="header-nlp" onClick={() => setShowNlp(true)} title="Assistant NLP : décrivez un workflow en français (Ctrl+K)" className="kjl-btn kjl-btn-accent-soft !py-1.5 !px-2.5 shrink-0">
          <Sparkles size={13} className="text-cyan-300" />
          <span className="hidden md:inline">Assistant</span>
          <kbd className="kjl-kbd hidden lg:inline-flex">Ctrl K</kbd>
        </button>
        <button
          data-tour="header-twin"
          onClick={() => void runTwinPreflight()}
          disabled={running || mode !== 'workflow' || twinBusy}
          title="Jumeau numérique : simuler le workflow hors-ligne et prédire les modifications, conflits et risques"
          className="kjl-btn kjl-btn-ghost hidden sm:inline-flex !py-1.5 !px-2.5"
        >
          <ShieldCheck size={13} className="text-cyan-300" />
          <span>{twinBusy ? 'Analyse…' : 'Pré-vol'}</span>
          {twinReport && !twinBusy && (
            <span className={`text-[9px] px-1 py-0.5 rounded font-black tabular-nums ${twinReport.ok ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/20 text-rose-300'}`}>{twinReport.riskScore}</span>
          )}
        </button>
        <button data-tour="header-debug" onClick={() => void executeGraph('step')} disabled={running || mode !== 'workflow'} title="Debug pas à pas" className="kjl-btn kjl-btn-ghost hidden sm:inline-flex !py-1.5 !px-2.5">
          <Bug size={13} />Debug
        </button>
        {running
          ? <button data-tour="header-run" onClick={stopRun} className="kjl-btn kjl-btn-danger !py-1.5 !px-3.5 shrink-0"><Square size={12} />Arrêter</button>
          : <button data-tour="header-run" onClick={() => void executeGraph('all')} disabled={mode !== 'workflow'} title="Exécuter tout le graphe (Ctrl+Entrée)" className="kjl-btn kjl-btn-primary !py-1.5 !px-3.5 shrink-0"><Play size={12} />Exécuter</button>}
        <button
          data-tour="header-bridge"
          onClick={() => setMode(m => m === 'bridge' ? 'workflow' : 'bridge')}
          title="Compiler, vérifier (10 gates) et déployer le plugin Bridge C# (AutoCAD 2015–2027)"
          className={`kjl-btn !py-1.5 !px-2.5 shrink-0 ${mode === 'bridge' ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200' : 'kjl-btn-ghost'}`}
        >
          <Cpu size={13} className="text-cyan-300" />
          <span className="hidden sm:inline">{mode === 'bridge' ? '← Workflow' : 'Bridge C#'}</span>
        </button>
        <button
          onClick={handleOpenCadManager}
          title="Lister les versions AutoCAD installées, ouvrir AutoCAD directement, voir les fichiers DWG ouverts et basculer entre sessions"
          className={`kjl-btn kjl-btn-ghost !py-1.5 !px-2.5 !text-[10.5px] shrink-0 ${showCadManager ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-200' : ''}`}
        >
          <Monitor size={13} className="text-cyan-300" />
          <span className="hidden sm:inline">AutoCAD</span>
          {(liveSessions.length + unbridgedProcesses.length > 0 || installedVersions.length > 0) && (
            <span className="font-mono text-[9.5px] tabular-nums text-cyan-300">
              {liveSessions.length + unbridgedProcesses.length > 0
                ? `${liveSessions.length + unbridgedProcesses.length}`
                : installedVersions.length}
            </span>
          )}
        </button>
        <button data-tour="header-connector" onClick={() => setShowConnector(true)} title="Connecteur AutoCAD — basculer Démo / Bridge Réel (HTTP 127.0.0.1)"
          className={`kjl-btn !py-1.5 !px-2.5 !text-[10.5px] shrink-0 ${
            isLiveMode
              ? (connected ? 'bg-emerald-500/14 border-emerald-500/45 text-emerald-200 hover:bg-emerald-500/22' : 'bg-rose-500/14 border-rose-500/45 text-rose-200 hover:bg-rose-500/22')
              : 'kjl-btn-ghost border-amber-500/30 text-amber-200'
          }`}>
          <span className={`w-2 h-2 rounded-full ${isLiveMode ? (connected ? 'bg-emerald-400 pulse-dot' : 'bg-rose-400') : 'bg-amber-400'}`} />
          <PlugZap size={12} className="hidden xl:block" />
          <span className="hidden md:inline max-w-[160px] truncate">
            {isLiveMode ? (connected ? `LIVE :${bridgeSettings.port} · ${liveDocName ?? 'OK'}` : `LIVE :${bridgeSettings.port} · hors-ligne`) : `AutoCAD ${activeRelease.year} · démo`}
          </span>
        </button>
        <button
          onClick={() => { setShowTemplates(false); setShowSimSpeed(false); setShowTheme(v => !v); }}
          title={`Apparence & thèmes — actif : ${theme.name}`}
          className={`kjl-btn kjl-btn-ghost !py-1.5 !px-2 shrink-0 ${showTheme ? 'border-cyan-400/60 bg-cyan-500/15' : ''}`}
          aria-label="Choisir un thème"
        >
          <Palette size={13} className="text-cyan-300" />
          <span className="flex -space-x-1">
            <span className="w-2.5 h-2.5 rounded-full border border-slate-900" style={{ background: theme.swatches[2] }} />
            <span className="w-2.5 h-2.5 rounded-full border border-slate-900" style={{ background: theme.swatches[3] }} />
          </span>
        </button>
        <button
          data-tour="help-btn"
          onClick={() => openHelp('guides')}
          title="Centre d’aide, testeur de jokers & visites guidées (F1 ou ?)"
          aria-label="Ouvrir le centre d’aide"
          className={`kjl-btn kjl-btn-ghost !py-1.5 !px-2 shrink-0 ${showHelp ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-200' : ''}`}
        >
          <HelpCircle size={13} className="text-cyan-300" />
          <span className="hidden xl:inline text-[11px]">Aide</span>
        </button>
        {running && (
          <div className="kjl-run-bar">
            <div className="kjl-run-bar-fill" style={{ width: `${Math.max(8, runProgress)}%` }} />
          </div>
        )}
      </header>

      {/* ---------- LIVE SESSIONS & OPEN DWG SWITCHER BAR ---------- */}
      {mode !== 'bridge' && (
        <CadSessionSwitcher
          isLiveMode={isLiveMode}
          connected={connected}
          activePort={bridgeSettings.port}
          basePort={discoveryBasePortRef.current}
          activeYear={activeRelease.year}
          demoDocName={activeDoc.name}
          demoDocPath={activeDoc.path}
          sessions={liveSessions}
          unbridgedProcesses={unbridgedProcesses}
          installedVersions={installedVersions}
          scanning={scanningSessions}
          switchingKey={switchingSessionKey}
          launchingKey={launchingCadKey}
          onSelectSessionOrDoc={(sess, doc) => { void handleSelectSessionOrDoc(sess, doc); }}
          onFocusUnbridged={(proc) => { void handleFocusUnbridged(proc); }}
          onLaunchVersion={(v) => { void handleLaunchAutoCad(v); }}
          onOpenCadManager={handleOpenCadManager}
          onRefresh={() => { if (refreshSessionsFnRef.current) refreshSessionsFnRef.current(true); else void refreshCadInventory(true); }}
          onOpenConnector={() => setShowConnector(true)}
          onOpenBridge={() => setMode('bridge')}
          onEnableLive={() => {
            setBridgeSettings(s => ({ ...s, runMode: 'live' }));
            log(`Mode Bridge Réel activé — scan des sessions AutoCAD ouvertes (${discoveryBasePortRef.current}–${Math.min(65535, discoveryBasePortRef.current + BRIDGE_PORT_SPAN - 1)})`, 'node');
          }}
        />
      )}

      {/* ---------- SUB BAR (workflow) ---------- */}
      {mode === 'workflow' && (
      <div className="h-10 shrink-0 flex items-center gap-1.5 px-2.5 bg-[#0a101d] border-b border-slate-800/80 z-20 overflow-x-auto">
        <button
          onClick={() => workspacePrefs.update({ leftCollapsed: !prefs.leftCollapsed })}
          title={prefs.leftCollapsed ? 'Afficher la bibliothèque (Ctrl+B)' : 'Masquer la bibliothèque (Ctrl+B)'}
          className="kjl-btn-icon !w-7 !h-7 shrink-0"
        >
          {prefs.leftCollapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
        </button>
        <button
          onClick={() => { setShowTheme(false); setShowTemplates(v => !v); }}
          className={`kjl-btn kjl-btn-ghost !py-1 !px-2.5 !text-[11px] shrink-0 ${showTemplates ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-200' : ''}`}
        >
          <FolderKanban size={12} className="text-cyan-300" />
          Templates
          <ChevronDown size={11} className={`transition-transform duration-150 ${showTemplates ? 'rotate-180' : ''}`} />
        </button>
        <HelpTip
          align="left"
          title="Démarrer vite & cibler avec * ?"
          body="Choisissez un modèle prêt à l’emploi ou glissez des nœuds sur le canvas. Utilisez * et ? dans les champs calques/blocs pour cibler un préfixe, suffixe ou motif multiple."
          actionLabel="Ouvrir le testeur * ?"
          onAction={() => openHelp('wildcards')}
        />
        <span className="w-px h-4 bg-slate-800 mx-0.5 shrink-0 hidden sm:block" />
        <div className="hidden sm:flex items-center gap-1">
          {templateEntries.filter(t => t.pinned).map(t => (
            <button
              key={t.id}
              onClick={t.onSelect}
              title={t.desc}
              className="shrink-0 inline-flex items-center gap-1.5 text-[10.5px] font-semibold px-2.5 py-1 rounded-lg bg-slate-800/55 hover:bg-cyan-500/15 hover:text-cyan-200 border border-slate-800 hover:border-cyan-500/35 text-slate-300 transition-all"
            >
              <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: t.accent }} />
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex-1 min-w-2" />
        <span className="hidden xl:inline-flex items-center gap-1.5 text-[10px] font-mono tabular-nums px-2 py-0.5 rounded-full bg-[#070d19] border border-slate-800 text-slate-400 shrink-0">
          {nodes.length} nœuds · {totalBricks} briques · {edges.length} liens
        </span>
        <button
          onClick={tidyView}
          disabled={!nodes.length}
          title="Nettoyer : efface la sélection, ferme les menus et ajuste la vue (conserve les nœuds)"
          className="kjl-btn kjl-btn-ghost !py-1 !px-2 !text-[10.5px] shrink-0"
        >
          <Broom size={12} /> <span className="hidden md:inline">Nettoyer la vue</span>
        </button>
        <button
          onClick={() => void clearCanvas()}
          disabled={!nodes.length}
          title="Tout effacer pour recréer de zéro (annulable Ctrl+Z)"
          className="kjl-btn kjl-btn-ghost !py-1 !px-2 !text-[10.5px] hover:!border-rose-500/45 hover:!text-rose-300 shrink-0"
        >
          <Trash2 size={12} /> <span className="hidden md:inline">Tout effacer</span>
        </button>
        <button
          onClick={() => workspacePrefs.update({ rightCollapsed: !prefs.rightCollapsed })}
          title={prefs.rightCollapsed ? 'Afficher l’inspecteur (Ctrl+B)' : 'Masquer l’inspecteur (Ctrl+B)'}
          className="kjl-btn-icon !w-7 !h-7 shrink-0"
        >
          {prefs.rightCollapsed ? <PanelRightOpen size={14} /> : <PanelRightClose size={14} />}
        </button>
      </div>
      )}

      {/* ---------- BODY ---------- */}
      <div className="flex-1 flex min-h-0">
        {/* rail */}
        <nav data-tour="rail-studios" className="w-[58px] shrink-0 bg-[#0b1220] border-r border-slate-800/90 flex flex-col items-center py-2 gap-1 z-20 overflow-y-auto">
          {railItems.map(r => (
            <button key={r.mode} title={r.label + (r.mode === 'workflow' ? ' (Mode B)' : r.mode === 'bridge' ? ' (Compiler, vérifier & déployer 2015–2027)' : ' (Mode A — outil autonome)')} onClick={() => setMode(r.mode)}
              className={`kjl-rail-btn ${mode === r.mode ? 'is-active' : ''}`}>
              <r.icon size={16} />{r.label}
              {r.mode === 'bridge' && (
                <span className={`absolute top-1.5 right-2 w-1.5 h-1.5 rounded-full ${bridgeSummary.liveVerified ? 'bg-emerald-400 pulse-dot' : bridgeSummary.verified ? 'bg-emerald-400' : 'bg-amber-400'}`} />
              )}
            </button>))}
          <div className="flex-1" />
          <div className="text-[7.5px] text-slate-500 font-mono text-center leading-tight px-1 py-1 opacity-75">v3.0<br />OOP</div>
        </nav>

        {/* library */}
        {mode === 'workflow' && !prefs.leftCollapsed && (
          <>
          <aside data-tour="library-panel" style={{ width: prefs.leftWidth }} className="shrink-0 bg-[#0a101d] flex flex-col min-h-0 z-10">
            <div className="p-2.5 border-b border-slate-800/80 space-y-2">
              <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#070d19] border border-slate-800 text-[10.5px] font-bold">
                <button onClick={() => setLibTab('nodes')} className={`py-1 rounded-md transition-colors ${libTab === 'nodes' ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/35' : 'text-slate-400 hover:text-slate-200'}`}>
                  Nœuds ({NODE_CATALOG.length})
                </button>
                <button onClick={() => setLibTab('bricks')} className={`py-1 rounded-md transition-colors inline-flex items-center justify-center gap-1 ${libTab === 'bricks' ? 'bg-teal-500/20 text-teal-200 border border-teal-500/35' : 'text-slate-400 hover:text-slate-200'}`}>
                  <Blocks size={11} /> Briques ({BRICK_CATALOG.length})
                </button>
              </div>
              <div className="flex items-center gap-2 bg-[#0b1220] border border-slate-700/60 rounded-md px-2 py-1.5 focus-within:border-cyan-500/60">
                <Search size={13} className="text-slate-500 shrink-0" />
                <input value={search} onChange={e => setSearch(e.target.value)} placeholder={libTab === 'nodes' ? 'Nœud… (pipeline, PT, calque)' : 'Brique… (OVERKILL, OSNAP, Réseau)'} className="bg-transparent outline-none text-xs w-full placeholder:text-slate-600" />
                {search && <button onClick={() => setSearch('')}><X size={12} className="text-slate-500" /></button>}
              </div>
            </div>
            <div className="flex-1 overflow-y-auto pb-3">
              {libTab === 'nodes' ? (
                <>
                  {favorites.size > 0 && !search && (
                    <div className="px-2 pt-2">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300/90 px-1 pb-1">★ Favoris</div>
                      {NODE_CATALOG.filter(d => favorites.has(d.id)).map(d => <LibraryRow key={d.id} def={d} fav onToggleFav={() => toggleFav(d.id)} onAdd={() => addAtCenter(d.id)} />)}
                    </div>)}
                  {subWorkflows.length > 0 && !search && (
                    <div className="px-2 pt-2">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-300/90 px-1 pb-1">
                        Sous-workflows ({subWorkflows.length})
                      </div>
                      <div className="space-y-1">
                        {subWorkflows.map(sw => {
                          const isEditing = editingSwLibId === sw.id;
                          const commitLibRename = () => {
                            if (swRenameCancelRef.current) {
                              swRenameCancelRef.current = false;
                              setEditingSwLibId(null);
                              return;
                            }
                            renameSubWorkflowById(sw.id, editingSwLibName);
                            setEditingSwLibId(null);
                          };
                          return (
                            <div key={sw.id} className="group flex items-center gap-1.5 px-2 py-1.5 rounded-lg border border-slate-800/80 bg-[#0b1220] hover:border-cyan-500/40">
                              <Workflow size={13} className="text-cyan-300 shrink-0" />
                              <div className="flex-1 min-w-0 leading-tight">
                                {isEditing ? (
                                  <input
                                    type="text"
                                    autoFocus
                                    value={editingSwLibName}
                                    onChange={e => setEditingSwLibName(e.target.value)}
                                    onKeyDown={e => {
                                      if (e.key === 'Enter') { e.preventDefault(); commitLibRename(); }
                                      else if (e.key === 'Escape') { e.preventDefault(); swRenameCancelRef.current = true; setEditingSwLibId(null); }
                                    }}
                                    onBlur={commitLibRename}
                                    maxLength={80}
                                    className="w-full px-1.5 py-0.5 rounded bg-[#070d19] border border-cyan-400/70 text-[11px] font-semibold text-slate-100 focus:outline-none"
                                  />
                                ) : (
                                  <>
                                    <div
                                      onDoubleClick={() => { setEditingSwLibId(sw.id); setEditingSwLibName(sw.name); }}
                                      title={`${sw.name} — double-cliquer pour renommer`}
                                      className="text-[11px] font-semibold text-slate-200 truncate cursor-text"
                                    >
                                      {sw.name}
                                    </div>
                                    <div className="text-[9px] font-mono text-slate-500 truncate">{sw.nodes.length} nœuds · {sw.edges.length} liens</div>
                                  </>
                                )}
                              </div>
                              {isEditing ? (
                                <button
                                  type="button"
                                  title="Valider le nouveau nom"
                                  onMouseDown={e => { e.preventDefault(); commitLibRename(); }}
                                  className="w-5 h-5 rounded bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 flex items-center justify-center shrink-0"
                                >
                                  <Check size={11} />
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    title="Renommer ce sous-workflow"
                                    onClick={() => { setEditingSwLibId(sw.id); setEditingSwLibName(sw.name); }}
                                    className="w-5 h-5 rounded hover:bg-slate-800 text-slate-400 hover:text-cyan-300 flex items-center justify-center shrink-0 opacity-0 group-hover:opacity-100"
                                  >
                                    <Pencil size={10} />
                                  </button>
                                  <button
                                    type="button"
                                    title="Insérer ce sous-workflow sur le canvas"
                                    onClick={() => {
                                      const created = addAtCenter('core.subworkflow');
                                      setNodes(prev => prev.map(x => x.id === created.id ? { ...x, params: { subworkflowId: sw.id, label: sw.name } } : x));
                                      log(`Sous-workflow « ${sw.name} » inséré sur le canvas.`, 'success');
                                    }}
                                    className="w-5 h-5 rounded bg-slate-800 hover:bg-cyan-500 hover:text-slate-950 text-slate-300 flex items-center justify-center shrink-0"
                                  >
                                    <Plus size={11} />
                                  </button>
                                  <button
                                    type="button"
                                    title="Supprimer ce sous-workflow de la bibliothèque"
                                    onClick={() => {
                                      setSubWorkflows(prev => prev.filter(x => x.id !== sw.id));
                                      log(`Sous-workflow « ${sw.name} » supprimé de la bibliothèque.`, 'info');
                                    }}
                                    className="w-5 h-5 rounded hover:bg-rose-500/20 text-slate-500 hover:text-rose-300 flex items-center justify-center shrink-0 opacity-0 group-hover:opacity-100"
                                  >
                                    <Trash2 size={10} />
                                  </button>
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {CATEGORIES.map(cat => {
                    const items = filteredCatalog.filter(d => d.cat === cat.id);
                    if (!items.length) return null;
                    const open = search ? true : catOpen[cat.id] !== false;
                    return (
                      <div key={cat.id} className="px-2 pt-2">
                        <button onClick={() => setCatOpen(s => ({ ...s, [cat.id]: !(s[cat.id] !== false) }))} className="w-full flex items-center gap-1.5 px-1 py-1 text-left">
                          {open ? <ChevronDown size={12} className="text-slate-500" /> : <ChevronRight size={12} className="text-slate-500" />}
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ background: cat.color }} />
                          <span className="text-[11px] font-bold text-slate-200 flex-1">{cat.label}</span>
                          <span className="text-[10px] font-mono text-slate-600">{items.length}</span>
                        </button>
                        {open && items.map(d => <LibraryRow key={d.id} def={d} fav={favorites.has(d.id)} onToggleFav={() => toggleFav(d.id)} onAdd={() => addAtCenter(d.id)} />)}
                      </div>);
                  })}
                  {!filteredCatalog.length && <div className="p-4 text-xs text-slate-500 text-center">Aucun nœud pour « {search} ».</div>}
                </>
              ) : (
                <>
                  {(['option', 'subtask', 'aux', 'pipeline'] as BrickKind[]).map(kind => {
                    const items = filteredBricks.filter(b => b.kind === kind);
                    if (!items.length) return null;
                    const km = BRICK_KIND_META[kind];
                    return (
                      <div key={kind} className="px-2 pt-2">
                        <div className="flex items-center gap-1.5 px-1 pb-1 text-[10px] font-black uppercase tracking-wider" style={{ color: km.color }}>
                          <span className="w-1.5 h-1.5 rounded-full" style={{ background: km.color }} />
                          {km.label}
                          <span className="ml-auto font-mono text-slate-600">{items.length}</span>
                        </div>
                        {items.map(bd => (
                          <div
                            key={bd.id}
                            draggable
                            onDragStart={e => { e.dataTransfer.setData('brick-def', bd.id); e.dataTransfer.effectAllowed = 'copy'; }}
                            title={`${bd.acadRef} — ${bd.desc}`}
                            className="flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-slate-800/80 border border-transparent hover:border-teal-500/35 cursor-grab active:cursor-grabbing"
                          >
                            <span className="font-mono text-[9.5px] font-black w-7 py-0.5 text-center rounded shrink-0" style={{ background: bd.color + '24', color: bd.color }}>[{bd.key}]</span>
                            <span className="flex-1 min-w-0 leading-tight">
                              <span className="block text-[11px] font-semibold text-slate-200 truncate">{bd.name}</span>
                              <span className="block text-[8.5px] font-mono text-slate-500 truncate">{bd.acadRef}</span>
                            </span>
                            <button
                              onClick={() => {
                                if (selectedId) attachBrickToNode(selectedId, bd.id);
                                else {
                                  const created = addNode('pipe.chain', 320, 160);
                                  attachBrickToNode(created.id, bd.id);
                                }
                              }}
                              title={selectedId ? 'Attacher au nœud sélectionné' : 'Créer un Pipeline avec cette brique'}
                              className="w-5 h-5 rounded bg-slate-800 border border-slate-700 text-slate-300 hover:bg-teal-400 hover:text-slate-950 flex items-center justify-center shrink-0"
                            >
                              <Plus size={10} />
                            </button>
                          </div>
                        ))}
                      </div>
                    );
                  })}
                  {!filteredBricks.length && <div className="p-4 text-xs text-slate-500 text-center">Aucune brique pour « {search} ».</div>}
                </>
              )}
            </div>
            <div className="p-2 border-t border-slate-800/80 text-[10px] text-slate-500 leading-relaxed">
              {libTab === 'bricks'
                ? <>Glissez une brique sur <span className="text-teal-300 font-semibold">n’importe quel nœud</span> (ou sur le fond pour créer un Pipeline AutoCAD).</>
                : <>Chaque nœud accepte des <span className="text-cyan-300 font-semibold">briques d’options AutoCAD</span> (PRÉ / OPT / POST) envoyées au vrai Bridge C#.</>}
            </div>
          </aside>
          <div
            className="kjl-splitter-x"
            onPointerDown={e => startPanelResize('left', e)}
            onDoubleClick={() => workspacePrefs.update({ leftWidth: DEFAULT_WORKSPACE_PREFS.leftWidth })}
            title="Glisser pour redimensionner · double-clic pour réinitialiser"
          />
          </>
        )}

        {/* center */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0">
          {mode === 'workflow' ? (
            <div data-tour="canvas-area" ref={canvasRef} onPointerDown={onCanvasPointerDown} onContextMenu={onCanvasContextMenu} onWheel={onWheel}
              onDragOver={e => e.preventDefault()}
              onDrop={e => {
                e.preventDefault();
                setBrickDropTarget(null);
                const w = toWorld(e.clientX, e.clientY);
                const defId = e.dataTransfer.getData('node-def');
                if (defId) { addNode(defId, workspacePrefs.snap(w.x - NODE_W / 2), workspacePrefs.snap(w.y - 20)); return; }
                const bId = e.dataTransfer.getData('brick-def');
                if (bId && brickDef(bId)) {
                  const created = addNode('pipe.chain', workspacePrefs.snap(w.x - NODE_W / 2), workspacePrefs.snap(w.y - 20));
                  attachBrickToNode(created.id, bId);
                }
              }}
              style={canvasStyle}
              className={`kjl-canvas kjl-canvas-${prefs.gridStyle} flex-1 relative overflow-hidden min-h-0 ${canvasTool === 'pan' || spacePan ? 'cursor-grab active:cursor-grabbing' : selectionBox ? 'cursor-crosshair' : 'cursor-default'}`}>
              {/* world */}
              <div
                className="absolute inset-0 pointer-events-none z-[1]"
                style={{
                  transform: `translate(${view.x}px,${view.y}px) scale(${view.k})`,
                  transformOrigin: '0 0',
                  transition: autoFollowActive && prefs.motion === 'full' ? 'transform 460ms cubic-bezier(0.22, 1, 0.36, 1)' : undefined,
                }}
              >
                <svg className="absolute left-0 top-0 overflow-visible" width="6000" height="4000">
                  {edges.map(e => {
                    const fn = nodes.find(n => n.id === e.from), tn = nodes.find(n => n.id === e.to);
                    if (!fn || !tn) return null;
                    const fo = nodeDef(fn.defId).outs.findIndex(o => o.name === e.fromPort);
                    const ti = nodeDef(tn.defId).ins.findIndex(o => o.name === e.toPort);
                    const x1 = fn.x + NODE_W, y1 = fn.y + portY(Math.max(0, fo));
                    const x2 = tn.x, y2 = tn.y + portY(Math.max(0, ti));
                    const col = TYPE_COLORS[nodeDef(fn.defId).outs[Math.max(0, fo)]?.type || 'Any'];
                    const active = fn.state === 'success';
                    const isErrEdge = fn.state === 'error';
                    const isFlowing = flowingEdgeIds.has(e.id);
                    const isRun = isFlowing || fn.state === 'running' || tn.state === 'running';
                    const isEdgeSel = selectedEdgeId === e.id;
                    const isEdgeHov = hoveredEdgeId === e.id;
                    const showDel = isEdgeSel || isEdgeHov;
                    const geom = edgeRouter.route(prefs.edgeStyle, x1, y1, x2, y2);
                    const flowDur = getWireFlowDurationSec(prefs.simStepMs);
                    const showPacket = isFlowing && prefs.smartAnimations && prefs.motion === 'full';
                    return (
                      <g
                        key={e.id}
                        data-edge-hit="1"
                        onMouseEnter={() => setHoveredEdgeId(e.id)}
                        onMouseLeave={() => setHoveredEdgeId(h => h === e.id ? null : h)}
                        onPointerDown={ev => { ev.stopPropagation(); setSelectedEdgeId(e.id); setSelectedId(null); }}
                      >
                        <path d={geom.d} fill="none" stroke="transparent" strokeWidth={16} className="kjl-edge-hit" />
                        {(active || showDel || isRun || isErrEdge) && (
                          <path
                            d={geom.d}
                            fill="none"
                            stroke={isErrEdge ? '#f43f5e' : col}
                            strokeWidth={showDel ? 8 : isFlowing ? 9 : 6}
                            opacity={showDel ? 0.28 : isFlowing ? 0.26 : 0.14}
                            className="kjl-edge-path"
                          />
                        )}
                        <path
                          d={geom.d}
                          fill="none"
                          stroke={isErrEdge ? '#f43f5e' : col}
                          strokeWidth={showDel ? 3 : isFlowing ? 3 : active ? 2.6 : 2}
                          strokeLinecap="round"
                          opacity={showDel || active || isRun || isErrEdge ? 0.96 : (isLight ? 0.72 : 0.52)}
                          className={`kjl-edge-path ${isFlowing ? 'kjl-edge-flowing' : isRun ? 'kjl-edge-running' : ''}`}
                          style={isRun ? { animationDuration: `${flowDur}s` } : undefined}
                        />
                        {showPacket && (
                          <g pointerEvents="none">
                            <circle r={7} fill={col} opacity={0.28}>
                              <animateMotion dur={`${Math.max(0.28, flowDur * 0.62)}s`} repeatCount="indefinite" path={geom.d} />
                            </circle>
                            <circle r={3.6} fill="#ffffff" stroke={col} strokeWidth={1.6}>
                              <animateMotion dur={`${Math.max(0.28, flowDur * 0.62)}s`} repeatCount="indefinite" path={geom.d} />
                            </circle>
                          </g>
                        )}
                        {showDel && (
                          <g
                            data-edge-del="1"
                            style={{ pointerEvents: 'auto', cursor: 'pointer' }}
                            onPointerDown={ev => { ev.stopPropagation(); disconnect(e.id); }}
                          >
                            <title>Couper cette connexion</title>
                            <circle cx={geom.midX} cy={geom.midY} r={10} fill="#f43f5e" stroke="var(--kjl-bg-surface)" strokeWidth={2} />
                            <path d={`M ${geom.midX - 3.2} ${geom.midY - 3.2} L ${geom.midX + 3.2} ${geom.midY + 3.2} M ${geom.midX + 3.2} ${geom.midY - 3.2} L ${geom.midX - 3.2} ${geom.midY + 3.2}`} stroke="#ffffff" strokeWidth={1.8} strokeLinecap="round" />
                          </g>
                        )}
                      </g>
                    );
                  })}
                  {wire && (() => {
                    const fn = nodes.find(n => n.id === wire.from); if (!fn) return null;
                    const fo = nodeDef(fn.defId).outs.findIndex(o => o.name === wire.fromPort);
                    const col = TYPE_COLORS[nodeDef(fn.defId).outs[Math.max(0, fo)]?.type || 'Any'];
                    const x1 = fn.x + NODE_W, y1 = fn.y + portY(Math.max(0, fo));
                    const geom = edgeRouter.route(prefs.edgeStyle, x1, y1, wire.x, wire.y);
                    return (
                      <g>
                        <path d={geom.d} fill="none" stroke={col} strokeWidth={6} opacity={0.22} />
                        <path d={geom.d} fill="none" stroke={col} strokeWidth={2.5} strokeLinecap="round" className="kjl-edge-running" opacity={0.96} />
                        <circle cx={wire.x} cy={wire.y} r={4.5} fill={col} />
                      </g>
                    );
                  })()}
                </svg>
                {nodes.map(n => {
                  const def = nodeDef(n.defId);
                  const Icon = catIcon(def.cat);
                  const isSel = selectedIds.includes(n.id);
                  const isWaiting = n.id === waitingNodeId;
                  const isDrag = n.id === draggingId || (Boolean(draggingId) && selectedIds.includes(draggingId!) && isSel);
                  const connectedIns = new Set(edges.filter(e => e.to === n.id).map(e => e.toPort));
                  const connectedOuts = new Set(edges.filter(e => e.from === n.id).map(e => e.fromPort));
                  const firstOut = Object.entries(n.outputs)[0];
                  const rows = Math.max(def.ins.length, def.outs.length, 1);
                  const nBricks = n.bricks || [];
                  const isDrop = brickDropTarget === n.id;
                  const isPausedHere = n.id === pausedNodeId;
                  const isReceiving = n.id === receivingNodeId;
                  const justState = justStateMap[n.id];
                  const traceMap = new Map((n.brickTraces || []).map(t => [t.id, t]));
                  const stateCls = [
                    isDrop ? 'is-drop'
                      : isWaiting ? 'is-waiting'
                        : isReceiving ? 'is-receiving'
                          : n.state === 'running' ? 'is-running'
                            : n.state === 'error' ? 'is-error'
                              : n.state === 'warning' ? 'is-warning'
                                : n.state === 'success' ? 'is-success'
                                  : n.state === 'skipped' ? 'is-skipped'
                                    : running && n.state === 'ready' ? 'is-ready'
                                      : '',
                    isSel ? 'is-selected' : '',
                    justState === 'success' ? 'is-just-success' : justState === 'error' ? 'is-just-error' : '',
                  ].filter(Boolean).join(' ');
                  return (
                    <div key={n.id} data-node="1" data-nodeid={n.id}
                      onPointerDown={e => startNodeDrag(e, n)}
                      onMouseEnter={e => scheduleHoverHelp(e, n.id)}
                      onMouseLeave={hideHoverHelp}
                      onDoubleClick={() => void executeGraph('selected', n.id)}
                      onDragOver={e => { if (e.dataTransfer.types.includes('brick-def')) { e.preventDefault(); e.stopPropagation(); if (brickDropTarget !== n.id) setBrickDropTarget(n.id); } }}
                      onDragLeave={() => { if (brickDropTarget === n.id) setBrickDropTarget(null); }}
                      onDrop={e => {
                        const bId = e.dataTransfer.getData('brick-def');
                        if (bId) { e.preventDefault(); e.stopPropagation(); setBrickDropTarget(null); attachBrickToNode(n.id, bId); }
                      }}
                      className={`kjl-node absolute pointer-events-auto ${stateCls} ${isDrag ? 'is-dragging' : ''} ${isPausedHere ? 'ring-2 ring-amber-400 shadow-[0_0_24px_rgba(251,191,36,0.35)]' : ''}`}
                      style={{ left: n.x, top: n.y, width: NODE_W }}>
                      {/* Floating quick actions on hover/select */}
                      <div data-nodrag="1" className="kjl-node-actions kjl-glass-strong absolute -top-7 right-0 flex items-center gap-0.5 px-1 py-0.5 rounded-lg border border-slate-700/80">
                        <button onClick={() => void executeGraph('selected', n.id)} title="Exécuter ce nœud" className="p-1 rounded hover:bg-emerald-500/20 text-emerald-300"><Play size={10} /></button>
                        {n.defId === 'core.subworkflow' && (
                          <>
                            <button
                              onClick={e => {
                                e.stopPropagation();
                                const swId = String(n.params?.subworkflowId || '');
                                const linked = subWorkflows.find(x => x.id === swId);
                                if (linked) setSwModal({ mode: 'rename', subworkflowId: linked.id, defaultName: linked.name });
                              }}
                              disabled={!subWorkflows.some(x => x.id === String(n.params?.subworkflowId || ''))}
                              title="Renommer ce sous-workflow"
                              className="p-1 rounded hover:bg-cyan-500/20 text-cyan-300 disabled:opacity-35"
                            >
                              <Pencil size={10} />
                            </button>
                            <button
                              onClick={e => { e.stopPropagation(); uncompactSubWorkflowNode(n.id); }}
                              title="Décompacter ce sous-workflow"
                              className="p-1 rounded hover:bg-amber-500/20 text-amber-300"
                            >
                              <Maximize2 size={10} />
                            </button>
                          </>
                        )}
                        <button onClick={() => handleToggleBreakpoint(n.id)} title={n.breakpoint ? 'Retirer le point d’arrêt (F9)' : 'Poser un point d’arrêt (F9)'} className={`p-1 rounded hover:bg-rose-500/20 ${n.breakpoint ? 'text-rose-400' : 'text-slate-400'}`}><CircleDot size={10} /></button>
                        <button onClick={() => { setSelectedId(n.id); setPipelineNodeId(n.id); }} title="Éditeur de pipeline" className="p-1 rounded hover:bg-cyan-500/20 text-cyan-300"><Workflow size={10} /></button>
                        <button onClick={() => duplicateNode(n)} title="Dupliquer (Ctrl+D)" className="p-1 rounded hover:bg-slate-800 text-slate-300"><Copy size={10} /></button>
                        <button onClick={() => deleteNode(n.id)} title="Supprimer (Suppr)" className="p-1 rounded hover:bg-rose-500/20 text-rose-300"><Trash2 size={10} /></button>
                      </div>
                      <div className="h-[35px] rounded-t-[11px] flex items-center gap-1.5 px-2 cursor-grab active:cursor-grabbing border-b border-black/40 relative overflow-hidden" style={{ background: `linear-gradient(90deg, ${catColor(def.cat)}${isLight ? '28' : '38'}, var(--kjl-bg-surface) 74%)` }}>
                        <span className="absolute left-0 top-0 bottom-0 w-[2.5px]" style={{ background: n.breakpoint ? '#fb7185' : catColor(def.cat) }} />
                        <span className="w-5 h-5 rounded-md flex items-center justify-center shrink-0" style={{ background: catColor(def.cat) + '2c', color: catColor(def.cat) }}><Icon size={12} /></span>
                        <div className="flex-1 min-w-0 leading-tight">
                          {(() => {
                            const linkedSw = n.defId === 'core.subworkflow'
                              ? subWorkflows.find(x => x.id === String(n.params?.subworkflowId || ''))
                              : undefined;
                            const nodeTitle = n.defId === 'core.subworkflow'
                              ? (String(n.params?.label || '').trim() || linkedSw?.name || def.name)
                              : def.name;
                            const nodeSubtitle = n.defId === 'core.subworkflow'
                              ? (linkedSw ? `${linkedSw.nodes.length} nœuds · ${linkedSw.edges.length} liens` : 'Sous-workflow non lié')
                              : `${getAcadCommandName(def)} · ${def.code}`;
                            return (
                              <>
                                <div className="text-[10.5px] font-bold text-slate-100 truncate" title={nodeTitle}>{nodeTitle}</div>
                                <div className="text-[8px] font-mono text-slate-500 truncate">{nodeSubtitle}</div>
                              </>
                            );
                          })()}
                        </div>
                        {n.breakpoint && (
                          <button
                            data-nodrag="1"
                            onClick={e => { e.stopPropagation(); handleToggleBreakpoint(n.id); }}
                            title="Point d’arrêt actif (cliquer pour retirer)"
                            className="w-3.5 h-3.5 rounded-full bg-rose-500/20 border border-rose-400 flex items-center justify-center shrink-0"
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                          </button>
                        )}
                        {(() => {
                          const statusKey = n.state === 'running' ? 'running'
                            : isPausedHere ? 'paused'
                              : isWaiting ? 'waiting'
                                : isReceiving ? 'receiving'
                                  : n.state;
                          const statusMeta: Record<string, { label: string; title: string; pulse?: boolean }> = {
                            idle: { label: 'PRÊT', title: 'Exécuter ce nœud maintenant' },
                            ready: { label: 'PRÊT', title: 'En attente d’exécution — cliquer pour lancer' },
                            running: { label: 'EXÉC.', title: 'Exécution en cours…' },
                            receiving: { label: 'FLUX', title: 'Réception des données entrantes…', pulse: true },
                            waiting: { label: 'ATT.', title: 'En attente de confirmation — cliquer pour inspecter', pulse: true },
                            paused: { label: 'PAUSE', title: 'En pause sur un point d’arrêt — cliquer pour inspecter', pulse: true },
                            success: { label: 'OK', title: `Exécuté avec succès${n.ms !== undefined ? ` (${n.ms} ms)` : ''} — cliquer pour relancer` },
                            warning: { label: 'WARN', title: 'Exécuté avec avertissement — cliquer pour inspecter' },
                            error: { label: 'ERR.', title: 'Erreur d’exécution — cliquer pour ouvrir le diagnostic' },
                            skipped: { label: 'IGN.', title: 'Nœud ignoré — cliquer pour exécuter' },
                          };
                          const meta = statusMeta[statusKey] || statusMeta.idle;
                          const isLiveNode = n.execSource?.startsWith('live');
                          const syncKey = bridgeSettings.runMode !== 'live'
                            ? 'demo'
                            : n.state === 'running'
                              ? 'syncing'
                              : connected && isLiveNode
                                ? 'live'
                                : connected
                                  ? 'connected'
                                  : 'offline';
                          const syncTitle = syncKey === 'syncing'
                            ? 'Synchronisation AutoCAD en cours…'
                            : syncKey === 'live'
                              ? 'Synchronisé en direct avec AutoCAD — cliquer pour resynchroniser'
                              : syncKey === 'connected'
                                ? 'Bridge AutoCAD connecté — cliquer pour synchroniser le DWG'
                                : syncKey === 'offline'
                                  ? 'Bridge AutoCAD hors-ligne — cliquer pour tenter la synchronisation'
                                  : `Mode démo local (${def.engine}) — aucune sync AutoCAD`;
                          const handleStatusClick = (e: React.MouseEvent<HTMLButtonElement>) => {
                            e.stopPropagation();
                            const matchingDiag = [...diagnostics].reverse().find(d => d.nodeId === n.id);
                            if (statusKey === 'error') {
                              setSelectedId(n.id);
                              if (matchingDiag) {
                                setActiveDiagnosticId(matchingDiag.id);
                                setBottomTab('diagnostic');
                                setIsBottomOpen(true);
                              } else {
                                setBottomTab('console');
                                setIsBottomOpen(true);
                              }
                              return;
                            }
                            if (statusKey === 'paused' || statusKey === 'waiting' || statusKey === 'warning' || statusKey === 'receiving') {
                              setSelectedId(n.id);
                              if (statusKey === 'warning' && matchingDiag) {
                                setActiveDiagnosticId(matchingDiag.id);
                                setBottomTab('diagnostic');
                                setIsBottomOpen(true);
                              }
                              return;
                            }
                            if (statusKey !== 'running') {
                              void executeGraph('selected', n.id);
                            }
                          };
                          const handleSyncClick = (e: React.MouseEvent<HTMLButtonElement>) => {
                            e.stopPropagation();
                            if (bridgeSettings.runMode === 'live') {
                              void syncLiveDwg();
                            } else {
                              setSelectedId(n.id);
                            }
                          };
                          return (
                            <div data-nodrag="1" className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                data-nodrag="1"
                                data-sync={syncKey}
                                onClick={handleSyncClick}
                                title={syncTitle}
                                aria-label={syncTitle}
                                className="kjl-sync-indicator"
                              >
                                <span className="kjl-sync-dot" />
                              </button>
                              <NodeStatusButton
                                node={n}
                                def={def}
                                statusKey={statusKey as NodeStatusKey}
                                label={meta.label}
                                actionHint={
                                  statusKey === 'running' ? 'Exécution…'
                                    : statusKey === 'paused' || statusKey === 'waiting' || statusKey === 'warning' || statusKey === 'receiving'
                                      ? 'Clic : inspecter'
                                      : statusKey === 'success' ? 'Clic : relancer'
                                        : statusKey === 'error' ? 'Clic : diagnostiquer'
                                          : 'Clic : exécuter'
                                }
                                pulse={meta.pulse}
                                isLiveMode={bridgeSettings.runMode === 'live'}
                                connected={connected}
                                simulation={simulation}
                                disabled={statusKey === 'running'}
                                onClick={handleStatusClick}
                              />
                            </div>
                          );
                        })()}
                        {n.state === 'running' && prefs.smartAnimations && <div className="kjl-node-run-strip" />}
                      </div>
                      <div className="rounded-b-[11px] px-1.5 pt-1.5 pb-1.5 text-slate-300">
                        {Array.from({ length: rows }).map((_, i) => (
                          <div key={i} className="flex items-center justify-between h-5 relative">
                            <span className="flex items-center gap-1 min-w-0">
                              {def.ins[i] ? <>
                                <button data-port="in" data-inport="1" data-node={n.id} data-toport={def.ins[i].name}
                                  className="kjl-port -ml-[13px]"
                                  style={{ color: TYPE_COLORS[def.ins[i].type], borderColor: TYPE_COLORS[def.ins[i].type], background: connectedIns.has(def.ins[i].name) ? TYPE_COLORS[def.ins[i].type] : 'var(--kjl-bg-chrome)' }}
                                  title={`${def.ins[i].name} : ${def.ins[i].type}${def.ins[i].def !== undefined ? ' = ' + def.ins[i].def : ''}`} />
                                <span className="text-[9.5px] truncate">{def.ins[i].name}</span>
                                <span className="text-[7.5px] font-mono shrink-0" style={{ color: TYPE_COLORS[def.ins[i].type] }}>{def.ins[i].type}</span>
                              </> : <span />}
                            </span>
                            <span className="flex items-center gap-1 min-w-0">
                              {def.outs[i] ? <>
                                <span className="text-[7.5px] font-mono shrink-0" style={{ color: TYPE_COLORS[def.outs[i].type] }}>{def.outs[i].type}</span>
                                <span className="text-[9.5px] truncate">{def.outs[i].name}</span>
                                <button data-port="out" onPointerDown={e => startWire(e, n.id, def.outs[i].name, i)}
                                  className="kjl-port -mr-[13px]"
                                  style={{ color: TYPE_COLORS[def.outs[i].type], borderColor: TYPE_COLORS[def.outs[i].type], background: connectedOuts.has(def.outs[i].name) ? TYPE_COLORS[def.outs[i].type] : 'var(--kjl-bg-chrome)' }}
                                  title={`Glisser pour connecter · ${def.outs[i].name} : ${def.outs[i].type}`} />
                              </> : <span />}
                            </span>
                          </div>))}
                        {(def.params || []).some(p => p.type !== 'textarea') && (
                          <div className="flex flex-wrap gap-1 pt-1 px-0.5">
                            {(def.params || []).filter(p => p.type !== 'textarea').slice(0, 3).map(p => (
                              <span key={p.key} className="text-[8.5px] font-mono px-1.5 py-0.5 rounded bg-slate-800/90 text-amber-200/90 border border-slate-700/50 truncate max-w-[106px]">{p.label.replace(' =', '')}={String(n.params[p.key] ?? p.def)}</span>))}
                          </div>)}
                        {/* Pile de briques / options AutoCAD */}
                        <div data-nodrag="1" className="mt-1.5 pt-1 border-t border-slate-800/80 space-y-0.5">
                          <div className="flex items-center justify-between px-0.5">
                            <button
                              onClick={() => setNodes(ns => ns.map(x => x.id === n.id ? { ...x, bricksCollapsed: !x.bricksCollapsed } : x))}
                              className="inline-flex items-center gap-1 text-[8px] font-mono font-bold uppercase tracking-wide text-slate-400 hover:text-teal-200"
                            >
                              <Blocks size={8.5} className="text-teal-300" />
                              {nBricks.length ? `${nBricks.filter(b => b.enabled).length}/${nBricks.length} brique${nBricks.length > 1 ? 's' : ''}` : 'Options'}
                              {nBricks.length > 0 && (n.bricksCollapsed ? <ChevronRight size={8.5} /> : <ChevronDown size={8.5} />)}
                            </button>
                            <div className="flex items-center gap-1">
                              {nBricks.length > 0 && (
                                <button onClick={() => { setSelectedId(n.id); setPipelineNodeId(n.id); }} className="text-[7.5px] font-mono text-slate-500 hover:text-cyan-300" title="Ouvrir le pipeline">
                                  flux
                                </button>
                              )}
                              <button
                                onClick={() => { setSelectedId(n.id); setInspTab('bricks'); }}
                                className="text-[8px] font-bold px-1 rounded bg-teal-500/12 hover:bg-teal-500/25 text-teal-300 border border-teal-500/25"
                                title="Ajouter une brique d’option ou sous-tâche AutoCAD"
                              >
                                + Brique
                              </button>
                            </div>
                          </div>
                          {!n.bricksCollapsed && nBricks.slice(0, 4).map(b => {
                            const bd = brickDef(b.brickId);
                            if (!bd) return null;
                            const tr = traceMap.get(b.id);
                            return (
                              <div
                                key={b.id}
                                onClick={() => toggleNodeBrick(n.id, b.id)}
                                title={`${bd.acadRef} — ${bd.summary(b.params)} (cliquer pour activer/désactiver)`}
                                className={`flex items-center gap-1 px-1 py-[2px] rounded bg-[#08101e] border text-[8.5px] cursor-pointer ${!b.enabled ? 'opacity-40 border-slate-800/60 line-through' : tr?.status === 'error' ? 'border-rose-500/50' : 'border-slate-800 hover:border-teal-500/35'}`}
                              >
                                <span className="font-mono font-black text-[7.5px] px-1 rounded shrink-0" style={{ background: bd.color + '24', color: bd.color }}>[{bd.key}]</span>
                                <span className="truncate text-slate-200 flex-1">{bd.name}</span>
                                <span className="font-mono text-[7.5px] text-slate-400 truncate max-w-[66px]">
                                  {tr && (tr.inCount || tr.outCount) ? `${tr.inCount}→${tr.outCount}` : bd.summary(b.params)}
                                </span>
                                {tr && <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: tr.status === 'ok' ? '#34d399' : tr.status === 'warn' ? '#fbbf24' : tr.status === 'error' ? '#f87171' : '#64748b' }} />}
                              </div>
                            );
                          })}
                          {!n.bricksCollapsed && nBricks.length > 4 && (
                            <button onClick={() => { setSelectedId(n.id); setPipelineNodeId(n.id); }} className="w-full text-center text-[8px] font-mono text-teal-300/80 hover:text-teal-200">
                              +{nBricks.length - 4} autre(s) étape(s)…
                            </button>
                          )}
                        </div>
                        <div className={`mt-1.5 px-1.5 py-1 rounded bg-black/40 border-t border-slate-800 font-mono text-[8.5px] truncate ${n.state === 'error' ? 'text-rose-300' : isReceiving ? 'text-cyan-300' : 'text-cyan-200/85'}`} title={n.state === 'error' ? n.error : firstOut ? fmtVal(firstOut[1]) : undefined}>
                          {isWaiting ? '⏳ en attente de confirmation…'
                            : isReceiving ? '⇣ réception du flux…'
                              : n.state === 'error' ? '✗ ' + (n.error || 'erreur')
                                : n.state === 'running' ? '◌ exécution via ' + def.engine + '…'
                                  : firstOut ? `${firstOut[0]} = ${fmtVal(firstOut[1])}`
                                    : def.destructive ? '⚠ destructif — confirmation requise'
                                      : 'En attente d’exécution'}
                          {n.ms != null && n.state === 'success' ? <span className="text-slate-500"> · {n.ms} ms</span> : null}
                        </div>
                      </div>
                    </div>);
                })}
                {selectionBox && (
                  <div
                    className="absolute pointer-events-none z-30"
                    style={{
                      left: selectionBox.rect.x,
                      top: selectionBox.rect.y,
                      width: Math.max(1, selectionBox.rect.w),
                      height: Math.max(1, selectionBox.rect.h),
                      border: selectionBox.mode === 'window'
                        ? `${(1.6 / view.k).toFixed(2)}px solid #38bdf8`
                        : `${(1.6 / view.k).toFixed(2)}px dashed #10b981`,
                      background: selectionBox.mode === 'window'
                        ? 'rgba(56, 189, 248, 0.14)'
                        : 'rgba(16, 185, 129, 0.14)',
                    }}
                  >
                    <div
                      className={`absolute left-0 -top-6 px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold tabular-nums whitespace-nowrap border ${
                        selectionBox.mode === 'window'
                          ? 'bg-sky-950/90 text-sky-200 border-sky-400/60'
                          : 'bg-emerald-950/90 text-emerald-200 border-emerald-400/60'
                      }`}
                      style={{ transform: `scale(${1 / view.k})`, transformOrigin: 'bottom left' }}
                    >
                      {selectionBox.mode === 'window' ? 'WINDOW (inclus)' : 'CROSSING (touché)'} · {selectionBox.count}
                    </div>
                  </div>
                )}
              </div>

              {/* overlays */}
              <StepDebuggerBar
                debugState={debugState}
                pausedNodeId={pausedNodeId}
                pausedReason={pausedReason}
                queue={debugQueue}
                onStepNext={stepNextDebug}
                onContinue={continueDebug}
                onStop={stopRun}
                onInspectNode={id => { setSelectedId(id); setInspTab('io'); workspacePrefs.update({ rightCollapsed: false }); }}
                onToggleBreakpoint={handleToggleBreakpoint}
                onClearAllBreakpoints={handleClearAllBreakpoints}
                breakpointCount={breakpointCount}
              />
              {selectedIds.length > 1 && debugState === 'idle' && (
                <div
                  data-overlay="1"
                  onPointerDown={e => e.stopPropagation()}
                  className="kjl-glass-strong absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-2.5 py-1.5 rounded-2xl border border-cyan-500/40 shadow-lg"
                >
                  <span className="text-[11px] font-bold text-cyan-200 font-mono tabular-nums px-1.5">
                    {selectedIds.length} nœuds sélectionnés
                  </span>
                  <span className="w-px h-4 bg-slate-700/70" />
                  <button
                    onClick={() => void executeGraph('selected')}
                    disabled={running}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 text-[10.5px] font-bold border border-emerald-500/35 disabled:opacity-40"
                    title="Exécuter uniquement les nœuds sélectionnés"
                  >
                    <Play size={11} /> Exécuter
                  </button>
                  <button
                    onClick={() => duplicateNodes(nodes.filter(n => selectedIds.includes(n.id)))}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700/80 text-slate-200 text-[10.5px] font-bold border border-slate-700/70"
                    title="Dupliquer la sélection (Ctrl+D)"
                  >
                    <Copy size={11} /> Dupliquer
                  </button>
                  <button
                    onClick={() => openCompactSubWorkflowModal(selectedIds)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 text-[10.5px] font-bold border border-cyan-500/35"
                    title="Compacter et nommer la sélection en un sous-workflow réutilisable"
                  >
                    <Minimize2 size={11} /> Compacter
                  </button>
                  {nodes.some(n => selectedIds.includes(n.id) && n.defId === 'core.subworkflow') && (
                    <button
                      onClick={() => uncompactSubWorkflowNodes(selectedIds)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-[10.5px] font-bold border border-amber-500/35"
                      title="Décompacter les sous-workflows sélectionnés"
                    >
                      <Maximize2 size={11} /> Décompacter
                    </button>
                  )}
                  <button
                    onClick={() => deleteNodes(selectedIds)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 text-[10.5px] font-bold border border-rose-500/35"
                    title="Supprimer les nœuds sélectionnés (Suppr)"
                  >
                    <Trash2 size={11} /> Supprimer
                  </button>
                  <button
                    onClick={clearSelectionAndCollapse}
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/70"
                    title="Désélectionner (Échap)"
                  >
                    <X size={12} />
                  </button>
                </div>
              )}
              <div className="absolute top-3 left-3 z-20 flex flex-col items-start gap-1.5 max-w-[min(460px,calc(100%-24px))] pointer-events-none">
                {nodes.length > 0 && <TemplateContextBanner context={activeTemplateContext} />}
                {prefs.showCanvasHint && (
                  <div data-overlay="1" className="kjl-glass hidden 2xl:flex pointer-events-auto rounded-xl border border-slate-700/60 px-2.5 py-1.5 text-[10.5px] text-slate-400 items-center gap-2 max-w-[420px]">
                    <span className="truncate">
                      <strong className="text-slate-200">Glisser</strong> sélection G→D / D→G · <span className="text-cyan-300 font-semibold">Espace/Molette</span> déplacer · <span className="font-mono text-slate-300">F</span> ajuster
                    </span>
                    <button
                      onClick={() => workspacePrefs.update({ showCanvasHint: false })}
                      className="p-0.5 rounded text-slate-500 hover:text-slate-100 shrink-0"
                      title="Masquer l’astuce"
                    >
                      <X size={11} />
                    </button>
                  </div>
                )}
              </div>
              {nodes.length === 0 && (
                <div className="absolute inset-0 flex items-center justify-center z-10 pointer-events-none p-4">
                  <div data-overlay="1" className="kjl-glass-strong pointer-events-auto rounded-2xl border border-slate-700/70 px-7 py-6 text-center max-w-sm space-y-3 slide-up">
                    <div className="w-12 h-12 mx-auto rounded-2xl bg-cyan-500/15 border border-cyan-500/35 text-cyan-300 flex items-center justify-center">
                      <Workflow size={24} />
                    </div>
                    <div>
                      <div className="font-display font-bold text-base text-slate-50">Votre canvas est prêt</div>
                      <div className="text-xs text-slate-400 mt-1 leading-relaxed">Décrivez un workflow en français, chargez un modèle ou faites un clic droit pour poser un nœud.</div>
                    </div>
                    <div className="flex items-center justify-center gap-2 pt-1">
                      <button onClick={() => setShowNlp(true)} className="kjl-btn kjl-btn-primary"><Sparkles size={13} /> Assistant NLP</button>
                      <button onClick={() => setShowTemplates(true)} className="kjl-btn kjl-btn-ghost"><FolderKanban size={13} /> Templates</button>
                    </div>
                  </div>
                </div>)}
              {showCad && (
                <div data-overlay="1" onPointerDown={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}
                  className={`kjl-glass-strong absolute left-3 bottom-3 z-10 max-w-[calc(100%-24px)] rounded-2xl overflow-hidden border border-slate-700/70 transition-all duration-200 ${cadExpanded ? 'w-[460px]' : 'w-[300px] lg:w-[324px]'}`}>
                  <div className="flex items-center gap-2 px-2.5 py-1.5 border-b border-slate-800">
                    <FileText size={13} className="text-cyan-300 shrink-0" />
                    <div className="flex-1 min-w-0 leading-tight">
                      <div className="text-[10.5px] font-bold font-mono text-slate-100 truncate">{activeDoc.name}</div>
                      <div className="text-[9px] text-slate-500 truncate tabular-nums">{activeDoc.units} · {activeDoc.isLive ? 'DWG RÉEL' : 'démo locale'} · {activeDoc.isLive && liveEntityPage ? (liveEntityPage.truncated ? `${liveEntityPage.returned}/${liveEntityPage.totalMatched} ent.` : `${liveEntityPage.returned} ent.`) : `${entities.length} ent.`}</div>
                    </div>
                    <span className={`text-[8.5px] font-black px-1.5 py-0.5 rounded-full tabular-nums ${highlighted.size ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/35' : 'bg-slate-800 text-slate-400'}`}>{highlighted.size ? `${highlighted.size} sel.` : 'DWG'}</span>
                    {isLiveMode && (
                      <button onClick={() => void syncLiveDwg()} className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-cyan-300" title="Synchroniser le DWG actif depuis AutoCAD">
                        <RefreshCw size={11} />
                      </button>
                    )}
                    <button onClick={() => setCadExpanded(v => !v)} className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-100" title={cadExpanded ? 'Réduire' : 'Agrandir'}>
                      {cadExpanded ? <Minimize2 size={11} /> : <Maximize2 size={11} />}
                    </button>
                    <button onClick={() => setShowCad(false)} className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-100" title="Masquer l’aperçu">
                      <X size={11} />
                    </button>
                  </div>
                  <CadPreview entities={entities} layers={layers} highlighted={highlighted} isLight={isLight} tall={cadExpanded} extentsMin={activeDoc.extentsMin} extentsMax={activeDoc.extentsMax} units={activeDoc.units} isLive={activeDoc.isLive} />
                  <div className="flex items-center gap-2 px-2.5 py-1 border-t border-slate-800 text-[9px] text-slate-500">
                    <GitBranch size={10} className="text-slate-500 shrink-0" />
                    <span className="truncate">
                      {activeDoc.isLive
                        ? (liveEntityPage?.truncated ? `Aperçu réel plafonné à ${liveEntityPage.returned} / ${liveEntityPage.totalMatched} entités.` : 'Aperçu réel du DWG actif · calques et couleurs ByLayer.')
                        : 'Aperçu démo local — synchronisez un DWG réel pour le reflet exact.'}
                    </span>
                    {highlighted.size > 0 && <button onClick={() => setHighlighted(new Set())} className="ml-auto shrink-0 text-cyan-300 font-bold hover:text-cyan-200">Effacer</button>}
                  </div>
                </div>)}
              <SmartCanvasDock
                zoom={view.k}
                showCad={showCad}
                canvasTool={canvasTool}
                onChangeCanvasTool={setCanvasTool}
                onZoomIn={() => setView(v => ({ ...v, k: Math.min(2.2, v.k * 1.18) }))}
                onZoomOut={() => setView(v => ({ ...v, k: Math.max(0.22, v.k * 0.85) }))}
                onResetZoom={() => setView(v => ({ ...v, k: 1 }))}
                onFitView={fitView}
                onAutoLayout={autoLayout}
                onToggleCad={() => setShowCad(s => !s)}
                onOpenNlp={() => setShowNlp(true)}
              />
              {prefs.showMinimap && (
                <InteractiveMinimap
                  nodes={nodes}
                  edges={edges}
                  nodeWidth={NODE_W}
                  nodeHeight={nodeHeight}
                  view={view}
                  viewportSize={canvasSize}
                  onCenterWorld={centerWorld}
                  onFocusNode={focusNodeFromMinimap}
                />
              )}
              {ctxMenu && (
                <CanvasContextMenu
                  menu={ctxMenu}
                  nodeLabel={ctxMenu.nodeId ? nodeDef(nodes.find(n => n.id === ctxMenu.nodeId)?.defId || 'doc.active')?.name : undefined}
                  nodeHasBreakpoint={Boolean(ctxMenu.nodeId && nodes.find(n => n.id === ctxMenu.nodeId)?.breakpoint)}
                  onClose={() => setCtxMenu(null)}
                  onAddNode={(defId, wx, wy) => addNode(defId, workspacePrefs.snap(wx - NODE_W / 2), workspacePrefs.snap(wy - 20))}
                  onOpenNlp={() => setShowNlp(true)}
                  onAutoLayout={autoLayout}
                  onFitView={fitView}
                  onRunNode={id => void executeGraph('selected', id)}
                  onToggleBreakpoint={handleToggleBreakpoint}
                  onOpenPipeline={id => { setSelectedId(id); setPipelineNodeId(id); }}
                  onOpenBricks={id => { setSelectedId(id); setInspTab('bricks'); workspacePrefs.update({ rightCollapsed: false }); }}
                  onDuplicateNode={id => { const t = nodes.find(n => n.id === id); if (t) duplicateNode(t); }}
                  onDisconnectNode={disconnectNode}
                  onDeleteNode={deleteNode}
                  onClearAll={() => void clearCanvas()}
                />
              )}
            </div>
          ) : mode === 'bridge' ? null
            : mode === 'selection' ? <SelectionStudio entities={entities} layers={layers} settings={bridgeSettings} connected={connected} onSyncLiveDwg={async () => { await syncLiveDwg(); }} log={log} onApply={(h, m) => { setHighlighted(new Set(h)); setMode('workflow'); log(m, 'success'); }} />
            : mode === 'layers' ? <LayerStudio layers={layers} setLayers={setLayers} entities={entities} settings={bridgeSettings} connected={connected} simulation={simulation} onToggleSimulation={() => setSimulation(s => !s)} onRefreshLiveDwg={async () => { await syncLiveDwg({ silent: true }); }} onSelectLayerEntities={(h, m) => { setHighlighted(new Set(h)); setMode('workflow'); log(m, 'success'); }} log={log} />
            : mode === 'blocks' ? <BlockStudio entities={entities} setEntities={setEntities} blocks={blocks} settings={bridgeSettings} connected={connected} simulation={simulation} onToggleSimulation={() => setSimulation(s => !s)} onRefreshLiveDwg={async () => { await syncLiveDwg({ silent: true }); }} onHighlightHandles={(h, m) => { setHighlighted(new Set(h)); setMode('workflow'); log(m, 'success'); }} log={log} />
            : mode === 'geometry' ? <GeometryStudio entities={entities} settings={bridgeSettings} connected={connected} simulation={simulation} onToggleSimulation={() => setSimulation(s => !s)} onRefreshLiveDwg={async () => { await syncLiveDwg({ silent: true }); }} log={log} />
            : mode === 'python' ? <PythonStudio entities={entities} settings={bridgeSettings} connected={connected} isDocLive={activeDoc.isLive} onRefreshLiveDwg={async () => { await syncLiveDwg(); }} log={log} />
            : mode === 'excel' ? <ExcelStudio entities={entities} activeDocName={activeDoc.name} isDocLive={activeDoc.isLive} settings={bridgeSettings} connected={connected} onRefreshLiveDwg={async () => { await syncLiveDwg(); }} log={log} />
            : mode === 'qaqc' ? (
              <QaStudio
                entities={entities}
                setEntities={setEntities}
                layers={layers}
                qaProfiles={qaProfiles}
                activeQaProfileId={activeQaProfile.id}
                businessRules={businessRules}
                onChangeBusinessRules={setBusinessRules}
                documentName={activeDoc.name}
                onSelectQaProfile={handleSelectQaProfile}
                onSaveCustomQaProfile={handleSaveCustomQaProfile}
                onDeleteCustomQaProfile={handleDeleteCustomQaProfile}
                settings={bridgeSettings}
                connected={connected}
                simulation={simulation}
                onToggleSimulation={() => setSimulation(s => !s)}
                onRefreshLiveDwg={async () => { await syncLiveDwg({ silent: true }); }}
                onHighlightHandles={(h, m) => { setHighlighted(new Set(h)); setMode('workflow'); log(m, 'success'); }}
                log={log}
              />
            )
            : mode === 'batch' ? (
              <BatchStudio
                workflowName={workflowName}
                nodes={nodes}
                edges={edges}
                qaProfiles={qaProfiles}
                businessRules={businessRules}
                batchConfig={batchConfig}
                setBatchConfig={setBatchConfig}
                settings={bridgeSettings}
                connected={connected}
                simulation={simulation}
                onToggleSimulation={() => setSimulation(s => !s)}
                log={log}
              />
            )
            : <ArchStudio log={log} />}

          {(bridgeMounted || mode === 'bridge') && (
            <div className={mode === 'bridge' ? 'flex-1 min-h-0 flex flex-col' : 'hidden'}>
              <BridgeStudio
                settings={bridgeSettings}
                setSettings={setBridgeSettings}
                connected={connected}
                setConnected={setConnected}
                entities={entities}
                layers={layers}
                onHighlightInWorkflow={(h, m) => { setHighlighted(new Set(h)); setMode('workflow'); log(m, 'success'); }}
                onSyncLiveDwg={applyLiveDwgSnapshot}
                onStatusChange={setBridgeSummary}
                log={log}
              />
            </div>
          )}

          {/* ---------- BOTTOM PANEL ---------- */}
          {isBottomOpen && (
            <div
              className="kjl-splitter-y"
              onPointerDown={e => startPanelResize('bottom', e)}
              onDoubleClick={() => workspacePrefs.update({ bottomHeight: DEFAULT_WORKSPACE_PREFS.bottomHeight })}
              title="Glisser pour redimensionner la console · double-clic pour réinitialiser"
            />
          )}
          <div style={isBottomOpen ? { height: prefs.bottomHeight } : undefined} className={`shrink-0 bg-[#090f1c] flex flex-col ${isBottomOpen ? '' : 'h-9 border-t border-slate-800'}`}>
            <div data-tour="bottom-tabs" className="flex items-center gap-1 px-2 h-9 shrink-0 overflow-x-auto">
              {(() => {
                const liveIssues = computeWorkflowIssues(nodes, edges, workflowVars, subWorkflows);
                const errCount = liveIssues.filter(i => i.severity === 'error').length;
                const warnCount = liveIssues.filter(i => i.severity === 'warning').length;
                return (([
                  ['console', Terminal, 'Console'],
                  ['history', History, 'Historique'],
                  ['results', CheckCircle2, 'Résultats'],
                  ['issues', AlertTriangle, 'Anomalies'],
                  ['diagnostic', Bug, 'Diagnostic'],
                  ['twin', Eye, 'Jumeau / Pré-vol'],
                  ['miner', Sparkles, 'Suggestions'],
                  ['stats', BarChart3, 'Statistiques'],
                ] as const).map(([k, Icon, l]) => (
                  <button key={k} onClick={() => { setBottomTab(k); setIsBottomOpen(true); }} className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${bottomTab === k && isBottomOpen ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-500/30' : 'text-slate-400 hover:bg-slate-800/80 border border-transparent'}`}>
                    <Icon size={12} />{l}
                    {k === 'results' && successCount > 0 ? <span className="text-[9px] bg-cyan-500 text-slate-950 rounded-full px-1.5 font-black tabular-nums">{successCount}</span> : null}
                    {k === 'console' && errorLogCount > 0 ? <span className="text-[9px] bg-rose-500 text-white rounded-full px-1.5 font-black tabular-nums">{errorLogCount}</span> : null}
                    {k === 'issues' && (errCount + warnCount) > 0 ? (
                      <span className={`text-[9px] rounded-full px-1.5 font-black tabular-nums ${errCount > 0 ? 'bg-rose-500 text-white' : 'bg-amber-500 text-slate-950'}`}>
                        {errCount + warnCount}
                      </span>
                    ) : null}
                    {k === 'diagnostic' && diagnostics.length > 0 ? (
                      <span className={`text-[9px] rounded-full px-1.5 font-black tabular-nums ${diagnostics.some(d => d.severity === 'error') ? 'bg-rose-500 text-white' : 'bg-amber-500 text-slate-950'}`}>
                        {diagnostics.length}
                      </span>
                    ) : null}
                    {k === 'twin' && twinReport ? (
                      <span className={`text-[9px] rounded-full px-1.5 font-black tabular-nums ${twinReport.ok ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500 text-white'}`}>
                        {twinReport.riskScore}
                      </span>
                    ) : null}
                    {k === 'miner' && minerResult.suggestions.length > 0 ? (
                      <span className="text-[9px] bg-violet-500/25 text-violet-200 border border-violet-500/35 rounded-full px-1.5 font-black tabular-nums">{minerResult.suggestions.length}</span>
                    ) : null}
                  </button>
                )));
              })()}
              <div className="flex-1 min-w-2" />
              {bottomTab === 'console' && isBottomOpen && (
                <div className="hidden md:flex items-center gap-1 text-[10px]">
                  {([
                    ['all', `Tout (${logs.length})`],
                    ['node', 'Nœuds'],
                    ['success', 'Succès'],
                    ['warn', warnLogCount ? `Avert. (${warnLogCount})` : 'Avert.'],
                    ['error', errorLogCount ? `Erreurs (${errorLogCount})` : 'Erreurs'],
                  ] as const).map(([fk, fl]) => (
                    <button
                      key={fk}
                      onClick={() => setLogFilter(fk)}
                      className={`px-2 py-0.5 rounded-md font-semibold transition-colors tabular-nums ${logFilter === fk ? 'bg-slate-800 text-slate-100 border border-slate-700' : 'text-slate-500 hover:text-slate-300 border border-transparent'}`}
                    >
                      {fl}
                    </button>
                  ))}
                  <button onClick={() => setLogs([])} className="ml-1 px-2 py-0.5 rounded-md text-slate-500 hover:text-rose-300 hover:bg-rose-500/10 font-semibold transition-colors">
                    Vider
                  </button>
                </div>
              )}
              <button onClick={() => setIsBottomOpen(o => !o)} className="kjl-btn-icon !w-7 !h-7 shrink-0">{isBottomOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} className="-rotate-90" />}</button>
            </div>
            {isBottomOpen && (
              <div className="flex-1 min-h-0 overflow-hidden">
                {bottomTab === 'console' && (
                  <div ref={logRef} className="h-full overflow-y-auto px-3 pb-2 font-mono text-[11px] leading-[1.6] select-text">
                    {visibleLogs.length === 0 ? (
                      <div className="text-xs text-slate-500 py-4 text-center font-sans">Aucune entrée pour ce filtre.</div>
                    ) : visibleLogs.map(l => (
                      <div key={l.id} className="flex gap-2">
                        <span className="text-slate-600 shrink-0 tabular-nums">{l.time}</span>
                        <span className={l.kind === 'error' ? 'text-rose-300' : l.kind === 'warn' ? 'text-amber-300' : l.kind === 'success' ? 'text-emerald-300' : l.kind === 'node' ? 'text-cyan-200' : 'text-slate-400'}>{l.msg}</span>
                      </div>))}
                  </div>)}
                {bottomTab === 'history' && (
                  <div className="h-full overflow-y-auto px-3 pb-2">
                    {executions.length === 0 ? <div className="text-xs text-slate-500 py-4 text-center">Aucune exécution pour le moment — cliquez sur <span className="text-cyan-300 font-bold">Exécuter</span>.</div>
                      : executions.map(ex => (
                        <div key={ex.id} className="flex items-center gap-3 py-1.5 border-b border-slate-800/60 text-xs">
                          <Clock size={12} className="text-slate-500" /><span className="font-mono text-slate-400">{ex.time}</span>
                          <span className="font-semibold text-slate-200">{ex.mode}</span>
                          <span className="text-emerald-300">✓ {ex.ok}</span><span className="text-rose-300">✗ {ex.fail}</span>
                          <span className="font-mono text-slate-500 ml-auto">{(ex.ms / 1000).toFixed(1)} s</span>
                        </div>))}
                  </div>)}
                {bottomTab === 'results' && (
                  <div className="h-full overflow-y-auto px-3 pb-2 grid sm:grid-cols-2 xl:grid-cols-3 gap-2 content-start">
                    {nodes.filter(n => Object.keys(n.outputs).length).length === 0 ? <div className="text-xs text-slate-500 py-4 col-span-full text-center">Aucun résultat — exécutez le graphe pour voir les sorties persistantes des nœuds.</div>
                      : nodes.filter(n => Object.keys(n.outputs).length).map(n => (
                        <div key={n.id} className="rounded-lg border border-slate-800 bg-[#0d1526] px-2.5 py-2 cursor-pointer hover:border-cyan-500/40" onClick={() => { setSelectedId(n.id); setMode('workflow'); }}>
                          <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-200"><span className="w-2 h-2 rounded-full" style={{ background: stateDot(n.state) }} />{nodeDef(n.defId).code}<span className="ml-auto font-mono font-normal text-slate-500">{n.ms ?? '—'} ms</span></div>
                          {Object.entries(n.outputs).slice(0, 2).map(([k, v]) => <div key={k} className="font-mono text-[10px] text-cyan-200/85 truncate mt-0.5">{k} = {fmtVal(v)}</div>)}
                        </div>))}
                  </div>)}
                {bottomTab === 'issues' && (
                  <div className="h-full overflow-y-auto px-3 pb-2">
                    <IssuesPanel
                      issues={computeWorkflowIssues(nodes, edges, workflowVars, subWorkflows)}
                      onJumpToNode={nodeId => {
                        const target = nodes.find(x => x.id === nodeId);
                        if (!target) return;
                        setMode('workflow');
                        setSelectedId(nodeId);
                        workspacePrefs.update({ rightCollapsed: false });
                        smoothEnsureNodeVisible(target);
                      }}
                      onRerunNode={nodeId => {
                        setMode('workflow');
                        setSelectedId(nodeId);
                        void executeGraph('selected', nodeId);
                      }}
                    />
                  </div>)}
                {bottomTab === 'diagnostic' && (
                  <div className="h-full min-h-0 overflow-hidden">
                    <DiagnosticPanel
                      diagnostics={diagnostics}
                      activeId={activeDiagnosticId}
                      onSelect={setActiveDiagnosticId}
                      onAction={handleDiagnosticAction}
                      onClear={() => { setDiagnostics([]); setActiveDiagnosticId(null); }}
                    />
                  </div>
                )}
                {bottomTab === 'twin' && (
                  <DigitalTwinPanel
                    report={twinReport}
                    busy={twinBusy}
                    stale={twinStale}
                    onAnalyze={() => void runTwinPreflight()}
                    onJumpToNode={nodeId => {
                      const target = nodes.find(x => x.id === nodeId);
                      if (!target) return;
                      setMode('workflow');
                      setSelectedId(nodeId);
                      workspacePrefs.update({ rightCollapsed: false });
                      smoothEnsureNodeVisible(target);
                    }}
                    onHighlight={handles => {
                      setHighlighted(new Set(handles));
                      if (handles.length) log(`${handles.length} entité(s) prédite(s) par le jumeau mises en évidence`, 'info');
                    }}
                  />
                )}
                {bottomTab === 'miner' && (
                  <WorkflowMinerPanel
                    result={minerResult}
                    selectedNode={selectedMinerNode}
                    onApply={applyMinerSuggestion}
                    onClear={() => void clearMinerLearning()}
                    onJumpToNode={nodeId => {
                      const target = nodes.find(x => x.id === nodeId);
                      if (!target) return;
                      setMode('workflow');
                      setSelectedId(nodeId);
                      workspacePrefs.update({ rightCollapsed: false });
                      smoothEnsureNodeVisible(target);
                    }}
                  />
                )}
                {bottomTab === 'stats' && (
                  <div className="h-full overflow-y-auto px-3 pb-2 grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2 content-start">
                    {([
                      { label: 'Nœuds', value: nodes.length, Icon: Workflow },
                      { label: 'Connexions typées', value: edges.length, Icon: GitBranch },
                      { label: 'Taux de succès', value: nodes.length ? `${Math.round(successCount / Math.max(1, nodes.filter(n => n.state !== 'idle').length) * 100)}%` : '—', Icon: CheckCircle2 },
                      { label: 'Entités sélectionnées', value: highlighted.size, Icon: Crosshair },
                      { label: 'Anomalies QA/QC', value: qaTotal, Icon: ShieldCheck },
                      { label: 'Lignes Excel', value: excelRows.length || entities.length, Icon: FileSpreadsheet },
                    ] as { label: string; value: React.ReactNode; Icon: typeof File }[]).map(s => {
                      const I = s.Icon;
                      return <div key={s.label} className="rounded-lg border border-slate-800 bg-[#0d1526] px-3 py-2.5"><div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-slate-500 font-bold"><I size={12} className="text-cyan-300" />{s.label}</div><div className="text-xl font-black text-slate-100 mt-0.5">{s.value}</div></div>;
                    })}
                  </div>)}
              </div>)}
          </div>
        </main>

        {/* inspector */}
        {mode === 'workflow' && !prefs.rightCollapsed && (
          <>
          <div
            className="kjl-splitter-x"
            onPointerDown={e => startPanelResize('right', e)}
            onDoubleClick={() => workspacePrefs.update({ rightWidth: DEFAULT_WORKSPACE_PREFS.rightWidth })}
            title="Glisser pour redimensionner l’inspecteur · double-clic pour réinitialiser"
          />
          <aside data-tour="inspector-panel" style={{ width: prefs.rightWidth }} className="shrink-0 bg-[#0a101d] flex flex-col min-h-0 z-10">
            {selected && selDef ? (
              <>
                <div className="px-3 py-2.5 border-b border-slate-800/80" style={{ background: `linear-gradient(135deg, ${catColor(selDef.cat)}22, transparent)` }}>
                  <div className="flex items-start gap-2">
                    <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: catColor(selDef.cat) + '2e', color: catColor(selDef.cat) }}>{(() => { const I = catIcon(selDef.cat); return <I size={16} />; })()}</span>
                    <div className="flex-1 min-w-0">
                      {(() => {
                        const isSw = selected.defId === 'core.subworkflow';
                        const linkedSw = isSw ? subWorkflows.find(x => x.id === String(selected.params?.subworkflowId || '')) : undefined;
                        const displayName = isSw
                          ? (String(selected.params?.label || '').trim() || linkedSw?.name || selDef.name)
                          : selDef.name;
                        const commitInspRename = () => {
                          if (swRenameCancelRef.current) {
                            swRenameCancelRef.current = false;
                            setEditingSwInsp(false);
                            return;
                          }
                          if (linkedSw) renameSubWorkflowById(linkedSw.id, editingSwInspName);
                          else if (editingSwInspName.trim()) updateParam(selected.id, 'label', editingSwInspName.trim());
                          setEditingSwInsp(false);
                        };
                        return isSw && editingSwInsp ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              autoFocus
                              value={editingSwInspName}
                              onChange={e => setEditingSwInspName(e.target.value)}
                              onKeyDown={e => {
                                if (e.key === 'Enter') { e.preventDefault(); commitInspRename(); }
                                else if (e.key === 'Escape') { e.preventDefault(); swRenameCancelRef.current = true; setEditingSwInsp(false); }
                              }}
                              onBlur={commitInspRename}
                              maxLength={80}
                              className="w-full px-1.5 py-0.5 rounded bg-[#070d19] border border-cyan-400/70 text-[12.5px] font-bold text-slate-50 focus:outline-none"
                            />
                            <button
                              type="button"
                              title="Valider le nom"
                              onMouseDown={e => { e.preventDefault(); commitInspRename(); }}
                              className="p-1 rounded bg-emerald-500/20 text-emerald-300 shrink-0"
                            >
                              <Check size={12} />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1 min-w-0">
                            <div
                              className="font-bold text-[13px] text-slate-50 leading-tight truncate"
                              onDoubleClick={isSw ? () => { setEditingSwInspName(displayName); setEditingSwInsp(true); } : undefined}
                              title={isSw ? 'Double-cliquer pour renommer ce sous-workflow' : undefined}
                            >
                              {displayName}
                            </div>
                            {isSw && (
                              <button
                                type="button"
                                onClick={() => { setEditingSwInspName(displayName); setEditingSwInsp(true); }}
                                title="Renommer ce sous-workflow"
                                className="p-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-cyan-300 shrink-0"
                              >
                                <Pencil size={11} />
                              </button>
                            )}
                          </div>
                        );
                      })()}
                      <div className="text-[10px] font-mono text-slate-500">{selDef.code} · {catLabel(selDef.cat)} · moteur {selDef.engine}</div>
                    </div>
                    <button onClick={() => duplicateNode(selected)} title="Dupliquer" className="p-1.5 rounded hover:bg-slate-800 text-slate-400"><Copy size={13} /></button>
                    <button onClick={() => deleteNode(selected.id)} title="Supprimer (Suppr)" className="p-1.5 rounded hover:bg-rose-500/20 text-rose-300"><Trash2 size={13} /></button>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed mt-2">{selDef.desc}</p>
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: stateDot(selected.state) + '22', color: stateDot(selected.state) }}><span className="w-1.5 h-1.5 rounded-full" style={{ background: stateDot(selected.state) }} />{selected.state}</span>
                    {selected.ms != null && <span className="text-[10px] font-mono text-slate-500">{selected.ms} ms</span>}
                    {selDef.destructive && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300">DESTRUCTIF</span>}
                    <div className="ml-auto flex items-center gap-1.5">
                      {selected.defId === 'core.subworkflow' && (
                        <button
                          type="button"
                          onClick={() => uncompactSubWorkflowNode(selected.id)}
                          title="Décompacter ce sous-workflow et reconnecter ses liens externes"
                          className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded bg-amber-500/15 text-amber-200 hover:bg-amber-500/25 border border-amber-500/35"
                        >
                          <Maximize2 size={11} /> Décompacter
                        </button>
                      )}
                      <button onClick={() => void executeGraph('selected', selected.id)} className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/30 border border-cyan-500/35"><Play size={11} />Exécuter ce nœud</button>
                    </div>
                  </div>
                  {selected.state === 'error' && <div className="mt-2 text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded px-2 py-1.5 break-words">{selected.error}</div>}
                  <div className="grid grid-cols-3 gap-1 mt-2.5 p-0.5 rounded-lg bg-[#070d19] border border-slate-800 text-[10px] font-bold">
                    <button onClick={() => setInspTab('bricks')} className={`py-1 rounded-md inline-flex items-center justify-center gap-1 ${inspTab === 'bricks' ? 'bg-teal-500/20 text-teal-200 border border-teal-500/35' : 'text-slate-400 hover:text-slate-200'}`}>
                      <Blocks size={10} /> Briques ({selected.bricks?.length || 0})
                    </button>
                    <button onClick={() => setInspTab('params')} className={`py-1 rounded-md ${inspTab === 'params' ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/35' : 'text-slate-400 hover:text-slate-200'}`}>
                      Paramètres
                    </button>
                    <button onClick={() => setInspTab('io')} className={`py-1 rounded-md ${inspTab === 'io' ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/35' : 'text-slate-400 hover:text-slate-200'}`}>
                      Ports &amp; I/O
                    </button>
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto p-3 space-y-4">
                  {inspTab === 'bricks' && (
                    <BrickInspector
                      def={selDef}
                      bricks={selected.bricks || []}
                      traces={selected.brickTraces}
                      cadSelector={cadSelectorCtx}
                      onChange={next => updateBricks(selected.id, next)}
                      onOpenModal={() => setPipelineNodeId(selected.id)}
                      onCopy={(txt, lbl) => { navigator.clipboard?.writeText(txt).catch(() => {}); log(`Copié : ${lbl}`, 'success'); }}
                    />
                  )}
                  {inspTab === 'params' && (<>
                  {selVariants.length > 0 && (
                    <section className="rounded-lg border border-cyan-500/25 bg-cyan-500/5 p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-black uppercase tracking-wider text-cyan-300/90">Variante</span>
                        <span className="text-[9.5px] text-slate-500">Applique un préréglage sans changer le reste du workflow</span>
                      </div>
                      <select
                        className={inpCls + ' mt-1.5'}
                        value={selVariantId}
                        onChange={e => { if (e.target.value) applyVariant(selected.id, e.target.value); }}
                        title="Appliquer une variante prédéfinie au nœud"
                      >
                        {!selVariantId && <option value="" disabled>Personnalisée (paramètres actuels)</option>}
                        {selVariants.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
                      </select>
                      {(() => { const v = selVariants.find(x => x.id === selVariantId); return v?.description ? <p className="text-[10px] text-slate-400 mt-1 leading-snug">{v.description}</p> : null; })()}
                    </section>
                  )}
                  {(selDef.params || []).length === 0 && !selDef.ins.some(p => p.def !== undefined) && (
                    <div className="text-[11px] text-slate-500 text-center py-6">Aucun paramètre direct sur ce nœud. Utilisez l’onglet <button onClick={() => setInspTab('bricks')} className="text-teal-300 underline font-bold">Briques</button> pour ajouter des options AutoCAD.</div>
                  )}
                  {(selDef.params || []).length > 0 && (
                    <section>
                      <div className="flex items-center justify-between pb-1.5">
                        <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">Paramètres</span>
                        <div className="flex items-center gap-2">
                          {selParamIssues.length > 0 && (
                            <span title={selParamIssues.map(i => i.message).join(' · ')} className="text-[9.5px] font-bold text-rose-300">
                              {selParamIssues.length} paramètre{selParamIssues.length > 1 ? 's' : ''} à corriger
                            </span>
                          )}
                          {selected.defId === 'core.subworkflow' && (
                            <button
                              type="button"
                              onClick={() => uncompactSubWorkflowNode(selected.id)}
                              className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-300 hover:underline"
                            >
                              <Maximize2 size={10} /> Décompacter
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="space-y-2">
                        {selected.defId === 'block.gridTagging' ? (
                          <GridAxesPanel
                            params={selected.params as Record<string, unknown>}
                            onPatch={patch => updateParams(selected.id, patch)}
                            selection={gridPreviewSelection}
                            documentEntities={entities}
                            outputs={selected.outputs as Record<string, unknown>}
                            cadSelector={cadSelectorCtx}
                            isLive={cadSelectorCtx.isLive}
                            onLog={(msg, kind) => log(msg, kind === 'node' ? 'node' : kind || 'info')}
                            onDownload={downloadFile}
                          />
                        ) : selDef.params!.map(p => {
                          if (selected.defId === 'pipe.sequence' && p.key === 'sequenceJson') {
                            const lastTrace = selected.outputs?.trace as { rows?: SequenceRunRow[] } | undefined;
                            return (
                              <div key={p.key} className="pt-1">
                                <SequenceChainEditor
                                  value={String(selected.params[p.key] ?? '')}
                                  onChange={serialized => updateParam(selected.id, p.key, serialized)}
                                  rollbackOnError={selected.params.rollbackOnError !== false}
                                  cadSelector={cadSelectorCtx}
                                  lastRows={Array.isArray(lastTrace?.rows) ? lastTrace.rows : undefined}
                                  lastRolledBack={Boolean(selected.outputs?.rolledBack)}
                                />
                              </div>
                            );
                          }
                          const paramIssue = selIssueByKey.get(p.key);
                          const errMsg = paramIssue?.message;
                          const errBorder = errMsg ? ' !border-rose-500/70' : '';
                          const attrPicker = selected.defId === 'create.blocksAtPoints' && p.key === 'attributeTag';
                          const chosenBlockName = attrPicker ? String(selected.params['in:block'] ?? 'PT-A1').trim() : '';
                          const detectedAttrs = attrPicker
                            ? (availableBlockOptions.find(o => o.name.toLowerCase() === chosenBlockName.toLowerCase())?.attrs || [])
                            : [];
                          const currentAttr = String(selected.params[p.key] ?? p.def ?? '');
                          let targetSpec: { kind: CadTargetKind; multi: boolean; defaultMode: 'exact' | 'prefix' | 'contains' } | null = null;
                          if (p.type === 'block') {
                            targetSpec = { kind: 'block', multi: true, defaultMode: selected.defId === 'sel.byBlock' || p.key === 'blockPrefix' ? 'prefix' : 'exact' };
                          } else if (p.type === 'layer') {
                            targetSpec = { kind: 'layer', multi: false, defaultMode: 'exact' };
                          } else if (p.type === 'layerList') {
                            targetSpec = { kind: 'layer', multi: true, defaultMode: 'exact' };
                          } else if (p.type === 'etype') {
                            targetSpec = { kind: 'etype', multi: false, defaultMode: 'exact' };
                          } else if (p.type === 'etypeList') {
                            targetSpec = { kind: 'etype', multi: true, defaultMode: 'exact' };
                          } else if (p.type === 'mark') {
                            targetSpec = { kind: 'mark', multi: true, defaultMode: 'contains' };
                          } else if (selected.defId === 'list.fromPattern' && p.key === 'pattern') {
                            const src = String(selected.params.source || 'layer');
                            const k: CadTargetKind = src === 'block' ? 'block' : src === 'etype' ? 'etype' : src === 'mark' ? 'mark' : 'layer';
                            targetSpec = { kind: k, multi: true, defaultMode: k === 'block' ? 'prefix' : k === 'mark' ? 'contains' : 'exact' };
                          } else if (selected.defId === 'pipe.forEachList' && p.key === 'targetPattern') {
                            const tk = String(selected.params.targetKind || 'layer');
                            const k: CadTargetKind = tk === 'block' ? 'block' : tk === 'etype' ? 'etype' : tk === 'mark' ? 'mark' : 'layer';
                            targetSpec = { kind: k, multi: true, defaultMode: k === 'block' ? 'prefix' : k === 'mark' ? 'contains' : 'exact' };
                          } else if (selected.defId === 'pipe.branch' && p.key === 'value') {
                            const field = String(selected.params.field || 'layer');
                            const op = String(selected.params.op || 'equals');
                            if (op !== 'notEmpty') {
                              const k: CadTargetKind = field === 'type' ? 'etype' : field === 'block' ? 'block' : field === 'mark' ? 'mark' : 'layer';
                              targetSpec = { kind: k, multi: op === 'equals' || op === 'wildcard', defaultMode: op === 'startsWith' ? 'prefix' : op === 'contains' ? 'contains' : 'exact' };
                            }
                          }
                          return (
                            <div key={p.key} className="block">
                              <span className="block text-[11px] text-slate-400 font-semibold">{p.label}</span>
                              {targetSpec ? (
                                <CadTargetCombobox
                                  className={`mt-1${errMsg ? ' rounded-md ring-1 ring-rose-500/70' : ''}`}
                                  kind={targetSpec.kind}
                                  multi={targetSpec.multi}
                                  defaultMode={targetSpec.defaultMode}
                                  value={String(selected.params[p.key] ?? p.def)}
                                  onChange={val => updateParam(selected.id, p.key, val)}
                                  options={getTargetOptionsByKind(cadSelectorCtx, targetSpec.kind)}
                                  isLive={cadSelectorCtx.isLive}
                                  connected={cadSelectorCtx.connected}
                                  onRefresh={cadSelectorCtx.onRefreshLive}
                                />
                              ) : attrPicker ? (
                                <>
                                  {detectedAttrs.length > 0 ? (
                                    <select className={inpCls + ' mt-1' + errBorder} value={currentAttr} onChange={e => updateParam(selected.id, p.key, e.target.value)}>
                                      <option value="">— Aucun attribut (bloc sans libellé) —</option>
                                      {currentAttr && !detectedAttrs.some(t => t.toLowerCase() === currentAttr.toLowerCase()) && (
                                        <option value={currentAttr}>{currentAttr} (non détecté dans le bloc)</option>
                                      )}
                                      {detectedAttrs.map(tag => <option key={tag} value={tag}>{tag}</option>)}
                                    </select>
                                  ) : (
                                    <input className={inpCls + ' mt-1 font-mono' + errBorder} value={currentAttr} onChange={e => updateParam(selected.id, p.key, e.target.value)} placeholder="(vide = aucun attribut)" />
                                  )}
                                  <div className="mt-1 text-[10px] leading-snug text-slate-500">
                                    {detectedAttrs.length > 0
                                      ? <>Attributs détectés dans « <span className="font-semibold text-slate-300">{chosenBlockName}</span> » : <span className="font-mono text-cyan-300">{detectedAttrs.join(', ')}</span></>
                                      : <>Aucun attribut détecté pour « <span className="font-semibold text-slate-300">{chosenBlockName}</span> »{cadSelectorCtx.isLive ? ' — synchronisez le DWG ou vérifiez le bloc.' : ' (bloc de démo ou sans attribut).'}</>}
                                  </div>
                                </>
                              ) : p.type === 'color' ? (
                                <ColorPickerField
                                  className="mt-1 w-full justify-between"
                                  value={selected.params[p.key] ?? p.def}
                                  onChange={val => updateParam(selected.id, p.key, val)}
                                  title="Couleur du calque AutoCAD"
                                  subtitle="Choisissez un index ACI (1–255) ou une couleur vraie RGB pour le calque créé"
                                />
                              ) : p.type === 'select' ? <select className={inpCls + ' mt-1' + errBorder} value={String(selected.params[p.key] ?? p.def)} onChange={e => updateParam(selected.id, p.key, e.target.value)}>{(p.options || []).map(o => <option key={o} value={o}>{o}</option>)}</select>
                                : p.type === 'number' ? <input type="number" className={inpCls + ' mt-1 font-mono' + errBorder} value={String(selected.params[p.key] ?? p.def)} onChange={e => updateParam(selected.id, p.key, e.target.value === '' ? '' : Number(e.target.value))} />
                                : p.type === 'bool' ? <input type="checkbox" checked={Boolean(selected.params[p.key] ?? p.def)} onChange={e => updateParam(selected.id, p.key, e.target.checked)} className="mt-1 accent-cyan-400 w-4 h-4 block" />
                                : p.type === 'textarea' ? <>
                                  <textarea rows={4} spellCheck={false} className={inpCls + ' mt-1 font-mono text-[11px] leading-relaxed' + errBorder} value={String(selected.params[p.key] ?? p.def)} onChange={e => updateParam(selected.id, p.key, e.target.value)} />
                                  <button onClick={() => setMode('python')} className="text-[10.5px] text-cyan-300 font-bold mt-1 inline-flex items-center gap-1"><Code size={11} />Ouvrir le Python Studio complet</button>
                                </>
                                : <input className={inpCls + ' mt-1 font-mono' + errBorder} value={String(selected.params[p.key] ?? p.def)} onChange={e => updateParam(selected.id, p.key, e.target.value)} placeholder="(vide = critère ignoré)" />}
                              {errMsg && <div className="mt-1 text-[10px] font-semibold text-rose-300 leading-snug">{errMsg}</div>}
                            </div>
                          );
                        })}
                      </div>
                    </section>)}
                  {selDef.ins.some(p => p.def !== undefined) && (
                    <section>
                      <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 pb-1.5">Valeurs par défaut des entrées <span className="normal-case font-semibold text-slate-600">(si non connectées)</span></div>
                      <div className="space-y-1.5">
                        {selDef.ins.filter(p => p.def !== undefined).map(p => {
                          const key = 'in:' + p.name; const isConn = inboundEdges.some(e => e.toPort === p.name);
                          return <div key={p.name} className="flex items-start gap-2">
                            <span className="w-2 h-2 rounded-full shrink-0 mt-2.5" style={{ background: TYPE_COLORS[p.type] }} />
                            <span className="text-[11px] text-slate-300 w-20 shrink-0 truncate mt-1.5">{p.name}</span>
                            {p.type === 'CadBlock' ? (
                              <BlockNameCombobox
                                className="flex-1 min-w-0"
                                disabled={isConn}
                                value={String(selected.params[key] ?? p.def)}
                                onChange={val => updateParam(selected.id, key, val)}
                                options={availableBlockOptions}
                                isLive={bridgeSettings.runMode === 'live'}
                                connected={connected}
                                allowWildcards={false}
                                onRefreshBlocks={bridgeSettings.runMode === 'live' ? () => syncLiveDwg() : undefined}
                              />
                            ) : p.type === 'CadLayer' ? (
                              <div className="flex-1 min-w-0 flex items-start gap-1.5">
                                <CadTargetCombobox
                                  className="flex-1 min-w-0"
                                  kind="layer"
                                  allowWildcards={false}
                                  disabled={isConn}
                                  value={String(selected.params[key] ?? p.def)}
                                  onChange={val => updateParam(selected.id, key, val)}
                                  options={availableLayerOptions}
                                  isLive={cadSelectorCtx.isLive}
                                  connected={cadSelectorCtx.connected}
                                  onRefresh={cadSelectorCtx.onRefreshLive}
                                />
                                {selDef.cat === 'creation' && (
                                  <ColorPickerField
                                    className="mt-1.5"
                                    swatchOnly
                                    compact
                                    disabled={isConn}
                                    value={selected.params.layerColor ?? 'aci:7'}
                                    onChange={val => updateParam(selected.id, 'layerColor', val)}
                                    title="Couleur du calque destination"
                                    subtitle="Couleur appliquée si le calque saisi n’existe pas et est créé automatiquement dans AutoCAD"
                                  />
                                )}
                              </div>
                            ) : (
                              <input disabled={isConn} className={inpCls + ' font-mono !py-1 disabled:opacity-40'} value={String(selected.params[key] ?? p.def)} onChange={e => updateParam(selected.id, key, typeof p.def === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)} />
                            )}
                            {isConn && <span className="text-[9px] text-cyan-300 font-bold shrink-0 mt-1.5">connecté</span>}
                          </div>;
                        })}
                      </div>
                    </section>)}
                  </>)}
                  {inspTab === 'io' && (<>
                  <section>
                    <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 pb-1.5">Ports</div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-lg border border-slate-800 bg-[#0d1526] p-2">
                        <div className="text-[10px] font-bold text-slate-400 pb-1">ENTRÉES</div>
                        {selDef.ins.map(p => <div key={p.name} className="flex items-center gap-1.5 py-0.5 text-[10.5px]"><span className="w-2 h-2 rounded-full shrink-0" style={{ background: TYPE_COLORS[p.type] }} /><span className="font-mono text-slate-200">{p.name}</span><span className="text-slate-600 font-mono text-[9px]">{p.type}</span></div>)}
                        {!selDef.ins.length && <div className="text-[10.5px] text-slate-600">— source —</div>}
                      </div>
                      <div className="rounded-lg border border-slate-800 bg-[#0d1526] p-2">
                        <div className="text-[10px] font-bold text-slate-400 pb-1">SORTIES</div>
                        {selDef.outs.map(p => <div key={p.name} className="flex items-center gap-1.5 py-0.5 text-[10.5px]"><span className="w-2 h-2 rounded-full shrink-0" style={{ background: TYPE_COLORS[p.type] }} /><span className="font-mono text-slate-200">{p.name}</span><span className="text-slate-600 font-mono text-[9px]">{p.type}</span></div>)}
                      </div>
                    </div>
                  </section>
                  {(inboundEdges.length > 0 || outboundEdges.length > 0) && (
                    <section>
                      <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 pb-1.5">Connexions</div>
                      {inboundEdges.map(e => { const src = nodes.find(n => n.id === e.from); const srcDef = src ? nodeDef(src.defId) : null; return <div key={e.id} className="flex items-center gap-1.5 text-[10.5px] py-0.5"><span className="w-2 h-2 rounded-full" style={{ background: TYPE_COLORS[srcDef?.outs.find(o => o.name === e.fromPort)?.type || 'Any'] }} /><span className="font-mono text-slate-300 truncate">{srcDef ? srcDef.code : '?'}.{e.fromPort} → {e.toPort}</span><button onClick={() => disconnect(e.id)} className="ml-auto text-rose-300 hover:text-rose-200 shrink-0"><X size={12} /></button></div>; })}
                      {outboundEdges.map(e => { const dst = nodes.find(n => n.id === e.to); return <div key={e.id} className="flex items-center gap-1.5 text-[10.5px] py-0.5"><span className="font-mono text-slate-400 truncate">{e.fromPort} → {dst ? nodeDef(dst.defId).code : '?'}.{e.toPort}</span><button onClick={() => disconnect(e.id)} className="ml-auto text-rose-300 hover:text-rose-200 shrink-0"><X size={12} /></button></div>; })}
                    </section>)}
                  <PortDataInspector
                    inputs={selected.inputs}
                    outputs={selected.outputs}
                    onHighlightHandles={(h, m) => { setHighlighted(new Set(h)); log(m, 'success'); }}
                  />
                  <section className="rounded-lg border border-slate-800 bg-[#0d1526] p-2.5 text-[10.5px] text-slate-500 leading-relaxed">
                    <span className="text-slate-300 font-bold inline-flex items-center gap-1"><Info size={11} />Contrat du nœud</span><br />
                    Exécuteur : <span className="font-mono text-slate-300">{selDef.engine}</span> · source : <span className="font-mono text-cyan-300">{selected.execSource || '—'}</span> · DTO sérialisables uniquement (Handles hex).
                  </section>
                  </>)}
                </div>
              </>
            ) : (
              <div className="flex-1 overflow-y-auto p-3 space-y-4">
                <div>
                  <div className="flex items-center gap-2"><Workflow size={15} className="text-cyan-300" /><span className="font-bold text-sm text-slate-100">Inspecteur de workflow</span></div>
                  <p className="text-[11px] text-slate-500 leading-relaxed mt-1">Sélectionnez un nœud du canvas pour éditer ses paramètres, ses valeurs par défaut (les « sliders » Dynamo) et ses connexions.</p>
                </div>
                <section className="rounded-lg border border-slate-800 bg-[#0d1526] p-3 space-y-2 text-[11.5px]">
                  <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">Document AutoCAD actif</div>
                  <div className="font-mono text-slate-100 font-bold flex items-center gap-1.5">
                    <span className="truncate">{activeDoc.name}</span>
                    <span className={`text-[8.5px] px-1.5 py-0.5 rounded shrink-0 ${activeDoc.isLive ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>{activeDoc.isLive ? 'RÉEL' : 'DÉMO'}</span>
                  </div>
                  <div className="text-slate-400 leading-relaxed break-all">{activeDoc.path}<br />{activeDoc.units} · Layout {activeDoc.layout} · id <span className="font-mono text-cyan-300">{activeDoc.identity}</span></div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <button onClick={() => setMode('bridge')} className={btnGhost}><PlugZap size={12} className="text-cyan-300" />Bridge C#</button>
                    <button onClick={() => setMode('selection')} className={btnGhost}><Crosshair size={12} />Selection Studio</button>
                  </div>
                </section>
                <WorkflowVariablesPanel
                  variables={workflowVars}
                  nodes={nodes}
                  onChange={setWorkflowVars}
                  onNotify={(m, k) => log(m, k)}
                />
                <section>
                  <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 pb-1.5">Chaîne du connecteur</div>
                  {['React (UI)', 'WorkflowEngine (DAG)', 'ConnectorManager', `Flask CADService · :${bridgeSettings.flaskPort}`, `Bridge HTTP local · :${bridgeSettings.port}`, `Plugin C# ${bridgeSettings.bundleName}`, 'AutoCAD .NET API', 'Base de données DWG'].map((s, i, a) => (
                    <div key={s}><div className="flex items-center gap-2 text-[11px]"><span className={`w-2 h-2 rounded-full ${connected ? 'bg-emerald-400' : isLiveMode ? 'bg-rose-400' : 'bg-amber-400'}`} /><span className="text-slate-300">{s}</span></div>{i < a.length - 1 && <div className="ml-[3.5px] h-2.5 w-px bg-slate-700" />}</div>))}
                </section>
                <section>
                  <div className="flex items-center justify-between pb-1.5">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">Raccourcis</span>
                    <button onClick={() => openHelp('shortcuts')} className="text-[10px] font-semibold text-cyan-300 hover:underline">Tout voir →</button>
                  </div>
                  {[['F1 / ?', 'Centre d’aide'], ['Ctrl + K', 'Assistant NLP'], ['Ctrl + Entrée', 'Exécuter tout le graphe'], ['Ctrl + Z / Y', 'Annuler / Rétablir'], ['Ctrl + D', 'Dupliquer le nœud'], ['Ctrl + B', 'Masquer/afficher panneaux'], ['F / L', 'Ajuster vue / Auto-layout'], ['Suppr', 'Supprimer nœud ou lien'], ['Échap', 'Fermer / désélectionner']].map(([k, v]) => (
                    <div key={k} className="flex gap-2 py-0.5 text-[11px]"><span className="font-mono text-cyan-300 w-28 shrink-0">{k}</span><span className="text-slate-400">{v}</span></div>))}
                </section>
                <section className="rounded-lg border border-cyan-500/25 bg-cyan-500/5 p-3 text-[11px] leading-relaxed text-cyan-100/80">
                  <span className="font-bold inline-flex items-center gap-1"><Sparkles size={12} />Mode A ⇄ Mode B</span><br />
                  Les studios (rail gauche) sont les mêmes services que les nœuds, utilisables sans graphe. <button className="underline font-bold" onClick={() => setMode('archi')}>Voir l’architecture Phase 0 →</button>
                </section>
              </div>
            )}
          </aside>
          </>
        )}
      </div>

      {/* ---------- STATUS BAR ---------- */}
      <footer className="h-6 shrink-0 flex items-center gap-3.5 px-3 bg-[#0b1220] border-t border-slate-800/90 text-[10px] font-mono tabular-nums text-slate-500 overflow-x-auto whitespace-nowrap z-30">
        <span className="inline-flex items-center gap-1.5"><span className={`w-1.5 h-1.5 rounded-full ${running ? 'bg-cyan-400 pulse-dot' : isLiveMode ? (connected ? 'bg-emerald-400' : 'bg-rose-400') : 'bg-amber-400'}`} />{running ? 'Exécution…' : isLiveMode ? (connected ? `LIVE OK · :${bridgeSettings.port}` : `LIVE hors-ligne · :${bridgeSettings.port}`) : 'Démo locale'}</span>
        <span>Flask :{bridgeSettings.flaskPort} · {bridgeSettings.bundleName} {bridgeSummary.deployedVersion ? `v${bridgeSummary.deployedVersion}` : '—'}</span>
        <span>{nodes.length} nœuds · {totalBricks} briques · {edges.length} liens</span>
        <span className="hidden md:inline">DWG : {highlighted.size} sel.</span>
        <span className={`hidden md:inline font-bold ${simulation ? 'text-amber-300' : 'text-rose-300'}`}>{simulation ? 'DRY-RUN' : 'ÉCRITURE'}</span>
        {(() => {
          const allIssues = computeWorkflowIssues(nodes, edges, workflowVars, subWorkflows);
          const errs = allIssues.filter(i => i.severity === 'error').length;
          const warns = allIssues.filter(i => i.severity === 'warning').length;
          if (errs === 0 && warns === 0) return null;
          return (
            <button
              type="button"
              onClick={() => { setBottomTab('issues'); setIsBottomOpen(true); }}
              className={`inline-flex items-center gap-1 font-bold hover:underline ${errs > 0 ? 'text-rose-400' : 'text-amber-400'}`}
              title="Ouvrir la liste des anomalies"
            >
              <AlertTriangle size={11} />
              {errs > 0 ? `${errs} err.` : ''}{errs > 0 && warns > 0 ? ' · ' : ''}{warns > 0 ? `${warns} avert.` : ''}
            </button>
          );
        })()}
        <div className="flex-1" />
        <button onClick={() => setShowTheme(v => !v)} className="inline-flex items-center gap-1.5 text-slate-400 hover:text-cyan-300 transition-colors" title="Changer de thème">
          <span className="w-2 h-2 rounded-full" style={{ background: theme.swatches[2] }} />
          {theme.name}
        </button>
        <span className="hidden lg:inline">Contrat v1.3 · KJL Studio 3.0.0</span>
      </footer>

      {/* ---------- CONNECTOR MODAL ---------- */}
      {showConnector && (
        <div className="kjl-backdrop fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowConnector(false)}>
          <div className="kjl-modal-panel kjl-glass-strong w-full max-w-[540px] rounded-2xl border border-slate-700/70" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-2.5 px-4 py-3.5 border-b border-slate-800">
              <div className="w-9 h-9 rounded-lg bg-cyan-500/15 text-cyan-300 flex items-center justify-center"><PlugZap size={17} /></div>
              <div className="flex-1"><div className="font-bold text-sm">Connecteur AutoCAD</div><div className="text-[11px] text-slate-500">Architecture existante préservée — loopback 127.0.0.1, pas de COM de convenance.</div></div>
              <button
                onClick={() => { setShowConnector(false); openHelp('troubleshoot'); }}
                className="text-[11px] font-medium text-cyan-300 hover:underline px-2 py-1 shrink-0"
                title="Ouvrir le guide de dépannage Bridge"
              >
                Aide ?
              </button>
              <button onClick={() => setShowConnector(false)} className="p-1.5 rounded hover:bg-slate-800 text-slate-400"><X size={16} /></button>
            </div>
            <div className="p-4 space-y-2.5">
              <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#070d19] border border-slate-800 text-xs font-bold">
                <button onClick={() => { setBridgeSettings(s => ({ ...s, runMode: 'simulation' })); restoreDemoDwg(); log('Transport : Démo locale (données d’exemple restaurées).', 'info'); }} className={`py-1.5 rounded-md ${!isLiveMode ? 'bg-amber-500/25 text-amber-200' : 'text-slate-400 hover:text-slate-200'}`}>
                  Démo hors-ligne
                </button>
                <button onClick={() => { setBridgeSettings(s => ({ ...s, runMode: 'live' })); log(`Transport : Bridge RÉEL HTTP 127.0.0.1:${bridgeSettings.port} (zéro fallback mock).`, 'node'); }} className={`py-1.5 rounded-md ${isLiveMode ? 'bg-emerald-500/25 text-emerald-200' : 'text-slate-400 hover:text-slate-200'}`}>
                  Bridge Réel (Live · 0 mock)
                </button>
              </div>
              {[
                [PlugZap, `Plugin C# ${bridgeSettings.bundleName} (HTTP réel)`, `http://127.0.0.1:${bridgeSettings.port} · AutoCAD ${activeRelease.year} (${activeRelease.series} / ${activeRelease.tfm})`, connected ? 'LIVE OK' : 'NON VÉRIFIÉ', connected],
                [Server, 'Flask CADService & Verifier', `http://127.0.0.1:${bridgeSettings.flaskPort}/api/bridge · verify-live / run-tests`, bridgeSettings.viaFlask ? 'PROXY' : 'DIRECT', Boolean(bridgeSettings.viaFlask)],
                [FolderOpen, 'Bundle Autoloader', `${resolveEnvPluginsRoot(bridgeSettings)}\\${bridgeSettings.bundleName}.bundle (${bridgeSummary.deployedVersion ? 'v' + bridgeSummary.deployedVersion : 'aucun'})`, bridgeSummary.deployedVersion ? 'PRÊT' : 'ABSENT', Boolean(bridgeSummary.deployedVersion)],
                [FileText, 'Document actif', `${activeDoc.name} · ${activeDoc.identity}`, activeDoc.isLive ? 'RÉEL' : 'DÉMO', activeDoc.isLive],
                [Database, 'Base DWG (transactions)', 'Handles hex + FingerprintGuid · pipeline atomique v1.2', 'v1.2', true],
              ].map(([Icon, t, d, badge, ok]) => {
                const I = Icon as typeof File;
                return <div key={String(t)} className="flex items-center gap-3 rounded-lg border border-slate-800 bg-[#0b1220] px-3 py-2">
                  <I size={15} className={ok ? 'text-emerald-300' : 'text-amber-300'} />
                  <div className="flex-1 min-w-0"><div className="text-xs font-bold text-slate-200">{String(t)}</div><div className="text-[10.5px] text-slate-500 font-mono truncate">{String(d)}</div></div>
                  <span className={`text-[9.5px] font-black px-2 py-0.5 rounded-full shrink-0 ${ok ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}>{String(badge)}</span>
                </div>;
              })}
              <div className="flex flex-wrap gap-2 pt-1.5">
                <button className={btnPrimary} onClick={async () => {
                  const res = await callLiveEndpoint(bridgeSettings, 'GET', '/health', undefined, Boolean(bridgeSettings.viaFlask));
                  const d = (res.data && typeof res.data === 'object' ? res.data : {}) as { simulated?: boolean; service?: string; appId?: string; version?: string; pid?: number };
                  const isSim = d.simulated === true;
                  const wrongPlugin = (Boolean(d.service) && d.service !== bridgeSettings.bundleName) || (Boolean(d.appId) && d.appId !== bridgeSettings.appId);
                  const realOk = res.ok && !isSim && !wrongPlugin;
                  setConnected(realOk);
                  if (realOk) {
                    log(`Health-check RÉEL OK (${res.elapsedMs} ms) · ${d.service || bridgeSettings.bundleName} v${d.version || '?'} PID=${d.pid || '?'}`, 'success');
                  } else if (wrongPlugin) {
                    log(`CONFLIT DE PLUGIN sur :${bridgeSettings.port} — ${d.service || '?'} (${d.appId || '?'}) répond au lieu de ${bridgeSettings.bundleName} !`, 'error');
                  } else {
                    log(`Health-check RÉEL échoué sur 127.0.0.1:${bridgeSettings.port} (${isSim ? 'mock rejeté' : `injoignable — lancez AutoCAD + ${bridgeSettings.commandPrefix}START`})`, 'error');
                  }
                }}><Zap size={13} />Ping HTTP réel</button>
                <button className={btnGhost} onClick={async () => {
                  const rep = await runRealBridgeTestSuite(bridgeSettings, { viaFlask: Boolean(bridgeSettings.viaFlask), checkFlask: Boolean(bridgeSettings.viaFlask) });
                  setConnected(rep.ok);
                  log(
                    rep.ok
                      ? `Diagnostic réel : ${rep.passed}/${rep.total} PASS · PID=${rep.serverInfo?.pid ?? '?'} · ${rep.latency?.avgMs ?? '?'} ms moy.`
                      : `Diagnostic réel : ${rep.failed} échec(s) sur ${rep.total} (${rep.endpoint}) — le bridge n'est pas vérifié sans faute.`,
                    rep.ok ? 'success' : 'error',
                  );
                }}><ShieldCheck size={13} />12 tests réels</button>
                <button className={btnGhost} onClick={async () => {
                  const r = await syncDocumentFromLiveBridge(bridgeSettings, Boolean(bridgeSettings.viaFlask));
                  if (r.ok) { applyLiveDwgSnapshot(r.snapshot); log(`DWG réel chargé : ${r.snapshot.document.name} (${r.snapshot.entities.length} ent.)`, 'success'); }
                  else log(r.error, 'error');
                }}><RefreshCw size={13} />Sync DWG réel</button>
                <button className={btnGhost} onClick={() => { setShowConnector(false); setMode('bridge'); }}>
                  <Cpu size={13} /> Bridge Studio &amp; 12 tests
                </button>
              </div>
              <p className="text-[10.5px] text-slate-500 leading-relaxed">En mode <strong className="text-emerald-300">Bridge Réel</strong>, chaque nœud AutoCAD/Pipeline appelle directement <code className="text-slate-300">127.0.0.1:{bridgeSettings.port}</code> sans jamais basculer sur un mock.</p>
            </div>
          </div>
        </div>)}
      {showNlp && (
        <NlpAssistant
          onClose={() => setShowNlp(false)}
          onInsert={insertNlpWorkflow}
          hasNodes={nodes.length > 0}
          log={log}
        />
      )}
      {pipelineNode && (
        <PipelineModal
          node={pipelineNode}
          simulation={simulation}
          bridgeSettings={bridgeSettings}
          cadSelector={cadSelectorCtx}
          onChangeBricks={next => updateBricks(pipelineNode.id, next)}
          onRunNode={() => void executeGraph('selected', pipelineNode.id)}
          onClose={() => setPipelineNodeId(null)}
          onLog={log}
        />
      )}
      {showTheme && <ThemePopover onClose={() => setShowTheme(false)} />}
      {showSimSpeed && (
        <SimSpeedPopover
          onClose={() => setShowSimSpeed(false)}
          simulation={simulation}
          isLiveMode={isLiveMode}
        />
      )}
      {showTemplates && (
        <TemplatesPopover
          entries={templateEntries}
          onClose={() => setShowTemplates(false)}
          onOpenNlp={() => setShowNlp(true)}
          onClearAll={() => void clearCanvas()}
        />
      )}
      {showProjectModal && (
        <ProjectManagerModal
          workflowName={workflowName}
          nodeCount={nodes.length}
          edgeCount={edges.length}
          breakpointCount={breakpointCount}
          customQaCount={qaProfiles.filter(p => !p.builtin).length}
          customPresetCount={loadRenamePresets().filter(p => !p.builtin).length}
          nlpRuleCount={loadMemory().rules.length}
          snapshots={projectSnapshots}
          onSaveSnapshot={handleSaveSnapshot}
          onRestoreSnapshot={handleRestoreSnapshot}
          onDeleteSnapshot={handleDeleteSnapshot}
          onExportProject={exportProject}
          onExportWorkflowOnly={exportWorkflow}
          onImportClick={() => { setShowProjectModal(false); fileRef.current?.click(); }}
          onClose={() => setShowProjectModal(false)}
        />
      )}
      {showHelp && (
        <HelpCenter
          initialSection={helpSection}
          initialGuideId={helpGuideId}
          progress={helpProgress}
          onToggleGuideRead={toggleGuideRead}
          onResetProgress={resetHelpProgress}
          onAction={handleHelpAction}
          onClose={() => setShowHelp(false)}
          layerOptions={availableLayerOptions}
          blockOptions={availableBlockOptions}
          typeOptions={availableTypeOptions}
          markOptions={availableMarkOptions}
          isLiveConnected={isLiveMode && connected}
          activeDocName={activeDoc.name}
        />
      )}
      {activeTourId && (() => {
        const tour = HELP_TOURS.find(t => t.id === activeTourId);
        return tour ? (
          <GuidedTour
            tour={tour}
            onComplete={completeTour}
            onClose={() => setActiveTourId(null)}
          />
        ) : null;
      })()}
      {swModal && (
        <SubWorkflowNameModal
          mode={swModal.mode}
          initialName={swModal.defaultName}
          nodeCount={swModal.mode === 'create' ? swModal.nodeIds.length : undefined}
          internalEdgeCount={swModal.mode === 'create' ? swModal.internalEdgeCount : undefined}
          externalEdgeCount={swModal.mode === 'create' ? swModal.externalEdgeCount : undefined}
          onSubmit={(name, description) => {
            if (swModal.mode === 'create') {
              executeCompactSubWorkflow(swModal.nodeIds, name, description);
            } else {
              renameSubWorkflowById(swModal.subworkflowId, name);
            }
            setSwModal(null);
          }}
          onClose={() => setSwModal(null)}
        />
      )}
      {showCadManager && (
        <AutoCadManagerModal
          isLiveMode={isLiveMode}
          connected={connected}
          activePort={bridgeSettings.port}
          flaskReachable={cadFlaskReachable}
          hostWindows={cadHostWindows}
          installedVersions={installedVersions}
          sessions={liveSessions}
          unbridgedProcesses={unbridgedProcesses}
          scanning={scanningSessions}
          switchingKey={switchingSessionKey}
          launchingKey={launchingCadKey}
          commandPrefix={bridgeSettings.commandPrefix || 'KJLASTUDIO_'}
          onRefresh={() => { if (refreshSessionsFnRef.current) refreshSessionsFnRef.current(true); else void refreshCadInventory(true); }}
          onLaunchVersion={(v, dwg) => { void handleLaunchAutoCad(v, dwg); }}
          onSelectSessionOrDoc={(sess, doc) => { void handleSelectSessionOrDoc(sess, doc); }}
          onFocusUnbridged={(proc) => { void handleFocusUnbridged(proc); }}
          onEnableLive={() => {
            setBridgeSettings(s => ({ ...s, runMode: 'live' }));
            log(`Mode Bridge Réel activé — scan des sessions AutoCAD ouvertes (${discoveryBasePortRef.current}–${Math.min(65535, discoveryBasePortRef.current + BRIDGE_PORT_SPAN - 1)})`, 'node');
          }}
          onOpenBridge={() => setMode('bridge')}
          onOpenConnector={() => setShowConnector(true)}
          onClose={() => setShowCadManager(false)}
        />
      )}
      {(() => {
        if (!hoverHelp || draggingId) return null;
        const hoveredNode = nodes.find(n => n.id === hoverHelp.nodeId);
        if (!hoveredNode) return null;
        const hdef = nodeDef(hoveredNode.defId);
        const hoveredTitle = hoveredNode.defId === 'core.subworkflow'
          ? (String(hoveredNode.params?.label || '').trim() || subWorkflows.find(x => x.id === String(hoveredNode.params?.subworkflowId || ''))?.name || hdef.name)
          : hdef.name;
        return <NodeHoverHelp def={hdef} nodeTitle={hoveredTitle} currentParams={hoveredNode.params} anchor={hoverHelp.anchor} />;
      })()}
      <ConfirmModal />
      <ColorPickerModal />
      <ToastStack />
    </div>
  );
}

/* ---------------- library row ---------------- */
function LibraryRow({ def, fav, onToggleFav, onAdd }: { def: NodeDef; fav: boolean; onToggleFav: () => void; onAdd: () => void }) {
  const Icon = catIcon(def.cat);
  return (
    <div draggable onDragStart={e => { e.dataTransfer.setData('node-def', def.id); e.dataTransfer.effectAllowed = 'copy'; }} onDoubleClick={onAdd}
      className="group flex items-center gap-2 px-2 py-[7px] mx-0.5 rounded-lg hover:bg-slate-800/75 cursor-grab active:cursor-grabbing border border-transparent hover:border-slate-700/70 transition-all" title={`${def.code} — ${def.desc}`}>
      <span className="w-6 h-6 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105" style={{ background: catColor(def.cat) + '26', color: catColor(def.cat) }}><Icon size={13} /></span>
      <span className="flex-1 min-w-0 leading-tight">
        <span className="block text-[11.5px] font-semibold text-slate-200 truncate">{def.name}</span>
        <span className="block text-[9px] font-mono text-slate-500 truncate">{def.code} · {def.outs[0]?.type || ''}</span>
      </span>
      <button onClick={e => { e.stopPropagation(); onToggleFav(); }} title="Favori" className={`text-[11px] shrink-0 transition-opacity ${fav ? 'text-amber-300' : 'text-slate-500 opacity-0 group-hover:opacity-100'}`}>★</button>
      <button onClick={onAdd} title="Ajouter au canvas" className="shrink-0 w-5 h-5 rounded-md bg-slate-800 border border-slate-700/60 text-slate-300 flex items-center justify-center hover:bg-cyan-500 hover:text-slate-950 hover:border-cyan-400 transition-all"><Plus size={11} /></button>
    </div>
  );
}
