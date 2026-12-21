/**
 * Diagnostic déterministe des échecs et faux succès d'exécution.
 * Aucun appel réseau, aucun LLM : uniquement des faits observés et des causes classées par confiance.
 */

export type DiagnosticKind = 'execution-error' | 'result-anomaly';
export type DiagnosticSeverity = 'error' | 'warning';
export type DiagnosticActionKind = 'app' | 'advice';

export interface DiagnosticCause {
  id: string;
  title: string;
  summary: string;
  confidence: number;
  evidence: string[];
}

export interface DiagnosticEvidence {
  label: string;
  value: string;
}

export interface DiagnosticInputSummary {
  port: string;
  summary: string;
}

export interface DiagnosticAction {
  id: string;
  label: string;
  kind: DiagnosticActionKind;
  hint?: string;
}

export interface ExecutionDiagnostic {
  id: string;
  createdAt: string;
  kind: DiagnosticKind;
  severity: DiagnosticSeverity;
  nodeId: string;
  nodeDefId: string;
  nodeCode: string;
  nodeName: string;
  title: string;
  summary: string;
  errorMessage?: string;
  causes: DiagnosticCause[];
  evidence: DiagnosticEvidence[];
  inputs: DiagnosticInputSummary[];
  actions: DiagnosticAction[];
  facts: Record<string, string | number | boolean>;
  simulation: boolean;
  live: boolean;
  source?: string;
  elapsedMs?: number;
}

export interface DiagnosticNodeRef {
  id: string;
  defId: string;
  params?: Record<string, string | number | boolean>;
}

export interface BuildDiagnosticInput {
  node: DiagnosticNodeRef;
  nodeCode: string;
  nodeName: string;
  inputs?: Record<string, unknown>;
  outputs?: Record<string, unknown>;
  connectedInputs?: string[];
  error?: string;
  simulation: boolean;
  live: boolean;
  source?: string;
  elapsedMs?: number;
  runtimeLabel?: string;
}

