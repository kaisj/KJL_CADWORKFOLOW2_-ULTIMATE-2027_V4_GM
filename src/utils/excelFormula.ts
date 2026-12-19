/**
 * Évaluateur de formules de colonnes Excel sûr (sans eval ni Function).
 * Supporte : nombres, chaînes, booléens, noms de colonnes, opérateurs (+ - * / % = != < <= > >=),
 * et fonctions : ROUND, ABS, MIN, MAX, SUM, AVG, UPPER, LOWER, LEN, CONCAT, IF, COALESCE.
 */

type Tok =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'id'; v: string }
  | { t: 'op'; v: string }
  | { t: 'lp' }
  | { t: 'rp' }
  | { t: 'comma' };

function tokenize(src: string): Tok[] {
  const tokens: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '(') { tokens.push({ t: 'lp' }); i++; continue; }
    if (ch === ')') { tokens.push({ t: 'rp' }); i++; continue; }
    if (ch === ',' || ch === ';') { tokens.push({ t: 'comma' }); i++; continue; }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      let s = '';
      while (i < src.length && src[i] !== quote) {
        if (src[i] === '\\' && i + 1 < src.length) { s += src[i + 1]; i += 2; }
        else { s += src[i]; i++; }
      }
      i++; // closing quote
      tokens.push({ t: 'str', v: s });
      continue;
    }
    const two = src.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '!=' || two === '<>' || two === '==') {
      tokens.push({ t: 'op', v: two === '==' ? '=' : two === '<>' ? '!=' : two });
      i += 2;
      continue;
    }
    if ('+-*/%<>=&'.includes(ch)) {
      tokens.push({ t: 'op', v: ch });
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let n = '';
      while (i < src.length && /[0-9.]/.test(src[i])) { n += src[i]; i++; }
      tokens.push({ t: 'num', v: Number(n) });
      continue;
    }
    if (/[A-Za-z_À-ÿ]/.test(ch)) {
      let id = '';
      while (i < src.length && /[A-Za-z0-9_À-ÿ]/.test(src[i])) { id += src[i]; i++; }
      tokens.push({ t: 'id', v: id });
      continue;
    }
    i++;
  }
  return tokens;
}

