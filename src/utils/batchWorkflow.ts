/**
 * Compilateur Workflow -> Batch Multi-DWG (SideDatabase C# + aperçu Démo déterministe)
 * et générateur de feuilles Excel / rapports consolidés Multi-DWG.
 */
import { INITIAL_ENTITIES, type CadEnt, nodeDef } from '../catalog';
import { compileBricksToPipelinePayload } from '../bricks';
import { topoSort, type WEdge, type WNode } from '../engine';
import type { XlsxSheetPayload } from '../bridge/bridgeClient';
import { describeBusinessRule, describeBusinessRuleParams, type BusinessRule } from './businessRules';
import { layerColorPayload } from './colorValue';
import {
  BUILTIN_QA_PROFILES,
  type QaIssue,
  type QaProfile,
  buildQaBridgePayload,
  evaluateLocalQaWithProfile,
} from './qaEngine';
import { buildBatchNarrative, buildBatchNarrativeSheets } from './qaNarrative';

export type BatchOperationMode = 'workflow_and_qa' | 'qa_only' | 'workflow_only';

export interface BatchJobConfig {
  folder: string;
  outputFolder: string;
  limit: number;
  mode: BatchOperationMode;
  autoFix: boolean;
  saveInPlace: boolean;
  qaProfileId: string;
}

export const DEFAULT_BATCH_JOB_CONFIG: BatchJobConfig = {
  folder: 'C:\\Plans\\R+2',
  outputFolder: '',
  limit: 25,
  mode: 'workflow_and_qa',
  autoFix: false,
  saveInPlace: false,
  qaProfileId: BUILTIN_QA_PROFILES[0].id,
};

export interface BatchCompiledStep {
  id: string;
  op: string;
  label: string;
  enabled: boolean;
  onError: string;
  params: Record<string, unknown>;
}

export interface CompiledBatchWorkflow {
  workflowName: string;
  steps: BatchCompiledStep[];
  supportedNodeCodes: string[];
  skippedNodeCodes: string[];
  isMutating: boolean;
}

export interface BatchDwgIssueDto {
  rule: string;
  handle: string;
  severity: string;
  msg: string;
  expected?: string;
  actual?: string;
  fix?: string;
  source?: string;
  ruleName?: string;
}

export interface BatchResultRow {
  Fichier: string;
  Chemin?: string;
  Statut: string;
  Entités: number;
  Version?: string;
  Calques?: number;
  Blocs?: number;
  Score?: number;
  Anomalies?: number;
  Corrigées?: number;
  Modifiées?: number;
  Sélectionnées?: number;
  Sauvegardé?: string;
  DuréeMs?: number;
  RésuméWorkflow?: string;
  Issues?: BatchDwgIssueDto[];
}

