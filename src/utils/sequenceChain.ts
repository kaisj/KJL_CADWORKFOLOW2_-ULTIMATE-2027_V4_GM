import type { BrickTrace, NodeBrick } from '../bricks';
import { applyBricksToEntities } from '../bricks';
import type { LiveBlockRow } from '../bridge/bridgeClient';
import type { CadEnt, LayerRow } from '../catalog';
import { hasWildcard, matchesAnyCadPattern, splitPatterns } from './cadPattern';

export type SequenceTargetKind = 'layer' | 'block' | 'etype' | 'mark';

export type SequenceActionOp =
  | 'select'
  | 'count'
  | 'changeLayer'
  | 'move'
  | 'flatten'
  | 'overkill'
  | 'renumber'
  | 'audit'
  | 'guard';

export interface SequenceActionStep {
  id: string;
  enabled: boolean;
  label: string;
  op: SequenceActionOp;
  targetKind: SequenceTargetKind;
  targetPattern: string;
  /** Paramètres optionnels selon l'action */
  destLayer?: string;
  dx?: number;
  dy?: number;
  targetZ?: number;
  tolerance?: number;
  prefix?: string;
  start?: number;
  minCount?: number;
  maxCount?: number;
}

export interface SequenceRunRow {
  '#': number;
  Étape: string;
  Élément: string;
  Action: string;
  Entrée: number;
  Sortie: number;
  Statut: string;
  ms: number;
  Détail: string;
}

export interface SequenceRunResult {
  entities: CadEnt[];
  rows: SequenceRunRow[];
  traces: BrickTrace[];
  ok: boolean;
  rolledBack: boolean;
  hasWarning: boolean;
  failedStep?: string;
  failedItem?: string;
  error?: string;
}

export interface SequencePreset {
  id: string;
  name: string;
  desc: string;
  steps: Omit<SequenceActionStep, 'id'>[];
}

export const SEQUENCE_OP_META: Record<SequenceActionOp, { label: string; short: string; color: string; desc: string }> = {
  select: { label: 'Filtrer / Sélectionner', short: 'SEL', color: '#22d3ee', desc: 'Isole les entités ciblées pour les actions suivantes ou vérifie leur présence.' },
  count: { label: 'Compter', short: 'CNT', color: '#f472b6', desc: 'Compte les entités correspondant à chaque élément de la liste.' },
  changeLayer: { label: 'Changer de calque', short: 'CALQ', color: '#a3e635', desc: 'Déplace les entités ciblées vers le calque de destination.' },
  move: { label: 'Déplacer (ΔX, ΔY)', short: 'MOVE', color: '#fbbf24', desc: 'Translate les entités ciblées.' },
  flatten: { label: 'Aplatir 2D (Z)', short: 'FLAT', color: '#fb923c', desc: 'Projette les entités ciblées à l’élévation Z cible.' },
  overkill: { label: 'Dédupliquer (OVERKILL)', short: 'DEDUP', color: '#c084fc', desc: 'Supprime les doublons géométriques dans la tolérance.' },
  renumber: { label: 'Renuméroter MARK', short: 'NUM', color: '#fde047', desc: 'Attribue un repère séquentiel MARK (préfixe + numéro).' },
  audit: { label: 'Auditer QA/QC', short: 'QA', color: '#fb7185', desc: 'Contrôle rapide (DEFPOINTS, Z≠0, texte vide, MARK manquant).' },
  guard: { label: 'Garde (min/max)', short: 'GRD', color: '#34d399', desc: 'Déclenche un ROLLBACK global atomique si le nombre est hors bornes.' },
};

