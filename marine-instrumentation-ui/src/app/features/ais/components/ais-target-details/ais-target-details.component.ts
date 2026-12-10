import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
  inject,
  signal,
} from '@angular/core';
import { CommonModule, DecimalPipe } from '@angular/common';
import { BehaviorSubject } from 'rxjs';
import { distinctUntilChanged, filter, shareReplay, switchMap } from 'rxjs/operators';
import {
  AisTarget,
  aisNavStatusLabel,
  formatAisSpeed,
  formatTcpa,
  getAisTargetKind,
  isAisVessel,
  type AisTrackPoint,
} from '../../../../core/models/ais.model';
import { AppButtonComponent } from '../../../../shared/components/app-button/app-button.component';
import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';
import { TimeAgoPipe } from '../../../../shared/pipes/time-ago.pipe';
import { DistancePipe } from '../../../../shared/pipes/distance.pipe';
import { LatFormatPipe } from '../../../../shared/pipes/lat-format.pipe';
import { LonFormatPipe } from '../../../../shared/pipes/lon-format.pipe';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import {
  METERS_PER_NM,
  normalizeDegrees,
  toDegrees,
} from '../../../../core/calculations/navigation';
import { AisStoreService } from '../../../../state/ais/ais-store.service';
import { VesselEnrichmentService } from '../../../../data-access/vessel-enrichment/vessel-enrichment.service';
import {
  decodeFlagFromMmsi,
  decodeVesselType,
  type EnrichmentResult,
  type EnrichmentStatus,
} from '../../../../core/models/vessel-enrichment.models';
import { LanguageService } from '../../../../core/services/language.service';

