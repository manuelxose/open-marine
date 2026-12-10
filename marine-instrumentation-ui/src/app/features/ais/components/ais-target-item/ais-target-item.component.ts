import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output, inject } from '@angular/core';
import {
  AppIconComponent,
  IconName,
} from '../../../../shared/components/app-icon/app-icon.component';
import { AisTarget, AisNavStatus, aisNavStatusLabel, formatAisSpeed, formatTcpa, getAisTargetKind } from '../../../../core/models/ais.model';
import { TimeAgoPipe } from '../../../../shared/pipes/time-ago.pipe';
import { DistancePipe } from '../../../../shared/pipes/distance.pipe';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { LanguageService } from '../../../../core/services/language.service';

@Component({
  selector: 'app-ais-target-item',
  standalone: true,
  imports: [AppIconComponent, TimeAgoPipe, DistancePipe, TranslatePipe],
  template: `
    <div
      class="ais-item"
      [class.selected]="selected"
      [class.dangerous]="target.isDangerous"
      role="button"
      tabindex="0"
      [attr.aria-pressed]="selected"
      (click)="clicked.emit()"
      (keydown.enter)="clicked.emit()"
      (keydown.space)="$event.preventDefault(); clicked.emit()"
    >
      <app-icon class="ais-item__icon" [name]="getIconName()" [size]="20" />
      <span class="ais-item__who">
        <span class="ais-item__name">{{ getDisplayName() }}</span>
        <span class="ais-item__status">
          @if (target.isDangerous) {
            <strong>{{ 'Collision risk.' | translate }}</strong>
          }
          {{ getStatusLabel() | translate }}, {{ target.lastUpdated | timeAgo }}
        </span>
      </span>
      @if (range !== null) {
        <span class="ais-item__figure"><small>{{ 'Range' | translate }}</small>{{ range | distance }}</span>
      }
      <span class="ais-item__figure"><small>{{ 'Speed' | translate }}</small>{{ speed(target.sog) }}</span>
      <span class="ais-item__figure"><small>CPA</small>{{ target.cpa | distance }}</span>
      <span class="ais-item__figure"><small>{{ 'Time to CPA' | translate }}</small>{{ tcpa(target.tcpa) | translate }}</span>
    </div>
  `,
  styleUrl: './ais-target-item.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AisTargetItemComponent {
  private readonly language = inject(LanguageService);
  @Input({ required: true }) target!: AisTarget;
  @Input() selected = false;
  /** Distance from own ship in metres; null without an own position. */
  @Input() range: number | null = null;
  @Output() clicked = new EventEmitter<void>();

  readonly speed = formatAisSpeed;
  readonly tcpa = formatTcpa;

  getIconName(): IconName {
    if (this.target.isDangerous) return 'alert-triangle';
    const kind = getAisTargetKind(this.target);
    if (kind === 'shore-station') return 'radio';
    if (kind === 'navigation-aid') return 'waypoint';
    if (kind === 'sart') return 'life-buoy';

    switch (this.target.state) {
      case AisNavStatus.AtAnchor:
      case AisNavStatus.Moored:
        return 'anchor';
      default:
        return 'navigation';
    }
  }

  getStatusLabel(): string {
    const kind = getAisTargetKind(this.target);
    if (kind === 'shore-station') return 'Coastal station';
    if (kind === 'navigation-aid') return 'Aid to navigation';
    if (kind === 'sart') return 'Search and rescue';

    return aisNavStatusLabel(this.target.state);
  }

  getDisplayName(): string {
    if (this.target.name) return this.target.name;

    const kind = getAisTargetKind(this.target);
    if (kind === 'shore-station') return this.language.translate('AIS Station {mmsi}', { mmsi: this.target.mmsi });
    if (kind === 'navigation-aid') return this.language.translate('AIS Aid {mmsi}', { mmsi: this.target.mmsi });
    if (kind === 'sart') return `AIS SART ${this.target.mmsi}`;

    return this.target.mmsi;
  }
}
