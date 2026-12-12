// Development tools, left out of production builds. `process.env.NODE_ENV`
// is replaced at build time, so in a production build this whole block, and
// the two packages, are removed.

if (process.env.NODE_ENV !== 'production') {
  require('@lynx-js/preact-devtools');
  require('@lynx-js/react/debug');
}