@Component({
  selector: 'app-ais-target-details',
  standalone: true,
  imports: [
    CommonModule,
    AppButtonComponent,
    AppIconComponent,
    DecimalPipe,
    TimeAgoPipe,
    DistancePipe,
    LatFormatPipe,
    LonFormatPipe,
    TranslatePipe,
  ],
  templateUrl: './ais-target-details.component.html',
  styleUrl: './ais-target-details.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AisTargetDetailsComponent {
  private readonly language = inject(LanguageService);
  private readonly aisStore = inject(AisStoreService);
  private readonly enrichmentService = inject(VesselEnrichmentService);
  private readonly targetSubject = new BehaviorSubject<AisTarget | null>(null);
  readonly flagImageFailed = signal(false);

  private _target!: AisTarget;

  @Input({ required: true })
  set target(value: AisTarget) {
    this._target = value;
    this.flagImageFailed.set(false);
    this.targetSubject.next(value);
  }

  get target(): AisTarget {
    return this._target;
  }

  @Output() close = new EventEmitter<void>();

  readonly enrichment$ = this.targetSubject.asObservable().pipe(
    filter((target): target is AisTarget => target !== null),
    distinctUntilChanged((left, right) => left.mmsi === right.mmsi),
    switchMap((target) => this.enrichmentService.getEnrichedInfo(target.mmsi)),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  getStatusLabel(): string {
    if (!this.isVesselTarget()) {
      return 'Active AIS broadcast';
    }

    return aisNavStatusLabel(this.target.state);
  }

  readonly formatSog = formatAisSpeed;
  readonly tcpa = formatTcpa;

  get trackPointsCount(): number {
    return this.getTrackPoints().length;
  }

  get trackHistoryMinutes(): number | null {
    const points = this.getTrackPoints();
    if (points.length < 2) {
      return null;
    }

    const first = points[0];
    const last = points[points.length - 1];
    if (!first || !last) {
      return null;
    }
    const spanMs = last.timestamp - first.timestamp;
    return spanMs > 0 ? spanMs / 60000 : null;
  }

  get hasPrediction(): boolean {
    return this.predictionDistanceNm !== null;
  }

  get predictionDistanceNm(): number | null {
    if (!this.isVesselTarget()) {
      return null;
    }
    if (!this.canPredictTarget()) {
      return null;
    }
    const sog = this.target.sog as number;
    const distanceMeters = sog * 6 * 60;
    return distanceMeters / METERS_PER_NM;
  }

  get predictionBearingDeg(): number | null {
    if (!this.canPredictTarget()) {
      return null;
    }
    return normalizeDegrees(toDegrees(this.target.cog as number));
  }

  getVesselTypeDisplay(enrichment: EnrichmentResult | null): string {
    if (!this.isVesselTarget()) {
      return this.getTargetKindLabel();
    }

    if (enrichment?.info?.vesselTypeDescription) {
      return enrichment.info.vesselTypeDescription;
    }

    if (this.target?.vesselType) {
      return decodeVesselType(this.target.vesselType);
    }

    return 'Unknown';
  }

  getImoDisplay(enrichment: EnrichmentResult | null): string | null {
    if (!this.isVesselTarget()) {
      return null;
    }

    return enrichment?.info?.imoNumber ?? this.target.imo ?? null;
  }

  getDimensionsDisplay(enrichment: EnrichmentResult | null): string {
    const length =
      this.positiveNumber(enrichment?.info?.length) ?? this.positiveNumber(this.target?.length);
    const beam =
      this.positiveNumber(enrichment?.info?.beam) ?? this.positiveNumber(this.target?.beam);
    const lengthText = length !== null ? `${length}m` : '--';
    const beamText = beam !== null ? `${beam}m` : '--';
    return `${lengthText} x ${beamText}`;
  }

  getExternalVesselUrl(): string {
    const imo = this.target?.imo?.trim();
    const vesselId = imo && imo !== '0' ? imo : this.target?.mmsi?.trim();
    return `https://www.vesselfinder.com/vessels/details/${encodeURIComponent(vesselId || '')}`;
  }

  getDisplayName(): string {
    if (this.target.name || this.target.callsign) {
      return this.target.name || this.target.callsign || this.target.mmsi;
    }

    const kind = getAisTargetKind(this.target);
    if (kind === 'shore-station') return this.language.translate('AIS Station {mmsi}', { mmsi: this.target.mmsi });
    if (kind === 'navigation-aid') return this.language.translate('AIS Aid {mmsi}', { mmsi: this.target.mmsi });
    if (kind === 'sart') return `AIS SART ${this.target.mmsi}`;
    return this.language.translate('Vessel {mmsi}', { mmsi: this.target.mmsi });
  }

  getTargetKindLabel(): string {
    const kind = getAisTargetKind(this.target);
    if (kind === 'shore-station') return 'Coastal AIS station';
    if (kind === 'navigation-aid') return 'AIS aid to navigation';
    if (kind === 'sart') return 'AIS search and rescue transponder';
    return 'Vessel';
  }

  getNonVesselRole(): string {
    const kind = getAisTargetKind(this.target);
    if (kind === 'shore-station') {
      return 'Fixed shore-side transmitter or monitored navigation asset, not a moving vessel.';
    }
    if (kind === 'navigation-aid') {
      return 'Fixed or floating aid to navigation such as a beacon, buoy or lighthouse.';
    }
    if (kind === 'sart') {
      return 'Emergency search and rescue AIS transponder.';
    }
    return '--';
  }

  isVesselTarget(): boolean {
    return isAisVessel(this.target);
  }

  getFlagCountryCode(): string | null {
    return decodeFlagFromMmsi(this.target?.mmsi)?.country ?? null;
  }

  getFlagImageUrl(countryCode: string): string {
    return `https://flagcdn.com/w40/${countryCode.toLowerCase()}.png`;
  }

  getEnrichmentStateLabel(status: EnrichmentStatus): string {
    return status;
  }

  onPhotoError(event: Event): void {
    const img = event.target as HTMLImageElement;
    const container = img.parentElement as HTMLElement | null;
    if (container) {
      container.style.display = 'none';
      return;
    }
    img.style.display = 'none';
  }

  private getTrackPoints(): AisTrackPoint[] {
    if (!this.target?.mmsi) {
      return [];
    }
    return this.aisStore.getTrackPoints(this.target.mmsi);
  }

  private canPredictTarget(): boolean {
    if (!Number.isFinite(this.target?.latitude) || !Number.isFinite(this.target?.longitude)) {
      return false;
    }
    if (
      typeof this.target?.sog !== 'number' ||
      !Number.isFinite(this.target.sog) ||
      this.target.sog < 0.5
    ) {
      return false;
    }
    return typeof this.target?.cog === 'number' && Number.isFinite(this.target.cog);
  }

  private positiveNumber(value: number | undefined): number | null {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      return null;
    }
    return value;
  }
}
