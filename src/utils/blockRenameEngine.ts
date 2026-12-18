/**
 * Moteur déterministe de renommage unitaire et par lot (Batch Rename) de blocs AutoCAD.
 * Pur TypeScript : validation stricte des règles de nommage AutoCAD, détection de segments récurrents,
 * extraction ciblée (motif / position / séparateur), chaînage de règles, résolution de collisions,
 * numérotation incrémentale, presets réutilisables et journal de traçabilité.
 */
import type { LiveBlockRow } from '../bridge/bridgeClient';

export type ExtractMode = 'none' | 'pattern' | 'slice' | 'separator';
export type CaseMode = 'none' | 'upper' | 'lower' | 'title';
export type NumberingMode = 'none' | 'onCollision' | 'all';

export interface ExtractRuleConfig {
  mode: ExtractMode;
  pattern: string;
  caseSensitive: boolean;
  sliceStart: number;
  sliceLength: number;
  separator: string;
  segmentIndex: number;
  prefix: string;
  suffix: string;
}

export interface ReplaceSegmentRule {
  id: string;
  find: string;
  replace: string;
  caseSensitive: boolean;
  enabled: boolean;
}

export interface NormalizeRuleConfig {
  trim: boolean;
  collapseSeparators: boolean;
  replaceSpacesWith: string;
  caseMode: CaseMode;
  stripIllegal: boolean;
}

export interface NumberingRuleConfig {
  mode: NumberingMode;
  start: number;
  step: number;
  pad: number;
  separator: string;
}

export interface BatchRenameConfig {
  extract: ExtractRuleConfig;
  globalPrefix: string;
  globalSuffix: string;
  replacements: ReplaceSegmentRule[];
  normalize: NormalizeRuleConfig;
  numbering: NumberingRuleConfig;
}

export interface RenameIssue {
  code: 'SYSTEM_BLOCK' | 'XREF_BLOCK' | 'EMPTY' | 'TOO_LONG' | 'ILLEGAL_CHARS' | 'COLLISION_EXISTING' | 'DUPLICATE_TARGET' | 'UNCHANGED';
  severity: 'error' | 'warn' | 'info';
  message: string;
}

export interface BatchRenamePreviewItem {
  oldName: string;
  newName: string;
  extractedMatch: string | null;
  changed: boolean;
  blocked: boolean;
  blockReason: string | null;
  issues: RenameIssue[];
  willRename: boolean;
}

export interface BatchRenamePreview {
  items: BatchRenamePreviewItem[];
  totalSelected: number;
  changedCount: number;
  readyCount: number;
  blockedCount: number;
  errorCount: number;
  collisionCount: number;
  canApply: boolean;
}

export interface BlockRenamePreset {
  id: string;
  name: string;
  description: string;
  builtin?: boolean;
  config: BatchRenameConfig;
  createdAt: string;
}

export interface BlockRenameLogEntry {
  id: string;
  timestamp: string;
  mode: 'live-commit' | 'live-dry-run' | 'demo';
  total: number;
  committed: boolean;
  pairs: { oldName: string; newName: string }[];
  note: string;
}

const PRESETS_KEY = 'kjl-block-rename-presets-v1';
const HISTORY_KEY = 'kjl-block-rename-history-v1';
const MAX_PRESETS = 30;
const MAX_HISTORY = 80;
export const ACAD_MAX_BLOCK_NAME_LEN = 255;

// Caractères strictement interdits par les tables de symboles AutoCAD : < > / \ " : ; ? * , = `
export const ACAD_ILLEGAL_CHARS_LIST = ['<', '>', '/', '\\', '"', ':', ';', '?', '*', ',', '=', '`'];
const ACAD_ILLEGAL_CHAR_SET = new Set(ACAD_ILLEGAL_CHARS_LIST);

