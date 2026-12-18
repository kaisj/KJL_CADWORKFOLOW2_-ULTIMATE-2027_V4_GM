import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Box, Check, ChevronDown, RefreshCw, X } from 'lucide-react';
import { BlockOption, filterBlockOptions } from '../utils/blockOptions';

interface BlockNameComboboxProps {
  value: string;
  onChange: (next: string) => void;
  options: BlockOption[];
  isLive: boolean;
  connected: boolean;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  onRefreshBlocks?: () => Promise<unknown>;
}

export function BlockNameCombobox({
  value,
  onChange,
  options,
  isLive,
  connected,
  disabled = false,
  placeholder = 'Saisir ou choisir un bloc…',
  className = '',
  onRefreshBlocks,
}: BlockNameComboboxProps) {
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
    width: 240,
    maxH: 240,
    openUp: false,
  });

  const filtered = useMemo(
    () => (isFiltering ? filterBlockOptions(options, value) : options),
    [options, isFiltering, value],
  );

  const trimmed = value.trim();
  const hasExactMatch = trimmed !== '' && options.some(o => o.name.toLowerCase() === trimmed.toLowerCase());

  const updateMenuPosition = () => {
    const el = anchorRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUp = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxH = Math.max(140, Math.min(260, openUp ? spaceAbove : spaceBelow));
    setMenuPos({
      left: Math.max(8, Math.min(rect.left, window.innerWidth - Math.max(rect.width, 220) - 8)),
      top: openUp ? rect.top - 4 : rect.bottom + 4,
      width: Math.max(rect.width, 220),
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
    onChange(name);
    setIsFiltering(false);
    setOpen(false);
    setActiveIdx(-1);
  };

  const handleRefresh = async (ev?: React.MouseEvent) => {
    ev?.preventDefault();
    ev?.stopPropagation();
    if (!onRefreshBlocks || refreshing) return;
    setRefreshing(true);
    try {
      await onRefreshBlocks();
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

  const matchedOption = trimmed ? options.find(o => o.name.toLowerCase() === trimmed.toLowerCase()) : undefined;

  return (
    <div ref={anchorRef} className={`relative ${className}`}>
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          type="text"
          disabled={disabled}
          spellCheck={false}
          value={value}
          placeholder={placeholder}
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
          className="kjl-input font-mono pr-14 disabled:opacity-40"
          aria-expanded={open}
          aria-autocomplete="list"
          role="combobox"
        />
        <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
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
              className="p-1 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800/70"
            >
              <X size={11} />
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
            title={open ? 'Masquer la liste des blocs' : 'Lister les blocs présents dans AutoCAD'}
            className="p-1 rounded text-slate-400 hover:text-cyan-300 hover:bg-slate-800/70 disabled:opacity-40"
          >
            <ChevronDown size={13} className={`transition-transform duration-150 ${open ? 'rotate-180 text-cyan-300' : ''}`} />
          </button>
        </div>
      </div>

      {!disabled && (
        <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-slate-500">
          <span className="truncate">
            {matchedOption
              ? <span className="text-slate-400">Présent dans {isLive ? 'AutoCAD' : 'le dessin'} · <span className="font-mono tabular-nums text-cyan-300">{matchedOption.count}</span> réf.</span>
              : trimmed
                ? <span className="text-amber-300/90">Saisie libre : « <span className="font-mono">{trimmed}</span> »</span>
                : <span>Tapez un nom ou choisissez dans la liste</span>}
          </span>
          {isLive && onRefreshBlocks && (
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              title="Actualiser la liste des blocs depuis le DWG actif dans AutoCAD"
              className="inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-300 hover:text-cyan-200 shrink-0 disabled:opacity-50"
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
            zIndex: 140,
          }}
          className="rounded-lg border border-slate-700/80 bg-[#0b1220] shadow-2xl shadow-black/70 overflow-hidden"
        >
          <div className="px-2.5 py-1.5 border-b border-slate-800/90 bg-[#090f1c] flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 inline-flex items-center gap-1.5">
              <Box size={11} className="text-pink-400" />
              {isLive ? `Blocs AutoCAD (${options.length})` : `Blocs du dessin (${options.length})`}
            </span>
            {isLive && onRefreshBlocks && (
              <button
                type="button"
                onClick={handleRefresh}
                disabled={refreshing}
                className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25 disabled:opacity-50"
              >
                <RefreshCw size={10} className={refreshing ? 'animate-spin' : ''} />
                Sync
              </button>
            )}
          </div>

          <div style={{ maxHeight: `${menuPos.maxH}px` }} className="overflow-y-auto py-1">
            {trimmed && !hasExactMatch && (
              <button
                type="button"
                onMouseDown={e => e.preventDefault()}
                onClick={() => handleSelect(trimmed)}
                className="w-full px-2.5 py-1.5 text-left text-[11px] flex items-center justify-between gap-2 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-200 border-b border-slate-800/70"
              >
                <span className="truncate">Utiliser le nom saisi : <span className="font-mono font-bold">« {trimmed} »</span></span>
                <span className="text-[9.5px] text-cyan-300 shrink-0">Entrée</span>
              </button>
            )}

            {filtered.length === 0 ? (
              <div className="px-3 py-3 text-[11px] text-slate-400 leading-relaxed">
                {isLive && !connected
                  ? 'AutoCAD Live non connecté — connectez le Bridge ou tapez un nom de bloc manuellement.'
                  : options.length === 0
                    ? 'Aucun bloc détecté dans le DWG actif. Cliquez sur Sync ou saisissez le nom du bloc.'
                    : `Aucun bloc correspondant à « ${value} ». Vous pouvez tout de même valider ce nom.`}
              </div>
            ) : (
              filtered.map((opt, idx) => {
                const isSelected = trimmed.toLowerCase() === opt.name.toLowerCase();
                const isHighlighted = idx === activeIdx;
                return (
                  <button
                    key={opt.name}
                    type="button"
                    onMouseDown={e => e.preventDefault()}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => handleSelect(opt.name)}
                    className={`w-full px-2.5 py-1.5 text-left flex items-center justify-between gap-2 transition-colors ${
                      isHighlighted
                        ? 'bg-cyan-500/20 text-slate-100'
                        : isSelected
                          ? 'bg-slate-800/80 text-cyan-200'
                          : 'text-slate-200 hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-1.5">
                      <span className="w-3.5 shrink-0 flex items-center justify-center">
                        {isSelected && <Check size={11} className="text-cyan-300" />}
                      </span>
                      <span className="font-mono text-[11.5px] font-semibold truncate">{opt.name}</span>
                      {opt.dyn && (
                        <span className="text-[9px] font-bold px-1 py-0.2 rounded bg-violet-500/20 text-violet-300 shrink-0">DYN</span>
                      )}
                      {opt.isXref && (
                        <span className="text-[9px] font-bold px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 shrink-0">XREF</span>
                      )}
                    </div>
                    <span className={`text-[10.5px] font-mono tabular-nums shrink-0 ${opt.count === 0 ? 'text-slate-500' : 'text-cyan-300'}`}>
                      {opt.count} {opt.count <= 1 ? 'réf.' : 'réf.'}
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
