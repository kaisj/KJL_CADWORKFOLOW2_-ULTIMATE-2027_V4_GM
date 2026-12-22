export interface NormalizedTableData {
  columns: string[];
  rows: (string | number)[][];
  tableRows: Record<string, string | number>[];
}

const MAX_COLUMNS = 16;
const MAX_ROWS = 500;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function cellValue(v: unknown): string | number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : '';
  if (typeof v === 'string') return v.length > 240 ? `${v.slice(0, 237)}...` : v;
  if (typeof v === 'boolean') return v ? 'Oui' : 'Non';
  if (v === null || v === undefined) return '';
  try {
    const s = JSON.stringify(v);
    return s.length > 240 ? `${s.slice(0, 237)}...` : s;
  } catch {
    return String(v);
  }
}

function uniqueColumns(raw: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < raw.length; i++) {
    const base = raw[i].trim() || `Colonne ${i + 1}`;
    let name = base;
    let n = 2;
    while (seen.has(name.toLowerCase())) name = `${base} (${n++})`;
    seen.add(name.toLowerCase());
    out.push(name);
  }
  return out;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

/** Normalise une DataTable / liste d'objets ou de tableaux pour l'insertion AutoCAD et l'export. */
export function normalizeDataTable(input: unknown): NormalizedTableData {
  let rawRows: unknown[] | null = null;
  let explicitColumns: unknown[] | null = null;

  if (Array.isArray(input)) {
    rawRows = input;
  } else if (isPlainObject(input)) {
    if (Array.isArray(input.rows)) rawRows = input.rows;
    if (Array.isArray(input.columns)) explicitColumns = input.columns;
  }
  if (!rawRows || !rawRows.length) {
    throw new Error('Aucune donnée à insérer dans le tableau AutoCAD (entrée « table » vide).');
  }
  if (rawRows.length > MAX_ROWS) {
    throw new Error(`Trop de lignes pour le tableau AutoCAD (${rawRows.length} > ${MAX_ROWS}).`);
  }

  let columns: string[];
  let rows: (string | number)[][];

  const objectRows = rawRows.every(isPlainObject);
  if (objectRows) {
    const objs = rawRows as Record<string, unknown>[];
    const keys: string[] = [];
    const seen = new Set<string>();
    if (explicitColumns) {
      for (const c of explicitColumns) {
        const k = String(c ?? '').trim();
        if (UNSAFE_KEYS.has(k)) continue;
        if (k && !seen.has(k.toLowerCase())) { seen.add(k.toLowerCase()); keys.push(k); }
      }
    }
    for (const o of objs) {
      for (const k of Object.keys(o)) {
        if (UNSAFE_KEYS.has(k)) continue;
        if (!seen.has(k.toLowerCase())) { seen.add(k.toLowerCase()); keys.push(k); }
      }
    }
    columns = uniqueColumns(keys);
    rows = objs.map(o => keys.map(k => cellValue(o[k])));
  } else {
    const matrix = rawRows.map(r => Array.isArray(r) ? r : [r]);
    let dataRows = matrix;
    if (explicitColumns) {
      columns = uniqueColumns(explicitColumns.map(c => String(c ?? '')));
    } else if (matrix[0].every(v => typeof v === 'string')) {
      columns = uniqueColumns(matrix[0].map(v => String(v)));
      dataRows = matrix.slice(1);
      if (!dataRows.length) throw new Error('Aucune ligne de données sous l’en-tête du tableau.');
    } else {
      const width = Math.max(...matrix.map(r => r.length));
      columns = uniqueColumns(Array.from({ length: width }, (_, i) => `Colonne ${i + 1}`));
    }
    if (columns.length > MAX_COLUMNS) {
      throw new Error(`Trop de colonnes pour le tableau AutoCAD (${columns.length} > ${MAX_COLUMNS}).`);
    }
    rows = dataRows.map(r => columns.map((_, i) => cellValue(r[i])));
  }

  if (columns.length > MAX_COLUMNS) {
    throw new Error(`Trop de colonnes pour le tableau AutoCAD (${columns.length} > ${MAX_COLUMNS}).`);
  }
  if (!columns.length) throw new Error('Aucune colonne détectée dans le tableau.');
  if (!rows.length) throw new Error('Aucune ligne de données dans le tableau.');

  const tableRows = rows.map(r => {
    const o: Record<string, string | number> = {};
    columns.forEach((c, i) => {
      if (!UNSAFE_KEYS.has(c)) o[c] = r[i];
    });
    return o;
  });

  return { columns, rows, tableRows };
}
