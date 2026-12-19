import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, CircleDot, Clock, Loader2, Play, XCircle, Zap } from 'lucide-react';
import type { WNode } from '../engine';
import type { NodeDef } from '../catalog';

export type NodeStatusKey =
  | 'idle'
  | 'ready'
  | 'running'
  | 'receiving'
  | 'waiting'
  | 'paused'
  | 'success'
  | 'warning'
  | 'error'
  | 'skipped';

interface NodeStatusButtonProps {
  node: WNode;
  def: NodeDef;
  statusKey: NodeStatusKey;
  label: string;
  actionHint: string;
  pulse?: boolean;
  isLiveMode: boolean;
  connected: boolean;
  simulation: boolean;
  disabled?: boolean;
  onClick: (e: ReactMouseEvent<HTMLButtonElement>) => void;
}

const PREVIEW_W = 286;

function summarizeValue(val: unknown): string {
  if (val == null || val === '') return '—';
  if (typeof val === 'object' && !Array.isArray(val) && '__type' in val) {
    const typed = val as { __type?: string; count?: number; entities?: unknown[] };
    if (typed.__type === 'SelectionSet') {
      const c = typeof typed.count === 'number' ? typed.count : Array.isArray(typed.entities) ? typed.entities.length : 0;
      return `${c} ent.`;
    }
  }
  if (Array.isArray(val)) return `${val.length} élém.`;
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'number') return Number.isInteger(val) ? String(val) : val.toFixed(2);
  if (typeof val === 'string') return val.length > 26 ? `${val.slice(0, 24)}…` : val;
  if (typeof val === 'object') return `${Object.keys(val as Record<string, unknown>).length} clés`;
  return String(val);
}

function execSourceLabel(node: WNode, def: NodeDef, isLiveMode: boolean): string {
  if (node.execSource === 'live-direct') return 'AutoCAD Live (HTTP)';
  if (node.execSource === 'live-flask') return 'AutoCAD Live (Flask)';
  if (node.execSource === 'local-core') return `Core local (${def.engine})`;
  if (node.execSource === 'demo') return `Démo locale (${def.engine})`;
  return isLiveMode ? `Prêt Live (${def.engine})` : `Local (${def.engine})`;
}

