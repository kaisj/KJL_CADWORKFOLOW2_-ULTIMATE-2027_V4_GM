import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowRightLeft, Box, Check, CheckCircle2, ChevronLeft, ChevronRight, Code, Crosshair, Download,
  Eye, EyeOff, File, FileSpreadsheet, FileText, Filter, FolderOpen, History, Layers, Loader2,
  Lock, Network, Pencil, Play, Plus, RefreshCw, RotateCcw, Save, Shapes, ShieldCheck, Snowflake,
  Sparkles, Trash2, Unlock, Wrench, X, XCircle,
} from 'lucide-react';
import { PRIMARY_DXF_TYPES } from '../cadEntities';
import { BLOCK_ROWS, CadEnt, LayerRow, NODE_CATALOG } from '../catalog';
import type { BridgeSettings } from '../bridge/acadMatrix';
import {
  LiveBlockRow, callFlaskDeployer, callStudioBridge, downloadXlsxFromBackend, mapDtoToCadEnt,
} from '../bridge/bridgeClient';
import { dialogService } from '../design/DialogService';
import { colorPickerService } from '../design/ColorPickerService';
import type { WEdge, WNode } from '../engine';
import {
  EXCEL_FORMULA_EXAMPLES,
  evaluateExcelFormula,
} from '../utils/excelFormula';
import {
  ACAD_ILLEGAL_CHARS_LIST, BatchRenameConfig, BlockRenameLogEntry, BlockRenamePreset,
  CaseMode, DEFAULT_BATCH_RENAME_CONFIG, ExtractMode, NumberingMode,
  appendRenameHistory, buildBatchRenamePreview, clearRenameHistory, cloneRenameConfig,
  detectRecurringSegments, isSystemOrAnonymousBlockName, loadRenameHistory, loadRenamePresets,
  saveCustomRenamePresets, validateNewBlockName,
} from '../utils/blockRenameEngine';
import {
  type QaIssue, type QaProfile, buildQaBridgePayload, cloneQaProfile, evaluateLocalQaWithProfile,
  isQaRuleAutoFixable, qaPenalty,
} from '../utils/qaEngine';
import {
  type BusinessRule, createBusinessRule, describeBusinessRule, evaluateBusinessRules,
  parseBusinessRuleSentence,
} from '../utils/businessRules';
import {
  applyGuidedRepair, buildCommittedRepairRecord, buildManualRepairRecord, buildSkippedRepairRecord,
  captureEntityProof, formatEntityProof, isGuidedRepairSupported, resolveRepairLayer,
  summarizeRepairRecords, type QaRepairRecord, type QaRepairStatus,
} from '../utils/qaRepair';
import { buildBatchNarrative, buildQaEnrichedSheets, buildQaNarrative } from '../utils/qaNarrative';
import {
  type BatchJobConfig, type BatchOperationMode, type BatchResultRow,
  DEMO_BATCH_FILES, buildBatchExportSheets, buildBatchProcessPayload,
  compileWorkflowToBatchSpec, evaluateDemoBatchFile,
} from '../utils/batchWorkflow';
import { colorFromAci, colorFromRgb, decodeColorValue, encodeColorValue, hexToRgb, layerColorPayload } from '../utils/colorValue';
import { ColorPickerField } from './ColorPickerField';

export type StudioLogKind = 'info' | 'success' | 'error' | 'warn' | 'node';

