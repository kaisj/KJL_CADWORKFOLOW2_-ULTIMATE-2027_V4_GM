import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle } from 'lucide-react';

interface HelpTipProps {
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
  align?: 'left' | 'right';
}

const POPOVER_W = 264;

export function HelpTip({
  title,
  body,
  actionLabel,
  onAction,
  className = '',
  align = 'right',
}: HelpTipProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  const updatePos = useCallback(() => {
    const btn = btnRef.current;
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    const rawLeft = align === 'right' ? r.right - POPOVER_W : r.left;
    const left = Math.max(12, Math.min(window.innerWidth - POPOVER_W - 12, rawLeft));
    const top = Math.min(window.innerHeight - 140, r.bottom + 8);
    setPos({ top: Math.max(8, top), left });
  }, [align]);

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
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (btnRef.current?.contains(target) || popRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <span className={`relative inline-flex items-center shrink-0 ${className}`}>
      <button
        ref={btnRef}
        type="button"
        onClick={e => {
          e.stopPropagation();
          setOpen(v => !v);
        }}
        title={title}
        aria-label={title}
        aria-expanded={open}
        className="kjl-help-tip-btn inline-flex items-center justify-center w-5 h-5 rounded-full text-[var(--kjl-text-muted)] hover:text-[var(--kjl-accent)] transition-colors"
      >
        <HelpCircle size={13} />
      </button>
      {open && pos && createPortal(
        <div
          ref={popRef}
          role="dialog"
          aria-label={title}
          onClick={e => e.stopPropagation()}
          style={{ top: pos.top, left: pos.left, width: POPOVER_W }}
          className="kjl-help-tip-popover fixed z-[75] rounded-xl p-3 text-left"
        >
          <div className="text-[11.5px] font-semibold text-[var(--kjl-text-strong)] leading-snug">
            {title}
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-[var(--kjl-text-secondary)]">
            {body}
          </p>
          {actionLabel && onAction && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onAction();
              }}
              className="mt-2 text-[11px] font-semibold text-[var(--kjl-accent)] hover:underline"
            >
              {actionLabel} →
            </button>
          )}
        </div>,
        document.body,
      )}
    </span>
  );
}
