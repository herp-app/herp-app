// Learn more https://docs.expo.dev/guides/customizing-metro
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

/**
 * @file Metro bundler config: Expo defaults, watch folders for the linked packages/herp-core and
 * packages/herp-types, and a resolver that bundles the React Native core packages and herp-types
 * exactly once, resolved from the app.
 */

const config = getDefaultConfig(__dirname);

// herp-core and herp-types are linked from the repo (link:../../packages/…) and live outside this
// project root, so Metro has to watch their built lib/ explicitly.
config.watchFolders = [
    ...(config.watchFolders ?? []),
    path.resolve(__dirname, "../../packages/herp-core"),
    path.resolve(__dirname, "../../packages/herp-types"),
];

/**
 * Packages that must exist once in the bundle. pnpm keeps one store copy per peer-dependency
 * combination, so e.g. react-native-worklets/reanimated see a react-native variant "with
 * @react-native/metro-config" while the app sees another one. Metro then bundles both copies, and
 * the second react-native initialisation crashes at startup ("property is not writable" on a
 * non-configurable global). Resolving these bare specifiers from the app root makes every importer
 * use the app's own copy. herp-types is resolved from the app as well: herp-core imports
 * `herp-types/slim`, and the EAS archive carries no node_modules of the linked packages, only the
 * app's own link.
 */
const SINGLETON_PACKAGES = ["react", "react-native", "expo", "expo-modules-core", "herp-types"];
const APP_ORIGIN = path.join(__dirname, "index.ts");

function isSingleton(moduleName) {
    return SINGLETON_PACKAGES.some((name) => moduleName === name || moduleName.startsWith(`${name}/`));
}

const upstreamResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
    const resolve = upstreamResolveRequest ?? context.resolveRequest;
    if (isSingleton(moduleName)) {
        return resolve({ ...context, originModulePath: APP_ORIGIN }, moduleName, platform);
    }
    return resolve(context, moduleName, platform);
};

module.exports = config;
