import { BLOCK_ROWS, CadEnt, DOCUMENT, LayerRow } from '../catalog';
import { aciToHex } from '../utils/cadColors';
import { parseBridgeTrueColor } from '../utils/colorValue';
import { ACAD_RELEASES, BridgeSettings, DEFAULT_AUTH_HEADER } from './acadMatrix';

export interface BridgeEndpointSpec {
  id: string;
  method: 'GET' | 'POST';
  path: string;
  label: string;
  desc: string;
  sampleBody?: string;
}

export const BRIDGE_ENDPOINTS: BridgeEndpointSpec[] = [
  { id: 'health', method: 'GET', path: '/health', label: 'Health Check', desc: 'État réel du serveur loopback (PID, version, TFM, simulated=false, file).' },
  { id: 'ping', method: 'GET', path: '/api/v1/ping?nonce=kjl_probe_1', label: 'Ping Nonce', desc: 'Écho de nonce dynamique (preuve serveur vivant, anti-cache / anti-mock).' },
  { id: 'caps', method: 'GET', path: '/api/v1/capabilities', label: 'Capabilities v1.2', desc: 'Contrat v1.2, endpoints exposés, support briques & pipeline atomique.' },
  { id: 'selftest', method: 'POST', path: '/api/v1/selftest', label: 'Self-Test natif', desc: 'Thread principal + LockDocument + Handle roundtrip + écriture/rollback tr.Abort().', sampleBody: '{}' },
  { id: 'doc', method: 'GET', path: '/api/v1/document/active', label: 'Document actif', desc: 'Nom, chemin, FingerprintGuid, unités, layout et limites EXTMIN/EXTMAX.' },
  { id: 'layers', method: 'GET', path: '/api/v1/layers', label: 'Lister les calques', desc: 'Table des calques (Handle hex, nom, état On/Lock/Freeze/Plot).' },
  {
    id: 'layerState', method: 'POST', path: '/api/v1/layers/state', label: 'État d’un calque',
    desc: 'Modifie On/Off, Lock, Freeze, couleur ACI ou CLAYER (-LAYER).',
    sampleBody: JSON.stringify({ name: 'STRUCTURE', on: true, locked: false, setCurrent: true, simulation: true }, null, 2),
  },
  { id: 'blocks', method: 'GET', path: '/api/v1/blocks', label: 'Lister les blocs', desc: 'Définitions de blocs, occurrences (incl. dynamiques anonymes), XREF et inutilisés.' },
  {
    id: 'select', method: 'POST', path: '/api/v1/selection/query', label: 'Sélection + Briques',
    desc: 'Sélection filtrée avec options AutoCAD (space, skipLocked, excludeLayers, deduplicate, sortBy, highlight).',
    sampleBody: JSON.stringify({
      logic: 'AND', space: 'Model', layer: 'STRUCTURE', etype: 'INSERT',
      blockPrefix: 'PT-', markContains: 'PT', xMin: 100, xMax: 500,
      skipLocked: true, skipFrozen: true, excludeLayers: 'DEFPOINTS',
      deduplicate: true, tolerance: 0.01, sortBy: 'X', sortDir: 'ASC', limit: 100,
    }, null, 2),
  },
  {
    id: 'create', method: 'POST', path: '/api/v1/entities/create', label: 'Créer une entité',
    desc: 'LINE, CIRCLE, ARC, RECTANGLE, LWPOLYLINE, TEXT, MTEXT, INSERT, TABLE + options (simulation: true par défaut).',
    sampleBody: JSON.stringify({ kind: 'CIRCLE', layer: 'STRUCTURE', autoCreateLayer: true, x: 250, y: 180, elevation: 0, radius: 75, colorIndex: 4, osnapGrid: 5, simulation: true }, null, 2),
  },
  {
    id: 'modify', method: 'POST', path: '/api/v1/entities/modify', label: 'Modifier + Options',
    desc: 'MOVE, COPY (réseau), ROTATE (réf/copie), SCALE, MIRROR, CHANGE_LAYER, CLOSE_POLY, ERASE.',
    sampleBody: JSON.stringify({ op: 'COPY', handles: ['2A1F'], dx: 120, dy: 0, copies: 3, keepSource: true, skipLocked: true, simulation: true }, null, 2),
  },
  {
    id: 'audit', method: 'POST', path: '/api/v1/qa/audit', label: 'Audit QA/QC + Règles',
    desc: 'DEFPOINTS, calque 0, longueur nulle, texte vide, hauteur min, MARK, polylignes ouvertes, OVERKILL.',
    sampleBody: JSON.stringify({ checkDefpoints: true, checkLayer0: true, checkZeroLength: true, checkEmptyText: true, checkDuplicates: true, tolerance: 0.01, autoFix: false, simulation: true }, null, 2),
  },
  {
    id: 'pipeline', method: 'POST', path: '/api/v1/pipeline/execute', label: 'Pipeline atomique',
    desc: 'Exécute une chaîne de briques/sous-tâches sous un unique LockDocument + Transaction englobante.',
    sampleBody: JSON.stringify({
      name: 'Pipeline-PT-Controle',
      simulation: true,
      atomic: true,
      stopOnError: true,
      rollbackOnError: true,
      steps: [
        { id: 's1', op: 'select', label: 'Sélectionner ModelSpace', params: { space: 'Model', limit: 200 } },
        { id: 's2', op: 'skip_locked', label: '[V] Ignorer verrouillés', params: { skipFrozen: true } },
        { id: 's3', op: 'filter_exclude', label: '[Re] Exclure DEFPOINTS', params: { excludeLayers: 'DEFPOINTS' } },
        { id: 's4', op: 'overkill', label: '[Ok] Dédupliquer', params: { tolerance: 0.01 } },
        { id: 's5', op: 'sort', label: '[Tr] Trier par X', params: { by: 'X', dir: 'ASC' } },
        { id: 's6', op: 'guard', label: '[Gd] Garde min 0', params: { min: 0 } },
      ],
    }, null, 2),
  },
  {
    id: 'cmd', method: 'POST', path: '/api/v1/command/execute', label: 'Exécuter commande',
    desc: 'Envoie une commande AutoCAD via SendStringToExecute (protégé par simulation).',
    sampleBody: JSON.stringify({ command: 'KJLASTUDIO_STATUS', simulation: true }, null, 2),
  },
  { id: 'docList', method: 'GET', path: '/api/v1/documents', label: 'Documents ouverts', desc: 'Liste les DWG ouverts dans la session AutoCAD.' },
  {
    id: 'docSwitch', method: 'POST', path: '/api/v1/document/switch', label: 'Basculer document',
    desc: 'Active un autre document ouvert (protégé par simulation).',
    sampleBody: JSON.stringify({ name: 'PLAN_R+2.dwg', simulation: true }, null, 2),
  },
  {
    id: 'docOpen', method: 'POST', path: '/api/v1/document/open', label: 'Ouvrir un DWG',
    desc: 'Ouvre un DWG existant dans AutoCAD (protégé par simulation).',
    sampleBody: JSON.stringify({ path: 'C:\\Plans\\PLAN_R+2.dwg', readOnly: true, simulation: true }, null, 2),
  },
  {
    id: 'selInteractive', method: 'POST', path: '/api/v1/selection/interactive', label: 'Sélection interactive',
    desc: 'Invite l’utilisateur dans l’éditeur AutoCAD (GetSelection).',
    sampleBody: JSON.stringify({ message: 'Sélectionnez les entités dans AutoCAD :' }, null, 2),
  },
  {
    id: 'selPoint', method: 'POST', path: '/api/v1/selection/point', label: 'Point interactif',
    desc: 'Invite l’utilisateur à cliquer un point dans AutoCAD (GetPoint), pour l’insertion d’un tableau par exemple.',
    sampleBody: JSON.stringify({ message: 'Cliquez le point d’insertion du tableau dans AutoCAD :' }, null, 2),
  },
  { id: 'selPrevious', method: 'POST', path: '/api/v1/selection/previous', label: 'Sélection précédente', desc: 'Lit le jeu de sélection PPrevious (SelectPrevious).', sampleBody: '{}' },
  { id: 'layerAudit', method: 'POST', path: '/api/v1/layers/audit', label: 'Audit standards calques', desc: 'Contrôle DEFPOINTS, calque 0, couleurs forcées et calques inutilisés.', sampleBody: '{}' },
  {
    id: 'blockReplace', method: 'POST', path: '/api/v1/blocks/replace', label: 'Remplacer un bloc',
    desc: 'Remplace BlockTableRecord sur une liste de handles (confirmDestructive requis hors simulation).',
    sampleBody: JSON.stringify({ handles: [], newBlock: 'PT-A2', confirmDestructive: false, simulation: true }, null, 2),
  },
  {
    id: 'blockRename', method: 'POST', path: '/api/v1/blocks/rename', label: 'Renommer des blocs',
    desc: 'Renommage natif atomique de définitions de blocs dans BlockTableRecord (unitaire ou par lot).',
    sampleBody: JSON.stringify({ renames: [{ oldName: 'OLD_BLOC', newName: 'STD_BLOC' }], simulation: true }, null, 2),
  },
  {
    id: 'blockRenameSelected', method: 'POST', path: '/api/v1/blocks/rename-selected', label: 'Renommer blocs sélectionnés',
    desc: 'Attribue un nom séquentiel à l’attribut MARK de chaque bloc (INSERT) sélectionné et applique échelle, rotation et décalage X/Y autour de son point de base.',
    sampleBody: JSON.stringify({
      items: [{ handle: '5B1', name: 'BLOC-01', dx: 0, dy: 0, scale: 1, rotation: 0 }],
      attributeTag: 'MARK', createMissingAttribute: true, skipLocked: true, simulation: true,
    }, null, 2),
  },
  {
    id: 'blockGridTagging', method: 'POST', path: '/api/v1/blocks/grid-tagging', label: 'Étiqueter / renuméroter les axes',
    desc: 'Insère, met à jour ou remplace les blocs d’étiquette d’axes (attribut AXE_LABEL par défaut) dans une seule transaction AutoCAD annulable.',
    sampleBody: JSON.stringify({
      blockName: 'KJL_TAG_AXE', attributeTag: 'AXE_LABEL', simulation: true,
      items: [{ action: 'INSERT', axisHandle: '2A07', axisLabel: '1', endpoint: 'bottom', layer: 'AXES', x: 150, y: 22, z: 0, rotation: 90, scale: 1 }],
    }, null, 2),
  },
  {
    id: 'annoFindReplace', method: 'POST', path: '/api/v1/annotations/find-replace', label: 'Rechercher/Remplacer texte',
    desc: 'TEXT, MTEXT et attributs de blocs (protégé par simulation).',
    sampleBody: JSON.stringify({ handles: [], find: 'PT-', replace: 'PT-NEW-', simulation: true }, null, 2),
  },
  {
    id: 'annoAudit', method: 'POST', path: '/api/v1/annotations/audit', label: 'Audit annotations',
    desc: 'Vérifie les textes vides et hauteurs hors bornes [minTextHeight, maxTextHeight].',
    sampleBody: JSON.stringify({ minTextHeight: 15, maxTextHeight: 500 }, null, 2),
  },
  {
    id: 'txExecute', method: 'POST', path: '/api/v1/transaction/execute', label: 'Transaction atomique C#',
    desc: 'Applique calque/couleur sous LockDocument + Transaction avec Abort/Commit.',
    sampleBody: JSON.stringify({ handles: [], layer: 'STRUCTURE', simulation: true }, null, 2),
  },
  {
    id: 'batchProcess', method: 'POST', path: '/api/v1/batch/process', label: 'Traitement batch DWG',
    desc: 'Analyse plusieurs fichiers DWG d’un dossier via SideDatabase.',
    sampleBody: JSON.stringify({ folder: 'C:\\Plans\\R+2', limit: 25, simulation: true }, null, 2),
  },
  {
    id: 'exportPdf', method: 'POST', path: '/api/v1/document/export-pdf', label: 'Exporter en PDF',
    desc: 'Exporte le layout courant en PDF via PlotEngine.',
    sampleBody: JSON.stringify({ outputPath: 'C:\\Exports\\PLAN_R+2.pdf', simulation: true }, null, 2),
  },
  {
    id: 'exportDxf', method: 'POST', path: '/api/v1/document/export-dxf', label: 'Exporter en DXF',
    desc: 'Exporte la base courante en DXF via Database.DxfOut.',
    sampleBody: JSON.stringify({ outputPath: 'C:\\Exports\\PLAN_R+2.dxf', simulation: true }, null, 2),
  },
  {
    id: 'sessionFocus', method: 'POST', path: '/api/v1/session/focus', label: 'Activer fenêtre AutoCAD',
    desc: 'Met au premier plan la session AutoCAD ciblée.', sampleBody: '{}',
  },
];