export const SEQUENCE_PRESETS: SequencePreset[] = [
  {
    id: 'std-cleanup',
    name: 'Nettoyage & Standardisation',
    desc: 'Repli DEFPOINTS → STRUCTURE, aplatir Z=0, OVERKILL et contrôle final PT-*.',
    steps: [
      { enabled: true, label: 'Replier DEFPOINTS', op: 'changeLayer', targetKind: 'layer', targetPattern: 'DEFPOINTS', destLayer: 'STRUCTURE' },
      { enabled: true, label: 'Aplatir calques *STRUCT*', op: 'flatten', targetKind: 'layer', targetPattern: '*STRUCT*', targetZ: 0 },
      { enabled: true, label: 'Dédupliquer sélection', op: 'overkill', targetKind: 'layer', targetPattern: '*', tolerance: 0.01 },
      { enabled: true, label: 'Vérifier blocs PT-*', op: 'guard', targetKind: 'block', targetPattern: 'PT-*', minCount: 1, maxCount: 0 },
    ],
  },
  {
    id: 'block-inventory',
    name: 'Inventaire & Renumérotation blocs',
    desc: 'Compte chaque bloc PT-*, renumérote leurs repères MARK et audite.',
    steps: [
      { enabled: true, label: 'Compter blocs PT-*', op: 'count', targetKind: 'block', targetPattern: 'PT-*' },
      { enabled: true, label: 'Renuméroter MARK PT-*', op: 'renumber', targetKind: 'block', targetPattern: 'PT-*', prefix: 'PT-', start: 101 },
      { enabled: true, label: 'Audit qualité PT-*', op: 'audit', targetKind: 'block', targetPattern: 'PT-*' },
    ],
  },
  {
    id: 'safe-guard-demo',
    name: 'Contrôle QA strict (rollback)',
    desc: 'Teste un contrôle strict sur calques *n* puis garde (rollback atomique si 0).',
    steps: [
      { enabled: true, label: 'Auditer calques *STRUCT*', op: 'audit', targetKind: 'layer', targetPattern: '*STRUCT*' },
      { enabled: true, label: 'Garde calque obligatoire', op: 'guard', targetKind: 'layer', targetPattern: 'STRUCTURE', minCount: 1, maxCount: 0 },
      { enabled: true, label: 'Compter INSERT', op: 'count', targetKind: 'etype', targetPattern: 'INSERT' },
    ],
  },
];

export const DEFAULT_SEQUENCE_STEPS: SequenceActionStep[] = SEQUENCE_PRESETS[0].steps.map((s, i) => ({
  ...s,
  id: `seq_${i + 1}`,
}));

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function hasForbiddenKeys(val: unknown): boolean {
  if (!val || typeof val !== 'object') return false;
  if (Array.isArray(val)) return val.some(hasForbiddenKeys);
  for (const k of Object.keys(val as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(k)) return true;
    if (hasForbiddenKeys((val as Record<string, unknown>)[k])) return true;
  }
  return false;
}

const VALID_OPS = new Set<SequenceActionOp>(['select', 'count', 'changeLayer', 'move', 'flatten', 'overkill', 'renumber', 'audit', 'guard']);
const VALID_KINDS = new Set<SequenceTargetKind>(['layer', 'block', 'etype', 'mark']);

export function makeSequenceStep(partial: Partial<SequenceActionStep> = {}): SequenceActionStep {
  return {
    id: partial.id || `seq_${Math.random().toString(36).slice(2, 9)}`,
    enabled: partial.enabled !== false,
    label: partial.label || 'Nouvelle étape',
    op: partial.op && VALID_OPS.has(partial.op) ? partial.op : 'count',
    targetKind: partial.targetKind && VALID_KINDS.has(partial.targetKind) ? partial.targetKind : 'layer',
    targetPattern: partial.targetPattern ?? '*',
    destLayer: partial.destLayer ?? 'STRUCTURE',
    dx: partial.dx ?? 0,
    dy: partial.dy ?? 0,
    targetZ: partial.targetZ ?? 0,
    tolerance: partial.tolerance ?? 0.01,
    prefix: partial.prefix ?? 'PT-',
    start: partial.start ?? 101,
    minCount: partial.minCount ?? 1,
    maxCount: partial.maxCount ?? 0,
  };
}

