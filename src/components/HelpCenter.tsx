import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Clock,
  Compass,
  Filter,
  Keyboard,
  Loader2,
  Play,
  RotateCcw,
  Search,
  Wrench,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  HELP_GUIDES,
  HELP_SHORTCUTS,
  HELP_STATUS_BADGES,
  HELP_SYNC_STATES,
  HELP_TOURS,
  HELP_TROUBLESHOOT,
  type HelpActionId,
  type HelpProgress,
  type HelpSectionId,
  type HelpShortcut,
} from '../help/helpData';
import {
  hasWildcard,
  matchesAnyCadPattern,
  splitPatterns,
  type CadTargetOption,
} from '../utils/cadPattern';

interface HelpCenterProps {
  initialSection?: HelpSectionId;
  initialGuideId?: string;
  progress: HelpProgress;
  onToggleGuideRead: (guideId: string) => void;
  onResetProgress: () => void;
  onAction: (action: HelpActionId) => void;
  onClose: () => void;
  layerOptions: CadTargetOption[];
  blockOptions: CadTargetOption[];
  typeOptions: CadTargetOption[];
  markOptions: CadTargetOption[];
  isLiveConnected: boolean;
  activeDocName: string;
}

const NAV_ITEMS: { id: HelpSectionId; label: string; icon: typeof BookOpen }[] = [
  { id: 'guides', label: 'Guides', icon: BookOpen },
  { id: 'wildcards', label: 'Testeur * ?', icon: Filter },
  { id: 'statuses', label: 'Statuts & Sync', icon: CircleDot },
  { id: 'tours', label: 'Visites guidées', icon: Compass },
  { id: 'shortcuts', label: 'Raccourcis', icon: Keyboard },
  { id: 'troubleshoot', label: 'Dépannage', icon: Wrench },
];

type TesterTarget = 'layers' | 'blocks' | 'types' | 'marks';

const TESTER_PRESETS: Record<TesterTarget, string[]> = {
  layers: ['PT-*', '*-STRUCT', '*E*', '0, ARCHI'],
  blocks: ['PT-*', '*_A1', '*PORTE*', 'COL-?'],
  types: ['*POLY*', 'TEXT, MTEXT', 'INSERT', 'LINE, ARC'],
  marks: ['PT-*', '*-01', 'A*', 'M-??'],
};

const SHORTCUT_GROUPS: ('Tous' | HelpShortcut['group'])[] = [
  'Tous',
  'Navigation',
  'Édition',
  'Exécution',
  'Outils',
];

function tourActionId(tourId: string): HelpActionId {
  if (tourId === 'welcome') return 'start-tour-welcome';
  if (tourId === 'live-bridge') return 'start-tour-live';
  if (tourId === 'smart') return 'start-tour-smart';
  return 'start-tour-debug';
}

function StatusIcon({ statusKey }: { statusKey: string }) {
  if (statusKey === 'running') return <Loader2 size={9} className="animate-spin shrink-0" />;
  if (statusKey === 'success') return <CheckCircle2 size={9} className="shrink-0" />;
  if (statusKey === 'warning') return <AlertTriangle size={9} className="shrink-0" />;
  if (statusKey === 'error') return <XCircle size={9} className="shrink-0" />;
  if (statusKey === 'paused') return <CircleDot size={9} className="shrink-0" />;
  if (statusKey === 'waiting') return <Clock size={9} className="shrink-0" />;
  if (statusKey === 'receiving') return <Zap size={9} className="shrink-0" />;
  return <Play size={8} className="shrink-0" />;
}

