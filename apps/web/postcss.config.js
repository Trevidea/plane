/* eslint-disable @typescript-eslint/no-require-imports */
const { createRequire } = require("node:module");
const { plugins } = require("@plane/tailwind-config/postcss.config.js");
// Resolve plugins from the real package path, outside Turbopack's virtual /ROOT.
const appRequire = createRequire(process.cwd() + "/package.json");
const sharedRequire = createRequire(appRequire.resolve("@plane/tailwind-config/postcss.config.js"));

module.exports = {
  // Next resolves plugin names from the app, but pnpm installs these under the shared package.
  plugins: Object.entries(plugins).map(([name, options]) => [sharedRequire.resolve(name), options]),
};
