import { CATEGORIES, NODE_CATALOG } from '../catalog';
import type { NodeDef, NodeVariantDef, ParamDef, ParamValue, ParamValidatorDef } from '../catalog';
import { compileUserRegex } from './safeRegex';

export type CatalogIssueCode =
  | 'unknown-node'
  | 'unknown-param'
  | 'required'
  | 'type'
  | 'min'
  | 'max'
  | 'exclusive-min'
  | 'exclusive-max'
  | 'integer'
  | 'min-length'
  | 'max-length'
  | 'pattern'
  | 'option'
  | 'unknown-variant'
  | 'variant-override'
  | 'duplicate-node'
  | 'duplicate-param'
  | 'duplicate-variant';

export interface CatalogValidationIssue {
  nodeId: string;
  paramKey: string;
  paramLabel: string;
  code: CatalogIssueCode;
  message: string;
  value?: unknown;
}

export interface CatalogValidationResult {
  ok: boolean;
  issues: CatalogValidationIssue[];
}

export interface CatalogResolveOptions {
  variantId?: string;
  overrides?: Record<string, ParamValue>;
}

export interface CatalogValidateOptions {
  variantId?: string;
  applyDefaults?: boolean;
  strict?: boolean;
}

export interface CatalogSearchOptions {
  category?: string;
  engine?: NodeDef['engine'];
  limit?: number;
}

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function normalizeText(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function isParamValue(value: unknown): value is ParamValue {
  return typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value));
}

function sanitizeOverrides(raw: Record<string, unknown> | undefined): Record<string, ParamValue> {
  const out: Record<string, ParamValue> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, value] of Object.entries(raw)) {
    if (UNSAFE_KEYS.has(key) || !isParamValue(value)) continue;
    out[key] = value;
  }
  return out;
}

function isStringParamType(type: ParamDef['type']): boolean {
  return type !== 'number' && type !== 'bool';
}

export function validateParamDef(param: ParamDef, rawValue: unknown, nodeId = ''): CatalogValidationIssue[] {
  const issues: CatalogValidationIssue[] = [];
  const push = (code: CatalogIssueCode, message: string) => {
    issues.push({ nodeId, paramKey: param.key, paramLabel: param.label, code, message, value: rawValue });
  };
  const validator: ParamValidatorDef = param.validator || {};
  const isEmpty = rawValue === undefined || rawValue === null || (typeof rawValue === 'string' && rawValue.trim() === '');

  if (isEmpty) {
    if (validator.required) push('required', `« ${param.label} » est obligatoire.`);
    return issues;
  }

  if (param.type === 'number') {
    if (typeof rawValue !== 'number' || !Number.isFinite(rawValue)) {
      push('type', `« ${param.label} » doit être un nombre.`);
      return issues;
    }
    if (validator.integer && !Number.isInteger(rawValue)) {
      push('integer', `« ${param.label} » doit être un nombre entier.`);
    }
    if (validator.min !== undefined && rawValue < validator.min) {
      push('min', `« ${param.label} » doit être supérieur ou égal à ${validator.min}.`);
    }
    if (validator.max !== undefined && rawValue > validator.max) {
      push('max', `« ${param.label} » doit être inférieur ou égal à ${validator.max}.`);
    }
    if (validator.exclusiveMin !== undefined && rawValue <= validator.exclusiveMin) {
      push('exclusive-min', `« ${param.label} » doit être strictement supérieur à ${validator.exclusiveMin}.`);
    }
    if (validator.exclusiveMax !== undefined && rawValue >= validator.exclusiveMax) {
      push('exclusive-max', `« ${param.label} » doit être strictement inférieur à ${validator.exclusiveMax}.`);
    }
    return issues;
  }

  if (param.type === 'bool') {
    if (typeof rawValue !== 'boolean') push('type', `« ${param.label} » doit être vrai ou faux.`);
    return issues;
  }

  if (isStringParamType(param.type)) {
    if (typeof rawValue !== 'string') {
      push('type', `« ${param.label} » doit être un texte.`);
      return issues;
    }
    if (param.type === 'select' && param.options?.length && !param.options.includes(rawValue)) {
      push('option', `« ${param.label} » : valeur « ${rawValue} » non prise en charge (${param.options.join(', ')}).`);
    }
    if (validator.minLength !== undefined && rawValue.length < validator.minLength) {
      push('min-length', `« ${param.label} » doit contenir au moins ${validator.minLength} caractère(s).`);
    }
    if (validator.maxLength !== undefined && rawValue.length > validator.maxLength) {
      push('max-length', `« ${param.label} » doit contenir au plus ${validator.maxLength} caractère(s).`);
    }
    if (validator.pattern) {
      const compiled = compileUserRegex(validator.pattern);
      if (!compiled.ok) {
        push('pattern', `« ${param.label} » : motif de validation rejeté (${compiled.error}).`);
      } else if (!compiled.regex.test(rawValue)) {
        push('pattern', validator.patternMessage || `« ${param.label} » ne respecte pas le format attendu (${validator.pattern}).`);
      }
    }
  }
  return issues;
}

