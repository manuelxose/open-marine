import { Injectable, NgZone, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { combineLatest, map } from 'rxjs';

import { outsideZoneTicker } from '../../shared/rxjs/outside-zone-ticker';
import type {
  SimulationChannelDefinition,
  SimulationChannelSnapshot,
  SimulationEvent,
  SimulationRun,
  SimulationRunOrigin,
  SimulationSampleBatch,
  SimulationScenarioDocument,
} from '@omi/marine-data-contract';
import { PATHS } from '@omi/marine-data-contract';
import { DatapointStoreService } from '../../state/datapoints/datapoint-store.service';
import type { DataPoint } from '../../core/models/datapoint.models';
import {
  SimulationApiService,
  type RunSummary,
} from '../../data-access/simulation/simulation-api.service';
import {
  formatValue,
  unitForPath,
  groupForPath,
  errorMessage,
  isNotFoundError,
} from './simulation-facade-helpers';
import { LanguageService } from '../../core/services/language.service';

export type SimulationTab = 'scenarios' | 'execution' | 'charts' | 'data' | 'history';

export interface SimulationRow {
  channelId: string;
  path: string;
  value: unknown;
  formattedValue: string;
  ageSeconds: number;
  ageClass: 'fresh' | 'stale' | 'dead';
  source: string;
  timestamp: number;
  unit: string;
  group: string;
  quality: string;
  mapped: boolean;
}

export interface ChannelSample {
  timestamp: number;
  simulatedMs: number;
  value: unknown;
}

const MAX_EVENTS = 500;
const MAX_SAMPLES = 2400; // two minutes at the bench's 20 Hz, the widest time window
const SAMPLE_PAGE = 5000;
const JOIN_BACKFILL_MS = 10_000;
const SAMPLE_POLL_INTERVAL_MS = 500;
const LIVE_ORIGIN_MAX_AGE_MS = 30_000;
const FALLBACK_ORIGIN: SimulationRunOrigin = {
  latitude: 42.2406,
  longitude: -8.7207,
  source: 'fallback',
};

@Injectable({ providedIn: 'root' })
export class SimulationFacadeService {
  private readonly language = inject(LanguageService);
  private readonly store = inject(DatapointStoreService);
  readonly api = inject(SimulationApiService);
  private readonly zone = inject(NgZone);

  readonly activeTab = signal<SimulationTab>('scenarios');
  readonly filterText = signal('');
  readonly scenarios = signal<SimulationScenarioDocument[]>([]);
  readonly runHistory = signal<RunSummary[]>([]);
  readonly activeRun = signal<SimulationRun | null>(null);
  readonly events = signal<SimulationEvent[]>([]);
  readonly channelSnapshots = signal<Map<string, SimulationChannelSnapshot>>(new Map());
  readonly sampleHistory = signal<Map<string, ChannelSample[]>>(new Map());
  readonly lastSampleTick = signal<number>(0);
  readonly selectedScenarioId = signal<string>('');
  readonly parameters = signal<Record<string, number | boolean | string>>({});
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly paused = signal(false);
  readonly selectedChannelIds = signal<string[]>([
    'nav.sog',
    'nav.cog',
    'nav.heading',
    'wind.aws',
    'wind.awa',
    'elec.voltage',
    'elec.current',
    'motor.rpm',
  ]);

  private lastSequence = 0;
  private samplePollTimer: ReturnType<typeof setTimeout> | null = null;
  private leaseTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly ticker$ = outsideZoneTicker(this.zone, 500);
  private readonly liveRows = toSignal(
    combineLatest([this.store.state$, this.ticker$]).pipe(
      map(([dataMap]) => this.toLiveRows(dataMap)),
    ),
    { initialValue: [] as SimulationRow[] },
  );

  readonly allChannelIds = computed(() => {
    return Array.from(this.channelSnapshots().keys());
  });

  readonly rows = computed(() => {
    const rows = this.activeRun() ? this.toBenchRows() : this.liveRows();
    const filter = this.filterText().trim().toLowerCase();
    return (
      filter
        ? rows.filter(
            (row) =>
              row.path.toLowerCase().includes(filter) ||
              row.source.toLowerCase().includes(filter) ||
              row.group.toLowerCase().includes(filter),
          )
        : rows
    ).sort((a, b) => a.group.localeCompare(b.group) || a.path.localeCompare(b.path));
  });

  readonly selectedScenario = computed(
    () => this.scenarios().find((item) => item.id === this.selectedScenarioId()) ?? null,
  );

  /** The running scenario's channels; before a run, those of the one picked in the list. */
  private readonly channelScenario = computed(
    () => this.scenarios().find((item) => item.id === this.activeRun()?.scenarioId) ?? this.selectedScenario(),
  );
  readonly channelDefinitions = computed(
    () => new Map<string, SimulationChannelDefinition>(this.channelScenario()?.channels.map((c) => [c.id, c])),
  );

  readonly canAbortActiveRun = computed(() => {
    const run = this.activeRun();
    return Boolean(
      run && run.status !== 'passed' && run.status !== 'failed' && run.status !== 'aborted',
    );
  });

  readonly currentChannels = computed(() =>
    this.selectedChannelIds()
      .map((id) => this.channelSnapshots().get(id) ?? null)
      .filter((item): item is SimulationChannelSnapshot => item !== null),
  );

  constructor() {
    void this.initialize();
  }

  async initialize(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const [scenarios, runs] = await Promise.all([this.api.loadScenarios(), this.api.loadRuns()]);
      this.scenarios.set(scenarios);
      this.runHistory.set(runs);
      const active = runs.find((run) => run.status === 'running');
      const initial = scenarios.find((item) => item.id === active?.scenarioId) ?? scenarios[0];
      if (initial) this.selectScenario(initial.id);
      if (active) {
        const run = await this.api.getRun(active.id);
        this.activeRun.set(run);
        this.connectRun(run);
      }
    } catch (error) {
      // No local fake: without the bench there are no scenarios to run.
      this.scenarios.set([]);
      this.runHistory.set([]);
      this.error.set(this.language.translate(...errorMessage(error)));
    } finally {
      this.busy.set(false);
    }
  }

  setTab(tab: SimulationTab): void {
    this.activeTab.set(tab);
  }

  setFilter(value: string): void {
    this.filterText.set(value);
  }

  selectScenario(id: string): void {
    this.selectedScenarioId.set(id);
    const scenario = this.scenarios().find((item) => item.id === id);
    if (!scenario) return;
    this.parameters.set(
      Object.fromEntries(scenario.parameters.map((p) => [p.id, p.defaultValue])) as Record<
        string,
        number | boolean | string
      >,
    );
  }

  setParameter(id: string, value: number | boolean | string): void {
    this.parameters.update((current) => ({ ...current, [id]: value }));
  }

  toggleChannel(id: string): void {
    this.selectedChannelIds.update((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id].slice(-12),
    );
  }

  async startSelectedScenario(): Promise<void> {
    const scenario = this.selectedScenario();
    if (!scenario || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const armed = await this.api.arm();
      const params = this.parameters();
      const speed = Number(params['speed'] ?? scenario.defaultSpeed);
      const seed = Number(params['seed'] ?? 42);
      const origin = this.resolveRunOrigin();
      const run = await this.api.startRun(
        scenario.id,
        armed.token,
        params,
        scenario.mode,
        speed,
        seed,
        origin,
      );
      this.activeRun.set(run);
      this.events.set([]);
      this.channelSnapshots.set(new Map());
      this.sampleHistory.set(new Map());
      this.lastSampleTick.set(0);
      this.lastSequence = 0;
      this.connectRun(run);
      await this.refreshHistory();
    } catch (error) {
      this.error.set(this.language.translate(...errorMessage(error)));
    } finally {
      this.busy.set(false);
    }
  }

  async generateWindScenario(options: {
    baseWindSpeedKt: number;
    baseWindDirDeg: number;
    gustProbability: number;
    gustMaxDeltaKt: number;
    durationMs: number;
    seed: number;
  }): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const scenario = await this.api.generateWindScenario(options);
      await this.api.saveScenario(scenario);
      this.scenarios.update((current) => [...current, scenario]);
      this.selectScenario(scenario.id);
    } catch (error) {
      this.error.set(this.language.translate(...errorMessage(error)));
    } finally {
      this.busy.set(false);
    }
  }

  async abortActiveRun(): Promise<void> {
    const run = this.activeRun();
    if (!run || !this.canAbortActiveRun()) return;
    this.busy.set(true);
    try {
      this.activeRun.set(await this.api.abortRun(run.id));
      await this.refreshHistory();
    } catch (error) {
      this.error.set(this.language.translate(...errorMessage(error)));
      this.activeRun.set({
        ...run,
        status: 'aborted',
        completedAtUtc: new Date().toISOString(),
        failureReason: this.language.translate('Abort requested locally; server response unavailable'),
      });
    } finally {
      this.stopSamplePolling();
      this.stopLeaseRenewal();
      this.api.disconnectEvents();
      this.busy.set(false);
    }
  }

  async clearRunHistory(): Promise<void> {
    if (this.busy() || this.activeRun()?.status === 'running') return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.api.clearRuns();
      this.runHistory.set([]);
    } catch (error) {
      this.error.set(this.language.translate(...errorMessage(error)));
    } finally {
      this.busy.set(false);
    }
  }

  disconnectRun(): void {
    this.stopSamplePolling();
    this.stopLeaseRenewal();
    this.api.disconnectEvents();
    this.activeRun.set(null);
    this.events.set([]);
    this.channelSnapshots.set(new Map());
    this.sampleHistory.set(new Map());
    this.lastSampleTick.set(0);
  }

  async leaseActiveRun(): Promise<void> {
    const run = this.activeRun();
    if (!run || run.status !== 'running') return;
    try {
      await this.api.leaseRun(run.id);
    } catch (error) {
      if (isNotFoundError(error)) {
        this.stopLeaseRenewal();
        this.stopSamplePolling();
        this.api.disconnectEvents();
        try {
          this.activeRun.set(await this.api.getRun(run.id));
          await this.refreshHistory();
        } catch {
          this.activeRun.set({
            ...run,
            status: 'aborted',
            completedAtUtc: new Date().toISOString(),
            failureReason: this.language.translate('Run process is no longer active; returned to safe state'),
          });
        }
        return;
      }
      this.error.set(this.language.translate(...errorMessage(error)));
    }
  }

  reportUrl(runId: string, format: 'json' | 'csv' | 'html'): string {
    return this.api.reportUrl(runId, format);
  }

  channelForId(id: string): SimulationChannelSnapshot | null {
    return this.channelSnapshots().get(id) ?? null;
  }

  historyFor(id: string): ChannelSample[] {
    return this.sampleHistory().get(id) ?? [];
  }

  private resolveRunOrigin(): SimulationRunOrigin {
    const point = this.store.get<{ latitude: number; longitude: number }>(
      PATHS.navigation.position,
    );
    const value = point?.value;
    const ageMs = Date.now() - (point?.timestamp ?? 0);
    if (
      point &&
      // A position the bench itself published is not a live origin for the next run.
      !point.source?.toLowerCase().includes('simulation') &&
      ageMs >= 0 &&
      ageMs <= LIVE_ORIGIN_MAX_AGE_MS &&
      value &&
      typeof value.latitude === 'number' &&
      typeof value.longitude === 'number' &&
      Number.isFinite(value.latitude) &&
      Number.isFinite(value.longitude)
    ) {
      return {
        latitude: value.latitude,
        longitude: value.longitude,
        source: point.source?.toLowerCase().includes('ais') ? 'live-ais' : 'live-gps',
      };
    }
    return FALLBACK_ORIGIN;
  }

  // ── Backend-connected run ────────────────────────────────────────────────

  private connectRun(run: SimulationRun): void {
    this.lastSequence = 0;
    this.stopSamplePolling();
    this.stopLeaseRenewal();
    this.api.connectEvents(
      run.id,
      this.lastSequence,
      (event) => this.consumeEvent(event),
      () => {
        if (this.activeRun()?.status === 'running') {
          this.error.set(
            this.language.translate('Live connection lost. The simulator goes to its safe state unless it comes back.'),
          );
        }
      },
    );
    this.scheduleSamplePoll(run.id);
    this.scheduleLeaseRenewal();
  }

  private scheduleSamplePoll(runId: string): void {
    this.zone.runOutsideAngular(() => {
      this.samplePollTimer = setTimeout(() => {
        this.samplePollTimer = null;
        void this.pollSamples(runId).finally(() => {
          if (this.activeRun()?.id === runId && this.activeRun()?.status === 'running') {
            this.scheduleSamplePoll(runId);
          }
        });
      }, SAMPLE_POLL_INTERVAL_MS);
    });
  }

  private scheduleLeaseRenewal(): void {
    this.zone.runOutsideAngular(() => {
      this.leaseTimer = setTimeout(() => {
        this.leaseTimer = null;
        void this.leaseActiveRun().finally(() => {
          if (this.activeRun()?.status === 'running') {
            this.scheduleLeaseRenewal();
          }
        });
      }, 10_000);
    });
  }

  private stopSamplePolling(): void {
    if (this.samplePollTimer) {
      clearTimeout(this.samplePollTimer);
      this.samplePollTimer = null;
    }
  }

  private stopLeaseRenewal(): void {
    if (this.leaseTimer) {
      clearTimeout(this.leaseTimer);
      this.leaseTimer = null;
    }
  }

  private async pollSamples(runId: string): Promise<void> {
    if (this.paused()) return;
    try {
      const after = this.lastSampleTick();
      // Joining a run already under way: start near its present, not at its first tick.
      const from = after === 0 ? Math.max(0, (this.activeRun()?.simulatedTimeMs ?? 0) - JOIN_BACKFILL_MS) : undefined;
      const batches = await this.api.loadSamples(runId, after, SAMPLE_PAGE, from);
      if (batches.length === 0) return;
      let maxTick = after;
      for (const batch of batches) {
        if (batch.tick > maxTick) maxTick = batch.tick;
      }
      this.zone.run(() => {
        for (const batch of batches) {
          this.addSampleBatch(batch);
        }
        this.lastSampleTick.set(maxTick);
        const simulatedTimeMs = batches[batches.length - 1]!.simulatedTimeMs;
        this.activeRun.update((run) =>
          run?.id === runId && run.status === 'running' ? { ...run, simulatedTimeMs } : run,
        );
      });
    } catch {
      // Ignore transient sample load errors; the SSE connection will surface real failures.
    }
  }

  private addSampleBatch(batch: SimulationSampleBatch): void {
    const defs = this.channelDefinitions();
    this.channelSnapshots.update((current) => {
      const next = new Map(current);
      for (const sample of batch.samples) {
        const def = defs.get(sample.channelId);
        next.set(sample.channelId, {
          channelId: sample.channelId,
          value: sample.value,
          unit: def?.canonicalUnit ?? '',
          quality: sample.quality,
          simulatedTimeMs: batch.simulatedTimeMs,
        });
      }
      return next;
    });
    this.sampleHistory.update((current) => {
      const next = new Map(current);
      for (const sample of batch.samples) {
        const history = next.get(sample.channelId) ?? [];
        history.push({
          timestamp: Date.now(),
          simulatedMs: batch.simulatedTimeMs,
          value: sample.value,
        });
        if (history.length > MAX_SAMPLES) history.shift();
        next.set(sample.channelId, history);
      }
      return next;
    });
  }

  private consumeEvent(event: SimulationEvent): void {
    this.events.update((current) => [...current, event].slice(-MAX_EVENTS));
    if (event.channelId && !this.paused()) {
      const snapshot: SimulationChannelSnapshot = {
        channelId: event.channelId,
        value: event.value ?? 0,
        unit: '',
        quality: 'good',
        simulatedTimeMs: event.atSimulatedMs,
      };
      this.channelSnapshots.update((current) => {
        const next = new Map(current);
        next.set(snapshot.channelId, snapshot);
        return next;
      });
      this.sampleHistory.update((current) => {
        const next = new Map(current);
        const history = next.get(snapshot.channelId) ?? [];
        next.set(
          snapshot.channelId,
          [
            ...history,
            {
              timestamp: Date.now(),
              simulatedMs: event.atSimulatedMs,
              value: snapshot.value,
            },
          ].slice(-MAX_SAMPLES),
        );
        return next;
      });
    }
    const run = this.activeRun();
    if (run && event.sequence > this.lastSequence) {
      this.lastSequence = event.sequence;
      const next: SimulationRun = { ...run };
      if (event.assertion) {
        next.assertions = [...next.assertions, event.assertion];
      }
      if (
        event.kind === 'safe-state' ||
        (event.kind === 'run' && /superada|fallida|abortada|desconectada/i.test(event.message))
      ) {
        void this.api.getRun(run.id).then((updated) => {
          this.activeRun.set(updated);
          this.stopLeaseRenewal();
          this.stopSamplePolling();
          void this.refreshHistory();
        });
      } else {
        this.activeRun.set(next);
      }
    }
  }

  private async refreshHistory(): Promise<void> {
    this.runHistory.set(await this.api.loadRuns());
  }

  private toLiveRows(dataMap: Map<string, DataPoint>): SimulationRow[] {
    const now = Date.now();
    return Array.from(dataMap.values()).map((point) => {
      const ageSeconds = (now - point.timestamp) / 1000;
      return {
        channelId: point.path,
        path: point.path,
        value: point.value,
        formattedValue: formatValue(point.value),
        ageSeconds,
        ageClass: ageSeconds <= 2 ? 'fresh' : ageSeconds <= 5 ? 'stale' : 'dead',
        source: point.source,
        timestamp: point.timestamp,
        unit: unitForPath(point.path),
        group: groupForPath(point.path),
        quality: ageSeconds <= 2 ? 'good' : ageSeconds <= 5 ? 'warn' : 'bad',
        mapped: false,
      };
    });
  }

  private toBenchRows(): SimulationRow[] {
    const now = Date.now();
    return Array.from(this.channelSnapshots().values()).map((snapshot) => ({
      channelId: snapshot.channelId,
      path: snapshot.channelId,
      value: snapshot.value,
      formattedValue: formatValue(snapshot.value),
      ageSeconds: 0,
      ageClass:
        snapshot.quality === 'bad' ? 'dead' : snapshot.quality === 'warn' ? 'stale' : 'fresh',
      source: 'simulation',
      timestamp: now,
      unit: snapshot.unit,
      group: groupForPath(snapshot.channelId),
      quality: snapshot.quality,
      mapped: true,
    }));
  }
}
