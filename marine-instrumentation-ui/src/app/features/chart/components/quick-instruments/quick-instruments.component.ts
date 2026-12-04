import { Component, ChangeDetectionStrategy, Input, Output, EventEmitter } from '@angular/core';

@Component({
  selector: 'app-quick-instruments',
  standalone: true,
  imports: [],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './quick-instruments.component.html',
  styleUrl: './quick-instruments.component.scss',
})
export class QuickInstrumentsComponent {
  @Input() sog: number | null = null;
  @Input() cog: number | null = null;
  @Input() hdg: number | null = null;
  @Input() depth: number | null = null;
  @Input() aws: number | null = null;
  @Input() awa: number | null = null;
  @Input() speedUnit: 'kn' | 'm/s' | 'km/h' = 'kn';
  @Input() depthUnit: 'm' | 'ft' = 'm';
  @Input() shallowThreshold = 3;

  @Output() openDrawer = new EventEmitter<void>();

  get sogDisplay(): string {
    return this.sog !== null ? this.sog.toFixed(1) : '--';
  }
  get cogDisplay(): string {
    return this.cog !== null ? this.cog.toFixed(0) : '--';
  }
  get hdgDisplay(): string {
    return this.hdg !== null ? this.hdg.toFixed(0) : '--';
  }
  get depthDisplay(): string {
    return this.depth !== null ? this.depth.toFixed(1) : '--';
  }
  get awsDisplay(): string {
    return this.aws !== null ? this.aws.toFixed(1) : '--';
  }
  get awaDisplay(): string {
    return this.awa !== null ? Math.abs(this.awa).toFixed(0) : '--';
  }

  get sogStale(): boolean {
    return this.sog === null;
  }
  get cogStale(): boolean {
    return this.cog === null;
  }
  get hdgStale(): boolean {
    return this.hdg === null;
  }
  get depthStale(): boolean {
    return this.depth === null;
  }
  get windStale(): boolean {
    return this.aws === null;
  }

  get isShallow(): boolean {
    return this.depth !== null && this.depth < this.shallowThreshold;
  }
  get sogPercent(): number {
    return this.sog === null ? 0 : Math.min((this.sog / 15) * 100, 100);
  }
  get depthPercent(): number {
    return this.depth === null ? 0 : Math.min((this.depth / 50) * 100, 100);
  }

  get compassLetter(): string {
    if (this.cog === null) return '--';
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const idx = Math.round(this.cog / 45) % 8;
    return dirs[idx] ?? 'N';
  }
}
