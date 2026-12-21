import type { CadEnt } from '../catalog';
import type { XlsxSheetPayload } from '../bridge/bridgeClient';
import {
  describeBusinessRule,
  describeBusinessRuleParams,
  type BusinessRule,
} from './businessRules';
import {
  isQaRuleAutoFixable,
  type QaIssue,
} from './qaEngine';
import {
  captureEntityProof,
  formatEntityProof,
  formatEntityProofCompact,
  formatRepairRecordLine,
  summarizeRepairRecords,
  type QaRepairRecord,
  type QaRepairStatus,
} from './qaRepair';

export type NarrativeRiskLevel = 'conforme' | 'faible' | 'modéré' | 'élevé' | 'critique';

export const NARRATIVE_RISK_LABELS: Record<NarrativeRiskLevel, string> = {
  conforme: 'Conforme',
  faible: 'Faible',
  modéré: 'Modéré',
  élevé: 'Élevé',
  critique: 'Critique',
};

export type NarrativePriority = 'P1' | 'P2' | 'P3';

export interface NarrativeRecommendation {
  priority: NarrativePriority;
  title: string;
  detail: string;
  rule?: string;
}

export interface NarrativeSection {
  title: string;
  lines: string[];
}

export interface QaNarrativeInput {
  documentName: string;
  source: 'demo' | 'live';
  profileName: string;
  score: number;
  issues: QaIssue[];
  repairRecords?: QaRepairRecord[];
  businessRules?: BusinessRule[];
  entities?: CadEnt[];
  workflowName?: string;
  generatedAt?: string;
}

export interface QaNarrativeCounts {
  total: number;
  critique: number;
  majeure: number;
  mineure: number;
  info: number;
  autoFixable: number;
  businessIssues: number;
}

export interface QaNarrativeReport {
  title: string;
  generatedAt: string;
  documentName: string;
  profileName: string;
  source: 'demo' | 'live';
  score: number;
  riskLevel: NarrativeRiskLevel;
  riskLabel: string;
  counts: QaNarrativeCounts;
  totalDetected: number;
  fixedCount: number;
  executiveSummary: string;
  keyFindings: string[];
  recommendations: NarrativeRecommendation[];
  sections: NarrativeSection[];
  conclusion: string;
  markdown: string;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString('fr-FR', { hour12: false });
  } catch {
    return iso;
  }
}

function severityRank(severity: string): number {
  if (severity === 'Critique') return 0;
  if (severity === 'Majeure') return 1;
  if (severity === 'Mineure') return 2;
  return 3;
}

function issueKey(rule: string, handle: string): string {
  return `${rule}::${handle}`;
}

function supportsGuidedRepair(issue: Pick<QaIssue, 'rule' | 'repairLayer'>): boolean {
  return isQaRuleAutoFixable(issue.rule) || Boolean(issue.repairLayer);
}

function priorityFor(severity: string, guided: boolean): NarrativePriority {
  if (severity === 'Critique') return 'P1';
  if (severity === 'Majeure') return guided ? 'P1' : 'P2';
  return 'P3';
}

function mdCell(value: unknown): string {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim() || '—';
}

interface IssueGroup {
  rule: string;
  ruleName?: string;
  source?: string;
  severity: string;
  count: number;
  msg: string;
  fix: string;
  handles: string[];
  guided: boolean;
}

function groupIssues(issues: QaIssue[]): IssueGroup[] {
  const map = new Map<string, IssueGroup>();
  for (const issue of issues) {
    const existing = map.get(issue.rule);
    if (existing) {
      existing.count += 1;
      if (!existing.handles.includes(issue.handle)) existing.handles.push(issue.handle);
      existing.guided = existing.guided || supportsGuidedRepair(issue);
      if (severityRank(issue.severity) < severityRank(existing.severity)) existing.severity = issue.severity;
    } else {
      map.set(issue.rule, {
        rule: issue.rule,
        ...(issue.ruleName ? { ruleName: issue.ruleName } : {}),
        ...(issue.source ? { source: issue.source } : {}),
        severity: issue.severity,
        count: 1,
        msg: issue.msg,
        fix: issue.fix,
        handles: [issue.handle],
        guided: supportsGuidedRepair(issue),
      });
    }
  }
  return [...map.values()].sort((a, b) => (
    severityRank(a.severity) - severityRank(b.severity) || b.count - a.count || a.rule.localeCompare(b.rule)
  ));
}

function riskFrom(score: number, openIssues: QaIssue[]): NarrativeRiskLevel {
  if (openIssues.length === 0) return 'conforme';
  const critique = openIssues.filter(i => i.severity === 'Critique').length;
  if (critique >= 3 || score < 35) return 'critique';
  if (critique >= 1 || score < 60) return 'élevé';
  if (score < 80) return 'modéré';
  return 'faible';
}

function latestRecordMap(records: QaRepairRecord[]): Map<string, QaRepairRecord> {
  const map = new Map<string, QaRepairRecord>();
  for (const record of records) map.set(issueKey(record.rule, record.handle), record);
  return map;
}

function statusFromRecord(record?: QaRepairRecord): string {
  if (!record) return 'À traiter';
  const labels: Record<QaRepairStatus, string> = {
    fixed: 'Corrigée',
    skipped: 'Ignorée',
    manual: 'Manuelle',
    failed: 'Échec',
  };
  return labels[record.status];
}

