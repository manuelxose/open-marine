import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule, DecimalPipe } from '@angular/common';
import {
  AppIconComponent,
  IconName,
} from '../../../../shared/components/app-icon/app-icon.component';
import { AisTarget, AisNavStatus, getAisTargetKind } from '../../../../core/models/ais.model';
import { TimeAgoPipe } from '../../../../shared/pipes/time-ago.pipe';
import { DistancePipe } from '../../../../shared/pipes/distance.pipe';

@Component({
  selector: 'app-ais-target-item',
  standalone: true,
  imports: [CommonModule, AppIconComponent, DecimalPipe, TimeAgoPipe, DistancePipe],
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
      <div class="ais-icon-col">
        <app-icon
          [name]="getIconName()"
          [class.text-danger]="target.isDangerous"
          [class.text-primary]="!target.isDangerous"
          size="24"
        />
      </div>

      <div class="ais-info">
        <div class="ais-header">
          <span class="ais-name">{{ getDisplayName() }}</span>
          @if (target.isDangerous) {
            <span class="ais-badge">DANGEROUS</span>
          }
        </div>

        <div class="ais-details">
          @if (target.cpa !== undefined && target.cpa !== null) {
            <span>CPA: {{ target.cpa | distance }}</span>
          }
          @if (target.sog !== undefined) {
            <span>{{ target.sog | number: '1.1-1' }} kn</span>
          }
        </div>
      </div>

      <div class="ais-meta">
        <span class="ais-status">{{ getStatusLabel() }}</span>
        <span class="ais-recency">{{ target.lastUpdated | timeAgo }}</span>
      </div>
    </div>
  `,
  styleUrl: './ais-target-item.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AisTargetItemComponent {
  @Input({ required: true }) target!: AisTarget;
  @Input() selected = false;
  @Output() clicked = new EventEmitter<void>();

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

    if (this.target.state === undefined) return 'Unknown';
    switch (this.target.state) {
      case AisNavStatus.UnderWayUsingEngine:
        return 'Underway (Eng)';
      case AisNavStatus.AtAnchor:
        return 'Anchored';
      case AisNavStatus.NotUnderCommand:
        return 'NUC';
      case AisNavStatus.RestrictedManeuverability:
        return 'Restricted';
      case AisNavStatus.ConstrainedByDraft:
        return 'Constrained';
      case AisNavStatus.Moored:
        return 'Moored';
      case AisNavStatus.Aground:
        return 'Aground';
      case AisNavStatus.EngagedInFishing:
        return 'Fishing';
      case AisNavStatus.UnderWaySailing:
        return 'Sailing';
      default:
        return AisNavStatus[this.target.state] ?? 'Unknown';
    }
  }

  getDisplayName(): string {
    if (this.target.name) return this.target.name;

    const kind = getAisTargetKind(this.target);
    if (kind === 'shore-station') return `AIS Station ${this.target.mmsi}`;
    if (kind === 'navigation-aid') return `AIS Aid ${this.target.mmsi}`;
    if (kind === 'sart') return `AIS SART ${this.target.mmsi}`;

    return this.target.mmsi;
  }
}
