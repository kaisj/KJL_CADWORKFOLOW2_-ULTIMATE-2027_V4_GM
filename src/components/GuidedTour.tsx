import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Check, X } from 'lucide-react';
import type { HelpTour } from '../help/helpData';

interface GuidedTourProps {
  tour: HelpTour;
  onComplete: (tourId: HelpTour['id']) => void;
  onClose: () => void;
}

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const CARD_W = 336;
const CARD_EST_H = 196;
const GAP = 14;
const PAD = 6;

export function GuidedTour({ tour, onComplete, onClose }: GuidedTourProps) {
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState<SpotlightRect | null>(null);
  const [viewport, setViewport] = useState({ w: window.innerWidth, h: window.innerHeight });

  const step = tour.steps[stepIdx] ?? tour.steps[0];
  const isFirst = stepIdx === 0;
  const isLast = stepIdx >= tour.steps.length - 1;

  const measure = useCallback(() => {
    setViewport({ w: window.innerWidth, h: window.innerHeight });
    const el = document.querySelector(step.selector) as HTMLElement | null;
    if (!el) {
      setRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) {
      setRect(null);
      return;
    }
    setRect({
      top: Math.max(4, r.top - PAD),
      left: Math.max(4, r.left - PAD),
      width: Math.min(window.innerWidth - 8, r.width + PAD * 2),
      height: Math.min(window.innerHeight - 8, r.height + PAD * 2),
    });
  }, [step.selector]);

  useLayoutEffect(() => {
    measure();
    const el = document.querySelector(step.selector) as HTMLElement | null;
    const ro = typeof ResizeObserver !== 'undefined' && el ? new ResizeObserver(measure) : null;
    if (el && ro) ro.observe(el);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [measure, step.selector]);

  const handleNext = useCallback(() => {
    if (isLast) {
      onComplete(tour.id);
    } else {
      setStepIdx(i => Math.min(tour.steps.length - 1, i + 1));
    }
  }, [isLast, onComplete, tour.id, tour.steps.length]);

  const handlePrev = useCallback(() => {
    setStepIdx(i => Math.max(0, i - 1));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [handleNext, handlePrev, onClose]);

  const cardStyle = (() => {
    const cardW = Math.min(CARD_W, viewport.w - 24);
    if (!rect) {
      return {
        width: cardW,
        top: Math.max(24, (viewport.h - CARD_EST_H) / 2),
        left: Math.max(12, (viewport.w - cardW) / 2),
      };
    }

    const pref = step.placement || 'bottom';
    const clampLeft = (x: number) => Math.max(12, Math.min(viewport.w - cardW - 12, x));
    const clampTop = (y: number) => Math.max(12, Math.min(viewport.h - CARD_EST_H - 12, y));

    if (pref === 'right' && rect.left + rect.width + GAP + cardW <= viewport.w - 12) {
      return { width: cardW, left: rect.left + rect.width + GAP, top: clampTop(rect.top) };
    }
    if (pref === 'left' && rect.left - GAP - cardW >= 12) {
      return { width: cardW, left: rect.left - GAP - cardW, top: clampTop(rect.top) };
    }
    if (pref === 'top' && rect.top - GAP - CARD_EST_H >= 12) {
      return { width: cardW, left: clampLeft(rect.left + rect.width / 2 - cardW / 2), top: rect.top - GAP - CARD_EST_H };
    }
    if (rect.top + rect.height + GAP + CARD_EST_H <= viewport.h - 12) {
      return { width: cardW, left: clampLeft(rect.left + rect.width / 2 - cardW / 2), top: rect.top + rect.height + GAP };
    }
    if (rect.top - GAP - CARD_EST_H >= 12) {
      return { width: cardW, left: clampLeft(rect.left + rect.width / 2 - cardW / 2), top: rect.top - GAP - CARD_EST_H };
    }
    return {
      width: cardW,
      left: clampLeft(rect.left + rect.width / 2 - cardW / 2),
      top: clampTop(viewport.h - CARD_EST_H - 20),
    };
  })();

  const progressPct = Math.round(((stepIdx + 1) / tour.steps.length) * 100);

  return (
    <div className="fixed inset-0 z-[70] pointer-events-auto" role="dialog" aria-modal="true" aria-label={`Visite guidée : ${tour.title}`}>
      {/* SVG Spotlight Mask Scrim */}
      <svg
        className="fixed inset-0 w-full h-full pointer-events-auto"
        onClick={onClose}
        aria-hidden="true"
      >
        <defs>
          <mask id="kjl-tour-mask">
            <rect width="100%" height="100%" fill="white" />
            {rect && (
              <rect
                x={rect.left}
                y={rect.top}
                width={rect.width}
                height={rect.height}
                rx="10"
                ry="10"
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          width="100%"
          height="100%"
          fill="rgba(3, 7, 18, 0.66)"
          mask="url(#kjl-tour-mask)"
        />
      </svg>

      {/* Highlight ring around real target */}
      {rect && (
        <div
          className="kjl-tour-ring fixed rounded-[10px] pointer-events-none"
          style={{
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
          }}
        />
      )}

      {/* Floating Tour Card */}
      <div
        className="kjl-tour-card fixed rounded-2xl p-4"
        style={cardStyle}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-[var(--kjl-text-muted)] tabular-nums">
              {tour.title} · {stepIdx + 1} / {tour.steps.length}
            </div>
            <h3 className="mt-1 text-[14.5px] font-semibold text-[var(--kjl-text-strong)] leading-snug">
              {step.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Quitter la visite guidée"
            title="Quitter (Échap)"
            className="p-1.5 rounded-lg text-[var(--kjl-text-muted)] hover:text-[var(--kjl-text-strong)] hover:bg-[var(--kjl-bg-elevated)] transition-colors shrink-0"
          >
            <X size={15} />
          </button>
        </div>

        <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--kjl-text-secondary)]">
          {step.body}
        </p>

        {!rect && (
          <p className="mt-2 text-[11px] text-amber-400">
            Cet élément est actuellement masqué ou fermé dans votre espace de travail.
          </p>
        )}

        <div className="mt-3.5 h-1 w-full rounded-full overflow-hidden bg-[var(--kjl-bg-elevated)]">
          <div
            className="h-full rounded-full transition-transform duration-200 origin-left"
            style={{
              background: 'var(--kjl-accent)',
              transform: `scaleX(${progressPct / 100})`,
            }}
          />
        </div>

        <div className="mt-3.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="text-[11.5px] font-medium text-[var(--kjl-text-muted)] hover:text-[var(--kjl-text-strong)] transition-colors whitespace-nowrap shrink-0"
          >
            Quitter
          </button>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handlePrev}
              disabled={isFirst}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium border border-[var(--kjl-border)] text-[var(--kjl-text)] hover:bg-[var(--kjl-bg-elevated)] disabled:opacity-35 transition-colors whitespace-nowrap shrink-0"
            >
              <ChevronLeft size={13} />
              Précédent
            </button>
            <button
              type="button"
              onClick={handleNext}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11.5px] font-semibold transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
              style={{ background: 'var(--kjl-accent)', color: 'var(--kjl-accent-ink)' }}
            >
              {isLast ? (
                <>
                  <Check size={13} />
                  Terminer
                </>
              ) : (
                <>
                  Suivant
                  <ChevronRight size={13} />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
