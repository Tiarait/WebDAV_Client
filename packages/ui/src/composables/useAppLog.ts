import { shallowRef } from 'vue';

export type LogLevel = 'info' | 'warn' | 'error';

export interface LogEntry {
  id: number;
  at: number;
  level: LogLevel;
  message: string;
}

const MAX = 400;
let seq = 0;

/** Client-side activity log (desktop/web). Remote server /logs later. */
export function useAppLog() {
  const entries = shallowRef<LogEntry[]>([]);

  function push(level: LogLevel, message: string) {
    const next = [
      { id: ++seq, at: Date.now(), level, message },
      ...entries.value,
    ].slice(0, MAX);
    entries.value = next;
  }

  function info(message: string) {
    push('info', message);
  }
  function warn(message: string) {
    push('warn', message);
  }
  function error(message: string) {
    push('error', message);
  }
  function clear() {
    entries.value = [];
  }

  return { entries, info, warn, error, clear };
}