function buildQaRecommendations(
  groups: IssueGroup[],
  repairSummary: ReturnType<typeof summarizeRepairRecords>,
  businessRules: BusinessRule[],
  hasIssues: boolean,
): NarrativeRecommendation[] {
  const recs: NarrativeRecommendation[] = [];
  for (const group of groups) {
    const priority = priorityFor(group.severity, group.guided);
    const ruleName = group.source === 'business' && group.ruleName ? ` (${group.ruleName})` : '';
    const sampleHandles = group.handles.slice(0, 8).join(', ');
    recs.push({
      priority,
      title: `Traiter ${group.count} anomalie(s) ${group.rule}${ruleName}`,
      detail: `${group.fix}. ${group.guided
        ? 'Réparation guidée disponible dans QA Studio avec capture de preuve avant/après.'
        : 'Correction manuelle ou via outil dédié requise.'} Handles : ${sampleHandles}${group.handles.length > 8 ? '…' : ''}.`,
      rule: group.rule,
    });
  }
  if (repairSummary.manual > 0) {
    recs.push({
      priority: 'P2',
      title: `Finaliser ${repairSummary.manual} correction(s) manuelle(s)`,
      detail: 'Ces anomalies ont été prises en acte sans correction automatique : appliquer la correction indiquée puis relancer l’audit pour mettre à jour le score.',
    });
  }
  if (repairSummary.skipped > 0) {
    recs.push({
      priority: 'P3',
      title: `Revoir ${repairSummary.skipped} anomalie(s) ignorée(s)`,
      detail: 'Des anomalies ont été ignorées pendant la réparation guidée ; vérifier qu’elles ne compromettent pas la livraison ou justifier l’écart.',
    });
  }
  if (repairSummary.fixed > 0) {
    recs.push({
      priority: 'P2',
      title: `Vérifier les ${repairSummary.fixed} réparation(s) appliquée(s)`,
      detail: 'Contrôler visuellement les entités corrigées et archiver le journal de preuves avant/après avec le rapport Excel.',
    });
  }
  const activeBusiness = businessRules.filter(r => r.enabled).length;
  if (businessRules.length === 0) {
    recs.push({
      priority: 'P3',
      title: 'Formaliser les règles métier locales',
      detail: 'Ajoutez vos exigences en langage naturel (ex. « Les textes doivent mesurer au moins 20 mm », « Aucune entité sur le calque DEFPOINTS ») pour les contrôler automatiquement dans QA et Batch.',
    });
  } else if (activeBusiness === 0) {
    recs.push({
      priority: 'P3',
      title: 'Réactiver les règles métier',
      detail: `${businessRules.length} règle(s) métier sont définies mais désactivées : les activer pour qu’elles soient évaluées avec le profil QA.`,
    });
  }
  if (!hasIssues && repairSummary.total === 0) {
    recs.push({
      priority: 'P3',
      title: 'Archiver le rapport de conformité',
      detail: 'Conserver ce rapport narratif et l’export Excel enrichi comme preuve de contrôle QA/QC pour la livraison.',
    });
  }
  if (recs.length === 0) {
    recs.push({
      priority: 'P3',
      title: 'Archiver le rapport de conformité',
      detail: 'Conserver ce rapport narratif et l’export Excel enrichi comme preuve de contrôle QA/QC pour la livraison.',
    });
  }
  const order: Record<NarrativePriority, number> = { P1: 0, P2: 1, P3: 2 };
  return recs.sort((a, b) => order[a.priority] - order[b.priority]);
}

