import { computed, ref, shallowRef } from 'vue';
import {
  isLocale,
  localeFlag,
  LOCALES,
  LOCALE_LABELS,
  type Locale,
} from './locales.js';

import bg from '../lang/bg.json';
import de from '../lang/de.json';
import en from '../lang/en.json';
import es from '../lang/es.json';
import fr from '../lang/fr.json';
import hi from '../lang/hi.json';
import ja from '../lang/ja.json';
import ko from '../lang/ko.json';
import nl from '../lang/nl.json';
import pl from '../lang/pl.json';
import pt from '../lang/pt.json';
import ru from '../lang/ru.json';
import uk from '../lang/uk.json';
import vi from '../lang/vi.json';
import zh from '../lang/zh.json';

const LS_KEY = 'wd_lang';

const CATALOGS: Record<Locale, Record<string, string>> = {
  bg,
  de,
  en,
  es,
  fr,
  hi,
  ja,
  ko,
  nl,
  pl,
  pt,
  uk,
  ru,
  vi,
  zh,
};

function detectDefaultLang(): Locale {
  try {
    const stored = localStorage.getItem(LS_KEY);
    if (stored && isLocale(stored)) return stored;
  } catch {
    /* ignore */
  }
  const candidates: string[] = [];
  if (typeof navigator !== 'undefined') {
    if (navigator.languages?.length) candidates.push(...navigator.languages);
    if (navigator.language) candidates.push(navigator.language);
  }
  for (const nav of candidates) {
    if (/^uk\b/i.test(nav)) return 'uk';
    if (/^ru\b/i.test(nav)) return 'ru';
    const short = nav.slice(0, 2).toLowerCase();
    if (isLocale(short)) return short;
  }
  return 'en';
}

function mergeCatalog(lang: Locale): Record<string, string> {
  return { ...CATALOGS.en, ...CATALOGS[lang] };
}

const locale = ref<Locale>(detectDefaultLang());
const strings = shallowRef<Record<string, string>>(mergeCatalog(locale.value));

function applyDom(lang: Locale) {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-lang', lang);
  document.documentElement.setAttribute('lang', lang);
  try {
    localStorage.setItem(LS_KEY, lang);
  } catch {
    /* ignore */
  }
}

applyDom(locale.value);

/**
 * Translate by English source key (pred-style). Supports sequential %d / %s / %n.
 */
export function t(key: string, ...args: Array<string | number>): string {
  let out = strings.value[key] ?? key;
  for (const arg of args) {
    out = out.replace(/%[dsn]/, String(arg));
  }
  return out;
}

export function setLocale(lang: Locale) {
  locale.value = lang;
  strings.value = mergeCatalog(lang);
  applyDom(lang);
}

/** Current UI language code (for date/number formatting). */
export function getLocale(): Locale {
  return locale.value;
}

export function useI18n() {
  return {
    locale: computed(() => locale.value),
    locales: LOCALES,
    labels: LOCALE_LABELS,
    flag: localeFlag,
    t,
    setLocale,
  };
}

export type { Locale };
export { LOCALES, LOCALE_LABELS, localeFlag, isLocale };