export function compileWorkflowToBatchSpec(
  nodes: WNode[],
  edges: WEdge[],
  workflowName: string,
): CompiledBatchWorkflow {
  const order = topoSort(nodes, edges) || nodes.map(n => n.id);
  const byId = new Map(nodes.map(n => [n.id, n]));
  const steps: BatchCompiledStep[] = [];
  const supportedNodeCodes: string[] = [];
  const skippedNodeCodes: string[] = [];
  let isMutating = false;
  let seq = 1;

  const pushStep = (op: string, label: string, params: Record<string, unknown>, onError = 'warn') => {
    steps.push({
      id: `b${seq++}`,
      op,
      label,
      enabled: true,
      onError,
      params,
    });
  };

  for (const id of order) {
    const node = byId.get(id);
    if (!node) continue;
    const def = nodeDef(node.defId);
    const prm = node.params || {};
    const bricks = (node.bricks || []).filter(b => b.enabled);

    if (node.defId === 'pipe.chain' || node.defId === 'pipe.transaction') {
      const compiled = compileBricksToPipelinePayload(String(prm.name || def.name), bricks, {
        simulation: true,
        atomic: prm.atomic !== false,
        stopOnError: prm.stopOnError !== false,
        rollbackOnError: prm.rollbackOnError !== false,
      });
      const rawSteps = Array.isArray(compiled.steps) ? (compiled.steps as BatchCompiledStep[]) : [];
      for (const s of rawSteps) {
        if (s.op === 'modify' || s.op === 'create' || s.op === 'layer_create' || s.op === 'layer_state') {
          isMutating = true;
        }
        pushStep(s.op, s.label, s.params || {}, s.onError || 'warn');
      }
      supportedNodeCodes.push(def.code);
      continue;
    }

    if (node.defId.startsWith('sel.')) {
      const selParams: Record<string, unknown> = { space: 'Model', limit: 1500 };
      if (node.defId === 'sel.byLayer') selParams.layer = String(prm.layer || 'STRUCTURE');
      if (node.defId === 'sel.byType') selParams.etype = String(prm.etype || 'INSERT');
      if (node.defId === 'sel.byBlock') selParams.blockPrefix = String(prm.prefix || 'PT-');
      if (node.defId === 'sel.advanced') {
        if (prm.layer) selParams.layer = String(prm.layer);
        if (prm.etype) selParams.etype = String(prm.etype);
        if (prm.blockPrefix) selParams.blockPrefix = String(prm.blockPrefix);
        if (prm.markContains) selParams.markContains = String(prm.markContains);
        if (prm.xMin !== undefined && prm.xMin !== '') selParams.xMin = Number(prm.xMin);
        if (prm.xMax !== undefined && prm.xMax !== '') selParams.xMax = Number(prm.xMax);
        selParams.logic = String(prm.logic || 'AND');
      }
      pushStep('select', `${def.code} — ${def.name}`, selParams);
      for (const b of bricks) {
        if (b.brickId === 'sel.skipLocked') pushStep('skip_locked', 'Ignorer calques verrouillés', { ...b.params });
        if (b.brickId === 'sel.exclude') pushStep('filter_exclude', 'Exclure calques/types', { ...b.params });
        if (b.brickId === 'aux.overkill') pushStep('overkill', 'Dédupliquer sélection', { ...b.params });
        if (b.brickId === 'aux.sort') pushStep('sort', 'Trier entités', { ...b.params });
      }
      supportedNodeCodes.push(def.code);
      continue;
    }

    if (node.defId === 'aux.overkill' || node.defId === 'qa.duplicates') {
      pushStep('overkill', `${def.code} — Doublons géométriques`, { tolerance: Number(prm.tolerance ?? 0.01) });
      supportedNodeCodes.push(def.code);
      continue;
    }

    if (node.defId === 'mod.changeLayer') {
      isMutating = true;
      pushStep('modify', `${def.code} → ${String(prm.layer || 'STRUCTURE')}`, {
        op: 'CHANGE_LAYER',
        layer: String(prm.layer || 'STRUCTURE'),
      });
      supportedNodeCodes.push(def.code);
      continue;
    }

    if (node.defId === 'mod.move') {
      isMutating = true;
      pushStep('modify', `${def.code} — Déplacer`, {
        op: 'MOVE',
        dx: Number(prm['in:dx'] ?? 0),
        dy: Number(prm['in:dy'] ?? 0),
      });
      supportedNodeCodes.push(def.code);
      continue;
    }

    if (node.defId === 'layer.create') {
      isMutating = true;
      pushStep('layer_create', `${def.code} — Créer calque ${String(prm.name || 'STD')}`, {
        name: String(prm.name || 'KJL-STD'),
        ...layerColorPayload(prm.color ?? prm.colorIndex ?? 'aci:4'),
      });
      supportedNodeCodes.push(def.code);
      continue;
    }

    if (node.defId === 'qa.audit') {
      pushStep('audit', `${def.code} — Audit QA/QC`, {
        fallbackLayer: 'STRUCTURE',
        tolerance: 0.01,
      });
      supportedNodeCodes.push(def.code);
      continue;
    }

    if (
      node.defId === 'doc.active'
      || node.defId === 'core.count'
      || node.defId === 'core.watch'
      || node.defId === 'xl.export'
      || node.defId === 'xl.table'
      || node.defId === 'block.attributes'
      || node.defId === 'file.quantity'
    ) {
      // Nœuds orchestrateurs / sorties — pas d'étape SideDatabase dédiée requise
      continue;
    }

    skippedNodeCodes.push(def.code);
  }

  return {
    workflowName,
    steps,
    supportedNodeCodes,
    skippedNodeCodes,
    isMutating,
  };
}

