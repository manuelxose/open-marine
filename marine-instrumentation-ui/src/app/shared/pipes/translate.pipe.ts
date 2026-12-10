import { ChangeDetectorRef, Pipe, PipeTransform, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LanguageService, type TranslateParams } from '../../core/services/language.service';

@Pipe({
  name: 'translate',
  standalone: true,
  pure: false, // Impure to trigger on language change without passing lang as arg
})
export class TranslatePipe implements PipeTransform {
  private readonly languageService = inject(LanguageService);
  private lastKey: string | null = null;
  private lastValue = '';

  constructor() {
    const ref = inject(ChangeDetectorRef);
    this.languageService.translations$.pipe(takeUntilDestroyed()).subscribe(() => {
      this.lastKey = null;
      ref.markForCheck();
    });
  }

  transform(key: string | null | undefined, params?: TranslateParams): string {
    if (!key) return '';
    if (params) return this.languageService.translate(key, params);
    if (key !== this.lastKey) {
      this.lastValue = this.languageService.translate(key);
      this.lastKey = key;
    }
    return this.lastValue;
  }
}
