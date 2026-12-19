import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Crosshair, Info, Play, XCircle } from 'lucide-react';
import type { IssueSeverity, WorkflowIssue } from '../utils/workflowDiagnostics';

interface IssuesPanelProps {
  issues: WorkflowIssue[];
  onJumpToNode: (nodeId: string) => void;
  onRerunNode: (nodeId: string) => void;
}

export function IssuesPanel({ issues, onJumpToNode, onRerunNode }: IssuesPanelProps) {
  const [filter, setFilter] = useState<'all' | IssueSeverity>('all');

  const counts = useMemo(() => ({
    error: issues.filter(i => i.severity === 'error').length,
    warning: issues.filter(i => i.severity === 'warning').length,
    info: issues.filter(i => i.severity === 'info').length,
  }), [issues]);

  const visible = useMemo(
    () => (filter === 'all' ? issues : issues.filter(i => i.severity === filter)),
    [filter, issues],
  );

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#070d19] border border-slate-800 text-[10.5px]">
          {([
            ['all', `Toutes (${issues.length})`],
            ['error', `Erreurs (${counts.error})`],
            ['warning', `Avert. (${counts.warning})`],
            ['info', `Infos (${counts.info})`],
          ] as ['all' | IssueSeverity, string][]).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`px-2 py-0.5 rounded-md font-semibold tabular-nums transition-colors ${
                filter === id
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/35'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="text-[10.5px] text-slate-500">
          Cliquez « Aller au nœud » pour centrer et inspecter
        </span>
      </div>

      {visible.length === 0 ? (
        <div className="flex items-center gap-2 py-4 px-2 text-xs text-emerald-300/90">
          <CheckCircle2 size={14} className="shrink-0" />
          <span>
            {issues.length === 0
              ? 'Aucune anomalie détectée dans ce workflow (cycles, variables, briques et exécution).'
              : 'Aucune anomalie pour ce filtre.'}
          </span>
        </div>
      ) : (
        <div className="divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-[#0b1220]">
          {visible.map(issue => {
            const Icon = issue.severity === 'error' ? XCircle : issue.severity === 'warning' ? AlertTriangle : Info;
            const iconCls = issue.severity === 'error'
              ? 'text-rose-400'
              : issue.severity === 'warning'
                ? 'text-amber-400'
                : 'text-sky-400';
            return (
              <div
                key={issue.id}
                className="flex flex-wrap sm:flex-nowrap items-start sm:items-center gap-2.5 px-3 py-2 text-[11px] hover:bg-slate-800/35 transition-colors"
              >
                <Icon size={14} className={`${iconCls} shrink-0 mt-0.5 sm:mt-0`} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-slate-100">{issue.nodeName}</span>
                    <span className="font-mono text-[9.5px] text-slate-500">{issue.nodeCode}</span>
                  </div>
                  <div className="text-slate-300 leading-snug">{issue.message}</div>
                  {issue.hint && <div className="text-[10px] text-slate-500 mt-0.5">{issue.hint}</div>}
                </div>
                {issue.nodeId && (
                  <div className="flex items-center gap-1 shrink-0">
                    {issue.source === 'runtime' && (
                      <button
                        type="button"
                        onClick={() => onRerunNode(issue.nodeId!)}
                        title="Relancer ce nœud"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold border border-slate-700 text-slate-300 hover:bg-emerald-500/15 hover:text-emerald-200 hover:border-emerald-500/40 transition-colors"
                      >
                        <Play size={10} /> Relancer
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onJumpToNode(issue.nodeId!)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold bg-cyan-500/15 text-cyan-200 border border-cyan-500/35 hover:bg-cyan-500/25 transition-colors"
                    >
                      <Crosshair size={10} /> Aller au nœud
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