function buildQaMarkdown(
  report: Omit<QaNarrativeReport, 'markdown'>,
  issues: QaIssue[],
  records: QaRepairRecord[],
  entities: CadEnt[],
): string {
  const lines: string[] = [
    `# ${report.title}`,
    '',
    `- **Document** : ${report.documentName}`,
    `- **Source** : ${report.source === 'live' ? 'DWG AutoCAD actif' : 'Maquette Démo'}`,
    `- **Profil QA/QC** : ${report.profileName}`,
    `- **Score de conformité** : ${report.score}/100`,
    `- **Niveau de risque** : ${report.riskLabel}`,
    `- **Généré le** : ${formatDate(report.generatedAt)}`,
    `- **Anomalies restantes** : ${report.counts.total} (${report.counts.critique} critique(s), ${report.counts.majeure} majeure(s), ${report.counts.mineure} mineure(s), ${report.counts.info} info(s))`,
    `- **Anomalies détectées** : ${report.totalDetected} · **Réparations tracées** : ${report.fixedCount}`,
    '',
  ];
  for (const section of report.sections) {
    lines.push(`## ${section.title}`, '');
    if (section.lines.length === 0) {
      lines.push('_Aucun élément._', '');
    } else {
      for (const line of section.lines) lines.push(`- ${line}`);
      lines.push('');
    }
  }

  const recordMap = latestRecordMap(records);
  const entityMap = new Map(entities.map(e => [e.handle, e]));
  const issueKeys = new Set(issues.map(i => issueKey(i.rule, i.handle)));
  const fixedOnly = records.filter(r => r.status === 'fixed' && !issueKeys.has(issueKey(r.rule, r.handle)));
  lines.push('## Détail des anomalies', '');
  lines.push('| Règle | Règle métier | Handle | Sévérité | Description | Attendu | Réel | Correction | Statut | Preuve |');
  lines.push('|---|---|---|---|---|---|---|---|---|---|');
  if (issues.length === 0 && fixedOnly.length === 0) {
    lines.push('| — | — | — | Info | Aucune anomalie détectée | Conforme | Conforme | — | Conforme | — |');
  } else {
    for (const issue of issues) {
      const record = recordMap.get(issueKey(issue.rule, issue.handle));
      const entity = entityMap.get(issue.handle);
      const before = record?.before ?? (entity ? captureEntityProof(entity) : null);
      const after = record?.after ?? before;
      const proof = record
        ? `${formatEntityProof(before)} → ${formatEntityProof(after)}`
        : formatEntityProof(before);
      lines.push(`| ${mdCell(issue.rule)} | ${mdCell(issue.ruleName || (issue.source === 'business' ? 'Règle métier' : 'Profil QA'))} | ${mdCell(issue.handle)} | ${mdCell(issue.severity)} | ${mdCell(issue.msg)} | ${mdCell(issue.expected)} | ${mdCell(issue.actual)} | ${mdCell(issue.fix)} | ${mdCell(statusFromRecord(record))} | ${mdCell(proof)} |`);
    }
    for (const record of fixedOnly) {
      const proof = `${formatEntityProof(record.before)} → ${formatEntityProof(record.after)}`;
      lines.push(`| ${mdCell(record.rule)} | ${mdCell(record.ruleName || (record.source === 'live' ? 'DWG réel' : 'Règle métier'))} | ${mdCell(record.handle)} | ${mdCell(record.severity)} | ${mdCell(record.message)} | ${mdCell(record.expected)} | ${mdCell(record.actual)} | ${mdCell(record.fix)} | ${mdCell(statusFromRecord(record))} | ${mdCell(proof)} |`);
    }
  }
  lines.push('');
  lines.push(`_Rapport généré localement par KJL AutoCAD Studio — ${formatDate(report.generatedAt)}._`);
  return lines.join('\n');
}

