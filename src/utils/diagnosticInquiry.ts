/**
 * Enquête interactive déterministe (Phase 2) : questions Oui/Non/Je ne sais pas,
 * élimination des hypothèses, arrêt à 85 % / toutes autres < 15 %, 5 questions maximum.
 * « Je ne sais pas » ne pénalise aucune hypothèse et peut déclencher une vérification automatique.
 */
import type {
  DiagnosticEvidence, DiagnosticInputSummary, ExecutionDiagnostic,
} from './executionDiagnostics';

export type InquiryAnswer = 'yes' | 'no' | 'unknown';
export type InquiryStatus = 'in_progress' | 'resolved' | 'undetermined';
export const INQUIRY_MAX_QUESTIONS = 5;
export const INQUIRY_RESOLVED_THRESHOLD = 85;
export const INQUIRY_OTHER_FLOOR = 15;
export const INQUIRY_MAJORITY_THRESHOLD = 50;

export interface InquiryAutoCheckResult {
  outcome: string;
  answer?: 'yes' | 'no';
}

export interface InquiryQuestion {
  id: string;
  text: string;
  hint?: string;
  yesEliminates: string[];
  noEliminates: string[];
  yesBoosts?: Record<string, number>;
  noBoosts?: Record<string, number>;
  autoCheck?: (diagnostic: ExecutionDiagnostic) => InquiryAutoCheckResult | null;
}

export interface InquiryHypothesis {
  causeId: string;
  title: string;
  summary: string;
  confidence: number;
  baseConfidence: number;
  eliminated: boolean;
  eliminationReason?: string;
  boostedBy: string[];
}

export interface InquiryAskedEntry {
  questionId: string;
  questionText: string;
  answer: InquiryAnswer;
  effectiveAnswer?: 'yes' | 'no';
  autoCheckOutcome?: string;
}

export interface InquiryResolution {
  causeId: string;
  title: string;
  summary: string;
  confidence: number;
  reason: string;
}

export interface InquiryState {
  diagnosticId: string;
  status: InquiryStatus;
  maxQuestions: number;
  questionNumber: number;
  asked: InquiryAskedEntry[];
  currentQuestion: InquiryQuestion | null;
  hypotheses: InquiryHypothesis[];
  remaining: InquiryHypothesis[];
  eliminated: InquiryHypothesis[];
  resolution: InquiryResolution | null;
  autoVerifications: { questionId: string; questionText: string; outcome: string }[];
  evidence: DiagnosticEvidence[];
  inputs: DiagnosticInputSummary[];
  facts: Record<string, string | number | boolean>;
}

function clamp(value: number): number {
  return Math.max(5, Math.min(96, Math.round(value)));
}

function inputSummaryText(diagnostic: ExecutionDiagnostic): string {
  return diagnostic.inputs.map(item => `${item.port}=${item.summary}`).join(' ');
}

function entityCountFromInputs(diagnostic: ExecutionDiagnostic): number | null {
  for (const input of diagnostic.inputs) {
    if (!/^(entities|table|rows|filtered|selection)$/i.test(input.port)) continue;
    const match = input.summary.match(/(\d+)\s+(?:élément|entité|ligne)/i);
    if (match) return Number(match[1]);
  }
  return null;
}

function hasEmptyInput(diagnostic: ExecutionDiagnostic): boolean {
  if (typeof diagnostic.facts.hasEmptyInput === 'boolean') return diagnostic.facts.hasEmptyInput;
  return !diagnostic.inputs.length || diagnostic.inputs.some(i => /absent|null/i.test(i.summary));
}

