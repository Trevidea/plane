/* eslint-disable @typescript-eslint/no-require-imports */
const { createRequire } = require("node:module");
const configPath = require.resolve("@plane/tailwind-config/postcss.config.js");
const { plugins } = require(configPath);
const sharedRequire = createRequire(configPath);

module.exports = {
  // Next resolves plugin names from the app, but pnpm installs these under the shared package.
  plugins: Object.entries(plugins).map(([name, options]) => [sharedRequire.resolve(name), options]),
};
