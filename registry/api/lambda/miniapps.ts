import { useHonoContext } from '@modern-js/server-runtime';
import type { RegistryResponse } from '@superapp/framework';
import { resolveRegistry } from '@superapp/framework/registry';
import { MINIAPPS } from '../../shared/registry';

/** GET /api/miniapps — the list of mini-apps the shell can load. */
export const get = async (): Promise<RegistryResponse> => {
  const c = useHonoContext();
  return resolveRegistry(MINIAPPS, new URL(c.req.url).hostname);
};