export function parseSequenceSteps(raw: unknown): SequenceActionStep[] {
  if (typeof raw !== 'string' || !raw.trim()) return DEFAULT_SEQUENCE_STEPS.map(s => ({ ...s }));
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || hasForbiddenKeys(parsed)) return DEFAULT_SEQUENCE_STEPS.map(s => ({ ...s }));
    const out: SequenceActionStep[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const o = item as Record<string, unknown>;
      out.push(makeSequenceStep({
        id: typeof o.id === 'string' && o.id.trim() ? o.id.trim() : undefined,
        enabled: o.enabled !== false,
        label: typeof o.label === 'string' ? o.label.trim().slice(0, 80) : 'Étape',
        op: VALID_OPS.has(o.op as SequenceActionOp) ? (o.op as SequenceActionOp) : 'count',
        targetKind: VALID_KINDS.has(o.targetKind as SequenceTargetKind) ? (o.targetKind as SequenceTargetKind) : 'layer',
        targetPattern: typeof o.targetPattern === 'string' ? o.targetPattern.trim() : '*',
        destLayer: typeof o.destLayer === 'string' ? o.destLayer.trim() : 'STRUCTURE',
        dx: typeof o.dx === 'number' && Number.isFinite(o.dx) ? o.dx : 0,
        dy: typeof o.dy === 'number' && Number.isFinite(o.dy) ? o.dy : 0,
        targetZ: typeof o.targetZ === 'number' && Number.isFinite(o.targetZ) ? o.targetZ : 0,
        tolerance: typeof o.tolerance === 'number' && Number.isFinite(o.tolerance) && o.tolerance > 0 ? o.tolerance : 0.01,
        prefix: typeof o.prefix === 'string' ? o.prefix : 'PT-',
        start: typeof o.start === 'number' && Number.isFinite(o.start) ? Math.round(o.start) : 101,
        minCount: typeof o.minCount === 'number' && Number.isFinite(o.minCount) ? Math.max(0, Math.round(o.minCount)) : 1,
        maxCount: typeof o.maxCount === 'number' && Number.isFinite(o.maxCount) ? Math.max(0, Math.round(o.maxCount)) : 0,
      }));
    }
    return out;
  } catch {
    return DEFAULT_SEQUENCE_STEPS.map(s => ({ ...s }));
  }
}

export function serializeSequenceSteps(steps: SequenceActionStep[]): string {
  return JSON.stringify(steps);
}

/**
 * Développe un motif joker (`PT-*`, `*-STRUCT`, `*n*`, CSV) en une liste explicite
 * d'éléments réels présents dans AutoCAD / le dessin actif.
 */
export function expandTargetList(
  targetKind: SequenceTargetKind,
  rawPattern: string,
  ctx: { layers?: LayerRow[]; blocks?: LiveBlockRow[]; entities: CadEnt[]; excludeEmpty?: boolean },
): string[] {
  const candidates = new Map<string, string>();
  const add = (raw?: string) => {
    const clean = (raw || '').trim();
    if (!clean) return;
    if (targetKind === 'block' && /^(\*model_space|\*paper_space)/i.test(clean)) return;
    const key = clean.toLowerCase();
    if (!candidates.has(key)) candidates.set(key, clean);
  };

  if (targetKind === 'layer') {
    if (!ctx.excludeEmpty) (ctx.layers || []).forEach(l => add(l.name));
    ctx.entities.forEach(e => add(e.layer));
  } else if (targetKind === 'block') {
    if (!ctx.excludeEmpty) (ctx.blocks || []).forEach(b => add(b.name));
    ctx.entities.forEach(e => add(e.block));
  } else if (targetKind === 'etype') {
    ctx.entities.forEach(e => add(e.type.toUpperCase()));
  } else {
    ctx.entities.forEach(e => add(e.mark));
  }

  const pattern = String(rawPattern ?? '').trim();
  const pool = Array.from(candidates.values()).sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }));

  if (!pattern || pattern === '*') return pool;

  const tokens = splitPatterns(pattern);
  if (!tokens.length) return pool;

  const hasAnyWildcard = tokens.some(hasWildcard);
  if (hasAnyWildcard) {
    return pool.filter(name => matchesAnyCadPattern(name, pattern));
  }

  // Liste explicite sans joker : retourne les noms demandés (dédupliqués, casse canonique si trouvés)
  const out: string[] = [];
  const seen = new Set<string>();
  for (const tok of tokens) {
    const key = tok.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(candidates.get(key) || tok);
  }
  return out;
}