export function buildBatchProcessPayload(
  job: BatchJobConfig,
  qaProfile: QaProfile,
  compiledWorkflow: CompiledBatchWorkflow,
  simulation: boolean,
): Record<string, unknown> {
  const runQa = job.mode === 'workflow_and_qa' || job.mode === 'qa_only';
  const runSteps = (job.mode === 'workflow_and_qa' || job.mode === 'workflow_only') ? compiledWorkflow.steps : [];

  return {
    folder: job.folder.trim(),
    ...(job.outputFolder.trim() ? { outputFolder: job.outputFolder.trim() } : {}),
    limit: Math.max(1, Math.min(50, Math.round(job.limit || 25))),
    simulation,
    saveInPlace: Boolean(!job.outputFolder.trim() && job.saveInPlace),
    runQa,
    qaProfile: buildQaBridgePayload(qaProfile, { autoFix: job.autoFix, simulation }),
    autoFix: Boolean(job.autoFix),
    fallbackLayer: qaProfile.fallbackLayer || 'STRUCTURE',
    steps: runSteps,
    workflowName: compiledWorkflow.workflowName,
  };
}

export interface DemoBatchFile {
  name: string;
  size: string;
  version: string;
  layers: number;
  blocks: number;
  entities: CadEnt[];
}

export const DEMO_BATCH_FILES: DemoBatchFile[] = [
  {
    name: 'PLAN_ETAGE_R+2.dwg',
    size: '4,2 Mo',
    version: 'AC1032 (DWG 2018)',
    layers: 12,
    blocks: 18,
    entities: INITIAL_ENTITIES.map(e => ({ ...e })),
  },
  {
    name: 'PLAN_ETAGE_R+3.dwg',
    size: '3,8 Mo',
    version: 'AC1032 (DWG 2018)',
    layers: 10,
    blocks: 14,
    entities: INITIAL_ENTITIES
      .filter(e => e.layer !== 'DEFPOINTS')
      .map(e => ({ ...e, x: e.x + 15 })),
  },
  {
    name: 'COUPE_TECH_A-A.dwg',
    size: '2,1 Mo',
    version: 'AC1027 (DWG 2013)',
    layers: 8,
    blocks: 7,
    entities: [
      ...INITIAL_ENTITIES.slice(0, 6).map(e => ({ ...e })),
      { handle: '9F10', type: 'TEXT', layer: 'ANNOTATIONS', text: '', x: 180, y: 210, z: 0, length: 0, area: 0, rot: 0, hText: 10, color: '#e2e8f0', lt: 'Continuous' },
      { handle: '9F11', type: 'LWPOLYLINE', layer: '0', x: 240, y: 200, z: 0, length: 320, area: 0, rot: 0, color: '#e2e8f0', lt: 'Continuous' },
    ],
  },
  {
    name: 'FAUX_PLAFOND_CFO.dwg',
    size: '1,4 Mo',
    version: 'AC1032 (DWG 2018)',
    layers: 6,
    blocks: 5,
    entities: INITIAL_ENTITIES
      .filter(e => e.layer === 'ELECTRICITE' || e.layer === 'STRUCTURE')
      .map(e => ({ ...e, mark: e.mark || 'PT-FP' })),
  },
];

