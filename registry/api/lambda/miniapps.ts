import { useHonoContext } from '@modern-js/server-runtime';
import type { RegistryResponse } from 'lynx-superapp';
import { resolveRegistry } from 'lynx-superapp/registry';
import { MINIAPPS } from '../../shared/registry';

/** GET /api/miniapps — the list of mini-apps the shell can load. */
export const get = async (): Promise<RegistryResponse> => {
  const c = useHonoContext();
  return resolveRegistry(MINIAPPS, new URL(c.req.url).hostname);
};