export const INQUIRY_QUESTIONS: InquiryQuestion[] = [
  {
    id: 'q-bridge-live-ok',
    text: 'Le connecteur AutoCAD affiche-t-il un bridge connecté (LIVE OK) sur le port configuré ?',
    hint: 'Ouvrez le connecteur AutoCAD et vérifiez le port et la version ciblés.',
    yesEliminates: ['bridge-offline', 'plugin-not-loaded'],
    noEliminates: ['bridge-wrong-port'],
    yesBoosts: { 'bridge-wrong-port': 4 },
    noBoosts: { 'bridge-offline': 6 },
  },
  {
    id: 'q-xlsx-selection-non-empty',
    text: 'La sélection reliée au nœud Excel contient-elle au moins une entité ?',
    hint: 'Exécutez le nœud de sélection seul et regardez son compteur d’entités.',
    yesEliminates: ['xlsx-empty'],
    noEliminates: ['xlsx-data-invalid'],
    autoCheck(diagnostic) {
      const count = entityCountFromInputs(diagnostic);
      if (count === null) {
        return { outcome: 'Vérification automatique : aucune entrée de type sélection/table exploitable dans les faits techniques.' };
      }
      return count > 0
        ? { outcome: `Vérification automatique : la sélection contient ${count} entité(s)/ligne(s).`, answer: 'yes' }
        : { outcome: 'Vérification automatique : la sélection reliée contient 0 entité/ligne.', answer: 'no' };
    },
  },
  {
    id: 'q-xlsx-server-keywords',
    text: 'Le message d’erreur mentionne-t-il une erreur serveur (HTTP 500/502/503, OpenPyXL ou Flask) ?',
    hint: 'Consultez le détail de l’erreur dans la console ou les faits techniques.',
    yesEliminates: ['xlsx-download-blocked', 'xlsx-popup-blocked'],
    noEliminates: ['xlsx-server-error'],
    yesBoosts: { 'xlsx-server-error': 10, 'xlsx-data-invalid': 4 },
    noBoosts: { 'xlsx-download-blocked': 8 },
    autoCheck(diagnostic) {
      const message = diagnostic.errorMessage || '';
      if (/http 5\d\d|openpyxl|flask|serveur|traceback/i.test(message)) {
        return {
          outcome: 'Vérification automatique : le message contient des marqueurs d’erreur serveur (HTTP 5xx / OpenPyXL / Flask).',
          answer: 'yes',
        };
      }
      return { outcome: 'Vérification automatique : aucun marqueur d’erreur serveur dans le message ; hypothèses inchangées.' };
    },
  },
  {
    id: 'q-xlsx-file-visible',
    text: 'Un fichier .xlsx est-il apparu dans les téléchargements du navigateur après la tentative ?',
    hint: 'Vérifiez la liste des téléchargements du navigateur (Ctrl+J).',
    yesEliminates: ['xlsx-download-blocked', 'xlsx-popup-blocked', 'xlsx-data-invalid'],
    noEliminates: [],
    yesBoosts: { 'xlsx-server-error': 4 },
    noBoosts: { 'xlsx-download-blocked': 10, 'xlsx-popup-blocked': 6 },
  },
  {
    id: 'q-export-upstream-executed',
    text: 'Le nœud de sélection amont a-t-il été exécuté juste avant l’export ?',
    hint: 'Dans le workflow complet, la sélection doit être exécutée avant Excel.ExportEntities.',
    yesEliminates: ['upstream-not-run'],
    noEliminates: ['upstream-empty', 'filter-too-strict', 'stale-export-input'],
    noBoosts: { 'upstream-not-run': 10 },
  },
  {
    id: 'q-export-selection-alone',
    text: 'La sélection exécutée seule renvoie-t-elle au moins une entité ?',
    hint: 'Lancez uniquement le nœud de sélection et observez le nombre d’entités en sortie.',
    yesEliminates: ['upstream-empty', 'filter-too-strict'],
    noEliminates: ['stale-export-input'],
    noBoosts: { 'upstream-empty': 10 },
  },
  {
    id: 'q-export-filter-matches',
    text: 'Le motif de sélection (nom de bloc ou calque) correspond-il à au moins une entité visible dans AutoCAD ?',
    hint: 'Vérifiez l’orthographe exacte du nom de bloc ou de calque ciblé.',
    yesEliminates: ['filter-too-strict'],
    noEliminates: ['upstream-empty'],
    yesBoosts: { 'upstream-empty': 4 },
  },
  {
    id: 'q-export-wiring',
    text: 'Un câble relie-t-il la sortie entities du nœud de sélection à l’entrée entities de Excel.ExportEntities ?',
    hint: 'Vérifiez le port d’arrivée du câble sur le nœud Excel.',
    yesEliminates: ['export-input-unconnected'],
    noEliminates: ['upstream-empty'],
    autoCheck(diagnostic) {
      if (diagnostic.facts.inputConnected === true) {
        return { outcome: 'Vérification automatique : une entrée de données est reliée au nœud Excel.', answer: 'yes' };
      }
      if (diagnostic.facts.inputConnected === false) {
        return { outcome: 'Vérification automatique : aucun câble entrant vers le port entities n’a été détecté.', answer: 'no' };
      }
      return null;
    },
  },
  {
    id: 'q-timeout-dialog',
    text: 'AutoCAD était-il bloqué par une boîte de dialogue ou une commande en cours au moment de l’erreur ?',
    hint: 'Une fenêtre modale ouverte dans AutoCAD empêche le bridge de répondre dans le délai.',
    yesEliminates: ['long-script', 'bridge-hung'],
    noEliminates: ['bridge-timeout'],
    yesBoosts: { 'bridge-timeout': 8 },
  },
  {
    id: 'q-timeout-scope',
    text: 'L’opération échoue-t-elle même sur un petit périmètre (peu d’entités) ?',
    hint: 'Testez le même nœud sur une sélection réduite.',
    yesEliminates: ['long-script'],
    noEliminates: ['bridge-hung'],
    yesBoosts: { 'bridge-hung': 4 },
    noBoosts: { 'long-script': 10 },
  },
  {
    id: 'q-file-path-variable',
    text: 'Le chemin contient-il une variable non résolue (${...}) ou un lecteur réseau/UNC ?',
    hint: 'Vérifiez le paramètre de chemin et le panneau Variables du workflow.',
    yesEliminates: ['file-not-found', 'path-permission'],
    noEliminates: ['bad-path'],
    yesBoosts: { 'bad-path': 10 },
    autoCheck(diagnostic) {
      const haystack = `${diagnostic.errorMessage || ''} ${inputSummaryText(diagnostic)}`;
      if (/\$\{[^}]+\}|\\\\[^\\]+\\|UNC|lecteur réseau/i.test(haystack)) {
        return {
          outcome: 'Vérification automatique : le chemin ou le message contient une variable non résolue ou un chemin réseau/UNC.',
          answer: 'yes',
        };
      }
      return { outcome: 'Vérification automatique : aucun signe de variable non résolue ou de chemin UNC détecté.' };
    },
  },
  {
    id: 'q-file-exists',
    text: 'Le fichier existe-t-il réellement à ce chemin dans l’Explorateur Windows ?',
    hint: 'Copiez le chemin exact depuis le nœud et testez-le dans l’Explorateur.',
    yesEliminates: ['file-not-found'],
    noEliminates: ['path-permission'],
    yesBoosts: { 'path-permission': 8 },
  },
  {
    id: 'q-invalid-param',
    text: 'Un paramètre du nœud est-il vide, hors plage ou hors liste ?',
    hint: 'Contrôlez tous les champs du nœud et les valeurs des variables résolues.',
    yesEliminates: ['bridge-serialization', 'unsupported-option'],
    noEliminates: ['invalid-param'],
    yesBoosts: { 'invalid-param': 10 },
    autoCheck(diagnostic) {
      if (hasEmptyInput(diagnostic)) {
        return { outcome: 'Vérification automatique : au moins une entrée/paramètre est vide ou absent.', answer: 'yes' };
      }
      return { outcome: 'Vérification automatique : aucune entrée vide détectée ; une valeur hors plage reste possible.' };
    },
  },
  {
    id: 'q-invalid-plugin-option',
    text: 'Le nœud utilise-t-il une brique ou une option ajoutée récemment, non testée avec ce bundle ?',
    hint: 'Désactivez les briques optionnelles ou testez avec un nœud simple.',
    yesEliminates: ['bridge-serialization'],
    noEliminates: ['unsupported-option'],
    yesBoosts: { 'unsupported-option': 10 },
  },
  {
    id: 'q-python-exception',
    text: 'Le message d’erreur contient-il une trace d’exception Python (Traceback, TypeError, KeyError, résultat non JSON…) ?',
    hint: 'Regardez le stdout/stderr ou le détail de l’erreur du worker Python.',
    yesEliminates: ['python-timeout', 'python-data-invalid'],
    noEliminates: ['python-runtime', 'python-data-invalid'],
    yesBoosts: { 'python-runtime': 10 },
    noBoosts: { 'python-timeout': 10 },
    autoCheck(diagnostic) {
      const message = diagnostic.errorMessage || '';
      if (/traceback|typeerror|keyerror|valueerror|nameerror|json|exception|result non/i.test(message)) {
        return { outcome: 'Vérification automatique : le message contient une trace d’exception Python.', answer: 'yes' };
      }
      if (/timeout|time limit|délai|delai|boucle/i.test(message)) {
        return { outcome: 'Vérification automatique : le message indique un dépassement de délai.', answer: 'no' };
      }
      return { outcome: 'Vérification automatique : impossible de qualifier l’erreur Python depuis le seul message.' };
    },
  },
  {
    id: 'q-unknown-inputs-complete',
    text: 'Les entrées affichées dans l’inspecteur I/O sont-elles complètes et du type attendu ?',
    hint: 'Ouvrez l’onglet I/O du nœud et vérifiez les ports absents ou vides.',
    yesEliminates: ['unknown-input'],
    noEliminates: ['unknown-runtime', 'unknown-network'],
    noBoosts: { 'unknown-input': 10 },
    autoCheck(diagnostic) {
      if (hasEmptyInput(diagnostic)) {
        return { outcome: 'Vérification automatique : au moins une entrée est absente ou nulle.', answer: 'no' };
      }
      return { outcome: 'Vérification automatique : aucune entrée vide détectée, mais le type ou le contenu reste à confirmer.' };
    },
  },
  {
    id: 'q-unknown-isolated-run',
    text: 'Le même nœud réussit-il lorsqu’il est exécuté seul avec les mêmes entrées ?',
    hint: 'Sélectionnez uniquement ce nœud et relancez-le.',
    yesEliminates: ['unknown-runtime', 'unknown-input'],
    noEliminates: ['unknown-network'],
    yesBoosts: { 'unknown-network': 8 },
  },
  {
    id: 'q-unknown-persistent',
    text: 'L’erreur persiste-t-elle après un rechargement complet d’AutoCAD ou du bridge ?',
    hint: 'Relancez AutoCAD/bridge puis reproduisez l’erreur.',
    yesEliminates: ['unknown-network'],
    noEliminates: ['unknown-runtime'],
    yesBoosts: { 'unknown-runtime': 6 },
    noBoosts: { 'unknown-network': 10 },
  },
];

