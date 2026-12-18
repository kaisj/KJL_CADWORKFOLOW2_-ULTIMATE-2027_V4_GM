import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Asterisk, Box, Check, ChevronDown, Layers, RefreshCw, Shapes, Tag, X } from 'lucide-react';
import {
  CadMatchMode,
  CadTargetKind,
  CadTargetOption,
  applyWildcardHelper,
  countMatchingOptions,
  filterTargetOptions,
  hasWildcard,
  isPatternOrList,
  splitPatterns,
  toggleCsvToken,
} from '../utils/cadPattern';

export interface CadTargetComboboxProps {
  kind: CadTargetKind;
  value: string;
  onChange: (next: string) => void;
  options: CadTargetOption[];
  isLive: boolean;
  connected: boolean;
  multi?: boolean;
  allowWildcards?: boolean;
  defaultMode?: CadMatchMode;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  compact?: boolean;
  onRefresh?: () => Promise<unknown>;
}

const KIND_META: Record<CadTargetKind, {
  label: string;
  singular: string;
  plural: string;
  unit: string;
  defaultPlaceholder: string;
  iconColor: string;
}> = {
  layer: {
    label: 'Calques',
    singular: 'calque',
    plural: 'calques',
    unit: 'ent.',
    defaultPlaceholder: 'Ex: STRUCTURE, PT-*, *n*…',
    iconColor: '#a3e635',
  },
  block: {
    label: 'Blocs',
    singular: 'bloc',
    plural: 'blocs',
    unit: 'réf.',
    defaultPlaceholder: 'Ex: PT-A1, PT-*, *n*…',
    iconColor: '#f472b6',
  },
  etype: {
    label: 'Types DXF',
    singular: 'type',
    plural: 'types',
    unit: 'ent.',
    defaultPlaceholder: 'Ex: INSERT, *POLY*, LINE…',
    iconColor: '#38bdf8',
  },
  mark: {
    label: 'Repères MARK',
    singular: 'repère',
    plural: 'repères',
    unit: 'ent.',
    defaultPlaceholder: 'Ex: PT-*, *101*, COL-3??…',
    iconColor: '#fde047',
  },
};

function KindIcon({ kind, size = 11 }: { kind: CadTargetKind; size?: number }) {
  const color = KIND_META[kind].iconColor;
  if (kind === 'layer') return <Layers size={size} style={{ color }} />;
  if (kind === 'block') return <Box size={size} style={{ color }} />;
  if (kind === 'etype') return <Shapes size={size} style={{ color }} />;
  return <Tag size={size} style={{ color }} />;
}

