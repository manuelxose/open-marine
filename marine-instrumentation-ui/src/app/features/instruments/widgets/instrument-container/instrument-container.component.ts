import { Component, ChangeDetectionStrategy, input, signal, effect, OnInit } from '@angular/core';

export type InstrumentViewMode = 'numeric' | 'visual';

const VIEW_MODES: readonly InstrumentViewMode[] = ['numeric', 'visual'] as const;

/**
 * Glass card around one instrument. Shows the title once; the body is either the
 * numeric readout or the gauge (never both, the gauge already prints the value).
 */
@Component({
  selector: 'app-instrument-container',
  standalone: true,
  imports: [],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section
      class="instrument-container"
      [class]="'size-' + size()"
      [class.mode-numeric]="viewMode() === 'numeric'"
      [class.mode-visual]="viewMode() === 'visual'"
      [attr.aria-label]="title()"
    >
      <header class="instrument-header">
        <h3 class="instrument-title">{{ title() }}</h3>
        @if (hasVisual()) {
          <button
            class="view-toggle"
            (click)="toggleView()"
            [attr.aria-pressed]="viewMode() === 'visual'"
            [attr.aria-label]="viewMode() === 'visual' ? 'Show numeric readout' : 'Show gauge'"
            [title]="viewMode() === 'visual' ? 'Numeric' : 'Gauge'"
            type="button"
          >
            @if (viewMode() === 'visual') {
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h10M4 17h7" /></svg>
            } @else {
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 16a8 8 0 1 1 16 0" /><path d="M12 16l4-5" /></svg>
            }
          </button>
        }
      </header>

      <div class="instrument-body">
        @if (viewMode() === 'numeric') {
          <div class="numeric-view"><ng-content select="[numeric]"></ng-content></div>
        } @else {
          <div class="visual-view"><ng-content select="[visual]"></ng-content></div>
        }
      </div>
    </section>
  `,
  styleUrl: './instrument-container.component.scss',
})
export class InstrumentContainerComponent implements OnInit {
  readonly title = input.required<string>();
  readonly instrumentId = input.required<string>();
  readonly size = input<'sm' | 'md' | 'lg'>('md');
  readonly defaultView = input<InstrumentViewMode>('numeric');
  readonly hasVisual = input(false);

  readonly viewMode = signal<InstrumentViewMode>('numeric');

  private readonly storageKeyPrefix = 'omi-instrument-view-';
  private restored = false;

  constructor() {
    effect(() => {
      const id = this.instrumentId();
      const mode = this.viewMode();
      if (!this.restored) return;
      try {
        localStorage.setItem(this.storageKeyPrefix + id, mode);
      } catch {
        // ignore storage errors (private mode, SSR)
      }
    });
  }

  ngOnInit(): void {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(this.storageKeyPrefix + this.instrumentId());
    } catch {
      // ignore storage errors
    }
    const mode =
      this.hasVisual() && VIEW_MODES.includes(stored as InstrumentViewMode)
        ? (stored as InstrumentViewMode)
        : this.defaultView();
    this.viewMode.set(this.hasVisual() ? mode : 'numeric');
    this.restored = true;
  }

  toggleView(): void {
    this.viewMode.update((m) => (m === 'visual' ? 'numeric' : 'visual'));
  }
}
