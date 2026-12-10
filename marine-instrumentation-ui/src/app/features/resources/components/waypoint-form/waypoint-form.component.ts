import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
} from '@angular/core';

import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

export interface WaypointFormValue {
  name: string;
  lat: number;
  lon: number;
  description: string;
  icon: string;
  color: string;
}

@Component({
  selector: 'app-waypoint-form',
  standalone: true,
  imports: [ReactiveFormsModule, TranslatePipe],
  templateUrl: './waypoint-form.component.html',
  styles: `
    .pair { display: flex; gap: var(--space-4); }
    .error { color: var(--gb-data-stale); }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WaypointFormComponent implements OnChanges {
  @Input() initialValue?: Partial<WaypointFormValue> | null;
  @Input() editMode = false;
  @Input() saving = false;

  @Output() save = new EventEmitter<WaypointFormValue>();
  @Output() cancel = new EventEmitter<void>();

  form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.pattern(/\S/)] }),
    // Empty until known: 0°, 0° is a valid position nobody means.
    lat: new FormControl<number | null>(null, {
      validators: [Validators.required, Validators.min(-90), Validators.max(90)],
    }),
    lon: new FormControl<number | null>(null, {
      validators: [Validators.required, Validators.min(-180), Validators.max(180)],
    }),
    description: new FormControl('', { nonNullable: true }),
    icon: new FormControl('crosshair', { nonNullable: true }),
    color: new FormControl('#ff0000', { nonNullable: true }),
  });

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['initialValue'] && this.initialValue) {
      this.form.patchValue(this.initialValue);
    }
  }

  onSubmit() {
    if (this.form.valid) {
      this.save.emit(this.form.getRawValue() as WaypointFormValue);
    } else {
      this.form.markAllAsTouched();
    }
  }
}
