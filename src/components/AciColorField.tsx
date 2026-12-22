import { colorPickerService } from '../design/ColorPickerService';
import { aciLabel, aciToHex, isAciInherited } from '../utils/cadColors';

interface Props {
  value: number;
  onChange: (n: number) => void;
}

/** Champ ACI historique : ouvre désormais le sélecteur de couleur centralisé (ACI + RGB). */
export function AciColorField({ value, onChange }: Props) {
  const v = Number.isFinite(value) ? Math.round(value) : 256;

  const openPicker = async () => {
    const picked = await colorPickerService.pick({
      title: 'Choisir une couleur ACI ou RGB',
      subtitle: 'Indice des couleurs AutoCAD (ACI 0–256) ou couleur vraie RGB convertie vers l’ACI le plus proche',
      initial: v,
      allowInherited: true,
    });
    if (picked) onChange(picked.aci);
  };

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => void openPicker()}
        title="Ouvrir le sélecteur de couleur AutoCAD"
        className="flex items-center gap-1.5 flex-1 min-w-0 bg-[#08101e] border border-slate-700/70 rounded px-1.5 py-1 text-[11px] text-slate-200 hover:border-cyan-500/50"
      >
        <span className="w-4 h-4 rounded-sm border border-black/50 shrink-0" style={{ background: aciToHex(v) }} />
        <span className="font-mono truncate">{aciLabel(v)}</span>
      </button>
      <input
        type="number"
        min={0}
        max={256}
        value={v}
        onChange={e => onChange(Math.max(0, Math.min(256, Math.round(Number(e.target.value) || 0))))}
        className="w-14 bg-[#08101e] border border-slate-700/70 rounded px-1.5 py-1 text-[11px] font-mono text-slate-200 outline-none focus:border-cyan-500/60"
      />
      {isAciInherited(v) && (
        <span className="sr-only">{v === 256 ? 'Couleur du calque' : 'Couleur du bloc'}</span>
      )}
    </div>
  );
}