export const DEFAULT_BATCH_RENAME_CONFIG: BatchRenameConfig = {
  extract: {
    mode: 'none',
    pattern: '',
    caseSensitive: false,
    sliceStart: 0,
    sliceLength: 3,
    separator: '-',
    segmentIndex: 0,
    prefix: '',
    suffix: '',
  },
  globalPrefix: '',
  globalSuffix: '',
  replacements: [
    { id: 'rep-1', find: '', replace: '', caseSensitive: false, enabled: true },
  ],
  normalize: {
    trim: true,
    collapseSeparators: false,
    replaceSpacesWith: '',
    caseMode: 'none',
    stripIllegal: false,
  },
  numbering: {
    mode: 'none',
    start: 1,
    step: 1,
    pad: 2,
    separator: '_',
  },
};

export const BUILTIN_RENAME_PRESETS: BlockRenamePreset[] = [
  {
    id: 'preset-prefix-std',
    name: 'Normalisation MAJUSCULES + "_" ',
    description: 'Supprime les espaces (remplacés par "_") et passe en majuscules CAO.',
    builtin: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    config: {
      ...DEFAULT_BATCH_RENAME_CONFIG,
      normalize: { trim: true, collapseSeparators: true, replaceSpacesWith: '_', caseMode: 'upper', stripIllegal: true },
    },
  },
  {
    id: 'preset-extract-prefix',
    name: 'Enrichir préfixe avant "-"',
    description: 'Extrait le 1er segment séparé par "-" et lui ajoute un suffixe ciblé.',
    builtin: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    config: {
      ...DEFAULT_BATCH_RENAME_CONFIG,
      extract: {
        mode: 'separator',
        pattern: '',
        caseSensitive: false,
        sliceStart: 0,
        sliceLength: 3,
        separator: '-',
        segmentIndex: 0,
        prefix: '',
        suffix: '_V2',
      },
    },
  },
  {
    id: 'preset-clean-old',
    name: 'Remplacer "OLD_" → "STD_"',
    description: 'Remplace un segment récurrent obsolète sur tout le lot.',
    builtin: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    config: {
      ...DEFAULT_BATCH_RENAME_CONFIG,
      replacements: [{ id: 'rep-1', find: 'OLD_', replace: 'STD_', caseSensitive: false, enabled: true }],
    },
  },
];

export function cloneRenameConfig(cfg: BatchRenameConfig): BatchRenameConfig {
  return JSON.parse(JSON.stringify(cfg)) as BatchRenameConfig;
}

export function isSystemOrAnonymousBlockName(name: string, isXref = false): { blocked: boolean; reason: string | null; code?: 'SYSTEM_BLOCK' | 'XREF_BLOCK' } {
  const n = (name || '').trim();
  if (isXref || n.includes('|')) {
    return { blocked: true, reason: 'Référence externe (XREF) non renommable directement.', code: 'XREF_BLOCK' };
  }
  if (/^\*?Model_Space$/i.test(n) || /^\*?Paper_Space\d*$/i.test(n)) {
    return { blocked: true, reason: 'Espace système AutoCAD (*Model_Space / *Paper_Space) protégé.', code: 'SYSTEM_BLOCK' };
  }
  if (n.startsWith('*')) {
    return { blocked: true, reason: 'Bloc anonyme/système (*...) protégé par AutoCAD.', code: 'SYSTEM_BLOCK' };
  }
  return { blocked: false, reason: null };
}

export function findIllegalBlockChars(name: string): string[] {
  const found: string[] = [];
  for (let i = 0; i < name.length; i++) {
    const ch = name[i];
    const code = name.charCodeAt(i);
    if (code < 32 || ch === '|' || ACAD_ILLEGAL_CHAR_SET.has(ch)) {
      const label = code < 32 ? `ASCII(${code})` : ch;
      if (!found.includes(label)) found.push(label);
    }
  }
  return found;
}

export function sanitizeAcadBlockName(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    const code = raw.charCodeAt(i);
    if (code < 32 || ch === '|' || ACAD_ILLEGAL_CHAR_SET.has(ch)) {
      out += '_';
    } else {
      out += ch;
    }
  }
  out = out.trim();
  if (out.startsWith('*')) out = out.replace(/^\*+/, '');
  return out.slice(0, ACAD_MAX_BLOCK_NAME_LEN);
}