export function activeCauseIds(causes: { causeId: string; eliminated?: boolean }[]): Set<string> {
  return new Set(causes.filter(c => !c.eliminated).map(c => c.causeId));
}

export function questionEliminationCoverage(question: InquiryQuestion, causeIds: Set<string>): number {
  const covered = new Set([...question.yesEliminates, ...question.noEliminates]);
  let count = 0;
  for (const id of covered) {
    if (causeIds.has(id)) count++;
  }
  return count;
}

export function isInquiryQuestionEligible(question: InquiryQuestion, causeIds: Set<string>): boolean {
  return questionEliminationCoverage(question, causeIds) >= 2;
}

export function getInquiryQuestionsForDiagnostic(diagnostic: ExecutionDiagnostic): InquiryQuestion[] {
  const diagnosticCauseIds = new Set(diagnostic.causes.map(c => c.id));
  return INQUIRY_QUESTIONS.filter(q =>
    [...q.yesEliminates, ...q.noEliminates].some(id => diagnosticCauseIds.has(id)),
  );
}

function chooseNextQuestion(
  diagnostic: ExecutionDiagnostic,
  remaining: InquiryHypothesis[],
  askedIds: Set<string>,
  maxQuestions: number,
  askedCount: number,
): InquiryQuestion | null {
  if (askedCount >= maxQuestions || remaining.length < 2) return null;
  const ids = activeCauseIds(remaining);
  const candidates = getInquiryQuestionsForDiagnostic(diagnostic)
    .filter(q => !askedIds.has(q.id))
    .map((q, index) => ({ q, index, coverage: questionEliminationCoverage(q, ids) }))
    .filter(item => item.coverage >= 2)
    .sort((a, b) => b.coverage - a.coverage || a.index - b.index);
  return candidates.length ? candidates[0].q : null;
}

