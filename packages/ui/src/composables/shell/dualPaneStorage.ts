export const SECONDARY_SERVER_LS = 'wd_secondary_server_id';
export const PATH_SYNC_LS = 'wd_path_sync';

export function readSecondaryServerId(): string | null {
  try {
    return localStorage.getItem(SECONDARY_SERVER_LS);
  } catch {
    return null;
  }
}

export function writeSecondaryServerId(id: string | null) {
  try {
    if (id) localStorage.setItem(SECONDARY_SERVER_LS, id);
    else localStorage.removeItem(SECONDARY_SERVER_LS);
  } catch {
    /* ignore */
  }
}

export function readPathSync(): boolean {
  try {
    return localStorage.getItem(PATH_SYNC_LS) === '1';
  } catch {
    return false;
  }
}

export function writePathSync(on: boolean) {
  try {
    if (on) localStorage.setItem(PATH_SYNC_LS, '1');
    else localStorage.removeItem(PATH_SYNC_LS);
  } catch {
    /* ignore */
  }
}
