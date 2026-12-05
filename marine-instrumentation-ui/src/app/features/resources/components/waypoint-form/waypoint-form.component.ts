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
import { AppButtonComponent } from '../../../../shared/components/app-button/app-button.component';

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
  imports: [ReactiveFormsModule, AppButtonComponent],
  templateUrl: './waypoint-form.component.html',
  styles: [
    `
      .wp-form {
        display: flex;
        flex-direction: column;
        gap: 1rem;
      }
      .form-field {
        display: flex;
        flex-direction: column;
        gap: 0.25rem;
      }
      .form-row {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 1rem;
      }
      label {
        font-size: 0.875rem;
        color: var(--gb-text-muted);
        font-weight: 500;
      }
      .input-control {
        padding: 0.75rem;
        border: 1px solid var(--border);
        background: var(--gb-bg-panel);
        color: var(--gb-text-value);
        border-radius: 4px;
        font-family: inherit;
      }
      .input-control:focus {
        outline: none;
        border-color: var(--gb-needle-secondary);
      }
      textarea.input-control {
        resize: vertical;
      }
      .form-actions {
        display: flex;
        justify-content: flex-end;
        gap: 1rem;
        margin-top: 1rem;
      }
      .error {
        color: var(--warn);
        font-size: 0.75rem;
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WaypointFormComponent implements OnChanges {
  @Input() initialValue?: Partial<WaypointFormValue> | null;
  @Input() editMode = false;
  @Input() saving = false;

  @Output() save = new EventEmitter<WaypointFormValue>();
  @Output() cancel = new EventEmitter<void>();

  form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    lat: new FormControl(0, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(-90), Validators.max(90)],
    }),
    lon: new FormControl(0, {
      nonNullable: true,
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
      this.save.emit(this.form.getRawValue());
    } else {
      this.form.markAllAsTouched();
    }
  }
}