function buildResolution(top: InquiryHypothesis, reason: string): InquiryResolution {
  return {
    causeId: top.causeId,
    title: top.title,
    summary: top.summary,
    confidence: top.confidence,
    reason,
  };
}

function evaluateInquiry(
  diagnostic: ExecutionDiagnostic,
  hypotheses: InquiryHypothesis[],
  asked: InquiryAskedEntry[],
  autoVerifications: InquiryState['autoVerifications'],
  maxQuestions: number,
): InquiryState {
  const remaining = hypotheses
    .filter(h => !h.eliminated)
    .slice()
    .sort((a, b) => b.confidence - a.confidence);
  const eliminated = hypotheses.filter(h => h.eliminated);
  const baseState = {
    diagnosticId: diagnostic.id,
    maxQuestions,
    asked,
    hypotheses,
    remaining,
    eliminated,
    autoVerifications,
    evidence: diagnostic.evidence,
    inputs: diagnostic.inputs,
    facts: diagnostic.facts,
  };

  if (!remaining.length) {
    return {
      ...baseState,
      status: 'undetermined',
      questionNumber: asked.length,
      currentQuestion: null,
      resolution: null,
    };
  }

  const top = remaining[0];
  const others = remaining.slice(1);
  if (top.confidence >= INQUIRY_RESOLVED_THRESHOLD) {
    return {
      ...baseState,
      status: 'resolved',
      questionNumber: asked.length,
      currentQuestion: null,
      resolution: buildResolution(top, `Cause principale à ${top.confidence} % (seuil de certitude ${INQUIRY_RESOLVED_THRESHOLD} % atteint).`),
    };
  }
  if (others.every(c => c.confidence < INQUIRY_OTHER_FLOOR)) {
    return {
      ...baseState,
      status: 'resolved',
      questionNumber: asked.length,
      currentQuestion: null,
      resolution: buildResolution(
        top,
        remaining.length === 1
          ? 'Seule hypothèse restante après élimination des autres causes.'
          : `Toutes les autres hypothèses sont sous ${INQUIRY_OTHER_FLOOR} %.`,
      ),
    };
  }
  if (asked.length >= maxQuestions) {
    if (top.confidence > INQUIRY_MAJORITY_THRESHOLD) {
      return {
        ...baseState,
        status: 'resolved',
        questionNumber: asked.length,
        currentQuestion: null,
        resolution: buildResolution(top, `Hypothèse majoritaire (${top.confidence} %) après ${asked.length} questions.`),
      };
    }
    return {
      ...baseState,
      status: 'undetermined',
      questionNumber: asked.length,
      currentQuestion: null,
      resolution: null,
    };
  }

  const askedIds = new Set(asked.map(a => a.questionId));
  const nextQuestion = chooseNextQuestion(diagnostic, remaining, askedIds, maxQuestions, asked.length);
  if (!nextQuestion) {
    if (top.confidence > INQUIRY_MAJORITY_THRESHOLD) {
      return {
        ...baseState,
        status: 'resolved',
        questionNumber: asked.length,
        currentQuestion: null,
        resolution: buildResolution(top, `Hypothèse majoritaire (${top.confidence} %) — aucune question plus discriminante disponible.`),
      };
    }
    return {
      ...baseState,
      status: 'undetermined',
      questionNumber: asked.length,
      currentQuestion: null,
      resolution: null,
    };
  }

  return {
    ...baseState,
    status: 'in_progress',
    questionNumber: asked.length + 1,
    currentQuestion: nextQuestion,
    resolution: null,
  };
}

