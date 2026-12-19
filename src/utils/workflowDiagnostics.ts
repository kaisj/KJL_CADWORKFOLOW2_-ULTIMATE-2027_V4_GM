import { nodeDef } from '../catalog';
import { topoSort, type WEdge, type WNode } from '../engine';
import { extractReferencedVarNames, type WorkflowVariable } from './workflowVariables';
import type { SubWorkflowDef } from './subWorkflows';

export type IssueSeverity = 'error' | 'warning' | 'info';
export type IssueSource = 'runtime' | 'static' | 'variable' | 'subworkflow';

export interface WorkflowIssue {
  id: string;
  severity: IssueSeverity;
  source: IssueSource;
  nodeId: string | null;
  nodeName: string;
  nodeCode: string;
  message: string;
  hint?: string;
}

/**
 * Calcule l'ensemble des anomalies réelles du graphe (runtime, cycles DAG,
 * variables manquantes, sous-workflows introuvables et ports requis non connectés).
 */
export function computeWorkflowIssues(
  nodes: WNode[],
  edges: WEdge[],
  variables: WorkflowVariable[] = [],
  subWorkflows: SubWorkflowDef[] = [],
): WorkflowIssue[] {
  const issues: WorkflowIssue[] = [];
  const varNames = new Set(variables.map(v => v.name.toLowerCase()));
  const swIds = new Set(subWorkflows.map(s => s.id));
  const incomingByNode = new Map<string, Set<string>>();

  for (const e of edges) {
    if (!incomingByNode.has(e.to)) incomingByNode.set(e.to, new Set());
    incomingByNode.get(e.to)!.add(e.toPort);
  }

  // 1. Cycle detection (graph-level error)
  if (nodes.length > 0 && topoSort(nodes, edges) === null) {
    issues.push({
      id: 'dag_cycle',
      severity: 'error',
      source: 'static',
      nodeId: nodes[0]?.id ?? null,
      nodeName: 'Graphe global',
      nodeCode: 'DAG.Cycle',
      message: 'Cycle détecté dans les connexions du workflow : impossible de déterminer un ordre d’exécution.',
      hint: 'Supprimez un lien bouclant un nœud aval vers un nœud amont.',
    });
  }

  for (const n of nodes) {
    const def = nodeDef(n.defId);
    const inPorts = incomingByNode.get(n.id) || new Set<string>();

    // 2. Runtime errors & warnings
    if (n.state === 'error') {
      issues.push({
        id: `rt_err_${n.id}`,
        severity: 'error',
        source: 'runtime',
        nodeId: n.id,
        nodeName: def.name,
        nodeCode: def.code,
        message: n.error || 'Échec d’exécution sur ce nœud.',
        hint: 'Cliquez sur « Aller au nœud » pour inspecter ses paramètres ou relancez-le.',
      });
    } else if (n.state === 'warning') {
      issues.push({
        id: `rt_warn_${n.id}`,
        severity: 'warning',
        source: 'runtime',
        nodeId: n.id,
        nodeName: def.name,
        nodeCode: def.code,
        message: n.error || 'Exécuté avec avertissement.',
        hint: 'Vérifiez le détail des briques ou les sorties du nœud.',
      });
    }

    // 3. Per-brick trace warnings/errors (when node itself isn't already flagged with same trace)
    for (const tr of n.brickTraces || []) {
      if (tr.status === 'error') {
        issues.push({
          id: `brk_err_${n.id}_${tr.id}`,
          severity: 'error',
          source: 'runtime',
          nodeId: n.id,
          nodeName: `${def.name} · ${tr.name}`,
          nodeCode: tr.key,
          message: tr.summary || 'Erreur dans une brique interne.',
        });
      } else if (tr.status === 'warn') {
        issues.push({
          id: `brk_warn_${n.id}_${tr.id}`,
          severity: 'warning',
          source: 'runtime',
          nodeId: n.id,
          nodeName: `${def.name} · ${tr.name}`,
          nodeCode: tr.key,
          message: tr.summary || 'Avertissement dans une brique interne.',
        });
      }
    }

    // 4. Undefined variable references (${foo} / {{foo}})
    const missingVars = new Set<string>();
    for (const val of Object.values(n.params || {})) {
      for (const ref of extractReferencedVarNames(val)) {
        if (!varNames.has(ref.toLowerCase())) missingVars.add(ref);
      }
    }
    for (const ref of missingVars) {
      issues.push({
        id: `var_missing_${n.id}_${ref}`,
        severity: 'warning',
        source: 'variable',
        nodeId: n.id,
        nodeName: def.name,
        nodeCode: def.code,
        message: `Variable globale introuvable : \${${ref}}`,
        hint: 'Créez cette variable dans l’inspecteur « Variables du workflow » ou corrigez le nom.',
      });
    }

    // 5. Missing sub-workflow definition
    if (n.defId === 'core.subworkflow') {
      const swId = String(n.params?.subworkflowId ?? '');
      if (!swId || !swIds.has(swId)) {
        issues.push({
          id: `sw_missing_${n.id}`,
          severity: 'error',
          source: 'subworkflow',
          nodeId: n.id,
          nodeName: def.name,
          nodeCode: def.code,
          message: swId
            ? `Sous-workflow référencé introuvable (${swId}).`
            : 'Aucun sous-workflow associé à ce nœud.',
          hint: 'Sélectionnez un sous-workflow existant dans les paramètres ou supprimez ce nœud.',
        });
      }
    }

    // 6. Disconnected required inputs (ports with no default value)
    for (const p of def.ins) {
      const hasDefault = p.def !== undefined && p.def !== '';
      const hasParam = n.params?.[p.name] !== undefined && n.params?.[p.name] !== '';
      if (!hasDefault && !hasParam && !inPorts.has(p.name) && p.type === 'CadDocument') {
        issues.push({
          id: `in_unwired_${n.id}_${p.name}`,
          severity: 'info',
          source: 'static',
          nodeId: n.id,
          nodeName: def.name,
          nodeCode: def.code,
          message: `Entrée « ${p.name} » (${p.type}) non reliée — utilisera le DWG actif par défaut.`,
        });
      }
    }
  }

  const order: Record<IssueSeverity, number> = { error: 0, warning: 1, info: 2 };
  return issues.sort((a, b) => order[a.severity] - order[b.severity]);
}
