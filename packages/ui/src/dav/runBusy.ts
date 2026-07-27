import type { Ref } from 'vue';
import { errorMessage } from '../format.js';

/**
 * Shared busy/error bracket for DAV operations: sets `busy` for the
 * duration of `fn`, captures thrown errors into `error`, and returns
 * `onError` instead of rethrowing (matching the prior inline try/catch
 * blocks in useDavSession).
 */
export async function withBusy<T>(
  busy: Ref<boolean>,
  error: Ref<string | null>,
  onError: T,
  fn: () => Promise<T>,
): Promise<T> {
  busy.value = true;
  error.value = null;
  try {
    return await fn();
  } catch (e) {
    error.value = errorMessage(e);
    return onError;
  } finally {
    busy.value = false;
  }
}
