import { useEffect, useMemo, useRef, useState } from 'react';
import { Palette, Pipette, X } from 'lucide-react';
import { colorPickerService } from '../ColorPickerService';
import { useActiveColorPicker } from '../useDesignSystem';
import { ACI_HEX, aciLabel, aciToHex, isAciInherited } from '../../utils/cadColors';
import {
  ColorSelection, colorFromAci, colorFromRgb, hexToRgb, hsvToRgb,
  nearestAci, rgbToHex, rgbToHsv,
} from '../../utils/colorValue';

type PickerTab = 'aci' | 'rgb';

const STANDARD_ACI = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const GRAY_ACI = [250, 251, 252, 253, 254, 255];
const HUE_SWATCHES = Array.from({ length: 24 }, (_, h) =>
  Array.from({ length: 10 }, (_, o) => (h + 1) * 10 + o),
).flat();

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const clampByte = (n: number) => Math.max(0, Math.min(255, Math.round(Number.isFinite(n) ? n : 0)));

export function ColorPickerModal() {
  const picker = useActiveColorPicker();
  const [tab, setTab] = useState<PickerTab>('aci');
  const [aci, setAci] = useState(7);
  const [rgb, setRgb] = useState({ r: 255, g: 255, b: 255 });
  const [hsv, setHsv] = useState({ h: 0, s: 0, v: 1 });
  const [hexDraft, setHexDraft] = useState('#FFFFFF');
  const ringRef = useRef<HTMLDivElement>(null);
  const squareRef = useRef<HTMLDivElement>(null);
  const colorInputRef = useRef<HTMLInputElement>(null);
  const ringDragging = useRef(false);
  const squareDragging = useRef(false);

  useEffect(() => {
    if (!picker) return;
    const init = picker.initial;
    setTab(init.trueColor ? 'rgb' : 'aci');
    setAci(init.aci);
    setRgb({ r: init.r, g: init.g, b: init.b });
    setHsv(rgbToHsv(init.r, init.g, init.b));
    setHexDraft(init.hex);
  }, [picker?.id]);

  useEffect(() => {
    if (!picker) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        colorPickerService.cancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [picker]);

  useEffect(() => {
    setHexDraft(rgbToHex(rgb.r, rgb.g, rgb.b));
  }, [rgb.r, rgb.g, rgb.b]);

  const selected = useMemo<ColorSelection>(() => {
    if (!picker) return colorFromAci(7);
    return tab === 'aci'
      ? colorFromAci(aci)
      : colorFromRgb(rgb.r, rgb.g, rgb.b, aci);
  }, [picker, tab, aci, rgb.r, rgb.g, rgb.b]);

  if (!picker) return null;

  const syncFromRgb = (r: number, g: number, b: number, keepAci?: number) => {
    const rr = clampByte(r), gg = clampByte(g), bb = clampByte(b);
    setRgb({ r: rr, g: gg, b: bb });
    setHsv(rgbToHsv(rr, gg, bb));
    setAci(keepAci !== undefined ? keepAci : nearestAci(rr, gg, bb));
  };

  const selectAci = (n: number) => {
    const minAci = picker.allowInherited ? 0 : 1;
    const val = Math.max(minAci, Math.min(256, Math.round(Number.isFinite(n) ? n : minAci)));
    setAci(val);
    const c = colorFromAci(val);
    setRgb({ r: c.r, g: c.g, b: c.b });
    setHsv(rgbToHsv(c.r, c.g, c.b));
  };

  const applyHsv = (h: number, s: number, v: number) => {
    const nh = ((h % 360) + 360) % 360;
    const ns = clamp01(s);
    const nv = clamp01(v);
    setHsv({ h: nh, s: ns, v: nv });
    const c = hsvToRgb(nh, ns, nv);
    setRgb(c);
    setAci(nearestAci(c.r, c.g, c.b));
  };

  const commitHex = (raw: string) => {
    const c = hexToRgb(raw);
    if (!c) {
      setHexDraft(rgbToHex(rgb.r, rgb.g, rgb.b));
      return;
    }
    syncFromRgb(c.r, c.g, c.b);
    setHexDraft(rgbToHex(c.r, c.g, c.b));
  };

  const pickSquareAt = (clientX: number, clientY: number) => {
    const el = squareRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const s = clamp01((clientX - rect.left) / rect.width);
    const v = 1 - clamp01((clientY - rect.top) / rect.height);
    applyHsv(hsv.h, s, v);
  };

  const pickHueAt = (clientX: number, clientY: number) => {
    const el = ringRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    const hue = (Math.atan2(dy, dx) * 180 / Math.PI + 90 + 360) % 360;
    applyHsv(hue, hsv.s, hsv.v);
  };

  const openEyedropper = async () => {
    type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> };
    const ctor = (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper;
    if (!ctor) {
      colorInputRef.current?.click();
      return;
    }
    try {
      const result = await new ctor().open();
      const c = hexToRgb(result.sRGBHex);
      if (c) syncFromRgb(c.r, c.g, c.b);
    } catch {
      // Annulation utilisateur : aucune modification.
    }
  };

  const apply = () => {
    const result = tab === 'aci'
      ? colorFromAci(aci)
      : colorFromRgb(rgb.r, rgb.g, rgb.b, aci);
    colorPickerService.settle(result);
  };

  const hueHandleRad = (hsv.h - 90) * Math.PI / 180;
  const ringCenter = 120;
  const ringRadius = 103;
  const hueHandleX = ringCenter + Math.cos(hueHandleRad) * ringRadius;
  const hueHandleY = ringCenter + Math.sin(hueHandleRad) * ringRadius;
  const hslHue = `hsl(${hsv.h} 100% 50%)`;

  return (
    <div
      className="kjl-backdrop fixed inset-0 z-[85] flex items-center justify-center p-3 bg-black/70 backdrop-blur-sm select-none"
      onClick={() => colorPickerService.cancel()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="kjl-color-picker-title"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="kjl-modal-panel kjl-glass-strong w-full max-w-[840px] max-h-[94vh] rounded-2xl border border-slate-700/80 overflow-hidden flex flex-col shadow-2xl shadow-black/70"
      >
        <div className="flex items-start gap-3 px-4 py-3 border-b border-slate-800 bg-[#0b1220]">
          <div className="w-9 h-9 rounded-lg bg-cyan-500/15 border border-cyan-500/35 text-cyan-300 flex items-center justify-center shrink-0">
            <Palette size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="kjl-color-picker-title" className="text-[14px] font-extrabold text-slate-50 leading-snug">{picker.title}</h2>
            <p className="text-[11px] text-slate-400 leading-snug mt-0.5">{picker.subtitle}</p>
          </div>
          <button type="button" onClick={() => colorPickerService.cancel()} className="kjl-btn-icon -mt-0.5 -mr-0.5" aria-label="Fermer">
            <X size={16} />
          </button>
        </div>

        <div className="flex border-b border-slate-800 bg-[#08101e] px-4 gap-1">
          {([
            ['aci', 'PALETTE ACI'],
            ['rgb', 'COULEUR RGB'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-4 py-2 text-[11px] font-black tracking-wide border-b-2 transition-colors ${
                tab === id
                  ? 'border-cyan-400 text-cyan-300'
                  : 'border-transparent text-slate-500 hover:text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="p-4 overflow-y-auto flex flex-col sm:flex-row gap-4">
          <div className="flex-1 min-w-0">
            {tab === 'aci' ? (
              <div className="space-y-3">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Couleurs standard</div>
                  <div className="flex flex-wrap gap-1">
                    {STANDARD_ACI.map(n => (
                      <button
                        key={n}
                        type="button"
                        title={aciLabel(n)}
                        onClick={() => selectAci(n)}
                        style={{ background: ACI_HEX[n] }}
                        className={`w-7 h-7 rounded-md border-2 transition-transform hover:scale-110 ${
                          aci === n && !isAciInherited(aci) ? 'border-white ring-2 ring-cyan-400' : 'border-black/50 hover:border-white/70'
                        }`}
                      />
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Nuances &amp; niveaux de gris</div>
                  <div className="flex flex-wrap gap-1 mb-2">
                    {GRAY_ACI.map(n => (
                      <button
                        key={n}
                        type="button"
                        title={aciLabel(n)}
                        onClick={() => selectAci(n)}
                        style={{ background: ACI_HEX[n] }}
                        className={`w-7 h-7 rounded-md border-2 transition-transform hover:scale-110 ${
                          aci === n ? 'border-white ring-2 ring-cyan-400' : 'border-black/50 hover:border-white/70'
                        }`}
                      />
                    ))}
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#070d19] p-2 overflow-x-auto">
                    <div
                      className="grid gap-[2px] w-max"
                      style={{ gridTemplateRows: 'repeat(10, 20px)', gridAutoFlow: 'column', gridAutoColumns: '20px' }}
                    >
                      {HUE_SWATCHES.map(n => (
                        <button
                          key={n}
                          type="button"
                          title={aciLabel(n)}
                          onClick={() => selectAci(n)}
                          style={{ background: ACI_HEX[n] }}
                          className={`w-5 h-5 rounded-[3px] border transition-transform hover:scale-125 hover:z-10 ${
                            aci === n
                              ? 'border-white ring-2 ring-cyan-400 z-10'
                              : 'border-black/40 hover:border-white/80'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                </div>
                {picker.allowInherited && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => selectAci(256)}
                      className={`flex-1 text-[11px] font-bold py-1.5 rounded-md border ${
                        aci === 256 ? 'bg-cyan-500/25 border-cyan-400/60 text-cyan-100' : 'bg-slate-800/70 border-slate-700 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      ByLayer (256)
                    </button>
                    <button
                      type="button"
                      onClick={() => selectAci(0)}
                      className={`flex-1 text-[11px] font-bold py-1.5 rounded-md border ${
                        aci === 0 ? 'bg-cyan-500/25 border-cyan-400/60 text-cyan-100' : 'bg-slate-800/70 border-slate-700 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      ByBlock (0)
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="grid md:grid-cols-[240px_1fr] gap-4 items-start">
                <div className="mx-auto md:mx-0">
                  <div
                    ref={ringRef}
                    className="relative rounded-full cursor-crosshair touch-none"
                    style={{
                      width: 240,
                      height: 240,
                      background: 'conic-gradient(from 0deg, hsl(0 100% 50%), hsl(60 100% 50%), hsl(120 100% 50%), hsl(180 100% 50%), hsl(240 100% 50%), hsl(300 100% 50%), hsl(360 100% 50%))',
                    }}
                    onPointerDown={e => {
                      e.preventDefault();
                      ringDragging.current = true;
                      e.currentTarget.setPointerCapture(e.pointerId);
                      pickHueAt(e.clientX, e.clientY);
                    }}
                    onPointerMove={e => {
                      if (!ringDragging.current) return;
                      pickHueAt(e.clientX, e.clientY);
                    }}
                    onPointerUp={() => { ringDragging.current = false; }}
                    onPointerCancel={() => { ringDragging.current = false; }}
                  >
                    <div
                      className="absolute rounded-full pointer-events-none"
                      style={{ inset: 22, background: 'var(--kjl-bg-surface, #0b1220)', boxShadow: 'inset 0 0 0 1px rgba(148,163,184,0.25)' }}
                    />
                    <div
                      ref={squareRef}
                      className="absolute rounded-md cursor-crosshair touch-none overflow-hidden shadow-lg shadow-black/50"
                      style={{
                        width: 128,
                        height: 128,
                        left: '50%',
                        top: '50%',
                        transform: 'translate(-50%, -50%)',
                        background: `linear-gradient(to top, #000, rgba(0,0,0,0)), linear-gradient(to right, #fff, rgba(255,255,255,0)), ${hslHue}`,
                      }}
                      onPointerDown={e => {
                        e.preventDefault();
                        e.stopPropagation();
                        squareDragging.current = true;
                        e.currentTarget.setPointerCapture(e.pointerId);
                        pickSquareAt(e.clientX, e.clientY);
                      }}
                      onPointerMove={e => {
                        if (!squareDragging.current) return;
                        e.stopPropagation();
                        pickSquareAt(e.clientX, e.clientY);
                      }}
                      onPointerUp={e => { e.stopPropagation(); squareDragging.current = false; }}
                      onPointerCancel={e => { e.stopPropagation(); squareDragging.current = false; }}
                    >
                      <div
                        className="absolute w-3.5 h-3.5 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.65)] pointer-events-none"
                        style={{
                          left: `${hsv.s * 100}%`,
                          top: `${(1 - hsv.v) * 100}%`,
                          transform: 'translate(-50%, -50%)',
                          background: rgbToHex(rgb.r, rgb.g, rgb.b),
                        }}
                      />
                    </div>
                    <div
                      className="absolute w-4 h-4 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.7)] pointer-events-none"
                      style={{
                        left: hueHandleX - 8,
                        top: hueHandleY - 8,
                        background: hslHue,
                      }}
                    />
                  </div>
                </div>
                <div className="space-y-2.5 min-w-0">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Code hexadécimal</label>
                    <input
                      type="text"
                      value={hexDraft}
                      spellCheck={false}
                      onChange={e => setHexDraft(e.target.value.toUpperCase())}
                      onBlur={e => commitHex(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commitHex(hexDraft); } }}
                      className="w-full bg-[#08101e] border border-slate-700/70 rounded-md px-2.5 py-1.5 text-[12px] font-mono text-slate-100 outline-none focus:border-cyan-500/70"
                      placeholder="#FF0000"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Canaux RGB</label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {([
                        ['R', rgb.r, (v: number) => syncFromRgb(v, rgb.g, rgb.b)],
                        ['G', rgb.g, (v: number) => syncFromRgb(rgb.r, v, rgb.b)],
                        ['B', rgb.b, (v: number) => syncFromRgb(rgb.r, rgb.g, v)],
                      ] as const).map(([label, val, setter]) => (
                        <label key={label} className="block">
                          <span className="block text-[9.5px] text-slate-500 font-semibold mb-0.5">{label}</span>
                          <input
                            type="number"
                            min={0}
                            max={255}
                            value={val}
                            onChange={e => setter(clampByte(Number(e.target.value)))}
                            className="w-full bg-[#08101e] border border-slate-700/70 rounded-md px-2 py-1 text-[11px] font-mono text-slate-100 outline-none focus:border-cyan-500/70"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void openEyedropper()}
                    className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-[11px] font-bold text-slate-200"
                  >
                    <Pipette size={13} className="text-cyan-300" />
                    Pipette · choisir une couleur à l’écran
                  </button>
                  <input
                    ref={colorInputRef}
                    type="color"
                    className="hidden"
                    value={rgbToHex(rgb.r, rgb.g, rgb.b)}
                    onChange={e => {
                      const c = hexToRgb(e.target.value);
                      if (c) syncFromRgb(c.r, c.g, c.b);
                    }}
                  />
                  <div className="text-[10px] text-slate-500 leading-snug">
                    Teinte {Math.round(hsv.h)}° · Saturation {Math.round(hsv.s * 100)}% · Valeur {Math.round(hsv.v * 100)}%
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="w-full sm:w-[224px] shrink-0 rounded-xl border border-slate-800 bg-[#070d19] p-3 flex flex-col gap-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Sélection actuelle</div>
            <div
              className="w-full h-20 rounded-lg border border-white/20 shadow-inner shadow-black/40"
              style={{ background: selected.hex }}
            />
            <div className="space-y-1">
              <div className="text-[12px] font-extrabold text-slate-100 truncate">
                {tab === 'aci' ? aciLabel(aci) : `RGB · ${rgb.r}, ${rgb.g}, ${rgb.b}`}
              </div>
              <div className="text-[11px] font-mono text-cyan-300">RGB : {selected.r}, {selected.g}, {selected.b}</div>
              <div className="text-[10.5px] font-mono text-slate-400">HEX : {selected.hex}</div>
              <div className="text-[10.5px] font-mono text-slate-400">Type : {tab === 'aci' ? 'Index ACI' : 'Couleur vraie RGB'}</div>
            </div>
            {tab === 'aci' ? (
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Index ACI</label>
                <input
                  type="number"
                  min={picker.allowInherited ? 0 : 1}
                  max={picker.allowInherited ? 256 : 255}
                  value={aci}
                  onChange={e => selectAci(Number(e.target.value) || 0)}
                  className="w-full bg-[#08101e] border border-slate-700/70 rounded-md px-2 py-1.5 text-[12px] font-mono text-slate-100 outline-none focus:border-cyan-500/70"
                />
                {isAciInherited(aci) && (
                  <div className="text-[10px] text-amber-300/90 mt-1">
                    {aci === 256 ? 'ByLayer : couleur héritée du calque' : 'ByBlock : couleur héritée du bloc'}
                  </div>
                )}
              </div>
            ) : (
              <div className="text-[10px] text-slate-500 leading-snug">
                ACI le plus proche : <span className="font-mono text-slate-300">{aci}</span> ({aciToHex(aci)})
              </div>
            )}
          </div>
        </div>

        <div className="px-4 py-3 bg-[#08101e]/70 border-t border-slate-800 flex items-center justify-end gap-2">
          <button type="button" onClick={() => colorPickerService.cancel()} className="kjl-btn kjl-btn-ghost">
            Annuler
          </button>
          <button type="button" onClick={apply} className="kjl-btn kjl-btn-primary">
            {picker.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
