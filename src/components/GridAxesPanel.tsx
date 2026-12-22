import { useEffect, useMemo } from 'react';
import {
  AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, Download, FileJson,
  FileSpreadsheet, Info, ListOrdered, RotateCcw, Save, ShieldCheck, Sparkles,
} from 'lucide-react';
import type { CadEnt } from '../catalog';
import { CadSelectorContext, splitPatterns, toggleCsvToken } from '../utils/cadPattern';
import {
  DEFAULT_GRID_AXES_CONFIG, GridAxisScheme, GridAxesConfig, GridEndpointsConfig,
  buildGridAxesPlan, detectAxisLayers, gridConfigFromParams, gridParamsFromConfig,
  GridAxesReport, parseGridOverrides, previewGridLabels, saveGridAxesProfile,
  serializeGridAxesCsv, serializeGridAxesReportJson, serializeGridOverrides,
} from '../utils/gridAxes';
import { CadTargetCombobox } from './CadTargetCombobox';

interface GridAxesPanelProps {
  params: Record<string, unknown>;
  onPatch: (patch: Record<string, string | number | boolean>) => void;
  selection: CadEnt[];
  documentEntities: CadEnt[];
  outputs?: Record<string, unknown>;
  cadSelector: CadSelectorContext;
  isLive: boolean;
  onLog?: (message: string, kind?: 'info' | 'success' | 'warn' | 'error' | 'node') => void;
  onDownload: (name: string, content: string, mime?: string) => void;
}

const INP = 'kjl-input !text-[10.5px] !py-1 w-full';
const CARD = 'rounded-lg border p-2.5';
const LABEL = 'block text-[10px] font-semibold mb-0.5';
const HINT = 'text-[9.5px] leading-snug mt-1';

const ALERT_LABELS: Record<string, string> = {
  TOUS_CALQUES: 'Tous les calques de la sélection sont traités',
  CONFIRMATION_TOUS_CALQUES_REQUISE: 'Confirmation requise pour « Tous les calques »',
  AUCUN_CALQUE_CIBLE: 'Aucun calque cible renseigné',
  AUCUN_AXE: 'Aucun axe ne correspond au filtre',
  AUCUNE_ECRITURE: 'Aucun bloc à écrire',
  DOUBLON_LABEL: 'Doublon de libellé',
  QUASI_SUPERPOSE: 'Axes quasi superposés',
  BLOCS_MULTIPLES: 'Plusieurs blocs proches détectés',
  AUCUNE_EXTREMITE: 'Aucune extrémité cochée',
  AXE_EXCLU: 'Axe exclu',
  CALQUE_VERROUILLE: 'Calque verrouillé',
  HANDLE_INTROUVABLE: 'Handle introuvable',
  PAS_UN_BLOC: 'Entité non bloc',
  ACTION_IGNOREE: 'Action ignorée',
};

function alertLabel(token: string): string {
  const key = token.split(':')[0];
  return ALERT_LABELS[key] || token;
}

function isAlphaScheme(scheme: GridAxisScheme): boolean {
  return scheme.mode === 'alpha';
}

const MODE_OPTIONS: Array<{ value: GridAxisScheme['mode']; label: string }> = [
  { value: 'numeric', label: 'Numérique (1, 2, 3…)' },
  { value: 'numeric-pad', label: 'Numérique zéro-paddé (01, 02…)' },
  { value: 'alpha', label: 'Alphabétique (A, B, C…)' },
];

const OVERFLOW_OPTIONS: Array<{ value: GridAxisScheme['alphaOverflow']; label: string }> = [
  { value: 'spreadsheet', label: 'Tableur (…, Y, Z, AA, AB, AC…)' },
  { value: 'repeat', label: 'Répétition simple (…, Y, Z, AA, BB, CC…)' },
  { value: 'indexed-suffix', label: 'Alphanumérique indexé (…, Y, Z, 1A, 1B, 1C…)' },
  { value: 'indexed-prefix', label: 'Alphanumérique indexé (…, Y, Z, A1, B1, C1…)' },
];

