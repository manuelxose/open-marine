import { Component, computed, ChangeDetectionStrategy, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AppIconComponent, type IconName } from '../../../shared/components/app-icon/app-icon.component';
import { LanguageService } from '../../../core/services/language.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { OnboardingService } from '../../onboarding/wizard/onboarding.service';
import { GuidedTourService } from '../../onboarding/wizard/tour/guided-tour.service';
import { AppToastService } from '../../../shared/components/app-toast/app-toast.service';

// Standalone settings sub-components
import { VesselSettingsComponent } from '../components/vessel-settings/vessel-settings.component';
import { ConnectionSettingsComponent } from '../components/connection-settings/connection-settings.component';
import { DisplaySettingsComponent } from '../components/display-settings/display-settings.component';
import { UnitsSettingsComponent } from '../components/units-settings/units-settings.component';
import { AlarmSettingsComponent } from '../components/alarm-settings/alarm-settings.component';
import { DataSettingsComponent } from '../components/data-settings/data-settings.component';
import { DashboardWidgetsSettingsComponent } from '../components/dashboard-widgets-settings/dashboard-widgets-settings.component';

type SettingsSection =
  | 'general'
  | 'vessel'
  | 'display'
  | 'units'
  | 'alarms'
  | 'connection'
  | 'dashboard'
  | 'data'
  | 'tour';

interface SectionMeta {
  id: SettingsSection;
  label: string;
  icon: IconName;
}

@Component({
  selector: 'app-settings-page',
  standalone: true,
  imports: [
    CommonModule,
    TranslatePipe,
    AppIconComponent,
    VesselSettingsComponent,
    ConnectionSettingsComponent,
    DisplaySettingsComponent,
    UnitsSettingsComponent,
    AlarmSettingsComponent,
    DataSettingsComponent,
    DashboardWidgetsSettingsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './settings.page.html',
  styleUrls: ['../settings-panel.scss', './settings.page.scss'],
})
export class SettingsPage {
  readonly lang = inject(LanguageService);

  readonly activeSection = signal<SettingsSection>('general');

  readonly sections: SectionMeta[] = [
    { id: 'general', label: 'General', icon: 'settings' },
    { id: 'vessel', label: 'Vessel', icon: 'anchor' },
    { id: 'display', label: 'Display', icon: 'sun' },
    { id: 'units', label: 'Units', icon: 'ruler' },
    { id: 'alarms', label: 'Alarms', icon: 'alert-triangle' },
    { id: 'connection', label: 'Connection', icon: 'satellite' },
    { id: 'dashboard', label: 'Dashboard', icon: 'layers' },
    { id: 'data', label: 'Data', icon: 'download' },
    { id: 'tour', label: 'Tour', icon: 'compass' },
  ];

  readonly activeLabel = computed(() => this.sections.find((s) => s.id === this.activeSection())?.label ?? '');

  private readonly onboardingService = inject(OnboardingService);
  private readonly guidedTourService = inject(GuidedTourService);
  private readonly toastService = inject(AppToastService);

  onLanguageChange(event: Event) {
    const target = event.target as HTMLSelectElement;
    this.lang.setLanguage(target.value as 'en' | 'es');
  }

  startTour(): void {
    this.guidedTourService.start();
  }

  resetOnboarding(): void {
    this.onboardingService.reset();
    this.toastService.show({
      message: 'Onboarding has been reset. It will show on next app reload.',
      type: 'info',
      duration: 3000,
    });
  }
}