export function NodeStatusButton({
  node,
  def,
  statusKey,
  label,
  actionHint,
  pulse,
  isLiveMode,
  connected,
  simulation,
  disabled,
  onClick,
}: NodeStatusButtonProps) {
  const tooltipId = useId();
  const btnRef = useRef<HTMLButtonElement>(null);
  const timerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; placeAbove: boolean } | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const updatePos = useCallback(() => {
    const el = btnRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const left = Math.max(10, Math.min(window.innerWidth - PREVIEW_W - 10, r.right - PREVIEW_W));
    const estH = 230;
    const placeAbove = r.bottom + estH + 10 > window.innerHeight && r.top > estH + 12;
    const top = placeAbove ? Math.max(10, r.top - 8) : Math.min(window.innerHeight - 16, r.bottom + 8);
    setPos({ top, left, placeAbove });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePos();
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [open, updatePos]);

  useEffect(() => {
    if (!open) return;
    const hide = () => setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };
    window.addEventListener('pointerdown', hide, true);
    window.addEventListener('wheel', hide, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', hide, true);
      window.removeEventListener('wheel', hide);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => clearTimer, [clearTimer]);

  const handleEnter = () => {
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      updatePos();
      setOpen(true);
    }, 90);
  };

  const handleLeave = () => {
    clearTimer();
    setOpen(false);
  };

  const telemetry = useMemo(() => {
    const inEntries = Object.entries(node.inputs || {}).filter(([, v]) => v !== undefined);
    const outEntries = Object.entries(node.outputs || {}).filter(([, v]) => v !== undefined);
    const traces = node.brickTraces || [];
    const totalBrickMs = traces.reduce((acc, t) => acc + Math.max(0, t.ms || 0), 0);
    const maxTraceMs = Math.max(1, ...traces.map(t => t.ms || 0), node.ms || 0);
    const attachedBricks = node.bricks?.length || 0;
    const okTraces = traces.filter(t => t.status === 'ok').length;
    const warnTraces = traces.filter(t => t.status === 'warn').length;
    const errTraces = traces.filter(t => t.status === 'error').length;
    const totalMs = typeof node.ms === 'number' ? node.ms : null;
    const overheadMs = totalMs !== null ? Math.max(0, totalMs - totalBrickMs) : null;
    return {
      inEntries,
      outEntries,
      traces,
      totalBrickMs,
      maxTraceMs,
      attachedBricks,
      okTraces,
      warnTraces,
      errTraces,
      totalMs,
      overheadMs,
    };
  }, [node.brickTraces, node.bricks, node.inputs, node.ms, node.outputs]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        data-nodrag="1"
        data-status={statusKey}
        disabled={disabled}
        onClick={e => {
          clearTimer();
          setOpen(false);
          onClick(e);
        }}
        onPointerEnter={handleEnter}
        onPointerLeave={handleLeave}
        onFocus={() => {
          updatePos();
          setOpen(true);
        }}
        onBlur={handleLeave}
        aria-describedby={open ? tooltipId : undefined}
        aria-label={`${label} — ${actionHint}`}
        className={`kjl-node-status-btn ${pulse ? 'pulse-dot' : ''}`}
      >
        {statusKey === 'running' ? <Loader2 size={9} className="animate-spin shrink-0" />
          : statusKey === 'success' ? <CheckCircle2 size={9} className="shrink-0" />
            : statusKey === 'warning' ? <AlertTriangle size={9} className="shrink-0" />
              : statusKey === 'error' ? <XCircle size={9} className="shrink-0" />
                : statusKey === 'paused' ? <CircleDot size={9} className="shrink-0" />
                  : statusKey === 'waiting' ? <Clock size={9} className="shrink-0" />
                    : statusKey === 'receiving' ? <Zap size={9} className="shrink-0" />
                      : <Play size={8} className="shrink-0" />}
        <span>{label}</span>
      </button>

      {open && pos && createPortal(
        <div
          id={tooltipId}
          role="tooltip"
          style={{
            top: pos.top,
            left: pos.left,
            width: PREVIEW_W,
            transform: pos.placeAbove ? 'translateY(-100%)' : 'none',
          }}
          className="kjl-status-preview fixed z-[80] rounded-xl p-3 pointer-events-none select-none"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-2 pb-2 border-b border-[var(--kjl-border-subtle)]">
            <div className="min-w-0">
              <div className="text-[11.5px] font-semibold text-[var(--kjl-text-strong)] truncate leading-tight">
                {def.name}
              </div>
              <div className="mt-0.5 text-[10px] font-mono text-[var(--kjl-text-muted)] truncate">
                {def.code} · {execSourceLabel(node, def, isLiveMode)}
              </div>
            </div>
            <span className="kjl-status-preview-badge shrink-0" data-status={statusKey}>
              {label}
            </span>
          </div>

          {/* Core execution metrics */}
          <div className="grid grid-cols-3 gap-2 py-2 border-b border-[var(--kjl-border-subtle)] tabular-nums">
            <div>
              <div className="text-[9.5px] text-[var(--kjl-text-muted)]">Durée</div>
              <div className="text-[12px] font-mono font-semibold text-[var(--kjl-text-strong)]">
                {telemetry.totalMs !== null ? `${telemetry.totalMs} ms` : '—'}
              </div>
            </div>
            <div>
              <div className="text-[9.5px] text-[var(--kjl-text-muted)]">Entrées / Sorties</div>
              <div className="text-[12px] font-mono font-semibold text-[var(--kjl-text-strong)]">
                {telemetry.inEntries.length} / {telemetry.outEntries.length}
              </div>
            </div>
            <div>
              <div className="text-[9.5px] text-[var(--kjl-text-muted)]">Briques</div>
              <div className="text-[12px] font-mono font-semibold text-[var(--kjl-text-strong)]">
                {telemetry.traces.length > 0
                  ? `${telemetry.okTraces}/${telemetry.traces.length}`
                  : telemetry.attachedBricks > 0
                    ? `${telemetry.attachedBricks} prêt.`
                    : '0'}
              </div>
            </div>
          </div>

          {/* Real duration breakdown bar (when node ran with bricks) */}
          {telemetry.totalMs !== null && telemetry.traces.length > 0 && (
            <div className="py-2 border-b border-[var(--kjl-border-subtle)] space-y-1.5">
              <div className="flex items-center justify-between text-[9.5px] text-[var(--kjl-text-muted)] tabular-nums">
                <span>Répartition du temps</span>
                <span className="font-mono">
                  briques {telemetry.totalBrickMs} ms · cœur {telemetry.overheadMs ?? 0} ms
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full overflow-hidden flex bg-[var(--kjl-bg-elevated)]">
                {telemetry.totalMs > 0 ? (
                  <>
                    <div
                      className="h-full"
                      style={{
                        width: `${Math.min(100, (telemetry.totalBrickMs / telemetry.totalMs) * 100)}%`,
                        background: 'var(--kjl-accent)',
                      }}
                    />
                    <div
                      className="h-full opacity-45"
                      style={{
                        width: `${Math.max(0, 100 - Math.min(100, (telemetry.totalBrickMs / telemetry.totalMs) * 100))}%`,
                        background: 'var(--kjl-text-secondary)',
                      }}
                    />
                  </>
                ) : (
                  <div className="h-full w-full opacity-30" style={{ background: 'var(--kjl-accent)' }} />
                )}
              </div>

              <div className="space-y-1 pt-0.5">
                {telemetry.traces.slice(0, 4).map(tr => {
                  const pct = Math.max(4, Math.min(100, Math.round(((tr.ms || 0) / telemetry.maxTraceMs) * 100)));
                  const barColor = tr.status === 'error'
                    ? '#f43f5e'
                    : tr.status === 'warn'
                      ? '#f59e0b'
                      : tr.status === 'skipped'
                        ? '#64748b'
                        : '#10b981';
                  return (
                    <div key={tr.id} className="space-y-0.5">
                      <div className="flex items-center justify-between gap-2 text-[10px] tabular-nums">
                        <span className="text-[var(--kjl-text)] truncate">{tr.name}</span>
                        <span className="font-mono text-[var(--kjl-text-muted)] shrink-0">
                          {tr.inCount}→{tr.outCount} · {tr.ms} ms
                        </span>
                      </div>
                      <div className="h-1 w-full rounded-full overflow-hidden bg-[var(--kjl-bg-inset)]">
                        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: barColor }} />
                      </div>
                    </div>
                  );
                })}
                {telemetry.traces.length > 4 && (
                  <div className="text-[9.5px] text-[var(--kjl-text-muted)]">
                    +{telemetry.traces.length - 4} autre(s) brique(s) tracée(s)
                  </div>
                )}
              </div>
              {(telemetry.warnTraces > 0 || telemetry.errTraces > 0) && (
                <div className="text-[9.5px] text-amber-400 tabular-nums">
                  {telemetry.warnTraces > 0 ? `${telemetry.warnTraces} avertissement(s)` : ''}
                  {telemetry.warnTraces > 0 && telemetry.errTraces > 0 ? ' · ' : ''}
                  {telemetry.errTraces > 0 ? `${telemetry.errTraces} erreur(s)` : ''}
                </div>
              )}
            </div>
          )}

          {/* Output preview (up to 3 real outputs) */}
          {telemetry.outEntries.length > 0 && (
            <div className="py-2 border-b border-[var(--kjl-border-subtle)] space-y-1">
              <div className="text-[9.5px] text-[var(--kjl-text-muted)]">Dernières sorties</div>
              {telemetry.outEntries.slice(0, 3).map(([k, v]) => (
                <div key={k} className="flex items-center justify-between gap-2 text-[10.5px] font-mono tabular-nums">
                  <span className="text-[var(--kjl-text-secondary)] truncate">{k}</span>
                  <span className="text-[var(--kjl-accent)] truncate max-w-[140px]">{summarizeValue(v)}</span>
                </div>
              ))}
            </div>
          )}

          {/* Error detail if any */}
          {node.error && (
            <div className="mt-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-[10px] leading-snug text-rose-300">
              {node.error}
            </div>
          )}

          {/* Footer: real context + action hint */}
          <div className="mt-2 flex items-center justify-between gap-2 text-[9.5px] text-[var(--kjl-text-muted)]">
            <span className="truncate">
              {simulation ? 'DRY-RUN' : 'ÉCRITURE'}
              {node.breakpoint ? ' · Point d’arrêt' : ''}
              {isLiveMode ? (connected ? ' · Bridge OK' : ' · Hors-ligne') : ''}
            </span>
            <span className="text-[var(--kjl-accent)] font-medium shrink-0">
              {actionHint}
            </span>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
