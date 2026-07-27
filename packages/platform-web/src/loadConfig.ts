import type { AppConfig } from '@webdav-client/platform-api';

export async function loadAppConfig(url = '/config.json'): Promise<AppConfig> {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return {};
    return (await res.json()) as AppConfig;
  } catch {
    return {};
  }
}