function toNum(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const n = Number(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

function callFn(name: string, args: unknown[]): unknown {
  const fn = name.toUpperCase();
  if (fn === 'ROUND') {
    const val = toNum(args[0]);
    const dec = Math.max(0, Math.min(8, Math.round(toNum(args[1] ?? 0))));
    const f = Math.pow(10, dec);
    return Math.round(val * f) / f;
  }
  if (fn === 'ABS') return Math.abs(toNum(args[0]));
  if (fn === 'MIN') return args.length ? Math.min(...args.map(toNum)) : 0;
  if (fn === 'MAX') return args.length ? Math.max(...args.map(toNum)) : 0;
  if (fn === 'SUM') return args.reduce<number>((a, b) => a + toNum(b), 0);
  if (fn === 'AVG') return args.length ? args.reduce<number>((a, b) => a + toNum(b), 0) / args.length : 0;
  if (fn === 'UPPER') return String(args[0] ?? '').toUpperCase();
  if (fn === 'LOWER') return String(args[0] ?? '').toLowerCase();
  if (fn === 'LEN') return String(args[0] ?? '').length;
  if (fn === 'CONCAT') return args.map(a => String(a ?? '')).join('');
  if (fn === 'IF') return args[0] ? (args[1] ?? '') : (args[2] ?? '');
  if (fn === 'COALESCE') return args.find(a => a !== null && a !== undefined && a !== '') ?? '';
  return `#ERR(${fn})`;
}

export function evaluateExcelFormula(
  rawFormula: string,
  row: Record<string, string | number>,
): string | number {
  const trimmed = rawFormula.trim();
  if (!trimmed) return '';
  const body = trimmed.startsWith('=') ? trimmed.slice(1).trim() : trimmed;
  if (!body) return '';

  const rowLookup = new Map<string, string | number>();
  for (const [k, v] of Object.entries(row)) {
    rowLookup.set(k.toLowerCase(), v);
  }

  const tokens = tokenize(body);
  let pos = 0;

  const peek = () => tokens[pos];
  const eat = () => tokens[pos++];

  const parseComparison = (): unknown => {
    let left = parseAddSub();
    while (peek()?.t === 'op' && ['=', '!=', '<', '<=', '>', '>='].includes((peek() as { t: 'op'; v: string }).v)) {
      const op = (eat() as { t: 'op'; v: string }).v;
      const right = parseAddSub();
      if (op === '=') left = String(left) === String(right) || (typeof left === 'number' && typeof right === 'number' && left === right);
      else if (op === '!=') left = String(left) !== String(right);
      else if (op === '<') left = toNum(left) < toNum(right);
      else if (op === '<=') left = toNum(left) <= toNum(right);
      else if (op === '>') left = toNum(left) > toNum(right);
      else if (op === '>=') left = toNum(left) >= toNum(right);
    }
    return left;
  };

  const parseAddSub = (): unknown => {
    let left = parseMulDiv();
    while (peek()?.t === 'op' && ['+', '-', '&'].includes((peek() as { t: 'op'; v: string }).v)) {
      const op = (eat() as { t: 'op'; v: string }).v;
      const right = parseMulDiv();
      if (op === '&') left = String(left ?? '') + String(right ?? '');
      else if (op === '+') left = toNum(left) + toNum(right);
      else left = toNum(left) - toNum(right);
    }
    return left;
  };

  const parseMulDiv = (): unknown => {
    let left = parseUnary();
    while (peek()?.t === 'op' && ['*', '/', '%'].includes((peek() as { t: 'op'; v: string }).v)) {
      const op = (eat() as { t: 'op'; v: string }).v;
      const right = parseUnary();
      if (op === '*') left = toNum(left) * toNum(right);
      else if (op === '/') {
        const d = toNum(right);
        left = d === 0 ? 0 : toNum(left) / d;
      } else {
        const d = toNum(right);
        left = d === 0 ? 0 : toNum(left) % d;
      }
    }
    return left;
  };

  const parseUnary = (): unknown => {
    const tk = peek();
    if (tk?.t === 'op' && tk.v === '-') { eat(); return -toNum(parseUnary()); }
    if (tk?.t === 'op' && tk.v === '+') { eat(); return toNum(parseUnary()); }
    return parsePrimary();
  };

  const parsePrimary = (): unknown => {
    const tk = eat();
    if (!tk) return '';
    if (tk.t === 'num') return tk.v;
    if (tk.t === 'str') return tk.v;
    if (tk.t === 'lp') {
      const v = parseComparison();
      if (peek()?.t === 'rp') eat();
      return v;
    }
    if (tk.t === 'id') {
      const up = tk.v.toUpperCase();
      if (peek()?.t === 'lp') {
        eat(); // '('
        const args: unknown[] = [];
        if (peek()?.t !== 'rp') {
          args.push(parseComparison());
          while (peek()?.t === 'comma') {
            eat();
            args.push(parseComparison());
          }
        }
        if (peek()?.t === 'rp') eat();
        return callFn(up, args);
      }
      if (up === 'TRUE') return true;
      if (up === 'FALSE') return false;
      const low = tk.v.toLowerCase();
      if (rowLookup.has(low)) return rowLookup.get(low)!;
      return '';
    }
    return '';
  };

  try {
    const res = parseComparison();
    if (typeof res === 'boolean') return res ? 'TRUE' : 'FALSE';
    if (typeof res === 'number') return Number.isFinite(res) ? (Math.round(res * 10000) / 10000) : 0;
    return String(res ?? '');
  } catch {
    return '#ERR';
  }
}

export const EXCEL_FORMULA_EXAMPLES: { label: string; formula: string }[] = [
  { label: 'Longueur (m)', formula: '=ROUND(Length / 1000, 2)' },
  { label: 'Surface majorée 10%', formula: '=ROUND(Area * 1.1, 2)' },
  { label: 'Clé Calque-MARK', formula: '=CONCAT(Layer, "-", MARK)' },
  { label: 'Statut longueur', formula: '=IF(Length > 0, "OK", "VIDE")' },
];
