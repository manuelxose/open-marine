import { TestBed } from '@angular/core/testing';
import { LanguageService } from './language.service';

describe('LanguageService', () => {
  let language: LanguageService;

  beforeEach(() => {
    localStorage.clear();
    language = TestBed.inject(LanguageService);
  });
  afterEach(() => localStorage.clear());

  it('reads keys and English phrases in both languages', () => {
    expect(language.translate('mob.cancel')).toBe('Cancel');
    expect(language.translate('Offline')).toBe('Offline');
    language.setLanguage('es');
    expect(language.translate('mob.cancel')).toBe('Cancelar');
    expect(language.translate('Offline')).toBe('Sin conexión');
    expect(document.documentElement.lang).toBe('es');
  });

  it('puts the values in the phrase and keeps a brace without a value', () => {
    expect(language.translate('GPS lost for {seconds} s', { seconds: 0 })).toBe('GPS lost for 0 s');
    expect(language.translate('GPS lost for {seconds} s', {})).toBe('GPS lost for {seconds} s');
  });

  it('returns a text it does not know unchanged', () => {
    language.setLanguage('es');
    expect(language.translate('Blue Heron II')).toBe('Blue Heron II');
    expect(language.translate('mob')).toBe('mob');
  });
});
