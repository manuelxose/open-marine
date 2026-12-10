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
import { AisStoreService } from '../../state/ais/ais-store.service';
import { DatapointStoreService } from '../../state/datapoints/datapoint-store.service';
import { sortAisTargets, type AisSortBy } from '../ais/sort-ais-targets';
import { PATHS } from '@omi/marine-data-contract';
import type { AisTarget } from '../../core/models/ais.model';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-vessels-page',
  standalone: true,
  imports: [AisTargetListComponent, AisTargetDetailsComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './vessels.page.html',
  styleUrl: './vessels.page.scss',
})
export class VesselsPage {
  private readonly aisStore = inject(AisStoreService);
  private readonly store = inject(DatapointStoreService);
  private readonly router = inject(Router);

  readonly selectedMmsi = signal<string | null>(null);
  readonly sortBy = signal<AisSortBy>('distance');

  readonly targetsMap = this.aisStore.targets;
  readonly targetCount = this.aisStore.targetCount;
  readonly dangerousCount = computed(() => this.aisStore.dangerousTargets().length);

  readonly position = toSignal(
    this.store.observe<{ latitude: number; longitude: number }>(PATHS.navigation.position),
    { initialValue: null },
  );

  readonly ownShip = computed(() => {
    const v = this.position()?.value;
    return v?.latitude != null && v?.longitude != null ? { lat: v.latitude, lon: v.longitude } : null;
  });

  readonly sortedTargets = computed(() => sortAisTargets(this.targetsMap().values(), this.sortBy(), this.ownShip()));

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
    this.sortBy.set(sort as AisSortBy);
  }

  handleFollowTarget(mmsi: string): void {
    this.router.navigate(['/chart'], { queryParams: { follow: mmsi } });
  }
}
