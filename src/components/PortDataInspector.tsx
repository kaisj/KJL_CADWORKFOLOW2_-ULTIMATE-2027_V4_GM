import { useMemo, useState } from 'react';
import { Check, Copy, Crosshair, Database, Eye, Table2 } from 'lucide-react';
import { fmtVal } from '../catalog';
import { inspectPortPayload } from '../utils/workflowDebug';

interface Props {
  inputs: Record<string, unknown>;
  outputs: Record<string, unknown>;
  onHighlightHandles: (handles: string[], message: string) => void;
}

export function PortDataInspector({ inputs, outputs, onHighlightHandles }: Props) {
  const entries = useMemo(() => {
    const outList = Object.entries(outputs).map(([k, v]) => ({ dir: 'out' as const, key: k, value: v }));
    const inList = Object.entries(inputs).map(([k, v]) => ({ dir: 'in' as const, key: k, value: v }));
    return [...outList, ...inList];
  }, [inputs, outputs]);

  const [selectedPort, setSelectedPort] = useState<string>('');
  const [viewMode, setViewMode] = useState<'table' | 'json'>('table');
  const [copied, setCopied] = useState(false);

  const activeEntry = useMemo(() => {
    if (!entries.length) return null;
    return entries.find(e => `${e.dir}:${e.key}` === selectedPort) || entries[0];
  }, [entries, selectedPort]);

  const inspected = useMemo(
    () => (activeEntry ? inspectPortPayload(activeEntry.value) : null),
    [activeEntry],
  );

  if (!entries.length) {
    return (
      <div className="rounded-lg border border-slate-800 bg-[#0d1526] p-3 text-[11px] text-slate-500 text-center">
        Exécutez ce nœud (ou lancez le mode Debug pas-à-pas) pour inspecter ses valeurs résolues ici.
      </div>
    );
  }

  const copyJson = () => {
    if (!inspected) return;
    navigator.clipboard?.writeText(inspected.rawJson).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  };

  const highlightAll = () => {
    if (!inspected || inspected.kind !== 'entities') return;
    const handles = inspected.rows
      .map(r => String(r.handle || '').trim())
      .filter(Boolean);
    if (handles.length) {
      onHighlightHandles(handles, `${handles.length} entité(s) de ${activeEntry?.key || 'sélection'} mise(s) en surbrillance`);
    }
  };

  return (
    <div className="space-y-2">
      <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">
        Inspecteur de données I/O ({entries.length})
      </div>

      <div className="space-y-1 max-h-36 overflow-y-auto pr-0.5">
        {entries.map(item => {
          const id = `${item.dir}:${item.key}`;
          const isActive = activeEntry ? `${activeEntry.dir}:${activeEntry.key}` === id : false;
          return (
            <button
              key={id}
              onClick={() => setSelectedPort(id)}
              className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg border text-left font-mono text-[10.5px] transition-colors ${
                isActive
                  ? 'border-cyan-400/60 bg-cyan-500/12 text-slate-100'
                  : 'border-slate-800 bg-[#0d1526] text-slate-300 hover:border-slate-700'
              }`}
            >
              <span className={`text-[9px] font-bold px-1 py-0.5 rounded shrink-0 ${item.dir === 'out' ? 'bg-cyan-500/20 text-cyan-200' : 'bg-slate-800 text-slate-400'}`}>
                {item.dir === 'out' ? 'OUT' : 'IN'}
              </span>
              <span className="font-semibold text-slate-200 shrink-0">{item.key}</span>
              <span className="text-slate-400 truncate flex-1">{fmtVal(item.value)}</span>
              <Eye size={11} className="text-slate-500 shrink-0" />
            </button>
          );
        })}
      </div>

      {activeEntry && inspected && (
        <div className="rounded-lg border border-slate-800 bg-[#08101e] overflow-hidden">
          <div className="px-2.5 py-1.5 bg-slate-900/70 border-b border-slate-800 flex items-center gap-1.5 text-[10.5px]">
            <Database size={11} className="text-cyan-300 shrink-0" />
            <span className="font-mono font-bold text-slate-200 truncate flex-1">
              {activeEntry.key} · {inspected.title}
            </span>
            {inspected.kind === 'entities' && inspected.totalCount > 0 && (
              <button
                onClick={highlightAll}
                className="px-1.5 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 text-[9.5px] font-semibold inline-flex items-center gap-1 shrink-0"
                title="Surligner ces entités dans l’aperçu DWG"
              >
                <Crosshair size={10} /> CAD
              </button>
            )}
            <button
              onClick={() => setViewMode(m => (m === 'table' ? 'json' : 'table'))}
              className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[9.5px] font-mono inline-flex items-center gap-1 shrink-0"
            >
              <Table2 size={10} /> {viewMode === 'table' ? 'JSON' : 'Table'}
            </button>
            <button
              onClick={copyJson}
              className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-100 shrink-0"
              title="Copier la valeur JSON"
            >
              {copied ? <Check size={11} className="text-emerald-300" /> : <Copy size={11} />}
            </button>
          </div>

          {viewMode === 'json' ? (
            <pre className="p-2.5 font-mono text-[10px] leading-relaxed text-sky-100 max-h-56 overflow-auto select-text">
              {inspected.rawJson}
            </pre>
          ) : (
            <div className="max-h-56 overflow-auto">
              {inspected.rows.length > 0 && inspected.columns.length > 0 ? (
                <table className="w-full text-[10px] font-mono">
                  <thead className="bg-slate-900/90 text-slate-400 sticky top-0">
                    <tr>
                      {inspected.columns.map(col => (
                        <th key={col} className="text-left px-2 py-1 font-semibold whitespace-nowrap">{col}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {inspected.rows.slice(0, 40).map((row, ri) => (
                      <tr key={ri} className="border-t border-slate-800/70 hover:bg-slate-800/40">
                        {inspected.columns.map(col => {
                          const cellVal = row[col];
                          const isHandle = col === 'handle' && typeof cellVal === 'string';
                          return (
                            <td key={col} className="px-2 py-1 whitespace-nowrap text-slate-300 tabular-nums max-w-[140px] truncate">
                              {isHandle ? (
                                <button
                                  onClick={() => onHighlightHandles([String(cellVal)], `Entité ${String(cellVal)} localisée`)}
                                  className="text-cyan-300 hover:underline font-bold"
                                  title="Localiser dans le dessin"
                                >
                                  {String(cellVal)}
                                </button>
                              ) : (
                                String(cellVal ?? '—')
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="p-3 text-center text-[10.5px] text-slate-500">Aucune ligne à afficher.</div>
              )}
              {inspected.totalCount > 40 && (
                <div className="px-2 py-1 text-[9.5px] font-mono text-slate-500 border-t border-slate-800">
                  Affichage limité aux 40 premières entrées sur {inspected.totalCount}.
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
