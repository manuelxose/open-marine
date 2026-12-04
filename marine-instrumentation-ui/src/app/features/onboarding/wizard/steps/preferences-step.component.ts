import { Component, ChangeDetectionStrategy, inject, output, signal } from '@angular/core';

import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { PreferencesService } from '../../../../core/preferences/preferences.service';
import type {
  SpeedUnit,
  DepthUnit,
  ThemeMode,
} from '../../../../core/preferences/preferences.schema';
import { LanguageService, type Language } from '../../../../core/services/language.service';

@Component({
  selector: 'app-preferences-step',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './preferences-step.component.html',
  styleUrl: './preferences-step.component.scss',
})
export class PreferencesStepComponent {
  next = output();
  back = output();

  private readonly prefs = inject(PreferencesService);
  private readonly lang = inject(LanguageService);

  currentLang = signal<Language>(this.lang.getCurrentLanguage());
  currentTheme = signal<ThemeMode>(this.prefs.snapshot.theme);
  currentSpeedUnit = signal<SpeedUnit>(this.prefs.snapshot.units.speed);
  currentDepthUnit = signal<DepthUnit>(this.prefs.snapshot.units.depth);

  onLanguageChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value as Language;
    this.lang.setLanguage(value);
    this.currentLang.set(value);
  }

  setTheme(theme: ThemeMode): void {
    this.prefs.setTheme(theme);
    this.currentTheme.set(theme);
  }

  setSpeedUnit(unit: SpeedUnit): void {
    this.prefs.setSpeedUnit(unit);
    this.currentSpeedUnit.set(unit);
  }

  setDepthUnit(unit: DepthUnit): void {
    this.prefs.setDepthUnit(unit);
    this.currentDepthUnit.set(unit);
  }
}