function getEntityField(e: CadEnt, kind: SequenceTargetKind): string {
  if (kind === 'layer') return e.layer;
  if (kind === 'block') return e.block || '';
  if (kind === 'etype') return e.type;
  return e.mark || '';
}

function entityMatchesItem(e: CadEnt, kind: SequenceTargetKind, item: string): boolean {
  const val = getEntityField(e, kind);
  return matchesAnyCadPattern(val, item);
}

/**
 * Exécute une séquence ordonnée d'actions / workflows avec rollback global atomique :
 * si UNE étape ou UN élément échoue (ex. garde non satisfaite, calque cible invalide),
 * l'état initial complet des entités est restauré et la trace marque le rollback.
 */
export function runAtomicSequence(
  initialEntities: CadEnt[],
  steps: SequenceActionStep[],
  ctx: {
    layers: LayerRow[];
    blocks?: LiveBlockRow[];
    upstreamList?: string[];
    rollbackOnError?: boolean;
  },
): SequenceRunResult {
  const snapshot = initialEntities.map(e => ({ ...e }));
  let working = initialEntities.map(e => ({ ...e }));
  const rows: SequenceRunRow[] = [];
  const traces: BrickTrace[] = [];
  let hasWarning = false;
  let seqIdx = 0;

  const rollbackEnabled = ctx.rollbackOnError !== false;

  const failAndRollback = (step: SequenceActionStep, item: string, errMsg: string, inCount: number, ms: number): SequenceRunResult => {
    const rolledRows = rows.map(r => (r.Statut === 'ok' ? { ...r, Statut: 'rollback', Détail: `${r.Détail} (annulé)` } : r));
    rolledRows.push({
      '#': ++seqIdx,
      Étape: step.label,
      Élément: item || '—',
      Action: SEQUENCE_OP_META[step.op].short,
      Entrée: inCount,
      Sortie: 0,
      Statut: rollbackEnabled ? 'rollback' : 'error',
      ms,
      Détail: rollbackEnabled ? `${errMsg} — ROLLBACK GLOBAL` : errMsg,
    });
    const rolledTraces: BrickTrace[] = traces.map(t => (t.status === 'ok' ? { ...t, summary: `${t.summary} (annulé)` } : t));
    rolledTraces.push({
      id: `${step.id}_${seqIdx}`,
      brickId: `seq.${step.op}`,
      key: SEQUENCE_OP_META[step.op].short,
      name: `${step.label} [${item || '*'}]`,
      phase: 'post',
      status: 'error',
      inCount,
      outCount: 0,
      summary: rollbackEnabled ? `${errMsg} · ROLLBACK atomique` : errMsg,
      ms,
    });
    return {
      entities: rollbackEnabled ? snapshot : working,
      rows: rolledRows,
      traces: rolledTraces,
      ok: false,
      rolledBack: rollbackEnabled,
      hasWarning,
      failedStep: step.label,
      failedItem: item,
      error: errMsg,
    };
  };

  for (const step of steps) {
    if (!step.enabled) {
      rows.push({
        '#': ++seqIdx,
        Étape: step.label,
        Élément: step.targetPattern || '*',
        Action: SEQUENCE_OP_META[step.op].short,
        Entrée: working.length,
        Sortie: working.length,
        Statut: 'skipped',
        ms: 0,
        Détail: 'Étape désactivée',
      });
      continue;
    }

    const items = (ctx.upstreamList && ctx.upstreamList.length > 0 && (!step.targetPattern.trim() || step.targetPattern.trim() === '$LIST'))
      ? ctx.upstreamList
      : expandTargetList(step.targetKind, step.targetPattern, {
          layers: ctx.layers,
          blocks: ctx.blocks,
          entities: working,
        });

    // Cas particulier pour guard / count si aucun élément trouvé via motif joker
    if (items.length === 0) {
      const t0 = performance.now();
      const ms = Math.round((performance.now() - t0) * 100) / 100;
      if (step.op === 'guard' && (step.minCount ?? 1) > 0) {
        return failAndRollback(
          step,
          step.targetPattern || '*',
          `0 correspondance pour « ${step.targetPattern} » (< min ${step.minCount ?? 1})`,
          0,
          ms,
        );
      }
      hasWarning = true;
      rows.push({
        '#': ++seqIdx,
        Étape: step.label,
        Élément: step.targetPattern || '*',
        Action: SEQUENCE_OP_META[step.op].short,
        Entrée: working.length,
        Sortie: step.op === 'select' ? 0 : working.length,
        Statut: 'warn',
        ms,
        Détail: `Aucun élément ne correspond à « ${step.targetPattern} »`,
      });
      continue;
    }

    if (step.op === 'select') {
      const t0 = performance.now();
      const inCount = working.length;
      const next = working.filter(e => items.some(item => entityMatchesItem(e, step.targetKind, item)));
      const ms = Math.round((performance.now() - t0) * 100) / 100;
      working = next;
      const label = items.length <= 3 ? items.join(', ') : `${items.length} élém.`;
      rows.push({
        '#': ++seqIdx, Étape: step.label, Élément: label, Action: 'SEL',
        Entrée: inCount, Sortie: working.length, Statut: 'ok', ms,
        Détail: `${working.length}/${inCount} conservée(s)`,
      });
      traces.push({
        id: `${step.id}_${seqIdx}`, brickId: 'seq.select', key: 'SEL',
        name: step.label, phase: 'post', status: 'ok',
        inCount, outCount: working.length, summary: `${label} → ${working.length}`, ms,
      });
      continue;
    }

    if (step.op === 'changeLayer' && (!step.destLayer || !step.destLayer.trim())) {
      return failAndRollback(step, step.targetPattern, 'Calque de destination vide', working.length, 0);
    }

    for (const item of items) {
      const t0 = performance.now();
      const matched = working.filter(e => entityMatchesItem(e, step.targetKind, item));
      const inCount = matched.length;
      let outCount = inCount;
      let detail = '';
      let status: 'ok' | 'warn' = 'ok';

      if (step.op === 'count') {
        detail = `${inCount} entité(s)`;
      } else if (step.op === 'guard') {
        const mn = step.minCount ?? 1;
        const mx = step.maxCount ?? 0;
        if (inCount < mn || (mx > 0 && inCount > mx)) {
          const ms = Math.round((performance.now() - t0) * 100) / 100;
          return failAndRollback(
            step,
            item,
            `Garde échouée : ${inCount} entité(s) hors [${mn}, ${mx > 0 ? mx : '∞'}]`,
            inCount,
            ms,
          );
        }
        detail = `Conforme (${inCount} ∈ [${mn}, ${mx > 0 ? mx : '∞'}])`;
      } else if (step.op === 'changeLayer') {
        const dst = String(step.destLayer || 'STRUCTURE').trim();
        working = working.map(e => (entityMatchesItem(e, step.targetKind, item) ? { ...e, layer: dst } : e));
        detail = `→ calque ${dst}`;
      } else if (step.op === 'move') {
        const dx = step.dx ?? 0;
        const dy = step.dy ?? 0;
        working = working.map(e => (entityMatchesItem(e, step.targetKind, item) ? { ...e, x: e.x + dx, y: e.y + dy } : e));
        detail = `Déplacé Δ(${dx}, ${dy})`;
      } else if (step.op === 'flatten') {
        const tz = step.targetZ ?? 0;
        working = working.map(e => (entityMatchesItem(e, step.targetKind, item) ? { ...e, z: tz } : e));
        detail = `Aplati à Z=${tz}`;
      } else if (step.op === 'overkill') {
        const tol = Math.max(1e-6, step.tolerance ?? 0.01);
        const seen = new Set<string>();
        const next: CadEnt[] = [];
        let removed = 0;
        for (const e of working) {
          if (!entityMatchesItem(e, step.targetKind, item)) {
            next.push(e);
            continue;
          }
          const k = `${e.type}|${e.layer}|${e.block || ''}|${Math.round(e.x / tol)}|${Math.round(e.y / tol)}|${Math.round(e.length / tol)}`;
          if (seen.has(k)) { removed++; continue; }
          seen.add(k);
          next.push(e);
        }
        working = next;
        outCount = inCount - removed;
        detail = `${removed} doublon(s) retiré(s)`;
      } else if (step.op === 'renumber') {
        const pfx = step.prefix ?? 'PT-';
        let n = step.start ?? 101;
        working = working.map(e => {
          if (!entityMatchesItem(e, step.targetKind, item)) return e;
          const mark = `${pfx}${n++}`;
          return { ...e, mark };
        });
        detail = `Renuméroté (${pfx}${step.start ?? 101}…)`;
      } else if (step.op === 'audit') {
        let issues = 0;
        for (const e of matched) {
          if (e.layer.toUpperCase() === 'DEFPOINTS') issues++;
          if (e.type === 'INSERT' && !e.mark) issues++;
          if (e.type === 'TEXT' && !e.text) issues++;
          if (e.type === 'LINE' && e.length <= 0.01) issues++;
        }
        if (issues > 0) {
          status = 'warn';
          hasWarning = true;
          detail = `${issues} anomalie(s) QA détectée(s)`;
        } else {
          detail = 'Aucune anomalie QA';
        }
      }

      const ms = Math.round((performance.now() - t0) * 100) / 100;
      rows.push({
        '#': ++seqIdx,
        Étape: step.label,
        Élément: item,
        Action: SEQUENCE_OP_META[step.op].short,
        Entrée: inCount,
        Sortie: outCount,
        Statut: status,
        ms,
        Détail: detail,
      });
      traces.push({
        id: `${step.id}_${seqIdx}`,
        brickId: `seq.${step.op}`,
        key: SEQUENCE_OP_META[step.op].short,
        name: `${step.label} · ${item}`,
        phase: 'post',
        status,
        inCount,
        outCount,
        summary: detail,
        ms,
      });
    }
  }

  return {
    entities: working,
    rows,
    traces,
    ok: true,
    rolledBack: false,
    hasWarning,
  };
}

