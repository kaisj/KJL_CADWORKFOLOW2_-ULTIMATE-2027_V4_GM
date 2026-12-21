import { useMemo, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, Clock, Copy, Crosshair, Eye, Info,
  Pencil, RefreshCw, Trash2, XCircle,
} from 'lucide-react';
import type { TwinConflict, TwinPreflightReport } from '../utils/digitalTwin';

interface DigitalTwinPanelProps {
  report: TwinPreflightReport | null;
  busy: boolean;
  stale?: boolean;
  onAnalyze: () => void;
  onJumpToNode: (nodeId: string) => void;
  onHighlight: (handles: string[]) => void;
}

const RISK_STYLES: Record<TwinPreflightReport['riskLevel'], { text: string; bg: string; border: string; bar: string }> = {
  faible: { text: 'text-emerald-300', bg: 'bg-emerald-500/10', border: 'border-emerald-500/35', bar: 'bg-emerald-400' },
  moyen: { text: 'text-amber-300', bg: 'bg-amber-500/10', border: 'border-amber-500/35', bar: 'bg-amber-400' },
  'élevé': { text: 'text-orange-300', bg: 'bg-orange-500/10', border: 'border-orange-500/35', bar: 'bg-orange-400' },
  critique: { text: 'text-rose-300', bg: 'bg-rose-500/10', border: 'border-rose-500/35', bar: 'bg-rose-400' },
};

function fmtTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('fr-FR', { hour12: false });
  } catch {
    return '—';
  }
}

