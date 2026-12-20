import { useEffect, useRef, useState } from 'react';
import { Minimize2, Pencil, X } from 'lucide-react';

export interface SubWorkflowNameModalProps {
  mode: 'create' | 'rename';
  initialName: string;
  initialDescription?: string;
  nodeCount?: number;
  internalEdgeCount?: number;
  externalEdgeCount?: number;
  onSubmit: (name: string, description: string) => void;
  onClose: () => void;
}

export function SubWorkflowNameModal({
  mode,
  initialName,
  initialDescription = '',
  nodeCount,
  internalEdgeCount,
  externalEdgeCount,
  onSubmit,
  onClose,
}: SubWorkflowNameModalProps) {
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 20);
    return () => window.clearTimeout(t);
  }, []);

  const trimmed = name.trim();
  const isCreate = mode === 'create';
  const Icon = isCreate ? Minimize2 : Pencil;

  const handleConfirm = () => {
    if (!trimmed) return;
    onSubmit(trimmed, description.trim());
  };

  return (
    <div
      className="kjl-backdrop fixed inset-0 z-[78] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm select-none"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="kjl-sw-dlg-title"
    >
      <form
        onSubmit={e => { e.preventDefault(); handleConfirm(); }}
        onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } }}
        onClick={e => e.stopPropagation()}
        className="kjl-modal-panel kjl-glass-strong w-full max-w-[440px] rounded-2xl border border-slate-700/80 overflow-hidden"
      >
        <div className="p-5">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl border border-cyan-500/40 bg-cyan-500/15 text-cyan-300 flex items-center justify-center shrink-0">
              <Icon size={18} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-start justify-between gap-2">
                <h2 id="kjl-sw-dlg-title" className="text-[14px] font-extrabold text-slate-50 leading-snug">
                  {isCreate ? 'Compacter en sous-workflow' : 'Renommer le sous-workflow'}
                </h2>
                <button type="button" onClick={onClose} className="kjl-btn-icon -mt-1 -mr-1" aria-label="Fermer">
                  <X size={15} />
                </button>
              </div>
              <p className="mt-1 text-[11.5px] text-slate-400 leading-relaxed">
                {isCreate
                  ? 'Donnez un nom clair à ce sous-workflow réutilisable. Vous pourrez le renommer ou le décompacter à tout moment.'
                  : 'Le nouveau nom sera appliqué dans la bibliothèque et sur toutes les instances du graphe.'}
              </p>
            </div>
          </div>

          {isCreate && nodeCount != null && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-slate-400">
              <span className="px-2 py-0.5 rounded bg-slate-800/80 border border-slate-700/70 text-cyan-200">{nodeCount} nœuds</span>
              {internalEdgeCount != null && (
                <span className="px-2 py-0.5 rounded bg-slate-800/80 border border-slate-700/70">{internalEdgeCount} liens internes</span>
              )}
              {externalEdgeCount != null && externalEdgeCount > 0 && (
                <span className="px-2 py-0.5 rounded bg-slate-800/80 border border-slate-700/70 text-emerald-300">{externalEdgeCount} liens frontière</span>
              )}
            </div>
          )}

          <div className="mt-4 space-y-3">
            <label className="block">
              <span className="block text-[11px] font-semibold text-slate-300 mb-1">Nom du sous-workflow</span>
              <input
                ref={inputRef}
                type="text"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="Ex. Nettoyage calques ARCHI"
                maxLength={80}
                className="w-full px-3 py-2 rounded-lg bg-[#08101e] border border-slate-700/80 focus:border-cyan-400 focus:outline-none text-[12.5px] font-semibold text-slate-100 placeholder:text-slate-600"
              />
            </label>
            {isCreate && (
              <label className="block">
                <span className="block text-[11px] font-semibold text-slate-400 mb-1">Description <span className="font-normal text-slate-500">(optionnel)</span></span>
                <input
                  type="text"
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  placeholder="Résumé rapide de ce que fait ce bloc"
                  maxLength={140}
                  className="w-full px-3 py-1.5 rounded-lg bg-[#08101e] border border-slate-800 focus:border-cyan-500/60 focus:outline-none text-[11.5px] text-slate-200 placeholder:text-slate-600"
                />
              </label>
            )}
          </div>
        </div>

        <div className="px-5 py-3 bg-[#08101e]/70 border-t border-slate-800 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="kjl-btn kjl-btn-ghost">
            Annuler
          </button>
          <button
            type="submit"
            disabled={!trimmed}
            className="kjl-btn kjl-btn-primary disabled:opacity-40 disabled:pointer-events-none"
          >
            {isCreate ? 'Compacter' : 'Renommer'}
          </button>
        </div>
      </form>
    </div>
  );
}