export function validateNewBlockName(name: string): RenameIssue[] {
  const issues: RenameIssue[] = [];
  if (!name || !name.trim()) {
    issues.push({ code: 'EMPTY', severity: 'error', message: 'Le nouveau nom ne peut pas être vide.' });
    return issues;
  }
  if (name !== name.trim()) {
    issues.push({ code: 'ILLEGAL_CHARS', severity: 'error', message: 'Espaces de début ou de fin non autorisés dans une table de symboles.' });
  }
  if (name.length > ACAD_MAX_BLOCK_NAME_LEN) {
    issues.push({ code: 'TOO_LONG', severity: 'error', message: `Longueur ${name.length} > ${ACAD_MAX_BLOCK_NAME_LEN} caractères max AutoCAD.` });
  }
  if (name.trim().startsWith('*')) {
    issues.push({ code: 'SYSTEM_BLOCK', severity: 'error', message: 'Un nom de bloc utilisateur ne peut pas commencer par "*".' });
  }
  const bad = findIllegalBlockChars(name);
  if (bad.length > 0) {
    issues.push({
      code: 'ILLEGAL_CHARS',
      severity: 'error',
      message: `Caractère(s) interdit(s) AutoCAD : ${bad.join(' ')}`,
    });
  }
  return issues;
}

/**
 * Détecte les segments récurrents (préfixes, tokens entre séparateurs ou sous-chaînes)
 * apparaissant dans au moins 2 blocs distincts du lot.
 */
export function detectRecurringSegments(blockNames: string[], maxResults = 8): { segment: string; count: number }[] {
  const editable = blockNames.filter(n => !isSystemOrAnonymousBlockName(n).blocked);
  if (editable.length < 2) return [];
  const freq = new Map<string, number>();

  for (const name of editable) {
    const localSeen = new Set<string>();
    const tokens = name.split(/[-_.\s]+/).filter(t => t.length >= 2);
    for (const tok of tokens) localSeen.add(tok);

    // Capturer aussi les préfixes avec séparateur ex: "PT-", "OLD_"
    const sepMatches = name.matchAll(/[A-Za-z0-9]+[-_.]/g);
    for (const m of sepMatches) {
      if (m[0].length >= 2) localSeen.add(m[0]);
    }
    const sufMatches = name.matchAll(/[-_.][A-Za-z0-9]+/g);
    for (const m of sufMatches) {
      if (m[0].length >= 2) localSeen.add(m[0]);
    }

    for (const candidate of localSeen) {
      freq.set(candidate, (freq.get(candidate) || 0) + 1);
    }
  }

  return Array.from(freq.entries())
    .filter(([, count]) => count >= 2)
    .map(([segment, count]) => ({ segment, count }))
    .sort((a, b) => (b.count * 10 + b.segment.length) - (a.count * 10 + a.segment.length))
    .slice(0, maxResults);
}