export class CatalogService {
  private readonly catalog: NodeDef[];
  private readonly byId: Map<string, NodeDef>;

  constructor(catalog: NodeDef[] = NODE_CATALOG) {
    this.catalog = catalog;
    this.byId = new Map(catalog.map(n => [n.id, n]));
  }

  all(): NodeDef[] {
    return this.catalog;
  }

  categories(): typeof CATEGORIES {
    return CATEGORIES;
  }

  getNode(id: string): NodeDef | undefined {
    return this.byId.get(id);
  }

  requireNode(id: string): NodeDef {
    const def = this.getNode(id);
    if (!def) throw new Error(`Nœud inconnu : ${id}`);
    return def;
  }

  listByCategory(category: string): NodeDef[] {
    return this.catalog.filter(n => n.cat === category);
  }

  getParams(nodeId: string): ParamDef[] {
    return this.getNode(nodeId)?.params || [];
  }

  getParam(nodeId: string, key: string): ParamDef | undefined {
    return this.getParams(nodeId).find(p => p.key === key);
  }

  getVariants(nodeId: string): NodeVariantDef[] {
    return this.getNode(nodeId)?.variants || [];
  }

  getVariant(nodeId: string, variantId: string): NodeVariantDef | undefined {
    return this.getVariants(nodeId).find(v => v.id === variantId);
  }

  getDefaultParams(nodeId: string): Record<string, ParamValue> {
    const out: Record<string, ParamValue> = {};
    for (const p of this.getParams(nodeId)) out[p.key] = p.def;
    return out;
  }

  resolveParams(nodeId: string, options: CatalogResolveOptions = {}): Record<string, ParamValue> {
    const defaults = this.getDefaultParams(nodeId);
    const variant = options.variantId ? this.getVariant(nodeId, options.variantId) : undefined;
    const overrides = sanitizeOverrides(options.overrides || {});
    return { ...defaults, ...(variant?.overrides || {}), ...overrides };
  }

  findMatchingVariant(nodeId: string, params: Record<string, unknown> = {}): NodeVariantDef | undefined {
    const effective = this.resolveParams(nodeId, { overrides: sanitizeOverrides(params) });
    return this.getVariants(nodeId).find(v => Object.entries(v.overrides).every(([key, value]) => effective[key] === value));
  }

  validateParam(param: ParamDef, value: unknown, nodeId = ''): CatalogValidationIssue[] {
    return validateParamDef(param, value, nodeId);
  }