const inpCls = 'kjl-input';
const btnPrimary = 'kjl-btn kjl-btn-primary';
const btnGhost = 'kjl-btn kjl-btn-ghost';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export function indexToColLetters(index: number): string {
  let n = Math.max(0, Math.floor(index));
  let s = '';
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

export function colLettersToIndex(letters: string): number {
  const clean = letters.trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (!clean) return 0;
  let idx = 0;
  for (let i = 0; i < clean.length; i++) {
    idx = idx * 26 + (clean.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

export function downloadStudioFile(name: string, content: string, mime = 'application/json') {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const csvSafeCell = (v: unknown): string => {
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '""';
  const s = String(v ?? '');
  const safe = /^[\t\r ]*[=+\-@]|^[\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

const toCsv = (rows: Record<string, string | number>[]) => {
  if (!rows.length) return '';
  const keys = Object.keys(rows[0]);
  return [
    keys.map(k => csvSafeCell(k)).join(';'),
    ...rows.map(r => keys.map(k => csvSafeCell(r[k])).join(';')),
  ].join('\n');
};

export interface QaIssueRow {
  rule: string;
  handle: string;
  msg: string;
  severity: string;
  expected: string;
  actual: string;
  fix: string;
  ruleId?: string;
  ruleName?: string;
  source?: 'profile' | 'business';
  repairLayer?: string;
}

export function computeLocalQaIssues(ents: CadEnt[], opts: { checkDuplicates?: boolean } = {}): QaIssueRow[] {
  const issues: QaIssueRow[] = [];
  const seen = new Set<string>();
  ents.forEach(e => {
    if (e.layer === 'DEFPOINTS') issues.push({ rule: 'QA-01', handle: e.handle, msg: 'Entité sur DEFPOINTS', severity: 'Majeure', expected: 'Calque métier', actual: 'DEFPOINTS', fix: 'Déplacer vers STRUCTURE' });
    if (e.layer === '0' && e.type === 'LWPOLYLINE') issues.push({ rule: 'QA-02', handle: e.handle, msg: 'Zone dessinée sur le calque 0', severity: 'Majeure', expected: 'ELECTRICITE', actual: '0', fix: 'Changer de calque' });
    if (e.type === 'TEXT' && !e.text) issues.push({ rule: 'QA-03', handle: e.handle, msg: 'Texte vide', severity: 'Mineure', expected: 'Contenu texte', actual: '(vide)', fix: 'Compléter ou supprimer' });
    if (e.type === 'LINE' && e.length === 0) issues.push({ rule: 'QA-04', handle: e.handle, msg: 'Entité de longueur nulle', severity: 'Majeure', expected: '> 0', actual: '0', fix: 'Supprimer' });
    if (e.type === 'INSERT' && !e.mark) issues.push({ rule: 'QA-05', handle: e.handle, msg: 'Attribut MARK manquant', severity: 'Majeure', expected: 'MARK renseigné', actual: '(manquant)', fix: 'Compléter l’attribut' });
    if (e.x > 600 || e.y > 400) issues.push({ rule: 'QA-06', handle: e.handle, msg: 'Hors limites du dessin', severity: 'Critique', expected: '0–600 / 0–400', actual: `${Math.round(e.x)}, ${Math.round(e.y)}`, fix: 'Repositionner' });
    if (e.type === 'TEXT' && e.text && (e.hText || 25) < 15) issues.push({ rule: 'QA-07', handle: e.handle, msg: 'Hauteur de texte hors standard', severity: 'Mineure', expected: '25 mm', actual: `${e.hText} mm`, fix: 'Ajuster la hauteur' });
    if (opts.checkDuplicates) {
      const k = `${e.type}|${e.layer}|${Math.round(e.x * 100)}|${Math.round(e.y * 100)}|${Math.round(e.length * 100)}`;
      if (seen.has(k)) issues.push({ rule: 'CL-01', handle: e.handle, msg: 'Doublon géométrique', severity: 'Majeure', expected: 'Unique', actual: 'Doublon', fix: 'OVERKILL' });
      else seen.add(k);
    }
  });
  return issues;
}

function StudioShell({
  icon: Icon,
  title,
  sub,
  children,
  right,
}: {
  icon: typeof File;
  title: string;
  sub: string;
  children: React.ReactNode;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0a101d] slide-up">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-slate-800/90 bg-[#0d1526]">
        <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 flex items-center justify-center shrink-0">
          <Icon size={18} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-display font-bold text-sm text-slate-50 tracking-tight">{title}</div>
          <div className="text-[11px] text-slate-400 truncate">{sub}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">{right}</div>
      </div>
      <div className="flex-1 min-h-0 overflow-auto p-4">{children}</div>
    </div>
  );
}

function ModeBadges({
  settings,
  connected,
  simulation,
  onToggleSimulation,
  onSyncLiveDwg,
  syncing,
  showWriteToggle = false,
}: {
  settings: BridgeSettings;
  connected: boolean;
  simulation?: boolean;
  onToggleSimulation?: () => void;
  onSyncLiveDwg?: () => Promise<void>;
  syncing?: boolean;
  showWriteToggle?: boolean;
}) {
  const isLive = settings.runMode === 'live';
  return (
    <>
      <span className={`text-[10px] font-mono font-bold px-2 py-1 rounded border ${
        isLive
          ? (connected ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : 'bg-rose-500/15 border-rose-500/40 text-rose-300')
          : 'bg-amber-500/15 border-amber-500/35 text-amber-200'
      }`}>
        {isLive ? (connected ? `BRIDGE RÉEL :${settings.port}` : `LIVE HORS-LIGNE :${settings.port}`) : 'DÉMO LOCALE'}
      </span>
      {showWriteToggle && simulation !== undefined && onToggleSimulation && (
        <button
          onClick={onToggleSimulation}
          title="Basculer entre Dry-run (simulation sans écriture DWG) et Écriture réelle"
          className={`text-[10px] font-mono font-bold px-2 py-1 rounded border cursor-pointer transition-colors ${
            simulation
              ? 'bg-amber-500/15 border-amber-500/40 text-amber-200 hover:bg-amber-500/25'
              : 'bg-rose-500/20 border-rose-500/50 text-rose-200 hover:bg-rose-500/30'
          }`}
        >
          {simulation ? 'DRY-RUN' : 'ÉCRITURE DWG'}
        </button>
      )}
      {isLive && onSyncLiveDwg && (
        <button className={btnGhost} disabled={syncing} onClick={() => void onSyncLiveDwg()} title="Recharger le DWG actif depuis AutoCAD">
          {syncing ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Sync DWG
        </button>
      )}
    </>
  );
}

/* ==================== 1. SELECTION STUDIO ==================== */
interface SavedSelectionFilter {
  id: string;
  label: string;
  layer: string;
  etype: string;
  blockP: string;
  mark: string;
  xMin: string;
  xMax: string;
  zMin: string;
  logic: 'AND' | 'OR';
}

const DEFAULT_SAVED_FILTERS: SavedSelectionFilter[] = [
  { id: 'def_pt', label: 'STRUCTURE · INSERT · MARK∋PT (AND)', layer: 'STRUCTURE', etype: 'INSERT', blockP: 'PT-', mark: 'PT', xMin: '100', xMax: '500', zMin: '', logic: 'AND' },
  { id: 'def_defpoints', label: 'DEFPOINTS · Tous (AND)', layer: 'DEFPOINTS', etype: '', blockP: '', mark: '', xMin: '', xMax: '', zMin: '', logic: 'AND' },
];

export function SelectionStudio({
  entities,
  layers,
  settings,
  connected,
  onApply,
  onSyncLiveDwg,
  log,
}: {
  entities: CadEnt[];
  layers: LayerRow[];
  settings: BridgeSettings;
  connected: boolean;
  onApply: (h: string[], msg: string) => void;
  onSyncLiveDwg: () => Promise<void>;
  log: (m: string, k?: StudioLogKind) => void;
}) {
  const isLive = settings.runMode === 'live';
  const [layer, setLayer] = useState('STRUCTURE');
  const [etype, setEtype] = useState('INSERT');
  const [blockP, setBlockP] = useState('PT-');
  const [mark, setMark] = useState('PT');
  const [xMin, setXMin] = useState('100');
  const [xMax, setXMax] = useState('500');
  const [zMin, setZMin] = useState('');
  const [logic, setLogic] = useState<'AND' | 'OR'>('AND');
  const [busy, setBusy] = useState<'query' | 'interactive' | 'previous' | 'sync' | null>(null);
  const [liveRows, setLiveRows] = useState<CadEnt[] | null>(null);
  const [saved, setSaved] = useState<SavedSelectionFilter[]>(() => {
    try {
      const raw = localStorage.getItem('kjl-selection-filters-v1');
      if (raw) {
        const parsed = JSON.parse(raw) as SavedSelectionFilter[];
        if (Array.isArray(parsed) && parsed.length) return parsed;
      }
    } catch { /* ignore */ }
    return DEFAULT_SAVED_FILTERS;
  });

  useEffect(() => {
    try { localStorage.setItem('kjl-selection-filters-v1', JSON.stringify(saved)); } catch { /* ignore */ }
  }, [saved]);

  const layerOptions = useMemo(() => {
    const names = new Set<string>(layers.map(l => l.name));
    entities.forEach(e => { if (e.layer) names.add(e.layer); });
    return Array.from(names);
  }, [layers, entities]);

  const localFiltered = useMemo(() => entities.filter(e => {
    const c: boolean[] = [];
    if (layer) c.push(e.layer === layer);
    if (etype) c.push(e.type === etype);
    if (blockP) c.push((e.block || '').startsWith(blockP));
    if (mark) c.push((e.mark || '').includes(mark));
    if (xMin !== '') c.push(e.x >= Number(xMin));
    if (xMax !== '') c.push(e.x <= Number(xMax));
    if (zMin !== '') c.push(e.z > Number(zMin));
    return !c.length ? true : logic === 'AND' ? c.every(Boolean) : c.some(Boolean);
  }), [entities, layer, etype, blockP, mark, xMin, xMax, zMin, logic]);

  const displayed = isLive && liveRows !== null ? liveRows : localFiltered;

  const applySelection = async () => {
    if (!isLive) {
      const handles = localFiltered.map(e => e.handle);
      onApply(handles, `Aperçu local : ${handles.length} entité(s) surlignée(s) (mode Démo)`);
      log(`Sélection locale : ${handles.length} entité(s) — logique ${logic}`, 'success');
      return;
    }
    setBusy('query');
    const payload: Record<string, unknown> = { logic, highlight: true, limit: 1000 };
    if (layer) payload.layer = layer;
    if (etype) payload.etype = etype;
    if (blockP) payload.blockPrefix = blockP;
    if (mark) payload.markContains = mark;
    if (xMin !== '' && Number.isFinite(Number(xMin))) payload.xMin = Number(xMin);
    if (xMax !== '' && Number.isFinite(Number(xMax))) payload.xMax = Number(xMax);
    if (zMin !== '' && Number.isFinite(Number(zMin))) payload.zMin = Number(zMin);

    const res = await callStudioBridge<{ entities?: Record<string, unknown>[]; totalMatched?: number }>(
      settings, 'POST', '/api/v1/selection/query', payload,
    );
    setBusy(null);
    if (!res.ok) {
      log(`Selection Studio AutoCAD : ${res.error}`, 'error');
      return;
    }
    const mapped = (res.data.entities || []).map(raw => mapDtoToCadEnt(raw));
    setLiveRows(mapped);
    const handles = mapped.map(e => e.handle);
    onApply(handles, `AutoCAD : ${res.data.totalMatched ?? mapped.length} entité(s) sélectionnée(s) et mise(s) en surbrillance (${res.elapsedMs} ms)`);
    log(`Sélection AutoCAD réelle : ${mapped.length} entité(s) · SetImpliedSelection OK (${res.elapsedMs} ms)`, 'success');
  };

  const runInteractiveOrPrevious = async (kind: 'interactive' | 'previous') => {
    if (!isLive) {
      log(`Sélection ${kind === 'interactive' ? 'interactive' : 'précédente'} disponible uniquement en mode Bridge Réel.`, 'warn');
      return;
    }
    setBusy(kind);
    const path = kind === 'interactive' ? '/api/v1/selection/interactive' : '/api/v1/selection/previous';
    const body = kind === 'interactive' ? { message: 'Sélectionnez les entités dans AutoCAD :' } : {};
    const res = await callStudioBridge<{ entities?: Record<string, unknown>[]; cancelled?: boolean; status?: string; totalMatched?: number }>(
      settings, 'POST', path, body, kind === 'interactive' ? 60000 : 15000,
    );
    setBusy(null);
    if (!res.ok) {
      log(`Sélection ${kind} : ${res.error}`, 'error');
      return;
    }
    if (res.data.cancelled) {
      log(String(res.data.status || 'Sélection interactive annulée dans AutoCAD.'), 'warn');
      return;
    }
    const mapped = (res.data.entities || []).map(raw => mapDtoToCadEnt(raw));
    setLiveRows(mapped);
    onApply(mapped.map(e => e.handle), `Sélection ${kind === 'interactive' ? 'interactive' : 'précédente'} AutoCAD : ${mapped.length} entité(s)`);
    log(`${kind === 'interactive' ? 'GetSelection' : 'SelectPrevious'} AutoCAD : ${mapped.length} entité(s) (${res.elapsedMs} ms)`, 'success');
  };

  const saveCurrentFilter = () => {
    const label = `${layer || '*'} · ${etype || '*'} · MARK∋${mark || '*'} (${logic})`;
    const item: SavedSelectionFilter = {
      id: 'flt_' + Math.random().toString(36).slice(2, 8),
      label,
      layer, etype, blockP, mark, xMin, xMax, zMin, logic,
    };
    setSaved(s => [item, ...s]);
    log(`Filtre enregistré : ${label}`, 'success');
  };

  const loadSavedFilter = (f: SavedSelectionFilter) => {
    setLayer(f.layer);
    setEtype(f.etype);
    setBlockP(f.blockP);
    setMark(f.mark);
    setXMin(f.xMin);
    setXMax(f.xMax);
    setZMin(f.zMin);
    setLogic(f.logic);
    setLiveRows(null);
    log(`Filtre restauré : ${f.label}`, 'info');
  };

  const F = (label: string, val: string, set: (v: string) => void, opts?: string[]) => (
    <label className="block">
      <span className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">{label}</span>
      {opts ? (
        <select className={inpCls + ' mt-1'} value={val} onChange={e => { set(e.target.value); setLiveRows(null); }}>
          <option value="">— tous —</option>
          {opts.map(o => <option key={o} value={o}>{o}</option>)}
        </select>
      ) : (
        <input className={inpCls + ' mt-1'} value={val} onChange={e => { set(e.target.value); setLiveRows(null); }} placeholder="—" />
      )}
    </label>
  );

  return (
    <StudioShell
      icon={Crosshair}
      title="Selection Studio"
      sub={isLive ? 'Requête réelle sur AutoCAD (POST /api/v1/selection/query, GetSelection & SelectPrevious)' : 'Filtre visuel local (mode Démo hors-ligne)'}
      right={
        <>
          <ModeBadges
            settings={settings}
            connected={connected}
            syncing={busy === 'sync'}
            onSyncLiveDwg={async () => { setBusy('sync'); await onSyncLiveDwg(); setLiveRows(null); setBusy(null); }}
          />
          <span className="text-[11px] px-2 py-1 rounded bg-[#0b1220] border border-slate-700/70 text-slate-400">Logique</span>
          <div className="flex rounded-md overflow-hidden border border-slate-700/70 text-xs font-bold">
            {(['AND', 'OR'] as const).map(l => (
              <button key={l} onClick={() => setLogic(l)} className={`px-3 py-1.5 ${logic === l ? 'bg-cyan-500 text-slate-950' : 'bg-slate-800 text-slate-300'}`}>{l}</button>
            ))}
          </div>
        </>
      }
    >
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        {F('Calque =', layer, setLayer, layerOptions)}
        {F('Type =', etype, setEtype, PRIMARY_DXF_TYPES)}
        {F('Bloc commence par', blockP, setBlockP)}
        {F('Attribut MARK contient', mark, setMark)}
        {F('X ≥', xMin, setXMin)}{F('X ≤', xMax, setXMax)}{F('Z >', zMin, setZMin)}
        <div className="flex flex-wrap items-end gap-2">
          <button className={btnPrimary} disabled={busy !== null} onClick={() => void applySelection()}>
            {busy === 'query' ? <Loader2 size={13} className="animate-spin" /> : <Eye size={13} />}
            {isLive ? 'Sélectionner dans AutoCAD' : 'Appliquer & surligner'}
          </button>
          <button className={btnGhost} onClick={() => { setLayer(''); setEtype(''); setBlockP(''); setMark(''); setXMin(''); setXMax(''); setZMin(''); setLiveRows(null); }}>Reset</button>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        <div className="px-4 py-2 rounded-lg bg-cyan-500/10 border border-cyan-500/30">
          <span className="text-2xl font-black text-cyan-300">{displayed.length}</span>{' '}
          <span className="text-xs text-cyan-200/80">
            entités · {isLive && liveRows !== null ? 'réponse AutoCAD réelle' : 'filtre sur DWG en session'}
          </span>
        </div>
        <p className="text-xs text-slate-400 font-mono flex-1 min-w-[220px]">
          {`Layer=${layer || '*'} ∧ Type=${etype || '*'} ∧ Block^${blockP || '*'} ∧ MARK∋${mark || '*'} ∧ X∈[${xMin || '−∞'},${xMax || '+∞'}] ∧ Z>${zMin || '−∞'}`}
        </p>
        {isLive && (
          <>
            <button className={btnGhost} disabled={busy !== null} onClick={() => void runInteractiveOrPrevious('interactive')}>
              {busy === 'interactive' ? <Loader2 size={13} className="animate-spin" /> : <Crosshair size={13} />} Cliquer dans AutoCAD
            </button>
            <button className={btnGhost} disabled={busy !== null} onClick={() => void runInteractiveOrPrevious('previous')}>
              {busy === 'previous' ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Sélection PPrevious
            </button>
          </>
        )}
        <button className={btnGhost} onClick={saveCurrentFilter}><Save size={13} /> Enregistrer le filtre</button>
      </div>

      <div className="mt-4 grid lg:grid-cols-[1fr_300px] gap-4">
        <div className="rounded-lg border border-slate-800 overflow-hidden">
          <table className="w-full text-xs">
            <thead className="bg-slate-800/70 text-slate-400">
              <tr>{['Handle', 'Type', 'Calque', 'Bloc', 'MARK', 'X', 'Y', 'Z'].map(h => <th key={h} className="text-left px-3 py-2 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody>
              {displayed.slice(0, 20).map(e => (
                <tr key={e.handle} className="border-t border-slate-800/60 hover:bg-cyan-500/5">
                  <td className="px-3 py-1.5 font-mono text-cyan-300">{e.handle}</td>
                  <td className="px-3 py-1.5">{e.type}</td>
                  <td className="px-3 py-1.5">{e.layer}</td>
                  <td className="px-3 py-1.5">{e.block || '—'}</td>
                  <td className="px-3 py-1.5">{e.mark || '—'}</td>
                  <td className="px-3 py-1.5 font-mono">{Math.round(e.x)}</td>
                  <td className="px-3 py-1.5 font-mono">{Math.round(e.y)}</td>
                  <td className="px-3 py-1.5 font-mono">{e.z}</td>
                </tr>
              ))}
              {!displayed.length && (
                <tr><td colSpan={8} className="px-3 py-6 text-center text-slate-500">Aucun résultat pour ces critères.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="rounded-lg border border-slate-800 bg-[#0d1526] p-3">
          <div className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
            <Filter size={13} className="text-cyan-300" /> Filtres enregistrés
          </div>
          <div className="mt-2 space-y-1.5">
            {saved.map(f => (
              <div key={f.id} className="flex items-center gap-1">
                <button
                  onClick={() => loadSavedFilter(f)}
                  className="flex-1 text-left text-[11px] font-mono px-2 py-1.5 rounded bg-slate-800/60 hover:bg-slate-700/70 text-slate-300 truncate"
                  title="Charger ce filtre"
                >
                  {f.label}
                </button>
                <button
                  onClick={() => setSaved(s => s.filter(x => x.id !== f.id))}
                  title="Supprimer"
                  className="p-1.5 rounded text-slate-500 hover:text-rose-300 hover:bg-rose-500/10"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[11px] text-slate-500 leading-relaxed">
            {isLive
              ? 'Les filtres s’exécutent directement sur ModelSpace via HTTP 127.0.0.1 et mettent en surbrillance les poignées dans AutoCAD.'
              : 'Passez en mode Bridge Réel (Connecteur) pour requêter directement votre DWG ouvert dans AutoCAD.'}
          </p>
        </div>
      </div>
    </StudioShell>
  );
}

/* ==================== 2. LAYER STUDIO ==================== */
export function LayerStudio({
  layers,
  setLayers,
  entities,
  settings,
  connected,
  simulation,
  onToggleSimulation,
  onRefreshLiveDwg,
  onSelectLayerEntities,
  log,
}: {
  layers: LayerRow[];
  setLayers: React.Dispatch<React.SetStateAction<LayerRow[]>>;
  entities: CadEnt[];
  settings: BridgeSettings;
  connected: boolean;
  simulation: boolean;
  onToggleSimulation: () => void;
  onRefreshLiveDwg: () => Promise<void>;
  onSelectLayerEntities: (handles: string[], msg: string) => void;
  log: (m: string, k?: StudioLogKind) => void;
}) {
  const isLive = settings.runMode === 'live';
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState('aci:4');
  const [currentLayer, setCurrentLayer] = useState<string>('STRUCTURE');
  const [issues, setIssues] = useState<{ rule: string; handle: string; severity: string; msg: string }[]>([]);
  const [busy, setBusy] = useState(false);

  const createLayer = async () => {
    const clean = newName.trim().toUpperCase();
    if (!clean) return;
    if (layers.some(l => l.name.toUpperCase() === clean)) {
      log(`Le calque ${clean} existe déjà.`, 'warn');
      return;
    }
    const colorSel = decodeColorValue(newColor);
    const colorPayload = layerColorPayload(newColor);
    const colorText = colorSel.trueColor ? `RGB ${colorSel.r}, ${colorSel.g}, ${colorSel.b} (${colorSel.hex})` : `ACI ${colorSel.aci}`;
    if (!isLive) {
      setLayers(ls => [...ls, { name: clean, color: colorSel.hex, on: true, locked: false, frozen: false, count: 0 }]);
      log(`Calque créé localement : ${clean} (${colorText}) — aperçu Démo — aucune transaction AutoCAD`, 'success');
      setNewName('');
      return;
    }
    setBusy(true);
    const res = await callStudioBridge<{ created?: boolean; simulation?: boolean; message?: string; handle?: string }>(
      settings, 'POST', '/api/v1/layers', { name: clean, ...colorPayload, simulation },
    );
    setBusy(false);
    if (!res.ok) {
      log(`Création calque AutoCAD impossible : ${res.error}`, 'error');
      return;
    }
    if (res.data.simulation) {
      log(`Dry-run C# (tr.Abort) : création de ${clean} simulée — basculez en « ÉCRITURE DWG » pour commiter`, 'warn');
      return;
    }
    setNewName('');
    await onRefreshLiveDwg();
    log(`Calque ${clean} créé dans AutoCAD (handle ${res.data.handle || '—'}, ${colorText})`, 'success');
  };

  const editLayerColor = async (name: string, currentHex: string) => {
    const rgb = hexToRgb(currentHex);
    const initial = rgb ? colorFromRgb(rgb.r, rgb.g, rgb.b) : colorFromAci(7);
    const picked = await colorPickerService.pick({
      title: 'Choisir une couleur ACI ou RGB pour le calque',
      subtitle: `Calque « ${name} » — index ACI 1–255 ou couleur vraie RGB`,
      initial,
      allowInherited: false,
    });
    if (!picked) return;
    const colorText = picked.trueColor ? `RGB ${picked.r}, ${picked.g}, ${picked.b} (${picked.hex})` : `ACI ${picked.aci}`;
    if (!isLive) {
      setLayers(ls => ls.map(l => l.name === name ? { ...l, color: picked.hex } : l));
      log(`Couleur du calque ${name} mise à jour localement : ${colorText}`, 'success');
      return;
    }
    setBusy(true);
    const res = await callStudioBridge<{ simulation?: boolean }>(
      settings, 'POST', '/api/v1/layers/state',
      { name, ...layerColorPayload(encodeColorValue(picked)), simulation },
    );
    setBusy(false);
    if (!res.ok) {
      log(`Modification couleur du calque ${name} : ${res.error}`, 'error');
      return;
    }
    if (res.data.simulation) {
      log(`Dry-run AutoCAD sur ${name} : couleur ${colorText} non appliquée — activez « ÉCRITURE DWG »`, 'warn');
      return;
    }
    setLayers(ls => ls.map(l => l.name === name ? { ...l, color: picked.hex } : l));
    log(`Couleur du calque ${name} appliquée : ${colorText}`, 'success');
  };

  const toggleState = async (name: string, patch: { on?: boolean; locked?: boolean; frozen?: boolean; setCurrent?: boolean }) => {
    if (!isLive) {
      setLayers(ls => ls.map(l => l.name === name ? {
        ...l,
        on: patch.on ?? l.on,
        locked: patch.locked ?? l.locked,
        frozen: patch.frozen ?? l.frozen,
      } : l));
      if (patch.setCurrent) setCurrentLayer(name);
      log(`Calque ${name} mis à jour localement (Démo)`, 'info');
      return;
    }
    setBusy(true);
    const res = await callStudioBridge<{ simulation?: boolean }>(
      settings, 'POST', '/api/v1/layers/state', { name, ...patch, simulation },
    );
    setBusy(false);
    if (!res.ok) {
      log(`Modification calque ${name} : ${res.error}`, 'error');
      return;
    }
    if (res.data.simulation) {
      log(`Dry-run AutoCAD sur ${name} (aucune écriture — activez « ÉCRITURE DWG » pour appliquer)`, 'warn');
      return;
    }
    if (patch.setCurrent) setCurrentLayer(name);
    await onRefreshLiveDwg();
    log(`Calque ${name} mis à jour dans AutoCAD${patch.setCurrent ? ' (CLAYER)' : ''}`, 'success');
  };

  const runAudit = async () => {
    if (!isLive) {
      const localIssues = computeLocalQaIssues(entities)
        .filter(i => i.rule === 'QA-01' || i.rule === 'QA-02')
        .map(i => ({ rule: i.rule, handle: i.handle, severity: i.severity, msg: `${i.msg} (attendu : ${i.expected})` }));
      layers.forEach(l => {
        if (l.name !== '0' && l.name !== 'DEFPOINTS' && !entities.some(e => e.layer === l.name)) {
          localIssues.push({ rule: 'LAY-03', handle: '—', severity: 'Info', msg: `Calque inutilisé : ${l.name}` });
        }
      });
      setIssues(localIssues);
      log(`Audit calques local (Démo) : ${localIssues.length} remarque(s)`, localIssues.length ? 'warn' : 'success');
      return;
    }
    setBusy(true);
    const res = await callStudioBridge<{ count?: number; issues?: { rule: string; handle: string; severity: string; msg: string }[] }>(
      settings, 'POST', '/api/v1/layers/audit', {},
    );
    setBusy(false);
    if (!res.ok) {
      log(`Audit calques AutoCAD : ${res.error}`, 'error');
      return;
    }
    const list = res.data.issues || [];
    setIssues(list);
    log(`Audit calques AutoCAD réel : ${list.length} non-conformité(s) (${res.elapsedMs} ms)`, list.length ? 'warn' : 'success');
  };

  const selectLayerInCad = async (layerName: string) => {
    if (!isLive) {
      const handles = entities.filter(e => e.layer === layerName).map(e => e.handle);
      onSelectLayerEntities(handles, `Calque ${layerName} : ${handles.length} entité(s) surlignée(s)`);
      return;
    }
    setBusy(true);
    const res = await callStudioBridge<{ entities?: { handle: string }[]; totalMatched?: number }>(
      settings, 'POST', '/api/v1/selection/query', { layer: layerName, highlight: true, limit: 1000 },
    );
    setBusy(false);
    if (!res.ok) {
      log(`Sélection calque ${layerName} : ${res.error}`, 'error');
      return;
    }
    const handles = (res.data.entities || []).map(e => e.handle);
    onSelectLayerEntities(handles, `AutoCAD : ${res.data.totalMatched ?? handles.length} entité(s) du calque ${layerName} sélectionnée(s)`);
  };

  return (
    <StudioShell
      icon={Layers}
      title="Layer Manager"
      sub={isLive ? 'Lecture/écriture réelle sur LayerTable AutoCAD (POST /api/v1/layers, /layers/state, /layers/audit)' : 'Aperçu local des calques (mode Démo hors-ligne)'}
      right={
        <>
          <ModeBadges
            settings={settings}
            connected={connected}
            simulation={simulation}
            onToggleSimulation={onToggleSimulation}
            showWriteToggle
            syncing={busy}
            onSyncLiveDwg={async () => { setBusy(true); await onRefreshLiveDwg(); setBusy(false); }}
          />
          <button className={btnGhost} disabled={busy} onClick={() => {
            downloadStudioFile('calques_kjl.csv', toCsv(layers.map(l => ({
              Calque: l.name, Couleur: l.color, Entites: entities.filter(e => e.layer === l.name).length,
              Visible: l.on ? 'Oui' : 'Non', Verrouille: l.locked ? 'Oui' : 'Non', Gele: l.frozen ? 'Oui' : 'Non',
            }))), 'text/csv');
            log('Table des calques exportée en CSV', 'success');
          }}><Download size={13} /> CSV</button>
          <button className={btnGhost} disabled={busy} onClick={() => void runAudit()}>
            <ShieldCheck size={13} /> Auditer les standards
          </button>
        </>
      }
    >
      <div className="flex flex-wrap items-end gap-2 max-w-2xl mb-4">
        <div className="flex-1 min-w-[200px]">
          <span className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">Nouveau calque</span>
          <input className={inpCls + ' mt-1'} value={newName} onChange={e => setNewName(e.target.value)} placeholder="Nom du nouveau calque (ex. PT-NOUVEAU)…" />
        </div>
        <div className="w-52">
          <span className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold block mb-1">Couleur du calque</span>
          <ColorPickerField
            className="w-full justify-between"
            value={newColor}
            onChange={setNewColor}
            title="Choisir une couleur ACI ou RGB pour le nouveau calque"
            subtitle="Index des couleurs AutoCAD (ACI 1–255) ou couleur vraie RGB"
          />
        </div>
        <button className={btnPrimary} disabled={busy || !newName.trim()} onClick={() => void createLayer()}>
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Créer
        </button>
      </div>

      <div className="rounded-lg border border-slate-800 overflow-hidden">
        <table className="w-full text-xs">
          <thead className="bg-slate-800/70 text-slate-400">
            <tr>{['Calque', 'Entités', 'Visible', 'Verrouillé', 'Gelé', 'Actions'].map(h => <th key={h} className="text-left px-3 py-2 font-semibold">{h}</th>)}</tr>
          </thead>
          <tbody>
            {layers.map(l => {
              const count = entities.filter(e => e.layer === l.name).length;
              const isCur = l.name === currentLayer;
              return (
                <tr key={l.name} className="border-t border-slate-800/60 hover:bg-slate-800/30">
                  <td className="px-3 py-2">
                    <span className="inline-flex items-center gap-2 font-semibold text-slate-200">
                      <button
                        type="button"
                        disabled={busy}
                        title={`Modifier la couleur du calque (${l.color})`}
                        onClick={() => void editLayerColor(l.name, l.color)}
                        className="w-3.5 h-3.5 rounded-sm border border-white/20 hover:ring-2 hover:ring-cyan-400/70 disabled:opacity-40"
                        style={{ background: l.color }}
                      />
                      {l.name}
                      {isCur && <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300">COURANT</span>}
                    </span>
                  </td>
                  <td className="px-3 py-2 font-mono">{count}</td>
                  <td className="px-3 py-2"><button disabled={busy} title="On/Off" onClick={() => void toggleState(l.name, { on: !l.on })} className={l.on ? 'text-emerald-300' : 'text-slate-600'}>{l.on ? <Eye size={15} /> : <EyeOff size={15} />}</button></td>
                  <td className="px-3 py-2"><button disabled={busy} title="Lock/Unlock" onClick={() => void toggleState(l.name, { locked: !l.locked })} className={l.locked ? 'text-amber-300' : 'text-slate-500'}>{l.locked ? <Lock size={15} /> : <Unlock size={15} />}</button></td>
                  <td className="px-3 py-2"><button disabled={busy} title="Freeze/Thaw" onClick={() => void toggleState(l.name, { frozen: !l.frozen })} className={l.frozen ? 'text-sky-300' : 'text-slate-500'}><Snowflake size={15} /></button></td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-1.5">
                      <button disabled={busy || isCur} onClick={() => void toggleState(l.name, { setCurrent: true })} className="text-[10.5px] font-semibold px-2 py-0.5 rounded bg-slate-800 hover:bg-cyan-500/20 text-slate-300 hover:text-cyan-200 disabled:opacity-35">Courant</button>
                      <button disabled={busy || count === 0} onClick={() => void selectLayerInCad(l.name)} className="text-[10.5px] font-semibold px-2 py-0.5 rounded bg-slate-800 hover:bg-emerald-500/20 text-slate-300 hover:text-emerald-200 disabled:opacity-35">Sélectionner</button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {issues.length > 0 && (
        <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 space-y-1">
          <div className="text-xs font-bold text-amber-300 mb-1">Résultat de l’audit des calques ({issues.length})</div>
          {issues.map((s, i) => (
            <div key={i} className="text-xs text-amber-100/90 py-0.5 flex items-center gap-2">
              <AlertTriangle size={13} className="shrink-0 text-amber-300" />
              <span className="font-mono text-amber-300">{s.rule}</span>
              <span className="font-mono text-cyan-300">{s.handle}</span>
              <span>{s.msg}</span>
            </div>
          ))}
        </div>
      )}
    </StudioShell>
  );
}

/* ==================== 3. BLOCK STUDIO ==================== */
export function BlockStudio({
  entities,
  setEntities,
  blocks,
  settings,
  connected,
  simulation,
  onToggleSimulation,
  onRefreshLiveDwg,
  onHighlightHandles,
  log,
}: {
  entities: CadEnt[];
  setEntities: React.Dispatch<React.SetStateAction<CadEnt[]>>;
  blocks: LiveBlockRow[];
  settings: BridgeSettings;
  connected: boolean;
  simulation: boolean;
  onToggleSimulation: () => void;
  onRefreshLiveDwg: () => Promise<void>;
  onHighlightHandles: (handles: string[], msg: string) => void;
  log: (m: string, k?: StudioLogKind) => void;
}) {
  const isLive = settings.runMode === 'live';
  const [busy, setBusy] = useState(false);

  // Carte de renommages locaux en mode Démo (couvre aussi les blocs inutilisés sans occurrences)
  const [demoNameMap, setDemoNameMap] = useState<Record<string, string>>({});

  // Filtres et sélection multi-blocs
  const [searchPat, setSearchPat] = useState('');
  const [usageFilter, setUsageFilter] = useState<'all' | 'used' | 'unused'>('all');
  const [kindFilter, setKindFilter] = useState<'all' | 'static' | 'dynamic' | 'xref'>('all');
  const [selectedBlocks, setSelectedBlocks] = useState<string[]>([]);

  // Renommage unitaire natif
  const [inlineEditBlock, setInlineEditBlock] = useState<string | null>(null);
  const [inlineNewName, setInlineNewName] = useState('');

  // Panneau Batch Rename & Configuration chaînée
  const [showBatch, setShowBatch] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [batchCfg, setBatchCfg] = useState<BatchRenameConfig>(() => cloneRenameConfig(DEFAULT_BATCH_RENAME_CONFIG));
  const [manualOverrides, setManualOverrides] = useState<Record<string, string>>({});
  const [presets, setPresets] = useState<BlockRenamePreset[]>(() => loadRenamePresets());
  const [newPresetName, setNewPresetName] = useState('');
  const [renameHistory, setRenameHistory] = useState<BlockRenameLogEntry[]>(() => loadRenameHistory());

  const rows: LiveBlockRow[] = useMemo(() => {
    if (isLive && blocks.length > 0) return blocks;
    const base = BLOCK_ROWS.map(b => {
      const displayName = demoNameMap[b.name] || b.name;
      const cnt = entities.filter(e => e.block === displayName).length;
      return {
        name: displayName,
        count: cnt,
        attrs: b.attrs,
        dyn: b.dyn,
        unused: cnt === 0,
      };
    });
    const seen = new Set(base.map(r => r.name.toLowerCase()));
    entities.forEach(e => {
      if (e.block && !seen.has(e.block.toLowerCase())) {
        seen.add(e.block.toLowerCase());
        base.push({
          name: e.block,
          count: entities.filter(x => x.block === e.block).length,
          attrs: e.mark ? 'MARK' : '—',
          dyn: false,
          unused: false,
        });
      }
    });
    return base;
  }, [isLive, blocks, entities, demoNameMap]);

  const filteredRows = useMemo(() => {
    const q = searchPat.trim().toLowerCase();
    return rows.filter(b => {
      if (q && !b.name.toLowerCase().includes(q)) return false;
      if (usageFilter === 'used' && b.unused) return false;
      if (usageFilter === 'unused' && !b.unused) return false;
      if (kindFilter === 'xref' && !b.isXref) return false;
      if (kindFilter === 'dynamic' && (!b.dyn || b.isXref)) return false;
      if (kindFilter === 'static' && (b.dyn || b.isXref)) return false;
      return true;
    });
  }, [rows, searchPat, usageFilter, kindFilter]);

  const rowNamesSet = useMemo(() => new Set(rows.map(r => r.name)), [rows]);
  const effectiveSelected = useMemo(
    () => selectedBlocks.filter(n => rowNamesSet.has(n)),
    [selectedBlocks, rowNamesSet],
  );

  const recurringSegments = useMemo(() => {
    const scope = effectiveSelected.length >= 2
      ? effectiveSelected
      : filteredRows.filter(r => !isSystemOrAnonymousBlockName(r.name, Boolean(r.isXref)).blocked).map(r => r.name);
    return detectRecurringSegments(scope);
  }, [effectiveSelected, filteredRows]);

  const batchTargetNames = useMemo(() => {
    if (effectiveSelected.length > 0) return effectiveSelected;
    return filteredRows.map(r => r.name);
  }, [effectiveSelected, filteredRows]);

  const batchPreview = useMemo(
    () => buildBatchRenamePreview(rows, batchTargetNames, batchCfg, manualOverrides),
    [rows, batchTargetNames, batchCfg, manualOverrides],
  );

  const maxCount = Math.max(1, ...rows.map(r => r.count));
  const nonXrefNames = rows.filter(r => !r.isXref && !isSystemOrAnonymousBlockName(r.name).blocked).map(r => r.name);
  const [srcBlock, setSrcBlock] = useState<string>('');
  const [dstBlock, setDstBlock] = useState<string>('');
  const effectiveSrc = srcBlock && nonXrefNames.includes(srcBlock) ? srcBlock : (nonXrefNames[0] || '');
  const effectiveDst = dstBlock && nonXrefNames.includes(dstBlock) ? dstBlock : (nonXrefNames[1] || nonXrefNames[0] || '');

  const inserts = useMemo(() => entities.filter(e => e.type === 'INSERT'), [entities]);

  const inlineValidationError = useMemo(() => {
    if (!inlineEditBlock) return null;
    const trimmed = inlineNewName.trim();
    if (!trimmed) return 'Nom vide interdit.';
    if (trimmed === inlineEditBlock) return 'Identique au nom actuel.';
    const errs = validateNewBlockName(trimmed);
    if (errs.length > 0) return errs[0].message;
    const clash = rows.find(r => r.name.toLowerCase() === trimmed.toLowerCase() && r.name !== inlineEditBlock);
    if (clash) return `Collision : "${clash.name}" existe déjà.`;
    return null;
  }, [inlineEditBlock, inlineNewName, rows]);

  const applyDemoRenames = (pairs: { oldName: string; newName: string }[]) => {
    const mapOldToNew = new Map(pairs.map(p => [p.oldName, p.newName]));
    setEntities(es => es.map(e => {
      if (e.type === 'INSERT' && e.block && mapOldToNew.has(e.block)) {
        return { ...e, block: mapOldToNew.get(e.block)! };
      }
      return e;
    }));
    setDemoNameMap(prev => {
      const next = { ...prev };
      for (const b of BLOCK_ROWS) {
        const curName = prev[b.name] || b.name;
        if (mapOldToNew.has(curName)) {
          next[b.name] = mapOldToNew.get(curName)!;
        }
      }
      return next;
    });
  };

  const commitRenames = async (pairs: { oldName: string; newName: string }[], sourceLabel: string) => {
    if (!pairs.length) {
      log('Aucun renommage effectif à exécuter.', 'warn');
      return;
    }

    if (isLive && !simulation) {
      const previewList = pairs.slice(0, 6).map(p => `${p.oldName} → ${p.newName}`).join(', ') + (pairs.length > 6 ? ` (+${pairs.length - 6})` : '');
      const ok = await dialogService.confirm({
        title: `Renommer ${pairs.length} bloc(s) dans AutoCAD`,
        message: 'La définition dans BlockTableRecord sera renommée atomiquement (sans casser les insertions existantes).',
        detail: previewList,
        confirmLabel: 'Renommer (Commit)',
        cancelLabel: 'Annuler',
        tone: 'warning',
      });
      if (!ok) return;
    }

    if (!isLive) {
      applyDemoRenames(pairs);
      setRenameHistory(h => appendRenameHistory(h, {
        mode: 'demo',
        total: pairs.length,
        committed: true,
        pairs,
        note: `${sourceLabel} (aperçu local démo)`,
      }));
      setSelectedBlocks([]);
      setManualOverrides({});
      setInlineEditBlock(null);
      log(`${pairs.length} bloc(s) renommé(s) en mode Démo`, 'success');
      return;
    }

    setBusy(true);
    const res = await callStudioBridge<{ count?: number; simulation?: boolean; committed?: boolean; renamed?: { oldName: string; newName: string }[] }>(
      settings,
      'POST',
      '/api/v1/blocks/rename',
      { renames: pairs, simulation },
    );
    setBusy(false);

    if (!res.ok) {
      log(`Renommage AutoCAD refusé : ${res.error}`, 'error');
      return;
    }

    if (res.data.simulation) {
      setRenameHistory(h => appendRenameHistory(h, {
        mode: 'live-dry-run',
        total: pairs.length,
        committed: false,
        pairs,
        note: `${sourceLabel} — Dry-Run vérifié sous Transaction Abort()`,
      }));
      log(`Dry-run C# validé : ${res.data.count ?? pairs.length} bloc(s) prêts à être renommés (activez Écriture pour commiter).`, 'warn');
      return;
    }

    setRenameHistory(h => appendRenameHistory(h, {
      mode: 'live-commit',
      total: pairs.length,
      committed: true,
      pairs,
      note: `${sourceLabel} — Commit BlockTableRecord`,
    }));
    setSelectedBlocks([]);
    setManualOverrides({});
    setInlineEditBlock(null);
    await onRefreshLiveDwg();
    log(`${res.data.count ?? pairs.length} bloc(s) renommé(s) dans AutoCAD`, 'success');
  };

  const replaceBlock = async () => {
    if (!effectiveSrc || !effectiveDst || effectiveSrc === effectiveDst) {
      log('Choisissez un bloc source et un bloc cible différents.', 'warn');
      return;
    }
    const targetEntities = entities.filter(e => e.type === 'INSERT' && e.block === effectiveSrc);
    const handles = targetEntities.map(e => e.handle);
    if (!handles.length) {
      log(`Aucune occurrence du bloc ${effectiveSrc} dans l’espace modèle.`, 'warn');
      return;
    }
    if (isLive && !simulation) {
      const ok = await dialogService.confirm({
        title: 'Remplacer un bloc dans AutoCAD',
        message: `Remplacer ${handles.length} occurrence(s) de "${effectiveSrc}" par "${effectiveDst}" dans le DWG actif ?`,
        confirmLabel: 'Remplacer (Commit)',
        cancelLabel: 'Annuler',
        tone: 'danger',
      });
      if (!ok) return;
    }
    if (!isLive) {
      setEntities(es => es.map(e => e.type === 'INSERT' && e.block === effectiveSrc ? { ...e, block: effectiveDst } : e));
      log(`Aperçu local : ${handles.length} bloc(s) ${effectiveSrc} → ${effectiveDst} (mode Démo)`, 'success');
      return;
    }
    setBusy(true);
    const res = await callStudioBridge<{ count?: number; simulation?: boolean }>(
      settings, 'POST', '/api/v1/blocks/replace',
      { handles, newBlock: effectiveDst, confirmDestructive: !simulation, simulation },
    );
    setBusy(false);
    if (!res.ok) {
      log(`Remplacement de bloc AutoCAD : ${res.error}`, 'error');
      return;
    }
    if (res.data.simulation) {
      log(`Dry-run C# : ${res.data.count ?? handles.length} occurrence(s) de ${effectiveSrc} seraient remplacées par ${effectiveDst}.`, 'warn');
      return;
    }
    await onRefreshLiveDwg();
    log(`${res.data.count ?? handles.length} bloc(s) ${effectiveSrc} remplacé(s) par ${effectiveDst} dans AutoCAD`, 'success');
  };

  const toggleSelectBlock = (name: string) => {
    setSelectedBlocks(prev => (prev.includes(name) ? prev.filter(n => n !== name) : [...prev, name]));
  };

  const selectAllFiltered = () => {
    const editable = filteredRows
      .filter(r => !isSystemOrAnonymousBlockName(r.name, Boolean(r.isXref)).blocked)
      .map(r => r.name);
    setSelectedBlocks(editable);
    if (editable.length > 0) setShowBatch(true);
  };

  const handleSavePreset = () => {
    const nm = newPresetName.trim();
    if (!nm) { log('Saisissez un nom de preset avant d’enregistrer.', 'warn'); return; }
    const next: BlockRenamePreset[] = [
      ...presets.filter(p => p.builtin || p.name.toLowerCase() !== nm.toLowerCase()),
      {
        id: 'preset_' + Date.now().toString(36),
        name: nm,
        description: 'Preset personnalisé Batch Rename',
        config: cloneRenameConfig(batchCfg),
        createdAt: new Date().toISOString(),
      },
    ];
    setPresets(next);
    saveCustomRenamePresets(next);
    setNewPresetName('');
    log(`Preset « ${nm} » enregistré.`, 'success');
  };

  const handleDeletePreset = (id: string) => {
    const next = presets.filter(p => p.id !== id || p.builtin);
    setPresets(next);
    saveCustomRenamePresets(next);
  };

  return (
    <StudioShell
      icon={Box}
      title="Block Manager"
      sub={isLive ? 'Définitions réelles AutoCAD (GET /api/v1/blocks, Renommage natif & Batch Rename, Replace)' : 'Inventaire local des blocs & Batch Rename (mode Démo hors-ligne)'}
      right={
        <>
          <ModeBadges
            settings={settings}
            connected={connected}
            simulation={simulation}
            onToggleSimulation={onToggleSimulation}
            showWriteToggle
            syncing={busy}
            onSyncLiveDwg={async () => { setBusy(true); await onRefreshLiveDwg(); setBusy(false); }}
          />
          <button
            className={showBatch ? btnPrimary : btnGhost}
            onClick={() => setShowBatch(v => !v)}
            title="Ouvrir le moteur de renommage par lot"
          >
            <Sparkles size={13} /> Batch Rename {effectiveSelected.length > 0 ? `(${effectiveSelected.length})` : ''}
          </button>
          <button
            className={btnGhost}
            onClick={() => setShowHistory(v => !v)}
            title="Journal des renommages effectués"
          >
            <History size={13} /> Journal ({renameHistory.length})
          </button>
          <button className={btnGhost} onClick={() => {
            downloadStudioFile('attributs_blocs.csv', toCsv(inserts.map(e => ({
              Handle: e.handle, Bloc: e.block || '', Calque: e.layer, MARK: e.mark || '',
              X: Math.round(e.x), Y: Math.round(e.y), Z: e.z, Rotation: e.rot,
            }))), 'text/csv');
            log(`Attributs de ${inserts.length} insertion(s) exportés en CSV`, 'success');
          }}><Download size={13} /> Attributs CSV</button>
          <button className={btnPrimary} onClick={() => {
            downloadStudioFile('schedule_blocs.csv', toCsv(rows.map(r => ({
              Bloc: r.name, Occurrences: r.count, Attributs: r.attrs, Dynamique: r.dyn ? 'Oui' : 'Non', Inutilisé: r.unused ? 'Oui' : 'Non',
            }))), 'text/csv');
            log('Block Schedule exporté en CSV', 'success');
          }}><Download size={13} /> Exporter le schedule</button>
        </>
      }
    >
      {/* Barre de filtres & sélection ciblée */}
      <div className="mb-3 rounded-lg border border-slate-800 bg-[#0d1526] p-2.5 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Filter size={12} className="text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            className={inpCls + ' pl-7 !py-1.5 text-xs'}
            value={searchPat}
            onChange={e => setSearchPat(e.target.value)}
            placeholder="Filtrer par motif (ex. PT-, OLD_, ARCHI)…"
          />
        </div>
        <select
          className={inpCls + ' !w-auto !py-1.5 text-xs'}
          value={usageFilter}
          onChange={e => setUsageFilter(e.target.value as 'all' | 'used' | 'unused')}
        >
          <option value="all">Usage : Tous ({rows.length})</option>
          <option value="used">En usage</option>
          <option value="unused">Inutilisés</option>
        </select>
        <select
          className={inpCls + ' !w-auto !py-1.5 text-xs'}
          value={kindFilter}
          onChange={e => setKindFilter(e.target.value as 'all' | 'static' | 'dynamic' | 'xref')}
        >
          <option value="all">Type : Tous</option>
          <option value="static">Statiques</option>
          <option value="dynamic">Dynamiques</option>
          <option value="xref">XREF</option>
        </select>
        <button className={btnGhost + ' !py-1.5'} onClick={selectAllFiltered}>
          Sélectionner filtrés ({filteredRows.filter(r => !isSystemOrAnonymousBlockName(r.name, Boolean(r.isXref)).blocked).length})
        </button>
        {effectiveSelected.length > 0 && (
          <button className={btnGhost + ' !py-1.5'} onClick={() => setSelectedBlocks([])}>
            Vider ({effectiveSelected.length})
          </button>
        )}
      </div>

      {/* Panneau Batch Rename & Sécurité CAO */}
      {showBatch && (
        <div className="mb-4 rounded-xl border border-cyan-500/35 bg-[#0b1220] p-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-2.5">
            <Sparkles size={15} className="text-cyan-300 shrink-0" />
            <div className="flex-1 min-w-[220px]">
              <div className="text-sm font-bold text-slate-100">
                Moteur de Renommage par Lot (Batch Rename)
              </div>
              <div className="text-[11px] text-slate-400">
                Ordre déterministe : Extraction ciblée → Préfixe/Suffixe → Remplacements → Normalisation · Lot :{' '}
                <span className="font-mono text-cyan-300 tabular-nums">{batchTargetNames.length} bloc(s)</span>
                {effectiveSelected.length === 0 && ' (tous les blocs filtrés)'}
              </div>
            </div>
            <button
              className={btnGhost}
              onClick={() => { setBatchCfg(cloneRenameConfig(DEFAULT_BATCH_RENAME_CONFIG)); setManualOverrides({}); }}
              title="Réinitialiser toutes les règles"
            >
              <RotateCcw size={12} /> Réinitialiser
            </button>
            <button className={btnGhost} onClick={() => setShowBatch(false)}><X size={13} /></button>
          </div>

          {/* Barre de presets réutilisables */}
          <div className="flex flex-wrap items-center gap-2 text-xs bg-[#08101e] border border-slate-800 rounded-lg p-2.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 shrink-0">Presets</span>
            <div className="flex flex-wrap gap-1.5 flex-1">
              {presets.map(p => (
                <div key={p.id} className="inline-flex items-center rounded border border-slate-700/80 bg-slate-900 overflow-hidden">
                  <button
                    onClick={() => { setBatchCfg(cloneRenameConfig(p.config)); setManualOverrides({}); log(`Preset appliqué : ${p.name}`, 'info'); }}
                    className="px-2 py-1 text-[11px] text-slate-200 hover:bg-cyan-500/15 hover:text-cyan-200"
                    title={p.description}
                  >
                    {p.name}
                  </button>
                  {!p.builtin && (
                    <button
                      onClick={() => handleDeletePreset(p.id)}
                      className="px-1.5 py-1 text-slate-500 hover:text-rose-300 border-l border-slate-800"
                      title="Supprimer ce preset"
                    >
                      <X size={10} />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <input
                className={inpCls + ' !w-40 !py-1 text-[11px]'}
                value={newPresetName}
                onChange={e => setNewPresetName(e.target.value)}
                placeholder="Nom du preset…"
              />
              <button className={btnGhost + ' !py-1'} onClick={handleSavePreset}>
                <Save size={12} /> Sauvegarder
              </button>
            </div>
          </div>

          {/* Chaîne des 4 étapes déterministes */}
          <div className="grid lg:grid-cols-2 gap-3">
            {/* Étape 1 : Extraction + Transformation ciblée */}
            <div className="rounded-lg border border-slate-800 bg-[#0d1526] p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-cyan-200">1. Extraction + Préfixe/Suffixe ciblé</span>
                <select
                  className={inpCls + ' !w-auto !py-1 text-[11px]'}
                  value={batchCfg.extract.mode}
                  onChange={e => setBatchCfg(c => ({ ...c, extract: { ...c.extract, mode: e.target.value as ExtractMode } }))}
                >
                  <option value="none">Désactivé</option>
                  <option value="pattern">Par motif / texte</option>
                  <option value="slice">Par position / longueur</option>
                  <option value="separator">Par séparateur</option>
                </select>
              </div>
              {batchCfg.extract.mode === 'pattern' && (
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <label className="text-[10px] text-slate-400 block">Motif à extraire</label>
                    <input
                      className={inpCls + ' mt-0.5 !py-1 font-mono text-xs'}
                      value={batchCfg.extract.pattern}
                      onChange={e => setBatchCfg(c => ({ ...c, extract: { ...c.extract, pattern: e.target.value } }))}
                      placeholder="ex. PT-"
                    />
                  </div>
                  <label className="flex items-center gap-1.5 text-[11px] text-slate-300 pt-4 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={batchCfg.extract.caseSensitive}
                      onChange={e => setBatchCfg(c => ({ ...c, extract: { ...c.extract, caseSensitive: e.target.checked } }))}
                      className="accent-cyan-400"
                    />
                    Casse exacte
                  </label>
                </div>
              )}
              {batchCfg.extract.mode === 'slice' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] text-slate-400 block">Index départ (0-basé)</label>
                    <input
                      type="number"
                      className={inpCls + ' mt-0.5 !py-1 font-mono text-xs tabular-nums'}
                      value={batchCfg.extract.sliceStart}
                      onChange={e => setBatchCfg(c => ({ ...c, extract: { ...c.extract, sliceStart: Number(e.target.value) || 0 } }))}
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400 block">Longueur extraite</label>
                    <input
                      type="number"
                      min={1}
                      className={inpCls + ' mt-0.5 !py-1 font-mono text-xs tabular-nums'}
                      value={batchCfg.extract.sliceLength}
                      onChange={e => setBatchCfg(c => ({ ...c, extract: { ...c.extract, sliceLength: Math.max(1, Number(e.target.value) || 1) } }))}
                    />
                  </div>
                </div>
              )}
              {batchCfg.extract.mode === 'separator' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] text-slate-400 block">Séparateur</label>
                    <input
                      className={inpCls + ' mt-0.5 !py-1 font-mono text-xs'}
                      value={batchCfg.extract.separator}
                      onChange={e => setBatchCfg(c => ({ ...c, extract: { ...c.extract, separator: e.target.value } }))}
                      placeholder="ex. - ou _"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400 block">Index du segment (0, 1, -1…)</label>
                    <input
                      type="number"
                      className={inpCls + ' mt-0.5 !py-1 font-mono text-xs tabular-nums'}
                      value={batchCfg.extract.segmentIndex}
                      onChange={e => setBatchCfg(c => ({ ...c, extract: { ...c.extract, segmentIndex: Number(e.target.value) || 0 } }))}
                    />
                  </div>
                </div>
              )}
              {batchCfg.extract.mode !== 'none' && (
                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-800/80">
                  <div>
                    <label className="text-[10px] text-slate-400 block">Préfixe sur portion extraite</label>
                    <input
                      className={inpCls + ' mt-0.5 !py-1 font-mono text-xs'}
                      value={batchCfg.extract.prefix}
                      onChange={e => setBatchCfg(c => ({ ...c, extract: { ...c.extract, prefix: e.target.value } }))}
                      placeholder="ex. NEW_"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400 block">Suffixe sur portion extraite</label>
                    <input
                      className={inpCls + ' mt-0.5 !py-1 font-mono text-xs'}
                      value={batchCfg.extract.suffix}
                      onChange={e => setBatchCfg(c => ({ ...c, extract: { ...c.extract, suffix: e.target.value } }))}
                      placeholder="ex. _REV2"
                    />
                  </div>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-800/80">
                <div>
                  <label className="text-[10px] text-slate-400 block">2a. Préfixe global</label>
                  <input
                    className={inpCls + ' mt-0.5 !py-1 font-mono text-xs'}
                    value={batchCfg.globalPrefix}
                    onChange={e => setBatchCfg(c => ({ ...c, globalPrefix: e.target.value }))}
                    placeholder="ex. KJL_"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block">2b. Suffixe global</label>
                  <input
                    className={inpCls + ' mt-0.5 !py-1 font-mono text-xs'}
                    value={batchCfg.globalSuffix}
                    onChange={e => setBatchCfg(c => ({ ...c, globalSuffix: e.target.value }))}
                    placeholder="ex. _2026"
                  />
                </div>
              </div>
            </div>

            {/* Étapes 3 & 4 : Remplacement récurrent + Normalisation + Numérotation */}
            <div className="rounded-lg border border-slate-800 bg-[#0d1526] p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-cyan-200">3. Remplacement de segments récurrents</span>
                <button
                  className={btnGhost + ' !py-0.5 !px-2 text-[11px]'}
                  onClick={() => setBatchCfg(c => ({
                    ...c,
                    replacements: [...c.replacements, { id: 'rep-' + Date.now().toString(36), find: '', replace: '', caseSensitive: false, enabled: true }],
                  }))}
                >
                  <Plus size={11} /> Règle
                </button>
              </div>
              {recurringSegments.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 text-[10px]">
                  <span className="text-slate-500">Segments détectés :</span>
                  {recurringSegments.map(seg => (
                    <button
                      key={seg.segment}
                      onClick={() => setBatchCfg(c => {
                        const reps = [...c.replacements];
                        if (!reps.length) reps.push({ id: 'rep-1', find: seg.segment, replace: '', caseSensitive: false, enabled: true });
                        else reps[0] = { ...reps[0], find: seg.segment, enabled: true };
                        return { ...c, replacements: reps };
                      })}
                      className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-cyan-500/20 border border-slate-700 text-cyan-200 font-mono"
                      title={`Présent dans ${seg.count} bloc(s) — cliquer pour cibler`}
                    >
                      {seg.segment} ({seg.count})
                    </button>
                  ))}
                </div>
              )}
              <div className="space-y-1.5 max-h-28 overflow-auto">
                {batchCfg.replacements.map((rep, idx) => (
                  <div key={rep.id} className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={rep.enabled}
                      onChange={e => setBatchCfg(c => ({
                        ...c,
                        replacements: c.replacements.map((r, i) => i === idx ? { ...r, enabled: e.target.checked } : r),
                      }))}
                      className="accent-cyan-400 shrink-0"
                      title="Activer cette règle"
                    />
                    <input
                      className={inpCls + ' !py-1 font-mono text-xs'}
                      value={rep.find}
                      onChange={e => setBatchCfg(c => ({
                        ...c,
                        replacements: c.replacements.map((r, i) => i === idx ? { ...r, find: e.target.value } : r),
                      }))}
                      placeholder="Segment recherché…"
                    />
                    <span className="text-slate-500 text-xs">→</span>
                    <input
                      className={inpCls + ' !py-1 font-mono text-xs'}
                      value={rep.replace}
                      onChange={e => setBatchCfg(c => ({
                        ...c,
                        replacements: c.replacements.map((r, i) => i === idx ? { ...r, replace: e.target.value } : r),
                      }))}
                      placeholder="Nouveau segment…"
                    />
                    <label className="text-[10px] text-slate-400 inline-flex items-center gap-1 shrink-0 cursor-pointer" title="Sensible à la casse">
                      <input
                        type="checkbox"
                        checked={rep.caseSensitive}
                        onChange={e => setBatchCfg(c => ({
                          ...c,
                          replacements: c.replacements.map((r, i) => i === idx ? { ...r, caseSensitive: e.target.checked } : r),
                        }))}
                        className="accent-cyan-400"
                      />
                      Aa
                    </label>
                    {batchCfg.replacements.length > 1 && (
                      <button
                        onClick={() => setBatchCfg(c => ({ ...c, replacements: c.replacements.filter((_, i) => i !== idx) }))}
                        className="p-1 text-slate-500 hover:text-rose-300"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Étape 4 : Normalisation & Numérotation */}
              <div className="pt-2 border-t border-slate-800/80 space-y-2">
                <div className="text-xs font-bold text-cyan-200">4. Normalisation &amp; Incrémentation</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="text-[10px] text-slate-400 block">Casse</label>
                    <select
                      className={inpCls + ' mt-0.5 !py-1 text-xs'}
                      value={batchCfg.normalize.caseMode}
                      onChange={e => setBatchCfg(c => ({ ...c, normalize: { ...c.normalize, caseMode: e.target.value as CaseMode } }))}
                    >
                      <option value="none">Inchangée</option>
                      <option value="upper">MAJUSCULES</option>
                      <option value="lower">minuscules</option>
                      <option value="title">Titre</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400 block">Remplacer espaces par</label>
                    <input
                      className={inpCls + ' mt-0.5 !py-1 font-mono text-xs'}
                      value={batchCfg.normalize.replaceSpacesWith}
                      onChange={e => setBatchCfg(c => ({ ...c, normalize: { ...c.normalize, replaceSpacesWith: e.target.value } }))}
                      placeholder="(laisser vide ou _)"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400 block">Numérotation auto</label>
                    <select
                      className={inpCls + ' mt-0.5 !py-1 text-xs'}
                      value={batchCfg.numbering.mode}
                      onChange={e => setBatchCfg(c => ({ ...c, numbering: { ...c.numbering, mode: e.target.value as NumberingMode } }))}
                    >
                      <option value="none">Aucune</option>
                      <option value="onCollision">En cas de collision</option>
                      <option value="all">Toujours incrémenter</option>
                    </select>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={batchCfg.normalize.collapseSeparators}
                      onChange={e => setBatchCfg(c => ({ ...c, normalize: { ...c.normalize, collapseSeparators: e.target.checked } }))}
                      className="accent-cyan-400"
                    />
                    Compacter _ / -
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={batchCfg.normalize.stripIllegal}
                      onChange={e => setBatchCfg(c => ({ ...c, normalize: { ...c.normalize, stripIllegal: e.target.checked } }))}
                      className="accent-cyan-400"
                    />
                    Assainir caractères interdits AutoCAD
                  </label>
                  {batchCfg.numbering.mode !== 'none' && (
                    <div className="flex items-center gap-1.5 ml-auto font-mono text-[10.5px]">
                      <span>Dép:</span>
                      <input
                        type="number"
                        className={inpCls + ' !w-14 !py-0.5 text-center tabular-nums'}
                        value={batchCfg.numbering.start}
                        onChange={e => setBatchCfg(c => ({ ...c, numbering: { ...c.numbering, start: Number(e.target.value) || 1 } }))}
                      />
                      <span>Pad:</span>
                      <input
                        type="number"
                        min={1}
                        max={6}
                        className={inpCls + ' !w-12 !py-0.5 text-center tabular-nums'}
                        value={batchCfg.numbering.pad}
                        onChange={e => setBatchCfg(c => ({ ...c, numbering: { ...c.numbering, pad: Math.max(1, Number(e.target.value) || 1) } }))}
                      />
                      <span>Sép:</span>
                      <input
                        className={inpCls + ' !w-10 !py-0.5 text-center'}
                        value={batchCfg.numbering.separator}
                        onChange={e => setBatchCfg(c => ({ ...c, numbering: { ...c.numbering, separator: e.target.value } }))}
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Live Preview & Sécurité CAO */}
          <div className="rounded-lg border border-slate-800 overflow-hidden bg-[#08101e]">
            <div className="px-3 py-2 bg-slate-800/50 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="font-bold text-slate-200 flex items-center gap-2">
                <span>Aperçu en temps réel (Ancien Nom → Nouveau Nom)</span>
                <span className="font-mono text-[11px] text-cyan-300 tabular-nums">
                  {batchPreview.readyCount} prêt(s) · {batchPreview.blockedCount} protégé(s) · {batchPreview.errorCount} erreur(s)
                </span>
              </div>
              <div className="text-[10.5px] text-slate-400 font-mono">
                Interdits : {ACAD_ILLEGAL_CHARS_LIST.join(' ')}
              </div>
            </div>

            {batchPreview.errorCount > 0 && (
              <div className="px-3 py-2 bg-rose-500/10 border-b border-rose-500/30 text-xs text-rose-200 flex items-center gap-2">
                <AlertTriangle size={14} className="text-rose-300 shrink-0" />
                <span>
                  {batchPreview.collisionCount > 0
                    ? `${batchPreview.collisionCount} collision(s) détectée(s) — activez « En cas de collision » dans Numérotation ou modifiez les règles.`
                    : `${batchPreview.errorCount} nom(s) invalide(s) bloquent la validation du lot.`}
                </span>
              </div>
            )}

            <div className="max-h-60 overflow-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-800/70 text-slate-400 sticky top-0">
                  <tr>
                    <th className="text-left px-3 py-1.5 font-semibold">Ancien Nom</th>
                    <th className="text-left px-3 py-1.5 font-semibold">Portion extraite</th>
                    <th className="text-left px-3 py-1.5 font-semibold">Nouveau Nom (éditable)</th>
                    <th className="text-left px-3 py-1.5 font-semibold">Contrôle &amp; Sécurité CAO</th>
                  </tr>
                </thead>
                <tbody>
                  {batchPreview.items.map(it => {
                    const errIssues = it.issues.filter(x => x.severity === 'error');
                    const warnIssues = it.issues.filter(x => x.severity === 'warn');
                    return (
                      <tr key={it.oldName} className={`border-t border-slate-800/60 ${errIssues.length ? 'bg-rose-500/8' : it.willRename ? 'bg-emerald-500/5' : ''}`}>
                        <td className="px-3 py-1.5 font-mono text-slate-300">{it.oldName}</td>
                        <td className="px-3 py-1.5 font-mono text-amber-300">{it.extractedMatch ?? '—'}</td>
                        <td className="px-3 py-1.5 font-mono">
                          {it.blocked ? (
                            <span className="text-slate-500">{it.newName}</span>
                          ) : (
                            <input
                              className={`kjl-input !py-0.5 font-mono text-xs ${errIssues.length ? '!border-rose-500/60' : it.willRename ? '!border-emerald-500/50 text-emerald-200' : ''}`}
                              value={it.newName}
                              onChange={e => setManualOverrides(ov => ({ ...ov, [it.oldName]: e.target.value }))}
                            />
                          )}
                        </td>
                        <td className="px-3 py-1.5 text-[11px]">
                          {errIssues.length > 0 ? (
                            <span className="text-rose-300 font-semibold">{errIssues.map(x => x.message).join(' · ')}</span>
                          ) : warnIssues.length > 0 ? (
                            <span className="text-amber-300">{warnIssues.map(x => x.message).join(' · ')}</span>
                          ) : it.willRename ? (
                            <span className="text-emerald-300 font-semibold inline-flex items-center gap-1"><CheckCircle2 size={12} /> Valide</span>
                          ) : (
                            <span className="text-slate-500">Inchangé</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {!batchPreview.items.length && (
                    <tr><td colSpan={4} className="px-3 py-5 text-center text-slate-500">Aucun bloc sélectionné dans le filtre actuel.</td></tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="px-3 py-2.5 bg-[#0d1526] border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] text-slate-400">
                {Object.keys(manualOverrides).length > 0 && (
                  <button className="underline text-cyan-300 mr-3" onClick={() => setManualOverrides({})}>
                    Réinitialiser éditions manuelles
                  </button>
                )}
                {isLive
                  ? (simulation ? 'Mode Dry-Run actif : Transaction Abort() vérifiera les définitions sans modifier le DWG.' : 'Mode Écriture actif : renommage atomique BlockTableRecord.Name dans AutoCAD.')
                  : 'Mode Démo local : aperçu instantané sans AutoCAD.'}
              </div>
              <button
                className={btnPrimary}
                disabled={busy || !batchPreview.canApply}
                onClick={() => void commitRenames(
                  batchPreview.items.filter(x => x.willRename).map(x => ({ oldName: x.oldName, newName: x.newName })),
                  'Batch Rename',
                )}
              >
                {busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                Appliquer {batchPreview.readyCount} renommage(s) {isLive && simulation ? '(Dry-Run)' : ''}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Journal traçable des renommages */}
      {showHistory && (
        <div className="mb-4 rounded-xl border border-slate-800 bg-[#0b1220] overflow-hidden">
          <div className="px-3 py-2 bg-slate-800/50 border-b border-slate-800 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-200 inline-flex items-center gap-1.5">
              <History size={13} className="text-cyan-300" /> Traçabilité des renommages ({renameHistory.length})
            </span>
            <div className="flex items-center gap-2">
              {renameHistory.length > 0 && (
                <>
                  <button
                    className={btnGhost + ' !py-0.5 !px-2 text-[11px]'}
                    onClick={() => {
                      downloadStudioFile('journal_renommage_blocs.csv', toCsv(renameHistory.flatMap(entry => entry.pairs.map(p => ({
                        Date: entry.timestamp,
                        Mode: entry.mode,
                        Commite: entry.committed ? 'Oui' : 'Non',
                        AncienNom: p.oldName,
                        NouveauNom: p.newName,
                        Note: entry.note,
                      })))), 'text/csv');
                    }}
                  >
                    <Download size={11} /> Export CSV
                  </button>
                  <button
                    className={btnGhost + ' !py-0.5 !px-2 text-[11px] text-rose-300'}
                    onClick={() => setRenameHistory(clearRenameHistory())}
                  >
                    <Trash2 size={11} /> Effacer
                  </button>
                </>
              )}
              <button className={btnGhost + ' !py-0.5'} onClick={() => setShowHistory(false)}><X size={12} /></button>
            </div>
          </div>
          <div className="max-h-48 overflow-auto divide-y divide-slate-800/70">
            {renameHistory.map(entry => (
              <div key={entry.id} className="px-3 py-2 text-xs space-y-1">
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="font-mono text-slate-400 tabular-nums">{new Date(entry.timestamp).toLocaleString('fr-FR')}</span>
                  <span className={`font-semibold ${entry.mode === 'live-commit' ? 'text-emerald-300' : entry.mode === 'live-dry-run' ? 'text-amber-300' : 'text-cyan-300'}`}>
                    {entry.mode === 'live-commit' ? 'LIVE COMMIT' : entry.mode === 'live-dry-run' ? 'DRY-RUN' : 'DÉMO'}
                  </span>
                  <span className="text-slate-300 font-semibold">{entry.total} bloc(s)</span>
                  <span className="text-slate-500 truncate flex-1">{entry.note}</span>
                </div>
                <div className="flex flex-wrap gap-1.5 font-mono text-[10.5px]">
                  {entry.pairs.slice(0, 8).map(p => (
                    <span key={`${p.oldName}-${p.newName}`} className="px-1.5 py-0.5 rounded bg-[#08101e] border border-slate-800 text-slate-300">
                      {p.oldName} → <span className="text-emerald-300">{p.newName}</span>
                    </span>
                  ))}
                  {entry.pairs.length > 8 && <span className="text-slate-500">+{entry.pairs.length - 8} autres</span>}
                </div>
              </div>
            ))}
            {!renameHistory.length && (
              <div className="px-3 py-5 text-center text-xs text-slate-500">Aucun renommage enregistré dans cette session.</div>
            )}
          </div>
        </div>
      )}

      {/* Grille des définitions de blocs avec sélection & renommage unitaire natif */}
      <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {filteredRows.map(b => {
          const sys = isSystemOrAnonymousBlockName(b.name, Boolean(b.isXref));
          const isChecked = effectiveSelected.includes(b.name);
          const isInline = inlineEditBlock === b.name;
          return (
            <div key={b.name} className={`rounded-lg border p-3 bg-[#0d1526] transition-colors ${isChecked ? 'border-cyan-400/70 bg-cyan-500/5' : b.unused ? 'border-rose-500/40' : 'border-slate-800'}`}>
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  disabled={sys.blocked}
                  checked={isChecked}
                  onChange={() => toggleSelectBlock(b.name)}
                  className="accent-cyan-400 w-3.5 h-3.5 shrink-0 cursor-pointer disabled:opacity-30"
                  title={sys.blocked ? (sys.reason || 'Protégé') : 'Sélectionner pour Batch Rename'}
                />
                <div className="w-8 h-8 rounded bg-pink-500/15 text-pink-300 flex items-center justify-center shrink-0"><Box size={15} /></div>
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-sm font-mono truncate">{b.name}</div>
                  <div className="text-[10px] text-slate-500">
                    {b.isXref ? 'XREF' : b.dyn ? 'Bloc dynamique' : 'Bloc statique'} · Attributs : {b.attrs}
                  </div>
                </div>
                {!sys.blocked && !isInline && (
                  <button
                    onClick={() => { setInlineEditBlock(b.name); setInlineNewName(b.name); }}
                    className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-cyan-300 shrink-0"
                    title="Renommage unitaire natif"
                  >
                    <Pencil size={13} />
                  </button>
                )}
                <span className={`text-[10px] font-bold shrink-0 ${b.unused ? 'text-rose-300' : 'text-emerald-300'}`}>
                  {b.unused ? 'INUTILISÉ' : 'EN USAGE'}
                </span>
              </div>

              {isInline && (
                <div className="mt-2.5 pt-2 border-t border-slate-800 space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <input
                      autoFocus
                      className={inpCls + ' !py-1 font-mono text-xs flex-1'}
                      value={inlineNewName}
                      onChange={e => setInlineNewName(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter' && !inlineValidationError) {
                          void commitRenames([{ oldName: b.name, newName: inlineNewName.trim() }], 'Renommage unitaire');
                        } else if (e.key === 'Escape') {
                          setInlineEditBlock(null);
                        }
                      }}
                    />
                    <button
                      disabled={busy || Boolean(inlineValidationError)}
                      onClick={() => void commitRenames([{ oldName: b.name, newName: inlineNewName.trim() }], 'Renommage unitaire')}
                      className="p-1.5 rounded bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-40"
                      title="Valider le renommage natif"
                    >
                      <Check size={13} />
                    </button>
                    <button
                      onClick={() => setInlineEditBlock(null)}
                      className="p-1.5 rounded hover:bg-slate-800 text-slate-400"
                      title="Annuler"
                    >
                      <X size={13} />
                    </button>
                  </div>
                  {inlineValidationError && (
                    <div className="text-[10.5px] text-rose-300">{inlineValidationError}</div>
                  )}
                </div>
              )}

              <div className="mt-3 flex items-end justify-between">
                <span className="text-[11px] text-slate-500">Occurrences dans le DWG</span>
                <span className="text-2xl font-black text-slate-100 tabular-nums">{b.count}</span>
              </div>
              <div className="mt-2 h-1.5 rounded bg-slate-800">
                <div className="h-full rounded bg-pink-400" style={{ width: `${Math.round((b.count / maxCount) * 100)}%` }} />
              </div>
            </div>
          );
        })}
        {!filteredRows.length && (
          <div className="col-span-full text-center text-xs text-slate-500 py-8 border border-dashed border-slate-800 rounded-lg">
            Aucune définition de bloc ne correspond aux critères — ajustez le filtre ou cliquez sur Sync DWG.
          </div>
        )}
      </div>

      {nonXrefNames.length >= 2 && (
        <div className="mt-4 rounded-lg border border-slate-800 bg-[#0d1526] p-3 flex flex-wrap items-end gap-3">
          <div>
            <div className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">Bloc source à remplacer (INSERT)</div>
            <select className={inpCls + ' mt-1 min-w-[160px]'} value={effectiveSrc} onChange={e => setSrcBlock(e.target.value)}>
              {nonXrefNames.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <ArrowRightLeft size={16} className="text-slate-500 mb-2" />
          <div>
            <div className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">Nouveau bloc cible</div>
            <select className={inpCls + ' mt-1 min-w-[160px]'} value={effectiveDst} onChange={e => setDstBlock(e.target.value)}>
              {nonXrefNames.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <button className={btnPrimary} disabled={busy || effectiveSrc === effectiveDst} onClick={() => void replaceBlock()}>
            {busy ? <Loader2 size={13} className="animate-spin" /> : <ArrowRightLeft size={13} />} Remplacer dans {isLive ? 'AutoCAD' : 'aperçu'}
          </button>
        </div>
      )}

      <div className="mt-4 rounded-lg border border-slate-800 overflow-hidden">
        <div className="px-3 py-2 bg-slate-800/50 border-b border-slate-800 flex items-center justify-between">
          <span className="text-xs font-bold text-slate-200">Occurrences &amp; attributs extraits ({inserts.length} INSERT)</span>
          <span className="text-[10px] text-slate-500">Cliquez une ligne pour localiser dans le dessin</span>
        </div>
        <div className="max-h-60 overflow-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-800/70 text-slate-400 sticky top-0">
              <tr>{['Handle', 'Bloc', 'Calque', 'MARK', 'X', 'Y', 'Rot'].map(h => <th key={h} className="text-left px-3 py-1.5 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody>
              {inserts.slice(0, 40).map(e => (
                <tr key={e.handle} onClick={() => onHighlightHandles([e.handle], `Bloc ${e.block || ''} (${e.handle}) sélectionné`)} className="border-t border-slate-800/60 hover:bg-pink-500/10 cursor-pointer">
                  <td className="px-3 py-1.5 font-mono text-cyan-300">{e.handle}</td>
                  <td className="px-3 py-1.5 font-mono">{e.block || '—'}</td>
                  <td className="px-3 py-1.5">{e.layer}</td>
                  <td className="px-3 py-1.5">{e.mark || '—'}</td>
                  <td className="px-3 py-1.5 font-mono tabular-nums">{Math.round(e.x)}</td>
                  <td className="px-3 py-1.5 font-mono tabular-nums">{Math.round(e.y)}</td>
                  <td className="px-3 py-1.5 font-mono tabular-nums">{e.rot}°</td>
                </tr>
              ))}
              {!inserts.length && <tr><td colSpan={7} className="px-3 py-5 text-center text-slate-500">Aucune insertion de bloc dans les entités synchronisées.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </StudioShell>
  );
}

/* ==================== 4. GEOMETRY STUDIO ==================== */
export function GeometryStudio({
  entities,
  settings,
  connected,
  simulation,
  onToggleSimulation,
  onRefreshLiveDwg,
  log,
}: {
  entities: CadEnt[];
  settings: BridgeSettings;
  connected: boolean;
  simulation: boolean;
  onToggleSimulation: () => void;
  onRefreshLiveDwg: () => Promise<void>;
  log: (m: string, k?: StudioLogKind) => void;
}) {
  const isLive = settings.runMode === 'live';
  const [ax, setAx] = useState(120);
  const [ay, setAy] = useState(120);
  const [bx, setBx] = useState(420);
  const [by, setBy] = useState(300);
  const [entA, setEntA] = useState('');
  const [entB, setEntB] = useState('');
  const [busy, setBusy] = useState(false);

  const dist = Math.hypot(bx - ax, by - ay);
  const ang = ((Math.atan2(by - ay, bx - ax) * 180 / Math.PI) + 360) % 360;
  const polylines = useMemo(() => entities.filter(e => e.type === 'LWPOLYLINE'), [entities]);
  const poly = [{ x: 90, y: 320 }, { x: 240, y: 330 }, { x: 330, y: 250 }, { x: 210, y: 180 }, { x: 100, y: 230 }];
  const area = Math.abs(poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p.x * q.y - q.x * p.y; }, 0)) / 2;
  const perim = poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + Math.hypot(q.x - p.x, q.y - p.y); }, 0);

  const snapPointFromEntity = (handle: string, which: 'A' | 'B') => {
    const found = entities.find(e => e.handle === handle);
    if (!found) return;
    if (which === 'A') { setEntA(handle); setAx(Math.round(found.x)); setAy(Math.round(found.y)); }
    else { setEntB(handle); setBx(Math.round(found.x)); setBy(Math.round(found.y)); }
  };

  const createLineInAutoCad = async () => {
    if (!isLive) {
      log(`Ligne A(${ax},${ay}) → B(${bx},${by}) mesurée localement (${dist.toFixed(1)} mm) — activez le Bridge Réel pour créer dans AutoCAD.`, 'info');
      return;
    }
    setBusy(true);
    const res = await callStudioBridge<{ created?: boolean; simulation?: boolean; handle?: string }>(
      settings, 'POST', '/api/v1/entities/create',
      { kind: 'LINE', layer: 'STRUCTURE', x: ax, y: ay, x2: bx, y2: by, simulation },
    );
    setBusy(false);
    if (!res.ok) {
      log(`Création ligne AutoCAD : ${res.error}`, 'error');
      return;
    }
    if (res.data.simulation) {
      log(`Dry-run C# : ligne (${ax},${ay}) → (${bx},${by}) validée sans écriture DWG.`, 'warn');
      return;
    }
    await onRefreshLiveDwg();
    log(`Ligne créée dans AutoCAD (handle ${res.data.handle || '—'}, ${dist.toFixed(1)} mm)`, 'success');
  };

  const Slider = ({ label, val, set }: { label: string; val: number; set: (n: number) => void }) => (
    <label className="block">
      <span className="flex justify-between text-[11px] text-slate-400"><span>{label}</span><span className="font-mono text-cyan-300">{val} mm</span></span>
      <input type="range" min={0} max={600} value={Math.min(600, Math.max(0, val))} onChange={e => set(Number(e.target.value))} className="w-full mt-1" />
    </label>
  );

  return (
    <StudioShell
      icon={Shapes}
      title="Geometry Studio"
      sub="Mesure entre points/entités du DWG et création directe de ligne dans AutoCAD"
      right={
        <>
          <ModeBadges
            settings={settings}
            connected={connected}
            simulation={simulation}
            onToggleSimulation={onToggleSimulation}
            showWriteToggle
            syncing={busy}
            onSyncLiveDwg={async () => { setBusy(true); await onRefreshLiveDwg(); setBusy(false); }}
          />
          <button className={btnPrimary} disabled={busy} onClick={() => void createLineInAutoCad()}>
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
            {isLive ? 'Créer ligne dans AutoCAD' : 'Journaliser le calcul'}
          </button>
        </>
      }
    >
      <div className="grid lg:grid-cols-[340px_1fr] gap-4">
        <div className="space-y-3 rounded-lg border border-slate-800 bg-[#0d1526] p-4">
          <div className="text-xs font-bold text-violet-300 flex items-center justify-between">
            <span>POINT A</span>
            <select className="bg-[#08101e] border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-slate-300 max-w-[170px]" value={entA} onChange={e => snapPointFromEntity(e.target.value, 'A')}>
              <option value="">Depuis entité DWG…</option>
              {entities.slice(0, 60).map(e => <option key={e.handle} value={e.handle}>{e.handle} · {e.type} ({Math.round(e.x)},{Math.round(e.y)})</option>)}
            </select>
          </div>
          <Slider label="A.x" val={ax} set={setAx} /><Slider label="A.y" val={ay} set={setAy} />
          <div className="text-xs font-bold text-violet-300 pt-1 flex items-center justify-between">
            <span>POINT B</span>
            <select className="bg-[#08101e] border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-slate-300 max-w-[170px]" value={entB} onChange={e => snapPointFromEntity(e.target.value, 'B')}>
              <option value="">Depuis entité DWG…</option>
              {entities.slice(0, 60).map(e => <option key={e.handle} value={e.handle}>{e.handle} · {e.type} ({Math.round(e.x)},{Math.round(e.y)})</option>)}
            </select>
          </div>
          <Slider label="B.x" val={bx} set={setBx} /><Slider label="B.y" val={by} set={setBy} />
          <div className="grid grid-cols-2 gap-2 pt-2">
            {[['Distance', `${dist.toFixed(1)} mm`], ['Angle', `${ang.toFixed(1)}°`], ['Milieu', `${Math.round((ax + bx) / 2)}, ${Math.round((ay + by) / 2)}`], ['ΔX / ΔY', `${bx - ax} / ${by - ay}`]].map(([k, v]) => (
              <div key={k} className="rounded bg-[#0b1220] border border-slate-800 px-2 py-2"><div className="text-[10px] text-slate-500 uppercase">{k}</div><div className="font-mono font-bold text-sm text-slate-100">{v}</div></div>
            ))}
          </div>
          <div className="text-[11px] text-slate-400 leading-relaxed pt-1">
            Polylignes du DWG : <span className="text-violet-200 font-mono">{polylines.length} LWPOLYLINE</span> · surface cumulée{' '}
            <span className="text-cyan-300 font-mono">{Math.round(polylines.reduce((s, p) => s + p.area, 0))} mm²</span> (polygone témoin : {area.toFixed(0)} mm² / {perim.toFixed(0)} mm).
          </div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-[#08101e] p-2">
          <svg viewBox="0 0 620 420" className="w-full h-[360px]">
            <defs><pattern id="gg" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="var(--kjl-cad-grid)" /></pattern></defs>
            <rect width="620" height="420" fill="var(--kjl-cad-bg)" />
            <rect width="620" height="420" fill="url(#gg)" />
            <polygon points={poly.map(p => `${p.x},${420 - p.y}`).join(' ')} fill="rgba(168,85,247,.14)" stroke="#a855f7" strokeWidth="2" />
            <line x1={ax} y1={420 - ay} x2={bx} y2={420 - by} stroke="var(--kjl-accent)" strokeWidth="2.5" strokeDasharray="7 4" />
            <circle cx={ax} cy={420 - ay} r="6" fill="var(--kjl-accent)" /><circle cx={bx} cy={420 - by} r="6" fill="var(--kjl-accent-2)" />
            <text x={ax + 10} y={420 - ay - 8} fill="var(--kjl-accent)" fontSize="12" fontFamily="monospace">A ({ax},{ay})</text>
            <text x={bx + 10} y={420 - by - 8} fill="var(--kjl-accent-2)" fontSize="12" fontFamily="monospace">B ({bx},{by})</text>
            <text x={(ax + bx) / 2 - 30} y={420 - (ay + by) / 2 - 10} fill="var(--kjl-text-strong)" fontSize="13" fontFamily="monospace">{dist.toFixed(0)} mm</text>
          </svg>
        </div>
      </div>
    </StudioShell>
  );
}

/* ==================== 5. PYTHON STUDIO ==================== */
const PY_TEMPLATES = [
  { name: 'Filtrer la sélection par calque', code: "# Entrées déclarées : entities (CadEntityCollection)\nresult = [e for e in entities if e['layer'] == 'STRUCTURE']\nprint(f\"Sélection : {len(result)} entités\")" },
  { name: 'Somme des longueurs (linéique)', code: "# Entrées déclarées : entities\ntotal = sum(e['length'] for e in entities)\nresult = total  # mm\nprint(f\"Linéique total : {total:.0f} mm\")" },
  { name: 'Centroïde de la sélection', code: "# Entrées déclarées : entities\nn = max(1, len(entities))\nresult = {\n    'x': sum(e['x'] for e in entities) / n,\n    'y': sum(e['y'] for e in entities) / n,\n    'z': 0.0,\n}" },
];

export function PythonStudio({
  entities,
  settings,
  connected,
  isDocLive,
  onRefreshLiveDwg,
  log,
}: {
  entities: CadEnt[];
  settings: BridgeSettings;
  connected: boolean;
  isDocLive: boolean;
  onRefreshLiveDwg: () => Promise<void>;
  log: (m: string, k?: StudioLogKind) => void;
}) {
  const [tpl, setTpl] = useState(0);
  const [code, setCode] = useState(PY_TEMPLATES[0].code);
  const [out, setOut] = useState<string[]>([
    'Worker Python local prêt — processus isolé, timeout 10 s, imports contrôlés.',
    'Modules autorisés : math, statistics, json, re, datetime, collections, itertools, functools.',
  ]);
  const [running, setRunning] = useState(false);

  const run = async () => {
    setRunning(true);
    const t0 = performance.now();
    const res = await callFlaskDeployer(settings, '/api/bridge/python/execute', 'POST', { code, entities }, 15000);
    const ms = Math.max(1, Math.round(performance.now() - t0));
    const data = res.data as { result?: unknown; stdout?: string; error?: unknown };
    const lines: string[] = [`$ python worker --timeout 10s script.py  (${ms} ms · ${entities.length} entités)`];
    if (data.stdout) lines.push(...data.stdout.trimEnd().split(/\r?\n/));
    if (res.ok) {
      lines.push(`result → ${JSON.stringify(data.result ?? null)}`, '✓ script Python réel terminé · sortie JSON validée');
      setOut(lines); setRunning(false);
      log(`Script Python réel exécuté dans le worker (${ms} ms)`, 'success');
      return;
    }
    const rawError = data.error as { message?: string; code?: string } | string | undefined;
    const message = typeof rawError === 'string' ? rawError : rawError?.message || `HTTP ${res.status || 'worker injoignable'}`;
    const codeError = typeof rawError === 'object' && rawError?.code ? ` [${rawError.code}]` : '';
    lines.push(`✗ ${message}${codeError}`);
    setOut(lines); setRunning(false);
    log(`Python Studio : ${message}`, 'error');
  };

  return (
    <StudioShell
      icon={Code}
      title="Python Script Studio"
      sub="Exécution Python réelle · processus isolé Flask · timeout et imports contrôlés · sortie JSON validée"
      right={
        <>
          <ModeBadges settings={settings} connected={connected} onSyncLiveDwg={onRefreshLiveDwg} />
          <span className="text-[10px] font-mono px-2 py-1 rounded bg-slate-800 text-slate-300">
            {entities.length} entités ({isDocLive ? 'DWG RÉEL' : 'DÉMO'})
          </span>
          <button className={btnPrimary} disabled={running} onClick={() => void run()}>
            {running ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />} Tester l’exécution
          </button>
        </>
      }
    >
      <div className="grid lg:grid-cols-[1fr_300px] gap-4 h-full">
        <div className="flex flex-col rounded-lg border border-slate-800 overflow-hidden min-h-[380px]">
          <div className="flex items-center gap-2 px-3 py-2 bg-slate-800/60 border-b border-slate-800">
            <span className="flex gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-rose-500" /><span className="w-2.5 h-2.5 rounded-full bg-amber-400" /><span className="w-2.5 h-2.5 rounded-full bg-emerald-400" /></span>
            <select className="bg-transparent text-xs text-slate-300 outline-none font-mono ml-2" value={tpl} onChange={e => { setTpl(Number(e.target.value)); setCode(PY_TEMPLATES[Number(e.target.value)].code); }}>
              {PY_TEMPLATES.map((t, i) => <option key={t.name} value={i}>{t.name}</option>)}
            </select>
            <span className="ml-auto text-[10px] font-mono text-slate-500">script.py · Worker Flask :{settings.flaskPort}</span>
          </div>
          <div className="flex flex-1 min-h-0 bg-[#08101e]">
            <div className="py-3 px-2 text-right font-mono text-[11px] leading-5 text-slate-600 select-none border-r border-slate-800/80">{code.split('\n').map((_, i) => <div key={i}>{i + 1}</div>)}</div>
            <textarea value={code} onChange={e => setCode(e.target.value)} spellCheck={false} className="flex-1 bg-transparent outline-none resize-none p-3 font-mono text-[12.5px] leading-5 text-sky-100 placeholder:text-slate-600" />
          </div>
          <div className="border-t border-slate-800 bg-black/40 px-3 py-2 font-mono text-[11px] leading-relaxed max-h-36 overflow-auto">
            {out.map((l, i) => <div key={i} className={l.startsWith('✓') ? 'text-emerald-300' : l.startsWith('✗') ? 'text-rose-300' : l.startsWith('$') ? 'text-slate-500' : 'text-slate-300'}>{l}</div>)}
          </div>
        </div>
        <div className="space-y-3">
          <div className="rounded-lg border border-slate-800 bg-[#0d1526] p-3">
            <div className="text-xs font-bold text-slate-200">Entrées déclarées</div>
            <table className="w-full text-[11px] mt-2"><tbody>
              <tr className="border-b border-slate-800"><td className="py-1.5 font-mono text-cyan-300">entities</td><td className="text-slate-400">CadEntityCollection</td><td className="text-right text-slate-500">requis</td></tr>
            </tbody></table>
            <div className="text-xs font-bold text-slate-200 mt-3">Sortie déclarée</div>
            <table className="w-full text-[11px] mt-2"><tbody>
              <tr><td className="py-1.5 font-mono text-cyan-300">result</td><td className="text-slate-400">Any (validé au runtime)</td></tr>
            </tbody></table>
            <p className="text-[11px] text-slate-500 mt-2 leading-relaxed">Le script ne reçoit que les entrées déclarées ; la sortie est validée contre le schéma du nœud avant retour au graphe.</p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0d1526] p-3 text-[11px] text-slate-400 leading-relaxed">
            <div className="text-xs font-bold text-slate-200 mb-1">Bibliothèque autorisée</div>
            Variables · listes/dicts · maths · trigonométrie · stats · tri/filtre · JSON · regex · dates · collections — aucun accès réseau, fichier ou sous-processus.
          </div>
        </div>
      </div>
    </StudioShell>
  );
}

/* ==================== 6. EXCEL STUDIO ==================== */
export function ExcelStudio({
  entities,
  activeDocName,
  isDocLive,
  settings,
  connected,
  onRefreshLiveDwg,
  log,
}: {
  entities: CadEnt[];
  activeDocName: string;
  isDocLive: boolean;
  settings: BridgeSettings;
  connected: boolean;
  onRefreshLiveDwg: () => Promise<void>;
  log: (m: string, k?: StudioLogKind) => void;
}) {
  const [sheet, setSheet] = useState(0);
  const [cell, setCell] = useState('B4');
  const [exporting, setExporting] = useState(false);
  const [readingCell, setReadingCell] = useState(false);
  const [serverCellVal, setServerCellVal] = useState<string | null>(null);
  const [showMapping, setShowMapping] = useState(false);
  type ExcelColSpec = {
    id: string;
    sourceKey: string;
    header: string;
    enabled: boolean;
    formula?: string;
  };
  const [colMappingsBySheet, setColMappingsBySheet] = useState<Record<number, ExcelColSpec[]>>({});
  const [newFormulaHeader, setNewFormulaHeader] = useState('');
  const [newFormulaExpr, setNewFormulaExpr] = useState('=ROUND(Length / 1000, 2)');

  const docStem = (activeDocName || 'inventaire').replace(/\.dwg$/i, '').replace(/[^A-Za-z0-9_.-]+/g, '_');
  const xlsxFilename = `kjl_${docStem}.xlsx`;

  const rawSheets: { name: string; rows: Record<string, string | number>[] }[] = useMemo(() => {
    const inv = entities.map(e => ({ Handle: e.handle, Type: e.type, Layer: e.layer, Bloc: e.block || '', MARK: e.mark || '', X: Math.round(e.x), Y: Math.round(e.y), Z: e.z, Length: Math.round(e.length), Area: Math.round(e.area) }));
    const byLayer: Record<string, { n: number; len: number; area: number }> = {};
    entities.forEach(e => { byLayer[e.layer] = byLayer[e.layer] || { n: 0, len: 0, area: 0 }; byLayer[e.layer].n++; byLayer[e.layer].len += e.length; byLayer[e.layer].area += e.area; });
    const met = Object.entries(byLayer).map(([layer, v]) => ({ Layer: layer, Count: v.n, Length_mm: Math.round(v.len), Area_mm2: Math.round(v.area) }));
    const attrs = entities.filter(e => e.block).map(e => ({ Handle: e.handle, Bloc: e.block || '', MARK: e.mark || '', Layer: e.layer, X: Math.round(e.x), Y: Math.round(e.y) }));
    return [{ name: 'Inventaire', rows: inv }, { name: 'Métré par calque', rows: met }, { name: 'Attributs blocs', rows: attrs }];
  }, [entities]);

  const getMappingForSheet = (si: number): ExcelColSpec[] => {
    const baseKeys = rawSheets[si]?.rows.length ? Object.keys(rawSheets[si].rows[0]) : [];
    const saved = colMappingsBySheet[si];
    if (saved && saved.length) return saved;
    return baseKeys.map(k => ({ id: `src_${k}`, sourceKey: k, header: k, enabled: true }));
  };

  const activeMapping = getMappingForSheet(sheet);
  const enabledMapping = activeMapping.filter(c => c.enabled);

  const sheets = useMemo(() => {
    return rawSheets.map((s, si) => {
      const mapping = getMappingForSheet(si).filter(c => c.enabled);
      if (!mapping.length) return s;
      const mappedRows = s.rows.map(r => {
        const out: Record<string, string | number> = {};
        const ctx: Record<string, string | number> = { ...r };
        for (const col of mapping) {
          const val = col.formula
            ? evaluateExcelFormula(col.formula, ctx)
            : (r[col.sourceKey] ?? '');
          out[col.header] = val;
          ctx[col.header] = val;
        }
        return out;
      });
      return { name: s.name, rows: mappedRows };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawSheets, colMappingsBySheet]);

  const rows = sheets[sheet].rows;
  const keys = enabledMapping.map(c => c.header);
  const rawKeys = rawSheets[sheet]?.rows.length ? Object.keys(rawSheets[sheet].rows[0]) : [];
  const colMatch = cell.trim().toUpperCase().match(/^([A-Z]+)(\d+)$/);
  const colIdx = colMatch ? Math.min(Math.max(0, colLettersToIndex(colMatch[1])), Math.max(0, keys.length - 1)) : 0;
  const excelRowNum = colMatch ? Number(colMatch[2]) : 2;
  const rowIdx = Math.max(0, excelRowNum - 2);
  const cellVal = excelRowNum === 1
    ? (keys[colIdx] ?? '')
    : (rows[rowIdx] ? String(rows[rowIdx][keys[colIdx]] ?? '') : '');
  const activeColFormula = enabledMapping[colIdx]?.formula;

  const columnSums = useMemo(() => {
    const out: Record<string, { sum: number; count: number; numeric: boolean }> = {};
    for (const k of keys) {
      let sum = 0;
      let count = 0;
      let numeric = rows.length > 0;
      for (const r of rows) {
        const v = r[k];
        if (typeof v === 'number' && Number.isFinite(v)) {
          sum += v;
          count++;
        } else if (v === '' || v === null || v === undefined) {
          continue;
        } else {
          numeric = false;
          break;
        }
      }
      out[k] = { sum: Math.round(sum * 100) / 100, count, numeric: numeric && count > 0 };
    }
    return out;
  }, [keys, rows]);

  const updateSheetMapping = (next: ExcelColSpec[]) => {
    setColMappingsBySheet(prev => ({ ...prev, [sheet]: next }));
  };

  const moveCol = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= activeMapping.length) return;
    const copy = [...activeMapping];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    updateSheetMapping(copy);
  };

  const addFormulaColumn = () => {
    const header = newFormulaHeader.trim() || `Calc_${activeMapping.filter(c => c.formula).length + 1}`;
    const expr = newFormulaExpr.trim();
    if (!expr) return;
    const spec: ExcelColSpec = {
      id: `fx_${Date.now().toString(36)}`,
      sourceKey: header,
      header,
      enabled: true,
      formula: expr.startsWith('=') ? expr : `=${expr}`,
    };
    updateSheetMapping([...activeMapping, spec]);
    setNewFormulaHeader('');
    log(`Colonne calculée « ${header} » ajoutée (${spec.formula})`, 'success');
  };

  const exportXlsx = async () => {
    setExporting(true);
    const result = await downloadXlsxFromBackend(settings, sheets, xlsxFilename);
    setExporting(false);
    if (result.ok) log(`Classeur XLSX réel généré via OpenPyXL : ${result.filename || xlsxFilename} — ${result.rows} lignes, ${sheets.length} feuilles`, 'success');
    else log(`Export XLSX impossible : ${result.error}`, 'error');
  };

  const verifyCellOpenPyxl = async () => {
    setReadingCell(true);
    const res = await callFlaskDeployer(settings, '/api/bridge/excel/read-cell', 'POST', {
      cell,
      sheet: sheets[sheet].name,
      sheets,
    });
    setReadingCell(false);
    if (!res.ok) {
      log(`Lecture cellule OpenPyXL : ${String((res.data as { error?: string })?.error || res.status)}`, 'error');
      return;
    }
    const val = (res.data as { value?: unknown })?.value;
    setServerCellVal(String(val ?? ''));
    log(`OpenPyXL ${sheets[sheet].name}!${cell} = ${JSON.stringify(val)}`, 'success');
  };

  const formulaCount = activeMapping.filter(c => c.formula).length;

  return (
    <StudioShell
      icon={FileSpreadsheet}
      title="Excel Studio"
      sub="Mapping de colonnes, formules calculées sûres & export XLSX réel via OpenPyXL"
      right={
        <>
          <ModeBadges settings={settings} connected={connected} onSyncLiveDwg={onRefreshLiveDwg} />
          <button
            className={`${btnGhost} ${showMapping ? '!border-cyan-400/60 !bg-cyan-500/15 !text-cyan-200' : ''}`}
            onClick={() => setShowMapping(v => !v)}
            title="Configurer le mapping de colonnes et les formules"
          >
            <Filter size={13} /> Colonnes &amp; Formules{formulaCount > 0 ? ` (${formulaCount})` : ''}
          </button>
          <button className={btnGhost} disabled={readingCell} onClick={() => void verifyCellOpenPyxl()} title="Lire la cellule sélectionnée via OpenPyXL">
            {readingCell ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />} Lire {cell}
          </button>
          <button className={btnGhost} onClick={() => { downloadStudioFile(`kjl_${sheets[sheet].name.replace(/\s+/g, '_')}.csv`, toCsv(rows), 'text/csv'); log(`Feuille « ${sheets[sheet].name} » exportée en CSV (${rows.length} lignes)`, 'success'); }}>
            <Download size={13} /> CSV
          </button>
          <button className={btnPrimary} disabled={exporting} onClick={() => void exportXlsx()}>
            {exporting ? <Loader2 size={13} className="animate-spin" /> : <FileSpreadsheet size={13} />} {exporting ? 'Génération…' : 'Exporter XLSX'}
          </button>
        </>
      }
    >
      {showMapping && (
        <div className="mb-3 rounded-lg border border-slate-800 bg-[#0d1526] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-slate-100">
                Mapping de colonnes — {sheets[sheet].name}
              </div>
              <div className="text-[10.5px] text-slate-400">
                Activez, renommez, réordonnez les colonnes ou ajoutez des colonnes calculées (exportées dans CSV et XLSX).
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setColMappingsBySheet(prev => {
                  const next = { ...prev };
                  delete next[sheet];
                  return next;
                });
                log(`Mapping de « ${sheets[sheet].name} » réinitialisé.`, 'info');
              }}
              className="text-[10.5px] text-slate-400 hover:text-cyan-300 underline"
            >
              Réinitialiser
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-1.5">
            {activeMapping.map((col, idx) => (
              <div key={col.id} className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg border border-slate-800 bg-[#070d19] text-[11px]">
                <input
                  type="checkbox"
                  checked={col.enabled}
                  onChange={e => {
                    const next = activeMapping.map(c => c.id === col.id ? { ...c, enabled: e.target.checked } : c);
                    updateSheetMapping(next);
                  }}
                  className="accent-emerald-400 cursor-pointer"
                />
                <input
                  value={col.header}
                  onChange={e => {
                    const next = activeMapping.map(c => c.id === col.id ? { ...c, header: e.target.value } : c);
                    updateSheetMapping(next);
                  }}
                  className="flex-1 min-w-0 bg-transparent font-mono text-[11px] text-slate-100 outline-none border-b border-transparent focus:border-cyan-400"
                  title={col.formula ? `Formule : ${col.formula}` : `Source : ${col.sourceKey}`}
                />
                {col.formula && (
                  <span className="text-[9px] font-mono text-emerald-300 shrink-0" title={col.formula}>fx</span>
                )}
                <button type="button" onClick={() => moveCol(idx, -1)} disabled={idx === 0} className="text-slate-500 hover:text-slate-200 disabled:opacity-30 px-0.5" title="Monter">↑</button>
                <button type="button" onClick={() => moveCol(idx, 1)} disabled={idx === activeMapping.length - 1} className="text-slate-500 hover:text-slate-200 disabled:opacity-30 px-0.5" title="Descendre">↓</button>
                {col.formula && (
                  <button
                    type="button"
                    onClick={() => updateSheetMapping(activeMapping.filter(c => c.id !== col.id))}
                    className="text-rose-400 hover:text-rose-300 px-0.5"
                    title="Supprimer la colonne calculée"
                  >
                    <Trash2 size={11} />
                  </button>
                )}
              </div>
            ))}
          </div>

          {/* Add calculated formula column */}
          <div className="pt-2 border-t border-slate-800 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={newFormulaHeader}
                onChange={e => setNewFormulaHeader(e.target.value)}
                placeholder="Nom colonne (ex. Longueur_m)"
                className="w-48 bg-[#070d19] border border-slate-700/80 rounded-md px-2.5 py-1.5 text-[11px] font-mono text-slate-100 outline-none focus:border-cyan-400"
              />
              <input
                value={newFormulaExpr}
                onChange={e => setNewFormulaExpr(e.target.value)}
                placeholder="=ROUND(Length / 1000, 2)"
                className="flex-1 min-w-[200px] bg-[#070d19] border border-slate-700/80 rounded-md px-2.5 py-1.5 text-[11px] font-mono text-emerald-300 outline-none focus:border-emerald-400"
                onKeyDown={e => { if (e.key === 'Enter') addFormulaColumn(); }}
              />
              <button type="button" onClick={addFormulaColumn} className={btnPrimary}>
                <Plus size={12} /> Ajouter formule
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
              <span className="text-slate-500">Modèles :</span>
              {EXCEL_FORMULA_EXAMPLES.map(ex => (
                <button
                  key={ex.label}
                  type="button"
                  onClick={() => {
                    setNewFormulaHeader(ex.label.replace(/[^A-Za-z0-9_]+/g, '_'));
                    setNewFormulaExpr(ex.formula);
                  }}
                  className="px-2 py-0.5 rounded border border-slate-700/80 text-slate-300 hover:border-cyan-500/40 hover:text-cyan-200 font-mono"
                >
                  {ex.label}
                </button>
              ))}
              <span className="ml-auto text-slate-500 font-mono">
                Champs : {rawKeys.slice(0, 8).join(', ')}
              </span>
            </div>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-slate-800 bg-[#0d1526] overflow-hidden">
        <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-800">
          <input
            value={cell}
            onChange={e => { setCell(e.target.value.toUpperCase()); setServerCellVal(null); }}
            className="font-mono text-xs bg-slate-800 rounded px-2 py-1 text-cyan-300 w-16 text-center outline-none"
          />
          <span className="font-mono text-xs text-slate-400 flex-1 truncate">
            fx&nbsp;&nbsp;{activeColFormula ? `${activeColFormula} → ` : ''}{cellVal ? `${keys[colIdx]} = ${JSON.stringify(cellVal)}` : '— cellule vide'}
            {serverCellVal !== null && <span className="text-emerald-300 ml-2">· OpenPyXL: {JSON.stringify(serverCellVal)}</span>}
          </span>
          <span className="text-[10px] text-slate-500 font-mono">{isDocLive ? 'DWG RÉEL' : 'DÉMO'} · {xlsxFilename}</span>
        </div>
        <div className="overflow-auto max-h-[380px]">
          <table className="w-full text-xs">
            <thead className="bg-slate-800/70 text-slate-400 sticky top-0">
              <tr>
                <th className="px-2 py-1.5 text-slate-600 font-mono w-10"></th>
                {keys.map((k, ci) => (
                  <th
                    key={k}
                    onClick={() => { setCell(`${indexToColLetters(ci)}${rowIdx + 2}`); setServerCellVal(null); }}
                    className={`text-left px-3 py-1.5 font-mono cursor-pointer whitespace-nowrap ${ci === colIdx ? 'text-emerald-300 bg-emerald-500/10' : ''}`}
                  >
                    {indexToColLetters(ci)} · {k}{enabledMapping[ci]?.formula ? ' (fx)' : ''}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 60).map((r, ri) => (
                <tr key={ri} className="border-t border-slate-800/50">
                  <td className="px-2 py-1 text-slate-600 font-mono text-center tabular-nums">{ri + 2}</td>
                  {keys.map((k, ci) => (
                    <td
                      key={k}
                      onClick={() => { setCell(`${indexToColLetters(ci)}${ri + 2}`); setServerCellVal(null); }}
                      className={`px-3 py-1 font-mono cursor-cell tabular-nums ${ci === colIdx && ri === rowIdx ? 'outline outline-1 outline-emerald-400 bg-emerald-500/10 text-emerald-200' : 'text-slate-300'}`}
                    >
                      {String(r[k] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            {rows.length > 0 && keys.some(k => columnSums[k]?.numeric) && (
              <tfoot className="bg-slate-900/90 border-t border-slate-700 sticky bottom-0 text-[11px]">
                <tr>
                  <td className="px-2 py-1.5 font-mono text-cyan-300 text-center">Σ</td>
                  {keys.map(k => {
                    const stat = columnSums[k];
                    return (
                      <td key={k} className="px-3 py-1.5 font-mono text-cyan-300 tabular-nums whitespace-nowrap">
                        {stat?.numeric ? `${stat.sum}` : ''}
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        <div className="flex items-center gap-1 px-2 py-1.5 border-t border-slate-800 bg-slate-900/60">
          {sheets.map((s, i) => (
            <button key={s.name} onClick={() => { setSheet(i); setCell('A2'); setServerCellVal(null); }} className={`text-xs px-3 py-1 rounded ${sheet === i ? 'bg-emerald-500/25 text-emerald-200 font-bold' : 'text-slate-400 hover:bg-slate-800'}`}>{s.name}</button>
          ))}
          <span className="ml-auto text-[11px] text-slate-500 tabular-nums">{rows.length} lignes · {keys.length} colonnes</span>
        </div>
      </div>
    </StudioShell>
  );
}

/* ==================== 7. QA/QC STUDIO ==================== */
export function QaStudio({
  entities,
  setEntities,
  layers,
  qaProfiles,
  activeQaProfileId,
  businessRules,
  onChangeBusinessRules,
  documentName,
  onSelectQaProfile,
  onSaveCustomQaProfile,
  onDeleteCustomQaProfile,
  settings,
  connected,
  simulation,
  onToggleSimulation,
  onRefreshLiveDwg,
  onHighlightHandles,
  log,
}: {
  entities: CadEnt[];
  setEntities: React.Dispatch<React.SetStateAction<CadEnt[]>>;
  layers: LayerRow[];
  qaProfiles: QaProfile[];
  activeQaProfileId: string;
  businessRules: BusinessRule[];
  onChangeBusinessRules: (rules: BusinessRule[]) => void;
  documentName?: string;
  onSelectQaProfile: (id: string) => void;
  onSaveCustomQaProfile: (profile: QaProfile) => void;
  onDeleteCustomQaProfile: (id: string) => void;
  settings: BridgeSettings;
  connected: boolean;
  simulation: boolean;
  onToggleSimulation: () => void;
  onRefreshLiveDwg: () => Promise<void>;
  onHighlightHandles: (handles: string[], msg: string) => void;
  log: (m: string, k?: StudioLogKind) => void;
}) {
  const isLive = settings.runMode === 'live';
  const activeProfile = useMemo(
    () => qaProfiles.find(p => p.id === activeQaProfileId) || qaProfiles[0],
    [qaProfiles, activeQaProfileId],
  );
  const [draft, setDraft] = useState<QaProfile>(() => cloneQaProfile(activeProfile));
  useEffect(() => {
    setDraft(cloneQaProfile(activeProfile));
    setGuideIssues(null);
  }, [activeProfile]);

  const [ran, setRan] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fixed, setFixed] = useState<Set<string>>(new Set());
  const [severityFilter, setSeverityFilter] = useState<'all' | 'Critique' | 'Majeure' | 'Mineure'>('all');
  const [liveIssues, setLiveIssues] = useState<QaIssueRow[] | null>(null);
  const [liveScore, setLiveScore] = useState<number | null>(null);
  const [newProfileName, setNewProfileName] = useState('');
  const [showSaveAs, setShowSaveAs] = useState(false);
  const [repairRecords, setRepairRecords] = useState<QaRepairRecord[]>([]);
  const [guideIssues, setGuideIssues] = useState<QaIssueRow[] | null>(null);
  const [guideIndex, setGuideIndex] = useState(0);
  const [nlSentence, setNlSentence] = useState('');
  const [nlError, setNlError] = useState<string | null>(null);
  const [showNarrative, setShowNarrative] = useState(false);
  const [exportingXlsx, setExportingXlsx] = useState(false);

  const docName = documentName?.trim() || (isLive ? 'DWG AutoCAD actif' : 'DWG Démo');
  const businessIssuesAll = useMemo(
    () => evaluateBusinessRules(entities, businessRules, { tolerance: draft.tolerance, fallbackLayer: draft.fallbackLayer }) as QaIssueRow[],
    [entities, businessRules, draft.tolerance, draft.fallbackLayer],
  );
  const localSummary = useMemo(
    () => evaluateLocalQaWithProfile(entities, draft, fixed, businessRules),
    [entities, draft, fixed, businessRules],
  );
  const allIssues: QaIssueRow[] = useMemo(() => {
    if (isLive && liveIssues !== null) return [...liveIssues, ...businessIssuesAll];
    return localSummary.issues as QaIssueRow[];
  }, [isLive, liveIssues, businessIssuesAll, localSummary.issues]);
  const visibleIssues = useMemo(
    () => (severityFilter === 'all' ? allIssues : allIssues.filter(i => i.severity === severityFilter)),
    [allIssues, severityFilter],
  );
  const remainingBusiness = useMemo(
    () => businessIssuesAll.filter(i => !fixed.has(i.handle + i.rule)),
    [businessIssuesAll, fixed],
  );
  const score = isLive && liveScore !== null
    ? Math.max(0, liveScore - qaPenalty(remainingBusiness))
    : localSummary.score;
  const activeBusinessCount = businessRules.filter(r => r.enabled).length;
  const repairSummary = useMemo(() => summarizeRepairRecords(repairRecords), [repairRecords]);
  const nlPreview = useMemo(
    () => (nlSentence.trim()
      ? parseBusinessRuleSentence(nlSentence, {
        fallbackLayer: draft.fallbackLayer,
        boundsMaxX: draft.boundsMaxX,
        boundsMaxY: draft.boundsMaxY,
      })
      : null),
    [nlSentence, draft.fallbackLayer, draft.boundsMaxX, draft.boundsMaxY],
  );
  const narrativeReport = useMemo(() => buildQaNarrative({
    documentName: docName,
    source: isLive ? 'live' : 'demo',
    profileName: draft.name,
    score,
    issues: allIssues as QaIssue[],
    repairRecords,
    businessRules,
    entities,
  }), [docName, isLive, draft.name, score, allIssues, repairRecords, businessRules, entities]);

  const sevColor = (s: string) => s === 'Critique' ? 'text-rose-300' : s === 'Majeure' ? 'text-amber-300' : 'text-sky-300';
  const canFix = (issue: Pick<QaIssueRow, 'rule' | 'repairLayer'>) => (
    isLive ? isQaRuleAutoFixable(issue.rule) : isGuidedRepairSupported(issue, draft)
  );
  const repairStatusCls = (status?: QaRepairStatus) => (
    status === 'fixed' ? 'text-emerald-300' : status === 'manual' ? 'text-amber-300' : status === 'failed' ? 'text-rose-300' : status === 'skipped' ? 'text-slate-400' : 'text-slate-300'
  );
  const repairStatusLabel = (status?: QaRepairStatus) => (
    status === 'fixed' ? 'CORRIGÉE' : status === 'manual' ? 'MANUELLE' : status === 'failed' ? 'ÉCHEC' : status === 'skipped' ? 'IGNORÉE' : 'À TRAITER'
  );
  const latestRecordFor = (rule: string, handle: string): QaRepairRecord | undefined => {
    for (let i = repairRecords.length - 1; i >= 0; i -= 1) {
      const record = repairRecords[i];
      if (record.rule === rule && record.handle === handle) return record;
    }
    return undefined;
  };
  const issueFixed = (issue: QaIssueRow) => fixed.has(issue.handle + issue.rule) || latestRecordFor(issue.rule, issue.handle)?.status === 'fixed';
  const recordRepair = (record: QaRepairRecord) => {
    setRepairRecords(prev => [...prev, record].slice(-500));
  };

  const saveProfileChanges = (asNew: boolean) => {
    const cleanName = (asNew ? newProfileName : draft.name).trim();
    if (!cleanName) {
      log('Indiquez un nom de profil QA/QC valide.', 'warn');
      return;
    }
    const nextProfile: QaProfile = {
      ...cloneQaProfile(draft),
      id: asNew || draft.builtin ? 'qa-custom-' + Date.now().toString(36) : draft.id,
      name: cleanName,
      builtin: false,
      createdAt: new Date().toISOString(),
    };
    onSaveCustomQaProfile(nextProfile);
    setShowSaveAs(false);
    setNewProfileName('');
    log(`Profil QA/QC enregistré : « ${nextProfile.name} »`, 'success');
  };

  const runAudit = async () => {
    setRan(true);
    if (!isLive) {
      log(`QA/QC [${draft.name}] (Démo) : ${localSummary.totalIssues} anomalie(s) — score ${localSummary.score}/100`, localSummary.totalIssues ? 'warn' : 'success');
      return;
    }
    setBusy(true);
    const res = await callStudioBridge<{
      score?: number;
      issues?: { rule?: string; handle?: string; severity?: string; msg?: string; expected?: string; actual?: string; fix?: string }[];
    }>(
      settings, 'POST', '/api/v1/qa/audit',
      buildQaBridgePayload(draft, { autoFix: false, simulation: true }),
    );
    setBusy(false);
    if (!res.ok) {
      log(`Audit QA/QC AutoCAD : ${res.error}`, 'error');
      return;
    }
    const mapped: QaIssueRow[] = (res.data.issues || []).map(x => {
      const rule = String(x.rule || 'QA');
      return {
        rule,
        handle: String(x.handle || '—'),
        msg: String(x.msg || ''),
        severity: String(x.severity || 'Majeure'),
        expected: x.expected || (rule === 'QA-01' || rule === 'QA-02' ? draft.fallbackLayer : 'Conforme'),
        actual: x.actual || (rule === 'QA-01' ? 'DEFPOINTS' : rule === 'QA-02' ? '0' : 'Non conforme'),
        fix: x.fix || (isQaRuleAutoFixable(rule) ? `Déplacer vers ${draft.fallbackLayer}` : 'Manuel / OVERKILL'),
      };
    });
    setLiveIssues(mapped);
    setLiveScore(Number(res.data.score ?? Math.max(0, 100 - mapped.length * 9)));
    const bizCount = businessIssuesAll.length;
    log(
      `QA/QC AutoCAD réel [${draft.name}] : ${mapped.length} anomalie(s) profil${bizCount ? ` + ${bizCount} anomalie(s) métier` : ''} — score ${res.data.score ?? '—'}/100 (${res.elapsedMs} ms)`,
      mapped.length + bizCount ? 'warn' : 'success',
    );
  };

  const fixAutoCad = async (): Promise<boolean> => {
    if (!isLive) return false;
    if (!simulation) {
      const ok = await dialogService.confirm({
        title: 'Correction automatique QA/QC dans AutoCAD',
        message: `Déplacer automatiquement les entités QA-01 (DEFPOINTS) et QA-02 (calque 0) vers "${draft.fallbackLayer}" dans le DWG actif ?`,
        confirmLabel: 'Corriger dans AutoCAD',
        cancelLabel: 'Annuler',
        tone: 'danger',
      });
      if (!ok) return false;
    }
    setBusy(true);
    const res = await callStudioBridge<{ fixedCount?: number; simulation?: boolean; score?: number }>(
      settings, 'POST', '/api/v1/qa/audit',
      buildQaBridgePayload(draft, { autoFix: true, simulation }),
    );
    setBusy(false);
    if (!res.ok) {
      log(`Correction auto QA/QC AutoCAD : ${res.error}`, 'error');
      return false;
    }
    if (res.data.simulation) {
      log('Dry-run C# (tr.Abort) : activez « ÉCRITURE DWG » pour commiter la correction QA-01/QA-02.', 'warn');
      return false;
    }
    log(`Correction AutoCAD commitée : ${res.data.fixedCount ?? 0} entité(s) corrigée(s)`, 'success');
    await onRefreshLiveDwg();
    await runAudit();
    return true;
  };

  const applyRepair = async (issue: QaIssueRow): Promise<boolean> => {
    const meta = { source: isLive ? 'live' as const : 'demo' as const, documentName: docName };
    if (isLive) {
      if (!isGuidedRepairSupported(issue, draft) || !isQaRuleAutoFixable(issue.rule)) {
        const record = buildManualRepairRecord(
          issue as QaIssue,
          entities,
          meta,
          'Correction directe dans AutoCAD non automatisée pour cette règle',
        );
        recordRepair(record);
        log(`Réparation manuelle requise pour ${issue.rule} #${issue.handle} : ${issue.fix}`, 'warn');
        return false;
      }
      if (simulation) {
        log('Dry-run : activez « ÉCRITURE DWG » pour corriger les entités dans AutoCAD.', 'warn');
        return false;
      }
      const committed = await fixAutoCad();
      if (!committed) return false;
      const target = resolveRepairLayer(issue, draft);
      const committedRecord = buildCommittedRepairRecord(issue as QaIssue, draft, entities, {
        ...meta,
        note: `Correction AutoCAD appliquée${target ? ` sur le calque ${target}` : ''}`,
      });
      if (committedRecord) recordRepair(committedRecord);
      return true;
    }
    const res = applyGuidedRepair(entities, issue as QaIssue, draft, meta);
    recordRepair(res.record);
    if (res.changed) {
      setEntities(res.entities);
      setFixed(s => new Set(s).add(issue.handle + issue.rule));
      log(`Réparation guidée ${issue.rule} sur ${issue.handle} : ${res.record.action} (preuve avant/après enregistrée)`, 'success');
    } else if (res.record.status === 'skipped') {
      log(`Aucune modification pour ${issue.rule} #${issue.handle} : ${res.record.note || 'entité déjà conforme'}`, 'info');
    } else if (res.record.status === 'manual') {
      log(`Correction manuelle requise pour ${issue.rule} #${issue.handle} : ${issue.fix}`, 'warn');
    } else {
      log(`Réparation impossible pour ${issue.rule} #${issue.handle} : ${res.record.note || 'entité introuvable'}`, 'error');
    }
    return res.record.status === 'fixed' || res.record.status === 'skipped';
  };

  const advanceGuide = (fromIndex: number) => {
    if (!guideIssues || !guideIssues.length) return;
    setGuideIndex(Math.min(guideIssues.length - 1, fromIndex + 1));
  };

  const startGuidedRepair = (issue?: QaIssueRow) => {
    const list = allIssues.filter(i => i.handle && i.handle !== '—' && !issueFixed(i));
    if (!list.length) {
      log('Aucune anomalie ouverte à traiter dans la réparation guidée.', 'info');
      return;
    }
    const idx = issue ? list.findIndex(i => i.rule === issue.rule && i.handle === issue.handle) : 0;
    setGuideIssues(list);
    setGuideIndex(Math.max(0, idx));
  };

  const guideIssue = guideIssues && guideIssues.length ? guideIssues[guideIndex] : null;

  const handleGuideApply = async () => {
    if (!guideIssue) return;
    const ok = await applyRepair(guideIssue);
    if (ok) advanceGuide(guideIndex);
  };

  const handleGuideManual = () => {
    if (!guideIssue) return;
    const meta = { source: isLive ? 'live' as const : 'demo' as const, documentName: docName };
    const record = buildManualRepairRecord(guideIssue as QaIssue, entities, meta);
    recordRepair(record);
    log(`Anomalie ${guideIssue.rule} #${guideIssue.handle} consignée en correction manuelle`, 'info');
    advanceGuide(guideIndex);
  };

  const handleGuideSkip = () => {
    if (!guideIssue) return;
    const meta = { source: isLive ? 'live' as const : 'demo' as const, documentName: docName };
    const record = buildSkippedRepairRecord(guideIssue as QaIssue, entities, meta);
    recordRepair(record);
    log(`Anomalie ${guideIssue.rule} #${guideIssue.handle} ignorée (trace conservée)`, 'info');
    advanceGuide(guideIndex);
  };

  const addBusinessRule = () => {
    const res = createBusinessRule(nlSentence, businessRules, {
      fallbackLayer: draft.fallbackLayer,
      boundsMaxX: draft.boundsMaxX,
      boundsMaxY: draft.boundsMaxY,
    });
    if (!res.ok || !res.rule) {
      setNlError(res.error || 'Interprétation impossible.');
      return;
    }
    onChangeBusinessRules([...businessRules, res.rule]);
    setNlSentence('');
    setNlError(null);
    log(`Règle métier ${res.rule.code} ajoutée : ${describeBusinessRule(res.rule)}`, 'success');
  };

  const toggleBusinessRule = (id: string) => {
    onChangeBusinessRules(businessRules.map(rule => (
      rule.id === id ? { ...rule, enabled: !rule.enabled, updatedAt: new Date().toISOString() } : rule
    )));
  };

  const changeBusinessRuleSeverity = (id: string, severity: BusinessRule['severity']) => {
    onChangeBusinessRules(businessRules.map(rule => (
      rule.id === id ? { ...rule, severity, updatedAt: new Date().toISOString() } : rule
    )));
  };

  const deleteBusinessRule = (id: string) => {
    const target = businessRules.find(rule => rule.id === id);
    onChangeBusinessRules(businessRules.filter(rule => rule.id !== id));
    if (target) log(`Règle métier ${target.code} supprimée`, 'info');
  };

  const exportCsv = () => {
    downloadStudioFile(
      'rapport_qa_qc.csv',
      toCsv(allIssues.map(i => {
        const record = latestRecordFor(i.rule, i.handle);
        return {
          Profil: draft.name,
          Règle: i.rule,
          'Nom règle': i.ruleName || (i.source === 'business' ? 'Règle métier' : 'Profil QA'),
          Source: i.source === 'business' ? 'Règle métier' : 'Profil QA',
          Handle: i.handle,
          Sévérité: i.severity,
          Description: i.msg,
          Attendu: i.expected,
          'Réel': i.actual,
          Correction: i.fix,
          'Statut réparation': repairStatusLabel(record?.status),
          'Preuve avant': record?.before ? formatEntityProof(record.before) : '',
          'Preuve après': record?.after ? formatEntityProof(record.after) : '',
        };
      })),
      'text/csv;charset=utf-8',
    );
    log('Rapport QA/QC exporté en CSV (avec preuves de réparation)', 'success');
  };

  const exportMarkdown = () => {
    downloadStudioFile('RAPPORT_QA_QC.md', narrativeReport.markdown, 'text/markdown;charset=utf-8');
    log('Rapport narratif QA/QC exporté en Markdown', 'success');
  };

  const exportXlsx = async () => {
    setExportingXlsx(true);
    try {
      const sheets = buildQaEnrichedSheets({
        documentName: docName,
        source: isLive ? 'live' : 'demo',
        profileName: draft.name,
        score,
        issues: allIssues as QaIssue[],
        repairRecords,
        businessRules,
        entities,
      }, narrativeReport);
      const res = await downloadXlsxFromBackend(settings, sheets, 'rapport_qa_qc_enrichi.xlsx');
      if (res.ok) {
        log(`Rapport QA/QC Excel enrichi généré via OpenPyXL (${sheets.length} feuilles, ${res.rows ?? allIssues.length} lignes)`, 'success');
      } else {
        log(`Export XLSX QA/QC : ${res.error || 'backend Flask indisponible'}`, 'error');
      }
    } finally {
      setExportingXlsx(false);
    }
  };

  return (
    <StudioShell
      icon={ShieldCheck}
      title="QA/QC Studio — Profils & Règles configurables"
      sub={isLive ? 'Contrôle et correction atomique réels dans AutoCAD (POST /api/v1/qa/audit)' : 'Contrôle local sur maquette avec profils personnalisables'}
      right={
        <>
          <ModeBadges
            settings={settings}
            connected={connected}
            simulation={simulation}
            onToggleSimulation={onToggleSimulation}
            showWriteToggle
            syncing={busy}
            onSyncLiveDwg={async () => { setBusy(true); await onRefreshLiveDwg(); setBusy(false); }}
          />
          <div className="flex items-center gap-2 text-xs tabular-nums">
            <span className="text-slate-500">Conformité</span>
            <span className={`text-lg font-black font-mono ${score >= 80 ? 'text-emerald-300' : score >= 55 ? 'text-amber-300' : 'text-rose-300'}`}>{score}/100</span>
          </div>
          {isLive && (
            <button className={btnGhost} disabled={busy} onClick={() => void fixAutoCad()}>
              <ShieldCheck size={13} /> Corriger QA-01/02
            </button>
          )}
          <button
            className={btnGhost}
            disabled={busy || allIssues.length === 0}
            onClick={() => startGuidedRepair()}
            title="Corriger les anomalies une par une avec preuve avant/après"
          >
            <Wrench size={13} /> Réparation guidée
          </button>
          <button className={btnPrimary} disabled={busy} onClick={() => void runAudit()}>
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />} Lancer les contrôles
          </button>
        </>
      }
    >
      {/* Barre de profil QA/QC */}
      <div className="rounded-lg border border-slate-800 bg-[#0d1526] p-3 mb-3 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-300">Profil QA/QC :</span>
          <select
            className={inpCls + ' !w-auto min-w-[220px] text-xs font-semibold'}
            value={activeProfile.id}
            onChange={e => { onSelectQaProfile(e.target.value); setLiveIssues(null); setLiveScore(null); }}
          >
            {qaProfiles.map(p => (
              <option key={p.id} value={p.id}>{p.name}{p.builtin ? ' (intégré)' : ' (perso)'}</option>
            ))}
          </select>
          {!draft.builtin && (
            <button className={btnGhost + ' !py-1 !px-2 text-[11px]'} onClick={() => saveProfileChanges(false)}>
              <Save size={12} /> Mettre à jour
            </button>
          )}
          <button
            className={btnGhost + ' !py-1 !px-2 text-[11px]'}
            onClick={() => { setNewProfileName(`${draft.name} (copie)`); setShowSaveAs(v => !v); }}
          >
            <Plus size={12} /> Enregistrer sous…
          </button>
          {!draft.builtin && (
            <button
              className={btnGhost + ' !py-1 !px-2 text-[11px] text-rose-300 hover:!border-rose-500/40'}
              onClick={() => { onDeleteCustomQaProfile(draft.id); log(`Profil supprimé : ${draft.name}`, 'info'); }}
            >
              <Trash2 size={12} /> Supprimer
            </button>
          )}
          <div className="ml-auto flex items-center gap-1.5 flex-wrap">
            <button className={btnGhost + ' !py-1 !px-2 text-[11px]'} onClick={exportCsv}>
              <Download size={12} /> CSV
            </button>
            <button
              className={`${btnGhost} !py-1 !px-2 text-[11px] ${showNarrative ? '!border-violet-500/40 !text-violet-200' : ''}`}
              onClick={() => setShowNarrative(v => !v)}
              title="Afficher ou masquer le rapport narratif automatique"
            >
              <FileText size={12} /> {showNarrative ? 'Masquer le récit' : 'Aperçu récit'}
            </button>
            <button className={btnGhost + ' !py-1 !px-2 text-[11px]'} onClick={exportMarkdown} title="Télécharger le rapport narratif Markdown complet">
              <Download size={12} /> Rapport MD
            </button>
            <button className={btnGhost + ' !py-1 !px-2 text-[11px] text-emerald-300'} disabled={exportingXlsx} onClick={() => void exportXlsx()} title="Télécharger le classeur Excel enrichi (6 feuilles)">
              {exportingXlsx ? <Loader2 size={12} className="animate-spin" /> : <FileSpreadsheet size={12} />} Excel enrichi
            </button>
          </div>
        </div>

        {showSaveAs && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/80">
            <input
              className={inpCls + ' !py-1 text-xs max-w-xs'}
              value={newProfileName}
              onChange={e => setNewProfileName(e.target.value)}
              placeholder="Nom du nouveau profil QA/QC…"
            />
            <button className={btnPrimary + ' !py-1 text-xs'} onClick={() => saveProfileChanges(true)}>
              <Check size={12} /> Valider le profil
            </button>
            <button className={btnGhost + ' !py-1 text-xs'} onClick={() => setShowSaveAs(false)}>Annuler</button>
          </div>
        )}

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-2 border-t border-slate-800/80 text-xs">
          {([
            ['checkDefpoints', 'QA-01 · DEFPOINTS interdit'],
            ['checkLayer0', 'QA-02 · Polylignes sur calque 0'],
            ['checkEmptyText', 'QA-03 · Textes vides'],
            ['checkZeroLength', 'QA-04 · Lignes longueur nulle'],
            ['checkMissingMark', 'QA-05 · Attribut MARK manquant'],
            ['checkOutOfBounds', 'QA-06 · Entités hors limites'],
            ['checkTextHeight', 'QA-07 · Hauteur texte minimum'],
            ['checkOpenPolylines', 'QA-08 · Polylignes ouvertes'],
            ['checkDuplicates', 'CL-01 · Doublons géométriques'],
          ] as [keyof QaProfile['rules'], string][]).map(([key, label]) => (
            <label key={key} className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.rules[key]}
                onChange={e => setDraft(d => ({ ...d, rules: { ...d.rules, [key]: e.target.checked } }))}
                className="accent-cyan-400"
              />
              <span className="truncate">{label}</span>
            </label>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-800/80 text-xs">
          <label className="inline-flex items-center gap-1.5 text-slate-400">
            <span>Calque repli :</span>
            <select
              className="bg-[#08101e] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200"
              value={draft.fallbackLayer}
              onChange={e => setDraft(d => ({ ...d, fallbackLayer: e.target.value }))}
            >
              {layers.map(l => <option key={l.name} value={l.name}>{l.name}</option>)}
            </select>
          </label>
          <label className="inline-flex items-center gap-1.5 text-slate-400">
            <span>H. texte min (mm) :</span>
            <input
              type="number"
              min={0}
              step={1}
              className="bg-[#08101e] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 font-mono w-20 tabular-nums"
              value={draft.minTextHeight}
              onChange={e => setDraft(d => ({ ...d, minTextHeight: Math.max(0, Number(e.target.value) || 0) }))}
            />
          </label>
          <label className="inline-flex items-center gap-1.5 text-slate-400">
            <span>Tolérance OVERKILL :</span>
            <input
              type="number"
              min={0.0001}
              step={0.005}
              className="bg-[#08101e] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 font-mono w-24 tabular-nums"
              value={draft.tolerance}
              onChange={e => setDraft(d => ({ ...d, tolerance: Math.max(0.0001, Number(e.target.value) || 0.01) }))}
            />
          </label>
          <div className="ml-auto flex items-center gap-1 p-0.5 rounded-lg bg-[#08101e] border border-slate-800">
            {(['all', 'Critique', 'Majeure', 'Mineure'] as const).map(sev => (
              <button
                key={sev}
                onClick={() => setSeverityFilter(sev)}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors ${severityFilter === sev ? 'bg-slate-800 text-slate-100' : 'text-slate-500 hover:text-slate-300'}`}
              >
                {sev === 'all' ? `Toutes (${allIssues.length})` : sev}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Règles métier locales en langage naturel */}
      <div className="rounded-lg border border-violet-500/20 bg-[#0d1526] p-3 mb-3 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Sparkles size={14} className="text-violet-300" />
          <span className="text-xs font-bold text-slate-200">Règles métier locales en langage naturel</span>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
            {activeBusinessCount}/{businessRules.length} active(s)
          </span>
          {remainingBusiness.length > 0 && (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-200 border border-violet-500/30 font-mono">
              {remainingBusiness.length} anomalie(s) métier
            </span>
          )}
          <span className="text-[10px] text-slate-500 ml-auto hidden md:inline">100 % local · persistées · incluses dans le projet et les rapports</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            className={inpCls + ' !py-1.5 text-xs flex-1 min-w-[260px]'}
            value={nlSentence}
            onChange={e => { setNlSentence(e.target.value); setNlError(null); }}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addBusinessRule(); } }}
            placeholder="Ex. Les textes doivent mesurer au moins 20 mm / Aucune entité sur le calque DEFPOINTS…"
          />
          <button
            type="button"
            className={btnPrimary + ' !py-1.5 text-xs'}
            disabled={!nlSentence.trim()}
            onClick={addBusinessRule}
          >
            <Plus size={12} /> Interpréter & ajouter
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
          <span className="text-slate-500">Exemples :</span>
          {[
            'Les textes doivent mesurer au moins 20 mm',
            'Aucune entité sur le calque DEFPOINTS',
            'Les blocs PT- doivent avoir un attribut MARK',
            'Les textes doivent être sur le calque ANNOTATIONS',
          ].map(example => (
            <button
              key={example}
              type="button"
              onClick={() => { setNlSentence(example); setNlError(null); }}
              className="px-1.5 py-0.5 rounded border border-slate-700 bg-[#08101e] text-slate-400 hover:text-slate-200 hover:border-slate-600 transition-colors"
            >
              {example}
            </button>
          ))}
        </div>
        {nlPreview && (
          nlPreview.ok && nlPreview.draft ? (
            <div className="rounded-md border border-violet-500/30 bg-violet-500/10 px-2.5 py-2 text-[11px] text-violet-100 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold">Interprétation :</span>
                <span>{nlPreview.draft.interpretation}</span>
                <span className="ml-auto text-[10px] font-mono text-violet-300">Sévérité {nlPreview.draft.severity}</span>
              </div>
              <div className="text-violet-200/80">Correction guidée : {nlPreview.draft.fix}</div>
            </div>
          ) : (
            <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-200">
              {nlPreview.error}
            </div>
          )
        )}
        {nlError && <div className="text-[11px] text-rose-300">{nlError}</div>}
        {businessRules.length > 0 && (
          <div className="space-y-1.5">
            {businessRules.map(rule => {
              const hits = businessIssuesAll.filter(i => i.rule === rule.code).length;
              return (
                <div key={rule.id} className="flex flex-wrap items-center gap-2 rounded-md border border-slate-800 bg-[#08101e] px-2.5 py-1.5 text-[11px]">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                    <input type="checkbox" checked={rule.enabled} onChange={() => toggleBusinessRule(rule.id)} className="accent-violet-400" />
                    <span className="font-mono font-bold text-violet-300">{rule.code}</span>
                  </label>
                  <span className="text-slate-200 min-w-[180px] flex-1 truncate" title={rule.sentence}>{rule.sentence}</span>
                  <span className="text-slate-500 hidden lg:inline truncate max-w-[280px]" title={describeBusinessRule(rule)}>{describeBusinessRule(rule)}</span>
                  <select
                    className="bg-[#0d1526] border border-slate-700 rounded px-1.5 py-0.5 text-[10.5px] text-slate-300"
                    value={rule.severity}
                    onChange={e => changeBusinessRuleSeverity(rule.id, e.target.value as BusinessRule['severity'])}
                    title="Sévérité de la règle"
                  >
                    {(['Critique', 'Majeure', 'Mineure', 'Info'] as const).map(sev => <option key={sev} value={sev}>{sev}</option>)}
                  </select>
                  <span className={`font-mono text-[10px] ${hits ? 'text-amber-300' : 'text-emerald-300'}`}>{hits} anomalie(s)</span>
                  <button
                    type="button"
                    className="p-1 rounded text-rose-300 hover:bg-rose-500/15"
                    onClick={() => deleteBusinessRule(rule.id)}
                    title="Supprimer la règle métier"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {guideIssue && guideIssues && (() => {
        const current = guideIssue;
        const record = latestRecordFor(current.rule, current.handle);
        const entity = entities.find(e => e.handle === current.handle);
        const beforeProof = record?.before ?? (entity ? captureEntityProof(entity) : null);
        const afterProof = record?.after ?? null;
        const targetLayer = resolveRepairLayer(current, draft);
        const fixedDone = record?.status === 'fixed';
        const canApply = canFix(current) && !fixedDone;
        const atLast = guideIndex >= guideIssues.length - 1;
        return (
          <div className="rounded-lg border border-cyan-500/35 bg-cyan-500/[0.06] p-3 mb-3 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <Wrench size={14} className="text-cyan-300" />
              <span className="text-xs font-bold text-slate-100">Réparation QA guidée — pas-à-pas avec preuve</span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-800 text-cyan-200 border border-slate-700">
                Étape {guideIndex + 1} / {guideIssues.length}
              </span>
              <span className="text-[10px] text-slate-500">Source : {isLive ? 'DWG réel' : 'Démo locale'} · {docName}</span>
              <button
                type="button"
                className="ml-auto p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
                onClick={() => setGuideIssues(null)}
                title="Fermer la réparation guidée"
              >
                <X size={13} />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="font-mono font-bold text-violet-300">{current.rule}</span>
              {current.ruleName && <span className="text-violet-200">{current.ruleName}</span>}
              <span className={`font-semibold ${sevColor(current.severity)}`}>{current.severity}</span>
              <span className="font-mono text-cyan-300">#{current.handle}</span>
              <span className="text-slate-200">{current.msg}</span>
              {targetLayer && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 font-mono">
                  Cible : calque {targetLayer}
                </span>
              )}
            </div>
            <div className="grid sm:grid-cols-2 gap-2 text-[10.5px]">
              <div className="rounded-md border border-slate-800 bg-[#08101e] px-2.5 py-2">
                <div className="text-slate-500 uppercase tracking-wide font-bold text-[9.5px] mb-1">Avant</div>
                <div className="font-mono text-slate-200 break-words">{formatEntityProof(beforeProof)}</div>
                {record && <div className="text-slate-500 mt-1">{new Date(record.timestamp).toLocaleTimeString('fr-FR', { hour12: false })} · {repairStatusLabel(record.status)}</div>}
              </div>
              <div className="rounded-md border border-slate-800 bg-[#08101e] px-2.5 py-2">
                <div className="text-slate-500 uppercase tracking-wide font-bold text-[9.5px] mb-1">Après</div>
                <div className={`font-mono break-words ${fixedDone ? 'text-emerald-300' : 'text-slate-500'}`}>
                  {afterProof ? formatEntityProof(afterProof) : 'En attente de correction'}
                </div>
                {record && <div className="text-slate-500 mt-1">{record.action}{record.note ? ` · ${record.note}` : ''}</div>}
              </div>
            </div>
            <div className="rounded-md border border-slate-800 bg-[#0d1526] px-2.5 py-1.5 text-[10.5px] text-slate-400">
              <span className="text-slate-500">Attendu :</span> {current.expected} · <span className="text-slate-500">Réel :</span> {current.actual} · <span className="text-slate-500">Correction :</span> {current.fix}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                className={btnGhost + ' !py-1 !px-2 text-[11px]'}
                disabled={guideIndex <= 0}
                onClick={() => setGuideIndex(i => Math.max(0, i - 1))}
              >
                <ChevronLeft size={12} /> Précédent
              </button>
              {canApply ? (
                <button
                  type="button"
                  className={btnPrimary + ' !py-1 !px-2.5 text-[11px]'}
                  disabled={busy || (isLive && simulation)}
                  onClick={() => void handleGuideApply()}
                  title={isLive && simulation ? 'Activez ÉCRITURE DWG pour appliquer dans AutoCAD' : undefined}
                >
                  <Wrench size={12} /> {isLive ? 'Corriger dans AutoCAD' : `Appliquer : ${current.fix}`}
                </button>
              ) : fixedDone ? (
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] font-bold">
                  <CheckCircle2 size={12} /> Correction appliquée avec preuve
                </span>
              ) : (
                <button
                  type="button"
                  className={btnGhost + ' !py-1 !px-2 text-[11px] text-amber-200'}
                  onClick={handleGuideManual}
                >
                  Prendre acte (manuel)
                </button>
              )}
              <button
                type="button"
                className={btnGhost + ' !py-1 !px-2 text-[11px]'}
                disabled={fixedDone}
                onClick={handleGuideSkip}
              >
                Ignorer
              </button>
              <button
                type="button"
                className={btnGhost + ' !py-1 !px-2 text-[11px] ml-auto'}
                disabled={atLast}
                onClick={() => advanceGuide(guideIndex)}
              >
                Suivant <ChevronRight size={12} />
              </button>
            </div>
            {isLive && simulation && canApply && (
              <div className="text-[10.5px] text-amber-300">Dry-run actif : activez « ÉCRITURE DWG » pour corriger réellement les entités dans AutoCAD.</div>
            )}
          </div>
        );
      })()}

      <div className="rounded-lg border border-slate-800 overflow-hidden">
        <table className="w-full text-xs">
          <thead className="bg-slate-800/70 text-slate-400">
            <tr>{['Règle', 'Handle', 'Description', 'Sévérité', 'Attendu', 'Réel', 'Correction suggérée', ''].map(h => <th key={h} className="text-left px-3 py-2 font-semibold">{h}</th>)}</tr>
          </thead>
          <tbody>
            {(ran ? visibleIssues : visibleIssues.slice(0, 6)).map((i, ix) => {
              const key = i.handle + i.rule;
              const rowRecord = latestRecordFor(i.rule, i.handle);
              const isFixed = fixed.has(key) || rowRecord?.status === 'fixed';
              return (
                <tr key={ix} className={`border-t border-slate-800/60 ${isFixed ? 'opacity-50' : ''}`}>
                  <td className="px-3 py-2 align-top">
                    <div className="font-mono text-rose-300">{i.rule}</div>
                    {i.source === 'business' && (
                      <div className="text-[9.5px] text-violet-300 truncate max-w-[170px]" title={i.ruleName}>{i.ruleName || 'Règle métier'}</div>
                    )}
                  </td>
                  <td className="px-3 py-2 font-mono text-cyan-300 cursor-pointer hover:underline align-top" onClick={() => i.handle !== '—' && onHighlightHandles([i.handle], `Entité ${i.handle} localisée`)}>{i.handle}</td>
                  <td className="px-3 py-2 text-slate-200 align-top">{i.msg}</td>
                  <td className={`px-3 py-2 font-semibold align-top ${sevColor(i.severity)}`}>{i.severity}</td>
                  <td className="px-3 py-2 text-slate-400 align-top">{i.expected}</td>
                  <td className="px-3 py-2 font-mono text-amber-200 tabular-nums align-top">{i.actual}</td>
                  <td className="px-3 py-2 text-slate-400 align-top">{i.fix}</td>
                  <td className="px-3 py-2 align-top">
                    <div className="flex items-center gap-1 flex-wrap">
                      {isFixed ? (
                        <span className="text-emerald-300 text-[11px] font-bold">CORRIGÉ</span>
                      ) : (
                        <>
                          {canFix(i) && !isLive && (
                            <button
                              type="button"
                              className="text-[11px] font-bold px-2 py-1 rounded bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/35"
                              onClick={() => void applyRepair(i)}
                              title="Correction guidée avec preuve avant/après"
                            >
                              Corriger
                            </button>
                          )}
                          {i.handle && i.handle !== '—' && (
                            <button
                              type="button"
                              className="text-[11px] font-bold px-2 py-1 rounded bg-cyan-500/15 text-cyan-200 border border-cyan-500/30 hover:bg-cyan-500/25"
                              onClick={() => startGuidedRepair(i)}
                              title="Ouvrir la réparation guidée pas-à-pas avec preuve"
                            >
                              <span className="inline-flex items-center gap-1"><Wrench size={11} /> Guider</span>
                            </button>
                          )}
                          {!canFix(i) && <span className="text-[10px] text-slate-500">manuel</span>}
                          {isLive && canFix(i) && <span className="text-[10px] text-slate-500">auto</span>}
                        </>
                      )}
                      {rowRecord?.timestamp && (
                        <span className="text-[9.5px] text-slate-500 font-mono">{new Date(rowRecord.timestamp).toLocaleTimeString('fr-FR', { hour12: false })}</span>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {!visibleIssues.length && <tr><td colSpan={8} className="px-3 py-8 text-center text-emerald-300">✓ Aucune anomalie — dessin conforme au profil « {draft.name} ».</td></tr>}
          </tbody>
        </table>
      </div>
      {!ran && visibleIssues.length > 0 && <p className="mt-3 text-xs text-slate-500">Aperçu : {visibleIssues.length} anomalie(s) selon le profil actif. Cliquez « Lancer les contrôles » pour exécuter {isLive ? 'l’audit AutoCAD complet' : 'le rapport complet'}.</p>}

      {showNarrative && (
        <div className="mt-3 rounded-lg border border-violet-500/30 bg-[#0d1526] p-3 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <FileText size={14} className="text-violet-300" />
            <span className="text-xs font-bold text-slate-100">Rapport narratif automatique</span>
            <span className={`text-[10px] px-2 py-0.5 rounded-full border font-bold ${narrativeReport.riskLevel === 'conforme' ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30' : narrativeReport.riskLevel === 'faible' || narrativeReport.riskLevel === 'modéré' ? 'bg-amber-500/10 text-amber-300 border-amber-500/30' : 'bg-rose-500/10 text-rose-300 border-rose-500/30'}`}>
              Risque {narrativeReport.riskLabel}
            </span>
            <span className="text-[10px] text-slate-500 font-mono">{narrativeReport.score}/100 · {narrativeReport.counts.total} anomalie(s) restante(s) · {narrativeReport.fixedCount} réparation(s)</span>
            <div className="ml-auto flex items-center gap-1.5">
              <button className={btnGhost + ' !py-1 !px-2 text-[11px]'} onClick={exportMarkdown}><Download size={11} /> MD</button>
              <button className={btnGhost + ' !py-1 !px-2 text-[11px] text-emerald-300'} disabled={exportingXlsx} onClick={() => void exportXlsx()}>
                {exportingXlsx ? <Loader2 size={11} className="animate-spin" /> : <FileSpreadsheet size={11} />} Excel enrichi
              </button>
            </div>
          </div>
          <p className="text-[11.5px] text-slate-300 leading-relaxed">{narrativeReport.executiveSummary}</p>
          <div className="grid md:grid-cols-2 gap-2 text-[10.5px]">
            <div className="rounded-md border border-slate-800 bg-[#08101e] p-2">
              <div className="text-[9.5px] uppercase tracking-wide font-bold text-slate-500 mb-1">Constats clés</div>
              <ul className="space-y-1 text-slate-300">
                {narrativeReport.keyFindings.slice(0, 5).map((finding, idx) => <li key={idx} className="leading-snug">• {finding}</li>)}
              </ul>
            </div>
            <div className="rounded-md border border-slate-800 bg-[#08101e] p-2">
              <div className="text-[9.5px] uppercase tracking-wide font-bold text-slate-500 mb-1">Recommandations</div>
              <ul className="space-y-1 text-slate-300">
                {narrativeReport.recommendations.slice(0, 5).map((rec, idx) => (
                  <li key={idx} className="leading-snug"><span className="font-mono font-bold text-violet-300">{rec.priority}</span> · {rec.title}</li>
                ))}
              </ul>
            </div>
          </div>
          <div className="text-[10.5px] text-slate-400 border-t border-slate-800/80 pt-2"><span className="text-slate-500">Conclusion :</span> {narrativeReport.conclusion}</div>
        </div>
      )}

      {repairRecords.length > 0 && (
        <div className="mt-3 rounded-lg border border-slate-800 bg-[#0d1526] p-3">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <History size={14} className="text-emerald-300" />
            <span className="text-xs font-bold text-slate-100">Journal de preuves — réparation guidée</span>
            <span className="text-[10px] font-mono text-slate-400">
              {repairSummary.fixed} corrigée(s) · {repairSummary.manual} manuelle(s) · {repairSummary.skipped} ignorée(s) · {repairSummary.failed} échec(s)
            </span>
            <button
              type="button"
              className={btnGhost + ' !py-1 !px-2 text-[10.5px] ml-auto text-rose-300'}
              onClick={() => { setRepairRecords([]); log('Journal de preuves QA/QC effacé', 'info'); }}
            >
              <Trash2 size={11} /> Effacer le journal
            </button>
          </div>
          <div className="overflow-x-auto max-h-56 overflow-y-auto rounded-md border border-slate-800">
            <table className="w-full text-[10.5px]">
              <thead className="bg-slate-800/70 text-slate-400 sticky top-0">
                <tr>{['Heure', 'Règle', 'Handle', 'Statut', 'Action', 'Preuve avant', 'Preuve après', 'Note'].map(h => <th key={h} className="text-left px-2 py-1.5 font-semibold">{h}</th>)}</tr>
              </thead>
              <tbody>
                {repairRecords.slice().reverse().map(record => (
                  <tr key={record.id} className="border-t border-slate-800/60 align-top">
                    <td className="px-2 py-1.5 font-mono text-slate-500 whitespace-nowrap">{new Date(record.timestamp).toLocaleTimeString('fr-FR', { hour12: false })}</td>
                    <td className="px-2 py-1.5 font-mono text-violet-300">{record.rule}</td>
                    <td className="px-2 py-1.5 font-mono text-cyan-300">{record.handle}</td>
                    <td className={`px-2 py-1.5 font-bold font-mono ${repairStatusCls(record.status)}`}>{repairStatusLabel(record.status)}</td>
                    <td className="px-2 py-1.5 text-slate-300">{record.action}</td>
                    <td className="px-2 py-1.5 font-mono text-slate-400">{formatEntityProof(record.before)}</td>
                    <td className="px-2 py-1.5 font-mono text-emerald-300/90">{formatEntityProof(record.after)}</td>
                    <td className="px-2 py-1.5 text-slate-500 max-w-[220px]">{record.note || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </StudioShell>
  );
}

/* ==================== 8. BATCH STUDIO ==================== */
export function BatchStudio({
  workflowName,
  nodes,
  edges,
  qaProfiles,
  businessRules,
  batchConfig,
  setBatchConfig,
  settings,
  connected,
  simulation,
  onToggleSimulation,
  log,
}: {
  workflowName: string;
  nodes: WNode[];
  edges: WEdge[];
  qaProfiles: QaProfile[];
  businessRules: BusinessRule[];
  batchConfig: BatchJobConfig;
  setBatchConfig: React.Dispatch<React.SetStateAction<BatchJobConfig>>;
  settings: BridgeSettings;
  connected: boolean;
  simulation: boolean;
  onToggleSimulation: () => void;
  log: (m: string, k?: StudioLogKind) => void;
}) {
  const isLive = settings.runMode === 'live';
  const [results, setResults] = useState<BatchResultRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [expandedFile, setExpandedFile] = useState<string | null>(null);
  const [exportingXlsx, setExportingXlsx] = useState(false);
  const [selectedDemoNames, setSelectedDemoNames] = useState<Set<string>>(
    () => new Set(DEMO_BATCH_FILES.map(f => f.name)),
  );

  const selectedQaProfile = useMemo(
    () => qaProfiles.find(p => p.id === batchConfig.qaProfileId) || qaProfiles[0],
    [qaProfiles, batchConfig.qaProfileId],
  );
  const compiledWorkflow = useMemo(
    () => compileWorkflowToBatchSpec(nodes, edges, workflowName),
    [nodes, edges, workflowName],
  );
  const activeBusinessRuleCount = businessRules.filter(rule => rule.enabled).length;
  const batchNarrative = useMemo(() => buildBatchNarrative(results, {
    folder: batchConfig.folder,
    profileName: selectedQaProfile.name,
    workflowName,
  }), [results, batchConfig.folder, selectedQaProfile.name, workflowName]);

  const runLiveBatch = async () => {
    if (!batchConfig.folder.trim()) return;
    if (!simulation && batchConfig.saveInPlace && !batchConfig.outputFolder.trim() && (batchConfig.autoFix || compiledWorkflow.isMutating)) {
      const ok = await dialogService.confirm({
        title: 'Écriture directe sur les fichiers DWG sources ?',
        message: `Attention : sans dossier de sortie distinct, SideDatabase écrasera directement les DWG dans « ${batchConfig.folder} ».`,
        detail: 'Conseil : indiquez plutôt un dossier de sortie pour préserver les originaux.',
        confirmLabel: 'Écrire dans les DWG sources',
        cancelLabel: 'Annuler',
        tone: 'danger',
      });
      if (!ok) return;
    }

    setBusy(true);
    setDone(false);
    const payload = buildBatchProcessPayload(batchConfig, selectedQaProfile, compiledWorkflow, simulation);
    const res = await callStudioBridge<{ folder?: string; count?: number; rows?: BatchResultRow[] }>(
      settings, 'POST', '/api/v1/batch/process', payload, 60000,
    );
    setBusy(false);
    if (!res.ok) {
      log(`Batch AutoCAD SideDatabase : ${res.error}`, 'error');
      return;
    }
    const rows = res.data.rows || [];
    setResults(rows);
    setDone(true);
    const totalAnom = rows.reduce((s, r) => s + Number(r.Anomalies ?? 0), 0);
    const totalFixed = rows.reduce((s, r) => s + Number(r.Corrigées ?? 0) + Number(r.Modifiées ?? 0), 0);
    log(`Batch SideDatabase (${res.data.folder || batchConfig.folder}) : ${rows.length} DWG · ${totalAnom} anomalie(s) · ${totalFixed} action(s) (${res.elapsedMs} ms)`, 'success');
  };

  const runDemoBatch = async () => {
    const chosen = DEMO_BATCH_FILES.filter(f => selectedDemoNames.has(f.name));
    if (!chosen.length) {
      log('Sélectionnez au moins un fichier DWG maquette.', 'warn');
      return;
    }
    setBusy(true);
    setDone(false);
    setResults([]);
    log(`Batch Multi-DWG (Démo locale · ${batchConfig.mode}) sur ${chosen.length} DWG avec profil « ${selectedQaProfile.name} »…`, 'node');
    const out: BatchResultRow[] = [];
    for (const f of chosen) {
      await sleep(220);
      out.push(evaluateDemoBatchFile(f, batchConfig, selectedQaProfile, compiledWorkflow, simulation, businessRules));
      setResults([...out]);
    }
    setBusy(false);
    setDone(true);
    const avgScore = out.length ? Math.round(out.reduce((s, r) => s + Number(r.Score ?? 100), 0) / out.length) : 100;
    log(`Batch Démo terminé : ${out.length} DWG · score moyen ${avgScore}/100`, 'success');
  };

  const exportCsvReport = () => {
    downloadStudioFile(
      'rapport_batch_multi_dwg.csv',
      toCsv(results.map(r => ({
        Fichier: r.Fichier,
        Statut: r.Statut,
        Entités: r.Entités,
        ScoreQA: r.Score ?? 100,
        Anomalies: r.Anomalies ?? 0,
        Corrigées: r.Corrigées ?? 0,
        Modifiées: r.Modifiées ?? 0,
        Workflow: r.RésuméWorkflow || '—',
        Version: r.Version || '—',
        Sauvegardé: r.Sauvegardé || '—',
      }))),
      'text/csv;charset=utf-8',
    );
    log('Rapport batch exporté en CSV', 'success');
  };

  const exportMarkdownReport = () => {
    downloadStudioFile('rapport_batch_narratif.md', batchNarrative.markdown, 'text/markdown;charset=utf-8');
    log('Rapport narratif batch Markdown téléchargé', 'success');
  };

  const exportXlsxReport = async () => {
    setExportingXlsx(true);
    const sheets = buildBatchExportSheets(results, {
      folder: batchConfig.folder,
      profileName: selectedQaProfile.name,
      workflowName,
      businessRules,
    });
    const res = await downloadXlsxFromBackend(settings, sheets, 'rapport_batch_multi_dwg.xlsx');
    setExportingXlsx(false);
    if (res.ok) {
      log(`Classeur Excel enrichi multi-DWG généré via OpenPyXL (${sheets.length} feuilles · ${res.rows || results.length} lignes)`, 'success');
    } else {
      log(`Export XLSX batch : ${res.error || 'backend Flask indisponible'}`, 'error');
    }
  };

  const avgScore = results.length
    ? Math.round(results.reduce((s, r) => s + Number(r.Score ?? 100), 0) / results.length)
    : null;
  const totalAnomalies = results.reduce((s, r) => s + Number(r.Anomalies ?? 0), 0);
  const totalActions = results.reduce((s, r) => s + Number(r.Corrigées ?? 0) + Number(r.Modifiées ?? 0), 0);

  return (
    <StudioShell
      icon={FolderOpen}
      title={isLive ? 'Batch Multi-DWG Studio — AutoCAD SideDatabase' : 'Batch Multi-DWG Studio — Simulation Workflow & QA'}
      sub={isLive ? 'Exécute le workflow du canvas + audit/correction QA/QC sur tout un dossier Windows via Database.ReadDwgFile' : 'Exécution déterministe sur maquette multi-DWG avec workflow compilé & profil QA/QC'}
      right={
        <>
          <ModeBadges settings={settings} connected={connected} simulation={simulation} onToggleSimulation={onToggleSimulation} showWriteToggle />
          <button className={btnPrimary} disabled={busy} onClick={() => void (isLive ? runLiveBatch() : runDemoBatch())}>
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
            {isLive ? 'Exécuter le batch DWG' : 'Lancer la simulation multi-DWG'}
          </button>
        </>
      }
    >
      {/* Panneau de configuration Batch & Workflow compilé */}
      <div className="grid lg:grid-cols-[1.2fr_0.8fr] gap-3 mb-4">
        <div className="rounded-lg border border-slate-800 bg-[#0d1526] p-3.5 space-y-3">
          <div className="grid sm:grid-cols-[1fr_110px] gap-2.5">
            <div>
              <span className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">Dossier source contenant des *.dwg</span>
              <input
                className={inpCls + ' mt-1 font-mono text-xs'}
                value={batchConfig.folder}
                onChange={e => setBatchConfig(c => ({ ...c, folder: e.target.value }))}
                placeholder="C:\Plans\R+2"
              />
            </div>
            <div>
              <span className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">Limite (1–50)</span>
              <input
                type="number"
                min={1}
                max={50}
                className={inpCls + ' mt-1 font-mono text-xs tabular-nums'}
                value={batchConfig.limit}
                onChange={e => setBatchConfig(c => ({ ...c, limit: Math.max(1, Math.min(50, Number(e.target.value) || 25)) }))}
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-2.5">
            <div>
              <span className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">Pipeline appliqué à chaque DWG</span>
              <select
                className={inpCls + ' mt-1 text-xs'}
                value={batchConfig.mode}
                onChange={e => setBatchConfig(c => ({ ...c, mode: e.target.value as BatchOperationMode }))}
              >
                <option value="workflow_and_qa">Workflow actif + Audit QA/QC</option>
                <option value="qa_only">Audit QA/QC Multi-DWG uniquement</option>
                <option value="workflow_only">Workflow actif uniquement</option>
              </select>
            </div>
            <div>
              <span className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">Profil QA/QC appliqué</span>
              <select
                className={inpCls + ' mt-1 text-xs'}
                value={selectedQaProfile.id}
                onChange={e => setBatchConfig(c => ({ ...c, qaProfileId: e.target.value }))}
                disabled={batchConfig.mode === 'workflow_only'}
              >
                {qaProfiles.map(p => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-[1fr_auto] gap-2.5 items-end pt-1 border-t border-slate-800/80">
            <div>
              <span className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">
                Dossier de sortie DWG (optionnel — recommandé pour sauvegarder sans écraser)
              </span>
              <input
                className={inpCls + ' mt-1 font-mono text-xs'}
                value={batchConfig.outputFolder}
                onChange={e => setBatchConfig(c => ({ ...c, outputFolder: e.target.value }))}
                placeholder="ex. C:\Plans\R+2\Corriges (vide = lecture / en place)"
              />
            </div>
            <div className="flex flex-col gap-1.5 text-xs pb-1">
              <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={batchConfig.autoFix}
                  onChange={e => setBatchConfig(c => ({ ...c, autoFix: e.target.checked }))}
                  className="accent-cyan-400"
                />
                Corriger QA-01/02 ({selectedQaProfile.fallbackLayer})
              </label>
              {!batchConfig.outputFolder.trim() && (
                <label className="inline-flex items-center gap-1.5 text-amber-300 cursor-pointer text-[11px]">
                  <input
                    type="checkbox"
                    checked={batchConfig.saveInPlace}
                    onChange={e => setBatchConfig(c => ({ ...c, saveInPlace: e.target.checked }))}
                    className="accent-amber-400"
                  />
                  Enregistrer sur les originaux (hors Dry-Run)
                </label>
              )}
            </div>
          </div>
        </div>

        {/* Résumé du Workflow compilé pour SideDatabase */}
        <div className="rounded-lg border border-slate-800 bg-[#0d1526] p-3.5 flex flex-col justify-between space-y-2">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-cyan-200 truncate">Workflow compilé : {compiledWorkflow.workflowName}</span>
              <span className="text-[10.5px] font-mono text-slate-400 tabular-nums shrink-0">{compiledWorkflow.steps.length} étape(s)</span>
            </div>
            <div className="mt-2 space-y-1 max-h-28 overflow-auto">
              {compiledWorkflow.steps.map((st, idx) => (
                <div key={st.id} className="flex items-center gap-2 text-[11px] font-mono text-slate-300 bg-[#08101e] px-2 py-1 rounded border border-slate-800/80">
                  <span className="text-cyan-400 tabular-nums">{idx + 1}.</span>
                  <span className="text-amber-300 shrink-0">{st.op}</span>
                  <span className="truncate text-slate-400">{st.label}</span>
                </div>
              ))}
              {!compiledWorkflow.steps.length && (
                <div className="text-[11px] text-slate-500 py-2">
                  Aucune étape SideDatabase compilée depuis le canvas — seul l’audit QA/QC sera exécuté par DWG.
                </div>
              )}
            </div>
          </div>
          {compiledWorkflow.skippedNodeCodes.length > 0 && (
            <div className="text-[10px] text-slate-500">
              Nœuds ignorés hors SideDatabase : {compiledWorkflow.skippedNodeCodes.join(', ')}
            </div>
          )}
          <div className="text-[10px] text-violet-300/80">
            {activeBusinessRuleCount > 0
              ? `${activeBusinessRuleCount} règle(s) métier locale(s) active(s) — évaluées en Démo, listées dans le rapport et l’Excel enrichi.`
              : 'Aucune règle métier locale active (ajoutez-les dans QA/QC Studio).'}
          </div>
        </div>
      </div>

      {/* Sélection des DWG maquettes en mode Démo */}
      {!isLive && (
        <div className="rounded-lg border border-slate-800 bg-[#0d1526] px-3 py-2 mb-3 flex flex-wrap items-center gap-3 text-xs">
          <span className="text-slate-400 font-semibold">Jeu maquette local :</span>
          {DEMO_BATCH_FILES.map(f => (
            <label key={f.name} className="inline-flex items-center gap-1.5 text-slate-300 font-mono cursor-pointer">
              <input
                type="checkbox"
                checked={selectedDemoNames.has(f.name)}
                onChange={() => setSelectedDemoNames(prev => {
                  const next = new Set(prev);
                  if (next.has(f.name)) next.delete(f.name); else next.add(f.name);
                  return next;
                })}
                className="accent-cyan-400"
              />
              {f.name} <span className="text-slate-500">({f.entities.length})</span>
            </label>
          ))}
        </div>
      )}

      {/* Synthèse & Exports */}
      {results.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3 px-3 py-2 rounded-lg border border-slate-800 bg-[#0d1526] text-xs">
          <div className="flex flex-wrap items-center gap-4 tabular-nums">
            <span className="text-slate-300 font-semibold">{results.length} fichier(s) traité(s)</span>
            <span className="text-slate-500">·</span>
            <span className={`font-mono font-bold ${(avgScore ?? 100) >= 80 ? 'text-emerald-300' : 'text-amber-300'}`}>
              Score moyen : {avgScore}/100
            </span>
            <span className="text-slate-500">·</span>
            <span className="text-amber-200 font-mono">{totalAnomalies} anomalie(s)</span>
            <span className="text-slate-500">·</span>
            <span className="text-cyan-300 font-mono">{totalActions} action(s)</span>
          </div>
          {done && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button className={btnGhost + ' !py-1 !px-2 text-[11px]'} onClick={exportCsvReport}>
                <Download size={12} /> CSV
              </button>
              <button className={btnGhost + ' !py-1 !px-2 text-[11px]'} onClick={() => { downloadStudioFile('rapport_batch_multi_dwg.json', JSON.stringify({ folder: batchConfig.folder, profile: selectedQaProfile.name, rows: results }, null, 2)); log('Rapport JSON batch téléchargé', 'success'); }}>
                <Download size={12} /> JSON
              </button>
              <button className={btnGhost + ' !py-1 !px-2 text-[11px]'} onClick={exportMarkdownReport} title="Télécharger le rapport narratif batch Markdown">
                <FileText size={12} /> Rapport MD
              </button>
              <button className={btnGhost + ' !py-1 !px-2 text-[11px] text-emerald-300'} disabled={exportingXlsx} onClick={() => void exportXlsxReport()} title="Classeur Excel enrichi : synthèse, anomalies, récit, plan d’action, règles métier">
                {exportingXlsx ? <Loader2 size={12} className="animate-spin" /> : <FileSpreadsheet size={12} />} Excel enrichi
              </button>
            </div>
          )}
        </div>
      )}

      {/* Rapport narratif batch automatique */}
      {results.length > 0 && (
        <div className="rounded-lg border border-violet-500/30 bg-[#0d1526] p-3 mb-3 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <FileText size={14} className="text-violet-300" />
            <span className="text-xs font-bold text-slate-100">Rapport narratif automatique du lot</span>
            <span className={`text-[10px] px-2 py-0.5 rounded-full border font-bold ${batchNarrative.riskLevel === 'conforme' ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30' : batchNarrative.riskLevel === 'faible' || batchNarrative.riskLevel === 'modéré' ? 'bg-amber-500/10 text-amber-300 border-amber-500/30' : 'bg-rose-500/10 text-rose-300 border-rose-500/30'}`}>
              Risque {batchNarrative.riskLabel}
            </span>
            <span className="text-[10px] text-slate-500 font-mono">
              {batchNarrative.counts.files} fichier(s) · {batchNarrative.counts.fichiersConformes} conforme(s) · {batchNarrative.counts.anomalies} anomalie(s) · {batchNarrative.counts.corrigees} corrigée(s)
            </span>
            <div className="ml-auto flex items-center gap-1.5">
              <button className={btnGhost + ' !py-1 !px-2 text-[11px]'} onClick={exportMarkdownReport}><Download size={11} /> MD</button>
              <button className={btnGhost + ' !py-1 !px-2 text-[11px] text-emerald-300'} disabled={exportingXlsx} onClick={() => void exportXlsxReport()}>
                {exportingXlsx ? <Loader2 size={11} className="animate-spin" /> : <FileSpreadsheet size={11} />} Excel enrichi
              </button>
            </div>
          </div>
          <p className="text-[11.5px] text-slate-300 leading-relaxed">{batchNarrative.narrative}</p>
          <div className="grid md:grid-cols-2 gap-2 text-[10.5px]">
            <div className="rounded-md border border-slate-800 bg-[#08101e] p-2">
              <div className="text-[9.5px] uppercase tracking-wide font-bold text-slate-500 mb-1">Constats clés</div>
              <ul className="space-y-1 text-slate-300">
                {batchNarrative.findings.slice(0, 6).map((finding, idx) => <li key={idx} className="leading-snug">• {finding}</li>)}
              </ul>
            </div>
            <div className="rounded-md border border-slate-800 bg-[#08101e] p-2">
              <div className="text-[9.5px] uppercase tracking-wide font-bold text-slate-500 mb-1">Plan d’action priorisé</div>
              <ul className="space-y-1 text-slate-300">
                {batchNarrative.recommendations.slice(0, 5).map((rec, idx) => (
                  <li key={idx} className="leading-snug">
                    <span className="font-mono font-bold text-violet-300">{rec.priority}</span> · <span className="text-slate-100">{rec.title}</span>
                    <span className="text-slate-500"> — {rec.detail}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="text-[10.5px] text-slate-400 border-t border-slate-800/80 pt-2"><span className="text-slate-500">Conclusion :</span> {batchNarrative.conclusion}</div>
        </div>
      )}

      {/* Tableau des résultats + drill-down */}
      <div className="rounded-lg border border-slate-800 overflow-hidden">
        <table className="w-full text-xs">
          <thead className="bg-slate-800/70 text-slate-400">
            <tr>
              <th className="text-left px-3 py-2 font-semibold">Fichier DWG</th>
              <th className="text-right px-3 py-2 font-semibold">Entités</th>
              <th className="text-right px-3 py-2 font-semibold">Score QA</th>
              <th className="text-right px-3 py-2 font-semibold">Anomalies</th>
              <th className="text-right px-3 py-2 font-semibold">Actions</th>
              <th className="text-left px-3 py-2 font-semibold">Workflow</th>
              <th className="text-left px-3 py-2 font-semibold">Version</th>
              <th className="text-left px-3 py-2 font-semibold">Statut</th>
            </tr>
          </thead>
          <tbody>
            {results.map((r, i) => {
              const isOpen = expandedFile === r.Fichier;
              const isErr = r.Statut.startsWith('Échec');
              const sc = Number(r.Score ?? 100);
              return (
                <Fragment key={`${r.Fichier}-${i}`}>
                  <tr
                    onClick={() => setExpandedFile(isOpen ? null : r.Fichier)}
                    className="border-t border-slate-800/60 hover:bg-slate-800/35 cursor-pointer"
                  >
                    <td className="px-3 py-2 font-mono text-slate-200 flex items-center gap-2">
                      <File size={13} className="text-cyan-400 shrink-0" />
                      <span className="truncate">{r.Fichier}</span>
                    </td>
                    <td className="px-3 py-2 font-mono text-right tabular-nums">{r.Entités}</td>
                    <td className={`px-3 py-2 font-mono font-bold text-right tabular-nums ${sc >= 80 ? 'text-emerald-300' : sc >= 55 ? 'text-amber-300' : 'text-rose-300'}`}>
                      {r.Score ?? '—'}
                    </td>
                    <td className="px-3 py-2 font-mono text-right tabular-nums text-amber-200">{r.Anomalies ?? 0}</td>
                    <td className="px-3 py-2 font-mono text-right tabular-nums text-cyan-300">{(r.Corrigées ?? 0) + (r.Modifiées ?? 0)}</td>
                    <td className="px-3 py-2 font-mono text-slate-400 truncate max-w-[180px]">{r.RésuméWorkflow || '—'}</td>
                    <td className="px-3 py-2 font-mono text-slate-400">{r.Version || '—'}</td>
                    <td className="px-3 py-2">
                      {isErr ? (
                        <span className="text-rose-300 inline-flex items-center gap-1"><XCircle size={13} />{r.Statut}</span>
                      ) : (
                        <span className="text-emerald-300 inline-flex items-center gap-1"><CheckCircle2 size={13} />{r.Statut}</span>
                      )}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="bg-[#08101e] border-t border-slate-800/80">
                      <td colSpan={8} className="px-4 py-3 text-[11px] space-y-2">
                        <div className="flex flex-wrap gap-4 font-mono text-slate-400">
                          <span>Chemin : {r.Chemin || '—'}</span>
                          <span>Calques : {r.Calques ?? '—'}</span>
                          <span>Blocs : {r.Blocs ?? '—'}</span>
                          <span>Sauvegarde : {r.Sauvegardé || '—'}</span>
                          <span>Durée : {r.DuréeMs ?? '—'} ms</span>
                        </div>
                        {r.Issues && r.Issues.length > 0 ? (
                          <div className="grid sm:grid-cols-2 gap-1.5">
                            {r.Issues.slice(0, 12).map((iss, j) => (
                              <div key={j} className="px-2 py-1 rounded border border-slate-800 bg-[#0d1526] font-mono text-[10.5px] space-y-0.5">
                                <div className="flex items-center gap-2">
                                  <span className="text-rose-300 font-bold">{iss.rule}</span>
                                  {iss.source === 'business' && (
                                    <span className="text-violet-300 text-[9.5px] truncate max-w-[120px]" title={iss.ruleName}>{iss.ruleName || 'Règle métier'}</span>
                                  )}
                                  <span className="text-cyan-300">{iss.handle}</span>
                                  <span className="text-slate-300 truncate flex-1">{iss.msg}</span>
                                  <span className="text-[9.5px] text-slate-500">{iss.severity}</span>
                                </div>
                                {(iss.expected || iss.actual || iss.fix) && (
                                  <div className="flex flex-wrap gap-2 text-[9.5px] text-slate-500">
                                    {iss.expected && <span>Attendu : <span className="text-slate-400">{iss.expected}</span></span>}
                                    {iss.actual && <span>Réel : <span className="text-amber-300/80">{iss.actual}</span></span>}
                                    {iss.fix && <span>Correction : <span className="text-slate-400">{iss.fix}</span></span>}
                                  </div>
                                )}
                              </div>
                            ))}
                            {r.Issues.length > 12 && <div className="text-slate-500">+{r.Issues.length - 12} autre(s) anomalie(s)…</div>}
                          </div>
                        ) : (
                          <div className="text-emerald-300">Aucune anomalie QA/QC détectée dans ce dessin.</div>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {!results.length && (
              <tr>
                <td colSpan={8} className="px-3 py-8 text-center text-slate-500">
                  Configurez le dossier source et le profil QA/QC puis cliquez « {isLive ? 'Exécuter le batch DWG' : 'Lancer la simulation multi-DWG'} ».
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </StudioShell>
  );
}

/* ==================== 9. ARCHITECTURE STUDIO ==================== */
export function ArchStudio({ log }: { log: (m: string, k?: StudioLogKind) => void }) {
  const stack = [
    ['Présentation', 'React 19 · TypeScript strict · Vite · Studios autonomes + graphe de workflow', '#22d3ee'],
    ['Application', 'WorkflowEngine (engine.ts) · Briques AutoCAD (bricks.ts) · DesignSystem · NLP Engine', '#a78bfa'],
    ['Client Bridge', 'bridgeClient.ts · realBridgeVerifier.ts (12 sondes anti-mock) · peInspector.ts', '#34d399'],
    ['Infrastructure Flask', 'bridge_deployer.py · python_runner.py / python_worker.py · document_exporters.py (OpenPyXL)', '#fb923c'],
    ['Plugin C# AutoCAD', 'KJLAutomationStudioBridge (.NET net45 → net10.0) · Loopback 127.0.0.1:5280 · Transactions & SideDatabase', '#f87171'],
  ];
  const modules: [string, number, string][] = [
    ['Moteur de workflow & Briques', 100, `Catalogue de ${NODE_CATALOG.length} nœuds, exécution asynchrone Démo/Live et pipeline atomique`],
    ['Bridge C# AutoCAD (2015–2027)', 100, '25+ endpoints réels (Documents, Sélection, Calques, Blocs, Annotations, QA/QC, Batch, PDF/DXF)'],
    ['Studios autonomes (Mode A)', 100, 'Sélection, Calques, Blocs, Géométrie, QA/QC, Batch, Python & Excel câblés sur le Bridge'],
    ['Worker Python & Export OpenPyXL', 100, 'Sandbox AST + processus isolé, export XLSX multi-feuilles & lecture de cellules'],
    ['Suite de tests & vérifications', 100, 'Tests unitaires Node.js, suite TCP/HTTP C#, vérificateur Python & inspecteur PE32+'],
  ];
  const exportAudit = () => {
    const markdown = [
      '# KJL AutoCAD Automation Studio v3.0.0 — Architecture', '',
      '## Chaîne d’exécution',
      ...stack.map(([title, detail]) => `- **${title}** : ${detail}`), '',
      '## État des modules',
      ...modules.map(([title, progress, detail]) => `- **${title} — ${progress}%** : ${detail}`), '',
    ].join('\n');
    downloadStudioFile('ARCHITECTURE.md', markdown, 'text/markdown;charset=utf-8');
    log('Documentation ARCHITECTURE.md téléchargée', 'success');
  };
  return (
    <StudioShell
      icon={Network}
      title="Architecture technique — KJL Studio v3.0.0"
      sub="Un seul moteur partagé entre le graphe de nœuds (Mode B) et les Studios autonomes (Mode A)"
      right={<button className={btnGhost} onClick={exportAudit}><Download size={13} /> Exporter ARCHITECTURE.md</button>}
    >
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="space-y-2">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-400">Chaîne d’exécution réelle</div>
          {stack.map(([t, d, c], i) => (
            <div key={t}>
              <div className="rounded-lg border p-3 bg-[#0d1526]" style={{ borderColor: c + '55' }}>
                <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full" style={{ background: c }} /><span className="font-bold text-sm" style={{ color: c }}>{t}</span></div>
                <div className="text-[11.5px] text-slate-400 mt-1 leading-relaxed">{d}</div>
              </div>
              {i < stack.length - 1 && <div className="text-center text-slate-600 text-xs py-0.5">↓</div>}
            </div>
          ))}
        </div>
        <div className="space-y-2">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-400">État des modules v3.0.0</div>
          {modules.map(([t, p, d]) => (
            <div key={t} className="rounded-lg border border-slate-800 bg-[#0d1526] px-3 py-2">
              <div className="flex justify-between text-xs"><span className="font-semibold text-slate-200">{t}</span><span className="font-mono text-cyan-300">{p}%</span></div>
              <div className="text-[11px] text-slate-500 mt-0.5">{d}</div>
              <div className="h-1.5 rounded bg-slate-800 mt-1.5"><div className="h-full rounded bg-gradient-to-r from-cyan-500 to-emerald-400" style={{ width: `${p}%` }} /></div>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-4 rounded-lg border border-slate-800 bg-[#08101e] p-4 font-mono text-[11px] leading-relaxed text-slate-400 overflow-auto whitespace-pre">
{`KJL_AUTOCAD_AUTOMATION_STUDIO/
├── src/
│   ├── App.tsx · engine.ts · catalog.ts · bricks.ts · cadEntities.ts
│   ├── bridge/      (acadMatrix, bridgeClient, realBridgeVerifier, peInspector, pluginSources, BridgeStudio…)
│   ├── components/  (Studios, BrickInspector, PipelineModal, NlpAssistant, AciColorField)
│   ├── design/      (ThemeRegistry, DialogService, ToastService, EdgeRouter, WorkspacePrefs)
│   └── nlp/         (nlpEngine, nlpMemory)
├── backend/         (bridge_deployer.py, bridge_verifier.py, autocad_inventory.py, python_runner.py, python_worker.py, document_exporters.py)
├── autocad_plugin/  (KJLAutomationStudioBridge + KJLAutomationStudioBridge.Tests)
├── scripts/         (Build-Verify-Deploy-Bridge.ps1, Verify-Bridge-Live.ps1, dev-orchestrator.mjs, local-auth.mjs)
└── tests/           (test_bridge_and_bricks.mjs, test_design_system.mjs, test_nlp_assistant.mjs, test_*.py)`}
      </div>
    </StudioShell>
  );
}