/** Extrait la sous-chaîne ciblée et applique préfixe + suffixe uniquement sur cette portion. */
export function applyExtractionTransform(name: string, rule: ExtractRuleConfig): { result: string; matched: string | null } {
  if (!rule || rule.mode === 'none') return { result: name, matched: null };
  let start = -1;
  let end = -1;

  if (rule.mode === 'pattern') {
    const pat = rule.pattern || '';
    if (!pat) return { result: name, matched: null };
    const hay = rule.caseSensitive ? name : name.toLowerCase();
    const needle = rule.caseSensitive ? pat : pat.toLowerCase();
    start = hay.indexOf(needle);
    if (start >= 0) end = start + pat.length;
  } else if (rule.mode === 'slice') {
    const len = Math.max(0, Math.floor(Number(rule.sliceLength) || 0));
    if (len <= 0) return { result: name, matched: null };
    const rawIdx = Math.floor(Number(rule.sliceStart) || 0);
    const s = rawIdx < 0 ? Math.max(0, name.length + rawIdx) : Math.min(name.length, rawIdx);
    const e = Math.min(name.length, s + len);
    if (e > s) {
      start = s;
      end = e;
    }
  } else if (rule.mode === 'separator') {
    const sep = rule.separator;
    if (!sep) return { result: name, matched: null };
    const ranges: { s: number; e: number }[] = [];
    let cursor = 0;
    while (cursor <= name.length) {
      const idx = name.indexOf(sep, cursor);
      if (idx < 0) {
        ranges.push({ s: cursor, e: name.length });
        break;
      }
      ranges.push({ s: cursor, e: idx });
      cursor = idx + sep.length;
    }
    const targetIdx = rule.segmentIndex < 0 ? ranges.length + rule.segmentIndex : rule.segmentIndex;
    if (targetIdx >= 0 && targetIdx < ranges.length) {
      const r = ranges[targetIdx];
      if (r.e > r.s) {
        start = r.s;
        end = r.e;
      }
    }
  }

  if (start < 0 || end <= start) return { result: name, matched: null };
  const matched = name.slice(start, end);
  const transformed = `${rule.prefix || ''}${matched}${rule.suffix || ''}`;
  return {
    result: name.slice(0, start) + transformed + name.slice(end),
    matched,
  };
}

function replaceAllLiteral(input: string, find: string, replaceWith: string, caseSensitive: boolean): string {
  if (!find) return input;
  if (caseSensitive) return input.split(find).join(replaceWith);
  const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return input.replace(new RegExp(escaped, 'gi'), () => replaceWith);
}

function toTitleCaseSegment(input: string): string {
  return input.replace(/[A-Za-zÀ-ÖØ-öø-ÿ]+/g, word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase());
}

/**
 * Pipeline déterministe sur un nom de bloc :
 * 1. Extraction + Préfixe/Suffixe ciblé
 * 2. Préfixe/Suffixe global
 * 3. Chaîne de remplacements
 * 4. Normalisation
 */
export function transformBlockName(oldName: string, config: BatchRenameConfig): { candidate: string; extractedMatch: string | null } {
  const { result: afterExtract, matched } = applyExtractionTransform(oldName, config.extract);
  let cur = `${config.globalPrefix || ''}${afterExtract}${config.globalSuffix || ''}`;

  for (const rep of config.replacements || []) {
    if (!rep.enabled || !rep.find) continue;
    cur = replaceAllLiteral(cur, rep.find, rep.replace ?? '', rep.caseSensitive);
  }

  const norm = config.normalize;
  if (norm) {
    if (norm.replaceSpacesWith) {
      cur = cur.replace(/\s+/g, norm.replaceSpacesWith);
    }
    if (norm.collapseSeparators) {
      cur = cur.replace(/_+/g, '_').replace(/-+/g, '-').replace(/\.+/g, '.');
      cur = cur.replace(/^[-_.\s]+|[-_.\s]+$/g, '');
    }
    if (norm.trim) {
      cur = cur.trim();
    }
    if (norm.caseMode === 'upper') cur = cur.toUpperCase();
    else if (norm.caseMode === 'lower') cur = cur.toLowerCase();
    else if (norm.caseMode === 'title') cur = toTitleCaseSegment(cur);
    if (norm.stripIllegal) {
      cur = sanitizeAcadBlockName(cur);
    }
  }

  return { candidate: cur, extractedMatch: matched };
}

function formatSeq(num: number, pad: number): string {
  const n = Math.max(0, Math.floor(num));
  const p = Math.max(1, Math.min(8, Math.floor(pad || 1)));
  return String(n).padStart(p, '0');
}

