/**
 * Mémoire locale de l'assistant NLP (localStorage) : règles apprises, retours utilisateur (👍 / 👎) et historique.
 * Aucune donnée ne quitte le navigateur. Les structures chargées sont validées et assainies avant usage.
 */
import {
  BLOCKED_ACAD_COMMANDS,
  detectRuleCollisions,
  validateAndCompileAction,
  validateSteps,
  validateTriggerText,
  type LearnedActionKind,
  type LearnedRule,
  type NlpStep,
  type RuleCollisionWarning,
} from './nlpEngine';

const KEY = 'kjl-nlp-memory-v1';
const MAX_RULES = 50;
const MAX_FEEDBACK = 200;
const MAX_HISTORY = 12;

export interface NlpFeedback {
  id: string;
  utterance: string;
  rating: 'positive' | 'negative';
  intentName: string;
  engine: string;
  createdAt: string;
}
export interface NlpMemory { rules: LearnedRule[]; feedback: NlpFeedback[]; history: string[] }

export const emptyMemory = (): NlpMemory => ({ rules: [], feedback: [], history: [] });
const uid = () => Math.random().toString(36).slice(2, 10);

function hasUnsafeCommandStep(steps: readonly NlpStep[]): boolean {
  for (const s of steps) {
    if (s.defId !== 'cs.bridgeCommand') continue;
    const rawCmd = String(s.params?.['in:command'] ?? '').trim();
    if (!rawCmd || /[\r\n();"'<>`$|&\\]/.test(rawCmd)) return true;
    const head = rawCmd.split(/\s+/)[0].replace(/^[_.-]+/, '').toUpperCase();
    if (BLOCKED_ACAD_COMMANDS.has(head)) return true;
  }
  return false;
}

function isRule(v: unknown): v is LearnedRule {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.pattern !== 'string' || typeof r.name !== 'string' || !Array.isArray(r.steps)) {
    return false;
  }
  if (!validateTriggerText(r.pattern).ok) return false;
  const steps = r.steps as NlpStep[];
  if (!steps.length || validateSteps(steps).length > 0 || hasUnsafeCommandStep(steps)) return false;
  return true;
}

function normalizeRule(r: LearnedRule): LearnedRule {
  return {
    ...r,
    enabled: r.enabled !== false,
    priority: typeof r.priority === 'number' && Number.isFinite(r.priority) ? r.priority : 100,
    hits: typeof r.hits === 'number' && Number.isFinite(r.hits) ? r.hits : 0,
    createdAt: typeof r.createdAt === 'string' && r.createdAt ? r.createdAt : new Date().toISOString(),
  };
}

function isFeedback(v: unknown): v is NlpFeedback {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return typeof r.id === 'string' && typeof r.utterance === 'string' && (r.rating === 'positive' || r.rating === 'negative');
}

export function loadMemory(storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null): NlpMemory {
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return emptyMemory();
    const p = JSON.parse(raw) as Partial<NlpMemory>;
    return {
      rules: Array.isArray(p.rules) ? p.rules.filter(isRule).map(normalizeRule).slice(0, MAX_RULES) : [],
      feedback: Array.isArray(p.feedback) ? p.feedback.filter(isFeedback).slice(0, MAX_FEEDBACK) : [],
      history: Array.isArray(p.history) ? p.history.filter((h): h is string => typeof h === 'string').slice(0, MAX_HISTORY) : [],
    };
  } catch { return emptyMemory(); }
}

export function saveMemory(m: NlpMemory, storage: Pick<Storage, 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null): void {
  try { storage?.setItem(KEY, JSON.stringify(m)); } catch { /* quota */ }
}

export function addRule(m: NlpMemory, pattern: string, name: string, steps: NlpStep[], meta?: {
  priority?: number;
  enabled?: boolean;
  actionInput?: string;
  actionKind?: LearnedActionKind;
}): NlpMemory {
  const trig = validateTriggerText(pattern);
  if (!trig.ok || !steps.length || validateSteps(steps).length > 0 || hasUnsafeCommandStep(steps)) return m;
  const now = new Date().toISOString();
  const rule: LearnedRule = {
    id: 'rule_' + uid(),
    name: name.trim() || trig.sanitized,
    pattern: trig.sanitized,
    steps: JSON.parse(JSON.stringify(steps)) as NlpStep[],
    createdAt: now,
    updatedAt: now,
    hits: 0,
    enabled: meta?.enabled !== false,
    priority: typeof meta?.priority === 'number' && Number.isFinite(meta.priority) ? meta.priority : 100,
    ...(meta?.actionInput ? { actionInput: meta.actionInput } : {}),
    ...(meta?.actionKind ? { actionKind: meta.actionKind } : {}),
  };
  const rules = [rule, ...m.rules.filter(r => r.pattern.toLowerCase() !== trig.sanitized.toLowerCase())].slice(0, MAX_RULES);
  return { ...m, rules };
}

