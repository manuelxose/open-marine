import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { en, Translations } from '../i18n/en';
import { es } from '../i18n/es';
import { esPhrases } from '../i18n/es-phrases';

export type Language = 'en' | 'es';
export type TranslateParams = Record<string, string | number | null | undefined>;

@Injectable({
  providedIn: 'root',
})
export class LanguageService {
  private readonly langSubject = new BehaviorSubject<Language>('en');
  readonly lang$ = this.langSubject.asObservable();

  private readonly translationsSubject = new BehaviorSubject<Translations>(en);
  readonly translations$ = this.translationsSubject.asObservable();

  constructor() {
    // Try to recover lang from localStorage
    const saved = localStorage.getItem('omi-lang') as Language;
    if (saved && (saved === 'en' || saved === 'es')) {
      this.setLanguage(saved);
    }
  }

  setLanguage(lang: Language) {
    this.langSubject.next(lang);
    localStorage.setItem('omi-lang', lang);
    document.documentElement.lang = lang;

    switch (lang) {
      case 'es':
        this.translationsSubject.next(es);
        break;
      default:
        this.translationsSubject.next(en);
    }
  }

  getCurrentLanguage(): Language {
    return this.langSubject.value;
  }

  /** `key` is a path into en.ts and es.ts, or an English phrase listed in es-phrases.ts. */
  translate(key: string, params?: TranslateParams): string {
    const text = this.lookup(key);
    return params ? text.replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match)) : text;
  }

  private lookup(key: string): string {
    if (Object.hasOwn(esPhrases, key)) return this.getCurrentLanguage() === 'es' ? esPhrases[key]! : key;
    let current: unknown = this.translationsSubject.value;
    for (const part of key.split('.')) {
      if (!current || typeof current !== 'object' || !Object.hasOwn(current, part)) return key;
      current = (current as Record<string, unknown>)[part];
    }
    return typeof current === 'string' ? current : key;
  }
}
