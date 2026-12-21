export const MAX_USER_REGEX_LENGTH = 256;

interface GroupFrame {
  hasQuantifier: boolean;
  hasAlternation: boolean;
  hasBackref: boolean;
}

function readQuantifier(pattern: string, start: number): { end: number; repeatable: boolean } | null {
  const ch = pattern[start];
  if (ch === '*' || ch === '+') {
    const end = pattern[start + 1] === '?' ? start + 2 : start + 1;
    return { end, repeatable: true };
  }
  if (ch === '?') {
    const end = pattern[start + 1] === '?' ? start + 2 : start + 1;
    return { end, repeatable: false };
  }
  if (ch === '{') {
    const m = pattern.slice(start).match(/^\{(\d+)(?:,(\d*))?\}/);
    if (!m) return null;
    const min = Number(m[1]);
    const hasComma = m[2] !== undefined;
    const max = hasComma ? (m[2] === '' ? Infinity : Number(m[2])) : min;
    let end = start + m[0].length;
    if (pattern[end] === '?') end += 1;
    return { end, repeatable: max > 1 };
  }
  return null;
}

function hasUnsafeBacktracking(pattern: string): string | null {
  const stack: GroupFrame[] = [{ hasQuantifier: false, hasAlternation: false, hasBackref: false }];
  let inClass = false;
  let lastWasQuantifier = false;

  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '\\') {
      const next = pattern[i + 1];
      if (!inClass && next && /[1-9]/.test(next)) {
        stack[stack.length - 1].hasBackref = true;
        const backrefQuant = readQuantifier(pattern, i + 2);
        if (backrefQuant && backrefQuant.repeatable) {
          return 'Motif regex refusé : référence arrière répétée potentiellement coûteuse (ReDoS).';
        }
      }
      i += 1;
      lastWasQuantifier = false;
      continue;
    }
    if (inClass) {
      if (ch === ']') inClass = false;
      continue;
    }
    if (ch === '[') {
      inClass = true;
      lastWasQuantifier = false;
      continue;
    }
    if (ch === '(') {
      stack.push({ hasQuantifier: false, hasAlternation: false, hasBackref: false });
      lastWasQuantifier = false;
      continue;
    }
    if (ch === ')') {
      if (stack.length === 1) return 'Parenthèses non équilibrées.';
      const closed = stack.pop()!;
      const quant = readQuantifier(pattern, i + 1);
      if (quant) {
        if (quant.repeatable && closed.hasQuantifier) {
          return 'Motif regex refusé : quantificateur imbriqué potentiellement coûteux (ReDoS).';
        }
        if (quant.repeatable && closed.hasAlternation) {
          return 'Motif regex refusé : alternance répétée potentiellement coûteuse (ReDoS).';
        }
        if (quant.repeatable && closed.hasBackref) {
          return 'Motif regex refusé : référence arrière répétée potentiellement coûteuse (ReDoS).';
        }
        const parent = stack[stack.length - 1];
        if (quant.repeatable) parent.hasQuantifier = true;
        if (closed.hasQuantifier) parent.hasQuantifier = true;
        if (closed.hasBackref) parent.hasBackref = true;
        i = quant.end - 1;
        lastWasQuantifier = true;
      } else {
        const parent = stack[stack.length - 1];
        if (closed.hasQuantifier) parent.hasQuantifier = true;
        if (closed.hasBackref) parent.hasBackref = true;
        lastWasQuantifier = false;
      }
      continue;
    }
    if (ch === '|') {
      stack[stack.length - 1].hasAlternation = true;
      lastWasQuantifier = false;
      continue;
    }
    const quant = readQuantifier(pattern, i);
    if (quant) {
      if (lastWasQuantifier) {
        return 'Motif regex refusé : quantificateurs consécutifs potentiellement coûteux (ReDoS).';
      }
      if (quant.repeatable) stack[stack.length - 1].hasQuantifier = true;
      i = quant.end - 1;
      lastWasQuantifier = true;
      continue;
    }
    lastWasQuantifier = false;
  }

  return null;
}

export type SafeRegexResult =
  | { ok: true; regex: RegExp }
  | { ok: false; error: string };

export function compileUserRegex(pattern: string, flags = ''): SafeRegexResult {
  if (typeof pattern !== 'string' || !pattern.length) {
    return { ok: false, error: 'Motif regex vide.' };
  }
  if (pattern.length > MAX_USER_REGEX_LENGTH) {
    return { ok: false, error: `Motif regex trop long (${pattern.length} caractères, max ${MAX_USER_REGEX_LENGTH}).` };
  }
  const unsafeReason = hasUnsafeBacktracking(pattern);
  if (unsafeReason) {
    return { ok: false, error: unsafeReason };
  }
  try {
    return { ok: true, regex: new RegExp(pattern, flags) };
  } catch {
    return { ok: false, error: 'Motif regex invalide.' };
  }
}