export function DigitalTwinPanel({
  report, busy, stale, onAnalyze, onJumpToNode, onHighlight,
}: DigitalTwinPanelProps) {
  const [filter, setFilter] = useState<'all' | TwinConflict['severity']>('all');

  const visibleConflicts = useMemo(() => {
    if (!report) return [];
    return filter === 'all' ? report.conflicts : report.conflicts.filter(c => c.severity === filter);
  }, [filter, report]);

  if (!report) {
    return (
      <div className="h-full overflow-y-auto px-3 pb-3">
        <div className="rounded-xl border border-slate-800 bg-[#0b1220] p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Eye size={15} className="text-cyan-300" />
            <span className="text-[13px] font-bold text-slate-100">Jumeau numérique · Dry-run prédictif</span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700">hors-ligne</span>
            <button
              type="button"
              onClick={onAnalyze}
              disabled={busy}
              className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-cyan-500/15 text-cyan-200 border border-cyan-500/35 hover:bg-cyan-500/25 disabled:opacity-50 transition-colors"
            >
              <RefreshCw size={12} className={busy ? 'animate-spin' : ''} />
              {busy ? 'Analyse…' : 'Analyser le jumeau'}
            </button>
          </div>
          <p className="text-[11.5px] text-slate-400 leading-relaxed">
            Capture un instantané immuable du dessin (entités, calques, blocs), simule le workflow sans aucun appel réseau ni écriture DWG,
            puis prédit les modifications, conflits et le niveau de risque avant de lancer l’exécution réelle.
          </p>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[10.5px]">
            {[
              ['1 · Capture', 'Snapshot immuable + empreinte'],
              ['2 · Simulation', 'Moteur local, aucune écriture'],
              ['3 · Diff', 'Ajouts, suppressions, modifications'],
              ['4 · Risque', 'Conflits calques, limites, handles'],
            ].map(([title, detail]) => (
              <div key={title} className="rounded-lg border border-slate-800 bg-[#0d1526] px-2.5 py-2">
                <div className="font-bold text-slate-200">{title}</div>
                <div className="text-slate-500 mt-0.5">{detail}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const risk = RISK_STYLES[report.riskLevel];
  const { changes, counts } = report;

  return (
    <div className="h-full overflow-y-auto px-3 pb-3 space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <Eye size={14} className="text-cyan-300" />
        <span className="text-[12px] font-bold text-slate-100">Pré-vol prédictif</span>
        <span className={`text-[9.5px] px-1.5 py-0.5 rounded font-bold ${report.source === 'live' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>
          {report.source === 'live' ? 'DWG RÉEL' : 'DÉMO'}
        </span>
        <span className="font-mono text-[10px] text-slate-500">{report.document.name}</span>
        <span className="font-mono text-[9.5px] text-slate-600" title="Empreinte du snapshot">{report.snapshotFingerprint}</span>
        <span className="text-[10px] text-slate-500 inline-flex items-center gap-1"><Clock size={10} />{fmtTime(report.simulatedAt)} · {report.durationMs} ms</span>
        {stale && (
          <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-bold">instantané modifié depuis</span>
        )}
        <button
          type="button"
          onClick={onAnalyze}
          disabled={busy}
          className="ml-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10.5px] font-bold bg-cyan-500/15 text-cyan-200 border border-cyan-500/35 hover:bg-cyan-500/25 disabled:opacity-50 transition-colors"
        >
          <RefreshCw size={11} className={busy ? 'animate-spin' : ''} />{busy ? 'Analyse…' : 'Réanalyser'}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-2.5">
        <div className="space-y-2.5">
          <div className={`rounded-xl border ${risk.border} ${risk.bg} px-3 py-2.5`}>
            <div className="flex items-center gap-2">
              <div className={`text-[22px] leading-none font-black tabular-nums ${risk.text}`}>{report.riskScore}</div>
              <div className="min-w-0">
                <div className={`text-[11px] font-black uppercase tracking-wide ${risk.text}`}>Risque {report.riskLevel}</div>
                <div className="text-[10px] text-slate-400">
                  {report.ok ? 'Aucune erreur bloquante prédite' : `${counts.errors} erreur(s) bloquante(s)`} · {counts.warnings} avertissement(s) · {counts.infos} info(s)
                </div>
              </div>
              <div className="ml-auto w-28 hidden sm:block">
                <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div className={`h-full ${risk.bar}`} style={{ width: `${Math.max(3, report.riskScore)}%` }} />
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { label: 'Ajouts', value: changes.added.length, cls: 'text-emerald-300', Icon: Copy },
              { label: 'Modifiées', value: changes.modified.length, cls: 'text-cyan-300', Icon: Pencil },
              { label: 'Supprimées', value: changes.removed.length, cls: 'text-rose-300', Icon: Trash2 },
              { label: 'Inchangées', value: changes.unchanged, cls: 'text-slate-300', Icon: CheckCircle2 },
            ].map(({ label, value, cls, Icon }) => (
              <div key={label} className="rounded-lg border border-slate-800 bg-[#0b1220] px-2.5 py-2">
                <div className="flex items-center gap-1.5 text-[9.5px] uppercase tracking-wide font-bold text-slate-500"><Icon size={11} className={cls} />{label}</div>
                <div className={`text-[18px] leading-tight font-black tabular-nums mt-0.5 ${cls}`}>{value}</div>
              </div>
            ))}
          </div>

          {changes.added.length + changes.modified.length + changes.removed.length > 0 && (
            <div className="rounded-lg border border-slate-800 bg-[#0b1220] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">Modifications prédites</span>
                <span className="font-mono text-[10px] text-slate-500">{changes.totalBefore} → {changes.totalAfter} entités</span>
              </div>
              <div className="max-h-32 overflow-y-auto space-y-1">
                {changes.added.slice(0, 30).map(e => (
                  <div key={`add_${e.handle}`} className="flex items-center gap-2 text-[10.5px]">
                    <span className="font-mono text-emerald-300 shrink-0">+ {e.handle}</span>
                    <span className="text-slate-400 truncate">{e.type} · {e.layer}</span>
                    <button type="button" onClick={() => onHighlight([e.handle])} className="ml-auto text-cyan-300 hover:text-cyan-200 shrink-0" title="Mettre en évidence"><Crosshair size={11} /></button>
                  </div>
                ))}
                {changes.modified.slice(0, 30).map(m => (
                  <div key={`mod_${m.handle}`} className="flex items-center gap-2 text-[10.5px]">
                    <span className="font-mono text-cyan-300 shrink-0">~ {m.handle}</span>
                    <span className="text-slate-400 truncate">{m.fields.join(', ')}</span>
                    <span className="text-slate-500 font-mono truncate hidden md:inline">
                      {m.fields.includes('layer') ? `${m.before.layer} → ${m.after.layer}` : m.fields.includes('x') || m.fields.includes('y') ? `(${Math.round(m.before.x)},${Math.round(m.before.y)}) → (${Math.round(m.after.x)},${Math.round(m.after.y)})` : ''}
                    </span>
                    <button type="button" onClick={() => onHighlight([m.handle])} className="ml-auto text-cyan-300 hover:text-cyan-200 shrink-0" title="Mettre en évidence"><Crosshair size={11} /></button>
                  </div>
                ))}
                {changes.removed.slice(0, 30).map(e => (
                  <div key={`del_${e.handle}`} className="flex items-center gap-2 text-[10.5px]">
                    <span className="font-mono text-rose-300 shrink-0">− {e.handle}</span>
                    <span className="text-slate-400 truncate">{e.type} · {e.layer}</span>
                  </div>
                ))}
                {(changes.added.length + changes.modified.length + changes.removed.length) > 90 && (
                  <div className="text-[10px] text-slate-500">Liste tronquée — {changes.added.length + changes.modified.length + changes.removed.length} changements au total.</div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="space-y-2.5">
          <div className="rounded-lg border border-slate-800 bg-[#0b1220] p-2.5">
            <div className="flex flex-wrap items-center gap-1.5 pb-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 mr-1">Conflits & alertes</span>
              {([
                ['all', `Tous (${report.conflicts.length})`],
                ['error', `Erreurs (${counts.errors})`],
                ['warning', `Avert. (${counts.warnings})`],
                ['info', `Infos (${counts.infos})`],
              ] as ['all' | TwinConflict['severity'], string][]).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFilter(k)}
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold transition-colors ${filter === k ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/35' : 'text-slate-400 hover:text-slate-200 border border-transparent'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {visibleConflicts.length === 0 ? (
              <div className="flex items-center gap-2 py-2 text-[11px] text-emerald-300/90">
                <CheckCircle2 size={13} />Aucun conflit pour ce filtre.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-52 overflow-y-auto pr-0.5">
                {visibleConflicts.map(c => {
                  const Icon = c.severity === 'error' ? XCircle : c.severity === 'warning' ? AlertTriangle : Info;
                  const cls = c.severity === 'error' ? 'text-rose-400' : c.severity === 'warning' ? 'text-amber-400' : 'text-sky-400';
                  return (
                    <div key={c.id} className="rounded-md border border-slate-800 bg-[#0d1526] px-2.5 py-1.5">
                      <div className="flex items-start gap-2">
                        <Icon size={13} className={`${cls} shrink-0 mt-0.5`} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[11px] font-bold text-slate-100">{c.title}</span>
                            <span className="font-mono text-[9px] text-slate-500">{c.code}{c.nodeCode ? ` · ${c.nodeCode}` : ''}</span>
                          </div>
                          <div className="text-[10.5px] text-slate-400 leading-snug">{c.detail}</div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {c.handles && c.handles.length > 0 && (
                            <button type="button" onClick={() => onHighlight(c.handles || [])} title="Mettre en évidence les handles" className="p-1 rounded text-cyan-300 hover:bg-cyan-500/15"><Crosshair size={11} /></button>
                          )}
                          {c.nodeId && (
                            <button type="button" onClick={() => onJumpToNode(c.nodeId!)} title="Aller au nœud" className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-cyan-500/15 text-cyan-200 border border-cyan-500/30 hover:bg-cyan-500/25">Nœud</button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#0b1220] p-2.5">
            <div className="flex items-center justify-between pb-1.5">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">Séquence simulée ({report.steps.length})</span>
              <span className="text-[10px] text-slate-500 font-mono">{counts.stepsOk} OK · {counts.stepsWarning} ⚠ · {counts.stepsError} ✗</span>
            </div>
            <div className="max-h-36 overflow-y-auto space-y-0.5">
              {report.steps.map((s, idx) => (
                <button
                  key={`${s.nodeId}_${idx}`}
                  type="button"
                  onClick={() => onJumpToNode(s.nodeId)}
                  className="w-full flex items-center gap-2 px-1.5 py-1 rounded hover:bg-slate-800/50 text-left"
                >
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${s.status === 'error' ? 'bg-rose-400' : s.status === 'warning' ? 'bg-amber-400' : s.status === 'skipped' ? 'bg-slate-600' : 'bg-emerald-400'}`} />
                  <span className="font-mono text-[10px] text-slate-300 shrink-0">{s.code}</span>
                  <span className="text-[10px] text-slate-500 truncate">{s.summary}</span>
                  <span className="ml-auto font-mono text-[9.5px] text-slate-600 shrink-0">{s.ms} ms</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
