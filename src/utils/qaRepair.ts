import type { CadEnt } from '../catalog';
import type { QaIssue, QaProfile } from './qaEngine';

export type QaRepairStatus = 'fixed' | 'skipped' | 'manual' | 'failed';
export type QaRepairSource = 'demo' | 'live';

export interface QaEntityProof {
  handle: string;
  type: string;
  layer: string;
  x: number;
  y: number;
  z?: number;
  text?: string;
  mark?: string;
  block?: string;
  length?: number;
  area?: number;
  hText?: number;
}

export interface QaRepairRecord {
  id: string;
  timestamp: string;
  rule: string;
  ruleName?: string;
  ruleId?: string;
  evidenceId?: string;
  handle: string;
  severity: QaIssue['severity'];
  message: string;
  expected: string;
  actual: string;
  fix: string;
  status: QaRepairStatus;
  action: string;
  before: QaEntityProof | null;
  after: QaEntityProof | null;
  note?: string;
  source: QaRepairSource;
  documentName?: string;
}

export interface QaRepairMeta {
  source: QaRepairSource;
  documentName?: string;
  note?: string;
}

export interface QaRepairApplyResult {
  entities: CadEnt[];
  record: QaRepairRecord;
  changed: boolean;
}

let repairSeq = 0;

function nextRepairId(): string {
  repairSeq += 1;
  return `rep_${Date.now().toString(36)}_${repairSeq.toString(36)}`;
}

function roundCoord(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 1000) / 1000;
}

export function captureEntityProof(entity: CadEnt): QaEntityProof {
  const proof: QaEntityProof = {
    handle: String(entity.handle ?? ''),
    type: String(entity.type ?? ''),
    layer: String(entity.layer ?? ''),
    x: roundCoord(Number(entity.x ?? 0)),
    y: roundCoord(Number(entity.y ?? 0)),
  };
  if (entity.z !== undefined && Number.isFinite(Number(entity.z))) proof.z = roundCoord(Number(entity.z));
  if (entity.text !== undefined) proof.text = String(entity.text);
  if (entity.mark !== undefined) proof.mark = String(entity.mark);
  if (entity.block !== undefined) proof.block = String(entity.block);
  if (entity.length !== undefined && Number.isFinite(Number(entity.length))) proof.length = roundCoord(Number(entity.length));
  if (entity.area !== undefined && Number.isFinite(Number(entity.area))) proof.area = roundCoord(Number(entity.area));
  if (entity.hText !== undefined && Number.isFinite(Number(entity.hText))) proof.hText = roundCoord(Number(entity.hText));
  return proof;
}

export function formatEntityProof(proof: QaEntityProof | null): string {
  if (!proof) return '—';
  const parts = [
    `#${proof.handle}`,
    proof.type || '?',
    `calque ${proof.layer || '?'}`,
    `(${proof.x}; ${proof.y})`,
  ];
  if (proof.text !== undefined) parts.push(`texte « ${proof.text || '(vide)'} »`);
  if (proof.block !== undefined) parts.push(`bloc ${proof.block || '?'}`);
  if (proof.mark !== undefined) parts.push(`MARK=${proof.mark || '(vide)'}`);
  if (proof.hText !== undefined) parts.push(`h=${proof.hText} mm`);
  if (proof.length !== undefined) parts.push(`L=${proof.length}`);
  if (proof.area !== undefined) parts.push(`A=${proof.area}`);
  return parts.join(' · ');
}

export function formatEntityProofCompact(proof: QaEntityProof | null): string {
  if (!proof) return '';
  const fields: string[] = [];
  const order: Array<keyof QaEntityProof> = [
    'handle', 'type', 'layer', 'x', 'y', 'z', 'text', 'block', 'mark', 'hText', 'length', 'area',
  ];
  for (const key of order) {
    const value = proof[key];
    if (value === undefined) continue;
    fields.push(`${key}=${typeof value === 'string' ? value : JSON.stringify(value)}`);
  }
  return fields.join(' | ');
}

export function resolveRepairLayer(issue: Pick<QaIssue, 'rule' | 'repairLayer'>, profile: Pick<QaProfile, 'fallbackLayer'>): string | null {
  const direct = String(issue.repairLayer ?? '').trim();
  if (direct) return direct;
  if (issue.rule === 'QA-01' || issue.rule === 'QA-02') {
    return String(profile.fallbackLayer || 'STRUCTURE').trim() || 'STRUCTURE';
  }
  return null;
}

export function isGuidedRepairSupported(
  issue: Pick<QaIssue, 'rule' | 'repairLayer'>,
  profile: Pick<QaProfile, 'fallbackLayer'>,
): boolean {
  return Boolean(resolveRepairLayer(issue, profile));
}

