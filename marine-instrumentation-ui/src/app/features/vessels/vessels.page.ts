import {
  Component,
  ChangeDetectionStrategy,
  HostListener,
  inject,
  signal,
  computed,
} from '@angular/core';

import { Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { AisTargetListComponent } from '../ais/components/ais-target-list/ais-target-list.component';
import { AisTargetDetailsComponent } from '../ais/components/ais-target-details/ais-target-details.component';
import { AppIconComponent } from '../../shared/components/app-icon/app-icon.component';
import { AisStoreService } from '../../state/ais/ais-store.service';
import { DatapointStoreService } from '../../state/datapoints/datapoint-store.service';
import { haversineDistanceMeters, type GeoPoint } from '../../core/calculations/navigation';
import { PATHS } from '@omi/marine-data-contract';
import type { AisTarget } from '../../core/models/ais.model';

@Component({
  selector: 'app-vessels-page',
  standalone: true,
  imports: [AisTargetListComponent, AisTargetDetailsComponent, AppIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './vessels.page.html',
  styleUrl: './vessels.page.scss',
})
export class VesselsPage {
  private readonly aisStore = inject(AisStoreService);
  private readonly store = inject(DatapointStoreService);
  private readonly router = inject(Router);

  readonly selectedMmsi = signal<string | null>(null);
  readonly sortBy = signal<'distance' | 'cpa' | 'name'>('distance');

  readonly targetsMap = this.aisStore.targets;
  readonly targetCount = this.aisStore.targetCount;
  readonly dangerousCount = computed(() => this.aisStore.dangerousTargets().length);

  readonly position = toSignal(
    this.store.observe<{ latitude: number; longitude: number }>(PATHS.navigation.position),
    { initialValue: null },
  );

  readonly sortedTargets = computed(() => {
    const list = Array.from(this.targetsMap().values());
    const sort = this.sortBy();
    const pos = this.position();

    switch (sort) {
      case 'distance': {
        const v = pos?.value;
        if (v?.latitude != null && v?.longitude != null) {
          const ownShip: GeoPoint = { lat: v.latitude, lon: v.longitude };
          list.sort((a, b) => {
            if (a.isDangerous !== b.isDangerous) return a.isDangerous ? -1 : 1;
            const distA = haversineDistanceMeters(ownShip, { lat: a.latitude, lon: a.longitude });
            const distB = haversineDistanceMeters(ownShip, { lat: b.latitude, lon: b.longitude });
            return distA - distB;
          });
        }
        break;
      }
      case 'cpa':
        list.sort((a, b) => {
          if (a.isDangerous !== b.isDangerous) return a.isDangerous ? -1 : 1;
          return (a.cpa ?? Infinity) - (b.cpa ?? Infinity);
        });
        break;
      case 'name':
        list.sort((a, b) => (a.name ?? a.mmsi).localeCompare(b.name ?? b.mmsi));
        break;
    }

    return list;
  });

  readonly selectedTarget = computed<AisTarget | null>(() => {
    const mmsi = this.selectedMmsi();
    if (!mmsi) return null;
    return this.targetsMap().get(mmsi) ?? null;
  });

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.selectedMmsi()) {
      this.clearSelection();
    }
  }

  selectTarget(mmsi: string): void {
    this.selectedMmsi.set(mmsi === this.selectedMmsi() ? null : mmsi);
  }

  clearSelection(): void {
    this.selectedMmsi.set(null);
  }

  handleSortChange(sort: string): void {
    this.sortBy.set(sort as 'distance' | 'cpa' | 'name');
  }

  handleFollowTarget(mmsi: string): void {
    this.router.navigate(['/chart'], { queryParams: { follow: mmsi } });
  }
}
