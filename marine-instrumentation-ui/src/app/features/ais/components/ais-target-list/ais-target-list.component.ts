import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';

import { AisTargetItemComponent } from '../ais-target-item/ais-target-item.component';
import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';
import { AisTarget, getAisTargetKind } from '../../../../core/models/ais.model';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-ais-target-list',
  standalone: true,
  imports: [AisTargetItemComponent, AppIconComponent, FormsModule],
  templateUrl: './ais-target-list.component.html',
  styleUrl: './ais-target-list.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AisTargetListComponent {
  @Input() targets: AisTarget[] = [];
  @Input() selectedMmsi: string | null = null;
  @Input() sortBy: string = 'distance';

  @Output() selectTarget = new EventEmitter<string>();
  @Output() sortChange = new EventEmitter<string>();
  @Output() followTarget = new EventEmitter<string>();

  filterType = 'all';

  get filteredTargets(): AisTarget[] {
    if (this.filterType === 'all') return this.targets;
    return this.targets.filter((t) => {
      if (this.filterType === 'aids') {
        return getAisTargetKind(t) !== 'vessel';
      }
      const type = (t.vesselType ?? '').toLowerCase();
      return type.includes(this.filterType);
    });
  }

  getSelectedName(): string {
    if (!this.selectedMmsi) return '';
    const t = this.targets.find((t) => t.mmsi === this.selectedMmsi);
    return t?.name ?? t?.mmsi ?? '';
  }

  onFilterChange(value: string): void {
    this.filterType = value;
  }

  trackByMmsi(index: number, target: AisTarget): string {
    return target.mmsi || String(index);
  }
}
