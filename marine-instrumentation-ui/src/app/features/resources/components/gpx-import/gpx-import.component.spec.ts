import { TestBed } from '@angular/core/testing';
import { GpxImportComponent } from './gpx-import.component';

describe('GpxImportComponent', () => {
  it('offers the import once the file has been read', async () => {
    const fixture = TestBed.createComponent(GpxImportComponent);
    fixture.autoDetectChanges();
    const imported = vi.fn();
    fixture.componentInstance.importData.subscribe(imported);
    const input = fixture.nativeElement.querySelector('input[type=file]') as HTMLInputElement;
    const file = new File(['<gpx><wpt lat="42" lon="-8"><name>A</name></wpt></gpx>'], 'a.gpx');
    Object.defineProperty(input, 'files', { value: [file] });
    input.dispatchEvent(new Event('change'));

    const button = await vi.waitFor(() => {
      const found = fixture.nativeElement.querySelector('.mfd-btn--primary') as HTMLButtonElement | null;
      expect(found?.textContent).toContain('1');
      return found!;
    });
    button.click();
    expect(imported).toHaveBeenCalledWith({ waypoints: [expect.objectContaining({ name: 'A', lat: 42, lon: -8 })], routes: [], tracks: [] });
  });
});