export const BRIDGE_PORT_SPAN = 16;

export interface LiveOpenDoc {
  name: string;
  path: string;
  identity: string;
  isReadOnly: boolean;
  isActive: boolean;
}

export interface LiveCadSession {
  port: number;
  pid: number;
  appId: string;
  service: string;
  version: string;
  target: string;
  year: number | null;
  exePath?: string;
  windowTitle?: string;
  isForeground: boolean;
  lastActivityUtcMs: number;
  authFailed: boolean;
  activeDocument: string | null;
  activeIdentity: string;
  documents: LiveOpenDoc[];
}

export interface UnbridgedCadProcess {
  pid: number;
  name: string;
  exePath: string;
  title: string;
  year: number | null;
  isLt: boolean;
  supported: boolean;
  pluginForThisVersion: boolean;
  inferredDocument: string | null;
}

export interface InstalledCadVersion {
  year: number | null;
  series: string | null;
  name: string;
  exePath: string;
  exeExists: boolean;
  supported: boolean;
  isLt: boolean;
  pluginForThisVersion: boolean;
  reason?: string | null;
  runningInstances: number;
}

export interface BridgeCallResult {
  ok: boolean;
  status: number;
  elapsedMs: number;
  source: 'live-direct' | 'live-flask' | 'offline-demo';
  url: string;
  data: unknown;
}

export function buildBridgeUrl(settings: BridgeSettings, path: string, viaFlask: boolean): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (!viaFlask) return `http://127.0.0.1:${settings.port}${cleanPath}`;
  const [pathname, qs] = cleanPath.split('?', 2);
  const expected = `port=${settings.port}&expectedAppId=${encodeURIComponent(settings.appId)}&expectedService=${encodeURIComponent(settings.bundleName)}`;
  const suffix = qs ? `${expected}&${qs}` : expected;
  return `http://127.0.0.1:${settings.flaskPort}/api/bridge/proxy${pathname}?${suffix}`;
}

/**
 * Appel HTTP REEL vers KJLAutomationStudioBridge (127.0.0.1:5280) ou via le proxy Flask.
 * Ne bascule JAMAIS silencieusement sur un mock.
 */