export function createInquiryState(
  diagnostic: ExecutionDiagnostic,
  maxQuestions = INQUIRY_MAX_QUESTIONS,
): InquiryState {
  const hypotheses: InquiryHypothesis[] = diagnostic.causes.map(cause => ({
    causeId: cause.id,
    title: cause.title,
    summary: cause.summary,
    confidence: clamp(cause.confidence),
    baseConfidence: clamp(cause.confidence),
    eliminated: false,
    boostedBy: [],
  }));
  return evaluateInquiry(diagnostic, hypotheses, [], [], Math.max(1, maxQuestions));
}

function applyAnswerEffects(
  hypotheses: InquiryHypothesis[],
  question: InquiryQuestion,
  effectiveAnswer: 'yes' | 'no',
  reason: string,
): InquiryHypothesis[] {
  const eliminates = effectiveAnswer === 'yes' ? question.yesEliminates : question.noEliminates;
  const boosts = (effectiveAnswer === 'yes' ? question.yesBoosts : question.noBoosts) || {};
  return hypotheses.map(h => {
    if (h.eliminated) return h;
    let eliminated: boolean = h.eliminated;
    let eliminationReason = h.eliminationReason;
    if (eliminates.includes(h.causeId)) {
      eliminated = true;
      eliminationReason = `${reason} — ${question.text}`;
    }
    let confidence = h.confidence;
    const boost = boosts[h.causeId];
    const boostedBy = h.boostedBy.slice();
    if (typeof boost === 'number' && !eliminated) {
      confidence = clamp(confidence + boost);
      boostedBy.push(question.id);
    }
    if (eliminated) confidence = 0;
    return { ...h, eliminated, eliminationReason, confidence, boostedBy };
  });
}

