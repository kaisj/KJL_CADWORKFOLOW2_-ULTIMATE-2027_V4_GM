import { ACI_HEX, aciLabel, aciToHex, isAciInherited } from './cadColors';

export interface RgbColor { r: number; g: number; b: number; }

export interface ColorSelection {
  aci: number;
  r: number;
  g: number;
  b: number;
  hex: string;
  trueColor: boolean;
}

const clampByte = (n: number) => Math.max(0, Math.min(255, Math.round(Number.isFinite(n) ? n : 0)));
const clampAci = (n: number) => {
  const v = Math.round(Number.isFinite(n) ? n : 7);
  if (v <= 0) return 0;
  if (v >= 256) return 256;
  return v;
};

export function rgbToHex(r: number, g: number, b: number): string {
  const h = (n: number) => clampByte(n).toString(16).padStart(2, '0').toUpperCase();
  return `#${h(r)}${h(g)}${h(b)}`;
}

export function hexToRgb(raw: string): RgbColor | null {
  const s = String(raw ?? '').trim().replace(/^#/, '');
  const m = /^([0-9a-fA-F]{6})$/.exec(s) || null;
  if (m) {
    const v = m[1];
    return { r: parseInt(v.slice(0, 2), 16), g: parseInt(v.slice(2, 4), 16), b: parseInt(v.slice(4, 6), 16) };
  }
  const short = /^([0-9a-fA-F]{3})$/.exec(s);
  if (!short) return null;
  const v = short[1];
  return {
    r: parseInt(v[0] + v[0], 16),
    g: parseInt(v[1] + v[1], 16),
    b: parseInt(v[2] + v[2], 16),
  };
}

export function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rn = clampByte(r) / 255;
  const gn = clampByte(g) / 255;
  const bn = clampByte(b) / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d > 1e-9) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max <= 1e-9 ? 0 : d / max;
  return { h, s, v: max };
}

export function hsvToRgb(h: number, s: number, v: number): RgbColor {
  const hue = ((Number.isFinite(h) ? h : 0) % 360 + 360) % 360;
  const sn = Math.max(0, Math.min(1, Number.isFinite(s) ? s : 0));
  const vn = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
  const c = vn * sn;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = vn - c;
  let rp = 0, gp = 0, bp = 0;
  if (hue < 60) { rp = c; gp = x; }
  else if (hue < 120) { rp = x; gp = c; }
  else if (hue < 180) { gp = c; bp = x; }
  else if (hue < 240) { gp = x; bp = c; }
  else if (hue < 300) { rp = x; bp = c; }
  else { rp = c; bp = x; }
  return {
    r: clampByte((rp + m) * 255),
    g: clampByte((gp + m) * 255),
    b: clampByte((bp + m) * 255),
  };
}

export function nearestAci(r: number, g: number, b: number): number {
  const tr = clampByte(r), tg = clampByte(g), tb = clampByte(b);
  let best = 7;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 1; i <= 255; i++) {
    const hex = ACI_HEX[i];
    const rgb = hexToRgb(hex);
    if (!rgb) continue;
    const dr = rgb.r - tr, dg = rgb.g - tg, db = rgb.b - tb;
    const dist = dr * dr + dg * dg + db * db;
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
      if (dist === 0) break;
    }
  }
  return best;
}

export function colorFromAci(aciRaw: number): ColorSelection {
  const aci = clampAci(aciRaw);
  const hex = isAciInherited(aci) ? '#94A3B8' : (aciToHex(aci) || '#94A3B8').toUpperCase();
  const rgb = hexToRgb(hex) || { r: 148, g: 163, b: 184 };
  return { aci, r: rgb.r, g: rgb.g, b: rgb.b, hex, trueColor: false };
}

export function colorFromRgb(r: number, g: number, b: number, aciOverride?: number): ColorSelection {
  const rr = clampByte(r), gg = clampByte(g), bb = clampByte(b);
  const aci = aciOverride !== undefined && Number.isFinite(aciOverride) ? clampAci(aciOverride) : nearestAci(rr, gg, bb);
  return { aci, r: rr, g: gg, b: bb, hex: rgbToHex(rr, gg, bb), trueColor: true };
}

export function encodeColorValue(sel: ColorSelection): string {
  return sel.trueColor ? `rgb:${sel.hex}:${sel.aci}` : `aci:${sel.aci}`;
}

export function decodeColorValue(raw: unknown): ColorSelection {
  if (typeof raw === 'number' && Number.isFinite(raw)) return colorFromAci(raw);
  if (raw && typeof raw === 'object') {
    const o = raw as Record<string, unknown>;
    const aciRaw = Number(o.aci);
    const aciNum = Number.isFinite(aciRaw) ? clampAci(aciRaw) : undefined;
    if (o.trueColor === false && aciNum !== undefined) return colorFromAci(aciNum);
    const r = Number(o.r), g = Number(o.g), b = Number(o.b);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return colorFromRgb(r, g, b, aciNum);
    }
    if (aciNum !== undefined) return colorFromAci(aciNum);
  }
  const s = String(raw ?? '').trim();
  const aciMatch = /^aci:(\d{1,3})$/i.exec(s);
  if (aciMatch) return colorFromAci(Number(aciMatch[1]));
  const rgbMatch = /^rgb:(#[0-9a-fA-F]{6})(?::(\d{1,3}))?$/i.exec(s);
  if (rgbMatch) {
    const rgb = hexToRgb(rgbMatch[1]);
    if (rgb) return colorFromRgb(rgb.r, rgb.g, rgb.b, rgbMatch[2] !== undefined ? Number(rgbMatch[2]) : undefined);
  }
  const plainHex = hexToRgb(s);
  if (plainHex) return colorFromRgb(plainHex.r, plainHex.g, plainHex.b);
  return colorFromAci(7);
}

export function colorDisplayLabel(sel: ColorSelection): string {
  if (sel.trueColor) return `RGB ${sel.r}, ${sel.g}, ${sel.b}`;
  return aciLabel(sel.aci);
}

export function layerColorPayload(raw: unknown): { colorIndex: number; trueColor?: string } {
  const sel = decodeColorValue(raw);
  return sel.trueColor
    ? { colorIndex: sel.aci, trueColor: sel.hex }
    : { colorIndex: sel.aci };
}

export function layerAutoCreateColorPayload(raw: unknown): { layerColorIndex: number; layerTrueColor?: string } {
  const sel = decodeColorValue(raw);
  return sel.trueColor
    ? { layerColorIndex: sel.aci, layerTrueColor: sel.hex }
    : { layerColorIndex: sel.aci };
}

/** Convertit un hexadécimal DTO bridge (#RRGGBB) en couleur exploitable par l'UI. */
export function parseBridgeTrueColor(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const rgb = hexToRgb(raw);
  return rgb ? rgbToHex(rgb.r, rgb.g, rgb.b) : null;
}
