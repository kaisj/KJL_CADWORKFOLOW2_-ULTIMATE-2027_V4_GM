export interface TemplateDescriptor {
  id: string;
  label: string;
  group?: string;
  desc: string;
  accent: string;
}

export interface TemplateCandidate extends TemplateDescriptor {
  templateName: string;
  signature: string;
}

export interface WorkflowGraphNode {
  id: string;
  defId: string;
  x?: number;
  y?: number;
}

export interface WorkflowGraphEdge {
  from: string;
  fromPort?: string;
  to: string;
  toPort?: string;
}

export interface WorkflowSnapshot {
  name?: string;
  nodes: WorkflowGraphNode[];
  edges: WorkflowGraphEdge[];
}

export interface TemplateContext {
  kind: 'template' | 'adapted' | 'deduced' | 'custom';
  templateId: string | null;
  label: string;
  desc: string;
  accent: string;
  badge: string;
  note: string;
  nodeCount: number;
  edgeCount: number;
  steps: string[];
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function computeGraphSignature(
  nodes: WorkflowSnapshot['nodes'],
  edges: WorkflowSnapshot['edges'],
): string {
  const defById = new Map(nodes.map(n => [n.id, n.defId]));
  const nodePart = nodes.map(n => n.defId).sort().join(',');
  const edgePart = edges
    .map(e => {
      const from = defById.get(e.from);
      const to = defById.get(e.to);
      if (!from || !to) return '';
      return `${from}.${e.fromPort || '?'}>${to}.${e.toPort || '?'}`;
    })
    .filter(Boolean)
    .sort()
    .join(',');
  return `N[${nodePart}]#E[${edgePart}]`;
}

export function buildTemplateCandidate(
  descriptor: TemplateDescriptor,
  templateName: string,
  nodes: WorkflowSnapshot['nodes'],
  edges: WorkflowSnapshot['edges'],
): TemplateCandidate {
  return {
    ...descriptor,
    templateName,
    signature: computeGraphSignature(nodes, edges),
  };
}

const STEP_EXCLUDE = new Set(['doc.active', 'core.watch']);

function deduceSteps(nodes: WorkflowGraphNode[], defName: (defId: string) => string): string[] {
  const ordered = [...nodes].sort((a, b) => (a.x ?? 0) - (b.x ?? 0) || (a.y ?? 0) - (b.y ?? 0));
  const names: string[] = [];
  for (const node of ordered) {
    if (STEP_EXCLUDE.has(node.defId)) continue;
    const name = (defName(node.defId) || node.defId).trim();
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

export function detectTemplateContext(
  workflow: WorkflowSnapshot,
  candidates: TemplateCandidate[],
  defName: (defId: string) => string,
): TemplateContext {
  const nodeCount = workflow.nodes.length;
  const edgeCount = workflow.edges.length;
  const steps = deduceSteps(workflow.nodes, defName);
  const name = (workflow.name || '').trim();
  const normName = normalizeText(name);
  const signature = computeGraphSignature(workflow.nodes, workflow.edges);

  const byName = normName
    ? candidates.find(c => normalizeText(c.templateName) === normName || normalizeText(c.label) === normName)
    : undefined;

  if (byName) {
    const exact = byName.signature === signature;
    return {
      kind: exact ? 'template' : 'adapted',
      templateId: byName.id,
      label: byName.label,
      desc: byName.desc,
      accent: byName.accent,
      badge: exact ? 'Template actif' : 'Template adapté',
      note: exact
        ? 'Fonction du template chargé — graphe conforme au modèle.'
        : 'Template d’origine — le graphe a été modifié sur le canvas.',
      nodeCount,
      edgeCount,
      steps,
    };
  }

  const byGraph = nodeCount > 0 ? candidates.find(c => c.signature === signature) : undefined;
  if (byGraph) {
    return {
      kind: 'deduced',
      templateId: byGraph.id,
      label: byGraph.label,
      desc: byGraph.desc,
      accent: byGraph.accent,
      badge: 'Template reconnu',
      note: 'Reconnu automatiquement d’après les nœuds et connexions du canvas.',
      nodeCount,
      edgeCount,
      steps,
    };
  }

  const shown = steps.slice(0, 5);
  const more = steps.length - shown.length;
  const chain = shown.length
    ? `Enchaînement déduit : ${shown.join(' → ')}${more > 0 ? ` → +${more} étape${more > 1 ? 's' : ''}` : ''}.`
    : 'Aucune étape métier détectée — ajoutez des nœuds ou chargez un template.';

  return {
    kind: 'custom',
    templateId: null,
    label: name || 'Workflow personnalisé',
    desc: chain,
    accent: '#38bdf8',
    badge: 'Fonction déduite',
    note: 'Aucun template correspondant : fonction déduite des nœuds présents sur le canvas.',
    nodeCount,
    edgeCount,
    steps,
  };
}
