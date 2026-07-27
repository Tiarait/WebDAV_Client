export const LOCALES = [
  'bg',
  'de',
  'en',
  'es',
  'fr',
  'hi',
  'ja',
  'ko',
  'nl',
  'pl',
  'pt',
  'uk',
  'ru',
  'vi',
  'zh',
] as const;

export type Locale = (typeof LOCALES)[number];

export const LOCALE_LABELS: Record<Locale, string> = {
  bg: 'Български',
  de: 'Deutsch',
  en: 'English',
  es: 'Español',
  fr: 'Français',
  hi: 'हिन्दी',
  ja: '日本語',
  ko: '한국어',
  nl: 'Nederlands',
  pl: 'Polski',
  pt: 'Português',
  uk: 'Українська',
  ru: 'Русский',
  vi: 'Tiếng Việt',
  zh: '中文',
};

export function localeFlag(lang: Locale): string {
  switch (lang) {
    case 'pl':
      return '🇵🇱';
    case 'en':
      return '🇬🇧';
    case 'bg':
      return '🇧🇬';
    case 'uk':
      return '🇺🇦';
    case 'de':
      return '🇩🇪';
    case 'ru':
      return '🇺🇦';
    case 'pt':
      return '🇵🇹';
    case 'zh':
      return '🇨🇳';
    case 'fr':
      return '🇫🇷';
    case 'es':
      return '🇪🇸';
    case 'vi':
      return '🇻🇳';
    case 'hi':
      return '🇮🇳';
    case 'ja':
      return '🇯🇵';
    case 'ko':
      return '🇰🇷';
    case 'nl':
      return '🇳🇱';
    default:
      return '🇬🇧';
  }
}

export function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}
