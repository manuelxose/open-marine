import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AlarmStoreService } from '../../../../state/alarms/alarm-store.service';
import { DatapointStoreService } from '../../../../state/datapoints/datapoint-store.service';
import { PATHS } from '@omi/marine-data-contract';
import { AlarmState } from '../../../../core/models/alarm.models';
import { haversineDistanceMeters } from '../../../../core/calculations/navigation';
import { AppButtonComponent } from '../../../../shared/components/app-button/app-button.component';
import { AppSliderComponent } from '../../../../shared/components/app-slider/app-slider.component';
import { Subscription } from 'rxjs';
import { AnchorWatchService } from '../../../../state/alarms/anchor-watch.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-anchor-watch',
  standalone: true,
  imports: [CommonModule, FormsModule, AppButtonComponent, AppSliderComponent, TranslatePipe],
  templateUrl: './anchor-watch.component.html',
  styleUrls: ['./anchor-watch.component.scss'],
})
export class AnchorWatchComponent implements OnInit, OnDestroy {
  private alarmStore = inject(AlarmStoreService);
  private datapointStore = inject(DatapointStoreService);
  private anchorWatch = inject(AnchorWatchService);

  readonly radiusMin = 10;
  readonly radiusMax = 500;
  readonly radiusStep = 5;
  radius = 40; // Default radius in meters
  currentDistance = 0;
  isSet = false;
  anchorSetAt: number | null = null;

  anchorPosition: { lat: number; lon: number } | null = null;
  private currentPosition: { lat: number; lon: number } | null = null;
  private sub = new Subscription();

  ngOnInit(): void {
    // Check if anchor watch is already active from store
    this.sub.add(
      this.alarmStore.alarms$.subscribe((alarms) => {
        const anchorAlarm = alarms.find((a) => a.type === 'anchor-watch');
        if (
          anchorAlarm &&
          anchorAlarm.data &&
          anchorAlarm.state !== AlarmState.Cleared &&
          anchorAlarm.state !== AlarmState.Inactive
        ) {
          this.isSet = true;
          this.anchorPosition = anchorAlarm.data['anchorPosition'] as { lat: number; lon: number };
          this.radius = (anchorAlarm.data['radius'] as number) || 40;
          this.anchorSetAt = (anchorAlarm.data['setAt'] as number) ?? anchorAlarm.timestamp;
          this.updateDistance();
        }
      }),
    );

    // Track position to calculate distance
    this.sub.add(
      this.datapointStore
        .observe<{ latitude: number; longitude: number }>(PATHS.navigation.position)
        .subscribe((pt) => {
          if (pt?.value) {
            this.currentPosition = { lat: pt.value.latitude, lon: pt.value.longitude };
            this.updateDistance();
          }
        }),
    );
  }

  ngOnDestroy(): void {
    this.sub.unsubscribe();
  }

  dropAnchor(): void {
    this.setAnchorHere();
  }

  setAnchorHere(): void {
    if (!this.currentPosition) return;

    this.anchorPosition = { ...this.currentPosition };
    this.isSet = true;
    this.anchorSetAt = Date.now();
    this.updateDistance(); // Initial distance ~0

    this.updateAlarmState();
  }

  raiseAnchor(): void {
    this.isSet = false;
    this.anchorPosition = null;
    this.anchorSetAt = null;
    this.currentDistance = 0;

    this.anchorWatch.deactivate();
  }

  onRadiusChange(value: number): void {
    this.radius = this.clampRadius(value);
    if (this.isSet) {
      this.updateAlarmState();
    }
  }

  private updateDistance(): void {
    // Display only: AlarmsFacadeService re-checks the distance every second and raises drag alarms.
    if (this.anchorPosition && this.currentPosition) {
      this.currentDistance = haversineDistanceMeters(this.anchorPosition, this.currentPosition);
    }
  }

  private updateAlarmState(): void {
    if (!this.anchorPosition) return;
    this.anchorWatch.activate(this.anchorPosition, this.radius, this.currentDistance, this.anchorSetAt ?? Date.now());
  }

  private clampRadius(value: number): number {
    if (!Number.isFinite(value)) {
      return this.radius;
    }
    return Math.min(this.radiusMax, Math.max(this.radiusMin, value));
  }
}
