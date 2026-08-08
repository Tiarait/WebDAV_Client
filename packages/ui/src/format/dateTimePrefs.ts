import { ref } from 'vue';

/** Absolute date layout for sheets, health, and absolute listing dates. */
export type DateFormatPref =
  | 'locale'
  | 'ymd'
  | 'ymd-slash'
  | 'ymd-dot'
  | 'dmy'
  | 'dmy-slash'
  | 'dmy-dash'
  | 'mdy'
  | 'mdy-dash'
  | 'd-mmm-yyyy'
  | 'mmm-d-yyyy';

/** Clock style paired with absolute dates (and “Yesterday, …”). */
export type TimeFormatPref = 'locale' | '24h' | '12h';

const DATE_FORMAT_PREFS: readonly DateFormatPref[] = [
  'locale',
  'ymd',
  'ymd-slash',
  'ymd-dot',
  'dmy',
  'dmy-slash',
  'dmy-dash',
  'mdy',
  'mdy-dash',
  'd-mmm-yyyy',
  'mmm-d-yyyy',
] as const;

export interface DateTimeFormatPrefs {
  dateFormat: DateFormatPref;
  timeFormat: TimeFormatPref;
  /** Listing cards: “2 hours ago” vs absolute date+time. */
  relativeDates: boolean;
}

const DEFAULTS: DateTimeFormatPrefs = {
  dateFormat: 'locale',
  timeFormat: 'locale',
  relativeDates: true,
};

let current: DateTimeFormatPrefs = { ...DEFAULTS };

/** Bumped when prefs change so Vue re-renders listing/sheets. */
export const dateTimeFormatRev = ref(0);

export function getDateTimeFormatPrefs(): DateTimeFormatPrefs {
  return current;
}

export function applyDateTimeFormatPrefs(next: Partial<DateTimeFormatPrefs>): void {
  current = {
    dateFormat: isDateFormatPref(next.dateFormat) ? next.dateFormat : current.dateFormat,
    timeFormat: isTimeFormatPref(next.timeFormat) ? next.timeFormat : current.timeFormat,
    relativeDates:
      next.relativeDates === undefined ? current.relativeDates : !!next.relativeDates,
  };
  dateTimeFormatRev.value += 1;
}

export function resetDateTimeFormatPrefs(): void {
  current = { ...DEFAULTS };
  dateTimeFormatRev.value += 1;
}

export function isDateFormatPref(v: unknown): v is DateFormatPref {
  return typeof v === 'string' && (DATE_FORMAT_PREFS as readonly string[]).includes(v);
}

export function isTimeFormatPref(v: unknown): v is TimeFormatPref {
  return v === 'locale' || v === '24h' || v === '12h';
}

export function normalizeDateTimeFormatPrefs(
  raw: Partial<DateTimeFormatPrefs> | undefined,
): DateTimeFormatPrefs {
  return {
    dateFormat: isDateFormatPref(raw?.dateFormat) ? raw.dateFormat : DEFAULTS.dateFormat,
    timeFormat: isTimeFormatPref(raw?.timeFormat) ? raw.timeFormat : DEFAULTS.timeFormat,
    relativeDates:
      raw?.relativeDates === undefined ? DEFAULTS.relativeDates : !!raw.relativeDates,
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDateOnly(date: Date, fmt: DateFormatPref, loc: string): string {
  const y = date.getFullYear();
  const m = pad2(date.getMonth() + 1);
  const d = pad2(date.getDate());
  switch (fmt) {
    case 'ymd':
      return `${y}-${m}-${d}`;
    case 'ymd-slash':
      return `${y}/${m}/${d}`;
    case 'ymd-dot':
      return `${y}.${m}.${d}`;
    case 'dmy':
      return `${d}.${m}.${y}`;
    case 'dmy-slash':
      return `${d}/${m}/${y}`;
    case 'dmy-dash':
      return `${d}-${m}-${y}`;
    case 'mdy':
      return `${m}/${d}/${y}`;
    case 'mdy-dash':
      return `${m}-${d}-${y}`;
    case 'd-mmm-yyyy': {
      const mon = date.toLocaleDateString(loc, { month: 'short' });
      return `${date.getDate()} ${mon} ${y}`;
    }
    case 'mmm-d-yyyy': {
      const mon = date.toLocaleDateString(loc, { month: 'short' });
      return `${mon} ${date.getDate()}, ${y}`;
    }
    default:
      return date.toLocaleDateString(loc, {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
  }
}

function formatTimeOnly(date: Date, fmt: TimeFormatPref, loc: string): string {
  switch (fmt) {
    case '24h':
      return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
    case '12h':
      return date.toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      });
    default:
      return date.toLocaleTimeString(loc, {
        hour: '2-digit',
        minute: '2-digit',
      });
  }
}

/** Example string for Settings radios (uses “now”). */
export function previewDateTimeFormat(
  prefs: Partial<DateTimeFormatPrefs>,
  loc: string,
  sample = new Date(),
): string {
  const merged = normalizeDateTimeFormatPrefs({ ...current, ...prefs });
  return `${formatDateOnly(sample, merged.dateFormat, loc)} ${formatTimeOnly(sample, merged.timeFormat, loc)}`;
}

export function formatAbsoluteDateTime(date: Date, loc: string): string {
  void dateTimeFormatRev.value;
  const { dateFormat, timeFormat } = current;
  return `${formatDateOnly(date, dateFormat, loc)} ${formatTimeOnly(date, timeFormat, loc)}`;
}

export function formatAbsoluteTime(date: Date, loc: string): string {
  void dateTimeFormatRev.value;
  return formatTimeOnly(date, current.timeFormat, loc);
}

export function usesRelativeDates(): boolean {
  void dateTimeFormatRev.value;
  return current.relativeDates;
}
