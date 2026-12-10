import { Injectable, NgZone, OnDestroy, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { DatapointStoreService } from '../../../state/datapoints/datapoint-store.service';
import { AlarmStoreService } from '../../../state/alarms/alarm-store.service';
import { AudioService } from '../../../core/services/audio.service';
import { AlarmSeverity, AlarmState, AlarmType } from '../../../core/models/alarm.models';
import { PATHS } from '@omi/marine-data-contract';
import { haversineDistanceMeters } from '../../../core/calculations/navigation';
import { Subscription, auditTime, combineLatest, debounceTime, distinctUntilChanged, filter, map, startWith } from 'rxjs';
import { AisStoreService } from '../../../state/ais/ais-store.service';
import { toObservable } from '@angular/core/rxjs-interop';
import { AlarmSettings, AlarmSettingsService } from '../../../state/alarms/alarm-settings.service';
import { PlaybackStoreService } from '../../../state/playback/playback-store.service';
import { outsideZoneTicker } from '../../../shared/rxjs/outside-zone-ticker';
import { LanguageService } from '../../../core/services/language.service';

const METERS_PER_NM = 1852;
const ANCHOR_STORAGE_KEY = 'omi-anchor-watch';

@Injectable({
  providedIn: 'root'
})
export class AlarmsFacadeService implements OnDestroy {
  private readonly language = inject(LanguageService);
  private readonly alarmStore = inject(AlarmStoreService);
  private readonly datapointStore = inject(DatapointStoreService);
  private readonly audioService = inject(AudioService);
  private readonly aisStore = inject(AisStoreService);
  private readonly alarmSettings = inject(AlarmSettingsService);
  private readonly playbackStore = inject(PlaybackStoreService);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly zone = inject(NgZone);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  readonly alarms$ = this.alarmStore.alarms$;
  readonly activeAlarms$ = combineLatest([
    this.alarmStore.activeAlarms$,
    this.alarmSettings.settings$,
  ]).pipe(
    map(([alarms, settings]) => alarms.filter((alarm) => this.isAlarmVisible(alarm.type, settings)))
  );
  readonly highestSeverity$ = this.activeAlarms$.pipe(
    map((alarms) => {
      if (alarms.some((a) => a.severity === AlarmSeverity.Emergency)) return AlarmSeverity.Emergency;
      if (alarms.some((a) => a.severity === AlarmSeverity.Critical)) return AlarmSeverity.Critical;
      if (alarms.some((a) => a.severity === AlarmSeverity.Warning)) return AlarmSeverity.Warning;
      if (alarms.some((a) => a.severity === AlarmSeverity.Info)) return AlarmSeverity.Info;
      return null;
    })
  );

  private readonly playbackActive$ = this.playbackStore.state$.pipe(
    map((state) => state.status === 'ready' || state.status === 'playing' || state.status === 'paused'),
    distinctUntilChanged(),
    startWith(false),
  );

  private sub = new Subscription();
  private shallowActive = false;
  private batteryActive = false;
  private gpsLostActive = false;

  constructor() {
    this.restoreAnchorWatchConfig();
    this.initAlarmVisibilitySync();
    this.initAudioSync();
    this.initPlaybackSuppression();
    this.initAnchorWatch();
    this.persistAnchorWatchConfig();
    this.initShallowWater();
    this.initBatteryLow();
    this.initCpaWarning();
    this.initGpsLost();
  }

  ngOnDestroy(): void {
    this.sub.unsubscribe();
  }

  acknowledgeAlarm(id: string): void {
    this.alarmStore.acknowledgeAlarm(id);
    // Audio sync will handle silence logic
  }

  silenceAlarm(id: string): void {
    this.alarmStore.silenceAlarm(id);
  }

  private initAudioSync(): void {
    this.sub.add(
      combineLatest([this.activeAlarms$, this.playbackActive$])
        .pipe(
          debounceTime(200),
        )
        .subscribe(([alarms, playbackActive]) => {
          if (playbackActive) {
            this.audioService.stop();
            return;
          }

          const activeAlarms = alarms.filter((alarm) => alarm.state === AlarmState.Active);
          if (activeAlarms.length === 0) {
            this.audioService.stop();
            return;
          }

          let maxSeverity = activeAlarms[0]?.severity ?? AlarmSeverity.Info;
          for (const alarm of activeAlarms) {
            if (this.severityRank(alarm.severity) > this.severityRank(maxSeverity)) {
              maxSeverity = alarm.severity;
            }
          }

          this.audioService.playAlarm(maxSeverity);
        })
    );
  }

  private initAlarmVisibilitySync(): void {
    this.sub.add(
      this.alarmSettings.settings$.subscribe((settings) => {
        if (!settings.showShallowWaterAlarm) {
          this.shallowActive = false;
          this.alarmStore.clearAlarm('shallow-water');
        }
        if (!settings.showBatteryLowAlarm) {
          this.batteryActive = false;
          this.alarmStore.clearAlarm('battery-low');
        }
        if (!settings.showCpaWarningAlarm) {
          this.alarmStore.clearAlarm('cpa-warning');
        }
        if (!settings.showGpsLostAlarm) {
          this.gpsLostActive = false;
          this.alarmStore.clearAlarm('gps-lost');
        }
        if (!settings.showAnchorWatchAlarm) {
          this.alarmStore.clearAlarm('anchor-watch');
        }
      })
    );
  }

  private initPlaybackSuppression(): void {
    this.sub.add(
      combineLatest([this.playbackActive$, this.alarmStore.activeAlarms$]).subscribe(([active, alarms]) => {
        if (!active) return;
        for (const alarm of alarms) {
          if (alarm.state === AlarmState.Active || alarm.state === AlarmState.Acknowledged) {
            this.alarmStore.silenceAlarm(alarm.id);
          }
        }
        this.audioService.stop();
      })
    );
  }

  private restoreAnchorWatchConfig(): void {
    if (!this.isBrowser) {
      return;
    }

    if (!this.alarmSettings.snapshot.showAnchorWatchAlarm) {
      localStorage.removeItem(ANCHOR_STORAGE_KEY);
      return;
    }

    const raw = localStorage.getItem(ANCHOR_STORAGE_KEY);
    if (!raw) {
      return;
    }

    try {
      const parsed = JSON.parse(raw) as {
        active?: boolean;
        anchorPosition?: { lat: number; lon: number };
        radius?: number;
        setAt?: number;
      };

      if (!parsed.active || !parsed.anchorPosition || !Number.isFinite(parsed.radius ?? NaN)) {
        return;
      }

      this.alarmStore.triggerAlarm(
        'anchor-watch',
        'anchor-watch',
        AlarmSeverity.Warning,
        'Anchor watch active',
        {
          anchorPosition: parsed.anchorPosition,
          radius: parsed.radius,
          currentDistance: 0,
          setAt: parsed.setAt ?? Date.now(),
        }
      );
    } catch {
      // ignore storage errors
    }
  }

  private persistAnchorWatchConfig(): void {
    if (!this.isBrowser) {
      return;
    }

    this.sub.add(
      combineLatest([this.alarmStore.alarms$, this.alarmSettings.settings$]).subscribe(([alarms, settings]) => {
        if (!settings.showAnchorWatchAlarm) {
          localStorage.removeItem(ANCHOR_STORAGE_KEY);
          return;
        }

        const anchorAlarm = alarms.find((alarm) => alarm.type === 'anchor-watch');
        if (!anchorAlarm || anchorAlarm.state === AlarmState.Cleared || anchorAlarm.state === AlarmState.Inactive) {
          localStorage.removeItem(ANCHOR_STORAGE_KEY);
          return;
        }

        const anchorPosition = anchorAlarm.data?.['anchorPosition'] as { lat: number; lon: number } | undefined;
        const radius = anchorAlarm.data?.['radius'] as number | undefined;
        if (!anchorPosition || !Number.isFinite(radius)) {
          return;
        }

        localStorage.setItem(
          ANCHOR_STORAGE_KEY,
          JSON.stringify({
            active: true,
            anchorPosition,
            radius,
            setAt: anchorAlarm.data?.['setAt'] ?? anchorAlarm.timestamp,
          })
        );
      })
    );
  }

  private initAnchorWatch(): void {
    this.sub.add(
      combineLatest([
        this.alarmStore.alarms$.pipe(
          map((alarms) => alarms.find((a) => a.type === 'anchor-watch') ?? null),
        ),
        this.alarmSettings.settings$,
        this.datapointStore.observe<{ latitude: number; longitude: number }>(PATHS.navigation.position),
        this.playbackActive$,
      ]).pipe(
        // audit, not debounce: a steady GPS stream would keep resetting a debounce and drag would never be checked
        auditTime(1000)
      ).subscribe(([anchorAlarm, settings, positionDp, playbackActive]) => {
        if (!settings.showAnchorWatchAlarm) {
          this.alarmStore.clearAlarm('anchor-watch');
          return;
        }

        if (playbackActive) return;
        if (!anchorAlarm || !positionDp?.value) return;
        if (anchorAlarm.state === AlarmState.Cleared || anchorAlarm.state === AlarmState.Inactive) return;

        const anchorData = anchorAlarm.data;
        if (!anchorData?.['anchorPosition']) return;

        const currentPos = { lat: positionDp.value.latitude, lon: positionDp.value.longitude };
        const anchorPos = anchorData['anchorPosition'] as { lat: number; lon: number };
        const radius = (anchorData['radius'] as number) || 40;
        const distance = haversineDistanceMeters(anchorPos, currentPos);
        const isDrifting = distance > radius;

        if (isDrifting && anchorAlarm.severity !== AlarmSeverity.Critical) {
          this.alarmStore.triggerAlarm(
            anchorAlarm.id,
            anchorAlarm.type,
            AlarmSeverity.Critical,
            'Anchor dragging',
            { ...anchorAlarm.data, currentDistance: distance }
          );
        } else if (!isDrifting && anchorAlarm.severity === AlarmSeverity.Critical) {
          this.alarmStore.triggerAlarm(
            anchorAlarm.id,
            anchorAlarm.type,
            AlarmSeverity.Warning,
            'Anchor watch active',
            { ...anchorAlarm.data, currentDistance: distance }
          );
        } else {
          this.alarmStore.triggerAlarm(
            anchorAlarm.id,
            anchorAlarm.type,
            anchorAlarm.severity,
            anchorAlarm.message,
            { ...anchorAlarm.data, currentDistance: distance }
          );
        }
      })
    );
  }

  private initShallowWater(): void {
    this.sub.add(
      combineLatest([
        this.datapointStore
          .observe<number>(PATHS.environment.depth.belowTransducer)
          .pipe(startWith(undefined)),
        this.alarmSettings.settings$,
        this.playbackActive$,
        outsideZoneTicker(this.zone, 1000),
      ]).subscribe(([point, settings, playbackActive]) => {
        if (!settings.showShallowWaterAlarm) {
          this.shallowActive = false;
          this.alarmStore.clearAlarm('shallow-water');
          return;
        }

        if (playbackActive) return;
        if (!point || typeof point.value !== 'number' || Date.now() - point.timestamp > 10_000) {
          this.shallowActive = false;
          this.alarmStore.clearAlarm('shallow-water');
          return;
        }
        const value = point.value;
        const threshold = settings.shallowDepthThreshold;
        const hysteresis = settings.shallowDepthHysteresis;
        const isLow = value <= threshold;
        const isClear = value >= threshold + hysteresis;

        if (isLow) {
          this.shallowActive = true;
          this.alarmStore.triggerAlarm(
            'shallow-water',
            'shallow-water',
            AlarmSeverity.Warning,
            this.language.translate('Shallow water, {value} m', { value: value.toFixed(1) }),
            { threshold, value }
          );
          return;
        }

        if (this.shallowActive && isClear) {
          this.shallowActive = false;
          this.alarmStore.clearAlarm('shallow-water');
          return;
        }

        if (this.shallowActive) {
          this.alarmStore.triggerAlarm(
            'shallow-water',
            'shallow-water',
            AlarmSeverity.Warning,
            this.language.translate('Shallow water, {value} m', { value: value.toFixed(1) }),
            { threshold, value }
          );
        }
      })
    );
  }

  private initBatteryLow(): void {
    this.sub.add(
      combineLatest([
        this.datapointStore
          .observe<number>(PATHS.electrical.batteries.house.voltage)
          .pipe(
            filter((point): point is NonNullable<typeof point> => point !== undefined && typeof point.value === 'number')
          ),
        this.alarmSettings.settings$,
        this.playbackActive$,
      ]).subscribe(([point, settings, playbackActive]) => {
        if (!settings.showBatteryLowAlarm) {
          this.batteryActive = false;
          this.alarmStore.clearAlarm('battery-low');
          return;
        }

        if (playbackActive) return;
        const value = point.value;
        const threshold = settings.lowBatteryThreshold;
        const hysteresis = settings.lowBatteryHysteresis;
        const isLow = value <= threshold;
        const isClear = value >= threshold + hysteresis;

        if (isLow) {
          this.batteryActive = true;
          this.alarmStore.triggerAlarm(
            'battery-low',
            'battery-low',
            AlarmSeverity.Critical,
            this.language.translate('Low battery, {value} V', { value: value.toFixed(1) }),
            { threshold, value }
          );
          return;
        }

        if (this.batteryActive && isClear) {
          this.batteryActive = false;
          this.alarmStore.clearAlarm('battery-low');
          return;
        }

        if (this.batteryActive) {
          this.alarmStore.triggerAlarm(
            'battery-low',
            'battery-low',
            AlarmSeverity.Critical,
            this.language.translate('Low battery, {value} V', { value: value.toFixed(1) }),
            { threshold, value }
          );
        }
      })
    );
  }

  private initCpaWarning(): void {
    this.sub.add(
      combineLatest([
        toObservable(this.aisStore.targets),
        this.alarmSettings.settings$,
        this.playbackActive$,
      ]).subscribe(([targetsMap, settings, playbackActive]) => {
        if (!settings.showCpaWarningAlarm) {
          this.alarmStore.clearAlarm('cpa-warning');
          return;
        }

        if (playbackActive) return;
        const targets = Array.from(targetsMap.values());
        if (targets.length === 0) {
          this.alarmStore.clearAlarm('cpa-warning');
          return;
        }

        const thresholdMeters = settings.cpaThresholdNm * METERS_PER_NM;
        const tcpaSeconds = settings.cpaTcpaMinutes * 60;

        let minCpa = Infinity;
        for (const target of targets) {
          // Use only valid own-ship risk solutions (stationary/noisy GPS targets are filtered upstream).
          if (target.riskEligible !== true) {
            continue;
          }

          if (typeof target.cpa !== 'number' || !Number.isFinite(target.cpa)) {
            continue;
          }
          if (typeof target.tcpa !== 'number' || !Number.isFinite(target.tcpa)) {
            continue;
          }
          if (target.tcpa <= 0 || target.tcpa > tcpaSeconds) {
            continue;
          }
          if (target.cpa >= thresholdMeters) {
            continue;
          }
          minCpa = Math.min(minCpa, target.cpa);
        }

        if (!Number.isFinite(minCpa)) {
          this.alarmStore.clearAlarm('cpa-warning');
          return;
        }

        const cpaNm = minCpa / METERS_PER_NM;
        this.alarmStore.triggerAlarm(
          'cpa-warning',
          'cpa-warning',
          AlarmSeverity.Warning,
          this.language.translate('Collision risk, CPA {cpa} nm', { cpa: cpaNm.toFixed(2) }),
          { cpaMeters: minCpa, cpaNm, thresholdMeters, tcpaSeconds }
        );
      })
    );
  }

  private initGpsLost(): void {
    const positionTimestamp$ = this.datapointStore
      .observe<{ latitude: number; longitude: number }>(PATHS.navigation.position)
      .pipe(
        map((point) => point?.timestamp ?? null),
        distinctUntilChanged()
      );

    this.sub.add(
      combineLatest([
        positionTimestamp$,
        this.alarmSettings.settings$,
        outsideZoneTicker(this.zone, 1000),
        this.playbackActive$,
      ]).subscribe(([timestamp, settings, , playbackActive]) => {
        if (!settings.showGpsLostAlarm) {
          this.gpsLostActive = false;
          this.alarmStore.clearAlarm('gps-lost');
          return;
        }

        if (playbackActive) return;
        const thresholdMs = settings.gpsLostSeconds * 1000;
        const hysteresisMs = settings.gpsLostHysteresisSeconds * 1000;
        const now = Date.now();
        const ageMs = timestamp ? now - timestamp : Number.POSITIVE_INFINITY;
        const ageSeconds = timestamp ? Math.max(0, Math.round(ageMs / 1000)) : null;
        const message = ageSeconds === null
          ? this.language.translate('No GPS position received')
          : this.language.translate('GPS lost for {seconds} s', { seconds: ageSeconds });

        const isLost = ageMs >= thresholdMs;
        const canClear = ageMs <= Math.max(0, thresholdMs - hysteresisMs);

        if (isLost) {
          this.gpsLostActive = true;
          this.alarmStore.triggerAlarm(
            'gps-lost',
            'gps-lost',
            AlarmSeverity.Warning,
            message,
            { ageSeconds, thresholdSeconds: settings.gpsLostSeconds }
          );
          return;
        }

        if (this.gpsLostActive && canClear) {
          this.gpsLostActive = false;
          this.alarmStore.clearAlarm('gps-lost');
        } else if (this.gpsLostActive) {
          this.alarmStore.triggerAlarm(
            'gps-lost',
            'gps-lost',
            AlarmSeverity.Warning,
            message,
            { ageSeconds, thresholdSeconds: settings.gpsLostSeconds }
          );
        }
      })
    );
  }

  private isAlarmVisible(type: AlarmType, settings: AlarmSettings): boolean {
    switch (type) {
      case 'shallow-water':
        return settings.showShallowWaterAlarm;
      case 'battery-low':
        return settings.showBatteryLowAlarm;
      case 'cpa-warning':
        return settings.showCpaWarningAlarm;
      case 'gps-lost':
        return settings.showGpsLostAlarm;
      case 'anchor-watch':
        return settings.showAnchorWatchAlarm;
      default:
        return true;
    }
  }

  private severityRank(severity: AlarmSeverity): number {
    switch (severity) {
      case AlarmSeverity.Emergency:
        return 3;
      case AlarmSeverity.Critical:
        return 2;
      case AlarmSeverity.Warning:
        return 1;
      case AlarmSeverity.Info:
      default:
        return 0;
    }
  }
}
