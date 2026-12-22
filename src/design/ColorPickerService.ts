import { ColorSelection, decodeColorValue } from '../utils/colorValue';

export interface ColorPickerOptions {
  title?: string;
  subtitle?: string;
  initial?: unknown;
  allowInherited?: boolean;
  confirmLabel?: string;
}

export interface ActiveColorPicker {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly initial: ColorSelection;
  readonly allowInherited: boolean;
  readonly confirmLabel: string;
}

interface PendingPick {
  picker: ActiveColorPicker;
  resolve: (value: ColorSelection | null) => void;
}

export class ColorPickerService {
  private queue: PendingPick[] = [];
  private current: ActiveColorPicker | null = null;
  private readonly listeners = new Set<() => void>();

  public getCurrent(): ActiveColorPicker | null {
    return this.current;
  }

  public pick(options: ColorPickerOptions = {}): Promise<ColorSelection | null> {
    const picker: ActiveColorPicker = {
      id: 'clr_' + Math.random().toString(36).slice(2, 9),
      title: options.title ?? 'Choisir une couleur ACI ou RGB',
      subtitle: options.subtitle ?? 'Indice des couleurs AutoCAD (ACI 1–255) ou couleur vraie RGB',
      initial: decodeColorValue(options.initial),
      allowInherited: options.allowInherited === true,
      confirmLabel: options.confirmLabel ?? 'Appliquer la couleur',
    };
    return new Promise<ColorSelection | null>(resolve => {
      this.queue.push({ picker, resolve });
      this.sync();
    });
  }

  public settle(result: ColorSelection | null): void {
    const head = this.queue.shift();
    this.sync();
    head?.resolve(result);
  }

  public cancel(): void {
    this.settle(null);
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private sync(): void {
    this.current = this.queue.length ? this.queue[0].picker : null;
    for (const listener of this.listeners) listener();
  }
}

export const colorPickerService = new ColorPickerService();