export function buildBatchRenamePreview(
  allBlocks: Pick<LiveBlockRow, 'name' | 'isXref'>[],
  selectedNames: string[],
  config: BatchRenameConfig,
  overrides: Record<string, string> = {},
): BatchRenamePreview {
  const selectedSet = new Set(selectedNames);
  const targetRows = allBlocks.filter(b => selectedSet.has(b.name));

  // Étape 1 : transformation déterministe (ou override manuel) pour chaque bloc sélectionné
  const draft = targetRows.map(row => {
    const sys = isSystemOrAnonymousBlockName(row.name, Boolean(row.isXref));
    if (sys.blocked) {
      return {
        oldName: row.name,
        rawTarget: row.name,
        extractedMatch: null as string | null,
        blocked: true,
        blockReason: sys.reason,
        sysCode: sys.code || 'SYSTEM_BLOCK',
      };
    }
    const { candidate, extractedMatch } = transformBlockName(row.name, config);
    const overridden = overrides[row.name] !== undefined ? overrides[row.name] : candidate;
    return {
      oldName: row.name,
      rawTarget: overridden,
      extractedMatch,
      blocked: false,
      blockReason: null as string | null,
      sysCode: null as 'SYSTEM_BLOCK' | 'XREF_BLOCK' | null,
    };
  });

  // Tous les blocs qui conserveront leur nom actuel (non sélectionnés ou bloqués ou inchangés)
  const fixedLower = new Set<string>();
  const draftOldSet = new Set(draft.filter(d => !d.blocked).map(d => d.oldName));
  for (const b of allBlocks) {
    if (!draftOldSet.has(b.name)) {
      fixedLower.add(b.name.toLowerCase());
    }
  }

  // Étape 2 : numérotation optionnelle
  const numCfg = config.numbering || { mode: 'none', start: 1, step: 1, pad: 2, separator: '_' };
  const sepSafe = findIllegalBlockChars(numCfg.separator || '_').length === 0 ? (numCfg.separator ?? '_') : '_';
  let seq = Math.max(0, Math.floor(Number(numCfg.start) || 1));
  const step = Math.max(1, Math.floor(Number(numCfg.step) || 1));

  const allocatedTargets = new Set<string>(fixedLower);
  const itemsDraft = draft.map(item => {
    if (item.blocked) {
      return { ...item, newName: item.oldName };
    }
    let nextName = item.rawTarget;
    const isModified = nextName !== item.oldName;
    if (numCfg.mode === 'all' && nextName.trim()) {
      nextName = `${nextName}${sepSafe}${formatSeq(seq, numCfg.pad)}`;
      seq += step;
    } else if (numCfg.mode === 'onCollision' && isModified && nextName.trim()) {
      const low = nextName.toLowerCase();
      if (allocatedTargets.has(low)) {
        let candidateNum = `${nextName}${sepSafe}${formatSeq(seq, numCfg.pad)}`;
        while (allocatedTargets.has(candidateNum.toLowerCase())) {
          seq += step;
          candidateNum = `${nextName}${sepSafe}${formatSeq(seq, numCfg.pad)}`;
        }
        nextName = candidateNum;
        seq += step;
      }
    }
    allocatedTargets.add(nextName.toLowerCase());
    return { ...item, newName: nextName };
  });

  // Étape 3 : validation complète & collisions globales / internes
  const targetFreq = new Map<string, number>();
  for (const it of itemsDraft) {
    if (it.blocked) continue;
    const k = it.newName.toLowerCase();
    targetFreq.set(k, (targetFreq.get(k) || 0) + 1);
  }

  let changedCount = 0;
  let readyCount = 0;
  let blockedCount = 0;
  let errorCount = 0;
  let collisionCount = 0;

  const items: BatchRenamePreviewItem[] = itemsDraft.map(it => {
    const issues: RenameIssue[] = [];
    if (it.blocked) {
      blockedCount++;
      issues.push({
        code: it.sysCode || 'SYSTEM_BLOCK',
        severity: 'warn',
        message: it.blockReason || 'Bloc protégé.',
      });
      return {
        oldName: it.oldName,
        newName: it.oldName,
        extractedMatch: null,
        changed: false,
        blocked: true,
        blockReason: it.blockReason,
        issues,
        willRename: false,
      };
    }

    const changed = it.newName !== it.oldName;
    if (changed) {
      changedCount++;
      issues.push(...validateNewBlockName(it.newName));
      const key = it.newName.toLowerCase();
      if (fixedLower.has(key)) {
        collisionCount++;
        issues.push({
          code: 'COLLISION_EXISTING',
          severity: 'error',
          message: `Collision : le bloc "${it.newName}" existe déjà dans le dessin.`,
        });
      }
      if ((targetFreq.get(key) || 0) > 1) {
        collisionCount++;
        issues.push({
          code: 'DUPLICATE_TARGET',
          severity: 'error',
          message: `Doublon dans le lot vers "${it.newName}".`,
        });
      }
    } else {
      issues.push({ code: 'UNCHANGED', severity: 'info', message: 'Inchangé.' });
    }

    const hasErr = issues.some(iss => iss.severity === 'error');
    if (hasErr) errorCount++;
    const willRename = changed && !hasErr;
    if (willRename) readyCount++;

    return {
      oldName: it.oldName,
      newName: it.newName,
      extractedMatch: it.extractedMatch,
      changed,
      blocked: false,
      blockReason: null,
      issues,
      willRename,
    };
  });

  return {
    items,
    totalSelected: items.length,
    changedCount,
    readyCount,
    blockedCount,
    errorCount,
    collisionCount,
    canApply: readyCount > 0 && errorCount === 0,
  };
}