export function buildQaNarrative(input: QaNarrativeInput): QaNarrativeReport {
  const generatedAt = input.generatedAt || new Date().toISOString();
  const documentName = String(input.documentName || 'DWG sans nom').trim() || 'DWG sans nom';
  const profileName = String(input.profileName || 'Profil QA').trim() || 'Profil QA';
  const score = Math.max(0, Math.min(100, Math.round(Number(input.score) || 0)));
  const issues = Array.isArray(input.issues) ? input.issues : [];
  const records = Array.isArray(input.repairRecords) ? input.repairRecords : [];
  const businessRules = Array.isArray(input.businessRules) ? input.businessRules : [];
  const entities = Array.isArray(input.entities) ? input.entities : [];
  const repairSummary = summarizeRepairRecords(records);
  const issueKeys = new Set(issues.map(i => issueKey(i.rule, i.handle)));
  const fixedRecords = records.filter(r => r.status === 'fixed');
  const fixedKeys = new Set(fixedRecords.map(r => issueKey(r.rule, r.handle)));
  const fixedNotInIssues = fixedRecords.filter(r => !issueKeys.has(issueKey(r.rule, r.handle))).length;
  const openIssues = issues.filter(i => !fixedKeys.has(issueKey(i.rule, i.handle)));
  const fixedMatched = (issues.length - openIssues.length) + fixedNotInIssues;
  const counts: QaNarrativeCounts = {
    total: openIssues.length,
    critique: openIssues.filter(i => i.severity === 'Critique').length,
    majeure: openIssues.filter(i => i.severity === 'Majeure').length,
    mineure: openIssues.filter(i => i.severity === 'Mineure').length,
    info: openIssues.filter(i => i.severity === 'Info').length,
    autoFixable: openIssues.filter(i => supportsGuidedRepair(i)).length,
    businessIssues: openIssues.filter(i => i.source === 'business').length,
  };
  const totalDetected = issues.length + fixedNotInIssues;
  const riskLevel = riskFrom(score, openIssues);
  const riskLabel = NARRATIVE_RISK_LABELS[riskLevel];
  const groups = groupIssues(openIssues);
  const activeBusinessRules = businessRules.filter(r => r.enabled);
  const sourceLabel = input.source === 'live' ? 'DWG AutoCAD actif' : 'Maquette Démo';

  let detectedSentence: string;
  if (totalDetected === 0) {
    detectedSentence = repairSummary.fixed > 0
      ? `Aucune anomalie restante ; ${repairSummary.fixed} réparation(s) guidée(s) sont tracées dans le journal de preuves.`
      : 'Aucune anomalie n’a été détectée : le dessin est conforme aux règles évaluées.';
  } else {
    detectedSentence = `Sur ${totalDetected} anomalie(s) détectée(s), ${fixedMatched} ont été réparée(s) avec preuve et ${openIssues.length} reste(nt) à traiter (${counts.critique} critique(s), ${counts.majeure} majeure(s), ${counts.mineure} mineure(s), ${counts.info} info(s)).`;
  }
  const businessSentence = businessRules.length > 0
    ? ` ${activeBusinessRules.length} règle(s) métier locale(s) sur ${businessRules.length} sont actives et ${counts.businessIssues} anomalie(s) métier restent ouvertes.`
    : '';
  const executiveSummary = `Le contrôle QA/QC du dessin « ${documentName} » (${sourceLabel}) a été réalisé le ${formatDate(generatedAt)} avec le profil « ${profileName} »${input.workflowName ? ` dans le cadre du workflow « ${input.workflowName} »` : ''}. Le score de conformité s’élève à ${score}/100 et le niveau de risque est « ${riskLabel} ». ${detectedSentence}${businessSentence}`;

  const keyFindings: string[] = [];
  if (totalDetected === 0) {
    keyFindings.push('Aucune non-conformité détectée sur les règles du profil QA/QC.');
  } else {
    for (const group of groups) {
      const label = group.source === 'business'
        ? `${group.rule} — ${group.ruleName || 'règle métier'}`
        : group.rule;
      keyFindings.push(`${label} : ${group.count} cas — ${group.msg} (handles : ${group.handles.slice(0, 6).join(', ')}${group.handles.length > 6 ? '…' : ''}).`);
    }
  }
  if (businessRules.length > 0) {
    keyFindings.push(`Règles métier locales : ${activeBusinessRules.length}/${businessRules.length} active(s), ${counts.businessIssues} anomalie(s) métier ouverte(s), ${totalDetected - counts.businessIssues} anomalie(s) issue du profil QA.`);
  } else {
    keyFindings.push('Aucune règle métier locale n’est définie pour ce contrôle.');
  }
  if (repairSummary.total > 0) {
    keyFindings.push(`Réparations guidées : ${repairSummary.fixed} corrigée(s), ${repairSummary.manual} manuelle(s), ${repairSummary.skipped} ignorée(s), ${repairSummary.failed} échec(s) — preuves avant/après horodatées.`);
  } else {
    keyFindings.push('Aucune réparation guidée enregistrée pendant cette session.');
  }
  keyFindings.push(`${counts.autoFixable} anomalie(s) restante(s) disposent d’une réparation guidée automatique (changement de calque).`);

  const recommendations = buildQaRecommendations(groups, repairSummary, businessRules, openIssues.length > 0);

  let conclusion: string;
  if (openIssues.length === 0 && totalDetected === 0) {
    conclusion = 'Le dessin est conforme aux règles évaluées. Aucune action corrective n’est requise ; le rapport peut être archivé comme preuve de contrôle.';
  } else if (openIssues.length === 0) {
    conclusion = `Toutes les anomalies détectées (${totalDetected}) ont été traitées. Le dessin peut être validé sous réserve de la vérification visuelle des preuves et de l’archivage du journal.`;
  } else if (counts.critique > 0) {
    conclusion = `La conformité ne peut pas être prononcée en l’état : ${counts.critique} anomalie(s) critique(s) et ${openIssues.length} anomalie(s) au total restent à corriger. Traiter en priorité les recommandations P1 puis relancer l’audit.`;
  } else {
    conclusion = `${openIssues.length} anomalie(s) résiduelle(s) subsistent (${counts.majeure} majeure(s), ${counts.mineure} mineure(s)). Appliquer les recommandations P1/P2, vérifier les preuves puis relancer l’audit pour confirmer la conformité.`;
  }

  const businessLines = businessRules.length === 0
    ? ['Aucune règle métier locale active.']
    : businessRules.map(rule => {
      const state = rule.enabled ? 'active' : 'désactivée';
      const hits = openIssues.filter(i => i.rule === rule.code).length;
      return `${rule.code} — « ${rule.sentence} » → ${describeBusinessRule(rule)} [${rule.severity}, ${state}, ${hits} anomalie(s) ouverte(s)].`;
    });
  const repairLines = records.length === 0
    ? ['Aucune réparation guidée enregistrée.']
    : [
      `Bilan : ${repairSummary.fixed} corrigée(s), ${repairSummary.manual} manuelle(s), ${repairSummary.skipped} ignorée(s), ${repairSummary.failed} échec(s).`,
      ...records.map(formatRepairRecordLine),
    ];
  const recommendationLines = recommendations.map(rec => `${rec.priority} · ${rec.title} — ${rec.detail}${rec.rule ? ` [${rec.rule}]` : ''}`);
  const sections: NarrativeSection[] = [
    { title: 'Résumé exécutif', lines: [executiveSummary] },
    { title: 'Constats clés', lines: keyFindings },
    { title: 'Règles métier évaluées', lines: businessLines },
    { title: 'Réparations guidées et preuves', lines: repairLines },
    { title: 'Recommandations', lines: recommendationLines },
    { title: 'Conclusion', lines: [conclusion] },
  ];

  const base: Omit<QaNarrativeReport, 'markdown'> = {
    title: `Rapport narratif QA/QC — ${documentName}`,
    generatedAt,
    documentName,
    profileName,
    source: input.source,
    score,
    riskLevel,
    riskLabel,
    counts,
    totalDetected,
    fixedCount: repairSummary.fixed,
    executiveSummary,
    keyFindings,
    recommendations,
    sections,
    conclusion,
  };
  return {
    ...base,
    markdown: buildQaMarkdown(base, issues, records, entities),
  };
}