/**
 * Exécute une boucle ForEach atomique de briques sur une liste explicite d'éléments
 * (calques, blocs, types DXF, repères ou liste amont) avec rollback global en cas d'échec.
 */
export function runAtomicForEachList(
  initialEntities: CadEnt[],
  items: string[],
  targetKind: SequenceTargetKind,
  bricks: NodeBrick[],
  ctx: { layers: LayerRow[]; rollbackOnError?: boolean },
): SequenceRunResult {
  const snapshot = initialEntities.map(e => ({ ...e }));
  const rollbackEnabled = ctx.rollbackOnError !== false;
  const rows: SequenceRunRow[] = [];
  const traces: BrickTrace[] = [];
  const untouched = initialEntities.filter(e => !items.some(it => entityMatchesItem(e, targetKind, it)));
  const collected: CadEnt[] = untouched.map(e => ({ ...e }));
  let hasWarning = false;
  let seqIdx = 0;

  for (const item of items) {
    const t0 = performance.now();
    const grp = initialEntities.filter(e => entityMatchesItem(e, targetKind, item));
    try {
      const res = applyBricksToEntities(grp, bricks, {
        layers: ctx.layers,
        stopOnError: true,
        rollbackOnError: rollbackEnabled,
      });
      const ms = Math.round((performance.now() - t0) * 100) / 100;
      collected.push(...res.entities);
      hasWarning = hasWarning || res.hasWarning;
      const okBricks = res.traces.filter(t => t.status === 'ok').length;
      const status = res.hasWarning ? 'warn' : 'ok';
      rows.push({
        '#': ++seqIdx,
        Étape: 'ForEach',
        Élément: item,
        Action: targetKind.toUpperCase(),
        Entrée: grp.length,
        Sortie: res.entities.length,
        Statut: status,
        ms,
        Détail: `${okBricks} brique(s) OK`,
      });
      traces.push({
        id: `fe_${seqIdx}`,
        brickId: 'pipe.forEachList',
        key: 'FE',
        name: item,
        phase: 'post',
        status,
        inCount: grp.length,
        outCount: res.entities.length,
        summary: `${grp.length}→${res.entities.length} (${okBricks} briques)`,
        ms,
      });
    } catch (err) {
      const ms = Math.round((performance.now() - t0) * 100) / 100;
      const msg = err instanceof Error ? err.message : 'Erreur sur élément';
      const rolledRows = rows.map(r => (r.Statut === 'ok' ? { ...r, Statut: 'rollback', Détail: `${r.Détail} (annulé)` } : r));
      rolledRows.push({
        '#': ++seqIdx,
        Étape: 'ForEach',
        Élément: item,
        Action: targetKind.toUpperCase(),
        Entrée: grp.length,
        Sortie: 0,
        Statut: rollbackEnabled ? 'rollback' : 'error',
        ms,
        Détail: rollbackEnabled ? `${msg} — ROLLBACK GLOBAL` : msg,
      });
      const rolledTraces = traces.map(t => (t.status === 'ok' ? { ...t, summary: `${t.summary} (annulé)` } : t));
      rolledTraces.push({
        id: `fe_${seqIdx}`,
        brickId: 'pipe.forEachList',
        key: 'FE',
        name: item,
        phase: 'post',
        status: 'error',
        inCount: grp.length,
        outCount: 0,
        summary: rollbackEnabled ? `${msg} · ROLLBACK atomique` : msg,
        ms,
      });
      return {
        entities: rollbackEnabled ? snapshot : collected,
        rows: rolledRows,
        traces: rolledTraces,
        ok: false,
        rolledBack: rollbackEnabled,
        hasWarning,
        failedStep: 'ForEach',
        failedItem: item,
        error: msg,
      };
    }
  }

  return {
    entities: collected,
    rows,
    traces,
    ok: true,
    rolledBack: false,
    hasWarning,
  };
}

