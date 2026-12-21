/**
 * Moteur de profils & règles QA/QC configurables pour KJL AutoCAD Studio.
 * Partagé entre QA/QC Studio, Batch Multi-DWG Studio, le moteur de workflow et les exports JSON projet.
 */
import type { CadEnt } from '../catalog';
import { evaluateBusinessRules, type BusinessRule } from './businessRules';

export type QaSeverity = 'Critique' | 'Majeure' | 'Mineure' | 'Info';

export interface QaRuleSet {
  checkDefpoints: boolean;
  checkLayer0: boolean;
  checkZeroLength: boolean;
  checkEmptyText: boolean;
  checkMissingMark: boolean;
  checkOutOfBounds: boolean;
  checkTextHeight: boolean;
  checkOpenPolylines: boolean;
  checkDuplicates: boolean;
}

export interface QaProfile {
  id: string;
  name: string;
  description: string;
  builtin?: boolean;
  fallbackLayer: string;
  minTextHeight: number;
  tolerance: number;
  boundsMaxX: number;
  boundsMaxY: number;
  autoFix: boolean;
  rules: QaRuleSet;
  createdAt: string;
}

export interface QaIssue {
  rule: string;
  handle: string;
  msg: string;
  severity: QaSeverity;
  expected: string;
  actual: string;
  fix: string;
  ruleId?: string;
  ruleName?: string;
  source?: 'profile' | 'business';
  repairLayer?: string;
}

export interface QaAuditSummary {
  profileId: string;
  profileName: string;
  score: number;
  totalIssues: number;
  critique: number;
  majeure: number;
  mineure: number;
  autoFixable: number;
  issues: QaIssue[];
}