export function buildQaEnrichedSheets(
  input: QaNarrativeInput,
  reportOverride?: QaNarrativeReport,
): XlsxSheetPayload[] {
  const report = reportOverride ?? buildQaNarrative(input);
  const issues = Array.isArray(input.issues) ? input.issues : [];
  const records = Array.isArray(input.repairRecords) ? input.repairRecords : [];
  const businessRules = Array.isArray(input.businessRules) ? input.businessRules : [];
  const entities = Array.isArray(input.entities) ? input.entities : [];
  const recordMap = latestRecordMap(records);
  const entityMap = new Map(entities.map(e => [e.handle, e]));

  const synthesisSheet: XlsxSheetPayload = {
    name: 'Synthèse narrative',
    rows: [
      { Paramètre: 'Document', Valeur: report.documentName },
      { Paramètre: 'Profil QA/QC', Valeur: report.profileName },
      { Paramètre: 'Source', Valeur: report.source === 'live' ? 'DWG AutoCAD actif' : 'Maquette Démo' },
      { Paramètre: 'Généré le', Valeur: formatDate(report.generatedAt) },
      { Paramètre: 'Score de conformité', Valeur: `${report.score}/100` },
      { Paramètre: 'Niveau de risque', Valeur: report.riskLabel },
      { Paramètre: 'Anomalies restantes', Valeur: report.counts.total },
      { Paramètre: 'Anomalies détectées', Valeur: report.totalDetected },
      { Paramètre: 'Réparations appliquées', Valeur: report.fixedCount },
      { Paramètre: 'Anomalies critique', Valeur: report.counts.critique },
      { Paramètre: 'Anomalies majeure', Valeur: report.counts.majeure },
      { Paramètre: 'Anomalies mineure', Valeur: report.counts.mineure },
      { Paramètre: 'Anomalies métier', Valeur: report.counts.businessIssues },
      { Paramètre: 'Règles métier actives', Valeur: businessRules.filter(r => r.enabled).length },
      { Paramètre: 'Résumé exécutif', Valeur: report.executiveSummary },
      { Paramètre: 'Conclusion', Valeur: report.conclusion },
    ],
  };

  const narrativeRows: Record<string, string | number>[] = [];
  for (const section of report.sections) {
    if (section.lines.length === 0) {
      narrativeRows.push({ Section: section.title, Contenu: '' });
    } else {
      for (const line of section.lines) narrativeRows.push({ Section: section.title, Contenu: line });
    }
  }
  const narrativeSheet: XlsxSheetPayload = { name: 'Rapport narratif', rows: narrativeRows };

  const anomalyRows: Record<string, string | number>[] = [];
  const enrichedIssueKeys = new Set(issues.map(i => issueKey(i.rule, i.handle)));
  for (const issue of issues) {
    const record = recordMap.get(issueKey(issue.rule, issue.handle));
    const entity = entityMap.get(issue.handle);
    const proof = record?.before ?? (entity ? captureEntityProof(entity) : null);
    anomalyRows.push({
      Règle: issue.rule,
      'Nom règle': issue.ruleName || (issue.source === 'business' ? 'Règle métier' : 'Profil QA'),
      Source: issue.source === 'business' ? 'Règle métier' : 'Profil QA',
      Handle: issue.handle,
      'Type entité': proof?.type || '',
      Calque: proof?.layer || '',
      X: proof?.x ?? '',
      Y: proof?.y ?? '',
      Sévérité: issue.severity,
      Description: issue.msg,
      Attendu: issue.expected,
      'Réel': issue.actual,
      Correction: issue.fix,
      Statut: statusFromRecord(record),
      'Preuve avant': formatEntityProofCompact(record?.before ?? proof),
      'Preuve après': formatEntityProofCompact(record?.after ?? proof),
      'Action preuve': record?.action || '',
    });
  }
  for (const record of records) {
    if (record.status !== 'fixed' || enrichedIssueKeys.has(issueKey(record.rule, record.handle))) continue;
    anomalyRows.push({
      Règle: record.rule,
      'Nom règle': record.ruleName || (record.source === 'live' ? 'DWG réel' : 'Profil QA'),
      Source: record.source === 'live' ? 'DWG réel' : 'Profil QA',
      Handle: record.handle,
      'Type entité': record.before?.type || '',
      Calque: record.before?.layer || '',
      X: record.before?.x ?? '',
      Y: record.before?.y ?? '',
      Sévérité: record.severity,
      Description: record.message,
      Attendu: record.expected,
      'Réel': record.actual,
      Correction: record.fix,
      Statut: statusFromRecord(record),
      'Preuve avant': formatEntityProofCompact(record.before),
      'Preuve après': formatEntityProofCompact(record.after),
      'Action preuve': record.action || '',
    });
  }
  const anomaliesSheet: XlsxSheetPayload = {
    name: 'Anomalies détaillées',
    rows: anomalyRows.length
      ? anomalyRows
      : [{ Règle: '—', 'Nom règle': 'Profil QA', Source: 'Profil QA', Handle: '—', Sévérité: 'Info', Description: 'Aucune anomalie détectée.', Statut: 'Conforme' }],
  };

  const repairRows: Record<string, string | number>[] = records.map(record => ({
    Date: formatDate(record.timestamp),
    Règle: record.rule,
    'Nom règle': record.ruleName || (record.source === 'live' ? 'DWG réel' : 'Profil QA'),
    Handle: record.handle,
    Sévérité: record.severity,
    Statut: statusFromRecord(record),
    Action: record.action,
    Description: record.message,
    Attendu: record.expected,
    'Réel': record.actual,
    Correction: record.fix,
    'Preuve avant': formatEntityProofCompact(record.before),
    'Preuve après': formatEntityProofCompact(record.after),
    Note: record.note || '',
    Source: record.source === 'live' ? 'DWG réel' : 'Démo',
    Document: record.documentName || report.documentName,
  }));
  const repairsSheet: XlsxSheetPayload = {
    name: 'Réparations & preuves',
    rows: repairRows.length
      ? repairRows
      : [{ Date: formatDate(report.generatedAt), Règle: '—', Handle: '—', Statut: 'Aucune', Action: 'Aucune réparation guidée enregistrée.', Note: 'Utilisez la réparation guidée dans QA Studio pour tracer les preuves avant/après.' }],
  };

  const recSheet: XlsxSheetPayload = {
    name: 'Recommandations',
    rows: report.recommendations.map(rec => ({
      Priorité: rec.priority,
      Titre: rec.title,
      Détail: rec.detail,
      Règle: rec.rule || '—',
    })),
  };

  const rulesSheet: XlsxSheetPayload = {
    name: 'Règles métier',
    rows: businessRules.length
      ? businessRules.map(rule => ({
        Code: rule.code,
        Règle: rule.sentence,
        Interprétation: describeBusinessRule(rule),
        Sévérité: rule.severity,
        Active: rule.enabled ? 'Oui' : 'Non',
        Paramètres: describeBusinessRuleParams(rule),
        'Créée le': formatDate(rule.createdAt),
      }))
      : [{ Code: '—', Règle: 'Aucune règle métier définie', Interprétation: '—', Sévérité: '—', Active: 'Non', Paramètres: '—', 'Créée le': formatDate(report.generatedAt) }],
  };

  return [synthesisSheet, narrativeSheet, anomaliesSheet, repairsSheet, recSheet, rulesSheet];
}

