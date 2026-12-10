import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * MAREA NAV logo in the current text colour. Outlines copied from the brand kit: keep one ink, full opacity
 * and the clear space in the viewBox. The lockup needs at least 32px of height, the symbol 16px.
 */
@Component({
  selector: 'app-brand-logo',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (symbol()) {
      <svg viewBox="0 0 32 32" role="img" aria-label="MAREA NAV" fill="currentColor">
          <path d="M16 30.6A14.6 14.6 0 1 1 30.6 16L27.4 16A11.4 11.4 0 1 0 16 27.4Z"/>
          <path d="M14.3 0.6 L17.7 0.6 L17.7 16 L14.3 16Z"/>
          <path d="M14.3 14.3 L17.7 14.3 L17.7 17.7 L14.3 17.7Z"/>
          <path d="M2.57 10.73 L0.94 9.97 L1.7 8.34 L3.33 9.1Z"/>
          <path d="M25.55 5.18 L26.47 4.26 L27.74 5.53 L26.82 6.45Z"/>
      </svg>
    } @else {
      <svg viewBox="0 0 908.6 200" role="img" aria-label="MAREA NAV" fill="currentColor">
          <g transform="translate(46.87 48) scale(3.333)">
          <path d="M16 30.6A14.6 14.6 0 1 1 30.6 16L27.4 16A11.4 11.4 0 1 0 16 27.4Z"/>
          <path d="M14.3 0.6 L17.7 0.6 L17.7 16 L14.3 16Z"/>
          <path d="M14.3 14.3 L17.7 14.3 L17.7 17.7 L14.3 17.7Z"/>
          <path d="M2.57 10.73 L0.94 9.97 L1.7 8.34 L3.33 9.1Z"/>
          <path d="M25.55 5.18 L26.47 4.26 L27.74 5.53 L26.82 6.45Z"/>
          </g>
          <g transform="translate(223.87 50)"><path d="M0 0 L16 0 L16 100 L0 100ZM66 0 L82 0 L82 100 L66 100ZM16.37 0 L42.9 86 L39.1 86 L65.63 0 L74 0 L81.64 2.36 L51.52 100 L30.48 100 L0.36 2.36 L8 0ZM98 97.77 L126.35 0 L150.89 0 L173.48 98.21 L165.68 100 L157.47 100 L136.31 8 L140.69 8 L114.01 100 L105.68 100ZM111.68 58 L159.68 58 L159.68 74 L111.68 74ZM189.48 0 L205.48 0 L205.48 100 L189.48 100ZM189.48 0 L249.48 0 L249.48 16 L189.48 16ZM233.48 16 L249.48 16 L249.48 52 L233.48 52ZM189.48 52 L249.48 52 L249.48 68 L189.48 68ZM233.48 68 L249.48 68 L257.48 100 L241.48 100ZM275.48 0 L291.48 0 L291.48 100 L275.48 100ZM275.48 0 L339.48 0 L339.48 16 L275.48 16ZM275.48 42 L325.48 42 L325.48 58 L275.48 58ZM275.48 84 L339.48 84 L339.48 100 L275.48 100ZM355.48 97.77 L383.83 0 L408.37 0 L430.96 98.21 L423.16 100 L414.95 100 L393.79 8 L398.17 8 L371.49 100 L363.16 100ZM369.16 58 L417.16 58 L417.16 74 L369.16 74Z"/></g>
          <g transform="translate(680.83 80)"><path d="M0 0 L11.2 0 L11.2 70 L0 70ZM40.6 0 L51.8 0 L51.8 70 L40.6 70ZM12.07 0 L51.04 67.19 L46.2 70 L39.73 70 L0.76 2.81 L5.6 0ZM63 68.44 L82.85 0 L100.02 0 L115.84 68.74 L110.38 70 L104.63 70 L89.82 5.6 L92.89 5.6 L74.21 70 L68.38 70ZM72.58 40.6 L106.18 40.6 L106.18 51.8 L72.58 51.8ZM136.15 0 L154.82 64.4 L151.76 64.4 L166.57 0 L172.31 0 L177.77 1.26 L161.96 70 L144.78 70 L124.94 1.56 L130.31 0Z"/></g>
      </svg>
    }
  `,
  styles: [`
    :host { display: inline-flex; color: var(--gb-text-value); }
    svg { display: block; width: auto; height: 100%; }
  `],
})
export class BrandLogoComponent {
  /** Only the symbol, for places too narrow for the full logo. */
  readonly symbol = input(false);
}
