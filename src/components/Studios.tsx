import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowRightLeft, Box, CheckCircle2, Code, Crosshair, Download,
  Eye, EyeOff, File, FileSpreadsheet, Filter, FolderOpen, Layers, Loader2,
  Lock, Network, Play, Plus, RefreshCw, Save, Shapes, ShieldCheck, Snowflake,
  Trash2, Unlock, XCircle,
} from 'lucide-react';
import { PRIMARY_DXF_TYPES } from '../cadEntities';
import { BLOCK_ROWS, CadEnt, LayerRow, NODE_CATALOG } from '../catalog';
import type { BridgeSettings } from '../bridge/acadMatrix';
import {
  LiveBlockRow, callFlaskDeployer, callStudioBridge, downloadXlsxFromBackend, mapDtoToCadEnt,
} from '../bridge/bridgeClient';
import { dialogService } from '../design/DialogService';
import { aciToHex } from '../utils/cadColors';
import { AciColorField } from './AciColorField';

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
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: mime }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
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
    const mapped = (res.data.entities || []).map(mapDtoToCadEnt);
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
    const mapped = (res.data.entities || []).map(mapDtoToCadEnt);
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
  const [newColorIndex, setNewColorIndex] = useState(4);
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
    if (!isLive) {
      setLayers(ls => [...ls, { name: clean, color: aciToHex(newColorIndex), on: true, locked: false, frozen: false, count: 0 }]);
      log(`Calque créé localement : ${clean} (aperçu Démo — aucune transaction AutoCAD)`, 'success');
      setNewName('');
      return;
    }
    setBusy(true);
    const res = await callStudioBridge<{ created?: boolean; simulation?: boolean; message?: string; handle?: string }>(
      settings, 'POST', '/api/v1/layers', { name: clean, colorIndex: newColorIndex, simulation },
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
    log(`Calque ${clean} créé dans AutoCAD (handle ${res.data.handle || '—'}, ACI ${newColorIndex})`, 'success');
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
        <div className="w-44">
          <span className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold block mb-1">Couleur ACI</span>
          <AciColorField value={newColorIndex} onChange={setNewColorIndex} />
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
                      <span className="w-3 h-3 rounded-sm border border-white/15" style={{ background: l.color }} />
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

  const rows: LiveBlockRow[] = useMemo(() => {
    const src = isLive && blocks.length > 0 ? blocks : BLOCK_ROWS.map(b => ({
      name: b.name,
      count: entities.filter(e => e.block === b.name).length,
      attrs: b.attrs,
      dyn: b.dyn,
      unused: entities.filter(e => e.block === b.name).length === 0,
    }));
    // Inclut aussi tout bloc présent sur les entités mais absent du catalogue démo
    if (!isLive) {
      const seen = new Set(src.map(r => r.name));
      entities.forEach(e => {
        if (e.block && !seen.has(e.block)) {
          seen.add(e.block);
          src.push({ name: e.block, count: entities.filter(x => x.block === e.block).length, attrs: e.mark ? 'MARK' : '—', dyn: false, unused: false });
        }
      });
    }
    return src;
  }, [isLive, blocks, entities]);

  const maxCount = Math.max(1, ...rows.map(r => r.count));
  const nonXrefNames = rows.filter(r => !r.isXref).map(r => r.name);
  const [srcBlock, setSrcBlock] = useState<string>('');
  const [dstBlock, setDstBlock] = useState<string>('');
  const effectiveSrc = srcBlock && nonXrefNames.includes(srcBlock) ? srcBlock : (nonXrefNames[0] || '');
  const effectiveDst = dstBlock && nonXrefNames.includes(dstBlock) ? dstBlock : (nonXrefNames[1] || nonXrefNames[0] || '');

  const inserts = useMemo(() => entities.filter(e => e.type === 'INSERT'), [entities]);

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

  return (
    <StudioShell
      icon={Box}
      title="Block Manager"
      sub={isLive ? 'Définitions réelles AutoCAD (GET /api/v1/blocks, Block.Replace & attributs MARK)' : 'Inventaire local des blocs (mode Démo hors-ligne)'}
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
      <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {rows.map(b => (
          <div key={b.name} className={`rounded-lg border p-3 bg-[#0d1526] ${b.unused ? 'border-rose-500/40' : 'border-slate-800'}`}>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded bg-pink-500/15 text-pink-300 flex items-center justify-center"><Box size={15} /></div>
              <div className="flex-1 min-w-0">
                <div className="font-bold text-sm font-mono truncate">{b.name}</div>
                <div className="text-[10px] text-slate-500">
                  {b.isXref ? 'XREF' : b.dyn ? 'Bloc dynamique' : 'Bloc statique'} · Attributs : {b.attrs}
                </div>
              </div>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${b.unused ? 'bg-rose-500/20 text-rose-300' : 'bg-emerald-500/20 text-emerald-300'}`}>
                {b.unused ? 'INUTILISÉ' : 'EN USAGE'}
              </span>
            </div>
            <div className="mt-3 flex items-end justify-between">
              <span className="text-[11px] text-slate-500">Occurrences dans le DWG</span>
              <span className="text-2xl font-black text-slate-100">{b.count}</span>
            </div>
            <div className="mt-2 h-1.5 rounded bg-slate-800">
              <div className="h-full rounded bg-pink-400" style={{ width: `${Math.round((b.count / maxCount) * 100)}%` }} />
            </div>
          </div>
        ))}
        {!rows.length && (
          <div className="col-span-full text-center text-xs text-slate-500 py-8 border border-dashed border-slate-800 rounded-lg">
            Aucune définition de bloc trouvée — cliquez sur Sync DWG si un dessin vient d’être ouvert dans AutoCAD.
          </div>
        )}
      </div>

      {nonXrefNames.length >= 2 && (
        <div className="mt-4 rounded-lg border border-slate-800 bg-[#0d1526] p-3 flex flex-wrap items-end gap-3">
          <div>
            <div className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">Bloc source à remplacer</div>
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
                  <td className="px-3 py-1.5 font-mono">{Math.round(e.x)}</td>
                  <td className="px-3 py-1.5 font-mono">{Math.round(e.y)}</td>
                  <td className="px-3 py-1.5 font-mono">{e.rot}°</td>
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

  const docStem = (activeDocName || 'inventaire').replace(/\.dwg$/i, '').replace(/[^A-Za-z0-9_.-]+/g, '_');
  const xlsxFilename = `kjl_${docStem}.xlsx`;

  const sheets: { name: string; rows: Record<string, string | number>[] }[] = useMemo(() => {
    const inv = entities.map(e => ({ Handle: e.handle, Type: e.type, Layer: e.layer, Bloc: e.block || '', MARK: e.mark || '', X: Math.round(e.x), Y: Math.round(e.y), Z: e.z, Length: Math.round(e.length), Area: Math.round(e.area) }));
    const byLayer: Record<string, { n: number; len: number; area: number }> = {};
    entities.forEach(e => { byLayer[e.layer] = byLayer[e.layer] || { n: 0, len: 0, area: 0 }; byLayer[e.layer].n++; byLayer[e.layer].len += e.length; byLayer[e.layer].area += e.area; });
    const met = Object.entries(byLayer).map(([layer, v]) => ({ Layer: layer, Count: v.n, Length_mm: Math.round(v.len), Area_mm2: Math.round(v.area) }));
    const attrs = entities.filter(e => e.block).map(e => ({ Handle: e.handle, Bloc: e.block || '', MARK: e.mark || '', Layer: e.layer, X: Math.round(e.x), Y: Math.round(e.y) }));
    return [{ name: 'Inventaire', rows: inv }, { name: 'Métré par calque', rows: met }, { name: 'Attributs blocs', rows: attrs }];
  }, [entities]);

  const rows = sheets[sheet].rows;
  const keys = rows.length ? Object.keys(rows[0]) : [];
  const colMatch = cell.trim().toUpperCase().match(/^([A-Z]+)(\d+)$/);
  const colIdx = colMatch ? Math.min(Math.max(0, colLettersToIndex(colMatch[1])), Math.max(0, keys.length - 1)) : 0;
  const excelRowNum = colMatch ? Number(colMatch[2]) : 2;
  const rowIdx = Math.max(0, excelRowNum - 2);
  const cellVal = excelRowNum === 1
    ? (keys[colIdx] ?? '')
    : (rows[rowIdx] ? String(rows[rowIdx][keys[colIdx]] ?? '') : '');

  const exportXlsx = async () => {
    setExporting(true);
    const result = await downloadXlsxFromBackend(settings, sheets, xlsxFilename);
    setExporting(false);
    if (result.ok) log(`Classeur XLSX réel généré via OpenPyXL : ${xlsxFilename} — ${result.rows} lignes, ${sheets.length} feuilles`, 'success');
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

  return (
    <StudioShell
      icon={FileSpreadsheet}
      title="Excel Studio"
      sub="Export XLSX réel via OpenPyXL · lecture cellule OpenPyXL · protection contre l’injection de formules"
      right={
        <>
          <ModeBadges settings={settings} connected={connected} onSyncLiveDwg={onRefreshLiveDwg} />
          <span className="text-[10px] font-mono px-2 py-1 rounded bg-slate-800 text-slate-300">
            {isDocLive ? 'DWG RÉEL' : 'DÉMO'}
          </span>
          <button className={btnGhost} disabled={readingCell} onClick={() => void verifyCellOpenPyxl()} title="Lire la cellule sélectionnée via OpenPyXL">
            {readingCell ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />} Lire {cell} (OpenPyXL)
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
      <div className="rounded-lg border border-slate-800 bg-[#0d1526] overflow-hidden">
        <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-800">
          <input
            value={cell}
            onChange={e => { setCell(e.target.value.toUpperCase()); setServerCellVal(null); }}
            className="font-mono text-xs bg-slate-800 rounded px-2 py-1 text-cyan-300 w-16 text-center outline-none"
          />
          <span className="font-mono text-xs text-slate-400 flex-1 truncate">
            fx&nbsp;&nbsp;{cellVal ? `${keys[colIdx]} = ${JSON.stringify(cellVal)}` : '— cellule vide'}
            {serverCellVal !== null && <span className="text-emerald-300 ml-2">· OpenPyXL: {JSON.stringify(serverCellVal)}</span>}
          </span>
          <span className="text-[10px] text-slate-500 font-mono">{xlsxFilename}</span>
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
                    className={`text-left px-3 py-1.5 font-mono cursor-pointer ${ci === colIdx ? 'text-emerald-300 bg-emerald-500/10' : ''}`}
                  >
                    {indexToColLetters(ci)} · {k}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 60).map((r, ri) => (
                <tr key={ri} className="border-t border-slate-800/50">
                  <td className="px-2 py-1 text-slate-600 font-mono text-center">{ri + 2}</td>
                  {keys.map((k, ci) => (
                    <td
                      key={k}
                      onClick={() => { setCell(`${indexToColLetters(ci)}${ri + 2}`); setServerCellVal(null); }}
                      className={`px-3 py-1 font-mono cursor-cell ${ci === colIdx && ri === rowIdx ? 'outline outline-1 outline-emerald-400 bg-emerald-500/10 text-emerald-200' : 'text-slate-300'}`}
                    >
                      {String(r[k] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex items-center gap-1 px-2 py-1.5 border-t border-slate-800 bg-slate-900/60">
          {sheets.map((s, i) => (
            <button key={s.name} onClick={() => { setSheet(i); setCell('A2'); setServerCellVal(null); }} className={`text-xs px-3 py-1 rounded ${sheet === i ? 'bg-emerald-500/25 text-emerald-200 font-bold' : 'text-slate-400 hover:bg-slate-800'}`}>{s.name}</button>
          ))}
          <span className="ml-auto text-[11px] text-slate-500">{rows.length} lignes · cliquez une cellule</span>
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
  settings: BridgeSettings;
  connected: boolean;
  simulation: boolean;
  onToggleSimulation: () => void;
  onRefreshLiveDwg: () => Promise<void>;
  onHighlightHandles: (handles: string[], msg: string) => void;
  log: (m: string, k?: StudioLogKind) => void;
}) {
  const isLive = settings.runMode === 'live';
  const [ran, setRan] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fixed, setFixed] = useState<Set<string>>(new Set());
  const [checkDuplicates, setCheckDuplicates] = useState(true);
  const [checkMissingMark, setCheckMissingMark] = useState(true);
  const [checkOpenPolylines, setCheckOpenPolylines] = useState(false);
  const [fallbackLayer, setFallbackLayer] = useState('STRUCTURE');
  const [liveIssues, setLiveIssues] = useState<QaIssueRow[] | null>(null);
  const [liveScore, setLiveScore] = useState<number | null>(null);

  const localIssues = useMemo(() => computeLocalQaIssues(entities, { checkDuplicates }), [entities, checkDuplicates]);
  const issues = isLive && liveIssues !== null ? liveIssues : localIssues;
  const score = isLive && liveScore !== null ? liveScore : Math.max(0, 100 - issues.filter(i => !fixed.has(i.handle + i.rule)).length * 9);

  const sevColor = (s: string) => s === 'Critique' ? 'bg-rose-500/20 text-rose-300' : s === 'Majeure' ? 'bg-amber-500/20 text-amber-300' : 'bg-sky-500/20 text-sky-300';
  const canFix = (rule: string) => rule === 'QA-01' || rule === 'QA-02';

  const runAudit = async () => {
    setRan(true);
    if (!isLive) {
      log(`QA/QC local (Démo) : ${localIssues.length} anomalie(s) — score ${score}/100`, localIssues.length ? 'warn' : 'success');
      return;
    }
    setBusy(true);
    const res = await callStudioBridge<{ score?: number; issues?: { rule?: string; handle?: string; severity?: string; msg?: string }[] }>(
      settings, 'POST', '/api/v1/qa/audit',
      {
        checkDefpoints: true,
        checkLayer0: true,
        checkZeroLength: true,
        checkEmptyText: true,
        checkMissingMark,
        checkOpenPolylines,
        checkDuplicates,
        minTextHeight: 15,
        tolerance: 0.01,
        autoFix: false,
        simulation: true,
        fallbackLayer,
      },
    );
    setBusy(false);
    if (!res.ok) {
      log(`Audit QA/QC AutoCAD : ${res.error}`, 'error');
      return;
    }
    const mapped: QaIssueRow[] = (res.data.issues || []).map(x => ({
      rule: String(x.rule || 'QA'),
      handle: String(x.handle || '—'),
      msg: String(x.msg || ''),
      severity: String(x.severity || 'Majeure'),
      expected: x.rule === 'QA-01' || x.rule === 'QA-02' ? fallbackLayer : 'Conforme',
      actual: x.rule === 'QA-01' ? 'DEFPOINTS' : x.rule === 'QA-02' ? '0' : 'Non conforme',
      fix: canFix(String(x.rule || '')) ? `Déplacer vers ${fallbackLayer}` : 'Manuel / OVERKILL',
    }));
    setLiveIssues(mapped);
    setLiveScore(Number(res.data.score ?? Math.max(0, 100 - mapped.length * 9)));
    log(`QA/QC AutoCAD réel : ${mapped.length} anomalie(s) — score ${res.data.score ?? '—'}/100 (${res.elapsedMs} ms)`, mapped.length ? 'warn' : 'success');
  };

  const fixAutoCad = async () => {
    if (!isLive) return;
    if (!simulation) {
      const ok = await dialogService.confirm({
        title: 'Correction automatique QA/QC dans AutoCAD',
        message: `Déplacer automatiquement les entités QA-01 (DEFPOINTS) et QA-02 (calque 0) vers "${fallbackLayer}" dans le DWG actif ?`,
        confirmLabel: 'Corriger dans AutoCAD',
        cancelLabel: 'Annuler',
        tone: 'danger',
      });
      if (!ok) return;
    }
    setBusy(true);
    const res = await callStudioBridge<{ fixedCount?: number; simulation?: boolean; score?: number }>(
      settings, 'POST', '/api/v1/qa/audit',
      {
        checkDefpoints: true,
        checkLayer0: true,
        checkZeroLength: true,
        checkEmptyText: true,
        checkMissingMark,
        checkOpenPolylines,
        checkDuplicates,
        minTextHeight: 15,
        tolerance: 0.01,
        autoFix: true,
        simulation,
        fallbackLayer,
      },
    );
    setBusy(false);
    if (!res.ok) {
      log(`Correction auto QA/QC AutoCAD : ${res.error}`, 'error');
      return;
    }
    if (res.data.simulation) {
      log('Dry-run C# (tr.Abort) : activez « ÉCRITURE DWG » pour commiter la correction QA-01/QA-02.', 'warn');
      return;
    }
    log(`Correction AutoCAD commitée : ${res.data.fixedCount ?? 0} entité(s) corrigée(s)`, 'success');
    await onRefreshLiveDwg();
    await runAudit();
  };

  return (
    <StudioShell
      icon={ShieldCheck}
      title="QA/QC Studio"
      sub={isLive ? 'Contrôle et correction atomique réels dans AutoCAD (POST /api/v1/qa/audit)' : 'Contrôle local sur maquette (mode Démo hors-ligne)'}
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
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500">Score conformité</span>
            <span className={`text-lg font-black ${score >= 80 ? 'text-emerald-300' : score >= 55 ? 'text-amber-300' : 'text-rose-300'}`}>{score}/100</span>
          </div>
          {isLive && (
            <button className={btnGhost} disabled={busy} onClick={() => void fixAutoCad()}>
              <ShieldCheck size={13} /> Corriger QA-01/02 (AutoCAD)
            </button>
          )}
          <button className={btnPrimary} disabled={busy} onClick={() => void runAudit()}>
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />} Lancer les contrôles
          </button>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-3 mb-3 px-3 py-2 rounded-lg border border-slate-800 bg-[#0d1526] text-xs">
        <label className="inline-flex items-center gap-1.5 text-slate-300">
          <input type="checkbox" checked={checkDuplicates} onChange={e => setCheckDuplicates(e.target.checked)} className="accent-cyan-400" />
          Doublons (CL-01)
        </label>
        <label className="inline-flex items-center gap-1.5 text-slate-300">
          <input type="checkbox" checked={checkMissingMark} onChange={e => setCheckMissingMark(e.target.checked)} className="accent-cyan-400" />
          MARK manquant (QA-05)
        </label>
        <label className="inline-flex items-center gap-1.5 text-slate-300">
          <input type="checkbox" checked={checkOpenPolylines} onChange={e => setCheckOpenPolylines(e.target.checked)} className="accent-cyan-400" />
          Polylignes ouvertes (QA-08)
        </label>
        <div className="ml-auto flex items-center gap-1.5">
          <span className="text-slate-500">Calque repli :</span>
          <select className="bg-[#08101e] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200" value={fallbackLayer} onChange={e => setFallbackLayer(e.target.value)}>
            {layers.map(l => <option key={l.name} value={l.name}>{l.name}</option>)}
          </select>
        </div>
      </div>

      <div className="rounded-lg border border-slate-800 overflow-hidden">
        <table className="w-full text-xs">
          <thead className="bg-slate-800/70 text-slate-400">
            <tr>{['Règle', 'Handle', 'Description', 'Sévérité', 'Attendu', 'Réel', 'Correction suggérée', ''].map(h => <th key={h} className="text-left px-3 py-2 font-semibold">{h}</th>)}</tr>
          </thead>
          <tbody>
            {(ran ? issues : issues.slice(0, 5)).map((i, ix) => {
              const key = i.handle + i.rule;
              const isFixed = fixed.has(key);
              return (
                <tr key={ix} className={`border-t border-slate-800/60 ${isFixed ? 'opacity-50' : ''}`}>
                  <td className="px-3 py-2 font-mono text-rose-300">{i.rule}</td>
                  <td className="px-3 py-2 font-mono text-cyan-300 cursor-pointer hover:underline" onClick={() => i.handle !== '—' && onHighlightHandles([i.handle], `Entité ${i.handle} localisée`)}>{i.handle}</td>
                  <td className="px-3 py-2 text-slate-200">{i.msg}</td>
                  <td className="px-3 py-2"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${sevColor(i.severity)}`}>{i.severity}</span></td>
                  <td className="px-3 py-2 text-slate-400">{i.expected}</td>
                  <td className="px-3 py-2 font-mono text-amber-200">{i.actual}</td>
                  <td className="px-3 py-2 text-slate-400">{i.fix}</td>
                  <td className="px-3 py-2">
                    {isLive ? (
                      <span className="text-[10.5px] text-slate-500">{canFix(i.rule) ? 'auto via bouton' : 'manuel'}</span>
                    ) : isFixed ? (
                      <span className="text-emerald-300 text-[11px] font-bold">CORRIGÉ</span>
                    ) : canFix(i.rule) ? (
                      <button
                        className="text-[11px] font-bold px-2 py-1 rounded bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/35"
                        onClick={() => {
                          setEntities(es => es.map(e => e.handle === i.handle ? { ...e, layer: i.rule === 'QA-01' ? fallbackLayer : 'ELECTRICITE' } : e));
                          setFixed(s => new Set(s).add(key));
                          log(`Correction locale ${i.rule} sur ${i.handle} (Démo)`, 'success');
                        }}
                      >
                        Corriger
                      </button>
                    ) : (
                      <span className="text-slate-600 text-[11px]">manuel</span>
                    )}
                  </td>
                </tr>
              );
            })}
            {!issues.length && <tr><td colSpan={8} className="px-3 py-8 text-center text-emerald-300">✓ Aucune anomalie — dessin conforme aux règles actives.</td></tr>}
          </tbody>
        </table>
      </div>
      {!ran && issues.length > 0 && <p className="mt-3 text-xs text-slate-500">Aperçu : {issues.length} anomalies locales. Cliquez « Lancer les contrôles » pour exécuter {isLive ? 'l’audit AutoCAD complet' : 'le rapport complet'}.</p>}
    </StudioShell>
  );
}