export function evaluateDemoBatchFile(
  file: DemoBatchFile,
  job: BatchJobConfig,
  qaProfile: QaProfile,
  compiledWorkflow: CompiledBatchWorkflow,
  simulation: boolean,
  businessRules: BusinessRule[] = [],
): BatchResultRow {
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
  let working = file.entities.map(e => ({ ...e }));
  let modified = 0;
  let matched = working.length;
  const runSteps = job.mode === 'workflow_and_qa' || job.mode === 'workflow_only';

  if (runSteps && compiledWorkflow.steps.length > 0) {
    for (const st of compiledWorkflow.steps) {
      if (st.op === 'select') {
        const layer = typeof st.params.layer === 'string' ? st.params.layer : '';
        const etype = typeof st.params.etype === 'string' ? st.params.etype : '';
        const pfx = typeof st.params.blockPrefix === 'string' ? st.params.blockPrefix : '';
        working = working.filter(e =>
          (!layer || e.layer.toUpperCase() === layer.toUpperCase())
          && (!etype || e.type.toUpperCase() === etype.toUpperCase())
          && (!pfx || (e.block || '').startsWith(pfx)),
        );
        matched = working.length;
      } else if (st.op === 'filter_exclude') {
        const ex = String(st.params.excludeLayers || '').split(/[,;]/).map(s => s.trim().toUpperCase()).filter(Boolean);
        if (ex.length) working = working.filter(e => !ex.includes(e.layer.toUpperCase()));
        matched = working.length;
      } else if (st.op === 'modify') {
        modified += working.length;
      }
    }
  }

  let issues: QaIssue[] = [];
  let score = 100;
  let fixedCount = 0;
  if (job.mode === 'workflow_and_qa' || job.mode === 'qa_only') {
    const auditBefore = evaluateLocalQaWithProfile(file.entities, qaProfile, new Set(), businessRules);
    if (job.autoFix && !simulation) {
      const fixedHandles = new Set(
        auditBefore.issues
          .filter(i => i.rule === 'QA-01' || i.rule === 'QA-02')
          .map(i => i.handle + i.rule),
      );
      fixedCount = fixedHandles.size;
      const postAudit = evaluateLocalQaWithProfile(file.entities, qaProfile, fixedHandles, businessRules);
      issues = postAudit.issues.filter(i => !fixedHandles.has(i.handle + i.rule));
      score = postAudit.score;
    } else {
      issues = auditBefore.issues;
      score = auditBefore.score;
    }
  }

  const elapsed = Math.max(2, Math.round(((typeof performance !== 'undefined' ? performance.now() : 0) - t0) + 12));
  const stepMsg = runSteps
    ? (compiledWorkflow.steps.length ? `${compiledWorkflow.steps.length} étape(s) · ${matched} ent. ciblée(s)` : 'Aucune étape workflow')
    : 'Audit QA seul';

  return {
    Fichier: file.name,
    Chemin: `${job.folder.replace(/[\\/]+$/, '')}\\${file.name}`,
    Statut: simulation ? 'Analysé (Démo Dry-Run)' : (fixedCount + modified > 0 ? 'Modifié (Démo)' : 'Conforme (Démo)'),
    Entités: file.entities.length,
    Version: file.version,
    Calques: file.layers,
    Blocs: file.blocks,
    Score: score,
    Anomalies: issues.length,
    Corrigées: fixedCount,
    Modifiées: modified,
    Sélectionnées: matched,
    Sauvegardé: !simulation && (fixedCount + modified > 0) && job.outputFolder.trim()
      ? `${job.outputFolder.trim()}\\${file.name}`
      : '—',
    DuréeMs: elapsed,
    RésuméWorkflow: stepMsg,
    Issues: issues.map(i => ({
      rule: i.rule,
      handle: i.handle,
      severity: i.severity,
      msg: i.msg,
      expected: i.expected,
      actual: i.actual,
      fix: i.fix,
      ...(i.source ? { source: i.source } : {}),
      ...(i.ruleName ? { ruleName: i.ruleName } : {}),
    })),
  };
}

