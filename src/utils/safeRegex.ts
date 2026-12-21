export const MAX_USER_REGEX_LENGTH = 256;

const CATASTROPHIC_REGEX_PATTERNS: RegExp[] = [
  /\([^()]*[*+}][^()]*\)\s*[*+{]/,
  /\[[^\]]*\]\s*[*+{]\s*[*+{]/,
  /\\[wdsWD]\s*[*+{]\s*[*+{]/,
];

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
  if (CATASTROPHIC_REGEX_PATTERNS.some(rx => rx.test(pattern))) {
    return { ok: false, error: 'Motif regex refusé : quantificateur imbriqué potentiellement coûteux (ReDoS).' };
  }
  try {
    return { ok: true, regex: new RegExp(pattern, flags) };
  } catch {
    return { ok: false, error: 'Motif regex invalide.' };
  }
}
