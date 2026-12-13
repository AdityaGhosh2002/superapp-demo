import { defineMiniAppConfig } from 'lynx-superapp/config';

// The port must match this mini-app's entry in demo/registry/shared/registry.ts.
const config = defineMiniAppConfig({ port: 3110 });

// PROMO_BROKEN=1 builds a release that passes its digest check but throws
// as soon as it renders: what the deploy tests publish to check that the
// shell goes back to the known-good release (scripts/e2e/android.mjs).
config.source = {
  ...config.source,
  define: {
    ...config.source?.define,
    __PROMO_BROKEN__: JSON.stringify(process.env.PROMO_BROKEN === '1'),
  },
};

export default config;