export interface MappingRuleResult {
  memory: NlpMemory;
  ok: boolean;
  rule?: LearnedRule;
  error?: string;
  collisions: RuleCollisionWarning[];
}

export function addMappingRule(
  m: NlpMemory,
  input: {
    pattern: string;
    actionInput: string;
    name?: string;
    priority?: number;
    enabled?: boolean;
    insertSafetyPause?: boolean;
  },
): MappingRuleResult {
  const trig = validateTriggerText(input.pattern);
  if (!trig.ok) {
    return { memory: m, ok: false, error: trig.error, collisions: [] };
  }
  const compiled = validateAndCompileAction(input.actionInput, trig.sanitized, {
    insertSafetyPause: input.insertSafetyPause,
  });
  if (!compiled.ok) {
    return { memory: m, ok: false, error: compiled.error, collisions: [] };
  }
  const collisions = detectRuleCollisions(trig.sanitized, m.rules);
  const next = addRule(m, trig.sanitized, input.name || compiled.label, compiled.steps, {
    priority: input.priority ?? 100,
    enabled: input.enabled !== false,
    actionInput: compiled.normalizedAction,
    actionKind: compiled.actionKind,
  });
  return { memory: next, ok: true, rule: next.rules[0], collisions };
}

export function updateMappingRule(
  m: NlpMemory,
  id: string,
  patch: {
    pattern?: string;
    actionInput?: string;
    name?: string;
    priority?: number;
    enabled?: boolean;
    insertSafetyPause?: boolean;
  },
): MappingRuleResult {
  const existing = m.rules.find(r => r.id === id);
  if (!existing) return { memory: m, ok: false, error: 'Règle introuvable.', collisions: [] };

  const nextPattern = patch.pattern !== undefined ? patch.pattern : existing.pattern;
  const trig = validateTriggerText(nextPattern);
  if (!trig.ok) return { memory: m, ok: false, error: trig.error, collisions: [] };

  let nextSteps = existing.steps;
  let nextActionInput = existing.actionInput;
  let nextActionKind = existing.actionKind;
  let nextName = patch.name !== undefined ? patch.name.trim() : existing.name;

  if (patch.actionInput !== undefined) {
    const compiled = validateAndCompileAction(patch.actionInput, trig.sanitized, {
      insertSafetyPause: patch.insertSafetyPause,
    });
    if (!compiled.ok) return { memory: m, ok: false, error: compiled.error, collisions: [] };
    nextSteps = compiled.steps;
    nextActionInput = compiled.normalizedAction;
    nextActionKind = compiled.actionKind;
    if (patch.name === undefined) nextName = compiled.label;
  }

  const collisions = detectRuleCollisions(trig.sanitized, m.rules, id);
  const updated: LearnedRule = {
    ...existing,
    pattern: trig.sanitized,
    name: nextName || trig.sanitized,
    steps: JSON.parse(JSON.stringify(nextSteps)) as NlpStep[],
    enabled: patch.enabled !== undefined ? patch.enabled : existing.enabled !== false,
    priority: patch.priority !== undefined && Number.isFinite(patch.priority) ? patch.priority : (existing.priority ?? 100),
    actionInput: nextActionInput,
    actionKind: nextActionKind,
    updatedAt: new Date().toISOString(),
  };

  return {
    memory: {
      ...m,
      rules: m.rules.map(r => (r.id === id ? updated : r)),
    },
    ok: true,
    rule: updated,
    collisions,
  };
}

export function toggleRuleEnabled(m: NlpMemory, id: string): NlpMemory {
  return {
    ...m,
    rules: m.rules.map(r => (r.id === id ? { ...r, enabled: r.enabled === false, updatedAt: new Date().toISOString() } : r)),
  };
}

export function recordRuleHit(m: NlpMemory, pattern: string): NlpMemory {
  const target = pattern.trim().toLowerCase();
  return {
    ...m,
    rules: m.rules.map(r => (r.pattern.toLowerCase() === target ? { ...r, hits: (r.hits || 0) + 1 } : r)),
  };
}

export const removeRule = (m: NlpMemory, id: string): NlpMemory => ({ ...m, rules: m.rules.filter(r => r.id !== id) });

export function addFeedback(m: NlpMemory, fb: Omit<NlpFeedback, 'id' | 'createdAt'>): NlpMemory {
  const entry: NlpFeedback = { ...fb, id: 'fb_' + uid(), createdAt: new Date().toISOString() };
  return { ...m, feedback: [entry, ...m.feedback].slice(0, MAX_FEEDBACK) };
}
export function pushHistory(m: NlpMemory, utterance: string): NlpMemory {
  const u = utterance.trim();
  if (!u) return m;
  return { ...m, history: [u, ...m.history.filter(h => h !== u)].slice(0, MAX_HISTORY) };
}