/** Compile une séquence d'actions en payload HTTP /api/v1/pipeline/execute atomique pour le Bridge C#. */
export function compileSequenceToBridgePayload(
  name: string,
  steps: SequenceActionStep[],
  opts: { simulation: boolean; handles?: string[]; rollbackOnError?: boolean },
): Record<string, unknown> {
  const mappedSteps: Record<string, unknown>[] = [];
  for (const s of steps) {
    if (!s.enabled) continue;
    if (s.op === 'select') {
      const p: Record<string, unknown> = {};
      if (s.targetKind === 'layer') p.layer = s.targetPattern;
      else if (s.targetKind === 'etype') p.etype = s.targetPattern;
      else if (s.targetKind === 'block') p.blockPrefix = s.targetPattern;
      else p.markContains = s.targetPattern;
      mappedSteps.push({ id: s.id, op: 'select', label: s.label, params: p });
    } else if (s.op === 'changeLayer') {
      mappedSteps.push({ id: s.id, op: 'change_layer', label: s.label, params: { layer: s.destLayer || 'STRUCTURE' } });
    } else if (s.op === 'move') {
      mappedSteps.push({ id: s.id, op: 'move', label: s.label, params: { dx: s.dx ?? 0, dy: s.dy ?? 0, dz: 0 } });
    } else if (s.op === 'flatten') {
      mappedSteps.push({ id: s.id, op: 'flatten', label: s.label, params: { targetZ: s.targetZ ?? 0 } });
    } else if (s.op === 'overkill') {
      mappedSteps.push({ id: s.id, op: 'overkill', label: s.label, params: { tolerance: s.tolerance ?? 0.01 } });
    } else if (s.op === 'renumber') {
      mappedSteps.push({ id: s.id, op: 'renumber', label: s.label, params: { prefix: s.prefix ?? 'PT-', start: s.start ?? 101, step: 1 } });
    } else if (s.op === 'guard') {
      mappedSteps.push({ id: s.id, op: 'guard', label: s.label, params: { min: s.minCount ?? 1, max: s.maxCount ?? 0, message: s.label } });
    }
  }
  return {
    name,
    atomic: true,
    stopOnError: true,
    rollbackOnError: opts.rollbackOnError !== false,
    simulation: opts.simulation,
    handles: opts.handles || [],
    steps: mappedSteps,
  };
}