export async function callLiveEndpoint(
  settings: BridgeSettings,
  method: 'GET' | 'POST',
  path: string,
  body: string | undefined,
  viaFlask: boolean,
  tokenOverride?: string,
  timeoutMs = 6000,
  externalSignal?: AbortSignal,
): Promise<BridgeCallResult> {
  const url = buildBridgeUrl(settings, path, viaFlask);
  const headers: Record<string, string> = {};
  if (method === 'POST') headers['Content-Type'] = 'application/json';
  const tok = tokenOverride !== undefined ? tokenOverride : (settings.requireToken ? settings.authToken : '');
  const authHdr = settings.authHeader || DEFAULT_AUTH_HEADER;
  // Flask exige toujours le jeton API, y compris pour les sondes publiques du bridge C#.
  if (viaFlask && settings.authToken) headers[DEFAULT_AUTH_HEADER] = settings.authToken;
  if (tok) headers[authHdr] = tok;

  const ctrl = new AbortController();
  const timer = globalThis.setTimeout(() => ctrl.abort(), timeoutMs);
  const onExternalAbort = () => ctrl.abort();
  if (externalSignal) {
    if (externalSignal.aborted) ctrl.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const t0 = performance.now();
  try {
    const resp = await fetch(url, {
      method,
      headers,
      body: method === 'POST' ? (body ?? '{}') : undefined,
      signal: ctrl.signal,
      cache: 'no-store',
    });
    const text = await resp.text();
    let data: unknown = text;
    if (text.trim()) {
      try { data = JSON.parse(text); } catch { /* plain text */ }
    }
    return {
      ok: resp.ok,
      status: resp.status,
      elapsedMs: Math.max(1, Math.round((performance.now() - t0) * 10) / 10),
      source: viaFlask ? 'live-flask' : 'live-direct',
      url,
      data,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const userAborted = Boolean(externalSignal?.aborted);
    return {
      ok: false,
      status: 0,
      elapsedMs: Math.max(1, Math.round((performance.now() - t0) * 10) / 10),
      source: viaFlask ? 'live-flask' : 'live-direct',
      url,
      data: {
        ok: false,
        error: {
          code: userAborted ? 'ABORTED' : isAbort ? 'TIMEOUT' : 'UNREACHABLE',
          message: userAborted ? 'Requête annulée par l’utilisateur.' : isAbort ? `Délai dépassé (${timeoutMs} ms) sur ${url}` : (err instanceof Error ? err.message : 'Connexion refusée'),
          hint: viaFlask
            ? `Démarrez le backend local : python backend/bridge_deployer.py (port ${settings.flaskPort}).`
            : `Vérifiez qu'AutoCAD est ouvert avec ${settings.bundleName}.bundle chargé et tapez ${settings.commandPrefix || 'KJLASTUDIO_'}START (port ${settings.port}). Depuis un aperçu HTTPS distant, le navigateur bloque http://127.0.0.1 : lancez l'app en local (npm run dev / Electron).`,
        },
      },
    };
  } finally {
    globalThis.clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
  }
}

export interface AutoCadSdkInfo { version: string; major: number; path?: string }
export interface AutoCadBundleEntry {
  seriesMin: string; seriesMax: string; seriesMinNum: number | null; seriesMaxNum: number | null;
  module: string; exists: boolean; moduleFile?: string;
}
export interface AutoCadBundleInfo {
  root: string; appVersion: string | null; manifestPresent: boolean; entries: AutoCadBundleEntry[]; error: string | null;
}
export interface AutoCadInstallation {
  year: number | null; series: string | null; seriesNum: number | null; supported: boolean; reason: string | null;
  isLt: boolean; name: string; source: string; releaseKey: string; productKey: string;
  installDir: string; exePath: string; exeExists: boolean;
  sdkDllsPresent: string[]; sdkDllsMissing: string[]; sdkComplete: boolean;
  tfm: string | null; requiredRuntime: string | null; requiredSdkMajor: number | null;
  sdkAvailable: boolean; pluginForThisVersion: boolean; runningInstances: number;
}
export interface AutoCadOtherPlugin {
  folder: string; path: string; scope: string; name: string | null; appVersion: string | null;
  productCode: string | null; upgradeCode: string | null; commands: string[]; isLegacyKjl?: boolean;
}
export interface AutoCadPluginConflict { kind: 'productCode' | 'upgradeCode' | 'name' | 'command'; plugin: string; value: string; detail: string }
export interface AutoCadPrerequisite { id: string; label: string; ok: boolean; detail: string; why: string; neededFor: number[] }
export interface AutoCadRunningProcess { pid: number; name?: string; path?: string; title?: string }
export interface AutoCadInventory {
  ok: boolean; windows: boolean; message?: string | null; bundleName?: string; error?: string | null;
  installations: AutoCadInstallation[]; supportedInstallations?: number; detectedYears: number[];
  supportedYears: number[]; running: AutoCadRunningProcess[]; runningCount: number;
  dotnetSdks: AutoCadSdkInfo[]; dotnetMessage?: string | null; prerequisites: AutoCadPrerequisite[];
  bundles?: AutoCadBundleInfo[]; bundle: AutoCadBundleInfo | null;
  otherPlugins?: AutoCadOtherPlugin[]; conflicts?: AutoCadPluginConflict[];
  warnings?: string[]; scannedAt: string;
}

export type FlaskBridgeEndpoint =
  | '/api/bridge/inventory'
  | '/api/bridge/environment'
  | '/api/bridge/pipeline'
  | '/api/bridge/rollback'
  | '/api/bridge/uninstall'
  | '/api/bridge/verify-live'
  | '/api/bridge/verify-bundle'
  | '/api/bridge/run-tests'
  | '/api/bridge/python/execute'
  | '/api/bridge/excel/read-cell';

export async function callFlaskDeployer(
  settings: BridgeSettings,
  endpoint: FlaskBridgeEndpoint | `/api/bridge/inventory?${string}`,
  method: 'GET' | 'POST',
  payload?: Record<string, unknown>,
  timeoutMs = 120000,
  externalSignal?: AbortSignal,
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const ctrl = new AbortController();
  const timer = globalThis.setTimeout(() => ctrl.abort(), timeoutMs);
  const onExternalAbort = () => ctrl.abort();
  if (externalSignal) {
    if (externalSignal.aborted) ctrl.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const url = `http://127.0.0.1:${settings.flaskPort}${endpoint}`;
  const headers: Record<string, string> = { [DEFAULT_AUTH_HEADER]: settings.authToken };
  if (method === 'POST') headers['Content-Type'] = 'application/json';
  try {
    const resp = await fetch(url, {
      method,
      headers,
      body: method === 'POST' ? JSON.stringify(payload || {}) : undefined,
      signal: ctrl.signal,
      cache: 'no-store',
    });
    const data = (await resp.json()) as Record<string, unknown>;
    return { ok: resp.ok && Boolean(data.ok), status: resp.status, data };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      data: {
        ok: false,
        error: externalSignal?.aborted
          ? 'Requête annulée par l’utilisateur.'
          : `Backend Flask injoignable sur ${url} (${err instanceof Error ? err.message : 'réseau'}). Lancez « python backend\\bridge_deployer.py » sur Windows.`,
      },
    };
  } finally {
    globalThis.clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
  }
}

export interface XlsxSheetPayload {
  name: string;
  rows: Record<string, string | number>[];
}

/** Assainit le nom du classeur attendu par l'endpoint (ASCII sûr, extension .xlsx, 80 caractères max). */
export function sanitizeXlsxFilename(raw: string): string {
  const base = String(raw || '').split(/[\\/]/).pop() || '';
  const stem = base
    .replace(/\.xlsx$/i, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_.-]+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '');
  return `${(stem || 'kjl_export').slice(0, 75)}.xlsx`;
}

/** Génère un vrai classeur via OpenPyXL puis déclenche son téléchargement dans le navigateur. */
export async function downloadXlsxFromBackend(
  settings: BridgeSettings,
  sheets: XlsxSheetPayload[],
  filename: string,
  externalSignal?: AbortSignal,
): Promise<{ ok: boolean; error?: string; rows?: number; filename?: string }> {
  const safeFilename = sanitizeXlsxFilename(filename);
  const ctrl = new AbortController();
  const timer = globalThis.setTimeout(() => ctrl.abort(), 30000);
  const onExternalAbort = () => ctrl.abort();
  if (externalSignal) {
    if (externalSignal.aborted) ctrl.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  try {
    const resp = await fetch(`http://127.0.0.1:${settings.flaskPort}/api/bridge/export/xlsx`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [DEFAULT_AUTH_HEADER]: settings.authToken },
      body: JSON.stringify({ sheets, filename: safeFilename }),
      signal: ctrl.signal,
      cache: 'no-store',
    });
    if (!resp.ok) {
      const data = await resp.json().catch(() => ({ error: `HTTP ${resp.status}` })) as { error?: string };
      return { ok: false, error: String(data.error || `HTTP ${resp.status}`) };
    }
    const blob = await resp.blob();
    if (!blob.size) return { ok: false, error: 'Le classeur généré est vide.' };
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = safeFilename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    globalThis.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { ok: true, rows: Number(resp.headers.get('X-KJL-Rows-Exported') || 0), filename: safeFilename };
  } catch (err) {
    return { ok: false, error: externalSignal?.aborted ? 'Export annulé par l’utilisateur.' : (err instanceof Error ? err.message : 'Export XLSX impossible.') };
  } finally {
    globalThis.clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function toFiniteNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

function readPoint3(v: unknown): { x: number; y: number; z: number } | undefined {
  if (!isRecord(v)) return undefined;
  const x = toFiniteNumber(v.x, Number.NaN);
  const y = toFiniteNumber(v.y, Number.NaN);
  const z = toFiniteNumber(v.z, 0);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y, z } : undefined;
}

export function mapDtoToCadEnt(raw: Record<string, unknown>, layerColor?: string): CadEnt {
  const ci = Math.trunc(toFiniteNumber(raw.colorIndex, 7));
  const type = String(raw.type || 'LINE').toUpperCase();
  const layerName = typeof raw.layer === 'string' && raw.layer.trim() ? raw.layer.trim() : '0';
  const hText = toFiniteNumber(raw.hText, Number.NaN);
  const points = Array.isArray(raw.points)
    ? raw.points
      .filter((p): p is Record<string, unknown> => isRecord(p))
      .slice(0, 10000)
      .map(p => ({
        x: toFiniteNumber(p.x, 0),
        y: toFiniteNumber(p.y, 0),
        z: toFiniteNumber(p.z, 0),
        ...(p.bulge !== undefined ? { bulge: toFiniteNumber(p.bulge, 0) } : {}),
      }))
    : undefined;
  const start = readPoint3(raw.start);
  const end = readPoint3(raw.end);
  const closedRaw = typeof raw.closed === 'boolean' ? raw.closed : (typeof raw.isClosed === 'boolean' ? raw.isClosed : undefined);
  const radius = toFiniteNumber(raw.radius, Number.NaN);
  const cx = toFiniteNumber(raw.cx, Number.NaN);
  const cy = toFiniteNumber(raw.cy, Number.NaN);
  const startAngle = toFiniteNumber(raw.startAngle, Number.NaN);
  const endAngle = toFiniteNumber(raw.endAngle, Number.NaN);
  const rawBounds = isRecord(raw.bounds) ? raw.bounds : null;
  const bMin = rawBounds ? readPoint3(rawBounds.min) : undefined;
  const bMax = rawBounds ? readPoint3(rawBounds.max) : undefined;
  const bounds = bMin && bMax ? { min: { x: bMin.x, y: bMin.y }, max: { x: bMax.x, y: bMax.y } } : undefined;
  const dtoTrueColor = parseBridgeTrueColor(raw.trueColor);
  const fallbackColor = dtoTrueColor || (ci === 256 || ci === 0 ? (layerColor || '#38bdf8') : aciToHex(ci));
  const rawAttrs = isRecord(raw.attributes) ? raw.attributes : isRecord(raw.attrs) ? raw.attrs : null;
  const attrs: Record<string, string> = {};
  if (rawAttrs) {
    for (const [k, v] of Object.entries(rawAttrs)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      attrs[k] = String(v ?? '');
    }
  }
  return {
    handle: typeof raw.handle === 'string' && raw.handle.trim() ? raw.handle.trim() : '0',
    type,
    layer: layerName,
    block: typeof raw.block === 'string' && raw.block ? raw.block : undefined,
    text: raw.text !== undefined && raw.text !== '' ? String(raw.text) : (type === 'TEXT' ? '' : undefined),
    mark: typeof raw.mark === 'string' && raw.mark ? raw.mark : undefined,
    x: toFiniteNumber(raw.x, 0),
    y: toFiniteNumber(raw.y, 0),
    z: toFiniteNumber(raw.z, 0),
    length: toFiniteNumber(raw.length, 0),
    area: toFiniteNumber(raw.area, 0),
    rot: toFiniteNumber(raw.rot, 0),
    ...(raw.scale !== undefined ? { scale: toFiniteNumber(raw.scale, 1) } : {}),
    hText: Number.isFinite(hText) ? hText : undefined,
    color: typeof raw.color === 'string' && raw.color.startsWith('#') ? raw.color : fallbackColor,
    lt: typeof raw.lt === 'string' && raw.lt ? raw.lt : 'Continuous',
    ...(points && points.length ? { points } : {}),
    ...(start && end ? { start, end } : {}),
    ...(closedRaw !== undefined ? { closed: closedRaw } : {}),
    ...(Number.isFinite(radius) && radius > 0 ? { radius } : {}),
    ...(Number.isFinite(cx) && Number.isFinite(cy) ? { cx, cy } : {}),
    ...(Number.isFinite(startAngle) && Number.isFinite(endAngle) ? { startAngle, endAngle } : {}),
    ...(bounds ? { bounds } : {}),
    ...(Object.keys(attrs).length ? { attrs } : {}),
  };
}

export interface BlockAttributeDef {
  tag: string;
  prompt?: string;
  defaultValue?: string;
  constant?: boolean;
  invisible?: boolean;
}

export interface LiveBlockRow {
  handle?: string;
  name: string;
  count: number;
  attrs: string;
  attributeDefs?: BlockAttributeDef[];
  dyn: boolean;
  isXref?: boolean;
  unused: boolean;
}

function parseBlockAttributeDefs(raw: unknown): BlockAttributeDef[] {
  if (!Array.isArray(raw)) return [];
  const out: BlockAttributeDef[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const tag = typeof item.tag === 'string' ? item.tag.trim() : typeof item.name === 'string' ? item.name.trim() : '';
    if (!tag) continue;
    out.push({
      tag,
      ...(typeof item.prompt === 'string' ? { prompt: item.prompt } : {}),
      ...(typeof item.defaultValue === 'string' ? { defaultValue: item.defaultValue } : {}),
      ...(item.constant !== undefined ? { constant: Boolean(item.constant) } : {}),
      ...(item.invisible !== undefined ? { invisible: Boolean(item.invisible) } : {}),
    });
  }
  return out;
}

export interface LiveDwgSnapshot {
  document: {
    name: string; path: string; identity: string; units: string; layout: string; modelSpaceCount: number;
    extentsMin?: { x: number; y: number; z: number };
    extentsMax?: { x: number; y: number; z: number };
  };
  layers: LayerRow[];
  entities: CadEnt[];
  blocks: LiveBlockRow[];
  entityPage?: { returned: number; totalMatched: number; truncated: boolean };
}

/** Synchronise le vrai DWG actif depuis AutoCAD via le bridge HTTP (aucun fallback mock). */
export async function syncDocumentFromLiveBridge(
  settings: BridgeSettings,
  viaFlask = false,
  signal?: AbortSignal,
): Promise<{ ok: true; snapshot: LiveDwgSnapshot } | { ok: false; error: string }> {
  const [docRes, layRes, selRes, blkRes] = await Promise.all([
    callLiveEndpoint(settings, 'GET', '/api/v1/document/active', undefined, viaFlask, undefined, 6000, signal),
    callLiveEndpoint(settings, 'GET', '/api/v1/layers', undefined, viaFlask, undefined, 6000, signal),
    callLiveEndpoint(settings, 'POST', '/api/v1/selection/query', JSON.stringify({ space: 'Model', limit: 5000 }), viaFlask, undefined, 6000, signal),
    callLiveEndpoint(settings, 'GET', '/api/v1/blocks', undefined, viaFlask, undefined, 6000, signal),
  ]);
  if (!docRes.ok || !layRes.ok || !selRes.ok) {
    const failed = [docRes, layRes, selRes].find(r => !r.ok)!;
    const msg = (isRecord(failed.data) && isRecord(failed.data.error) ? String(failed.data.error.message || '') : '') || `HTTP ${failed.status}`;
    return { ok: false, error: `Sync DWG impossible (${failed.url}) : ${msg}` };
  }
  for (const [label, res] of [['document', docRes], ['calques', layRes], ['sélection', selRes], ['blocs', blkRes]] as const) {
    if (isRecord(res.data) && res.data.simulated === true) {
      return { ok: false, error: `Réponse simulée rejetée (simulated=true) pour ${label}.` };
    }
  }
  if (!isRecord(docRes.data) || !isRecord(docRes.data.document)) {
    return { ok: false, error: 'Réponse invalide du bridge : document actif manquant.' };
  }
  const dObj = docRes.data;
  const doc = dObj.document as Record<string, unknown>;
  if (!Array.isArray((selRes.data as Record<string, unknown>).entities)) {
    return { ok: false, error: 'Réponse invalide du bridge : liste entities manquante.' };
  }
  if (!Array.isArray((layRes.data as Record<string, unknown>).layers)) {
    return { ok: false, error: 'Réponse invalide du bridge : liste layers manquante.' };
  }
  const rawEnts = (selRes.data as { entities: unknown[] }).entities;
  const rawLayers = (layRes.data as { layers: unknown[] }).layers;
  const layerRecords = rawLayers.filter((l): l is Record<string, unknown> => isRecord(l) && typeof l.name === 'string' && l.name.trim().length > 0);
  const layerHexColor = (l: Record<string, unknown>) =>
    parseBridgeTrueColor(l.trueColor) || aciToHex(Math.trunc(toFiniteNumber(l.colorIndex, 7)));
  const layerColorByName = new Map<string, string>();
  for (const l of layerRecords) {
    const name = String(l.name).trim();
    layerColorByName.set(name.toLowerCase(), layerHexColor(l));
  }
  const entityRecords = rawEnts.filter((e): e is Record<string, unknown> => isRecord(e) && typeof e.handle === 'string' && e.handle.trim().length > 0);
  const entities = entityRecords.map(e => {
    const layerName = typeof e.layer === 'string' ? e.layer.trim() : '0';
    return mapDtoToCadEnt(e, layerColorByName.get(layerName.toLowerCase()));
  });
  const layers: LayerRow[] = layerRecords.map(l => {
    const name = String(l.name).trim();
    return {
      name,
      color: layerHexColor(l),
      on: l.on !== false,
      locked: Boolean(l.locked),
      frozen: Boolean(l.frozen),
      count: entities.filter(e => e.layer === name).length,
    };
  });
  let rawBlocks: unknown[] = [];
  if (blkRes.ok) {
    if (!isRecord(blkRes.data) || !Array.isArray(blkRes.data.blocks)) {
      return { ok: false, error: 'Réponse invalide du bridge : liste blocks manquante.' };
    }
    rawBlocks = blkRes.data.blocks;
  }
  const blocks: LiveBlockRow[] = rawBlocks
    .filter((b): b is Record<string, unknown> => isRecord(b))
    .map(b => {
      const name = typeof b.name === 'string' ? b.name : '';
      const count = Math.max(0, Math.trunc(toFiniteNumber(b.count, entities.filter(e => e.block === name).length)));
      const attributeDefs = parseBlockAttributeDefs(b.attributes ?? b.attributeDefs);
      const attrTags = Array.from(new Set(attributeDefs.filter(d => !d.constant).map(d => d.tag)));
      let attrsText = attrTags.join(', ');
      if (!attrsText) {
        const seen = new Set<string>();
        for (const e of entities) {
          if (e.block !== name) continue;
          if (e.attrs) for (const k of Object.keys(e.attrs)) seen.add(k);
        }
        if (seen.size) attrsText = Array.from(seen).join(', ');
        else if (entities.some(e => e.block === name && e.mark)) attrsText = 'MARK';
      }
      return {
        handle: typeof b.handle === 'string' && b.handle ? b.handle : undefined,
        name,
        count,
        attrs: attrsText || '—',
        attributeDefs,
        dyn: Boolean(b.isDynamic),
        isXref: Boolean(b.isXref),
        unused: b.unused !== undefined ? Boolean(b.unused) : count === 0,
      };
    });
  const selData = selRes.data as Record<string, unknown>;
  const totalMatched = Math.max(entities.length, Math.trunc(toFiniteNumber(selData.totalMatched, entities.length)));
  const entityPage = {
    returned: entities.length,
    totalMatched,
    truncated: Boolean(selData.truncated) || totalMatched > entities.length,
  };
  const extentsMin = readPoint3(doc.extentsMin);
  const extentsMax = readPoint3(doc.extentsMax);
  return {
    ok: true,
    snapshot: {
      document: {
        name: typeof doc.name === 'string' && doc.name ? doc.name : 'Drawing.dwg',
        path: typeof doc.path === 'string' ? doc.path : '',
        identity: typeof doc.identity === 'string' ? doc.identity : '',
        units: typeof doc.units === 'string' && doc.units ? doc.units : 'Millimeters',
        layout: typeof doc.layout === 'string' && doc.layout ? doc.layout : 'Model',
        modelSpaceCount: Math.max(0, Math.trunc(toFiniteNumber(doc.modelSpaceCount, entities.length))),
        ...(extentsMin ? { extentsMin } : {}),
        ...(extentsMax ? { extentsMax } : {}),
      },
      layers,
      entities,
      blocks,
      entityPage,
    },
  };
}

export async function callStudioBridge<T extends Record<string, unknown> = Record<string, unknown>>(
  settings: BridgeSettings,
  method: 'GET' | 'POST',
  path: string,
  payload?: Record<string, unknown>,
  timeoutMs = 15000,
): Promise<{ ok: true; data: T; elapsedMs: number; source: 'live-direct' | 'live-flask' } | { ok: false; error: string; status: number }> {
  const res = await callLiveEndpoint(
    settings,
    method,
    path,
    method === 'POST' ? JSON.stringify(payload ?? {}) : undefined,
    Boolean(settings.viaFlask),
    undefined,
    timeoutMs,
  );
  const d = (res.data && typeof res.data === 'object' ? res.data : {}) as Record<string, unknown>;
  if (!res.ok) {
    const errObj = d.error && typeof d.error === 'object' ? (d.error as Record<string, unknown>) : null;
    const msg = errObj ? `${errObj.code ? String(errObj.code) + ' : ' : ''}${String(errObj.message || '')}` : `HTTP ${res.status || 'UNREACHABLE'}`;
    return { ok: false, error: msg, status: res.status };
  }
  if (d.simulated === true) {
    return { ok: false, error: 'Réponse mock rejetée (simulated=true).', status: res.status };
  }
  const gotService = typeof d.service === 'string' ? d.service : '';
  const gotAppId = typeof d.appId === 'string' ? d.appId : '';
  if ((gotService && settings.bundleName && gotService !== settings.bundleName) ||
      (gotAppId && settings.appId && gotAppId !== settings.appId)) {
    return { ok: false, error: `Conflit de plugin : ${gotService || '?'} (${gotAppId || '?'}) au lieu de ${settings.bundleName}.`, status: 409 };
  }
  return {
    ok: true,
    data: d as T,
    elapsedMs: res.elapsedMs,
    source: res.source === 'live-flask' ? 'live-flask' : 'live-direct',
  };
}

export function extractAcadYearFromTarget(target: string): number | null {
  const m = /\b(20\d{2})\b/.exec(target || '');
  return m ? Number(m[1]) : null;
}

async function probeDirectSessionPort(
  settings: BridgeSettings,
  port: number,
  timeoutMs: number,
): Promise<{ session?: LiveCadSession; conflict?: { port: number; service: string; appId: string } }> {
  const scoped: BridgeSettings = { ...settings, port };
  const h = await callLiveEndpoint(scoped, 'GET', '/health', undefined, false, '', timeoutMs);
  if (!h.ok || !h.data || typeof h.data !== 'object') return {};
  const hd = h.data as Record<string, unknown>;
  if (hd.ok !== true || hd.simulated === true) return {};

  const gotService = typeof hd.service === 'string' ? hd.service : '';
  const gotAppId = typeof hd.appId === 'string' ? hd.appId : '';
  if ((gotService && settings.bundleName && gotService !== settings.bundleName) ||
      (gotAppId && settings.appId && gotAppId !== settings.appId)) {
    return { conflict: { port, service: gotService, appId: gotAppId } };
  }

  const target = String(hd.target || '');
  const session: LiveCadSession = {
    port: Number(hd.port || port),
    pid: Number(hd.pid || 0),
    appId: gotAppId || settings.appId,
    service: gotService || settings.bundleName,
    version: String(hd.version || ''),
    target,
    year: extractAcadYearFromTarget(target),
    exePath: typeof hd.exePath === 'string' ? hd.exePath : '',
    windowTitle: typeof hd.windowTitle === 'string' ? hd.windowTitle : '',
    isForeground: Boolean(hd.isForeground),
    lastActivityUtcMs: Number(hd.lastActivityUtcMs || 0),
    authFailed: false,
    activeDocument: null,
    activeIdentity: '',
    documents: [],
  };

  const dRes = await callLiveEndpoint(scoped, 'GET', '/api/v1/documents', undefined, false, undefined, Math.max(timeoutMs, 1500));
  if (dRes.status === 401) {
    session.authFailed = true;
    return { session };
  }
  if (dRes.ok && dRes.data && typeof dRes.data === 'object') {
    const dd = dRes.data as Record<string, unknown>;
    if (dd.simulated !== true) {
      const rawDocs = Array.isArray(dd.documents) ? (dd.documents as Record<string, unknown>[]) : [];
      const docs: LiveOpenDoc[] = rawDocs.map(item => ({
        name: String(item.name || ''),
        path: String(item.path || ''),
        identity: String(item.identity || ''),
        isReadOnly: Boolean(item.isReadOnly),
        isActive: Boolean(item.isActive),
      }));
      const activeEntry = docs.find(d => d.isActive);
      session.documents = docs;
      session.activeDocument = (typeof dd.activeDocument === 'string' && dd.activeDocument)
        ? dd.activeDocument
        : (activeEntry?.name || null);
      session.activeIdentity = (typeof dd.activeIdentity === 'string' && dd.activeIdentity)
        ? dd.activeIdentity
        : (activeEntry?.identity || '');
      if (typeof dd.isForeground === 'boolean') session.isForeground = dd.isForeground;
      if (Number(dd.lastActivityUtcMs || 0) > 0) session.lastActivityUtcMs = Number(dd.lastActivityUtcMs);
      if (typeof dd.exePath === 'string' && dd.exePath && !session.exePath) session.exePath = dd.exePath;
      if (typeof dd.windowTitle === 'string' && dd.windowTitle && !session.windowTitle) session.windowTitle = dd.windowTitle;
    }
  }
  return { session };
}

export interface DiscoverLiveSessionsResult {
  ok: boolean;
  sessions: LiveCadSession[];
  conflicts: { port: number; service: string; appId: string }[];
  unbridgedProcesses: UnbridgedCadProcess[];
  installedVersions: InstalledCadVersion[];
  /** true uniquement quand la liste provient d'un inventaire Flask valide (un tableau vide peut alors être un vrai « 0 installé »). */
  inventoryAvailable?: boolean;
  windows?: boolean;
  flaskReachable?: boolean;
}

/**
 * Découvre toutes les sessions AutoCAD actives hébergeant KJLAutomationStudioBridge
 * ainsi que les processus AutoCAD ouverts sans bridge via Flask `/api/bridge/sessions`
 * (ou sonde directe en repli).
 */
export async function discoverLiveSessions(
  settings: BridgeSettings,
  viaFlask = Boolean(settings.viaFlask),
  opts: {
    basePort?: number;
    ports?: number[];
    timeoutMs?: number;
    force?: boolean;
    /** Ne jamais balayer la plage de ports directement depuis le navigateur si Flask échoue. */
    skipDirectRangeScan?: boolean;
    /** Force explicitement le balayage direct des 16 ports côté navigateur (désactivé par défaut). */
    scanFullRange?: boolean;
  } = {},
): Promise<DiscoverLiveSessionsResult> {
  const timeoutMs = opts.timeoutMs ?? 1200;
  const shouldQueryFlask = viaFlask || (!opts.ports?.length && Boolean(settings.authToken) && Number(settings.flaskPort) > 0);
  let flaskAttempted = false;
  if (shouldQueryFlask) {
    flaskAttempted = true;
    const qs = `expectedAppId=${encodeURIComponent(settings.appId)}&expectedService=${encodeURIComponent(settings.bundleName)}${opts.force ? '&force=1' : ''}`;
    const url = `http://127.0.0.1:${settings.flaskPort}/api/bridge/sessions?${qs}`;
    const ctrl = new AbortController();
    const timer = globalThis.setTimeout(() => ctrl.abort(), Math.max(timeoutMs, opts.force ? 6000 : 2500));
    try {
      const headers: Record<string, string> = {};
      if (settings.authToken) {
        headers[DEFAULT_AUTH_HEADER] = settings.authToken;
        if (settings.authHeader) headers[settings.authHeader] = settings.authToken;
      }
      const resp = await fetch(url, { method: 'GET', headers, signal: ctrl.signal, cache: 'no-store' });
      if (resp.ok) {
        const payload = await resp.json() as {
          ok?: boolean; simulated?: boolean;
          windows?: boolean;
          sessions?: LiveCadSession[];
          conflicts?: { port: number; service: string; appId: string }[];
          unbridgedProcesses?: UnbridgedCadProcess[];
          installedVersions?: InstalledCadVersion[];
        };
        if (payload.ok && payload.simulated !== true && Array.isArray(payload.sessions)) {
          const hasInventory = Array.isArray(payload.installedVersions);
          return {
            ok: true,
            sessions: payload.sessions,
            conflicts: Array.isArray(payload.conflicts) ? payload.conflicts : [],
            unbridgedProcesses: Array.isArray(payload.unbridgedProcesses) ? payload.unbridgedProcesses : [],
            installedVersions: hasInventory ? (payload.installedVersions as InstalledCadVersion[]) : [],
            inventoryAvailable: hasInventory,
            windows: typeof payload.windows === 'boolean' ? payload.windows : undefined,
            flaskReachable: true,
          };
        }
      }
    } catch {
      // Flask injoignable : repli borné sans rafale de ports fermés dans la console
    } finally {
      globalThis.clearTimeout(timer);
    }
  }

  const basePort = opts.basePort ?? settings.port ?? 5280;
  let ports: number[];
  if (opts.ports && opts.ports.length) {
    ports = Array.from(new Set(opts.ports.filter(p => Number.isInteger(p) && p >= 1024 && p <= 65535)));
  } else if (opts.skipDirectRangeScan) {
    return {
      ok: true, sessions: [], conflicts: [], unbridgedProcesses: [], installedVersions: [],
      inventoryAvailable: false, flaskReachable: flaskAttempted ? false : undefined,
    };
  } else if (opts.scanFullRange) {
    ports = Array.from({ length: BRIDGE_PORT_SPAN }, (_, i) => basePort + i).filter(p => p <= 65535);
  } else {
    // En mode direct sans Flask, sonder uniquement le port principal (évite 15x ERR_CONNECTION_REFUSED sur 5281..5295).
    ports = Array.from(new Set([basePort, settings.port].filter(p => Number.isInteger(p) && p >= 1024 && p <= 65535)));
  }

  const probes = await Promise.all(ports.map(p => probeDirectSessionPort(settings, p, timeoutMs)));
  const sessions: LiveCadSession[] = [];
  const conflicts: { port: number; service: string; appId: string }[] = [];
  for (const res of probes) {
    if (res.session) sessions.push(res.session);
    if (res.conflict) conflicts.push(res.conflict);
  }
  sessions.sort((a, b) => {
    if (a.isForeground !== b.isForeground) return a.isForeground ? -1 : 1;
    if (b.lastActivityUtcMs !== a.lastActivityUtcMs) return b.lastActivityUtcMs - a.lastActivityUtcMs;
    return a.port - b.port;
  });
  return {
    ok: true, sessions, conflicts, unbridgedProcesses: [], installedVersions: [],
    inventoryAvailable: false, flaskReachable: flaskAttempted ? false : undefined,
  };
}

/** Met au premier plan une fenêtre AutoCAD ouverte qui n'a pas encore chargé le plugin Bridge. */
export async function focusUnbridgedCadProcess(
  settings: BridgeSettings,
  pid: number,
): Promise<{ ok: boolean; focused?: boolean; error?: string }> {
  if (!settings.flaskPort || !settings.authToken) {
    return { ok: false, error: 'Backend Flask ou jeton API indisponible.' };
  }
  const ctrl = new AbortController();
  const timer = globalThis.setTimeout(() => ctrl.abort(), 5000);
  try {
    const resp = await fetch(`http://127.0.0.1:${settings.flaskPort}/api/bridge/sessions/focus-pid`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [DEFAULT_AUTH_HEADER]: settings.authToken,
      },
      body: JSON.stringify({ pid }),
      signal: ctrl.signal,
      cache: 'no-store',
    });
    const data = await resp.json().catch(() => ({})) as { ok?: boolean; focused?: boolean; error?: string };
    if (!resp.ok || !data.ok) {
      return { ok: false, error: data.error || `HTTP ${resp.status}` };
    }
    return { ok: true, focused: Boolean(data.focused) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Erreur réseau' };
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export interface LaunchAutoCadResult {
  ok: boolean;
  pid?: number;
  name?: string;
  year?: number | null;
  exePath?: string;
  dwgPath?: string | null;
  error?: string;
}

/**
 * Lance une version d'AutoCAD réellement installée sur le poste Windows via le backend Flask
 * (`/api/bridge/sessions/launch`), optionnellement en ouvrant directement un fichier DWG/DWT/DXF.
 */
export async function launchInstalledAutoCad(
  settings: BridgeSettings,
  target: { exePath?: string; year?: number | null; dwgPath?: string },
): Promise<LaunchAutoCadResult> {
  if (!settings.flaskPort || !settings.authToken) {
    return { ok: false, error: 'Backend Flask local ou jeton API indisponible.' };
  }
  const ctrl = new AbortController();
  const timer = globalThis.setTimeout(() => ctrl.abort(), 8000);
  try {
    const resp = await fetch(`http://127.0.0.1:${settings.flaskPort}/api/bridge/sessions/launch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [DEFAULT_AUTH_HEADER]: settings.authToken,
      },
      body: JSON.stringify({
        ...(target.exePath ? { exePath: target.exePath } : {}),
        ...(target.year != null ? { year: target.year } : {}),
        ...(target.dwgPath?.trim() ? { dwgPath: target.dwgPath.trim() } : {}),
      }),
      signal: ctrl.signal,
      cache: 'no-store',
    });
    const data = await resp.json().catch(() => ({})) as LaunchAutoCadResult;
    if (!resp.ok || !data.ok) {
      return { ok: false, error: data.error || `HTTP ${resp.status}` };
    }
    return data;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Erreur réseau' };
  } finally {
    globalThis.clearTimeout(timer);
  }
}

/** Bascule en temps réel vers une session AutoCAD (port) et/ou un document DWG ouvert dans cette session. */
export async function switchLiveSessionDocument(
  settings: BridgeSettings,
  targetPort: number,
  doc?: { name?: string; path?: string; identity?: string },
  viaFlask = Boolean(settings.viaFlask),
): Promise<{ ok: boolean; error?: string; switchedDoc?: string; focused?: boolean }> {
  const scoped: BridgeSettings = { ...settings, port: targetPort, viaFlask };
  if (doc && (doc.identity || doc.path || doc.name)) {
    const res = await callStudioBridge<{ document?: { name?: string }; focused?: boolean }>(
      scoped,
      'POST',
      '/api/v1/document/switch',
      {
        ...(doc.identity ? { identity: doc.identity } : {}),
        ...(doc.path ? { path: doc.path } : {}),
        ...(doc.name ? { name: doc.name } : {}),
        simulation: false,
        focusWindow: true,
      },
      8000,
    );
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true, switchedDoc: res.data.document?.name || doc.name, focused: Boolean(res.data.focused) };
  }
  const focusRes = await callStudioBridge<{ activeDocument?: string; focused?: boolean }>(
    scoped,
    'POST',
    '/api/v1/session/focus',
    {},
    5000,
  );
  if (!focusRes.ok) return { ok: false, error: focusRes.error };
  return { ok: true, switchedDoc: focusRes.data.activeDocument || undefined, focused: Boolean(focusRes.data.focused) };
}

/**
 * Apercu hors-ligne de contrat UNIQUEMENT (clairement marque simulated: true / source: 'offline-demo').
 * N'est JAMAIS appele par la suite de verification reelle ni par le mode Live du workflow.
 */
export function simulateBridgeCall(
  settings: BridgeSettings,
  method: 'GET' | 'POST',
  rawPath: string,
  body: string | undefined,
  ctx: { entities: CadEnt[]; layers: LayerRow[]; connected: boolean; viaFlask: boolean; token?: string; totalRequests: number },
): BridgeCallResult {
  const [path, qs] = rawPath.split('?', 2);
  const rel = ACAD_RELEASES.find(r => r.year === settings.activeAcadYear) || ACAD_RELEASES[11];
  const target = `${rel.series} (${rel.year} / ${rel.tfm})`;
  const url = buildBridgeUrl(settings, rawPath, ctx.viaFlask);

  if (!ctx.connected) {
    return { ok: false, status: 503, elapsedMs: 4, source: 'offline-demo', url, data: { ok: false, simulated: true, error: { code: 'BRIDGE_STOPPED', message: 'Démo hors-ligne arrêtée.' } } };
  }
  if (settings.requireToken && path !== '/health' && path !== '/api/v1/ping' && (ctx.token ?? '') !== settings.authToken) {
    return { ok: false, status: 401, elapsedMs: 2, source: 'offline-demo', url, data: { ok: false, simulated: true, error: { code: 'UNAUTHORIZED', message: `En-tête ${settings.authHeader || 'X-KJL-Studio-Token'} invalide ou manquant.` } } };
  }

  let req: Record<string, unknown> = {};
  if (method === 'POST' && body && body.trim()) {
    try { req = JSON.parse(body) as Record<string, unknown>; }
    catch (e) { return { ok: false, status: 400, elapsedMs: 1, source: 'offline-demo', url, data: { ok: false, simulated: true, error: { code: 'INVALID_JSON', message: e instanceof Error ? e.message : 'JSON invalide' } } }; }
  }

  const elapsedMs = 2;
  let data: unknown;
  switch (path) {
    case '/health':
      data = { ok: true, simulated: true, note: 'APERCU HORS-LIGNE (pas une instance AutoCAD réelle)', appId: settings.appId, service: settings.bundleName, bundleName: settings.bundleName, commandPrefix: settings.commandPrefix, authHeader: settings.authHeader, version: settings.appVersion, contractVersion: '1.3', target, host: '127.0.0.1', port: settings.port, pid: 0, pendingQueue: 0, totalRequests: ctx.totalRequests, requireToken: settings.requireToken, elapsedMs };
      break;
    case '/api/v1/ping': {
      const nonce = new URLSearchParams(qs || '').get('nonce') || '';
      data = { ok: true, pong: true, simulated: true, nonce, requestSeq: ctx.totalRequests, elapsedMs };
      break;
    }
    case '/api/v1/capabilities':
      data = { ok: true, simulated: true, contractVersion: '1.2', pluginVersion: settings.appVersion, target, supportsBricks: true, supportsAtomicPipeline: true, endpoints: BRIDGE_ENDPOINTS.map(e => `${e.method} ${e.path.split('?')[0]}`), persistentId: 'Handle + DocumentFingerprintGuid (jamais ObjectId)', elapsedMs };
      break;
    case '/api/v1/selftest':
      data = { ok: true, simulated: true, passed: true, note: 'Aperçu de contrat uniquement — utilisez « Vérifier le vrai Bridge » pour tester AutoCAD.', target, version: settings.appVersion, checks: [{ id: 'demo_preview', ok: true, detail: 'Non exécuté dans acad.exe' }], elapsedMs };
      break;
    case '/api/v1/document/active':
      data = { ok: true, simulated: true, document: { name: DOCUMENT.name, path: DOCUMENT.path, identity: 'DEMO-9F3C-AUTO' + rel.year, units: 'Millimeters', layout: DOCUMENT.layout, isReadOnly: false, modelSpaceCount: ctx.entities.length, extentsMin: DOCUMENT.extentsMin, extentsMax: DOCUMENT.extentsMax }, elapsedMs };
      break;
    case '/api/v1/layers':
      data = { ok: true, simulated: true, count: ctx.layers.length, layers: ctx.layers.map((l, i) => ({ handle: (0x10 + i).toString(16).toUpperCase(), name: l.name, on: l.on, locked: l.locked, frozen: l.frozen, isCurrent: l.name === 'STRUCTURE' })), elapsedMs };
      break;
    case '/api/v1/layers/state':
      data = { ok: true, simulated: true, simulation: true, name: String(req.name || 'STRUCTURE'), elapsedMs };
      break;
    case '/api/v1/blocks':
      data = { ok: true, simulated: true, count: BLOCK_ROWS.length, blocks: BLOCK_ROWS.map((b, i) => ({ handle: (0x40 + i).toString(16).toUpperCase(), name: b.name, count: ctx.entities.filter(e => e.block === b.name).length, isDynamic: b.dyn, unused: b.unused })), elapsedMs };
      break;
    case '/api/v1/selection/query': {
      const logic = String(req.logic || 'AND').toUpperCase();
      const lockedSet = new Set(ctx.layers.filter(l => (req.skipLocked && l.locked) || (req.skipFrozen && l.frozen)).map(l => l.name));
      const matched = ctx.entities.filter(e => {
        if (lockedSet.has(e.layer)) return false;
        const c: boolean[] = [];
        if (req.layer) c.push(e.layer === String(req.layer));
        if (req.etype) c.push(e.type === String(req.etype).toUpperCase());
        if (req.blockPrefix) c.push((e.block || '').startsWith(String(req.blockPrefix)));
        if (req.markContains) c.push((e.mark || '').includes(String(req.markContains)));
        if (req.xMin !== undefined && req.xMin !== '') c.push(e.x >= Number(req.xMin));
        if (req.xMax !== undefined && req.xMax !== '') c.push(e.x <= Number(req.xMax));
        return !c.length ? true : logic === 'OR' ? c.some(Boolean) : c.every(Boolean);
      });
      data = { ok: true, simulated: true, documentIdentity: 'DEMO-9F3C', totalMatched: matched.length, returned: matched.length, entities: matched.slice(0, 25).map(e => ({ handle: e.handle, type: e.type, layer: e.layer, block: e.block || '', mark: e.mark || '', x: Math.round(e.x), y: Math.round(e.y), z: e.z })), elapsedMs };
      break;
    }
    case '/api/v1/entities/create':
      data = { ok: true, simulated: true, simulation: true, created: false, kind: String(req.kind || 'LINE'), layer: String(req.layer || '0'), elapsedMs };
      break;
    case '/api/v1/entities/modify':
      data = { ok: true, simulated: true, simulation: true, op: String(req.op || 'MOVE'), modified: Array.isArray(req.handles) ? req.handles.length : 0, elapsedMs };
      break;
    case '/api/v1/qa/audit':
      data = { ok: true, simulated: true, score: 73, count: 3, issues: [], elapsedMs };
      break;
    case '/api/v1/pipeline/execute': {
      const steps = Array.isArray(req.steps) ? req.steps : [];
      data = { ok: true, simulated: true, simulation: true, atomic: Boolean(req.atomic ?? true), committed: false, rolledBack: false, steps: steps.map((s, i) => ({ id: (s as { id?: string }).id || `s${i + 1}`, op: (s as { op?: string }).op || 'snapshot', status: 'ok', summary: 'Aperçu hors-ligne' })), elapsedMs };
      break;
    }
    case '/api/v1/command/execute':
      data = { ok: true, simulated: true, simulation: true, queued: String(req.command || `${settings.commandPrefix || 'KJLASTUDIO_'}STATUS`), elapsedMs };
      break;
    case '/api/v1/documents':
      data = { ok: true, simulated: true, count: 2, names: [DOCUMENT.name, 'XREF_PLAN.dwg'], documents: [{ name: DOCUMENT.name, path: DOCUMENT.path, isActive: true }, { name: 'XREF_PLAN.dwg', path: 'C:\\KJL\\XREF_PLAN.dwg', isActive: false }], elapsedMs };
      break;
    case '/api/v1/document/switch':
    case '/api/v1/document/open':
      data = { ok: true, simulated: true, simulation: true, document: { name: String(req.name || DOCUMENT.name), path: String(req.path || DOCUMENT.path), identity: 'DEMO-9F3C' }, elapsedMs };
      break;
    case '/api/v1/session/focus':
      data = { ok: true, simulated: true, focused: false, activeDocument: DOCUMENT.name, elapsedMs };
      break;
    case '/api/v1/selection/interactive':
    case '/api/v1/selection/previous':
      data = { ok: true, simulated: true, status: 'Aperçu hors-ligne', totalMatched: 0, entities: [], elapsedMs };
      break;
    case '/api/v1/selection/point':
      data = { ok: true, simulated: true, cancelled: true, status: 'Aperçu hors-ligne', x: 0, y: 0, z: 0, elapsedMs };
      break;
    case '/api/v1/layers/audit':
    case '/api/v1/annotations/audit':
      data = { ok: true, simulated: true, count: 0, issues: [], elapsedMs };
      break;
    case '/api/v1/blocks/replace':
    case '/api/v1/annotations/find-replace':
      data = { ok: true, simulated: true, simulation: true, count: 0, elapsedMs };
      break;
    case '/api/v1/blocks/rename': {
      const list = Array.isArray(req.renames) ? req.renames : [];
      data = { ok: true, simulated: true, simulation: true, committed: false, count: list.length, renamed: list, elapsedMs };
      break;
    }
    case '/api/v1/blocks/rename-selected': {
      const items = Array.isArray(req.items) ? req.items : [];
      data = {
        ok: true, simulated: true, simulation: true, committed: false, count: items.length,
        updatedAttributes: items.length, createdAttributes: 0, transformed: items.length,
        items: items.map((it: { handle?: string; name?: string }) => ({
          handle: String(it.handle || ''), name: String(it.name || ''), status: 'DRY-RUN',
        })),
        elapsedMs,
      };
      break;
    }
    case '/api/v1/blocks/grid-tagging': {
      const items = Array.isArray(req.items) ? req.items : [];
      const insertCount = items.filter((it: { action?: string }) => /insert/i.test(String(it.action || ''))).length;
      const updateCount = items.filter((it: { action?: string }) => /update/i.test(String(it.action || ''))).length;
      const replaceCount = items.filter((it: { action?: string }) => /replace/i.test(String(it.action || ''))).length;
      data = {
        ok: true, simulated: true, simulation: true, committed: false,
        count: items.length, inserted: insertCount, updated: updateCount, replaced: replaceCount, skipped: 0,
        items: items.map((it: Record<string, unknown>, i: number) => ({
          action: String(it.action || 'INSERT').toUpperCase(),
          axisHandle: String(it.axisHandle || ''),
          axisLabel: String(it.axisLabel || ''),
          endpoint: String(it.endpoint || ''),
          handle: String(it.handle || `DEMO-${i + 1}`),
          label: String(it.axisLabel || ''),
          status: 'DRY-RUN',
        })),
        elapsedMs,
      };
      break;
    }
    case '/api/v1/transaction/execute':
      data = { ok: true, simulated: true, simulation: true, committed: false, count: Array.isArray(req.handles) ? req.handles.length : 0, status: 'Aperçu hors-ligne', elapsedMs };
      break;
    case '/api/v1/batch/process':
      data = { ok: true, simulated: true, simulation: true, count: 0, rows: [], elapsedMs };
      break;
    case '/api/v1/document/export-pdf':
    case '/api/v1/document/export-dxf':
      data = { ok: true, simulated: true, simulation: true, exported: false, path: String(req.outputPath || 'C:\\Exports\\PLAN.pdf'), elapsedMs };
      break;
    default:
      return { ok: false, status: 404, elapsedMs: 1, source: 'offline-demo', url, data: { ok: false, simulated: true, error: { code: 'NOT_FOUND', message: `Endpoint inconnu : ${method} ${path}` } } };
  }
  return { ok: true, status: 200, elapsedMs, source: 'offline-demo', url, data };
}
