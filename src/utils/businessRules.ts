import type { CadEnt } from '../catalog';
import { matchesCadPattern } from './cadPattern';
import type { QaIssue, QaSeverity } from './qaEngine';

export type BusinessRuleKind =
  | 'forbidden-layer'
  | 'required-layer'
  | 'text-min-height'
  | 'mark-required'
  | 'no-zero-length'
  | 'no-empty-text'
  | 'out-of-bounds'
  | 'no-duplicates';

export interface BusinessRuleParams {
  layer?: string;
  entityType?: string;
  minHeight?: number;
  blockPrefix?: string;
  markName?: string;
  maxX?: number;
  maxY?: number;
  tolerance?: number;
  targetLayer?: string;
}

export interface BusinessRule {
  id: string;
  code: string;
  sentence: string;
  name: string;
  kind: BusinessRuleKind;
  params: BusinessRuleParams;
  severity: QaSeverity;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessRuleDraft {
  kind: BusinessRuleKind;
  params: BusinessRuleParams;
  severity: QaSeverity;
  name: string;
  interpretation: string;
  fix: string;
}

export interface BusinessRuleParseResult {
  ok: boolean;
  draft?: BusinessRuleDraft;
  error?: string;
}

export interface ParseBusinessRuleOptions {
  fallbackLayer?: string;
  boundsMaxX?: number;
  boundsMaxY?: number;
}

export const BUSINESS_RULES_STORAGE_KEY = 'kjl-business-rules-v1';
export const MAX_BUSINESS_RULES = 40;

const SEVERITIES: QaSeverity[] = ['Critique', 'Majeure', 'Mineure', 'Info'];
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const STOPWORDS = new Set([
  'le', 'la', 'les', 'un', 'une', 'des', 'de', 'du', 'au', 'aux', 'sur', 'dans', 'et', 'ou',
  'a', 'avec', 'sans', 'pour', 'par', 'en', 'est', 'sont', 'doit', 'doivent', 'etre', 'avoir',
  'aucun', 'aucune', 'tous', 'toutes', 'tout', 'toute', 'entite', 'entites', 'element', 'elements',
  'objet', 'objets', 'calque', 'calques', 'texte', 'textes', 'annotation', 'annotations',
  'bloc', 'blocs', 'ligne', 'lignes', 'polyligne', 'polylignes', 'attribut', 'mark',
  'obligatoire', 'obligatoires', 'requis', 'requise', 'manquant', 'renseigne', 'critique',
  'majeure', 'majeur', 'mineure', 'mineur', 'info', 'interdire', 'interdit', 'interdite',
  'exclure', 'bannir', 'pas', 'ne', 'ni', 'sur', 'minimum', 'minimale', 'minimal', 'vide', 'vides',
  'longueur', 'nulle', 'zero', 'limites', 'limite', 'bornes', 'dessin', 'plan', 'hors', 'depasser',
  'prefixe', 'commencant', 'nomme', 'nommes', 'ayant', 'seulement', 'uniquement', 'mesurer',
]);

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalize(value: string): string {
  return stripAccents(String(value ?? '')).toLowerCase().replace(/\s+/g, ' ').trim();
}

function parseNumber(value: string): number {
  return Number(String(value).replace(',', '.'));
}

const LAYER_STOPWORDS = new Set([
  'le', 'la', 'les', 'un', 'une', 'des', 'de', 'du', 'au', 'aux', 'sur', 'dans', 'et', 'ou',
  'a', 'avec', 'sans', 'pour', 'par', 'en', 'est', 'sont', 'doit', 'doivent', 'etre', 'avoir',
  'aucun', 'aucune', 'tous', 'toutes', 'tout', 'toute', 'entite', 'entites', 'element', 'elements',
  'objet', 'objets', 'calque', 'calques', 'interdire', 'interdit', 'interdite', 'exclure', 'bannir',
  'pas', 'ne', 'ni', 'prefixe', 'commencant', 'nomme', 'nommes', 'ayant', 'seulement', 'uniquement',
]);

function isSafeLayerToken(token: string): boolean {
  if (!token || token.length > 64) return false;
  if (!/^[A-Za-z0-9_.\-$]+$/.test(token)) return false;
  if (token !== '0' && /^[\d.,]+$/.test(token)) return false;
  return !LAYER_STOPWORDS.has(normalize(token));
}

function extractLayer(raw: string): string | undefined {
  const patterns = [
    /\bcalque\s*[:=]?\s*[«"']?([A-Za-z0-9_.\-$]+)/i,
    /\bsur\s+[«"']?([A-Za-z0-9_.\-$]+)/i,
    /\b(?:interdire|interdit|interdite|exclure|bannir)\s+(?:(?:le|la|les)\s+)?[«"']?([A-Za-z0-9_.\-$]+)/i,
  ];
  for (const re of patterns) {
    const match = raw.match(re);
    if (match && isSafeLayerToken(match[1])) return match[1];
  }
  return undefined;
}

function extractEntityType(low: string): string | undefined {
  if (/\bpolylignes?\b/.test(low)) return 'LWPOLYLINE';
  if (/\bcercles?\b/.test(low)) return 'CIRCLE';
  if (/\bblocs?\b|\binsertions?\b|\binsert\b/.test(low)) return 'INSERT';
  if (/\btextes?\b|\bannotations?\b/.test(low)) return 'TEXT';
  if (/\blignes?\b/.test(low)) return 'LINE';
  if (/\bpoints?\b/.test(low)) return 'POINT';
  return undefined;
}

function extractBlockPrefix(raw: string): string | undefined {
  const patterns = [
    /\bblocs?\s+(?:nomm[eé]s?\s+|commen[cç]ant par\s+|pr[eé]fixe\s+)?[«"']?([A-Za-z0-9_.\-*?]+)/i,
    /\bpr[eé]fixe\s+[«"']?([A-Za-z0-9_.\-*?]+)/i,
  ];
  for (const re of patterns) {
    const match = raw.match(re);
    const token = match?.[1];
    if (!token) continue;
    const low = normalize(token);
    if (STOPWORDS.has(low) || /^(bloc|blocs|doit|doivent|avec|sans|ayant)$/.test(low)) continue;
    if (token.length > 64) continue;
    return token;
  }
  return undefined;
}

function extractMarkName(raw: string): string {
  const match = raw.match(/\battribut\s+[«"']?([A-Za-z0-9_.\-$]+)/i);
  const token = match?.[1];
  if (!token) return 'MARK';
  const low = normalize(token);
  if (STOPWORDS.has(low) || low === 'doit' || low === 'doivent' || low === 'obligatoire') return 'MARK';
  return token.toUpperCase() === 'MARK' ? 'MARK' : token;
}

function extractNumericValues(low: string): number[] {
  const values: number[] = [];
  for (const match of low.matchAll(/\d+(?:[.,]\d+)?/g)) {
    const num = parseNumber(match[0]);
    if (Number.isFinite(num)) values.push(num);
  }
  return values;
}

function extractBounds(low: string, opts: ParseBusinessRuleOptions): { maxX: number; maxY: number } {
  const pair = low.match(/(\d+(?:[.,]\d+)?)\s*(?:x|×|par)\s*(\d+(?:[.,]\d+)?)/);
  if (pair) {
    return { maxX: parseNumber(pair[1]), maxY: parseNumber(pair[2]) };
  }
  const xMatch = low.match(/x\s*(?:max(?:imum)?|<=|≤|=|:)?\s*(\d+(?:[.,]\d+)?)/);
  const yMatch = low.match(/y\s*(?:max(?:imum)?|<=|≤|=|:)?\s*(\d+(?:[.,]\d+)?)/);
  if (xMatch && yMatch) {
    return { maxX: parseNumber(xMatch[1]), maxY: parseNumber(yMatch[1]) };
  }
  const values = extractNumericValues(low);
  if (values.length >= 2) {
    return { maxX: values[0], maxY: values[1] };
  }
  return {
    maxX: opts.boundsMaxX ?? 600,
    maxY: opts.boundsMaxY ?? 400,
  };
}

function extractSeverity(low: string, fallback: QaSeverity): QaSeverity {
  if (/\bcritiques?\b/.test(low)) return 'Critique';
  if (/\bmajeures?\b|\bmajeurs?\b/.test(low)) return 'Majeure';
  if (/\bmineures?\b|\bmineurs?\b/.test(low)) return 'Mineure';
  if (/\b(?:info|information|informations)\b/.test(low)) return 'Info';
  return fallback;
}

function describe(kind: BusinessRuleKind, params: BusinessRuleParams): { interpretation: string; fix: string } {
  const scope = params.entityType && params.entityType !== 'INSERT' ? ` (${params.entityType})` : '';
  switch (kind) {
    case 'forbidden-layer':
      return {
        interpretation: `Calque interdit${params.entityType ? ` pour ${params.entityType}` : ''} : ${params.layer ?? '?'}`,
        fix: params.targetLayer
          ? `Déplacer les entités vers le calque ${params.targetLayer}`
          : 'Déplacer les entités hors du calque interdit',
      };
    case 'required-layer':
      return {
        interpretation: `Calque obligatoire${scope} : ${params.targetLayer ?? params.layer ?? '?'}`,
        fix: `Déplacer les entités vers le calque ${params.targetLayer ?? params.layer ?? '?'}`,
      };
    case 'text-min-height':
      return {
        interpretation: `Hauteur minimale des textes${params.layer ? ` du calque ${params.layer}` : ''} : ${params.minHeight ?? 0} mm`,
        fix: `Augmenter la hauteur du texte à ${params.minHeight ?? 0} mm minimum`,
      };
    case 'mark-required':
      return {
        interpretation: `Attribut ${params.markName ?? 'MARK'} obligatoire${params.blockPrefix ? ` pour les blocs ${params.blockPrefix}*` : ' pour les blocs'}${params.layer ? ` du calque ${params.layer}` : ''}`,
        fix: `Renseigner l’attribut ${params.markName ?? 'MARK'}`,
      };
    case 'no-zero-length':
      return {
        interpretation: `Interdiction des entités de longueur nulle${scope}${params.layer ? ` sur le calque ${params.layer}` : ''}`,
        fix: 'Supprimer ou redessiner l’entité de longueur nulle',
      };
    case 'no-empty-text':
      return {
        interpretation: `Interdiction des textes vides${params.layer ? ` sur le calque ${params.layer}` : ''}`,
        fix: 'Renseigner ou supprimer le texte vide',
      };
    case 'out-of-bounds':
      return {
        interpretation: `Respect des limites du dessin : X ≤ ${params.maxX ?? 0}, Y ≤ ${params.maxY ?? 0}`,
        fix: 'Replacer l’entité dans les limites du dessin',
      };
    case 'no-duplicates':
      return {
        interpretation: `Interdiction des doublons géométriques${params.layer ? ` sur le calque ${params.layer}` : ''} (tolérance ${params.tolerance ?? 1})`,
        fix: 'Supprimer les doublons (OVERKILL)',
      };
  }
}

export function parseBusinessRuleSentence(
  sentence: string,
  opts: ParseBusinessRuleOptions = {},
): BusinessRuleParseResult {
  const text = String(sentence ?? '').trim().replace(/\s+/g, ' ');
  if (!text) return { ok: false, error: 'Saisissez une règle métier en français.' };
  if (text.length < 8) return { ok: false, error: 'Phrase trop courte pour être interprétée.' };
  const clipped = text.slice(0, 240);
  const low = normalize(clipped);

  let kind: BusinessRuleKind | null = null;
  const params: BusinessRuleParams = {};
  let defaultSeverity: QaSeverity = 'Majeure';

  const forbiddenLayer = /\b(?:interdi(?:re|t|te|s)|aucune?\s+entite|pas\s+d['’]?\s*entite|ne\s+doit\s+pas\s+etre\s+sur|ne\s+doivent\s+pas\s+etre\s+sur|exclure|bannir|sans\s+entite)\b/.test(low);
  const requiredLayer = /\b(?:doit|doivent)\s+etre\s+sur\b|\b(?:uniquement|seulement)\s+sur\b/.test(low);

  if (/\bdoublons?\b/.test(low)) {
    kind = 'no-duplicates';
    params.tolerance = 1;
    const layer = /\bcalque\b/.test(low) ? extractLayer(clipped) : undefined;
    if (layer) params.layer = layer;
    defaultSeverity = 'Majeure';
  } else if (/\btextes?\s+(?:vides?|vacu?e?s?)\b|\bvides?\s+textes?\b/.test(low)) {
    kind = 'no-empty-text';
    const layer = /\bcalque\b/.test(low) ? extractLayer(clipped) : undefined;
    if (layer) params.layer = layer;
    defaultSeverity = 'Mineure';
  } else if (/\blongueur\s+(?:nulle|zero|0)\b|\b(?:zero|nulle)\s+longueur\b|\blignes?\s+(?:de\s+)?(?:longueur\s+)?(?:nulle|zero)\b/.test(low)) {
    kind = 'no-zero-length';
    const layer = /\bcalque\b/.test(low) ? extractLayer(clipped) : undefined;
    if (layer) params.layer = layer;
    params.tolerance = 0.01;
    defaultSeverity = 'Majeure';
  } else if (/\blimites?\b|\bbornes?\b|\bextents?\b|\bhors\s+du\s+dessin\b|\bne\s+pas\s+depasser\b/.test(low)) {
    kind = 'out-of-bounds';
    const bounds = extractBounds(low, opts);
    params.maxX = bounds.maxX;
    params.maxY = bounds.maxY;
    defaultSeverity = 'Critique';
  } else if (/\b(?:attribut|mark)\b/.test(low) && /\b(?:obligatoire|obligatoires|requis|requise|doit|doivent|manquant|renseigne|avoir|sans)\b/.test(low)) {
    kind = 'mark-required';
    params.markName = extractMarkName(clipped);
    const prefix = extractBlockPrefix(clipped);
    if (prefix) params.blockPrefix = prefix;
    const layer = /\bcalque\b/.test(low) ? extractLayer(clipped) : undefined;
    if (layer && layer.toLowerCase() !== (prefix ?? '').toLowerCase()) params.layer = layer;
    defaultSeverity = 'Majeure';
  } else if (/\b(?:texte|textes|annotation|annotations)\b/.test(low) && /\b(?:hauteur|mesurer?|au\s+moins|minimum|minimale?|minimal|min|>=|≥|\d+\s*mm)\b/.test(low)) {
    kind = 'text-min-height';
    const mmMatch = low.match(/(\d+(?:[.,]\d+)?)\s*mm\b/);
    const minMatch = low.match(/(?:au\s+moins|minimum|minimale?|minimal|min|>=|≥)\s*(\d+(?:[.,]\d+)?)/);
    const values = extractNumericValues(low);
    const minHeight = mmMatch ? parseNumber(mmMatch[1]) : minMatch ? parseNumber(minMatch[1]) : values[0];
    if (minHeight === undefined || !Number.isFinite(minHeight)) {
      return { ok: false, error: 'Précisez une hauteur minimale en millimètres (ex. « au moins 20 mm »).' };
    }
    params.minHeight = minHeight;
    const layer = /\bcalque\b/.test(low) ? extractLayer(clipped) : undefined;
    if (layer) params.layer = layer;
    params.entityType = 'TEXT';
    defaultSeverity = 'Mineure';
  } else if (forbiddenLayer) {
    kind = 'forbidden-layer';
    const layer = extractLayer(clipped);
    if (!layer) {
      return { ok: false, error: 'Nom de calque introuvable. Exemple : « Aucune entité sur le calque DEFPOINTS ».' };
    }
    params.layer = layer;
    const entityType = extractEntityType(low);
    if (entityType) params.entityType = entityType;
    if (opts.fallbackLayer) params.targetLayer = opts.fallbackLayer;
    defaultSeverity = 'Majeure';
  } else if (requiredLayer) {
    kind = 'required-layer';
    const layer = extractLayer(clipped);
    if (!layer) {
      return { ok: false, error: 'Calque cible introuvable. Exemple : « Les textes doivent être sur le calque ANNOTATIONS ».' };
    }
    params.targetLayer = layer;
    params.layer = layer;
    const entityType = extractEntityType(low);
    if (entityType) params.entityType = entityType;
    defaultSeverity = 'Majeure';
  }

  if (!kind) {
    return {
      ok: false,
      error: 'Phrase non reconnue. Exemples : « Les textes doivent mesurer au moins 20 mm », « Aucune entité sur le calque DEFPOINTS », « Les blocs PT- doivent avoir un attribut MARK ».',
    };
  }

  const severity = extractSeverity(low, defaultSeverity);
  const { interpretation, fix } = describe(kind, params);
  return {
    ok: true,
    draft: {
      kind,
      params,
      severity,
      name: clipped.slice(0, 80),
      interpretation,
      fix,
    },
  };
}

export function describeBusinessRule(rule: BusinessRule): string {
  return describe(rule.kind, rule.params).interpretation;
}

export function describeBusinessRuleParams(rule: BusinessRule): string {
  const entries = Object.entries(rule.params)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => `${key}=${typeof value === 'string' ? value : JSON.stringify(value)}`);
  return entries.length ? entries.join(' · ') : '—';
}

function makeRuleId(): string {
  return `br_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function nextRuleCode(rules: BusinessRule[]): string {
  let max = 0;
  for (const rule of rules) {
    const match = /^BR-(\d{1,3})$/i.exec(rule.code || '');
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `BR-${String(max + 1).padStart(2, '0')}`;
}

export function createBusinessRule(
  sentence: string,
  existing: BusinessRule[],
  opts: ParseBusinessRuleOptions = {},
): { ok: boolean; rule?: BusinessRule; error?: string } {
  const parsed = parseBusinessRuleSentence(sentence, opts);
  if (!parsed.ok || !parsed.draft) return { ok: false, error: parsed.error };
  if (existing.length >= MAX_BUSINESS_RULES) {
    return { ok: false, error: `Limite atteinte (${MAX_BUSINESS_RULES} règles métier maximum).` };
  }
  const normalized = normalize(sentence);
  if (existing.some(rule => normalize(rule.sentence) === normalized)) {
    return { ok: false, error: 'Cette règle métier existe déjà.' };
  }
  const now = new Date().toISOString();
  const rule: BusinessRule = {
    id: makeRuleId(),
    code: nextRuleCode(existing),
    sentence: sentence.trim().replace(/\s+/g, ' ').slice(0, 240),
    name: parsed.draft.name,
    kind: parsed.draft.kind,
    params: parsed.draft.params,
    severity: parsed.draft.severity,
    enabled: true,
    createdAt: now,
    updatedAt: now,
  };
  return { ok: true, rule };
}

export function sanitizeBusinessRule(raw: unknown, fallbackCode = 'BR-01'): BusinessRule | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (UNSAFE_KEYS.has(String(obj.kind ?? ''))) return null;
  const sentence = typeof obj.sentence === 'string' ? obj.sentence : '';
  const rawParams = obj.params && typeof obj.params === 'object' && !Array.isArray(obj.params)
    ? obj.params as Record<string, unknown>
    : {};
  const parseOpts: ParseBusinessRuleOptions = {
    ...(typeof rawParams.targetLayer === 'string' && rawParams.targetLayer.trim() ? { fallbackLayer: rawParams.targetLayer.trim().slice(0, 64) } : {}),
    ...(typeof rawParams.maxX === 'number' && Number.isFinite(rawParams.maxX) ? { boundsMaxX: Math.abs(rawParams.maxX) } : {}),
    ...(typeof rawParams.maxY === 'number' && Number.isFinite(rawParams.maxY) ? { boundsMaxY: Math.abs(rawParams.maxY) } : {}),
  };
  const parsed = parseBusinessRuleSentence(sentence, parseOpts);
  if (!parsed.ok || !parsed.draft) return null;
  const id = typeof obj.id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(obj.id) ? obj.id : makeRuleId();
  const code = typeof obj.code === 'string' && /^BR-\d{1,3}$/i.test(obj.code)
    ? obj.code.toUpperCase()
    : fallbackCode;
  const severity = typeof obj.severity === 'string' && SEVERITIES.includes(obj.severity as QaSeverity)
    ? (obj.severity as QaSeverity)
    : parsed.draft.severity;
  const createdAt = typeof obj.createdAt === 'string' && !Number.isNaN(Date.parse(obj.createdAt))
    ? obj.createdAt
    : new Date().toISOString();
  const updatedAt = typeof obj.updatedAt === 'string' && !Number.isNaN(Date.parse(obj.updatedAt))
    ? obj.updatedAt
    : createdAt;
  const params = parsed.draft.params;
  return {
    id,
    code,
    sentence: sentence.trim().replace(/\s+/g, ' ').slice(0, 240),
    name: parsed.draft.name,
    kind: parsed.draft.kind,
    params,
    severity,
    enabled: obj.enabled !== false,
    createdAt,
    updatedAt,
  };
}

export function sanitizeBusinessRules(raw: unknown): BusinessRule[] {
  if (!Array.isArray(raw)) return [];
  const rules: BusinessRule[] = [];
  const seenSentences = new Set<string>();
  const seenCodes = new Set<string>();
  let index = 1;
  for (const entry of raw) {
    if (rules.length >= MAX_BUSINESS_RULES) break;
    const fallbackCode = `BR-${String(index).padStart(2, '0')}`;
    const rule = sanitizeBusinessRule(entry, fallbackCode);
    index += 1;
    if (!rule) continue;
    const key = normalize(rule.sentence);
    if (seenSentences.has(key)) continue;
    let code = rule.code;
    while (seenCodes.has(code)) {
      const next = Number(code.replace(/\D/g, '')) + 1;
      code = `BR-${String(next).padStart(2, '0')}`;
    }
    seenSentences.add(key);
    seenCodes.add(code);
    rules.push({ ...rule, code });
  }
  return rules;
}

function readStorage(storage?: Pick<Storage, 'getItem'> | null): string | null {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    return store ? store.getItem(BUSINESS_RULES_STORAGE_KEY) : null;
  } catch {
    return null;
  }
}

export function loadBusinessRules(storage?: Pick<Storage, 'getItem'> | null): BusinessRule[] {
  const raw = readStorage(storage);
  if (!raw) return [];
  try {
    return sanitizeBusinessRules(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveBusinessRules(rules: BusinessRule[], storage?: Pick<Storage, 'setItem'> | null): void {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store) return;
    store.setItem(BUSINESS_RULES_STORAGE_KEY, JSON.stringify(sanitizeBusinessRules(rules)));
  } catch {
    // stockage indisponible ou quota dépassé : l'app continue sans persister
  }
}

function matchLayer(entityLayer: string, pattern?: string): boolean {
  if (!pattern) return true;
  return String(entityLayer || '').trim().toLowerCase() === pattern.trim().toLowerCase();
}

function matchType(entityType: string, pattern?: string): boolean {
  if (!pattern) return true;
  return String(entityType || '').trim().toUpperCase() === pattern.trim().toUpperCase();
}

function makeIssue(
  rule: BusinessRule,
  entity: CadEnt,
  msg: string,
  expected: string,
  actual: string,
  fix: string,
  repairLayer?: string,
): QaIssue {
  return {
    rule: rule.code,
    handle: entity.handle,
    msg,
    severity: rule.severity,
    expected,
    actual,
    fix,
    ruleId: rule.id,
    ruleName: rule.name,
    source: 'business',
    ...(repairLayer ? { repairLayer } : {}),
  };
}

function duplicateKeys(entities: CadEnt[], tolerance: number, layer?: string): Map<string, CadEnt[]> {
  const buckets = new Map<string, CadEnt[]>();
  const tol = Math.max(0, tolerance || 1);
  for (const e of entities) {
    if (layer && !matchLayer(e.layer, layer)) continue;
    const x = Number(e.x ?? 0);
    const y = Number(e.y ?? 0);
    const key = `${e.type}|${Math.round(x / tol)}|${Math.round(y / tol)}|${e.text ?? ''}|${e.block ?? ''}|${e.layer ?? ''}`;
    const list = buckets.get(key) || [];
    list.push(e);
    buckets.set(key, list);
  }
  return buckets;
}

export function evaluateBusinessRules(
  entities: CadEnt[],
  rules: BusinessRule[],
  opts: { tolerance?: number; fallbackLayer?: string } = {},
): QaIssue[] {
  if (!Array.isArray(entities) || !Array.isArray(rules) || !rules.length) return [];
  const issues: QaIssue[] = [];
  const fallbackLayer = opts.fallbackLayer || rules.find(r => r.kind === 'forbidden-layer' && r.params.targetLayer)?.params.targetLayer || '';

  for (const rule of rules) {
    if (!rule.enabled) continue;
    const params = rule.params || {};
    const { fix } = describe(rule.kind, params);
    const layerFilter = params.layer;

    if (rule.kind === 'forbidden-layer') {
      const layer = params.layer || '';
      if (!layer) continue;
      const target = params.targetLayer || fallbackLayer;
      for (const e of entities) {
        if (!matchLayer(e.layer, layer)) continue;
        if (!matchType(e.type, params.entityType)) continue;
        issues.push(makeIssue(
          rule,
          e,
          `Calque interdit « ${e.layer} »${params.entityType ? ` pour ${params.entityType}` : ''}`,
          target ? `Hors du calque ${layer} (ex. ${target})` : `Hors du calque ${layer}`,
          `Calque ${e.layer}`,
          target ? `Déplacer vers le calque ${target}` : fix,
          target || undefined,
        ));
      }
    } else if (rule.kind === 'required-layer') {
      const target = params.targetLayer || params.layer || '';
      if (!target) continue;
      for (const e of entities) {
        if (!matchType(e.type, params.entityType)) continue;
        if (matchLayer(e.layer, target)) continue;
        issues.push(makeIssue(
          rule,
          e,
          `Entité hors du calque obligatoire « ${target} »`,
          `Calque ${target}`,
          `Calque ${e.layer}`,
          `Déplacer vers le calque ${target}`,
          target,
        ));
      }
    } else if (rule.kind === 'text-min-height') {
      const minHeight = Number(params.minHeight ?? 0);
      for (const e of entities) {
        if (!matchType(e.type, params.entityType || 'TEXT')) continue;
        if (layerFilter && !matchLayer(e.layer, layerFilter)) continue;
        if (!String(e.text ?? '').trim()) continue;
        const h = Number(e.hText ?? 0);
        if (Number.isFinite(h) && h >= minHeight) continue;
        issues.push(makeIssue(
          rule,
          e,
          `Hauteur de texte insuffisante (${Number.isFinite(h) ? h : 0} mm < ${minHeight} mm)`,
          `≥ ${minHeight} mm`,
          `${Number.isFinite(h) ? h : 0} mm`,
          `Augmenter la hauteur à ${minHeight} mm minimum`,
        ));
      }
    } else if (rule.kind === 'mark-required') {
      const markName = params.markName || 'MARK';
      for (const e of entities) {
        if (!matchType(e.type, params.entityType || 'INSERT')) continue;
        if (layerFilter && !matchLayer(e.layer, layerFilter)) continue;
        if (params.blockPrefix) {
          const block = String(e.block ?? '').trim();
          if (!block || !matchesCadPattern(block, params.blockPrefix, { defaultMode: 'prefix' })) continue;
        }
        if (String(e.mark ?? '').trim()) continue;
        const blockLabel = e.block ? ` du bloc ${e.block}` : '';
        issues.push(makeIssue(
          rule,
          e,
          `Attribut ${markName} manquant${blockLabel}`,
          `Attribut ${markName} renseigné`,
          '(manquant)',
          `Renseigner l’attribut ${markName}`,
        ));
      }
    } else if (rule.kind === 'no-zero-length') {
      const tol = Number(params.tolerance ?? 0.01);
      for (const e of entities) {
        if (layerFilter && !matchLayer(e.layer, layerFilter)) continue;
        if (params.entityType && !matchType(e.type, params.entityType)) continue;
        if (!['LINE', 'LWPOLYLINE', 'POLYLINE', 'ARC', 'CIRCLE'].includes(String(e.type))) continue;
        const len = Number(e.length ?? 0);
        if (!Number.isFinite(len) || len > tol) continue;
        issues.push(makeIssue(
          rule,
          e,
          `Entité de longueur nulle (${len})`,
          `Longueur > ${tol}`,
          `${len}`,
          fix,
        ));
      }
    } else if (rule.kind === 'no-empty-text') {
      for (const e of entities) {
        if (!matchType(e.type, params.entityType || 'TEXT')) continue;
        if (layerFilter && !matchLayer(e.layer, layerFilter)) continue;
        if (String(e.text ?? '').trim()) continue;
        issues.push(makeIssue(
          rule,
          e,
          'Texte vide',
          'Texte renseigné',
          '(vide)',
          fix,
        ));
      }
    } else if (rule.kind === 'out-of-bounds') {
      const maxX = Math.abs(Number(params.maxX ?? 600));
      const maxY = Math.abs(Number(params.maxY ?? 400));
      for (const e of entities) {
        if (layerFilter && !matchLayer(e.layer, layerFilter)) continue;
        const x = Number(e.x ?? 0);
        const y = Number(e.y ?? 0);
        if (Math.abs(x) <= maxX && Math.abs(y) <= maxY) continue;
        issues.push(makeIssue(
          rule,
          e,
          `Entité hors limites du dessin (${x}; ${y})`,
          `|X| ≤ ${maxX}, |Y| ≤ ${maxY}`,
          `(${x}; ${y})`,
          fix,
        ));
      }
    } else if (rule.kind === 'no-duplicates') {
      const tolerance = params.tolerance ?? opts.tolerance ?? 1;
      const buckets = duplicateKeys(entities, tolerance, layerFilter);
      for (const group of buckets.values()) {
        if (group.length < 2) continue;
        for (let i = 1; i < group.length; i += 1) {
          const e = group[i];
          issues.push(makeIssue(
            rule,
            e,
            `Doublon géométrique de ${group[0].handle}`,
            'Entité unique',
            `Doublon de ${group[0].handle}`,
            fix,
          ));
        }
      }
    }
  }
  return issues;
}

export function parseBusinessRulePreview(sentence: string, opts: ParseBusinessRuleOptions = {}): BusinessRuleParseResult {
  return parseBusinessRuleSentence(sentence, opts);
}