export interface BatchNarrativeIssue {
  rule: string;
  handle?: string;
  severity: string;
  msg: string;
  expected?: string;
  actual?: string;
  fix?: string;
  source?: string;
  ruleName?: string;
}

export interface BatchNarrativeRow {
  Fichier: string;
  Statut?: string;
  Score?: number;
  Anomalies?: number;
  Corrigées?: number;
  Modifiées?: number;
  Entités?: number;
  RésuméWorkflow?: string;
  Issues?: BatchNarrativeIssue[];
}

export interface BatchNarrativeMeta {
  folder: string;
  profileName: string;
  workflowName: string;
  generatedAt?: string;
}

export interface BatchNarrativeReport {
  title: string;
  generatedAt: string;
  scoreMoyen: number;
  riskLevel: NarrativeRiskLevel;
  riskLabel: string;
  narrative: string;
  findings: string[];
  recommendations: NarrativeRecommendation[];
  conclusion: string;
  sections: NarrativeSection[];
  markdown: string;
  counts: {
    files: number;
    fichiersConformes: number;
    fichiersAvecAnomalies: number;
    anomalies: number;
    corrigees: number;
    modifiees: number;
  };
}

export function buildBatchNarrative(
  rows: BatchNarrativeRow[],
  meta: BatchNarrativeMeta,
): BatchNarrativeReport {
  const generatedAt = meta.generatedAt || new Date().toISOString();
  const safeRows = Array.isArray(rows) ? rows : [];
  const files = safeRows.length;
  const scoreMoyen = files
    ? Math.max(0, Math.min(100, Math.round(safeRows.reduce((s, r) => s + Number(r.Score ?? 100), 0) / files)))
    : 0;
  const anomalies = safeRows.reduce((s, r) => s + Number(r.Anomalies ?? (r.Issues?.length ?? 0)), 0);
  const corrigees = safeRows.reduce((s, r) => s + Number(r.Corrigées ?? 0), 0);
  const modifiees = safeRows.reduce((s, r) => s + Number(r.Modifiées ?? 0), 0);
  const fichiersAvecAnomalies = safeRows.filter(r => Number(r.Anomalies ?? 0) > 0 || (r.Issues?.length ?? 0) > 0).length;
  const fichiersConformes = Math.max(0, files - fichiersAvecAnomalies);

  const issueMap = new Map<string, {
    rule: string; count: number; files: Set<string>; severity: string; msg: string; fix: string; expected?: string; actual?: string; source?: string; ruleName?: string;
  }>();
  const allIssueDtos: Array<{ file: string; issue: BatchNarrativeIssue }> = [];
  for (const row of safeRows) {
    for (const issue of row.Issues || []) {
      allIssueDtos.push({ file: row.Fichier, issue });
      const existing = issueMap.get(issue.rule);
      if (existing) {
        existing.count += 1;
        existing.files.add(row.Fichier);
        if (severityRank(issue.severity) < severityRank(existing.severity)) existing.severity = issue.severity;
        existing.fix = existing.fix || issue.fix || '';
      } else {
        issueMap.set(issue.rule, {
          rule: issue.rule,
          count: 1,
          files: new Set([row.Fichier]),
          severity: issue.severity || 'Mineure',
          msg: issue.msg || 'Anomalie QA',
          fix: issue.fix || 'Corriger l’anomalie',
          ...(issue.expected ? { expected: issue.expected } : {}),
          ...(issue.actual ? { actual: issue.actual } : {}),
          ...(issue.source ? { source: issue.source } : {}),
          ...(issue.ruleName ? { ruleName: issue.ruleName } : {}),
        });
      }
    }
  }
  const groups = [...issueMap.values()].sort((a, b) => (
    severityRank(a.severity) - severityRank(b.severity) || b.count - a.count || a.rule.localeCompare(b.rule)
  ));
  const critiqueCount = groups
    .filter(g => g.severity === 'Critique')
    .reduce((s, g) => s + g.count, 0);

  let riskLevel: NarrativeRiskLevel;
  if (files === 0) riskLevel = 'faible';
  else if (anomalies === 0) riskLevel = 'conforme';
  else if (critiqueCount >= 3 || scoreMoyen < 40) riskLevel = 'critique';
  else if (critiqueCount >= 1 || scoreMoyen < 65) riskLevel = 'élevé';
  else if (scoreMoyen < 85) riskLevel = 'modéré';
  else riskLevel = 'faible';
  const riskLabel = NARRATIVE_RISK_LABELS[riskLevel];

  const narrative = `Le traitement batch du dossier « ${meta.folder} » (workflow « ${meta.workflowName} », profil QA « ${meta.profileName} ») a analysé ${files} fichier(s) DWG le ${formatDate(generatedAt)}. Le score moyen de conformité est de ${scoreMoyen}/100, soit un niveau de risque « ${riskLabel} ». ${anomalies === 0
    ? `Aucune anomalie n’a été détectée sur les ${files} fichier(s) analysés.`
    : `${anomalies} anomalie(s) ont été relevées sur ${fichiersAvecAnomalies} fichier(s) ; ${corrigees} anomalie(s) ont été auto-corrigée(s) et ${modifiees} entité(s) modifiée(s) par le workflow. ${fichiersConformes} fichier(s) sont conformes sans anomalie.`}`;

  const findings: string[] = [];
  if (files === 0) {
    findings.push('Aucun fichier DWG n’a été analysé pour ce lot.');
  } else if (anomalies === 0) {
    findings.push(`Les ${files} fichier(s) DWG du lot sont conformes au profil « ${meta.profileName} ».`);
  } else {
    findings.push(`Sur ${files} fichier(s), ${fichiersConformes} sont sans anomalie et ${fichiersAvecAnomalies} présentent au moins une non-conformité (score moyen ${scoreMoyen}/100).`);
    for (const group of groups) {
      findings.push(`${group.rule}${group.ruleName ? ` (${group.ruleName})` : ''} : ${group.count} cas sur ${group.files.size} fichier(s) — ${group.msg}${group.fix ? ` (${group.fix})` : ''}.`);
    }
  }
  if (corrigees > 0) {
    findings.push(`${corrigees} anomalie(s) auto-corrigée(s) et ${modifiees} entité(s) modifiée(s) par le workflow ; vérifier les DWG de sortie.`);
  }

  const recommendations: NarrativeRecommendation[] = [];
  for (const group of groups) {
    recommendations.push({
      priority: priorityFor(group.severity, false),
      title: `Traiter ${group.count} anomalie(s) ${group.rule} sur ${group.files.size} fichier(s)`,
      detail: `${group.fix}. Fichiers concernés : ${[...group.files].slice(0, 6).join(', ')}${group.files.size > 6 ? '…' : ''}.`,
      rule: group.rule,
    });
  }
  if (corrigees > 0 || modifiees > 0) {
    recommendations.push({
      priority: 'P2',
      title: 'Contrôler les DWG modifiés par le batch',
      detail: `${corrigees} correction(s) automatique(s) et ${modifiees} modification(s) workflow ont été appliquées : relire les fichiers de sortie et archiver le rapport Excel enrichi.`,
    });
  }
  if (anomalies === 0) {
    recommendations.push({
      priority: 'P3',
      title: 'Archiver le rapport consolidé',
      detail: 'Conserver le rapport narratif et l’export Excel enrichi comme preuve de conformité du lot pour la livraison.',
    });
  }
  if (recommendations.length === 0) {
    recommendations.push({
      priority: 'P3',
      title: 'Archiver le rapport consolidé',
      detail: 'Conserver le rapport narratif et l’export Excel enrichi comme preuve de conformité du lot pour la livraison.',
    });
  }
  const priorityOrder: Record<NarrativePriority, number> = { P1: 0, P2: 1, P3: 2 };
  recommendations.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);

  let conclusion: string;
  if (files === 0) {
    conclusion = 'Aucun fichier à auditer : vérifier le dossier et la limite configurés, puis relancer le traitement batch.';
  } else if (anomalies === 0) {
    conclusion = `Le lot de ${files} fichier(s) est conforme au profil « ${meta.profileName} ». Aucune correction supplémentaire n’est requise.`;
  } else if (critiqueCount > 0) {
    conclusion = `${critiqueCount} anomalie(s) critique(s) et ${anomalies} anomalie(s) au total affectent le lot : traiter les fichiers prioritaires (recommandations P1) avant livraison.`;
  } else {
    conclusion = `${anomalies} anomalie(s) résiduelle(s) affectent ${fichiersAvecAnomalies} fichier(s). Appliquer le plan d’action P1/P2, relire les DWG corrigés puis relancer l’audit batch.`;
  }

  const fileLines = safeRows.slice(0, 60).map(r => (
    `${r.Fichier} — ${r.Statut || 'Analysé'} · score ${r.Score ?? 100}/100 · ${r.Anomalies ?? 0} anomalie(s) · ${r.Corrigées ?? 0} corrigée(s)`
  ));
  if (safeRows.length > 60) fileLines.push(`… ${safeRows.length - 60} fichier(s) supplémentaire(s) dans l’export Excel.`);
  const sections: NarrativeSection[] = [
    { title: 'Résumé exécutif', lines: [narrative] },
    { title: 'Constats clés', lines: findings },
    { title: 'Synthèse par fichier', lines: fileLines.length ? fileLines : ['Aucun fichier analysé.'] },
    { title: 'Plan d’action', lines: recommendations.map(r => `${r.priority} · ${r.title} — ${r.detail}${r.rule ? ` [${r.rule}]` : ''}`) },
    { title: 'Conclusion', lines: [conclusion] },
  ];

  const mdLines: string[] = [
    `# Rapport narratif Batch — ${meta.folder}`,
    '',
    `- **Workflow** : ${meta.workflowName}`,
    `- **Profil QA/QC** : ${meta.profileName}`,
    `- **Fichiers analysés** : ${files} (${fichiersConformes} conforme(s), ${fichiersAvecAnomalies} avec anomalie(s))`,
    `- **Score moyen** : ${scoreMoyen}/100 · **Risque** : ${riskLabel}`,
    `- **Anomalies** : ${anomalies} · **Auto-corrigées** : ${corrigees} · **Entités modifiées** : ${modifiees}`,
    `- **Généré le** : ${formatDate(generatedAt)}`,
    '',
  ];
  for (const section of sections) {
    mdLines.push(`## ${section.title}`, '');
    for (const line of section.lines) mdLines.push(`- ${line}`);
    mdLines.push('');
  }
  mdLines.push('## Détail des fichiers', '');
  mdLines.push('| Fichier | Statut | Score | Anomalies | Corrigées | Modifiées |');
  mdLines.push('|---|---|---|---|---|---|');
  if (safeRows.length === 0) {
    mdLines.push('| — | — | — | — | — | — |');
  } else {
    for (const row of safeRows) {
      mdLines.push(`| ${mdCell(row.Fichier)} | ${mdCell(row.Statut || '—')} | ${row.Score ?? 100} | ${row.Anomalies ?? 0} | ${row.Corrigées ?? 0} | ${row.Modifiées ?? 0} |`);
    }
  }
  if (allIssueDtos.length > 0) {
    mdLines.push('', '## Détail des anomalies', '');
    mdLines.push('| Fichier | Règle | Handle | Sévérité | Description | Attendu | Réel | Correction |');
    mdLines.push('|---|---|---|---|---|---|---|---|');
    for (const { file, issue } of allIssueDtos) {
      mdLines.push(`| ${mdCell(file)} | ${mdCell(issue.rule)} | ${mdCell(issue.handle || '—')} | ${mdCell(issue.severity)} | ${mdCell(issue.msg)} | ${mdCell(issue.expected || '—')} | ${mdCell(issue.actual || '—')} | ${mdCell(issue.fix || '—')} |`);
    }
  }
  mdLines.push('', `_Rapport généré localement par KJL AutoCAD Studio — ${formatDate(generatedAt)}._`);

  return {
    title: `Rapport narratif Batch — ${meta.folder}`,
    generatedAt,
    scoreMoyen,
    riskLevel,
    riskLabel,
    narrative,
    findings,
    recommendations,
    conclusion,
    sections,
    markdown: mdLines.join('\n'),
    counts: {
      files,
      fichiersConformes,
      fichiersAvecAnomalies,
      anomalies,
      corrigees,
      modifiees,
    },
  };
}