function SchemeEditor({
  title,
  count,
  scheme,
  onChange,
}: {
  title: string;
  count: number;
  scheme: GridAxisScheme;
  onChange: (patch: Partial<GridAxisScheme>) => void;
}) {
  const preview = useMemo(
    () => previewGridLabels(scheme, Math.max(29, count || 0)),
    [scheme, count],
  );
  const alpha = isAlphaScheme(scheme);
  return (
    <div className={CARD} style={{ background: 'var(--kjl-bg-inset)', borderColor: 'var(--kjl-border)' }}>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="text-[10.5px] font-black" style={{ color: 'var(--kjl-text-strong)' }}>{title}</span>
        <span className="text-[9.5px] font-semibold" style={{ color: 'var(--kjl-text-muted)' }}>
          {count > 0 ? `${count} axe${count > 1 ? 's' : ''}` : 'exemple sur 29 libellés'}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="col-span-2">
          <span className={LABEL} style={{ color: 'var(--kjl-text-secondary)' }}>Schéma</span>
          <select
            className={INP}
            value={scheme.mode}
            onChange={e => onChange({ mode: e.target.value as GridAxisScheme['mode'] })}
            title="Type de séquence : chiffres, chiffres zéro-paddés ou lettres"
          >
            {MODE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <div>
          <span className={LABEL} style={{ color: 'var(--kjl-text-secondary)' }}>Préfixe</span>
          <input
            className={INP}
            value={scheme.prefix}
            maxLength={24}
            placeholder="Ex : AX-"
            onChange={e => onChange({ prefix: e.target.value })}
            title="Texte ajouté devant chaque libellé"
          />
        </div>
        <div>
          <span className={LABEL} style={{ color: 'var(--kjl-text-secondary)' }}>Suffixe</span>
          <input
            className={INP}
            value={scheme.suffix}
            maxLength={24}
            placeholder="Ex : -B"
            onChange={e => onChange({ suffix: e.target.value })}
            title="Texte ajouté après chaque libellé"
          />
        </div>
        <div>
          <span className={LABEL} style={{ color: 'var(--kjl-text-secondary)' }}>Valeur de départ</span>
          <input
            type="number"
            min={0}
            max={999999}
            className={INP}
            value={scheme.start}
            onChange={e => onChange({ start: Math.max(0, Math.trunc(Number(e.target.value) || 0)) })}
            title={alpha ? 'Rang de départ dans l’alphabet (1 = A)' : 'Premier numéro de la série'}
          />
        </div>
        <div>
          <span className={LABEL} style={{ color: 'var(--kjl-text-secondary)' }}>Zéro-padding (chiffres)</span>
          <input
            type="number"
            min={1}
            max={8}
            disabled={scheme.mode !== 'numeric-pad'}
            className={INP + (scheme.mode !== 'numeric-pad' ? ' opacity-50' : '')}
            value={scheme.padding}
            onChange={e => onChange({ padding: Math.min(8, Math.max(1, Math.trunc(Number(e.target.value) || 2))) })}
            title="Largeur minimale du numéro (ex. 2 → 01, 02…)"
          />
        </div>
        <div className="col-span-2">
          <span className={LABEL} style={{ color: 'var(--kjl-text-secondary)' }}>Lettres exclues (I, O, Q…)</span>
          <input
            className={INP + (!alpha ? ' opacity-50' : '')}
            value={scheme.excludedLetters}
            disabled={!alpha}
            maxLength={60}
            placeholder="I, O, Q"
            onChange={e => onChange({ excludedLetters: e.target.value })}
            title="Lettres jamais utilisées, y compris au-delà de Z (ex. AA, AB…)"
          />
        </div>
        <div className="col-span-2">
          <span className={LABEL} style={{ color: 'var(--kjl-text-secondary)' }}>Dépassement au-delà de Z</span>
          <select
            className={INP + (!alpha ? ' opacity-50' : '')}
            value={scheme.alphaOverflow}
            disabled={!alpha}
            onChange={e => onChange({ alphaOverflow: e.target.value as GridAxisScheme['alphaOverflow'] })}
            title="Format des libellés quand la séquence dépasse Z"
          >
            {OVERFLOW_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
      </div>
      <div
        className="mt-2 rounded-md border px-2 py-1.5 font-mono text-[10px] leading-relaxed"
        style={{ background: 'var(--kjl-bg-elevated)', borderColor: 'var(--kjl-border)', color: 'var(--kjl-text)' }}
        title="Prévisualisation dynamique : 3 premiers puis 3 derniers libellés générés"
      >
        <span style={{ color: 'var(--kjl-text-muted)' }}>Aperçu : </span>
        <span className="font-bold">{preview.first.join(', ')}</span>
        {preview.count > 3 && <> <span style={{ color: 'var(--kjl-text-muted)' }}>…</span> <span className="font-bold">{preview.last.join(', ')}</span></>}
        {alpha && (
          <span className="ml-1 text-[9px] font-sans font-semibold" style={{ color: preview.overflowed ? 'var(--kjl-accent-2)' : 'var(--kjl-text-muted)' }}>
            {preview.overflowed ? 'dépassement > Z actif' : '≤ Z'}
          </span>
        )}
      </div>
    </div>
  );
}

export function GridAxesPanel({
  params,
  onPatch,
  selection,
  documentEntities,
  outputs,
  cadSelector,
  isLive,
  onLog,
  onDownload,
}: GridAxesPanelProps) {
  const cfg = useMemo(() => gridConfigFromParams(params), [params]);
  const existingBlocks = useMemo(
    () => documentEntities.filter(e => /^INSERT$/i.test(e.type)),
    [documentEntities],
  );
  const plan = useMemo(
    () => buildGridAxesPlan(selection, existingBlocks, cfg),
    [selection, existingBlocks, cfg],
  );
  const detectedLayers = useMemo(
    () => detectAxisLayers(selection, cfg.types),
    [selection, cfg.types],
  );
  const overrides = useMemo(() => parseGridOverrides(cfg.overridesJson), [cfg.overridesJson]);

  useEffect(() => {
    saveGridAxesProfile(cfg);
  }, [cfg]);

  const applyConfig = (next: GridAxesConfig) => onPatch(gridParamsFromConfig(next));
  const patchCfg = (partial: Partial<GridAxesConfig>) => applyConfig({ ...cfg, ...partial });
  const patchScheme = (which: 'vertical' | 'horizontal', partial: Partial<GridAxisScheme>) =>
    applyConfig({ ...cfg, [which]: { ...cfg[which], ...partial } });
  const patchEndpoints = (partial: Partial<GridEndpointsConfig>) =>
    applyConfig({ ...cfg, endpoints: { ...cfg.endpoints, ...partial } });

  const setOverrides = (exclude: string[], order: string[], labels: Record<string, string>) =>
    applyConfig({ ...cfg, overridesJson: serializeGridOverrides({ exclude, order, labels }) });

  const toggleExcluded = (axisId: string) => {
    const exists = overrides.exclude.some(x => x.toUpperCase() === axisId.toUpperCase());
    const next = exists
      ? overrides.exclude.filter(x => x.toUpperCase() !== axisId.toUpperCase())
      : [...overrides.exclude, axisId];
    setOverrides(next, overrides.order, overrides.labels);
  };

  const reorderAxis = (idx: number, dir: -1 | 1) => {
    const current = plan.axes[idx];
    const other = plan.axes[idx + dir];
    if (!current || !other || current.orientation !== other.orientation) return;
    const order = plan.axes.map(r => r.id);
    [order[idx], order[idx + dir]] = [order[idx + dir], order[idx]];
    setOverrides(overrides.exclude, order, overrides.labels);
  };

  const resetProfile = () => {
    applyConfig(DEFAULT_GRID_AXES_CONFIG);
    saveGridAxesProfile(DEFAULT_GRID_AXES_CONFIG);
    onLog?.('Profil « Étiquetage des axes » réinitialisé aux valeurs par défaut.', 'info');
  };

  const rememberProfile = () => {
    saveGridAxesProfile(cfg);
    onLog?.('Profil « Étiquetage des axes » mémorisé localement (prochain template pré-rempli).', 'success');
  };

  const outputTable = outputs && outputs.table && typeof outputs.table === 'object'
    ? (outputs.table as { rows?: unknown }).rows
    : undefined;
  const outputRows = Array.isArray(outputTable) ? outputTable as Record<string, unknown>[] : [];
  const outputStatus = typeof outputs?.status === 'string' ? outputs.status : '';
  const outputSummary = outputs && outputs.report && typeof outputs.report === 'object'
    ? (outputs.report as { summary?: Record<string, number> }).summary
    : undefined;

  const previewRows = plan.table.rows;
  const rowsToExport = outputRows.length ? outputRows : previewRows;
  const reportToExport = outputs && outputs.report && typeof outputs.report === 'object'
    ? outputs.report
    : plan.report;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

  const exportCsv = () => {
    const content = '\ufeff' + serializeGridAxesCsv(rowsToExport);
    onDownload(`axes_renumerotation_${stamp}.csv`, content, 'text/csv;charset=utf-8');
    onLog?.(`Rapport CSV des axes exporté (${rowsToExport.length} ligne(s)).`, 'success');
  };
  const exportJson = () => {
    onDownload(`axes_renumerotation_${stamp}.json`, serializeGridAxesReportJson(reportToExport as GridAxesReport), 'application/json');
    onLog?.('Rapport JSON des axes exporté.', 'success');
  };

  const countV = plan.axes.filter(r => r.orientation === 'V').length;
  const countH = plan.axes.filter(r => r.orientation === 'H').length;
  const countI = plan.axes.filter(r => r.orientation === 'I').length;

  const activePatterns = splitPatterns(cfg.layerFilter);
  const isLayerActive = (name: string) =>
    activePatterns.some(p => p.toLowerCase() === name.toLowerCase());

  const totalAxes = plan.axes.length;
  const alertsCount = plan.axes.reduce((n, r) => n + r.alerts.filter(a => a !== 'AXE_EXCLU').length, 0);
  const hasBlockingIssues = plan.warnings.some(w => /AUCUN|REQUISE|INTROUVABLE/.test(w));

  return (
    <div className="space-y-3">
      <div
        className="rounded-lg border px-2.5 py-2 flex items-start gap-2"
        style={{ background: 'var(--kjl-bg-inset)', borderColor: 'var(--kjl-border)' }}
      >
        <Info size={13} className="shrink-0 mt-0.5" style={{ color: 'var(--kjl-accent)' }} />
        <div className="text-[10px] leading-snug" style={{ color: 'var(--kjl-text-secondary)' }}>
          <div className="font-bold text-[11px]" style={{ color: 'var(--kjl-text-strong)' }}>
            Renumérotation &amp; Étiquetage des Axes (Grid Tagging)
          </div>
          Sélection interactive AutoCAD (lignes/polylignes) → filtre calque → tri bâtiment → aperçu Dry-Run → écriture en <strong>une seule transaction</strong> (Undo unique, rollback si erreur).
          <div className="mt-1 font-mono text-[9.5px]" style={{ color: 'var(--kjl-text-muted)' }}>
            Sélection amont : {selection.length} entité(s) · blocs existants : {existingBlocks.length} · mode {isLive ? 'LIVE' : 'DÉMO'}
          </div>
        </div>
      </div>

      {/* 1. Sélection & calques */}
      <section className={CARD} style={{ background: 'var(--kjl-bg-elevated)', borderColor: 'var(--kjl-border)' }}>
        <div className="text-[10px] font-black uppercase tracking-wider mb-1.5" style={{ color: 'var(--kjl-text-secondary)' }}>
          Sélection &amp; calques d’axes
        </div>
        <span className={LABEL} style={{ color: 'var(--kjl-text-secondary)' }}>Calques cibles / motifs</span>
        <CadTargetCombobox
          kind="layer"
          multi
          allowWildcards
          disabled={cfg.includeAllLayers}
          value={cfg.layerFilter}
          onChange={value => patchCfg({ layerFilter: value })}
          options={cadSelector.layerOptions}
          isLive={cadSelector.isLive}
          connected={cadSelector.connected}
          onRefresh={cadSelector.onRefreshLive}
          placeholder="AXES, GRID, AXE POTEAU…"
        />
        <div className="mt-1.5">
          <span className="text-[9.5px] font-semibold" style={{ color: 'var(--kjl-text-muted)' }}>
            Calques détectés dans la sélection {detectedLayers.length ? '(cliquer pour ajouter/retirer)' : '— lancez la sélection pour obtenir des suggestions'}
          </span>
          {detectedLayers.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1">
              {detectedLayers.map(layer => {
                const active = cfg.includeAllLayers || isLayerActive(layer);
                return (
                  <button
                    key={layer}
                    type="button"
                    onClick={() => {
                      if (cfg.includeAllLayers) return;
                      patchCfg({ layerFilter: toggleCsvToken(cfg.layerFilter, layer) });
                    }}
                    title={cfg.includeAllLayers ? 'Désactivez « Tous les calques » pour filtrer par calque' : 'Ajouter ou retirer ce calque du filtre'}
                    className={`text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded border transition-colors ${
                      active ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300' : 'border-slate-600/50 bg-slate-800/40 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {layer}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <label className="flex items-start gap-1.5 mt-2 text-[10px] cursor-pointer" style={{ color: 'var(--kjl-text)' }}>
          <input
            type="checkbox"
            checked={cfg.includeAllLayers}
            onChange={e => patchCfg({ includeAllLayers: e.target.checked, ...(e.target.checked ? {} : { confirmAllLayers: false }) })}
            className="accent-cyan-400 mt-0.5"
          />
          <span>Tous les calques de la sélection <span style={{ color: 'var(--kjl-text-muted)' }}>(hors filtre cible)</span></span>
        </label>
        {cfg.includeAllLayers && (
          <label className="flex items-start gap-1.5 mt-1 text-[10px] cursor-pointer rounded-md border border-amber-500/35 bg-amber-500/10 px-1.5 py-1" style={{ color: 'var(--kjl-text)' }}>
            <input
              type="checkbox"
              checked={cfg.confirmAllLayers}
              onChange={e => patchCfg({ confirmAllLayers: e.target.checked })}
              className="accent-amber-400 mt-0.5"
            />
            <span>Je confirme traiter <strong>tous les calques</strong> de la sélection (peut inclure des calques non-axes).</span>
          </label>
        )}
        <div className="grid grid-cols-2 gap-2 mt-2">
          <div>
            <span className={LABEL} style={{ color: 'var(--kjl-text-secondary)' }}>Entités d’axe analysées</span>
            <select
              className={INP}
              value={cfg.types}
              onChange={e => patchCfg({ types: e.target.value as GridAxesConfig['types'] })}
              title="Filtrer les entités géométriques prises en compte"
            >
              <option value="line+poly">Lignes + polylignes</option>
              <option value="line">Lignes uniquement</option>
              <option value="poly">Polylignes uniquement</option>
            </select>
          </div>
          <div>
            <span className={LABEL} style={{ color: 'var(--kjl-text-secondary)' }}>Tolérance angulaire (°)</span>
            <input
              type="number"
              min={0}
              max={45}
              step={0.5}
              className={INP}
              value={cfg.toleranceDeg}
              onChange={e => patchCfg({ toleranceDeg: Math.max(0, Math.min(45, Number(e.target.value) || 0)) })}
              title="Écart angulaire accepté pour classer un axe Vertical ou Horizontal"
            />
          </div>
        </div>
        <label className="flex items-start gap-1.5 mt-2 text-[10px] cursor-pointer" style={{ color: 'var(--kjl-text)' }}>
          <input
            type="checkbox"
            checked={cfg.includeInclined}
            onChange={e => patchCfg({ includeInclined: e.target.checked })}
            className="accent-cyan-400 mt-0.5"
          />
          <span>Inclure les axes inclinés / obliques <span style={{ color: 'var(--kjl-text-muted)' }}>(Début / Fin)</span></span>
        </label>
      </section>

      {/* 2. Bloc d'étiquette */}
      <section className={CARD} style={{ background: 'var(--kjl-bg-elevated)', borderColor: 'var(--kjl-border)' }}>
        <div className="text-[10px] font-black uppercase tracking-wider mb-1.5" style={{ color: 'var(--kjl-text-secondary)' }}>
          Bloc d’étiquette &amp; attribut
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <span className={LABEL} style={{ color: 'var(--kjl-text-secondary)' }}>Nom du bloc</span>
            <CadTargetCombobox
              kind="block"
              allowWildcards={false}
              value={cfg.blockName}
              onChange={value => patchCfg({ blockName: value })}
              options={cadSelector.blockOptions}
              isLive={cadSelector.isLive}
              connected={cadSelector.connected}
              onRefresh={cadSelector.onRefreshLive}
              placeholder="KJL_TAG_AXE"
            />
          </div>
          <div>
            <span className={LABEL} style={{ color: 'var(--kjl-text-secondary)' }}>Tag d’attribut</span>
            <input
              className={INP + ' font-mono'}
              value={cfg.attributeTag}
              maxLength={120}
              onChange={e => patchCfg({ attributeTag: e.target.value })}
              placeholder="AXE_LABEL"
              title="Attribut du bloc à renseigner (ex. AXE_LABEL)"
            />
          </div>
          <div>
            <span className={LABEL} style={{ color: 'var(--kjl-text-secondary)' }}>Orientation du bloc</span>
            <select
              className={INP}
              value={cfg.blockOrientation}
              onChange={e => patchCfg({ blockOrientation: e.target.value as GridAxesConfig['blockOrientation'] })}
              title="Bloc aligné sur l’axe ou rotation horizontale fixe (0°)"
            >
              <option value="aligned">Alignée sur l’axe</option>
              <option value="horizontal">Horizontale fixe (0°)</option>
            </select>
          </div>
          <div>
            <span className={LABEL} style={{ color: 'var(--kjl-text-secondary)' }}>Échelle du bloc</span>
            <input
              type="number"
              min={0.01}
              max={10000}
              step={0.1}
              className={INP}
              value={cfg.blockScale}
              onChange={e => patchCfg({ blockScale: Math.max(0.01, Number(e.target.value) || 1) })}
              title="Facteur d’échelle appliqué au bloc inséré"
            />
          </div>
        </div>
        <p className={HINT} style={{ color: 'var(--kjl-text-muted)' }}>
          Erreurs bloquantes avant écriture : bloc introuvable, bloc sans attribut « {cfg.attributeTag || '—'} », attribut verrouillé/constant.
        </p>
      </section>

      {/* 3. Orientation, tri et extrémités */}
      <section className={CARD} style={{ background: 'var(--kjl-bg-elevated)', borderColor: 'var(--kjl-border)' }}>
        <div className="text-[10px] font-black uppercase tracking-wider mb-1.5" style={{ color: 'var(--kjl-text-secondary)' }}>
          Tri bâtiment &amp; extrémités d’étiquettes
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <span className={LABEL} style={{ color: 'var(--kjl-text-secondary)' }}>Tri des axes horizontaux</span>
            <select
              className={INP}
              value={cfg.horizontalSort}
              onChange={e => patchCfg({ horizontalSort: e.target.value as GridAxesConfig['horizontalSort'] })}
              title="Sens de numérotation des axes horizontaux"
            >
              <option value="bottom-up">Bas → haut (Y croissant)</option>
              <option value="top-down">Haut → bas (Y décroissant)</option>
            </select>
          </div>
          <div>
            <span className={LABEL} style={{ color: 'var(--kjl-text-secondary)' }}>Décalage de l’étiquette</span>
            <input
              type="number"
              min={0}
              step={1}
              className={INP}
              value={cfg.offset}
              onChange={e => patchCfg({ offset: Math.max(0, Number(e.target.value) || 0) })}
              title="Distance d’éloignement du bloc par rapport à l’extrémité de l’axe (unités du dessin)"
            />
          </div>
          <div>
            <span className={LABEL} style={{ color: 'var(--kjl-text-secondary)' }}>Si blocs d’axes existants</span>
            <select
              className={INP}
              value={cfg.existingAction}
              onChange={e => patchCfg({ existingAction: e.target.value as GridAxesConfig['existingAction'] })}
              title="Action sur les blocs d’étiquette déjà présents près des extrémités"
            >
              <option value="update">Mettre à jour l’attribut</option>
              <option value="ignore">Ignorer</option>
              <option value="replace">Remplacer</option>
            </select>
          </div>
          <div>
            <span className={LABEL} style={{ color: 'var(--kjl-text-secondary)' }}>Rayon de détection des blocs</span>
            <input
              type="number"
              min={0}
              step={1}
              className={INP}
              value={cfg.detectRadius}
              onChange={e => patchCfg({ detectRadius: Math.max(0, Number(e.target.value) || 0) })}
              title="Rayon de recherche autour de chaque extrémité pour retrouver un bloc existant"
            />
          </div>
          <div>
            <span className={LABEL} style={{ color: 'var(--kjl-text-secondary)' }}>Tolérance quasi-superposition</span>
            <input
              type="number"
              min={0}
              step={0.1}
              className={INP}
              value={cfg.overlapTolerance}
              onChange={e => patchCfg({ overlapTolerance: Math.max(0, Number(e.target.value) || 0) })}
              title="Deux axes dont l’écart est inférieur à cette tolérance sont signalés QUASI_SUPERPOSE"
            />
          </div>
          <div>
            <span className={LABEL} style={{ color: 'var(--kjl-text-secondary)' }}>Calque des étiquettes</span>
            <CadTargetCombobox
              kind="layer"
              allowWildcards={false}
              value={cfg.labelLayer}
              onChange={value => patchCfg({ labelLayer: value })}
              options={cadSelector.layerOptions}
              isLive={cadSelector.isLive}
              connected={cadSelector.connected}
              onRefresh={cadSelector.onRefreshLive}
              placeholder="Vide = calque de l’axe"
            />
          </div>
        </div>
        <div className="mt-2">
          <span className={LABEL} style={{ color: 'var(--kjl-text-secondary)' }}>
            Extrémités étiquetées <span className="font-normal" style={{ color: 'var(--kjl-text-muted)' }}>(V : Gauche/Droite · H : Haut/Bas · I : Début/Fin)</span>
          </span>
          <div className="grid grid-cols-3 gap-1 mt-1">
            {([
              ['left', 'Gauche (V)'],
              ['right', 'Droite (V)'],
              ['top', 'Haut (H)'],
              ['bottom', 'Bas (H)'],
              ['start', 'Début (I)'],
              ['end', 'Fin (I)'],
            ] as Array<[keyof GridEndpointsConfig, string]>).map(([key, label]) => (
              <label
                key={key}
                className={`flex items-center gap-1 rounded border px-1.5 py-1 text-[9.5px] cursor-pointer ${
                  (key === 'start' || key === 'end') && !cfg.includeInclined ? 'opacity-45' : ''
                }`}
                style={{ background: 'var(--kjl-bg-inset)', borderColor: 'var(--kjl-border)', color: 'var(--kjl-text)' }}
              >
                <input
                  type="checkbox"
                  checked={cfg.endpoints[key]}
                  onChange={e => patchEndpoints({ [key]: e.target.checked })}
                  className="accent-cyan-400"
                />
                {label}
              </label>
            ))}
          </div>
        </div>
        <label className="flex items-start gap-1.5 mt-2 text-[10px] cursor-pointer" style={{ color: 'var(--kjl-text)' }}>
          <input
            type="checkbox"
            checked={cfg.autoCreateLayer}
            onChange={e => patchCfg({ autoCreateLayer: e.target.checked })}
            className="accent-cyan-400 mt-0.5"
          />
          <span>Créer le calque d’étiquettes s’il n’existe pas</span>
        </label>
      </section>

      {/* 4. Schémas V / H */}
      <section className="space-y-2">
        <div className="text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--kjl-text-secondary)' }}>
          Schémas de numérotation verticaux / horizontaux
        </div>
        <SchemeEditor
          title="Axes verticaux (X croissant)"
          count={countV}
          scheme={cfg.vertical}
          onChange={patch => patchScheme('vertical', patch)}
        />
        <SchemeEditor
          title="Axes horizontaux"
          count={countH}
          scheme={cfg.horizontal}
          onChange={patch => patchScheme('horizontal', patch)}
        />
        {countI > 0 && (
          <p className="text-[9.5px]" style={{ color: 'var(--kjl-text-muted)' }}>
            {countI} axe(s) incliné(s) : schéma des axes verticaux appliqué par défaut.
          </p>
        )}
      </section>

      {/* 5. Aperçu Dry-Run */}
      <section className={CARD} style={{ background: 'var(--kjl-bg-elevated)', borderColor: 'var(--kjl-border)' }}>
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <span className="text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1" style={{ color: 'var(--kjl-text-secondary)' }}>
            <Sparkles size={11} style={{ color: 'var(--kjl-accent)' }} /> Aperçu Dry-Run ({totalAxes} axe{totalAxes > 1 ? 's' : ''})
          </span>
          {alertsCount > 0 && (
            <span className="inline-flex items-center gap-1 text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
              <AlertTriangle size={10} /> {alertsCount} alerte{alertsCount > 1 ? 's' : ''}
            </span>
          )}
        </div>
        {selection.length === 0 ? (
          <div className="rounded-md border border-dashed px-2.5 py-3 text-[10px] text-center" style={{ borderColor: 'var(--kjl-border-strong)', color: 'var(--kjl-text-muted)' }}>
            Aucune sélection en amont. Lancez la <strong>sélection interactive AutoCAD</strong> (ou le workflow) puis relancez l’aperçu pour voir le tableau récapitulatif.
            Les schémas et la prévisualisation 3+3 restent actifs ci-dessus.
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 mb-2 text-[9.5px]">
              <div className="rounded border px-1.5 py-1" style={{ background: 'var(--kjl-bg-inset)', borderColor: 'var(--kjl-border)' }}>
                <div style={{ color: 'var(--kjl-text-muted)' }}>Axes retenus</div>
                <div className="font-bold font-mono" style={{ color: 'var(--kjl-text-strong)' }}>{plan.summary.axesCount} / {plan.summary.totalSelected}</div>
              </div>
              <div className="rounded border px-1.5 py-1" style={{ background: 'var(--kjl-bg-inset)', borderColor: 'var(--kjl-border)' }}>
                <div style={{ color: 'var(--kjl-text-muted)' }}>Insertions</div>
                <div className="font-bold font-mono text-cyan-300">{plan.summary.tagsToInsert}</div>
              </div>
              <div className="rounded border px-1.5 py-1" style={{ background: 'var(--kjl-bg-inset)', borderColor: 'var(--kjl-border)' }}>
                <div style={{ color: 'var(--kjl-text-muted)' }}>Mises à jour</div>
                <div className="font-bold font-mono text-emerald-300">{plan.summary.tagsToUpdate}</div>
              </div>
              <div className="rounded border px-1.5 py-1" style={{ background: 'var(--kjl-bg-inset)', borderColor: 'var(--kjl-border)' }}>
                <div style={{ color: 'var(--kjl-text-muted)' }}>Remplacements</div>
                <div className="font-bold font-mono text-pink-300">{plan.summary.tagsToReplace}</div>
              </div>
            </div>
            {plan.warnings.length > 0 && (
              <div className="mb-2 space-y-1">
                {plan.warnings.map((w, i) => (
                  <div key={i} className={`flex items-start gap-1 text-[9.5px] leading-snug rounded px-1.5 py-1 border ${hasBlockingIssues ? 'border-rose-500/35 bg-rose-500/10 text-rose-300' : 'border-amber-500/35 bg-amber-500/10 text-amber-300'}`}>
                    <AlertTriangle size={10} className="shrink-0 mt-0.5" />
                    <span>{alertLabel(w)}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="overflow-auto rounded border max-h-[280px]" style={{ borderColor: 'var(--kjl-border)', background: 'var(--kjl-bg-inset)' }}>
              <table className="w-full text-[9.5px] border-collapse min-w-[720px]">
                <thead className="sticky top-0" style={{ background: 'var(--kjl-bg-elevated)', color: 'var(--kjl-text-secondary)' }}>
                  <tr>
                    <th className="text-left px-1.5 py-1 font-bold">Exclure</th>
                    <th className="text-left px-1.5 py-1 font-bold">Entité</th>
                    <th className="text-left px-1.5 py-1 font-bold">Calque</th>
                    <th className="text-left px-1.5 py-1 font-bold">Orient.</th>
                    <th className="text-right px-1.5 py-1 font-bold">Coord. tri</th>
                    <th className="text-left px-1.5 py-1 font-bold">Ancien → Nouveau tag</th>
                    <th className="text-left px-1.5 py-1 font-bold">Action</th>
                    <th className="text-left px-1.5 py-1 font-bold">Statut / Alerte</th>
                    <th className="text-center px-1.5 py-1 font-bold">Ordre</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.axes.map((row, idx) => {
                    const prev = plan.axes[idx - 1];
                    const next = plan.axes[idx + 1];
                    const canUp = Boolean(prev && prev.orientation === row.orientation);
                    const canDown = Boolean(next && next.orientation === row.orientation);
                    return (
                      <tr
                        key={row.id}
                        className={row.excluded ? 'opacity-45' : ''}
                        style={{ borderTop: '1px solid var(--kjl-border)', color: 'var(--kjl-text)' }}
                      >
                        <td className="px-1.5 py-1">
                          <input
                            type="checkbox"
                            checked={row.excluded}
                            onChange={() => toggleExcluded(row.id)}
                            className="accent-rose-400"
                            title="Exclure cet axe de la renumérotation (la séquence saute son libellé)"
                          />
                        </td>
                        <td className="px-1.5 py-1 font-mono" title={`Handle ${row.handle}`}>{row.handle}</td>
                        <td className="px-1.5 py-1 truncate max-w-[90px]" title={row.layer}>{row.layer}</td>
                        <td className="px-1.5 py-1 whitespace-nowrap">{row.orientationLabel}</td>
                        <td className="px-1.5 py-1 text-right font-mono">{row.sortCoord}</td>
                        <td className="px-1.5 py-1 font-mono whitespace-nowrap">
                          <span style={{ color: 'var(--kjl-text-muted)' }}>{row.oldTag || '—'}</span>
                          <span style={{ color: 'var(--kjl-text-muted)' }}> → </span>
                          <span className="font-bold" style={{ color: 'var(--kjl-accent)' }}>{row.newTag || '—'}</span>
                        </td>
                        <td className="px-1.5 py-1 whitespace-nowrap">{row.actionLabel}</td>
                        <td className="px-1.5 py-1">
                          <div className="leading-tight">{row.status}</div>
                          {row.alerts.length > 0 && (
                            <div className="text-[9px] font-semibold text-amber-300 leading-tight">
                              {row.alerts.map(alertLabel).join(', ')}
                            </div>
                          )}
                        </td>
                        <td className="px-1.5 py-1">
                          <div className="flex items-center justify-center gap-0.5">
                            <button
                              type="button"
                              disabled={!canUp}
                              onClick={() => reorderAxis(idx, -1)}
                              title="Monter cet axe dans l’ordre de numérotation"
                              className="p-0.5 rounded border disabled:opacity-25 hover:bg-cyan-500/15 border-transparent hover:border-cyan-500/35"
                              style={{ color: 'var(--kjl-text-secondary)' }}
                            >
                              <ArrowUp size={11} />
                            </button>
                            <button
                              type="button"
                              disabled={!canDown}
                              onClick={() => reorderAxis(idx, 1)}
                              title="Descendre cet axe dans l’ordre de numérotation"
                              className="p-0.5 rounded border disabled:opacity-25 hover:bg-cyan-500/15 border-transparent hover:border-cyan-500/35"
                              style={{ color: 'var(--kjl-text-secondary)' }}
                            >
                              <ArrowDown size={11} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {plan.axes.length === 0 && (
                    <tr>
                      <td colSpan={9} className="px-2 py-3 text-center" style={{ color: 'var(--kjl-text-muted)' }}>
                        Aucun axe retenu avec le filtre actuel.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              <button
                type="button"
                onClick={exportCsv}
                disabled={!rowsToExport.length}
                title="Exporter le tableau récapitulatif au format CSV (séparateur ;)"
                className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded border border-emerald-500/35 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40"
              >
                <FileSpreadsheet size={11} /> Export CSV
              </button>
              <button
                type="button"
                onClick={exportJson}
                title="Exporter le rapport QA/QC structuré au format JSON"
                className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded border border-cyan-500/35 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25 disabled:opacity-40"
              >
                <FileJson size={11} /> Export JSON
              </button>
              <span className="text-[9px] font-mono ml-auto" style={{ color: 'var(--kjl-text-muted)' }}>
                CSV {rowsToExport.length} ligne(s)
              </span>
            </div>
          </>
        )}
      </section>

      {/* 6. Résultat dernière exécution */}
      {outputStatus && (
        <section className={CARD} style={{ background: 'var(--kjl-bg-elevated)', borderColor: 'var(--kjl-border)' }}>
          <div className="text-[10px] font-black uppercase tracking-wider mb-1.5 inline-flex items-center gap-1" style={{ color: 'var(--kjl-text-secondary)' }}>
            <CheckCircle2 size={11} style={{ color: 'var(--kjl-accent)' }} /> Dernière exécution
          </div>
          <div className="rounded-md border px-2 py-1.5 text-[10px] leading-snug font-semibold" style={{ background: 'var(--kjl-bg-inset)', borderColor: 'var(--kjl-border)', color: 'var(--kjl-text)' }}>
            {outputStatus}
          </div>
          {outputSummary && (
            <div className="grid grid-cols-3 gap-1 mt-1.5 text-[9.5px]">
              <div className="rounded border px-1.5 py-1" style={{ background: 'var(--kjl-bg-inset)', borderColor: 'var(--kjl-border)' }}>
                <span style={{ color: 'var(--kjl-text-muted)' }}>Axes : </span>
                <span className="font-mono font-bold">{outputSummary.axesCount ?? 0}</span>
              </div>
              <div className="rounded border px-1.5 py-1" style={{ background: 'var(--kjl-bg-inset)', borderColor: 'var(--kjl-border)' }}>
                <span style={{ color: 'var(--kjl-text-muted)' }}>Alertes : </span>
                <span className="font-mono font-bold">{outputSummary.alerts ?? 0}</span>
              </div>
              <div className="rounded border px-1.5 py-1" style={{ background: 'var(--kjl-bg-inset)', borderColor: 'var(--kjl-border)' }}>
                <span style={{ color: 'var(--kjl-text-muted)' }}>Ignorés : </span>
                <span className="font-mono font-bold">{outputSummary.tagsIgnored ?? 0}</span>
              </div>
            </div>
          )}
          {outputRows.length > 0 && (
            <details className="mt-1.5">
              <summary className="text-[10px] font-bold cursor-pointer" style={{ color: 'var(--kjl-accent)' }}>
                Voir le tableau d’exécution ({outputRows.length} ligne{outputRows.length > 1 ? 's' : ''})
              </summary>
              <div className="overflow-auto rounded border max-h-[200px] mt-1" style={{ borderColor: 'var(--kjl-border)', background: 'var(--kjl-bg-inset)' }}>
                <table className="w-full text-[9px] border-collapse min-w-[640px]">
                  <thead className="sticky top-0" style={{ background: 'var(--kjl-bg-elevated)', color: 'var(--kjl-text-secondary)' }}>
                    <tr>
                      {Object.keys(outputRows[0] || {}).map(k => <th key={k} className="text-left px-1.5 py-1 font-bold">{k}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {outputRows.map((r, i) => (
                      <tr key={i} style={{ borderTop: '1px solid var(--kjl-border)', color: 'var(--kjl-text)' }}>
                        {Object.keys(outputRows[0] || {}).map(k => (
                          <td key={k} className="px-1.5 py-0.5 whitespace-nowrap">{String(r[k] ?? '—')}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </section>
      )}

      {/* 7. Avancé : overrides JSON + profil */}
      <section className={CARD} style={{ background: 'var(--kjl-bg-elevated)', borderColor: 'var(--kjl-border)' }}>
        <div className="flex items-center justify-between gap-2 mb-1">
          <span className="text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1" style={{ color: 'var(--kjl-text-secondary)' }}>
            <ListOrdered size={11} /> Réglages avancés &amp; profil
          </span>
          <span className="inline-flex items-center gap-1 text-[9px] font-bold text-emerald-300" title="Profil enregistré automatiquement dans le navigateur (localStorage assaini)">
            <ShieldCheck size={10} /> Profil persistant
          </span>
        </div>
        <details>
          <summary className="text-[10px] font-semibold cursor-pointer" style={{ color: 'var(--kjl-accent)' }}>
            Réordonnancement / exclusions / libellés manuels (JSON)
          </summary>
          <textarea
            rows={4}
            spellCheck={false}
            className={INP + ' mt-1 font-mono !text-[9.5px] leading-relaxed'}
            value={cfg.overridesJson}
            onChange={e => patchCfg({ overridesJson: e.target.value })}
            title="Format : { &quot;exclude&quot;: [handles], &quot;order&quot;: [handles], &quot;labels&quot;: { &quot;handle&quot;: &quot;Libellé&quot; } }"
          />
          <p className={HINT} style={{ color: 'var(--kjl-text-muted)' }}>
            Exemple : {'{"exclude":["1A2"],"order":["1A3","1A1"],"labels":{"1A4":"P1"}}'} — les libellés manuels ne consomment pas la séquence automatique.
          </p>
        </details>
        <div className="flex flex-wrap gap-1.5 mt-2">
          <button
            type="button"
            onClick={rememberProfile}
            title="Mémoriser ce profil pour le prochain lancement du template"
            className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded border border-cyan-500/35 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25"
          >
            <Save size={11} /> Mémoriser le profil
          </button>
          <button
            type="button"
            onClick={resetProfile}
            title="Réinitialiser tous les paramètres du template aux valeurs par défaut"
            className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded border border-slate-600/50 bg-slate-800/50 hover:bg-slate-700/60"
            style={{ color: 'var(--kjl-text-secondary)' }}
          >
            <RotateCcw size={11} /> Réinitialiser
          </button>
          <span className="inline-flex items-center gap-1 text-[9px] ml-auto" style={{ color: 'var(--kjl-text-muted)' }}>
            <Download size={10} /> Exports QA/QC
          </span>
        </div>
      </section>
    </div>
  );
}