const PROFILES_KEY = 'kjl-qa-profiles-v1';
const ACTIVE_PROFILE_KEY = 'kjl-qa-active-profile-v1';
const MAX_CUSTOM_PROFILES = 30;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const BUILTIN_QA_PROFILES: QaProfile[] = [
  {
    id: 'qa-builtin-structure',
    name: 'Standard Structure KJL',
    description: 'Contrôle standard des plans Structure/MEP : calques interdits, attribut MARK, doublons et hauteurs de texte.',
    builtin: true,
    fallbackLayer: 'STRUCTURE',
    minTextHeight: 15,
    tolerance: 0.01,
    boundsMaxX: 600,
    boundsMaxY: 400,
    autoFix: false,
    rules: {
      checkDefpoints: true,
      checkLayer0: true,
      checkZeroLength: true,
      checkEmptyText: true,
      checkMissingMark: true,
      checkOutOfBounds: true,
      checkTextHeight: true,
      checkOpenPolylines: false,
      checkDuplicates: true,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'qa-builtin-strict-bim',
    name: 'Audit Strict Livrable BIM',
    description: 'Vérification complète avant DOE/EXE : inclut polylignes ouvertes, tolérance serrée (0.005) et texte >= 20 mm.',
    builtin: true,
    fallbackLayer: 'STRUCTURE',
    minTextHeight: 20,
    tolerance: 0.005,
    boundsMaxX: 600,
    boundsMaxY: 400,
    autoFix: false,
    rules: {
      checkDefpoints: true,
      checkLayer0: true,
      checkZeroLength: true,
      checkEmptyText: true,
      checkMissingMark: true,
      checkOutOfBounds: true,
      checkTextHeight: true,
      checkOpenPolylines: true,
      checkDuplicates: true,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'qa-builtin-quick-clean',
    name: 'Nettoyage Rapide (Calques & Géométrie)',
    description: 'Cible uniquement DEFPOINTS, calque 0, lignes nulles et doublons OVERKILL pour un pré-nettoyage batch.',
    builtin: true,
    fallbackLayer: 'STRUCTURE',
    minTextHeight: 10,
    tolerance: 0.05,
    boundsMaxX: 10000,
    boundsMaxY: 10000,
    autoFix: true,
    rules: {
      checkDefpoints: true,
      checkLayer0: true,
      checkZeroLength: true,
      checkEmptyText: true,
      checkMissingMark: false,
      checkOutOfBounds: false,
      checkTextHeight: false,
      checkOpenPolylines: false,
      checkDuplicates: true,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

export function cloneQaProfile(profile: QaProfile): QaProfile {
  return {
    ...profile,
    rules: { ...profile.rules },
  };
}

export function sanitizeQaProfile(raw: unknown): QaProfile | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  for (const k of Object.keys(o)) {
    if (UNSAFE_KEYS.has(k)) return null;
  }
  if (typeof o.id !== 'string' || !o.id.trim() || typeof o.name !== 'string' || !o.name.trim()) return null;
  const rawRules = (o.rules && typeof o.rules === 'object' && !Array.isArray(o.rules))
    ? (o.rules as Record<string, unknown>)
    : {};
  return {
    id: o.id.trim().slice(0, 64),
    name: o.name.trim().slice(0, 80),
    description: typeof o.description === 'string' ? o.description.slice(0, 240) : '',
    builtin: Boolean(o.builtin),
    fallbackLayer: typeof o.fallbackLayer === 'string' && o.fallbackLayer.trim() ? o.fallbackLayer.trim().slice(0, 64) : 'STRUCTURE',
    minTextHeight: Math.max(0, Math.min(1000, Number(o.minTextHeight ?? 15) || 15)),
    tolerance: Math.max(1e-5, Math.min(10, Number(o.tolerance ?? 0.01) || 0.01)),
    boundsMaxX: Math.max(100, Number(o.boundsMaxX ?? 600) || 600),
    boundsMaxY: Math.max(100, Number(o.boundsMaxY ?? 400) || 400),
    autoFix: Boolean(o.autoFix),
    rules: {
      checkDefpoints: rawRules.checkDefpoints !== false,
      checkLayer0: rawRules.checkLayer0 !== false,
      checkZeroLength: rawRules.checkZeroLength !== false,
      checkEmptyText: rawRules.checkEmptyText !== false,
      checkMissingMark: Boolean(rawRules.checkMissingMark ?? true),
      checkOutOfBounds: Boolean(rawRules.checkOutOfBounds ?? true),
      checkTextHeight: Boolean(rawRules.checkTextHeight ?? true),
      checkOpenPolylines: Boolean(rawRules.checkOpenPolylines ?? false),
      checkDuplicates: rawRules.checkDuplicates !== false,
    },
    createdAt: typeof o.createdAt === 'string' && o.createdAt ? o.createdAt : new Date().toISOString(),
  };
}

export function loadCustomQaProfiles(
  storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): QaProfile[] {
  try {
    const raw = storage?.getItem(PROFILES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitizeQaProfile)
      .filter((p): p is QaProfile => p !== null && !p.builtin)
      .slice(0, MAX_CUSTOM_PROFILES);
  } catch {
    return [];
  }
}

export function loadAllQaProfiles(
  storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): QaProfile[] {
  const custom = loadCustomQaProfiles(storage);
  return [...BUILTIN_QA_PROFILES.map(cloneQaProfile), ...custom];
}

export function saveCustomQaProfiles(
  profiles: QaProfile[],
  storage: Pick<Storage, 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): void {
  try {
    const onlyCustom = profiles.filter(p => !p.builtin).slice(0, MAX_CUSTOM_PROFILES);
    storage?.setItem(PROFILES_KEY, JSON.stringify(onlyCustom));
  } catch {
    /* ignore storage quota */
  }
}

export function loadActiveQaProfileId(
  storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): string {
  try {
    const id = storage?.getItem(ACTIVE_PROFILE_KEY);
    return id && id.trim() ? id : BUILTIN_QA_PROFILES[0].id;
  } catch {
    return BUILTIN_QA_PROFILES[0].id;
  }
}

export function saveActiveQaProfileId(
  id: string,
  storage: Pick<Storage, 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): void {
  try {
    storage?.setItem(ACTIVE_PROFILE_KEY, id);
  } catch {
    /* ignore */
  }
}

export function isQaRuleAutoFixable(rule: string): boolean {
  return rule === 'QA-01' || rule === 'QA-02';
}

export function qaPenalty(issues: Array<{ severity: string }>): number {
  let penalty = 0;
  for (const issue of issues) {
    if (issue.severity === 'Critique') penalty += 15;
    else if (issue.severity === 'Majeure') penalty += 9;
    else if (issue.severity === 'Mineure') penalty += 4;
  }
  return penalty;
}

export function qaScoreFromIssues(issues: Array<{ severity: string }>): number {
  return Math.max(0, 100 - qaPenalty(issues));
}

export function evaluateLocalQaWithProfile(
  entities: CadEnt[],
  profile: QaProfile,
  fixedKeys: ReadonlySet<string> = new Set(),
  businessRules: BusinessRule[] = [],
): QaAuditSummary {
  const issues: QaIssue[] = [];
  const seen = new Set<string>();
  const r = profile.rules;
  const tol = Math.max(1e-5, profile.tolerance || 0.01);
  const fallback = profile.fallbackLayer || 'STRUCTURE';

  for (const e of entities) {
    if (r.checkDefpoints && e.layer.toUpperCase() === 'DEFPOINTS') {
      issues.push({
        rule: 'QA-01',
        handle: e.handle,
        msg: 'Entité sur DEFPOINTS (non imprimable)',
        severity: 'Majeure',
        expected: fallback,
        actual: 'DEFPOINTS',
        fix: `Déplacer vers ${fallback}`,
      });
    }
    if (r.checkLayer0 && e.layer === '0' && e.type === 'LWPOLYLINE') {
      issues.push({
        rule: 'QA-02',
        handle: e.handle,
        msg: 'Polyligne dessinée sur le calque 0',
        severity: 'Majeure',
        expected: fallback,
        actual: '0',
        fix: `Déplacer vers ${fallback}`,
      });
    }
    if (r.checkOpenPolylines && e.type === 'LWPOLYLINE' && e.area <= 0) {
      issues.push({
        rule: 'QA-08',
        handle: e.handle,
        msg: 'Polyligne ouverte ou sans aire fermée',
        severity: 'Mineure',
        expected: 'Closed = true',
        actual: `Aire = ${e.area}`,
        fix: 'Fermer la polyligne (CLOSE_POLY)',
      });
    }
    if (r.checkEmptyText && e.type === 'TEXT' && !e.text) {
      issues.push({
        rule: 'QA-03',
        handle: e.handle,
        msg: 'Texte vide',
        severity: 'Mineure',
        expected: 'Contenu texte',
        actual: '(vide)',
        fix: 'Compléter ou supprimer',
      });
    }
    if (r.checkZeroLength && e.type === 'LINE' && e.length <= tol) {
      issues.push({
        rule: 'QA-04',
        handle: e.handle,
        msg: `Entité de longueur nulle (<= ${tol})`,
        severity: 'Majeure',
        expected: `> ${tol}`,
        actual: String(e.length),
        fix: 'Supprimer',
      });
    }
    if (r.checkMissingMark && e.type === 'INSERT' && !e.mark) {
      issues.push({
        rule: 'QA-05',
        handle: e.handle,
        msg: 'Attribut MARK manquant sur bloc',
        severity: 'Majeure',
        expected: 'MARK renseigné',
        actual: '(manquant)',
        fix: 'Compléter l’attribut MARK',
      });
    }
    if (r.checkOutOfBounds && (e.x > profile.boundsMaxX || e.y > profile.boundsMaxY || e.x < -profile.boundsMaxX || e.y < -profile.boundsMaxY)) {
      issues.push({
        rule: 'QA-06',
        handle: e.handle,
        msg: 'Hors limites du dessin',
        severity: 'Critique',
        expected: `0–${profile.boundsMaxX} / 0–${profile.boundsMaxY}`,
        actual: `${Math.round(e.x)}, ${Math.round(e.y)}`,
        fix: 'Repositionner',
      });
    }
    if (r.checkTextHeight && e.type === 'TEXT' && e.text && (e.hText ?? profile.minTextHeight) < profile.minTextHeight) {
      issues.push({
        rule: 'QA-07',
        handle: e.handle,
        msg: `Hauteur de texte inférieure au minimum (${profile.minTextHeight} mm)`,
        severity: 'Mineure',
        expected: `>= ${profile.minTextHeight} mm`,
        actual: `${e.hText ?? 0} mm`,
        fix: 'Ajuster la hauteur',
      });
    }
    if (r.checkDuplicates) {
      const k = `${e.type}|${e.layer}|${Math.round(e.x / tol)}|${Math.round(e.y / tol)}|${Math.round(e.length / tol)}`;
      if (seen.has(k)) {
        issues.push({
          rule: 'CL-01',
          handle: e.handle,
          msg: `Doublon géométrique (tol=${tol})`,
          severity: 'Majeure',
          expected: 'Unique',
          actual: 'Doublon',
          fix: 'OVERKILL',
        });
      } else {
        seen.add(k);
      }
    }
  }

  if (businessRules.length) {
    issues.push(...evaluateBusinessRules(entities, businessRules, { tolerance: tol, fallbackLayer: fallback }));
  }

  const remaining = issues.filter(i => !fixedKeys.has(i.handle + i.rule));
  const critique = remaining.filter(i => i.severity === 'Critique').length;
  const majeure = remaining.filter(i => i.severity === 'Majeure').length;
  const mineure = remaining.filter(i => i.severity === 'Mineure').length;
  const penalty = qaPenalty(remaining);

  return {
    profileId: profile.id,
    profileName: profile.name,
    score: Math.max(0, 100 - penalty),
    totalIssues: remaining.length,
    critique,
    majeure,
    mineure,
    autoFixable: remaining.filter(i => isQaRuleAutoFixable(i.rule)).length,
    issues,
  };
}

export function buildQaBridgePayload(profile: QaProfile, opts: { autoFix?: boolean; simulation?: boolean } = {}): Record<string, unknown> {
  return {
    checkDefpoints: profile.rules.checkDefpoints,
    checkLayer0: profile.rules.checkLayer0,
    checkZeroLength: profile.rules.checkZeroLength,
    checkEmptyText: profile.rules.checkEmptyText,
    checkMissingMark: profile.rules.checkMissingMark,
    checkOpenPolylines: profile.rules.checkOpenPolylines,
    checkDuplicates: profile.rules.checkDuplicates,
    minTextHeight: profile.rules.checkTextHeight ? profile.minTextHeight : 0,
    tolerance: profile.tolerance,
    fallbackLayer: profile.fallbackLayer,
    autoFix: opts.autoFix ?? profile.autoFix,
    simulation: opts.simulation ?? true,
  };
}

export function formatQaMarkdownReport(docName: string, summary: QaAuditSummary): string {
  const lines: string[] = [
    `# Rapport Audit QA/QC — ${docName}`,
    '',
    `- **Profil appliqué** : ${summary.profileName}`,
    `- **Score de conformité** : ${summary.score}/100`,
    `- **Anomalies détectées** : ${summary.totalIssues} (${summary.critique} critique(s), ${summary.majeure} majeure(s), ${summary.mineure} mineure(s))`,
    `- **Date** : ${new Date().toISOString()}`,
    '',
    '| Règle | Handle | Sévérité | Description | Attendu | Réel | Correction |',
    '|---|---|---|---|---|---|---|',
  ];
  for (const i of summary.issues) {
    lines.push(`| ${i.rule} | ${i.handle} | ${i.severity} | ${i.msg} | ${i.expected} | ${i.actual} | ${i.fix} |`);
  }
  if (!summary.issues.length) {
    lines.push('| — | — | Info | Aucune anomalie détectée | Conforme | Conforme | — |');
  }
  return lines.join('\n');
}