export function buildBatchExportSheets(
  rows: BatchResultRow[],
  meta: { folder: string; profileName: string; workflowName: string; businessRules?: BusinessRule[] },
): XlsxSheetPayload[] {
  const avgScore = rows.length
    ? Math.round(rows.reduce((s, r) => s + Number(r.Score ?? 100), 0) / rows.length)
    : 100;
  const totalIssues = rows.reduce((s, r) => s + Number(r.Anomalies ?? 0), 0);
  const totalFixed = rows.reduce((s, r) => s + Number(r.Corrigées ?? 0), 0);
  const totalModified = rows.reduce((s, r) => s + Number(r.Modifiées ?? 0), 0);
  const narrative = buildBatchNarrative(rows, meta);

  const summarySheet: XlsxSheetPayload = {
    name: 'Synthèse Batch',
    rows: [
      { Paramètre: 'Dossier analysé', Valeur: meta.folder },
      { Paramètre: 'Workflow compilé', Valeur: meta.workflowName },
      { Paramètre: 'Profil QA/QC', Valeur: meta.profileName },
      { Paramètre: 'Date du rapport', Valeur: narrative.generatedAt },
      { Paramètre: 'Fichiers DWG traités', Valeur: rows.length },
      { Paramètre: 'Fichiers conformes', Valeur: narrative.counts.fichiersConformes },
      { Paramètre: 'Fichiers avec anomalies', Valeur: narrative.counts.fichiersAvecAnomalies },
      { Paramètre: 'Score moyen conformité', Valeur: `${avgScore}/100` },
      { Paramètre: 'Niveau de risque', Valeur: narrative.riskLabel },
      { Paramètre: 'Total anomalies détectées', Valeur: totalIssues },
      { Paramètre: 'Anomalies auto-corrigées', Valeur: totalFixed },
      { Paramètre: 'Entités modifiées (workflow)', Valeur: totalModified },
      { Paramètre: 'Résumé narratif', Valeur: narrative.narrative },
      { Paramètre: 'Conclusion', Valeur: narrative.conclusion },
    ],
  };

  const filesSheet: XlsxSheetPayload = {
    name: 'Détail par DWG',
    rows: rows.map(r => ({
      Fichier: r.Fichier,
      Statut: r.Statut,
      Entités: r.Entités,
      Score: r.Score ?? 100,
      Anomalies: r.Anomalies ?? 0,
      Corrigées: r.Corrigées ?? 0,
      Modifiées: r.Modifiées ?? 0,
      Version: r.Version || '—',
      Workflow: r.RésuméWorkflow || '—',
      Sauvegarde: r.Sauvegardé || '—',
    })),
  };

  const issueRows: Record<string, string | number>[] = [];
  for (const r of rows) {
    for (const iss of r.Issues || []) {
      issueRows.push({
        Fichier: r.Fichier,
        Règle: iss.rule,
        'Nom règle': iss.ruleName || (iss.source === 'business' ? 'Règle métier' : 'Profil QA'),
        Source: iss.source === 'business' ? 'Règle métier' : 'Profil QA',
        Handle: iss.handle,
        Sévérité: iss.severity,
        Description: iss.msg,
        Attendu: iss.expected || '—',
        'Réel': iss.actual || '—',
        Correction: iss.fix || '—',
      });
    }
  }
  const issuesSheet: XlsxSheetPayload = {
    name: 'Anomalies QA Multi-DWG',
    rows: issueRows.length ? issueRows : [{ Fichier: '—', Règle: '—', Handle: '—', Sévérité: 'Info', Description: 'Aucune anomalie détectée sur le lot.' }],
  };

  const rules = meta.businessRules ?? [];
  const rulesSheet: XlsxSheetPayload = {
    name: 'Règles métier',
    rows: rules.length
      ? rules.map(rule => ({
        Code: rule.code,
        Règle: rule.sentence,
        Interprétation: describeBusinessRule(rule),
        Sévérité: rule.severity,
        Active: rule.enabled ? 'Oui' : 'Non',
        Paramètres: describeBusinessRuleParams(rule),
      }))
      : [{ Code: '—', Règle: 'Aucune règle métier définie', Interprétation: '—', Sévérité: '—', Active: 'Non', Paramètres: '—' }],
  };

  return [summarySheet, filesSheet, issuesSheet, ...buildBatchNarrativeSheets(rows, meta, narrative), rulesSheet];
}