export function HelpCenter({
  initialSection = 'guides',
  initialGuideId,
  progress,
  onToggleGuideRead,
  onResetProgress,
  onAction,
  onClose,
  layerOptions,
  blockOptions,
  typeOptions,
  markOptions,
  isLiveConnected,
  activeDocName,
}: HelpCenterProps) {
  const [section, setSection] = useState<HelpSectionId>(initialSection);
  const [query, setQuery] = useState('');
  const [activeGuideId, setActiveGuideId] = useState<string>(initialGuideId || HELP_GUIDES[0].id);
  const [shortcutGroup, setShortcutGroup] = useState<'Tous' | HelpShortcut['group']>('Tous');
  const [openIssueId, setOpenIssueId] = useState<string>(HELP_TROUBLESHOOT[0].id);
  const [testerTarget, setTesterTarget] = useState<TesterTarget>('layers');
  const [testerPattern, setTesterPattern] = useState('PT-*');
  const [selectedStatusKey, setSelectedStatusKey] = useState<string>('idle');
  const [selectedSyncKey, setSelectedSyncKey] = useState<'demo' | 'offline' | 'connected' | 'live' | 'syncing'>('live');
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    if (initialGuideId) setActiveGuideId(initialGuideId);
  }, [initialGuideId]);

  useEffect(() => {
    const t = window.setTimeout(() => searchRef.current?.focus(), 40);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === '/' && document.activeElement !== searchRef.current) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
          e.preventDefault();
          searchRef.current?.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [onClose]);

  const q = query.trim().toLowerCase();

  const filteredGuides = useMemo(() => {
    if (!q) return HELP_GUIDES;
    return HELP_GUIDES.filter(g =>
      g.title.toLowerCase().includes(q)
      || g.summary.toLowerCase().includes(q)
      || g.category.toLowerCase().includes(q)
      || g.keywords.some(k => k.includes(q))
      || (g.tip ? g.tip.toLowerCase().includes(q) : false)
      || g.steps.some(s => s.title.toLowerCase().includes(q) || s.body.toLowerCase().includes(q)),
    );
  }, [q]);

  const filteredShortcuts = useMemo(() => {
    return HELP_SHORTCUTS.filter(s => {
      if (shortcutGroup !== 'Tous' && s.group !== shortcutGroup) return false;
      if (!q) return true;
      return s.label.toLowerCase().includes(q)
        || s.detail.toLowerCase().includes(q)
        || s.keys.join(' ').toLowerCase().includes(q);
    });
  }, [q, shortcutGroup]);

  const filteredIssues = useMemo(() => {
    if (!q) return HELP_TROUBLESHOOT;
    return HELP_TROUBLESHOOT.filter(item =>
      item.symptom.toLowerCase().includes(q)
      || item.cause.toLowerCase().includes(q)
      || item.checks.some(c => c.toLowerCase().includes(q)),
    );
  }, [q]);

  const filteredStatuses = useMemo(() => {
    if (!q) return HELP_STATUS_BADGES;
    return HELP_STATUS_BADGES.filter(s =>
      s.label.toLowerCase().includes(q)
      || s.description.toLowerCase().includes(q)
      || s.actionHint.toLowerCase().includes(q),
    );
  }, [q]);

  const activeGuide = useMemo(() => {
    const match = filteredGuides.find(g => g.id === activeGuideId);
    return match || filteredGuides[0] || HELP_GUIDES[0];
  }, [activeGuideId, filteredGuides]);

  const testerOptions = useMemo(() => {
    if (testerTarget === 'blocks') return blockOptions;
    if (testerTarget === 'types') return typeOptions;
    if (testerTarget === 'marks') return markOptions;
    return layerOptions;
  }, [testerTarget, blockOptions, typeOptions, markOptions, layerOptions]);

  const testerResults = useMemo(() => {
    const parts = splitPatterns(testerPattern);
    const matches = testerPattern.trim()
      ? testerOptions.filter(opt => matchesAnyCadPattern(opt.name, testerPattern, { defaultMode: 'exact' }))
      : [];
    const usesWildcard = hasWildcard(testerPattern);
    return { parts, matches, usesWildcard };
  }, [testerOptions, testerPattern]);

  const totalRead = progress.readGuides.filter(id => HELP_GUIDES.some(g => g.id === id)).length;
  const totalToursDone = progress.completedTours.filter(id => HELP_TOURS.some(t => t.id === id)).length;
  const readSet = useMemo(() => new Set(progress.readGuides), [progress.readGuides]);
  const tourDoneSet = useMemo(() => new Set(progress.completedTours), [progress.completedTours]);

  const selectedStatus = HELP_STATUS_BADGES.find(s => s.key === selectedStatusKey) || HELP_STATUS_BADGES[0];
  const selectedSync = HELP_SYNC_STATES.find(s => s.key === selectedSyncKey) || HELP_SYNC_STATES[0];

  const handleActionClick = (actionId: HelpActionId) => {
    onClose();
    onAction(actionId);
  };

  return (
    <div
      className="kjl-backdrop fixed inset-0 z-[65] flex items-center justify-center p-3 sm:p-6 bg-black/65 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Centre d’aide KJL AutoCAD Studio"
    >
      <div
        className="kjl-modal-panel kjl-help-shell w-full max-w-[1040px] h-[min(700px,88vh)] rounded-2xl flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Top bar */}
        <header className="kjl-help-header shrink-0 flex items-center justify-between gap-4 px-5 py-3.5 border-b border-[var(--kjl-border)]">
          <div className="min-w-0">
            <h2 className="font-display text-[16px] font-semibold tracking-tight text-[var(--kjl-text-strong)] leading-tight whitespace-nowrap">
              Centre d’aide
            </h2>
            <p className="mt-0.5 text-[11.5px] text-[var(--kjl-text-muted)] tabular-nums truncate">
              {totalRead}/{HELP_GUIDES.length} guides lus · {totalToursDone}/{HELP_TOURS.length} visites terminées · F1 ou ?
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <div className="relative w-48 sm:w-64">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--kjl-text-muted)] pointer-events-none" />
              <input
                ref={searchRef}
                data-help-search="1"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Rechercher un guide, miner, joker, F9…"
                className="kjl-help-input w-full pl-8 pr-7 py-1.5 rounded-lg text-[12px] outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Effacer la recherche"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--kjl-text-muted)] hover:text-[var(--kjl-text-strong)]"
                >
                  <X size={12} />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer le centre d’aide"
              title="Fermer (Échap)"
              className="p-2 rounded-lg text-[var(--kjl-text-muted)] hover:text-[var(--kjl-text-strong)] hover:bg-[var(--kjl-bg-elevated)] transition-colors shrink-0"
            >
              <X size={16} />
            </button>
          </div>
        </header>

        {/* Main 2-column body */}
        <div className="flex-1 flex flex-col md:flex-row min-h-0">
          {/* Left Navigation Rail */}
          <nav
            aria-label="Sections d’aide"
            className="kjl-help-rail shrink-0 md:w-[216px] flex md:flex-col gap-0.5 p-2.5 border-b md:border-b-0 md:border-r border-[var(--kjl-border)] overflow-x-auto md:overflow-y-auto"
          >
            {NAV_ITEMS.map(item => {
              const Icon = item.icon;
              const active = section === item.id;
              const count = q
                ? item.id === 'guides'
                  ? filteredGuides.length
                  : item.id === 'shortcuts'
                    ? filteredShortcuts.length
                    : item.id === 'troubleshoot'
                      ? filteredIssues.length
                      : item.id === 'statuses'
                        ? filteredStatuses.length
                        : null
                : null;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`kjl-help-nav-btn flex items-center gap-2.5 px-3 py-2 rounded-lg text-[12.5px] font-medium whitespace-nowrap shrink-0 transition-colors text-left ${
                    active ? 'is-active' : ''
                  }`}
                >
                  <Icon size={14} className="shrink-0" />
                  <span className="flex-1">{item.label}</span>
                  {count !== null && (
                    <span className="text-[10.5px] font-mono tabular-nums opacity-70">{count}</span>
                  )}
                </button>
              );
            })}

            <div className="hidden md:block flex-1" />

            <div className="hidden md:block pt-3 mt-2 border-t border-[var(--kjl-border-subtle)] px-2 pb-1 space-y-2.5">
              <div>
                <div className="flex items-center justify-between text-[11px] text-[var(--kjl-text-muted)] tabular-nums">
                  <span>Progression</span>
                  <span>{Math.round((totalRead / HELP_GUIDES.length) * 100)}%</span>
                </div>
                <div className="mt-1.5 h-1 rounded-full overflow-hidden bg-[var(--kjl-bg-elevated)]">
                  <div
                    className="h-full rounded-full transition-transform duration-200 origin-left"
                    style={{
                      background: 'var(--kjl-accent)',
                      transform: `scaleX(${HELP_GUIDES.length ? totalRead / HELP_GUIDES.length : 0})`,
                    }}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleActionClick('start-tour-welcome')}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-[11.5px] font-semibold transition-opacity hover:opacity-90 whitespace-nowrap"
                style={{ background: 'var(--kjl-accent)', color: 'var(--kjl-accent-ink)' }}
              >
                <Compass size={13} />
                Lancer la visite
              </button>
              {(totalRead > 0 || totalToursDone > 0) && (
                <button
                  type="button"
                  onClick={onResetProgress}
                  className="w-full inline-flex items-center justify-center gap-1 py-1 text-[11px] text-[var(--kjl-text-muted)] hover:text-[var(--kjl-text-strong)] transition-colors"
                >
                  <RotateCcw size={11} />
                  Réinitialiser le suivi
                </button>
              )}
            </div>
          </nav>

          {/* Right Content Viewport */}
          <div className="flex-1 min-w-0 overflow-y-auto p-5 sm:p-6">
            {/* ---------- GUIDES ---------- */}
            {section === 'guides' && (
              <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-6 items-start">
                <div className="space-y-1">
                  <div className="px-2 pb-1.5 text-[11px] font-medium text-[var(--kjl-text-muted)]">
                    Chapitres ({filteredGuides.length})
                  </div>
                  {filteredGuides.length === 0 && (
                    <div className="px-2 py-4 text-[12px] text-[var(--kjl-text-muted)]">
                      Aucun guide ne correspond à « {query} ».
                    </div>
                  )}
                  {filteredGuides.map((g, idx) => {
                    const isActive = activeGuide?.id === g.id;
                    const isRead = readSet.has(g.id);
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setActiveGuideId(g.id)}
                        className={`kjl-help-list-item w-full text-left px-3 py-2.5 rounded-lg transition-colors ${
                          isActive ? 'is-active' : ''
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-[12.5px] font-medium text-[var(--kjl-text-strong)] leading-snug">
                            <span className="font-mono text-[11px] text-[var(--kjl-text-muted)] tabular-nums mr-1.5">
                              {String(idx + 1).padStart(2, '0')}.
                            </span>
                            {g.title}
                          </span>
                          {isRead && <Check size={13} className="text-emerald-400 shrink-0 mt-0.5" />}
                        </div>
                        <div className="mt-0.5 pl-6 text-[11px] text-[var(--kjl-text-muted)]">
                          {g.category} · {g.readTime}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {activeGuide && (
                  <article className="min-w-0 max-w-[64ch]">
                    <div className="text-[12px] text-[var(--kjl-text-muted)]">
                      {activeGuide.category} · {activeGuide.readTime}
                    </div>
                    <h3 className="mt-1 font-display text-[22px] font-semibold tracking-tight text-[var(--kjl-text-strong)] leading-snug">
                      {activeGuide.title}
                    </h3>
                    <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--kjl-text-secondary)]">
                      {activeGuide.summary}
                    </p>

                    <div className="mt-6 space-y-5">
                      {activeGuide.steps.map((st, idx) => (
                        <div key={st.title} className="flex gap-3.5 pb-5 border-b border-[var(--kjl-border-subtle)] last:border-b-0 last:pb-0">
                          <span className="w-6 h-6 rounded-full border border-[var(--kjl-border-strong)] flex items-center justify-center text-[11px] font-mono tabular-nums text-[var(--kjl-text-secondary)] shrink-0 mt-0.5">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <h4 className="text-[13.5px] font-semibold text-[var(--kjl-text-strong)]">
                              {st.title}
                            </h4>
                            <p className="mt-1 text-[13px] leading-relaxed text-[var(--kjl-text-secondary)]">
                              {st.body}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>

                    {activeGuide.tip && (
                      <div className="mt-6 rounded-xl border border-[var(--kjl-border)] bg-[var(--kjl-bg-inset)] px-4 py-3 text-[12.5px] leading-relaxed text-[var(--kjl-text-secondary)]">
                        <span className="font-semibold text-[var(--kjl-text-strong)]">Astuce : </span>
                        {activeGuide.tip}
                      </div>
                    )}

                    <div className="mt-6 pt-4 border-t border-[var(--kjl-border)] flex flex-wrap items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => onToggleGuideRead(activeGuide.id)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-[12px] font-medium border transition-colors whitespace-nowrap ${
                          readSet.has(activeGuide.id)
                            ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-400'
                            : 'border-[var(--kjl-border-strong)] text-[var(--kjl-text)] hover:bg-[var(--kjl-bg-elevated)]'
                        }`}
                      >
                        <Check size={13} />
                        {readSet.has(activeGuide.id) ? 'Marqué comme lu' : 'Marquer comme lu'}
                      </button>

                      {activeGuide.action && (
                        <button
                          type="button"
                          onClick={() => handleActionClick(activeGuide.action!.id)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-[12px] font-semibold transition-opacity hover:opacity-90 whitespace-nowrap"
                          style={{ background: 'var(--kjl-accent)', color: 'var(--kjl-accent-ink)' }}
                        >
                          {activeGuide.action.label}
                          <ArrowRight size={13} />
                        </button>
                      )}
                    </div>
                  </article>
                )}
              </div>
            )}

            {/* ---------- LIVE WILDCARD TESTER ---------- */}
            {section === 'wildcards' && (
              <div className="max-w-[700px] space-y-5">
                <div>
                  <h3 className="font-display text-[20px] font-semibold tracking-tight text-[var(--kjl-text-strong)]">
                    Testeur interactif de motifs AutoCAD (* ?)
                  </h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--kjl-text-secondary)]">
                    Testez un préfixe, suffixe, motif joker (<code className="font-mono text-[var(--kjl-accent)]">*</code> ou <code className="font-mono text-[var(--kjl-accent)]">?</code>) ou une liste CSV sur les données réellement chargées depuis{' '}
                    <strong className="font-medium text-[var(--kjl-text-strong)]">{activeDocName}</strong>{' '}
                    ({isLiveConnected ? 'AutoCAD Live' : 'démo locale'}).
                  </p>
                </div>

                {/* Target switcher */}
                <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[var(--kjl-bg-inset)] border border-[var(--kjl-border)] w-fit">
                  {([
                    ['layers', `Calques (${layerOptions.length})`],
                    ['blocks', `Blocs (${blockOptions.length})`],
                    ['types', `Types DXF (${typeOptions.length})`],
                    ['marks', `Attributs MARK (${markOptions.length})`],
                  ] as [TesterTarget, string][]).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setTesterTarget(id);
                        setTesterPattern(TESTER_PRESETS[id][0]);
                      }}
                      className={`px-3 py-1.5 rounded-md text-[12px] font-medium tabular-nums transition-colors whitespace-nowrap ${
                        testerTarget === id
                          ? 'bg-[var(--kjl-bg-elevated)] text-[var(--kjl-text-strong)] shadow-sm'
                          : 'text-[var(--kjl-text-muted)] hover:text-[var(--kjl-text-strong)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Pattern input */}
                <div className="space-y-2.5">
                  <label className="block text-[12px] font-medium text-[var(--kjl-text-secondary)]">
                    Motif ou liste séparée par des virgules
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      value={testerPattern}
                      onChange={e => setTesterPattern(e.target.value)}
                      placeholder="Ex. PT-*, *-STRUCT, *n*, A, B"
                      className="kjl-help-input flex-1 px-3 py-2 rounded-lg font-mono text-[13px] outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setTesterPattern('')}
                      className="px-3 py-2 rounded-lg text-[12px] font-medium border border-[var(--kjl-border)] text-[var(--kjl-text-secondary)] hover:bg-[var(--kjl-bg-elevated)] whitespace-nowrap"
                    >
                      Effacer
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                    <span className="text-[var(--kjl-text-muted)] mr-1">Exemples :</span>
                    {TESTER_PRESETS[testerTarget].map(ex => (
                      <button
                        key={ex}
                        type="button"
                        onClick={() => setTesterPattern(ex)}
                        className={`px-2 py-1 rounded-md font-mono text-[11px] border transition-colors ${
                          testerPattern === ex
                            ? 'border-[var(--kjl-accent)] text-[var(--kjl-accent)] bg-[var(--kjl-accent-soft)]'
                            : 'border-[var(--kjl-border)] text-[var(--kjl-text-secondary)] hover:bg-[var(--kjl-bg-elevated)]'
                        }`}
                      >
                        {ex}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Summary line */}
                <div className="pt-2 border-t border-[var(--kjl-border-subtle)] flex flex-wrap items-center justify-between gap-2 text-[12px] tabular-nums">
                  <span className="text-[var(--kjl-text-strong)] font-medium">
                    {testerResults.matches.length} correspondance{testerResults.matches.length > 1 ? 's' : ''} sur {testerOptions.length}
                  </span>
                  <span className="text-[var(--kjl-text-muted)]">
                    {testerResults.parts.length} motif{testerResults.parts.length > 1 ? 's' : ''} · {testerResults.usesWildcard ? 'Joker * / ? actif' : 'Correspondance exacte'}
                  </span>
                </div>

                {/* Live match table */}
                <div className="rounded-xl border border-[var(--kjl-border)] overflow-hidden">
                  {testerOptions.length === 0 ? (
                    <div className="p-5 text-[12.5px] text-[var(--kjl-text-muted)] text-center">
                      Aucune donnée chargée pour cette catégorie dans le document actif.
                    </div>
                  ) : testerResults.matches.length === 0 ? (
                    <div className="p-5 text-[12.5px] text-[var(--kjl-text-muted)] text-center">
                      Aucun élément ne correspond à « {testerPattern || ' '} ». Essayez un joker comme <code className="font-mono text-[var(--kjl-accent)]">*{testerPattern.trim().replace(/\*/g, '') || 'A'}*</code>.
                    </div>
                  ) : (
                    <div className="max-h-[260px] overflow-y-auto divide-y divide-[var(--kjl-border-subtle)]">
                      {testerResults.matches.map(opt => (
                        <div key={opt.name} className="flex items-center justify-between gap-3 px-3.5 py-2 text-[12.5px] hover:bg-[var(--kjl-bg-elevated)] transition-colors">
                          <span className="font-mono text-[var(--kjl-text-strong)] truncate">{opt.name}</span>
                          <span className="text-[11.5px] text-[var(--kjl-text-muted)] tabular-nums shrink-0">
                            {opt.count} occ. · {opt.source === 'autocad' ? 'AutoCAD' : opt.source === 'dwg' ? 'DWG' : opt.source === 'catalog' ? 'Catalogue' : 'Démo'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ---------- STATUSES & SYNC LEGEND ---------- */}
            {section === 'statuses' && (
              <div className="max-w-[720px] space-y-8">
                <div>
                  <h3 className="font-display text-[20px] font-semibold tracking-tight text-[var(--kjl-text-strong)]">
                    Badges d’état interactifs
                  </h3>
                  <p className="mt-1.5 text-[13px] text-[var(--kjl-text-secondary)]">
                    Cliquez sur un badge ci-dessous pour découvrir son action directe dans l’en-tête de chaque nœud.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {filteredStatuses.map(st => {
                      const active = selectedStatus.key === st.key;
                      return (
                        <button
                          key={st.key}
                          type="button"
                          data-status={st.key}
                          onClick={() => setSelectedStatusKey(st.key)}
                          className={`kjl-node-status-btn !h-7 !px-2.5 !text-[10px] ${active ? 'ring-2 ring-[var(--kjl-accent)] ring-offset-2 ring-offset-[var(--kjl-bg-surface)]' : ''}`}
                        >
                          <StatusIcon statusKey={st.key} />
                          <span>{st.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-4 rounded-xl border border-[var(--kjl-border)] bg-[var(--kjl-bg-inset)] p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13.5px] font-semibold text-[var(--kjl-text-strong)]">
                        {selectedStatus.label}
                      </span>
                      <span className="text-[11.5px] text-[var(--kjl-accent)]">
                        {selectedStatus.actionHint}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--kjl-text-secondary)]">
                      {selectedStatus.description}
                    </p>
                  </div>
                </div>

                <div className="pt-6 border-t border-[var(--kjl-border)]">
                  <h3 className="font-display text-[20px] font-semibold tracking-tight text-[var(--kjl-text-strong)]">
                    Indicateur de synchronisation temps réel
                  </h3>
                  <p className="mt-1.5 text-[13px] text-[var(--kjl-text-secondary)]">
                    Le point situé à gauche du badge reflète exclusivement l’état réel du Bridge AutoCAD sur ce nœud.
                  </p>
                  <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {HELP_SYNC_STATES.map(sync => {
                      const active = selectedSync.key === sync.key;
                      return (
                        <button
                          key={sync.key}
                          type="button"
                          onClick={() => setSelectedSyncKey(sync.key)}
                          className={`kjl-help-list-item flex items-center gap-3 px-3.5 py-2.5 rounded-xl border text-left transition-colors ${
                            active
                              ? 'border-[var(--kjl-accent)] bg-[var(--kjl-accent-soft)]'
                              : 'border-[var(--kjl-border)] hover:bg-[var(--kjl-bg-elevated)]'
                          }`}
                        >
                          <span className="kjl-sync-indicator pointer-events-none" data-sync={sync.key}>
                            <span className="kjl-sync-dot" />
                          </span>
                          <span className="min-w-0">
                            <span className="block text-[12.5px] font-semibold text-[var(--kjl-text-strong)]">
                              {sync.title}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-3 text-[12.5px] leading-relaxed text-[var(--kjl-text-secondary)]">
                    <strong className="font-semibold text-[var(--kjl-text-strong)]">{selectedSync.title} : </strong>
                    {selectedSync.description}
                  </p>
                </div>
              </div>
            )}

            {/* ---------- GUIDED TOURS ---------- */}
            {section === 'tours' && (
              <div className="max-w-[720px] space-y-5">
                <div>
                  <h3 className="font-display text-[20px] font-semibold tracking-tight text-[var(--kjl-text-strong)]">
                    Visites guidées interactives
                  </h3>
                  <p className="mt-1.5 text-[13px] text-[var(--kjl-text-secondary)]">
                    Chaque visite met en lumière les vrais contrôles de l’application étape par étape. Navigation au clavier possible (← / → / Échap).
                  </p>
                </div>

                <div className="divide-y divide-[var(--kjl-border)] border-t border-b border-[var(--kjl-border)]">
                  {HELP_TOURS.map(tour => {
                    const done = tourDoneSet.has(tour.id);
                    const actionId: HelpActionId = tourActionId(tour.id);
                    return (
                      <div key={tour.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="min-w-0">
                          <div className="text-[11.5px] text-[var(--kjl-text-muted)] tabular-nums">
                            {tour.steps.length} étapes · {tour.duration}{done ? ' · Terminée' : ''}
                          </div>
                          <h4 className="mt-0.5 text-[14.5px] font-semibold text-[var(--kjl-text-strong)]">
                            {tour.title}
                          </h4>
                          <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--kjl-text-secondary)]">
                            {tour.summary}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleActionClick(actionId)}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-[12px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                            done
                              ? 'border border-[var(--kjl-border-strong)] text-[var(--kjl-text)] hover:bg-[var(--kjl-bg-elevated)]'
                              : ''
                          }`}
                          style={done ? undefined : { background: 'var(--kjl-accent)', color: 'var(--kjl-accent-ink)' }}
                        >
                          <Compass size={13} />
                          {done ? 'Revoir' : 'Démarrer'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ---------- SHORTCUTS ---------- */}
            {section === 'shortcuts' && (
              <div className="max-w-[700px] space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-[20px] font-semibold tracking-tight text-[var(--kjl-text-strong)]">
                      Raccourcis clavier
                    </h3>
                    <p className="mt-1 text-[13px] text-[var(--kjl-text-secondary)]">
                      Actifs sur le canvas Workflow hors champs de saisie.
                    </p>
                  </div>
                  <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--kjl-bg-inset)] border border-[var(--kjl-border)]">
                    {SHORTCUT_GROUPS.map(grp => (
                      <button
                        key={grp}
                        type="button"
                        onClick={() => setShortcutGroup(grp)}
                        className={`px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                          shortcutGroup === grp
                            ? 'bg-[var(--kjl-bg-elevated)] text-[var(--kjl-text-strong)] shadow-sm'
                            : 'text-[var(--kjl-text-muted)] hover:text-[var(--kjl-text-strong)]'
                        }`}
                      >
                        {grp}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="divide-y divide-[var(--kjl-border-subtle)] border-t border-b border-[var(--kjl-border)]">
                  {filteredShortcuts.length === 0 && (
                    <div className="py-6 text-[12.5px] text-[var(--kjl-text-muted)] text-center">
                      Aucun raccourci pour « {query} ».
                    </div>
                  )}
                  {filteredShortcuts.map(sc => (
                    <div key={`${sc.group}-${sc.label}`} className="py-2.5 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-[var(--kjl-text-strong)]">
                          {sc.label}
                        </div>
                        <div className="text-[11.5px] text-[var(--kjl-text-muted)] truncate">
                          {sc.detail}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {sc.keys.map((k, idx) => (
                          <span key={`${k}-${idx}`} className="inline-flex items-center gap-1">
                            {idx > 0 && <span className="text-[10px] text-[var(--kjl-text-muted)]">+</span>}
                            <kbd className="kjl-kbd !text-[10.5px] !px-2 !py-0.5">{k}</kbd>
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ---------- TROUBLESHOOTING ---------- */}
            {section === 'troubleshoot' && (
              <div className="max-w-[720px] space-y-5">
                <div>
                  <h3 className="font-display text-[20px] font-semibold tracking-tight text-[var(--kjl-text-strong)]">
                    Dépannage rapide
                  </h3>
                  <p className="mt-1 text-[13px] text-[var(--kjl-text-secondary)]">
                    Sélectionnez un symptôme pour suivre les vérifications recommandées.
                  </p>
                </div>

                <div className="divide-y divide-[var(--kjl-border)] border-t border-b border-[var(--kjl-border)]">
                  {filteredIssues.length === 0 && (
                    <div className="py-6 text-[12.5px] text-[var(--kjl-text-muted)] text-center">
                      Aucun résultat de dépannage pour « {query} ».
                    </div>
                  )}
                  {filteredIssues.map(item => {
                    const open = openIssueId === item.id;
                    return (
                      <div key={item.id} className="py-3">
                        <button
                          type="button"
                          onClick={() => setOpenIssueId(open ? '' : item.id)}
                          aria-expanded={open}
                          className="w-full flex items-center justify-between gap-3 text-left py-1"
                        >
                          <span className="text-[13.5px] font-semibold text-[var(--kjl-text-strong)] leading-snug">
                            {item.symptom}
                          </span>
                          {open ? (
                            <ChevronDown size={15} className="text-[var(--kjl-text-muted)] shrink-0" />
                          ) : (
                            <ChevronRight size={15} className="text-[var(--kjl-text-muted)] shrink-0" />
                          )}
                        </button>
                        {open && (
                          <div className="mt-2.5 pb-1 space-y-3">
                            <p className="text-[12.5px] text-[var(--kjl-text-secondary)] leading-relaxed">
                              <strong className="font-medium text-[var(--kjl-text-strong)]">Cause probable : </strong>
                              {item.cause}
                            </p>
                            <ol className="space-y-1.5 list-decimal list-inside text-[12.5px] text-[var(--kjl-text-secondary)] leading-relaxed">
                              {item.checks.map(check => (
                                <li key={check}>{check}</li>
                              ))}
                            </ol>
                            {item.action && (
                              <button
                                type="button"
                                onClick={() => handleActionClick(item.action!.id)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-opacity hover:opacity-90"
                                style={{ background: 'var(--kjl-accent)', color: 'var(--kjl-accent-ink)' }}
                              >
                                {item.action.label}
                                <ArrowRight size={13} />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