function clip(value: string, max = 220): string {
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function hasDirectory(target: string): boolean {
  return /[\\/]/.test(target);
}

function directoryOf(target: string): string {
  const parts = target.split(/[\\/]/);
  parts.pop();
  return parts.join(target.includes('\\') ? '\\' : '/') || target;
}

function fileNameOf(target: string): string {
  return target.split(/[\\/]/).pop() || target;
}

export function summarizeDiagnosticValue(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return 'absent';
  if (Array.isArray(value)) {
    const first = value[0];
    const hint = first && typeof first === 'object' && 'handle' in (first as object)
      ? ` · 1er handle ${String((first as { handle?: unknown }).handle)}`
      : '';
    return `${value.length} élément(s)${hint}`;
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (Array.isArray(obj.rows)) return `DataTable · ${obj.rows.length} ligne(s)`;
    if (Array.isArray(obj.entities)) return `Collection · ${obj.entities.length} entité(s)`;
    if (Array.isArray(obj.items)) return `Collection · ${obj.items.length} élément(s)`;
    const keys = Object.keys(obj);
    return keys.length ? `Objet · ${keys.slice(0, 5).join(', ')}${keys.length > 5 ? '…' : ''}` : 'Objet vide';
  }
  if (typeof value === 'boolean') return value ? 'oui' : 'non';
  if (typeof value === 'number') return String(value);
  return clip(String(value), 120);
}

export function summarizeDiagnosticInputs(inputs: Record<string, unknown> | undefined): DiagnosticInputSummary[] {
  if (!inputs) return [];
  return Object.entries(inputs).map(([port, value]) => ({ port, summary: summarizeDiagnosticValue(value) }));
}

function formatInputsSummary(summaries: DiagnosticInputSummary[]): string {
  return summaries.length ? summaries.map(item => `${item.port} = ${item.summary}`).join(' · ') : 'aucune';
}

export function extractExportRowCount(outputs: Record<string, unknown> | undefined): number | undefined {
  if (!outputs) return undefined;
  if (typeof outputs.rows === 'number' && Number.isFinite(outputs.rows)) return outputs.rows;
  const table = outputs.table;
  if (table && typeof table === 'object' && Array.isArray((table as { rows?: unknown }).rows)) {
    return (table as { rows: unknown[] }).rows.length;
  }
  return undefined;
}

function clampConfidence(value: number): number {
  return Math.max(5, Math.min(96, Math.round(value)));
}

function normalizeCauses(causes: DiagnosticCause[]): DiagnosticCause[] {
  const byId = new Map<string, DiagnosticCause>();
  for (const cause of causes) {
    const next = { ...cause, confidence: clampConfidence(cause.confidence), evidence: cause.evidence.filter(Boolean) };
    const existing = byId.get(next.id);
    if (!existing || next.confidence > existing.confidence) byId.set(next.id, next);
  }
  return [...byId.values()].sort((a, b) => b.confidence - a.confidence).slice(0, 4);
}

function dedupeActions(actions: DiagnosticAction[]): DiagnosticAction[] {
  const seen = new Set<string>();
  const result: DiagnosticAction[] = [];
  for (const action of actions) {
    if (seen.has(action.id)) continue;
    seen.add(action.id);
    result.push(action);
  }
  return result;
}

function mergeEvidence(items: DiagnosticEvidence[]): DiagnosticEvidence[] {
  const seen = new Set<string>();
  const result: DiagnosticEvidence[] = [];
  for (const item of items) {
    const key = `${item.label}|${item.value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

function sourceLabel(source: string | undefined): string {
  if (!source) return 'inconnue';
  if (source === 'live-flask') return 'Bridge réel via Flask';
  if (source === 'live-direct') return 'Bridge réel direct';
  if (source === 'local-core') return 'Cœur local';
  return 'Démonstration locale';
}

const ACTION_SELECT_NODE: DiagnosticAction = { id: 'select-node', label: 'Sélectionner le nœud', kind: 'app' };
const ACTION_RERUN_NODE: DiagnosticAction = { id: 'rerun-node', label: 'Relancer depuis ce nœud', kind: 'app' };
const ACTION_OPEN_CONSOLE: DiagnosticAction = { id: 'open-console', label: 'Voir la console', kind: 'app' };
const ACTION_OPEN_CONNECTOR: DiagnosticAction = { id: 'open-connector', label: 'Ouvrir le connecteur AutoCAD', kind: 'app' };
const ACTION_OPEN_HELP: DiagnosticAction = { id: 'open-help-troubleshoot', label: 'Guide de dépannage Bridge', kind: 'app' };
const ACTION_OPEN_TWIN: DiagnosticAction = { id: 'open-twin', label: 'Lancer le pré-vol du jumeau', kind: 'app' };

interface ErrorClassification {
  title: string;
  summary: string;
  causes: DiagnosticCause[];
  actions: DiagnosticAction[];
  tag: string;
}

function classifyExecutionError(input: BuildDiagnosticInput, errorMsg: string): ErrorClassification {
  const raw = clip(errorMsg, 240);
  const mode = input.runtimeLabel || `${input.live ? 'Bridge réel' : 'Démo locale'} · ${input.simulation ? 'Dry-run' : 'Écriture'}`;
  const baseEvidence = [`Erreur reçue : ${raw}`, `Mode : ${mode}`];
  const lower = errorMsg.toLowerCase();

  if (/security_violation|code python refusé|accès interdit|instruction interdite/.test(lower)) {
    return {
      title: 'Code Python refusé par le bac à sable',
      summary: 'Le script contient une instruction ou un identifiant interdit par le moteur de sécurité.',
      tag: 'PYTHON_BLOCKED',
      causes: [
        {
          id: 'python-blocked',
          title: 'Instruction Python interdite',
          summary: 'Le script utilise un import, un attribut ou un accès système bloqué par la politique de sécurité.',
          confidence: 92,
          evidence: baseEvidence,
        },
        {
          id: 'python-ast-identifier',
          title: 'Identifiant réservé dans le code',
          summary: 'Un nom commençant par « _ » ou un attribut sensible (__class__, getattr…) déclenche le blocage AST.',
          confidence: 34,
          evidence: ['Le contrôle AST inspecte les imports, attributs et noms privés.'],
        },
      ],
      actions: [ACTION_SELECT_NODE, ACTION_OPEN_CONSOLE],
    };
  }

  if (/unreachable|econnrefused|failed to fetch|networkerror|load failed|err_connection|injoignable|bridge.*(arrêt|inactif|hors)/.test(lower)) {
    return {
      title: 'Bridge AutoCAD injoignable',
      summary: 'L’application n’a pas pu joindre le serveur local du plugin AutoCAD. Aucune écriture n’a été effectuée.',
      tag: 'BRIDGE_UNREACHABLE',
      causes: [
        {
          id: 'bridge-offline',
          title: 'AutoCAD ou le bridge n’est pas démarré',
          summary: 'Le port HTTP local ne répond pas. Ouvrez AutoCAD avec le bundle KJLAutomationStudioBridge chargé.',
          confidence: 90,
          evidence: baseEvidence,
        },
        {
          id: 'bridge-wrong-port',
          title: 'Port ou version AutoCAD incorrects',
          summary: 'Le plug-in écoute peut-être sur un autre port, ou la session AutoCAD active ne correspond pas à la version ciblée.',
          confidence: 34,
          evidence: ['Vérifiez le port et la version dans le connecteur AutoCAD.'],
        },
        {
          id: 'plugin-not-loaded',
          title: 'Bundle plugin non chargé',
          summary: 'Le fichier .bundle n’est pas déployé ou l’autoloader AutoCAD ne l’a pas chargé au démarrage.',
          confidence: 24,
          evidence: ['Vérifiez le déploiement du bundle dans le dossier Plugins AutoCAD.'],
        },
      ],
      actions: [ACTION_OPEN_CONNECTOR, ACTION_OPEN_HELP, ACTION_RERUN_NODE, ACTION_OPEN_CONSOLE],
    };
  }

  if (/401|403|unauthorized|forbidden|jeton|token.*invalide|auth.*refus/.test(lower)) {
    return {
      title: 'Authentification refusée par le bridge',
      summary: 'Le serveur local a refusé le jeton d’authentification de l’application.',
      tag: 'AUTH_REFUSED',
      causes: [
        {
          id: 'auth-token-mismatch',
          title: 'Jeton d’authentification désynchronisé',
          summary: 'Le jeton configuré dans l’application ne correspond plus à celui attendu par le plugin ou Flask.',
          confidence: 92,
          evidence: baseEvidence,
        },
        {
          id: 'auth-token-missing',
          title: 'Jeton absent de la requête',
          summary: 'L’en-tête d’authentification n’a pas été transmis ou a été vidé après rechargement des réglages.',
          confidence: 32,
          evidence: ['Vérifiez les réglages du connecteur et relancez le bridge.'],
        },
      ],
      actions: [ACTION_OPEN_CONNECTOR, ACTION_RERUN_NODE, ACTION_OPEN_CONSOLE],
    };
  }

  if (/timeout|timed out|aborterror|délai dépassé|delai depasse|time limit/.test(lower)) {
    return {
      title: 'Délai d’attente dépassé',
      summary: 'L’opération n’a pas répondu dans le temps imparti. Le dessin n’est pas nécessairement modifié.',
      tag: 'TIMEOUT',
      causes: [
        {
          id: 'bridge-timeout',
          title: 'AutoCAD occupé ou opération trop longue',
          summary: 'Le plugin n’a pas terminé dans le délai configuré (transaction longue, dessin volumineux ou boîte de dialogue ouverte).',
          confidence: 76,
          evidence: baseEvidence,
        },
        {
          id: 'long-script',
          title: 'Traitement trop volumineux',
          summary: 'Le nombre d’entités ou la durée du script dépasse la limite de temps.',
          confidence: 42,
          evidence: ['Réduisez le périmètre ou augmentez le délai de l’opération.'],
        },
        {
          id: 'bridge-hung',
          title: 'Bridge figé',
          summary: 'Le serveur local ne répond plus et nécessite un redémarrage d’AutoCAD.',
          confidence: 26,
          evidence: ['Testez la santé du bridge dans le connecteur AutoCAD.'],
        },
      ],
      actions: [ACTION_OPEN_CONNECTOR, ACTION_RERUN_NODE, ACTION_OPEN_CONSOLE],
    };
  }

  if (/variable|missing|\$\{/.test(lower) && /introuvable|absent|missing|non définie|undefined/.test(lower)) {
    return {
      title: 'Variable de workflow introuvable',
      summary: 'Une variable référencée dans les paramètres du nœud n’est pas définie.',
      tag: 'MISSING_VARIABLE',
      causes: [
        {
          id: 'missing-variable',
          title: 'Variable non définie dans le workflow',
          summary: 'La variable utilisée dans un paramètre n’existe pas ou a été renommée.',
          confidence: 88,
          evidence: baseEvidence,
        },
        {
          id: 'variable-typo',
          title: 'Nom de variable mal orthographié',
          summary: 'La casse ou l’accentuation du nom ne correspond pas à la variable déclarée.',
          confidence: 38,
          evidence: ['Vérifiez le panneau Variables du workflow.'],
        },
      ],
      actions: [ACTION_SELECT_NODE, ACTION_OPEN_CONSOLE],
    };
  }

  if (/introuvable|not found|fichier.*absent|file.*missing|no such file/.test(lower)) {
    return {
      title: 'Fichier ou ressource introuvable',
      summary: 'Le chemin demandé ne correspond à aucun fichier accessible.',
      tag: 'FILE_NOT_FOUND',
      causes: [
        {
          id: 'file-not-found',
          title: 'Fichier absent du chemin demandé',
          summary: 'Le fichier n’existe pas ou se trouve dans un autre dossier.',
          confidence: 82,
          evidence: baseEvidence,
        },
        {
          id: 'bad-path',
          title: 'Chemin mal formé ou non résolu',
          summary: 'Le chemin contient une variable non résolue ou un séparateur invalide.',
          confidence: 40,
          evidence: ['Vérifiez le paramètre de chemin du nœud.'],
        },
        {
          id: 'path-permission',
          title: 'Lecteur ou autorisation d’accès indisponible',
          summary: 'Le fichier existe peut-être mais le lecteur réseau ou les droits d’accès empêchent sa lecture.',
          confidence: 24,
          evidence: ['Vérifiez que le lecteur est monté et accessible depuis AutoCAD.'],
        },
      ],
      actions: [ACTION_SELECT_NODE, ACTION_RERUN_NODE, ACTION_OPEN_CONSOLE],
    };
  }

  if (/xlsx|classeur|workbook|export impossible|blob/.test(lower)) {
    const empty = /vide/.test(lower);
    const server = /http 500|http 502|http 503|openpyxl|flask|serveur/.test(lower);
    return {
      title: 'Export XLSX interrompu',
      summary: 'La génération ou le téléchargement du classeur Excel a échoué.',
      tag: empty ? 'XLSX_EMPTY' : server ? 'XLSX_SERVER' : 'XLSX_DOWNLOAD',
      causes: empty
        ? [
            {
              id: 'xlsx-empty',
              title: 'Classeur vide refusé',
              summary: 'Aucune ligne exploitable n’a été trouvée pour construire le classeur.',
              confidence: 84,
              evidence: baseEvidence,
            },
            {
              id: 'xlsx-data-invalid',
              title: 'Données d’entrée invalides',
              summary: 'La source ne contient pas de lignes ou de table valide.',
              confidence: 36,
              evidence: ['Vérifiez la sélection ou la table reliée au nœud Excel.'],
            },
          ]
        : [
            {
              id: server ? 'xlsx-server-error' : 'xlsx-download-blocked',
              title: server ? 'Erreur du serveur d’export Flask/OpenPyXL' : 'Téléchargement navigateur bloqué ou annulé',
              summary: server
                ? 'Le service Flask a renvoyé une erreur pendant la création du classeur.'
                : 'Le classeur a été préparé mais le navigateur n’a pas finalisé le téléchargement.',
              confidence: server ? 72 : 54,
              evidence: baseEvidence,
            },
            {
              id: server ? 'xlsx-data-invalid' : 'xlsx-server-error',
              title: server ? 'Données d’entrée invalides' : 'Erreur du serveur d’export Flask/OpenPyXL',
              summary: server
                ? 'Les lignes fournies contiennent des valeurs refusées par OpenPyXL.'
                : 'Le service d’export peut avoir échoué avant d’envoyer le fichier.',
              confidence: server ? 38 : 46,
              evidence: ['Le classeur est généré côté Flask puis téléchargé par le navigateur.'],
            },
            {
              id: server ? 'xlsx-download-blocked' : 'xlsx-data-invalid',
              title: server ? 'Téléchargement navigateur bloqué ou annulé' : 'Données d’entrée invalides',
              summary: server
                ? 'Le fichier a été créé côté serveur mais le navigateur ne l’a pas enregistré.'
                : 'Les lignes fournies contiennent des valeurs refusées par OpenPyXL.',
              confidence: server ? 18 : 22,
              evidence: ['Le classeur est généré côté Flask puis téléchargé par le navigateur.'],
            },
            {
              id: 'xlsx-popup-blocked',
              title: 'Téléchargement bloqué par le navigateur',
              summary: 'Une politique de téléchargement ou une fenêtre fermée trop tôt peut annuler le fichier.',
              confidence: 24,
              evidence: ['Autorisez les téléchargements pour cette page puis relancez l’export.'],
            },
          ],
      actions: [ACTION_SELECT_NODE, ACTION_RERUN_NODE, ACTION_OPEN_CONSOLE],
    };
  }

  if (/http 400|http 422|invalide|invalid|paramètre|parameter/.test(lower)) {
    return {
      title: 'Paramètres refusés par le bridge',
      summary: 'Le serveur a compris la requête mais a rejeté les paramètres transmis.',
      tag: 'INVALID_INPUT',
      causes: [
        {
          id: 'invalid-param',
          title: 'Valeur de paramètre invalide',
          summary: 'Un paramètre est vide, hors plage ou mal formaté pour ce nœud.',
          confidence: 72,
          evidence: baseEvidence,
        },
        {
          id: 'bridge-serialization',
          title: 'Format de données incompatible',
          summary: 'La structure envoyée ne respecte pas le contrat attendu par le plugin.',
          confidence: 36,
          evidence: ['Ouvrez l’inspecteur I/O du nœud pour vérifier les entrées.'],
        },
        {
          id: 'unsupported-option',
          title: 'Option non supportée par cette version du plugin',
          summary: 'Une brique, une option ou une combinaison n’est pas prise en charge par la version déployée.',
          confidence: 22,
          evidence: ['Vérifiez la version du bundle et les options actives du nœud.'],
        },
      ],
      actions: [ACTION_SELECT_NODE, ACTION_RERUN_NODE, ACTION_OPEN_CONSOLE],
    };
  }

  if (/python/.test(lower)) {
    return {
      title: 'Script Python en erreur',
      summary: 'Le worker Python a échoué pendant l’exécution du script.',
      tag: 'PYTHON_RUNTIME',
      causes: [
        {
          id: 'python-runtime',
          title: 'Erreur d’exécution du script',
          summary: 'Le code a levé une exception ou produit un résultat non sérialisable en JSON.',
          confidence: 68,
          evidence: baseEvidence,
        },
        {
          id: 'python-timeout',
          title: 'Traitement trop long ou boucle infinie',
          summary: 'Le script a dépassé le délai autorisé.',
          confidence: 30,
          evidence: ['Vérifiez les boucles et le volume de données traité.'],
        },
        {
          id: 'python-data-invalid',
          title: 'Données d’entrée inadaptées au script',
          summary: 'Le script attend des clés ou un type de données que les entités fournies ne contiennent pas.',
          confidence: 22,
          evidence: ['Vérifiez les champs utilisés dans le script et la structure des entités reçues.'],
        },
      ],
      actions: [ACTION_SELECT_NODE, ACTION_OPEN_CONSOLE],
    };
  }

  return {
    title: 'Échec d’exécution du nœud',
    summary: 'Le nœud a échoué avec une erreur non reconnue. Les causes ci-dessous sont des hypothèses à vérifier.',
    tag: 'UNKNOWN_ERROR',
    causes: [
      {
        id: 'unknown-runtime',
        title: 'Erreur interne du nœud ou du plugin',
        summary: 'Le traitement a levé une exception inattendue pendant l’exécution.',
        confidence: 40,
        evidence: baseEvidence,
      },
      {
        id: 'unknown-input',
        title: 'Données d’entrée inattendues',
        summary: 'Le format ou le contenu des entrées ne correspond pas à ce que le nœud attend.',
        confidence: 32,
        evidence: ['Vérifiez les entrées affichées dans l’inspecteur I/O.'],
      },
      {
        id: 'unknown-network',
        title: 'Incident réseau transitoire',
        summary: 'Une requête locale a été interrompue temporairement.',
        confidence: 18,
        evidence: ['Relancez le nœud pour vérifier si l’erreur est reproductible.'],
      },
    ],
    actions: [ACTION_SELECT_NODE, ACTION_RERUN_NODE, ACTION_OPEN_CONSOLE],
  };
}

interface AnomalyResult {
  title: string;
  summary: string;
  causes: DiagnosticCause[];
  evidence: DiagnosticEvidence[];
  actions: DiagnosticAction[];
  facts: Record<string, string | number | boolean>;
}

function buildExportEmptyAnomaly(
  input: BuildDiagnosticInput,
  requestedPath: string,
  connectedInputs: string[],
): AnomalyResult {
  const inputSummaries = summarizeDiagnosticInputs(input.inputs);
  const connected = connectedInputs.includes('entities')
    || input.inputs?.entities !== undefined
    || input.inputs?.table !== undefined;
  const hasWildcard = connectedInputs.some(p => p !== 'path');
  const mode = input.runtimeLabel || `${input.live ? 'Bridge réel' : 'Démo locale'} · ${input.simulation ? 'Dry-run' : 'Écriture'}`;
  const pathLabel = requestedPath || 'inventaire_R+2.xlsx';
  const inputsText = formatInputsSummary(inputSummaries);
  const baseEvidence = [
    'Lignes préparées : 0',
    `Entrées reçues : ${inputsText}`,
    `Mode : ${mode}`,
  ];

  const causes: DiagnosticCause[] = connected
    ? [
        {
          id: 'upstream-empty',
          title: 'La sélection reçue est vide',
          summary: 'Le nœud source est relié mais sa sortie contient 0 entité : filtre trop strict, calque/motif absent ou sélection non exécutée.',
          confidence: 74,
          evidence: [...baseEvidence, 'Le port entities est relié mais ne fournit aucune entité.'],
        },
        {
          id: 'filter-too-strict',
          title: 'Filtre ou motif de sélection trop restrictif',
          summary: 'Le bloc, le calque ou le motif demandé ne correspond à aucune entité du dessin actif.',
          confidence: 46,
          evidence: ['Vérifiez le motif (nom de bloc, calque, type) et relancez la sélection avant l’export.'],
        },
        {
          id: 'upstream-not-run',
          title: 'Nœud de sélection exécuté après l’export ou ignoré',
          summary: 'L’export peut avoir utilisé une sortie vide d’un nœud amont non exécuté ou interrompu.',
          confidence: 28,
          evidence: ['Relancez le workflow complet depuis le début pour recalculer les sorties amont.'],
        },
        {
          id: 'stale-export-input',
          title: 'Entrée d’export obsolète ou mauvais port relié',
          summary: 'Le câble arrive sur un port différent de « entities » ou la sortie amont n’a pas été recalculée avant l’export.',
          confidence: 22,
          evidence: ['Vérifiez que le câble arrive bien sur l’entrée entities et non sur une autre entrée.'],
        },
      ]
    : [
        {
          id: 'export-input-unconnected',
          title: 'Aucune sélection reliée au nœud Excel',
          summary: 'Le port « entities » n’est relié à aucun nœud de sélection : le classeur est construit avec 0 ligne.',
          confidence: 86,
          evidence: [...baseEvidence, ...(hasWildcard ? [`Ports reliés : ${connectedInputs.join(', ')}`] : ['Aucun câble entrant détecté sur ce nœud.'])],
        },
        {
          id: 'upstream-empty',
          title: 'Sélection amont vide',
          summary: 'Même une fois reliée, la sélection source ne remonte aucune entité.',
          confidence: 30,
          evidence: ['Exécutez le nœud de sélection seul pour vérifier son compteur d’entités.'],
        },
      ];

  return {
    title: 'Export Excel vide — aucun livrable fiable',
    summary: connected
      ? `Le classeur a été préparé avec 0 ligne : la sélection reçue est vide. Aucun fichier n’a été écrit vers ${pathLabel}.`
      : `Le classeur a été préparé avec 0 ligne car aucune sélection n’est reliée au nœud Excel. Aucun fichier n’a été écrit vers ${pathLabel}.`,
    causes: normalizeCauses(causes),
    evidence: [
      { label: 'Lignes préparées', value: '0' },
      { label: 'Entrées reçues', value: inputsText },
      { label: 'Mode', value: mode },
      { label: 'Chemin demandé', value: pathLabel },
      { label: 'Téléchargement', value: 'aucun (export ignoré car 0 ligne)' },
    ],
    actions: dedupeActions([
      ACTION_SELECT_NODE,
      {
        id: 'connect-selection',
        label: 'Relier la sortie entities du nœud de sélection',
        kind: 'advice',
        hint: 'Branchez la sortie entities vers l’entrée entities de Excel.ExportEntities, exécutez la sélection puis relancez l’export.',
      },
      {
        id: 'verify-upstream-selection',
        label: 'Vérifier le filtre / motif de sélection',
        kind: 'advice',
        hint: 'Contrôlez le nom de bloc, le calque et le type sélectionnés, puis vérifiez que le nœud amont produit bien des entités.',
      },
      ACTION_RERUN_NODE,
      ACTION_OPEN_TWIN,
      ACTION_OPEN_CONSOLE,
    ]),
    facts: {
      rows: 0,
      inputConnected: connected,
      hasDirectory: hasDirectory(requestedPath),
      requestedPath,
      live: input.live,
      simulation: input.simulation,
    },
  };
}

function buildExportDownloadAnomaly(
  input: BuildDiagnosticInput,
  requestedPath: string,
  rows: number,
): AnomalyResult {
  const outputs = input.outputs || {};
  const workbook = String(outputs.workbook || '') || fileNameOf(requestedPath);
  const dir = directoryOf(requestedPath);
  const mode = input.runtimeLabel || `${input.live ? 'Bridge réel' : 'Démo locale'} · ${input.simulation ? 'Dry-run' : 'Écriture'}`;
  const requestedFileName = fileNameOf(requestedPath);

  const causes: DiagnosticCause[] = [
    {
      id: 'browser-download-mode',
      title: 'Le fichier part dans les téléchargements du navigateur',
      summary: `En mode Bridge réel, Excel.ExportEntities renvoie le classeur via Flask puis déclenche un téléchargement navigateur. Le dossier ${dir} n’est pas écrit sur le disque par l’application.`,
      confidence: 94,
      evidence: [
        `Chemin demandé : ${requestedPath}`,
        `Nom réellement téléchargé : ${workbook}`,
        'Sortie du nœud : downloaded = true',
        `Le backend /api/bridge/export/xlsx renvoie les octets du classeur sans écrire dans ${dir}.`,
      ],
    },
    {
      id: 'requested-folder-ignored',
      title: 'Le dossier demandé est retiré du nom du fichier',
      summary: 'Seul le nom de base est conservé et assaini avant l’appel d’export ; le dossier n’est jamais transmis au serveur.',
      confidence: 78,
      evidence: [
        `Chemin demandé : ${requestedPath}`,
        `Nom de fichier transmis : ${workbook}`,
        `Le nom demandé « ${requestedFileName} » devient « ${workbook} » après assainissement.`,
      ],
    },
    {
      id: 'file-location-unverified',
      title: 'Emplacement final non vérifié par l’application',
      summary: 'Le navigateur gère l’emplacement du téléchargement ; l’application ne peut pas confirmer que le fichier est bien dans le dossier attendu.',
      confidence: 26,
      evidence: ['Vérifiez le dossier Téléchargements du navigateur ou sa boîte de dialogue de téléchargement.'],
    },
  ];

  return {
    title: `Fichier absent de ${dir}`,
    summary: `Le tableau de ${rows} ligne(s) a bien été préparé, mais le fichier n’a pas été écrit dans ${dir} : en mode réel ce nœud déclenche un téléchargement navigateur sous le nom « ${workbook} ».`,
    causes: normalizeCauses(causes),
    evidence: [
      { label: 'Lignes exportées', value: String(rows) },
      { label: 'Chemin demandé', value: requestedPath },
      { label: 'Nom du fichier', value: workbook },
      { label: 'Mode d’export', value: 'Téléchargement navigateur (downloadXlsxFromBackend)' },
      { label: 'Dossier cible', value: `${dir} — non utilisé pour l’écriture disque` },
      { label: 'Mode', value: mode },
    ],
    actions: dedupeActions([
      ACTION_SELECT_NODE,
      {
        id: 'open-browser-downloads',
        label: 'Récupérer le fichier dans les téléchargements du navigateur',
        kind: 'advice',
        hint: `Recherchez le fichier « ${workbook} » dans le dossier Téléchargements du navigateur.`,
      },
      {
        id: 'export-path-limitation',
        label: 'Le paramètre chemin ne choisit que le nom du fichier',
        kind: 'advice',
        hint: `En mode Bridge réel, le dossier ${dir} est ignoré par cet export : le classeur est téléchargé par le navigateur.`,
      },
      ACTION_RERUN_NODE,
      ACTION_OPEN_CONSOLE,
    ]),
    facts: {
      rows,
      requestedPath,
      workbook,
      downloaded: true,
      outputMode: 'browser-download',
      hasDirectory: hasDirectory(requestedPath),
      live: input.live,
      simulation: input.simulation,
    },
  };
}

function buildExportNotDownloadedAnomaly(
  input: BuildDiagnosticInput,
  requestedPath: string,
  rows: number,
): AnomalyResult {
  const mode = input.runtimeLabel || `${input.live ? 'Bridge réel' : 'Démo locale'} · ${input.simulation ? 'Dry-run' : 'Écriture'}`;
  return {
    title: 'Export Excel non finalisé',
    summary: `Le tableau de ${rows} ligne(s) est prêt mais aucune confirmation de téléchargement n’a été reçue pour ${requestedPath || 'le fichier demandé'}.`,
    causes: normalizeCauses([
      {
        id: 'download-not-confirmed',
        title: 'Téléchargement navigateur annulé ou bloqué',
        summary: 'Le navigateur n’a pas finalisé le téléchargement du classeur.',
        confidence: 64,
        evidence: [`Mode : ${mode}`, 'Sortie du nœud : downloaded = false'],
      },
      {
        id: 'export-not-triggered',
        title: 'Export non déclenché en mode réel',
        summary: 'Le nœud n’a pas exécuté le téléchargement alors que le mode réel est actif.',
        confidence: 36,
        evidence: ['Relancez le nœud et vérifiez que le mode réel est bien connecté.'],
      },
    ]),
    evidence: [
      { label: 'Lignes préparées', value: String(rows) },
      { label: 'Chemin demandé', value: requestedPath || 'inventaire_R+2.xlsx' },
      { label: 'Téléchargement', value: 'non confirmé' },
      { label: 'Mode', value: mode },
    ],
    actions: dedupeActions([
      ACTION_SELECT_NODE,
      {
        id: 'allow-downloads',
        label: 'Autoriser les téléchargements pour cette page',
        kind: 'advice',
        hint: 'Vérifiez la barre d’adresse du navigateur puis relancez l’export.',
      },
      ACTION_RERUN_NODE,
      ACTION_OPEN_CONSOLE,
    ]),
    facts: {
      rows,
      requestedPath,
      downloaded: false,
      hasDirectory: hasDirectory(requestedPath),
      live: input.live,
      simulation: input.simulation,
    },
  };
}

function buildLiveSimulatedAnomaly(input: BuildDiagnosticInput): AnomalyResult {
  const mode = input.runtimeLabel || `${input.live ? 'Bridge réel' : 'Démo locale'} · ${input.simulation ? 'Dry-run' : 'Écriture'}`;
  return {
    title: 'Résultat simulé alors que le mode réel est actif',
    summary: 'Le nœud a renvoyé un résultat de démonstration sans exécuter l’opération réelle. Le succès affiché est trompeur.',
    causes: normalizeCauses([
      {
        id: 'live-simulated-fallback',
        title: 'Retour simulé en mode Bridge réel',
        summary: 'Le nœud a produit une sortie marquée simulated = true alors que le mode réel était demandé.',
        confidence: 88,
        evidence: [`Mode : ${mode}`, `Source : ${sourceLabel(input.source)}`, 'Sortie du nœud : simulated = true'],
      },
      {
        id: 'node-live-unsupported',
        title: 'Nœud sans implémentation réelle',
        summary: 'Ce nœud ne possède pas de chemin live et retombe sur le comportement de démonstration.',
        confidence: 42,
        evidence: ['Utilisez un nœud compatible Bridge réel ou vérifiez le connecteur AutoCAD.'],
      },
    ]),
    evidence: [
      { label: 'Mode', value: mode },
      { label: 'Source', value: sourceLabel(input.source) },
      { label: 'Sortie simulée', value: 'simulated = true' },
    ],
    actions: dedupeActions([
      ACTION_SELECT_NODE,
      ACTION_OPEN_CONNECTOR,
      ACTION_RERUN_NODE,
      ACTION_OPEN_CONSOLE,
    ]),
    facts: {
      simulated: true,
      live: input.live,
      simulation: input.simulation,
    },
  };
}

export function buildExecutionDiagnostic(input: BuildDiagnosticInput): ExecutionDiagnostic | null {
  const inputsSummary = summarizeDiagnosticInputs(input.inputs);
  const connectedInputs = input.connectedInputs || [];
  const outputs = input.outputs || {};
  const mode = input.runtimeLabel || `${input.live ? 'Bridge réel' : 'Démo locale'} · ${input.simulation ? 'Dry-run' : 'Écriture'}`;
  const baseEvidence: DiagnosticEvidence[] = [
    { label: 'Nœud', value: `${input.nodeCode} · ${input.nodeName}` },
    { label: 'Mode', value: mode },
  ];
  if (input.source) baseEvidence.push({ label: 'Source', value: sourceLabel(input.source) });
  if (input.elapsedMs !== undefined) baseEvidence.push({ label: 'Durée', value: `${input.elapsedMs} ms` });
  if (connectedInputs.length) baseEvidence.push({ label: 'Entrées reliées', value: connectedInputs.join(', ') });
  if (inputsSummary.length) baseEvidence.push({ label: 'Entrées reçues', value: formatInputsSummary(inputsSummary) });

  const baseFacts: Record<string, string | number | boolean> = {
    live: input.live,
    simulation: input.simulation,
    connectedInputs: connectedInputs.join(','),
    connectedInputCount: connectedInputs.length,
    hasEmptyInput: Object.values(input.inputs || {}).some(value => value === undefined || value === null || (typeof value === 'string' && value.trim() === '')),
  };

  if (input.error) {
    const classification = classifyExecutionError(input, input.error);
    return {
      id: `${input.node.id}-err-${Date.now().toString(36)}`,
      createdAt: new Date().toISOString(),
      kind: 'execution-error',
      severity: 'error',
      nodeId: input.node.id,
      nodeDefId: input.node.defId,
      nodeCode: input.nodeCode,
      nodeName: input.nodeName,
      title: classification.title,
      summary: classification.summary,
      errorMessage: input.error,
      causes: normalizeCauses(classification.causes),
      evidence: mergeEvidence([...baseEvidence, { label: 'Erreur brute', value: clip(input.error, 280) }]),
      inputs: inputsSummary,
      actions: dedupeActions([ACTION_SELECT_NODE, ACTION_RERUN_NODE, ACTION_OPEN_CONSOLE, ...classification.actions]),
      facts: { ...baseFacts, error: true, tag: classification.tag },
      simulation: input.simulation,
      live: input.live,
      source: input.source,
      elapsedMs: input.elapsedMs,
    };
  }

  let anomaly: AnomalyResult | null = null;
  const defId = input.node.defId;

  if (defId === 'xl.export') {
    const rows = extractExportRowCount(outputs);
    const requestedPath = String(
      outputs.requestedPath
      ?? input.inputs?.path
      ?? input.node.params?.['in:path']
      ?? input.node.params?.path
      ?? 'inventaire_R+2.xlsx',
    ).trim();
    if (rows === 0) {
      anomaly = buildExportEmptyAnomaly(input, requestedPath, connectedInputs);
    } else if (input.live && !input.simulation && rows !== undefined && rows > 0 && outputs.downloaded === true && hasDirectory(requestedPath)) {
      anomaly = buildExportDownloadAnomaly(input, requestedPath, rows);
    } else if (input.live && !input.simulation && rows !== undefined && rows > 0 && outputs.downloaded === false) {
      anomaly = buildExportNotDownloadedAnomaly(input, requestedPath, rows);
    }
  }

  if (!anomaly && input.live && !input.simulation && outputs.simulated === true) {
    anomaly = buildLiveSimulatedAnomaly(input);
  }

  if (!anomaly) return null;

  return {
    id: `${input.node.id}-anomaly-${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    kind: 'result-anomaly',
    severity: 'warning',
    nodeId: input.node.id,
    nodeDefId: input.node.defId,
    nodeCode: input.nodeCode,
    nodeName: input.nodeName,
    title: anomaly.title,
    summary: anomaly.summary,
    causes: normalizeCauses(anomaly.causes),
    evidence: mergeEvidence([...baseEvidence, ...anomaly.evidence]),
    inputs: inputsSummary,
    actions: dedupeActions([ACTION_SELECT_NODE, ACTION_RERUN_NODE, ACTION_OPEN_CONSOLE, ...anomaly.actions]),
    facts: { ...baseFacts, ...anomaly.facts },
    simulation: input.simulation,
    live: input.live,
    source: input.source,
    elapsedMs: input.elapsedMs,
  };
}

export function diagnosticPrimaryCause(diagnostic: ExecutionDiagnostic): DiagnosticCause | null {
  return diagnostic.causes.length ? diagnostic.causes[0] : null;
}
