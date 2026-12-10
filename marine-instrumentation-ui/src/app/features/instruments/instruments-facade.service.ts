import { Injectable, computed, signal } from '@angular/core';
import { getInstrumentById, type InstrumentDefinition } from './data/instrument-catalog';

const STORAGE_KEY = 'omi-chart-instruments';
const DEFAULT_IDS = ['sog', 'depth_transducer', 'awa', 'aws', 'tws', 'hdg_true', 'dtw', 'ttg', 'battery_v', 'rudder'];

/** The instruments shown in the chart's drawer, in the user's order. */
@Injectable({ providedIn: 'root' })
export class InstrumentsFacadeService {
  private readonly ids = signal<readonly string[]>(this.restore());

  readonly instruments = computed(() =>
    this.ids().map(getInstrumentById).filter((i): i is InstrumentDefinition => i !== undefined),
  );

  add(id: string): void {
    if (getInstrumentById(id) && !this.ids().includes(id)) this.save([...this.ids(), id]);
  }

  remove(id: string): void {
    this.save(this.ids().filter((other) => other !== id));
  }

  move(from: number, to: number): void {
    const ids = this.instruments().map((i) => i.id);
    const [id] = ids.splice(from, 1);
    if (!id) return;
    ids.splice(to, 0, id);
    this.save(ids);
  }

  private save(ids: readonly string[]): void {
    this.ids.set(ids);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
    } catch {
      // Private mode: the list lasts until the app is closed.
    }
  }

  private restore(): readonly string[] {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
      return Array.isArray(stored) ? stored.filter((id) => typeof id === 'string') : DEFAULT_IDS;
    } catch {
      return DEFAULT_IDS;
    }
  }
}
