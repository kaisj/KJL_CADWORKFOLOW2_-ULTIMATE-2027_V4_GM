import { ChevronDown } from 'lucide-react';
import { colorPickerService } from '../design/ColorPickerService';
import {
  colorDisplayLabel, colorFromAci, decodeColorValue, encodeColorValue, ColorSelection,
} from '../utils/colorValue';

interface Props {
  value: unknown;
  onChange: (encoded: string) => void;
  disabled?: boolean;
  compact?: boolean;
  swatchOnly?: boolean;
  allowInherited?: boolean;
  title?: string;
  subtitle?: string;
  className?: string;
}

/** Déclencheur centralisé du sélecteur de couleur AutoCAD (ACI/RGB). */
export function ColorPickerField({
  value,
  onChange,
  disabled = false,
  compact = false,
  swatchOnly = false,
  allowInherited = false,
  title = 'Choisir une couleur ACI ou RGB',
  subtitle = 'Indice des couleurs AutoCAD (ACI 1–255) ou couleur vraie RGB',
  className = '',
}: Props) {
  const sel = decodeColorValue(value);

  const openPicker = async () => {
    if (disabled) return;
    const picked: ColorSelection | null = await colorPickerService.pick({
      title,
      subtitle,
      initial: sel,
      allowInherited,
    });
    if (picked) onChange(encodeColorValue(picked));
  };

  if (swatchOnly) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => void openPicker()}
        title={`${title} — ${colorDisplayLabel(sel)}`}
        aria-label="Choisir la couleur"
        className={`relative shrink-0 rounded-md border border-slate-600/80 hover:border-cyan-400/80 transition-all disabled:opacity-40 ${compact ? 'w-6 h-6' : 'w-7 h-7'} ${className}`}
        style={{ background: sel.hex }}
      >
        <span className="absolute inset-0 rounded-[4px] shadow-inner shadow-black/40 pointer-events-none" />
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => void openPicker()}
      className={`flex items-center gap-1.5 min-w-0 bg-[#08101e] border border-slate-700/70 rounded px-1.5 py-1 text-[11px] text-slate-200 hover:border-cyan-500/60 disabled:opacity-40 ${className}`}
    >
      <span className="w-4 h-4 rounded-sm border border-black/50 shrink-0" style={{ background: sel.hex }} />
      <span className="font-mono truncate">{colorDisplayLabel(sel)}</span>
      <ChevronDown size={11} className="text-slate-500 shrink-0 ml-auto" />
    </button>
  );
}

export function colorValueFromAci(aci = 7): string {
  return encodeColorValue(colorFromAci(aci));
}