export function CadTargetCombobox({
  kind,
  value,
  onChange,
  options,
  isLive,
  connected,
  multi = false,
  allowWildcards = true,
  defaultMode = 'exact',
  disabled = false,
  placeholder,
  className = '',
  compact = false,
  onRefresh,
}: CadTargetComboboxProps) {
  const meta = KIND_META[kind];
  const anchorRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [isFiltering, setIsFiltering] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const [refreshing, setRefreshing] = useState(false);
  const [menuPos, setMenuPos] = useState<{ left: number; top: number; width: number; maxH: number; openUp: boolean }>({
    left: 0,
    top: 0,
    width: 260,
    maxH: 250,
    openUp: false,
  });

  const trimmed = value.trim();
  const usesWildcard = allowWildcards && hasWildcard(trimmed);
  const usesPatternOrList = (allowWildcards && isPatternOrList(trimmed)) || (multi && trimmed.includes(','));

  const filtered = useMemo(
    () => (isFiltering ? filterTargetOptions(options, value, { multi, defaultMode }) : options),
    [options, isFiltering, value, multi, defaultMode],
  );

  const matchStats = useMemo(
    () => countMatchingOptions(options, trimmed, defaultMode),
    [options, trimmed, defaultMode],
  );

  const selectedTokensLower = useMemo(
    () => new Set(splitPatterns(trimmed).map(t => t.toLowerCase())),
    [trimmed],
  );

  const matchedExact = useMemo(
    () => (!multi && !usesWildcard && trimmed ? options.find(o => o.name.toLowerCase() === trimmed.toLowerCase()) : undefined),
    [options, multi, usesWildcard, trimmed],
  );

  const hasExactMatch = Boolean(matchedExact);

  const matchedNameSet = useMemo(
    () => new Set(matchStats.matchedOptions.map(o => o.name.toLowerCase())),
    [matchStats.matchedOptions],
  );

  const updateMenuPosition = () => {
    const el = anchorRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const minW = compact ? 250 : 240;
    const width = Math.max(rect.width, minW);
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUp = spaceBelow < 210 && spaceAbove > spaceBelow;
    const maxH = Math.max(140, Math.min(260, openUp ? spaceAbove - 58 : spaceBelow - 58));
    setMenuPos({
      left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      top: openUp ? rect.top - 4 : rect.bottom + 4,
      width,
      maxH,
      openUp,
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updateMenuPosition();
  }, [open, filtered.length, value]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (ev: MouseEvent) => {
      const target = ev.target as Node | null;
      if (!target) return;
      if (anchorRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
      setIsFiltering(false);
    };
    const onReposition = () => updateMenuPosition();
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
    };
  }, [open]);

  const handleSelect = (name: string) => {
    if (multi) {
      onChange(toggleCsvToken(value, name));
      setActiveIdx(-1);
      inputRef.current?.focus();
    } else {
      onChange(name);
      setIsFiltering(false);
      setOpen(false);
      setActiveIdx(-1);
    }
  };

  const handleApplyWildcard = (mode: 'prefix' | 'suffix' | 'contains') => {
    const next = applyWildcardHelper(value, mode, multi);
    onChange(next);
    setIsFiltering(true);
    setActiveIdx(-1);
    inputRef.current?.focus();
  };

  const handleRefresh = async (ev?: React.MouseEvent) => {
    ev?.preventDefault();
    ev?.stopPropagation();
    if (!onRefresh || refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setIsFiltering(false);
        setActiveIdx(0);
      } else {
        setActiveIdx(i => (filtered.length ? Math.min(filtered.length - 1, i + 1) : -1));
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (open && filtered.length) setActiveIdx(i => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      if (open && activeIdx >= 0 && filtered[activeIdx]) {
        e.preventDefault();
        handleSelect(filtered[activeIdx].name);
      } else {
        setOpen(false);
        setIsFiltering(false);
      }
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        setOpen(false);
        setIsFiltering(false);
      }
    }
  };

  const headerTitle = isLive
    ? `${meta.label} AutoCAD (${options.length})`
    : `${meta.label} du dessin (${options.length})`;

  const resolvedPlaceholder = placeholder || (multi
    ? `Liste / jokers : ex. DEFPOINTS, *-TMP, *n*…`
    : meta.defaultPlaceholder);

  return (
    <div ref={anchorRef} className={`relative ${className}`}>
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          type="text"
          disabled={disabled}
          spellCheck={false}
          value={value}
          placeholder={resolvedPlaceholder}
          onFocus={() => {
            if (!disabled) {
              setIsFiltering(false);
              setOpen(true);
            }
          }}
          onChange={e => {
            onChange(e.target.value);
            setIsFiltering(true);
            setActiveIdx(-1);
            if (!open) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className={`kjl-input font-mono disabled:opacity-40 ${
            compact ? '!py-1 !text-[10.5px] !pr-12' : 'pr-14'
          } ${usesWildcard ? '!border-amber-400/50' : ''}`}
          aria-expanded={open}
          aria-autocomplete="list"
          role="combobox"
        />
        <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
          {value && !disabled && (
            <button
              type="button"
              onClick={e => {
                e.preventDefault();
                e.stopPropagation();
                onChange('');
                setIsFiltering(false);
                setOpen(true);
                inputRef.current?.focus();
              }}
              title="Effacer"
              className="p-0.5 rounded text-slate-400 hover:text-cyan-300 hover:bg-slate-800/40"
            >
              <X size={compact ? 10 : 11} />
            </button>
          )}
          <button
            type="button"
            disabled={disabled}
            onClick={e => {
              e.preventDefault();
              e.stopPropagation();
              if (disabled) return;
              setIsFiltering(false);
              setOpen(o => !o);
              if (!open) inputRef.current?.focus();
            }}
            title={open ? `Masquer la liste des ${meta.plural}` : `Lister les ${meta.plural} présents dans AutoCAD`}
            className="p-0.5 rounded text-slate-400 hover:text-cyan-300 hover:bg-slate-800/40 disabled:opacity-40"
          >
            <ChevronDown size={compact ? 12 : 13} className={`transition-transform duration-150 ${open ? 'rotate-180 text-cyan-300' : ''}`} />
          </button>
        </div>
      </div>

      {!disabled && (
        <div className={`mt-1 flex items-center justify-between gap-2 ${compact ? 'text-[9.5px]' : 'text-[10px]'}`} style={{ color: 'var(--kjl-text-muted)' }}>
          <span className="truncate">
            {usesPatternOrList ? (
              <span className="inline-flex items-center gap-1">
                <span className="font-mono font-bold text-amber-400">{usesWildcard ? 'Joker' : 'Liste'}</span>
                <span>·</span>
                <span className={`font-mono tabular-nums font-semibold ${matchStats.matchedOptions.length > 0 ? 'text-cyan-400' : 'text-rose-400'}`}>
                  {matchStats.matchedOptions.length}
                </span>
                <span>{matchStats.matchedOptions.length > 1 ? meta.plural : meta.singular}</span>
                {matchStats.matchedEntities > 0 && (
                  <span>({matchStats.matchedEntities} {meta.unit})</span>
                )}
              </span>
            ) : matchedExact ? (
              <span style={{ color: 'var(--kjl-text-secondary)' }}>
                {matchedExact.source === 'catalog' ? 'Catalogue DXF' : (isLive ? 'AutoCAD' : 'Dessin')} ·{' '}
                <span className="font-mono tabular-nums text-cyan-400">{matchedExact.count}</span> {meta.unit}
              </span>
            ) : trimmed ? (
              <span className="text-amber-400/90">
                {defaultMode === 'prefix' && matchStats.matchedOptions.length > 0
                  ? <>Préfixe · <span className="font-mono tabular-nums">{matchStats.matchedOptions.length}</span> {meta.singular}({matchStats.matchedOptions.length > 1 ? 's' : ''})</>
                  : defaultMode === 'contains' && matchStats.matchedOptions.length > 0
                    ? <>Contient · <span className="font-mono tabular-nums">{matchStats.matchedOptions.length}</span> {meta.singular}({matchStats.matchedOptions.length > 1 ? 's' : ''})</>
                    : <>Saisie libre : « <span className="font-mono">{trimmed}</span> »</>}
              </span>
            ) : (
              <span>Choisir, taper{allowWildcards ? ' ou *motif*' : ''}</span>
            )}
          </span>
          {isLive && onRefresh && !compact && (
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              title={`Actualiser les ${meta.plural} depuis le DWG actif dans AutoCAD`}
              className="inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-400 hover:text-cyan-300 shrink-0 disabled:opacity-50"
            >
              <RefreshCw size={10} className={refreshing ? 'animate-spin' : ''} />
              Actualiser
            </button>
          )}
        </div>
      )}

      {open && !disabled && typeof document !== 'undefined' && createPortal(
        <div
          ref={menuRef}
          style={{
            position: 'fixed',
            left: `${menuPos.left}px`,
            top: `${menuPos.top}px`,
            width: `${menuPos.width}px`,
            transform: menuPos.openUp ? 'translateY(-100%)' : undefined,
            zIndex: 160,
            background: 'var(--kjl-bg-surface)',
            borderColor: 'var(--kjl-border-strong)',
          }}
          className="rounded-lg border shadow-2xl shadow-black/60 overflow-hidden"
        >
          <div
            className="px-2.5 py-1.5 border-b flex items-center justify-between gap-2"
            style={{ background: 'var(--kjl-bg-elevated)', borderColor: 'var(--kjl-border)' }}
          >
            <span className="text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1.5 truncate" style={{ color: 'var(--kjl-text-secondary)' }}>
              <KindIcon kind={kind} size={11} />
              <span className="truncate">{headerTitle}</span>
            </span>
            <div className="flex items-center gap-1 shrink-0">
              {usesWildcard && (
                <span className="text-[9.5px] font-mono tabular-nums font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30">
                  {matchStats.matchedOptions.length}/{options.length}
                </span>
              )}
              {isLive && onRefresh && (
                <button
                  type="button"
                  onClick={handleRefresh}
                  disabled={refreshing}
                  className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-400 hover:bg-cyan-500/25 disabled:opacity-50"
                >
                  <RefreshCw size={10} className={refreshing ? 'animate-spin' : ''} />
                  Sync
                </button>
              )}
            </div>
          </div>

          {allowWildcards && (
            <div
              className="px-2 py-1 border-b flex items-center gap-1 flex-wrap"
              style={{ borderColor: 'var(--kjl-border-subtle)', background: 'var(--kjl-bg-surface)' }}
            >
              <span className="text-[9px] inline-flex items-center gap-0.5 font-semibold mr-0.5" style={{ color: 'var(--kjl-text-muted)' }}>
                <Asterisk size={9} className="text-amber-400" />
                Motifs :
              </span>
              <button
                type="button"
                onMouseDown={e => e.preventDefault()}
                onClick={() => handleApplyWildcard('prefix')}
                title="Cibler tous les éléments commençant par ce préfixe"
                className="text-[9.5px] font-mono px-1.5 py-0.5 rounded border border-amber-500/25 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20"
              >
                préf*
              </button>
              <button
                type="button"
                onMouseDown={e => e.preventDefault()}
                onClick={() => handleApplyWildcard('suffix')}
                title="Cibler tous les éléments finissant par ce suffixe"
                className="text-[9.5px] font-mono px-1.5 py-0.5 rounded border border-amber-500/25 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20"
              >
                *suff
              </button>
              <button
                type="button"
                onMouseDown={e => e.preventDefault()}
                onClick={() => handleApplyWildcard('contains')}
                title="Cibler tous les éléments contenant ce segment (ex: *n*)"
                className="text-[9.5px] font-mono px-1.5 py-0.5 rounded border border-amber-500/25 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20"
              >
                *n*
              </button>
              {multi && (
                <span className="ml-auto text-[9px]" style={{ color: 'var(--kjl-text-muted)' }}>séparer par ,</span>
              )}
            </div>
          )}

          <div style={{ maxHeight: `${menuPos.maxH}px` }} className="overflow-y-auto py-1">
            {trimmed && !multi && !hasExactMatch && (
              <button
                type="button"
                onMouseDown={e => e.preventDefault()}
                onClick={() => {
                  onChange(trimmed);
                  setOpen(false);
                  setIsFiltering(false);
                }}
                className="w-full px-2.5 py-1.5 text-left text-[11px] flex items-center justify-between gap-2 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border-b"
                style={{ borderColor: 'var(--kjl-border-subtle)' }}
              >
                <span className="truncate">
                  {usesWildcard
                    ? <>Appliquer le motif <span className="font-mono font-bold">« {trimmed} »</span> ({matchStats.matchedOptions.length} {matchStats.matchedOptions.length > 1 ? meta.plural : meta.singular})</>
                    : <>Utiliser <span className="font-mono font-bold">« {trimmed} »</span></>}
                </span>
                <span className="text-[9.5px] shrink-0">Entrée</span>
              </button>
            )}

            {filtered.length === 0 ? (
              <div className="px-3 py-3 text-[11px] leading-relaxed" style={{ color: 'var(--kjl-text-muted)' }}>
                {isLive && !connected
                  ? `AutoCAD Live non connecté — connectez le Bridge ou tapez un nom/motif (${allowWildcards ? 'ex: *n*' : ''}) manuellement.`
                  : options.length === 0
                    ? `Aucun ${meta.singular} détecté dans le DWG actif. Cliquez Sync ou saisissez un nom.`
                    : `Aucun ${meta.singular} ne correspond à « ${value} ». Vous pouvez tout de même valider ce motif.`}
              </div>
            ) : (
              filtered.map((opt, idx) => {
                const low = opt.name.toLowerCase();
                const isSelected = multi ? selectedTokensLower.has(low) : trimmed.toLowerCase() === low;
                const isWildcardHit = (usesWildcard || multi) && matchedNameSet.has(low);
                const isHighlighted = idx === activeIdx;
                return (
                  <button
                    key={opt.name}
                    type="button"
                    onMouseDown={e => e.preventDefault()}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => handleSelect(opt.name)}
                    style={{
                      color: isSelected ? 'var(--kjl-accent)' : 'var(--kjl-text)',
                    }}
                    className={`w-full px-2.5 py-1.5 text-left flex items-center justify-between gap-2 transition-colors ${
                      isHighlighted
                        ? 'bg-cyan-500/20'
                        : isSelected
                          ? 'bg-cyan-500/10'
                          : isWildcardHit
                            ? 'bg-amber-500/10 hover:bg-amber-500/20'
                            : 'hover:bg-cyan-500/10'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-1.5">
                      <span className="w-3.5 shrink-0 flex items-center justify-center">
                        {isSelected ? (
                          <Check size={11} className="text-cyan-400" />
                        ) : isWildcardHit ? (
                          <Asterisk size={10} className="text-amber-400" />
                        ) : kind === 'layer' && opt.color ? (
                          <span className="w-2.5 h-2.5 rounded-sm border border-white/20 shrink-0" style={{ background: opt.color }} />
                        ) : null}
                      </span>
                      {kind === 'layer' && opt.color && (isSelected || isWildcardHit) && (
                        <span className="w-2 h-2 rounded-sm border border-white/20 shrink-0" style={{ background: opt.color }} />
                      )}
                      <span className="font-mono text-[11px] font-semibold truncate">{opt.name}</span>
                      {opt.dyn && (
                        <span className="text-[8.5px] font-bold px-1 rounded bg-violet-500/20 text-violet-400 shrink-0">DYN</span>
                      )}
                      {opt.isXref && (
                        <span className="text-[8.5px] font-bold px-1 rounded bg-amber-500/20 text-amber-400 shrink-0">XREF</span>
                      )}
                      {opt.locked && (
                        <span className="text-[8.5px] font-bold px-1 rounded bg-rose-500/20 text-rose-400 shrink-0">Verr.</span>
                      )}
                      {opt.frozen && (
                        <span className="text-[8.5px] font-bold px-1 rounded bg-sky-500/20 text-sky-400 shrink-0">Gelé</span>
                      )}
                      {opt.off && (
                        <span className="text-[8.5px] font-bold px-1 rounded bg-slate-500/25 text-slate-400 shrink-0">Off</span>
                      )}
                    </div>
                    <span className={`text-[10px] font-mono tabular-nums shrink-0 ${opt.count === 0 ? 'text-slate-500' : 'text-cyan-400'}`}>
                      {opt.count === 0 && opt.source === 'catalog' ? 'DXF' : `${opt.count} ${meta.unit}`}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
