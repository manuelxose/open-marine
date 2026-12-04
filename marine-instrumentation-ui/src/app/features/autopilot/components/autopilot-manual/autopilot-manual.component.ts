import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  Output,
  EventEmitter,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';

import { toSignal } from '@angular/core/rxjs-interop';
import { LanguageService } from '../../../../core/services/language.service';
import { AUTOPILOT_MANUAL, ManualBlock, ManualSection } from './autopilot-manual.content';

/**
 * Full-screen autopilot technical manual: a table of contents, live search and
 * richly-formatted sections (paragraphs, lists, step-by-step, spec tables,
 * notes/warnings). Bilingual — follows the app language via {@link LanguageService}.
 */
@Component({
  selector: 'app-autopilot-manual',
  standalone: true,
  imports: [],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './autopilot-manual.component.html',
  styleUrl: './autopilot-manual.component.scss',
})
export class AutopilotManualComponent {
  @Output() close = new EventEmitter<void>();
  @ViewChild('content') private content?: ElementRef<HTMLElement>;

  private readonly language = inject(LanguageService);
  private readonly lang = toSignal(this.language.lang$, {
    initialValue: this.language.getCurrentLanguage(),
  });

  readonly query = signal('');

  /** The manual document for the active language (falls back to English). */
  readonly doc = computed(() => AUTOPILOT_MANUAL[this.lang()] ?? AUTOPILOT_MANUAL.en);

  /** Sections filtered by the search query (matches title or any block text). */
  readonly sections = computed<ManualSection[]>(() => {
    const q = this.query().trim().toLowerCase();
    const all = this.doc().sections;
    if (!q) {
      return all;
    }
    return all.filter((s) => this.sectionText(s).includes(q));
  });

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.close.emit();
  }

  onBackdrop(event: MouseEvent): void {
    // Close only when the dim backdrop itself is clicked, not the dialog box.
    if ((event.target as HTMLElement).classList.contains('man')) {
      this.close.emit();
    }
  }

  scrollTo(id: string): void {
    this.content?.nativeElement.querySelector('#man-' + id)?.scrollIntoView({ block: 'start' });
  }

  // Template-side narrowing: Angular's template checker does not narrow the block
  // union through *ngSwitchCase, so expose typed accessors for each variant.
  textOf(b: ManualBlock): string {
    return b.k === 'p' || b.k === 'note' || b.k === 'warn' ? b.text : '';
  }
  itemsOf(b: ManualBlock): string[] {
    return b.k === 'ul' || b.k === 'steps' ? b.items : [];
  }
  rowsOf(b: ManualBlock): { label: string; value: string }[] {
    return b.k === 'spec' ? b.rows : [];
  }

  private sectionText(s: ManualSection): string {
    const parts: string[] = [s.title];
    for (const b of s.blocks) {
      if (b.k === 'p' || b.k === 'note' || b.k === 'warn') {
        parts.push(b.text);
      } else if (b.k === 'ul' || b.k === 'steps') {
        parts.push(b.items.join(' '));
      } else if (b.k === 'spec') {
        parts.push(b.rows.map((r) => `${r.label} ${r.value}`).join(' '));
      }
    }
    return parts.join(' ').toLowerCase();
  }
}