export function buildBatchNarrativeSheets(
  rows: BatchNarrativeRow[],
  meta: BatchNarrativeMeta,
  reportOverride?: BatchNarrativeReport,
): XlsxSheetPayload[] {
  const report = reportOverride ?? buildBatchNarrative(rows, meta);
  const narrativeRows: Record<string, string | number>[] = [];
  for (const section of report.sections) {
    if (section.lines.length === 0) {
      narrativeRows.push({ Section: section.title, Contenu: '' });
    } else {
      for (const line of section.lines) narrativeRows.push({ Section: section.title, Contenu: line });
    }
  }
  const narrativeSheet: XlsxSheetPayload = {
    name: 'Rapport narratif batch',
    rows: [
      { Section: 'Synthèse', Contenu: `Score moyen ${report.scoreMoyen}/100 · Risque ${report.riskLabel} · ${report.counts.files} fichier(s) · ${report.counts.anomalies} anomalie(s) · ${report.counts.corrigees} corrigée(s)` },
      ...narrativeRows,
    ],
  };
  const planRows: Record<string, string | number>[] = report.recommendations.length
    ? report.recommendations.map(rec => ({
      Priorité: rec.priority,
      Action: rec.title,
      Détail: rec.detail,
      Règle: rec.rule || '—',
    }))
    : [{ Priorité: 'P3', Action: 'Archiver le rapport', Détail: report.conclusion, Règle: '—' }];
  const planSheet: XlsxSheetPayload = { name: 'Plan d\'action batch', rows: planRows };
  return [narrativeSheet, planSheet];
}