export function answerInquiryQuestion(
  state: InquiryState,
  diagnostic: ExecutionDiagnostic,
  questionId: string,
  answer: InquiryAnswer,
): InquiryState {
  if (state.status !== 'in_progress' || !state.currentQuestion || state.currentQuestion.id !== questionId) {
    return state;
  }
  const question = state.currentQuestion;
  const askedEntry: InquiryAskedEntry = {
    questionId: question.id,
    questionText: question.text,
    answer,
  };
  let effectiveAnswer: 'yes' | 'no' | undefined = answer === 'yes' || answer === 'no' ? answer : undefined;
  let autoCheckOutcome: string | undefined;
  const autoVerifications = state.autoVerifications.slice();

  if (answer === 'unknown' && question.autoCheck) {
    const check = question.autoCheck(diagnostic);
    if (check) {
      autoCheckOutcome = check.outcome;
      autoVerifications.push({ questionId: question.id, questionText: question.text, outcome: check.outcome });
      if (check.answer) effectiveAnswer = check.answer;
    }
  }

  if (effectiveAnswer) {
    askedEntry.effectiveAnswer = effectiveAnswer;
  }
  if (autoCheckOutcome) {
    askedEntry.autoCheckOutcome = autoCheckOutcome;
  }
  const asked = [...state.asked, askedEntry];
  let hypotheses = state.hypotheses;
  if (effectiveAnswer) {
    const reason = answer === 'unknown'
      ? 'Vérification automatique'
      : effectiveAnswer === 'yes' ? 'Réponse « Oui »' : 'Réponse « Non »';
    hypotheses = applyAnswerEffects(hypotheses, question, effectiveAnswer, reason);
  }
  return evaluateInquiry(diagnostic, hypotheses, asked, autoVerifications, state.maxQuestions);
}

export function inquiryAnswerLabel(answer: InquiryAnswer): string {
  if (answer === 'yes') return 'Oui';
  if (answer === 'no') return 'Non';
  return 'Je ne sais pas';
}