/* ==================== 8. BATCH STUDIO ==================== */
interface BatchResultRow {
  Fichier: string;
  Statut: string;
  Entités: number;
  Version?: string;
}

export function BatchStudio({
  settings,
  connected,
  simulation,
  onToggleSimulation,
  log,
}: {
  settings: BridgeSettings;
  connected: boolean;
  simulation: boolean;
  onToggleSimulation: () => void;
  log: (m: string, k?: StudioLogKind) => void;
}) {
  const isLive = settings.runMode === 'live';
  const [folder, setFolder] = useState('C:\\Plans\\R+2');
  const [limit, setLimit] = useState(25);
  const [liveRows, setLiveRows] = useState<BatchResultRow[]>([]);
  const [busy, setBusy] = useState(false);

  // État Démo
  const demoFiles = [
    { name: 'PLAN_ETAGE_R+2.dwg', size: '4,2 Mo', status: 'En attente' },
    { name: 'PLAN_ETAGE_R+3.dwg', size: '3,8 Mo', status: 'En attente' },
    { name: 'COUPE_A-A.dwg', size: '2,1 Mo', status: 'En attente' },
    { name: 'FAUX_PLAFOND.dwg', size: '1,4 Mo', status: 'En attente' },
  ];
  const [files, setFiles] = useState(demoFiles);
  const [sel, setSel] = useState<Set<number>>(new Set(demoFiles.map((_, i) => i)));
  const [done, setDone] = useState(false);

  const runLiveBatch = async () => {
    if (!folder.trim()) return;
    setBusy(true);
    setDone(false);
    const res = await callStudioBridge<{ folder?: string; count?: number; rows?: BatchResultRow[]; simulation?: boolean }>(
      settings, 'POST', '/api/v1/batch/process', { folder: folder.trim(), limit, simulation }, 60000,
    );
    setBusy(false);
    if (!res.ok) {
      log(`Batch AutoCAD SideDatabase : ${res.error}`, 'error');
      return;
    }
    const rows = res.data.rows || [];
    setLiveRows(rows);
    setDone(true);
    log(`Batch SideDatabase (${res.data.folder || folder}) : ${rows.length} fichier(s) analysé(s) (${res.elapsedMs} ms)`, 'success');
  };

  const runDemo = async () => {
    setBusy(true); setDone(false); setFiles(demoFiles);
    log(`Simulation batch (Démo hors-ligne) : ${sel.size} DWG fictifs — aucun accès disque`, 'node');
    for (let i = 0; i < demoFiles.length; i++) {
      if (!sel.has(i)) continue;
      setFiles(fs => fs.map((f, ix) => ix === i ? { ...f, status: 'Traitement…' } : f));
      await sleep(500);
      const fail = i === 2;
      setFiles(fs => fs.map((f, ix) => ix === i ? { ...f, status: fail ? 'Échec simulé — XREF manquante' : 'OK — simulé' } : f));
    }
    setBusy(false); setDone(true);
  };

  return (
    <StudioShell
      icon={FolderOpen}
      title={isLive ? 'Batch Processing Studio — AutoCAD SideDatabase' : 'Batch Processing Studio — DÉMONSTRATION'}
      sub={isLive ? 'Analyse réelle des fichiers *.dwg d’un dossier Windows via Database.ReadDwgFile (POST /api/v1/batch/process)' : 'Maquette locale avec fichiers fictifs · activez le Bridge Réel pour scanner un dossier réel'}
      right={
        <>
          <ModeBadges settings={settings} connected={connected} simulation={simulation} onToggleSimulation={onToggleSimulation} showWriteToggle />
          <button className={btnPrimary} disabled={busy} onClick={() => void (isLive ? runLiveBatch() : runDemo())}>
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />} {isLive ? 'Analyser le dossier DWG' : 'Simuler le batch'}
          </button>
        </>
      }
    >
      {isLive ? (
        <>
          <div className="flex flex-wrap items-end gap-3 mb-4">
            <div className="flex-1 min-w-[260px]">
              <span className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">Dossier Windows contenant des *.dwg</span>
              <input className={inpCls + ' mt-1 font-mono'} value={folder} onChange={e => setFolder(e.target.value)} placeholder="C:\Plans\R+2" />
            </div>
            <div className="w-28">
              <span className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">Limite (1–50)</span>
              <input type="number" min={1} max={50} className={inpCls + ' mt-1 font-mono'} value={limit} onChange={e => setLimit(Math.max(1, Math.min(50, Number(e.target.value) || 25)))} />
            </div>
            {done && liveRows.length > 0 && (
              <button className={btnGhost} onClick={() => { downloadStudioFile('rapport_batch_autocad.json', JSON.stringify({ folder, rows: liveRows }, null, 2)); log('Rapport batch réel téléchargé (JSON)', 'success'); }}>
                <Download size={13} /> Rapport JSON
              </button>
            )}
          </div>
          <div className="rounded-lg border border-slate-800 overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-slate-800/70 text-slate-400">
                <tr><th className="text-left px-3 py-2 font-semibold">Fichier DWG</th><th className="text-left px-3 py-2 font-semibold">Entités ModelSpace</th><th className="text-left px-3 py-2 font-semibold">Version DWG</th><th className="text-left px-3 py-2 font-semibold">Statut</th></tr>
              </thead>
              <tbody>
                {liveRows.map((r, i) => (
                  <tr key={i} className="border-t border-slate-800/60">
                    <td className="px-3 py-2 font-mono text-slate-200 flex items-center gap-2"><File size={13} className="text-cyan-400" />{r.Fichier}</td>
                    <td className="px-3 py-2 font-mono">{r.Entités}</td>
                    <td className="px-3 py-2 font-mono text-slate-400">{r.Version || '—'}</td>
                    <td className="px-3 py-2">{r.Statut.startsWith('Échec') ? <span className="text-rose-300 inline-flex items-center gap-1"><XCircle size={13} />{r.Statut}</span> : <span className="text-emerald-300 inline-flex items-center gap-1"><CheckCircle2 size={13} />{r.Statut}</span>}</td>
                  </tr>
                ))}
                {!liveRows.length && (
                  <tr><td colSpan={4} className="px-3 py-8 text-center text-slate-500">Indiquez un dossier Windows contenant des fichiers .dwg et cliquez sur « Analyser le dossier DWG ».</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <FolderOpen size={15} className="text-slate-400" />
            <span className="text-xs text-slate-400 font-mono">Maquette locale · {sel.size}/{demoFiles.length} sélectionné(s)</span>
            {done && <button className={btnGhost} onClick={() => { downloadStudioFile('rapport_batch_demo.json', JSON.stringify({ files }, null, 2)); }}><Download size={13} /> Rapport JSON</button>}
          </div>
          <div className="rounded-lg border border-slate-800 overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-slate-800/70 text-slate-400"><tr><th className="px-3 py-2 w-8"></th><th className="text-left px-3 py-2 font-semibold">Fichier DWG</th><th className="text-left px-3 py-2 font-semibold">Taille</th><th className="text-left px-3 py-2 font-semibold">Statut</th></tr></thead>
              <tbody>
                {files.map((f, i) => (
                  <tr key={f.name} className="border-t border-slate-800/60">
                    <td className="px-3 py-2"><input type="checkbox" checked={sel.has(i)} onChange={() => setSel(s => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; })} className="accent-cyan-400" /></td>
                    <td className="px-3 py-2 font-mono text-slate-200 flex items-center gap-2"><File size={13} className="text-slate-500" />{f.name}</td>
                    <td className="px-3 py-2 text-slate-400">{f.size}</td>
                    <td className="px-3 py-2">{f.status.startsWith('OK') ? <span className="text-emerald-300 inline-flex items-center gap-1"><CheckCircle2 size={13} />{f.status}</span> : f.status.startsWith('Échec') ? <span className="text-rose-300 inline-flex items-center gap-1"><XCircle size={13} />{f.status}</span> : <span className="text-slate-500">{f.status}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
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
