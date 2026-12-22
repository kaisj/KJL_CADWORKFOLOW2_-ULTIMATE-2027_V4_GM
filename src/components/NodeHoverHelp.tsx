import { createPortal } from 'react-dom';
import { AlertTriangle, Info } from 'lucide-react';
import { TYPE_COLORS, catColor, catLabel, fmtVal, type NodeDef } from '../catalog';
import { describePort, multipleOutputsHint } from '../utils/nodeHelp';

export interface HoverHelpAnchor {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface NodeHoverHelpProps {
  def: NodeDef | null;
  nodeTitle?: string;
  currentParams?: Record<string, unknown>;
  anchor: HoverHelpAnchor | null;
}

const PANEL_W = 356;
const MAX_PARAMS = 5;

function clampPanel(anchor: HoverHelpAnchor, estHeight: number) {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  let left = anchor.left + anchor.width + 14;
  if (left + PANEL_W > vw - 8) left = anchor.left - PANEL_W - 14;
  left = Math.max(8, Math.min(vw - PANEL_W - 8, left));
  const safeH = Math.min(estHeight, vh - 16);
  const top = Math.max(8, Math.min(vh - safeH - 8, anchor.top));
  return { left, top };
}

export function NodeHoverHelp({ def, nodeTitle, currentParams, anchor }: NodeHoverHelpProps) {
  if (!def || !anchor) return null;

  const accent = catColor(def.cat);
  const params = def.params || [];
  const shownParams = params.slice(0, MAX_PARAMS);
  const hiddenParams = params.length - shownParams.length;
  const variants = def.variants || [];
  const multiHint = multipleOutputsHint(def);

  const portRows = def.ins.length + def.outs.length;
  const estHeight = 152 + portRows * 48 + (multiHint ? 92 : 0)
    + (shownParams.length ? 34 + shownParams.length * 26 : 0)
    + (variants.length ? 36 : 0);
  const { left, top } = clampPanel(anchor, estHeight);

  const panel = (
    <div
      role="tooltip"
      id="kjl-node-hover-help"
      data-node-help="1"
      style={{ left, top, width: PANEL_W, maxHeight: 'calc(100vh - 16px)' }}
      className="kjl-help-tip-popover fixed z-[70] pointer-events-none rounded-xl overflow-hidden text-left"
    >
      <div className="h-[3px] w-full" style={{ background: accent }} />
      <div className="px-3.5 py-3">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-bold text-[var(--kjl-text-strong)] leading-snug truncate" title={nodeTitle || def.name}>
              {nodeTitle || def.name}
            </div>
            <div className="mt-0.5 text-[9.5px] font-mono text-[var(--kjl-text-muted)] truncate">
              {def.code} · {catLabel(def.cat)} · moteur {def.engine}
            </div>
          </div>
          {def.destructive && (
            <span className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[8.5px] font-bold uppercase tracking-wide bg-rose-500/15 text-rose-300 border border-rose-500/40">
              <AlertTriangle size={9} /> Destructif
            </span>
          )}
        </div>

        <p className="mt-2 text-[11px] leading-relaxed text-[var(--kjl-text-secondary)]">
          {def.desc || 'Aucune description disponible pour ce nœud.'}
        </p>

        {def.ins.length > 0 && (
          <div className="mt-2.5">
            <div className="text-[9px] font-bold uppercase tracking-wider text-[var(--kjl-text-muted)] mb-1">Entrées</div>
            <div className="space-y-1.5">
              {def.ins.map(p => {
                const col = TYPE_COLORS[p.type] || '#94a3b8';
                return (
                  <div key={p.name} className="flex items-start gap-1.5">
                    <span className="mt-[5px] w-2 h-2 rounded-full shrink-0" style={{ background: col }} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10.5px] font-mono font-semibold text-[var(--kjl-text-strong)]">{p.name}</span>
                        <span className="text-[8px] font-mono px-1 py-[1px] rounded" style={{ color: col, background: `${col}1a`, border: `1px solid ${col}44` }}>{p.type}</span>
                        {p.def !== undefined && <span className="text-[8.5px] font-mono text-[var(--kjl-text-muted)]">défaut {fmtVal(p.def)}</span>}
                      </div>
                      <div className="text-[10px] leading-snug text-[var(--kjl-text-secondary)]">{describePort(def, 'in', p)}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {def.outs.length > 0 && (
          <div className="mt-2.5">
            <div className="text-[9px] font-bold uppercase tracking-wider text-[var(--kjl-text-muted)] mb-1">Sorties</div>
            <div className="space-y-1.5">
              {def.outs.map(p => {
                const col = TYPE_COLORS[p.type] || '#94a3b8';
                return (
                  <div key={p.name} className="flex items-start gap-1.5">
                    <span className="mt-[5px] w-2 h-2 rounded-full shrink-0" style={{ background: col }} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10.5px] font-mono font-semibold text-[var(--kjl-text-strong)]">{p.name}</span>
                        <span className="text-[8px] font-mono px-1 py-[1px] rounded" style={{ color: col, background: `${col}1a`, border: `1px solid ${col}44` }}>{p.type}</span>
                      </div>
                      <div className="text-[10px] leading-snug text-[var(--kjl-text-secondary)]">{describePort(def, 'out', p)}</div>
                    </div>
                  </div>
                );
              })}
            </div>
            {multiHint && (
              <div data-multi-outputs="1" className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2 py-1.5">
                <Info size={11} className="text-amber-300 shrink-0 mt-[1px]" />
                <div className="text-[10px] leading-snug text-amber-100/90">{multiHint}</div>
              </div>
            )}
          </div>
        )}

        {shownParams.length > 0 && (
          <div className="mt-2.5">
            <div className="text-[9px] font-bold uppercase tracking-wider text-[var(--kjl-text-muted)] mb-1">Paramètres clés</div>
            <div className="space-y-1">
              {shownParams.map(p => {
                const current = currentParams && currentParams[p.key] !== undefined ? currentParams[p.key] : p.def;
                return (
                  <div key={p.key} className="flex items-baseline justify-between gap-2 text-[10px]">
                    <span className="text-[var(--kjl-text-secondary)] truncate">{p.label.replace(' =', '')}</span>
                    <span className="font-mono text-[var(--kjl-text-strong)] shrink-0 max-w-[46%] truncate" title={fmtVal(current)}>{fmtVal(current)}</span>
                  </div>
                );
              })}
            </div>
            {hiddenParams > 0 && (
              <div className="mt-1 text-[9.5px] text-[var(--kjl-text-muted)]">+ {hiddenParams} autre{hiddenParams > 1 ? 's' : ''} paramètre{hiddenParams > 1 ? 's' : ''} dans l’inspecteur</div>
            )}
          </div>
        )}

        {variants.length > 0 && (
          <div className="mt-2.5" data-node-help-variants="1">
            <div className="text-[9px] font-bold uppercase tracking-wider text-[var(--kjl-text-muted)] mb-1">Variantes prêtes à l’emploi</div>
            <div className="text-[10px] leading-snug text-[var(--kjl-text-secondary)]">
              {variants.slice(0, 4).map(v => v.label).join(' · ')}{variants.length > 4 ? ` · +${variants.length - 4}` : ''}
              <span className="block mt-0.5 text-[9.5px] text-[var(--kjl-text-muted)]">Sélectionnables dans l’inspecteur du nœud (clic sur le nœud).</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return createPortal(panel, document.body);
}
