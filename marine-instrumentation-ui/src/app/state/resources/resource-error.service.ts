import { Injectable, inject } from '@angular/core';
import { AppToastService } from '../../shared/components/app-toast/app-toast.service';
import { LanguageService } from '../../core/services/language.service';

/** Tells the operator what happened to a waypoint or route change. */
@Injectable({ providedIn: 'root' })
export class ResourceErrorService {
  private readonly toast = inject(AppToastService);
  private readonly language = inject(LanguageService);

  report(messageKey: string, err: unknown): void {
    const e = err as { status?: number; name?: string; error?: { message?: unknown } } | null;
    const reason = e?.status === 401 || e?.status === 403
      ? this.language.translate('resources.error.denied')
      : e?.status === 0 || e?.name === 'TimeoutError'
        ? this.language.translate('resources.error.offline')
        : e?.name === 'UnsentChangesError'
        ? this.language.translate('resources.error.unsent')
        : typeof e?.error?.message === 'string' ? e.error.message : `HTTP ${e?.status ?? '?'}`;
    console.error(messageKey, err);
    this.toast.show({ message: `${this.language.translate(messageKey)}: ${reason}`, type: 'error', duration: 8000 });
  }

  offerUndo(name: string, undo: () => void): void {
    this.toast.show({
      message: `${this.language.translate('resources.deleted')}: ${name}`,
      type: 'info',
      duration: 8000,
      action: { label: this.language.translate('resources.undo'), callback: undo },
    });
  }
}
