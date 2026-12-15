/**
 * @file Barrel of `herp-types/app`: what an app package means.
 * The SDK and the core read the same files from different places, so the meaning
 * of the files lives here once: manifest, sidecars, delivered folders, icon,
 * images of markdown pages, readme and documentation, frontmatter, and the rules of
 * `feature` on the migrations of a package.
 * Only the names listed here are public. The other files in this folder are internal.
 */
export { DEFAULT_CONFIGURATION_PATH, DEFAULT_PATHS, MANIFEST_FILE, configurationPathOf } from './appFile.js';
export type { AppDirectoryReader, IAppFile } from './appFile.js';
export { ICON_FILES, MAX_ICON_BYTES, iconCandidatesOf, validateAppIcon } from './appIcon.js';
export { MAX_RELEASE_IMAGES, MAX_RELEASE_IMAGE_BYTES, releaseImageRefsOf, validateReleaseImage } from './releaseImages.js';
export { APP_NAME_PATTERN, parseManifest } from './manifest.js';
export { MAX_SIDECARS, MAX_VOLUMES, SIDECAR_NAME_PATTERN, assertSidecarBlock, sidecarBlockOf, sidecarEnvironmentKeys } from './manifestSidecars.js';
export { installationDataFromManifest, parseConfigurations, parseMigrations, parseReleases } from './deliveredFiles.js';
export { migrationFeatureProblems } from './migrationFeatures.js';
export * from './appDocs.js';
export * from './frontmatter.js';