function makeRecord(
  issue: QaIssue,
  before: QaEntityProof | null,
  after: QaEntityProof | null,
  status: QaRepairStatus,
  action: string,
  meta: QaRepairMeta,
): QaRepairRecord {
  return {
    id: nextRepairId(),
    timestamp: new Date().toISOString(),
    rule: issue.rule,
    ...(issue.ruleName ? { ruleName: issue.ruleName } : {}),
    ...(issue.ruleId ? { ruleId: issue.ruleId } : {}),
    handle: issue.handle,
    severity: issue.severity,
    message: issue.msg,
    expected: issue.expected,
    actual: issue.actual,
    fix: issue.fix,
    status,
    action,
    before,
    after,
    ...(meta.note ? { note: meta.note } : {}),
    source: meta.source,
    ...(meta.documentName ? { documentName: meta.documentName } : {}),
  };
}

export function buildManualRepairRecord(
  issue: QaIssue,
  entities: CadEnt[],
  meta: QaRepairMeta,
  reason = 'Correction manuelle requise (aucune réparation guidée automatique disponible)',
): QaRepairRecord {
  const entity = entities.find(e => e.handle === issue.handle);
  const proof = entity ? captureEntityProof(entity) : null;
  return makeRecord(issue, proof, proof, 'manual', 'Correction manuelle', {
    ...meta,
    note: meta.note || `${reason} — ${issue.fix}`,
  });
}

export function buildSkippedRepairRecord(
  issue: QaIssue,
  entities: CadEnt[],
  meta: QaRepairMeta,
  reason = 'Anomalie ignorée par l’opérateur',
): QaRepairRecord {
  const entity = entities.find(e => e.handle === issue.handle);
  const proof = entity ? captureEntityProof(entity) : null;
  return makeRecord(issue, proof, proof, 'skipped', 'Ignorée', {
    ...meta,
    note: meta.note || reason,
  });
}

export function applyGuidedRepair(
  entities: CadEnt[],
  issue: QaIssue,
  profile: Pick<QaProfile, 'fallbackLayer'>,
  meta: QaRepairMeta,
): QaRepairApplyResult {
  const index = entities.findIndex(e => e.handle === issue.handle);
  if (index < 0) {
    const record = makeRecord(issue, null, null, 'failed', 'Entité introuvable', {
      ...meta,
      note: meta.note || `Handle ${issue.handle} absent de la capture courante`,
    });
    return { entities, record, changed: false };
  }
  const current = entities[index];
  const before = captureEntityProof(current);
  const targetLayer = resolveRepairLayer(issue, profile);

  if (!targetLayer) {
    const record = makeRecord(issue, before, before, 'manual', 'Correction manuelle', {
      ...meta,
      note: meta.note || `Aucune cible automatique — ${issue.fix}`,
    });
    return { entities, record, changed: false };
  }

  if (String(current.layer || '').trim().toLowerCase() === targetLayer.toLowerCase()) {
    const record = makeRecord(issue, before, before, 'skipped', 'Aucune modification', {
      ...meta,
      note: meta.note || `L’entité est déjà sur le calque cible ${targetLayer}`,
    });
    return { entities, record, changed: false };
  }

  const updated: CadEnt = { ...current, layer: targetLayer };
  const nextEntities = entities.map((e, idx) => (idx === index ? updated : e));
  const after = captureEntityProof(updated);
  const record = makeRecord(issue, before, after, 'fixed', `CHANGE_LAYER → ${targetLayer}`, {
    ...meta,
    note: meta.note || `Calque modifié : ${before.layer} → ${after.layer}`,
  });
  return { entities: nextEntities, record, changed: true };
}

export function buildCommittedRepairRecord(
  issue: QaIssue,
  profile: Pick<QaProfile, 'fallbackLayer'>,
  entities: CadEnt[],
  meta: QaRepairMeta,
): QaRepairRecord | null {
  const targetLayer = resolveRepairLayer(issue, profile);
  if (!targetLayer) return null;
  const current = entities.find(e => e.handle === issue.handle);
  const before = current ? captureEntityProof(current) : null;
  const after: QaEntityProof | null = before ? { ...before, layer: targetLayer } : null;
  return makeRecord(issue, before, after, 'fixed', `CHANGE_LAYER → ${targetLayer}`, {
    ...meta,
    note: meta.note || `Correction commitée dans AutoCAD${before ? ` : ${before.layer} → ${targetLayer}` : ` (calque cible ${targetLayer})`}`,
  });
}

export function summarizeRepairRecords(records: QaRepairRecord[]): {
  total: number;
  fixed: number;
  skipped: number;
  manual: number;
  failed: number;
} {
  const summary = { total: records.length, fixed: 0, skipped: 0, manual: 0, failed: 0 };
  for (const record of records) {
    summary[record.status] += 1;
  }
  return summary;
}

export function formatRepairRecordLine(record: QaRepairRecord): string {
  const statusLabel: Record<QaRepairStatus, string> = {
    fixed: 'CORRIGÉ',
    skipped: 'IGNORÉ',
    manual: 'MANUEL',
    failed: 'ÉCHEC',
  };
  const before = record.before ? formatEntityProof(record.before) : '—';
  const after = record.after ? formatEntityProof(record.after) : '—';
  return `[${statusLabel[record.status]}] ${record.rule} #${record.handle} — ${record.action} · avant: ${before} · après: ${after}`;
}
