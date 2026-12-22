import { Sparkles, Workflow } from 'lucide-react';
import type { TemplateContext } from '../utils/templateContext';

interface Props {
  context: TemplateContext;
}

export function TemplateContextBanner({ context }: Props) {
  const isDeduced = context.kind === 'deduced' || context.kind === 'custom';
  const Icon = isDeduced ? Sparkles : Workflow;
  return (
    <div
      role="status"
      aria-label={`Fonction du workflow : ${context.label}`}
      data-template-banner="1"
      data-template-kind={context.kind}
      data-template-id={context.templateId || ''}
      className="kjl-glass-strong pointer-events-none rounded-2xl border border-slate-700/70 pl-3 pr-3 py-2 max-w-[min(460px,calc(100vw-96px))] select-none"
      style={{ borderLeft: `3px solid ${context.accent}` }}
    >
      <div className="flex items-center gap-2 flex-wrap">
        <span
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[8.5px] font-black uppercase tracking-wider shrink-0"
          style={{ color: context.accent, background: `${context.accent}1f`, border: `1px solid ${context.accent}55` }}
        >
          <Icon size={9} /> {context.badge}
        </span>
        <span className="text-[11.5px] font-bold text-slate-100 truncate max-w-[280px]" title={context.label}>{context.label}</span>
        <span className="text-[9px] font-mono text-slate-500 shrink-0">
          {context.nodeCount} nœud{context.nodeCount > 1 ? 's' : ''} · {context.edgeCount} lien{context.edgeCount > 1 ? 's' : ''}
        </span>
      </div>
      <div className="mt-1 text-[10.5px] leading-snug text-slate-300 line-clamp-3" title={context.desc}>{context.desc}</div>
      <div className="mt-1 text-[9px] text-slate-500 leading-snug">{context.note}</div>
    </div>
  );
}
