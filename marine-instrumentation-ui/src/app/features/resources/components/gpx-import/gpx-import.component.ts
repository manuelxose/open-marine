import { ChangeDetectionStrategy, ChangeDetectorRef, Component, EventEmitter, Output, inject } from '@angular/core';

import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';
import { GpxParser, GpxParseResult } from '../../utils/gpx-parser';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-gpx-import',
  standalone: true,
  imports: [AppIconComponent, TranslatePipe],
  templateUrl: './gpx-import.component.html',
  styleUrl: './gpx-import.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GpxImportComponent {
  @Output() importData = new EventEmitter<GpxParseResult>();
  @Output() cancelImport = new EventEmitter<void>();

  private readonly changes = inject(ChangeDetectorRef);
  private readonly maxFileSize = 10 * 1024 * 1024;

  dragging = false;
  error: string | null = null;
  parseResult: GpxParseResult | null = null;
  readingProgress: number | null = null;
  isParsing = false;
  isImporting = false;
  selected = {
    waypoints: true,
    routes: true,
    tracks: true,
  };

  onDragOver(e: DragEvent) {
    e.preventDefault();
    this.dragging = true;
  }

  onDragLeave(e: DragEvent) {
    e.preventDefault();
    this.dragging = false;
  }

  onDrop(e: DragEvent) {
    e.preventDefault();
    this.dragging = false;
    this.error = null;

    if (e.dataTransfer?.files?.length) {
      const file = e.dataTransfer.files[0];
      if (file) {
        this.readFile(file);
      }
    }
  }

  onFileSelected(e: Event) {
    const input = e.target as HTMLInputElement;
    if (input.files?.length) {
      const file = input.files[0];
      if (file) {
        this.readFile(file);
      }
    }
  }

  private readFile(file: File) {
    if (file.size > this.maxFileSize) {
      this.error = 'File too large. Maximum size is 10MB.';
      return;
    }
    if (!file.name.toLowerCase().endsWith('.gpx')) {
      this.error = 'Invalid GPX file.';
      return;
    }
    this.parseResult = null;
    this.readingProgress = 0;
    this.isParsing = false;
    this.error = null;
    const reader = new FileReader();
    reader.onprogress = (event) => {
      if (event.lengthComputable) {
        this.readingProgress = Math.round((event.loaded / event.total) * 100);
      }
    };
    reader.onload = (e) => {
      try {
        const xml = e.target?.result as string;
        this.isParsing = true;
        this.parseResult = GpxParser.parse(xml);
        this.error = null;
      } catch (err) {
        this.error = 'Failed to parse GPX file. Is it valid XML?';
        console.error(err);
      } finally {
        this.isParsing = false;
        this.readingProgress = 100;
      }
    };
    reader.onerror = () => {
      this.error = 'Error reading file';
      this.readingProgress = null;
      this.isParsing = false;
    };
    // OnPush: nothing else refreshes the view once the file has been read.
    reader.onloadend = () => this.changes.markForCheck();
    reader.readAsText(file);
  }

  get selectedCount(): number {
    if (!this.parseResult) return 0;
    let count = 0;
    if (this.selected.waypoints) {
      count += this.parseResult.waypoints.length;
    }
    if (this.selected.routes) {
      count += this.parseResult.routes.length;
    }
    if (this.selected.tracks) {
      count += this.parseResult.tracks.length;
    }
    return count;
  }

  toggleSelection(key: 'waypoints' | 'routes' | 'tracks', event: Event) {
    const checked = (event.target as HTMLInputElement).checked;
    this.selected = { ...this.selected, [key]: checked };
  }

  confirm() {
    if (!this.parseResult) return;
    this.isImporting = true;
    const filtered: GpxParseResult = {
      waypoints: this.selected.waypoints ? this.parseResult.waypoints : [],
      routes: this.selected.routes ? this.parseResult.routes : [],
      tracks: this.selected.tracks ? this.parseResult.tracks : [],
    };
    this.importData.emit(filtered);
    this.isImporting = false;
  }

  cancel() {
    this.parseResult = null;
    this.readingProgress = null;
    this.isParsing = false;
    this.error = null;
    this.cancelImport.emit();
  }
}
