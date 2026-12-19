export interface SimSpeedPreset {
  id: 'turbo' | 'fast' | 'normal' | 'fluid' | 'slow';
  label: string;
  ms: number;
  desc: string;
}

export const SIM_SPEED_PRESETS: SimSpeedPreset[] = [
  { id: 'turbo', label: 'Turbo', ms: 0, desc: 'Sans délai (instantané)' },
  { id: 'fast', label: '2×', ms: 220, desc: 'Exécution rapide' },
  { id: 'normal', label: '1×', ms: 520, desc: 'Cadence recommandée' },
  { id: 'fluid', label: '0.5×', ms: 900, desc: 'Lecture posée du flux' },
  { id: 'slow', label: 'Lent', ms: 1400, desc: 'Démonstration pas à pas' },
];

export interface SimulationTimingContext {
  simulation: boolean;
  isLive: boolean;
  stepMode: boolean;
  hasUpstreamFlow: boolean;
  smartAnimations: boolean;
}

export interface SimulationTimings {
  totalMs: number;
  signalTravelMs: number;
  nodeRunMs: number;
}

const MIN_STEP_MS = 0;
const MAX_STEP_MS = 2000;
const LIVE_WRITE_MAX_MS = 180;

function clampMs(ms: number): number {
  if (!Number.isFinite(ms)) return 520;
  return Math.max(MIN_STEP_MS, Math.min(MAX_STEP_MS, Math.round(ms)));
}

/**
 * Répartit la durée totale par nœud entre l'arrivée du flux sur les liens entrants
 * et le temps de traitement affiché sur le nœud actif.
 */
export function computeSimulationTimings(
  rawStepMs: number,
  ctx: SimulationTimingContext,
): SimulationTimings {
  const base = clampMs(rawStepMs);
  const totalMs = !ctx.simulation && ctx.isLive && !ctx.stepMode
    ? Math.min(base, LIVE_WRITE_MAX_MS)
    : base;

  if (totalMs <= 0) {
    return { totalMs: 0, signalTravelMs: 0, nodeRunMs: 0 };
  }

  if (ctx.hasUpstreamFlow && ctx.smartAnimations) {
    const signalTravelMs = Math.max(1, Math.round(totalMs * 0.42));
    const nodeRunMs = Math.max(1, totalMs - signalTravelMs);
    return {
      totalMs: signalTravelMs + nodeRunMs,
      signalTravelMs,
      nodeRunMs,
    };
  }

  return {
    totalMs,
    signalTravelMs: 0,
    nodeRunMs: totalMs,
  };
}

/** Libellé court affiché dans le bouton de cadence de l'en-tête. */
export function formatSpeedBadge(rawStepMs: number): string {
  const ms = clampMs(rawStepMs);
  if (ms === 0) return 'Turbo';
  if (Math.abs(ms - 220) <= 30) return '2×';
  if (Math.abs(ms - 520) <= 40) return '1×';
  if (Math.abs(ms - 900) <= 60) return '0.5×';
  if (Math.abs(ms - 1400) <= 80) return '0.3×';
  return `${ms} ms`;
}

/** Durée (en secondes) du trajet visuel d'un paquet sur un lien SVG. */
export function getWireFlowDurationSec(rawStepMs: number): number {
  const ms = clampMs(rawStepMs);
  if (ms <= 0) return 0.25;
  return Number(Math.max(0.32, Math.min(2.4, 0.28 + ms / 850)).toFixed(2));
}
