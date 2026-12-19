export type WorkflowVarType = 'String' | 'Float' | 'Boolean' | 'FilePath';

export interface WorkflowVariable {
  id: string;
  name: string;
  type: WorkflowVarType;
  value: string;
  description?: string;
}

const STORAGE_KEY = 'kjl_workflow_vars_v1';

export const DEFAULT_WORKFLOW_VARIABLES: WorkflowVariable[] = [
  {
    id: 'var_seuil_pt',
    name: 'seuil_pt',
    type: 'String',
    value: 'PT-*',
    description: 'Préfixe ou motif joker des blocs PT',
  },
  {
    id: 'var_dossier_plans',
    name: 'dossier_plans',
    type: 'FilePath',
    value: 'C:\\KJL\\Plans\\R+2',
    description: 'Dossier racine des fichiers DWG du projet',
  },
  {
    id: 'var_mode_batch',
    name: 'mode_batch',
    type: 'Boolean',
    value: 'true',
    description: 'Active le traitement groupé sur dossier',
  },
];

const VAR_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const PLACEHOLDER_RE = /\$\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}|\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

export function validateVariableName(
  name: string,
  existing: WorkflowVariable[],
  excludeId?: string,
): string | null {
  const clean = name.trim();
  if (!clean) return 'Le nom est requis.';
  if (!VAR_NAME_RE.test(clean)) return 'Lettres, chiffres et _ uniquement (ne commence pas par un chiffre).';
  const conflict = existing.find(v => v.id !== excludeId && v.name.toLowerCase() === clean.toLowerCase());
  if (conflict) return `La variable « ${conflict.name} » existe déjà.`;
  return null;
}

export function loadWorkflowVariables(): WorkflowVariable[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_WORKFLOW_VARIABLES.map(v => ({ ...v }));
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_WORKFLOW_VARIABLES.map(v => ({ ...v }));
    return parsed
      .filter((x): x is WorkflowVariable => (
        Boolean(x && typeof x === 'object' && typeof x.name === 'string' && VAR_NAME_RE.test(x.name))
      ))
      .map((x, idx) => ({
        id: typeof x.id === 'string' && x.id ? x.id : `var_${idx}_${x.name}`,
        name: x.name,
        type: x.type === 'Float' || x.type === 'Boolean' || x.type === 'FilePath' ? x.type : 'String',
        value: String(x.value ?? ''),
        description: typeof x.description === 'string' ? x.description : undefined,
      }));
  } catch {
    return DEFAULT_WORKFLOW_VARIABLES.map(v => ({ ...v }));
  }
}

export function saveWorkflowVariables(vars: WorkflowVariable[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(vars));
  } catch {
    // ignore storage errors
  }
}

export function extractReferencedVarNames(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  const found = new Set<string>();
  const re = new RegExp(PLACEHOLDER_RE.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(value)) !== null) {
    const name = m[1] || m[2];
    if (name) found.add(name);
  }
  return Array.from(found);
}

export function resolveTemplateString(
  input: string,
  vars: WorkflowVariable[],
): { resolved: string; used: string[]; missing: string[] } {
  const byName = new Map(vars.map(v => [v.name.toLowerCase(), v]));
  const used = new Set<string>();
  const missing = new Set<string>();
  const resolved = input.replace(PLACEHOLDER_RE, (full, g1?: string, g2?: string) => {
    const rawName = (g1 || g2 || '').trim();
    const hit = byName.get(rawName.toLowerCase());
    if (!hit) {
      missing.add(rawName);
      return full;
    }
    used.add(hit.name);
    return hit.value;
  });
  return {
    resolved,
    used: Array.from(used),
    missing: Array.from(missing),
  };
}

export function coerceVarValue(v: WorkflowVariable): string | number | boolean {
  if (v.type === 'Float') {
    const n = Number(v.value);
    return Number.isFinite(n) ? n : v.value;
  }
  if (v.type === 'Boolean') {
    const low = v.value.trim().toLowerCase();
    if (low === 'true' || low === '1' || low === 'oui') return true;
    if (low === 'false' || low === '0' || low === 'non') return false;
  }
  return v.value;
}

export function resolveNodeParams(
  params: Record<string, string | number | boolean>,
  vars: WorkflowVariable[],
): { params: Record<string, string | number | boolean>; used: string[]; missing: string[] } {
  if (!vars.length) return { params, used: [], missing: [] };
  const byName = new Map(vars.map(v => [v.name.toLowerCase(), v]));
  const next: Record<string, string | number | boolean> = { ...params };
  const used = new Set<string>();
  const missing = new Set<string>();

  for (const [key, val] of Object.entries(params)) {
    if (typeof val !== 'string' || (!val.includes('${') && !val.includes('{{'))) continue;
    const single = val.trim().match(/^(?:\$\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}|\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\})$/);
    if (single) {
      const ref = (single[1] || single[2] || '').trim();
      const hit = byName.get(ref.toLowerCase());
      if (hit) {
        used.add(hit.name);
        next[key] = coerceVarValue(hit);
        continue;
      }
      missing.add(ref);
      continue;
    }
    const r = resolveTemplateString(val, vars);
    next[key] = r.resolved;
    r.used.forEach(u => used.add(u));
    r.missing.forEach(m => missing.add(m));
  }

  return { params: next, used: Array.from(used), missing: Array.from(missing) };
}

export function countVariableUsages(
  nodes: { params: Record<string, string | number | boolean> }[],
  vars: WorkflowVariable[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const v of vars) counts[v.name.toLowerCase()] = 0;
  for (const n of nodes) {
    const seen = new Set<string>();
    for (const val of Object.values(n.params || {})) {
      for (const ref of extractReferencedVarNames(val)) {
        seen.add(ref.toLowerCase());
      }
    }
    for (const ref of seen) {
      if (ref in counts) counts[ref] += 1;
    }
  }
  return counts;
}