  validateParams(nodeId: string, params: Record<string, unknown> = {}, options: CatalogValidateOptions = {}): CatalogValidationResult {
    const issues: CatalogValidationIssue[] = [];
    const def = this.getNode(nodeId);
    if (!def) {
      issues.push({
        nodeId,
        paramKey: '',
        paramLabel: '',
        code: 'unknown-node',
        message: `Nœud inconnu : ${nodeId}.`,
      });
      return { ok: false, issues };
    }

    const provided = sanitizeOverrides(params);
    const base: Record<string, ParamValue> = options.applyDefaults === false ? {} : this.getDefaultParams(nodeId);
    let variant: NodeVariantDef | undefined;
    if (options.variantId) {
      variant = this.getVariant(nodeId, options.variantId);
      if (!variant) {
        issues.push({
          nodeId,
          paramKey: '__variant__',
          paramLabel: 'Variante',
          code: 'unknown-variant',
          message: `Variante inconnue pour ${def.name} : ${options.variantId}.`,
          value: options.variantId,
        });
      }
    }
    const effective: Record<string, ParamValue> = { ...base, ...(variant?.overrides || {}), ...provided };

    if (options.strict) {
      for (const key of Object.keys(provided)) {
        if (!this.getParam(nodeId, key)) {
          issues.push({
            nodeId,
            paramKey: key,
            paramLabel: key,
            code: 'unknown-param',
            message: `Paramètre inconnu sur ${def.name} : ${key}.`,
            value: provided[key],
          });
        }
      }
    }

    for (const p of def.params || []) {
      issues.push(...validateParamDef(p, effective[p.key], nodeId));
    }
    return { ok: issues.length === 0, issues };
  }

  validateNodeParams(nodeId: string, params: Record<string, unknown> = {}): CatalogValidationResult {
    return this.validateParams(nodeId, params);
  }

  search(query: string, options: CatalogSearchOptions = {}): NodeDef[] {
    const terms = normalizeText(query).split(/\s+/).filter(Boolean);
    const scored = this.catalog
      .filter(n => !options.category || n.cat === options.category)
      .filter(n => !options.engine || n.engine === options.engine)
      .map(node => {
        const haystack = normalizeText([
          node.id, node.code, node.name, node.desc, node.cat,
          ...(node.params || []).flatMap(p => [p.label, p.key, ...(p.options || [])]),
          ...(node.variants || []).flatMap(v => [v.id, v.label, v.description || '']),
        ].join(' '));
        const matches = terms.every(t => haystack.includes(t));
        const primary = normalizeText(`${node.id} ${node.code} ${node.name}`);
        const rank = terms.length === 0 ? 0 : primary.includes(terms.join(' ')) ? 0 : 1;
        return { node, matches, rank };
      })
      .filter(x => x.matches)
      .sort((a, b) => a.rank - b.rank);
    const result = scored.map(x => x.node);
    return options.limit !== undefined && options.limit >= 0 ? result.slice(0, options.limit) : result;
  }

  validateCatalog(): CatalogValidationResult {
    const issues: CatalogValidationIssue[] = [];
    const seenNodes = new Set<string>();
    for (const node of this.catalog) {
      if (seenNodes.has(node.id)) {
        issues.push({
          nodeId: node.id,
          paramKey: '',
          paramLabel: '',
          code: 'duplicate-node',
          message: `Identifiant de nœud dupliqué : ${node.id}.`,
        });
      }
      seenNodes.add(node.id);

      const paramKeys = new Set<string>();
      for (const p of node.params || []) {
        if (paramKeys.has(p.key)) {
          issues.push({
            nodeId: node.id,
            paramKey: p.key,
            paramLabel: p.label,
            code: 'duplicate-param',
            message: `Paramètre dupliqué sur ${node.name} : ${p.key}.`,
          });
        }
        paramKeys.add(p.key);
        issues.push(...validateParamDef(p, p.def, node.id));
      }

      const seenVariants = new Set<string>();
      const variants = node.variants || [];
      for (const variant of variants) {
        if (seenVariants.has(variant.id)) {
          issues.push({
            nodeId: node.id,
            paramKey: '__variant__',
            paramLabel: variant.label,
            code: 'duplicate-variant',
            message: `Variante dupliquée sur ${node.name} : ${variant.id}.`,
          });
        }
        seenVariants.add(variant.id);
        for (const [key, value] of Object.entries(variant.overrides)) {
          const param = this.getParam(node.id, key);
          if (!param) {
            issues.push({
              nodeId: node.id,
              paramKey: key,
              paramLabel: variant.label,
              code: 'variant-override',
              message: `La variante « ${variant.label} » surcharge un paramètre inconnu : ${key}.`,
              value,
            });
            continue;
          }
          for (const issue of validateParamDef(param, value, node.id)) {
            issues.push({ ...issue, paramLabel: `${variant.label} · ${issue.paramLabel}` });
          }
        }
      }
    }
    return { ok: issues.length === 0, issues };
  }
}

export const catalogService = new CatalogService();
