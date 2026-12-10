import {
  Component,
  ChangeDetectionStrategy,
  inject,
  ElementRef,
  OnInit,
  OnDestroy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { BrandLogoComponent } from '../../shared/components/brand-logo/brand-logo.component';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { SplashService } from './splash.service';

@Component({
  selector: 'app-splash-screen',
  standalone: true,
  imports: [CommonModule, BrandLogoComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="splash-brand"><app-brand-logo /></h1>
    <div class="splash-progress"><div class="splash-progress-bar"></div></div>
    <p class="splash-status">{{ status$ | async | translate }}</p>
  `,
  styleUrl: './splash-screen.component.scss',
})
export class SplashScreenComponent implements OnInit, OnDestroy {
  private readonly splashService = inject(SplashService);
  private readonly elementRef = inject(ElementRef);
  private sub?: Subscription;

  readonly status$ = this.splashService.status$;

  ngOnInit(): void {
    // Listen for visibility changes to add fade-out class
    this.sub = this.splashService.visible$.subscribe(visible => {
      if (!visible) {
        this.elementRef.nativeElement.classList.add('fade-out');
      }
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }
}