/* ==================== Presets & Traçabilité ==================== */
export function loadRenamePresets(storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null): BlockRenamePreset[] {
  try {
    const raw = storage?.getItem(PRESETS_KEY);
    if (!raw) return BUILTIN_RENAME_PRESETS;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return BUILTIN_RENAME_PRESETS;
    const custom = parsed.filter((p): p is BlockRenamePreset => Boolean(
      p && typeof p === 'object' && typeof (p as BlockRenamePreset).id === 'string' && typeof (p as BlockRenamePreset).name === 'string' && (p as BlockRenamePreset).config && !(p as BlockRenamePreset).builtin,
    ));
    return [...BUILTIN_RENAME_PRESETS, ...custom.slice(0, MAX_PRESETS)];
  } catch {
    return BUILTIN_RENAME_PRESETS;
  }
}

export function saveCustomRenamePresets(presets: BlockRenamePreset[], storage: Pick<Storage, 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null): void {
  try {
    const custom = presets.filter(p => !p.builtin).slice(0, MAX_PRESETS);
    storage?.setItem(PRESETS_KEY, JSON.stringify(custom));
  } catch { /* ignore quota */ }
}

export function loadRenameHistory(storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null): BlockRenameLogEntry[] {
  try {
    const raw = storage?.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((e): e is BlockRenameLogEntry => Boolean(
      e && typeof e === 'object' && typeof (e as BlockRenameLogEntry).id === 'string' && Array.isArray((e as BlockRenameLogEntry).pairs),
    )).slice(0, MAX_HISTORY);
  } catch {
    return [];
  }
}

export function appendRenameHistory(
  current: BlockRenameLogEntry[],
  entry: Omit<BlockRenameLogEntry, 'id' | 'timestamp'>,
  storage: Pick<Storage, 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): BlockRenameLogEntry[] {
  const full: BlockRenameLogEntry = {
    ...entry,
    id: 'ren_' + Math.random().toString(36).slice(2, 10),
    timestamp: new Date().toISOString(),
  };
  const next = [full, ...current].slice(0, MAX_HISTORY);
  try {
    storage?.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch { /* ignore quota */ }
  return next;
}

export function clearRenameHistory(storage: Pick<Storage, 'removeItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null): BlockRenameLogEntry[] {
  try {
    storage?.removeItem(HISTORY_KEY);
  } catch { /* ignore */ }
  return [];
}
