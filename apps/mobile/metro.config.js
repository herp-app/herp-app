// Learn more https://docs.expo.dev/guides/customizing-metro
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

/**
 * @file Metro bundler config: Expo defaults plus a watch folder for the linked packages/herp-types.
 */

const config = getDefaultConfig(__dirname);

// herp-types is linked from the repo (link:../../packages/herp-types) and lives outside this
// project root, so Metro has to watch its built lib/ explicitly.
config.watchFolders = [...(config.watchFolders ?? []), path.resolve(__dirname, "../../packages/herp-types")];

module.exports = config;
