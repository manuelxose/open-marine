import { Component, ChangeDetectionStrategy, input, signal, effect, OnInit } from '@angular/core';

export type InstrumentViewMode = 'numeric' | 'visual' | 'both';

const VIEW_MODES: readonly InstrumentViewMode[] = ['numeric', 'visual', 'both'] as const;

const VIEW_MODE_ICONS: Record<InstrumentViewMode, { icon: string; label: string }> = {
  numeric: { icon: 'Aa', label: 'Numeric' },
  visual: { icon: '◎', label: 'Visual' },
  both: { icon: '▤', label: 'Both' },
};

@Component({
  selector: 'app-instrument-container',
  standalone: true,
  imports: [],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="instrument-container"
      [class]="'size-' + size()"
      [class.mode-numeric]="viewMode() === 'numeric'"
      [class.mode-visual]="viewMode() === 'visual'"
      [class.mode-both]="viewMode() === 'both'"
    >
      <!-- Header -->
      <div class="instrument-header">
        <span class="instrument-title">{{ title() }}</span>
        <button
          class="view-toggle"
          (click)="cycleView()"
          [title]="'View: ' + viewModeLabel()"
          [attr.aria-label]="'Toggle instrument view, current ' + viewModeLabel()"
          type="button"
        >
          <span class="view-toggle__icon">{{ viewModeIcon() }}</span>
        </button>
      </div>

      <!-- Body -->
      <div class="instrument-body">
        @if (viewMode() === 'numeric' || viewMode() === 'both') {
          <div class="numeric-view" [class.compact]="viewMode() === 'both'">
            <ng-content select="[numeric]"></ng-content>
          </div>
        }
        @if (viewMode() === 'visual' || viewMode() === 'both') {
          <div class="visual-view" [class.compact]="viewMode() === 'both'">
            <ng-content select="[visual]"></ng-content>
          </div>
        }
      </div>
    </div>
  `,
  styleUrl: './instrument-container.component.scss',
})
export class InstrumentContainerComponent implements OnInit {
  readonly title = input.required<string>();
  readonly instrumentId = input.required<string>();
  readonly size = input<'sm' | 'md' | 'lg'>('md');
  readonly defaultView = input<InstrumentViewMode>('both');

  readonly viewMode = signal<InstrumentViewMode>('both');

  private readonly storageKeyPrefix = 'omi-instrument-view-';

  constructor() {
    // Persist viewMode changes to localStorage
    effect(() => {
      const id = this.instrumentId();
      const mode = this.viewMode();
      try {
        if (typeof window !== 'undefined' && 'localStorage' in window) {
          localStorage.setItem(this.storageKeyPrefix + id, mode);
        }
      } catch {
        // ignore storage errors
      }
    });
  }

  ngOnInit(): void {
    // Restore viewMode from localStorage
    try {
      if (typeof window !== 'undefined' && 'localStorage' in window) {
        const stored = localStorage.getItem(this.storageKeyPrefix + this.instrumentId());
        if (stored && VIEW_MODES.includes(stored as InstrumentViewMode)) {
          this.viewMode.set(stored as InstrumentViewMode);
        } else {
          this.viewMode.set(this.defaultView());
        }
      }
    } catch {
      this.viewMode.set(this.defaultView());
    }
  }

  cycleView(): void {
    const currentIndex = VIEW_MODES.indexOf(this.viewMode());
    const nextIndex = (currentIndex + 1) % VIEW_MODES.length;
    this.viewMode.set(VIEW_MODES[nextIndex] ?? 'both');
  }

  viewModeIcon(): string {
    return VIEW_MODE_ICONS[this.viewMode()].icon;
  }

  viewModeLabel(): string {
    return VIEW_MODE_ICONS[this.viewMode()].label;
  }
}
