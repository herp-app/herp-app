/**
 * OS-noise files that must never become Assets: Finder metadata, Windows
 * thumbnail caches, Office lock companions. PUTs are acknowledged without
 * persisting, reads answer 404 — otherwise every Finder visit pollutes the
 * mounted record trees.
 */
const JUNK_PATTERNS: Array<RegExp> = [
    /^\.DS_Store$/i,
    /^\._.*/,             // AppleDouble companions
    /^\.Spotlight-V100$/i,
    /^\.Trashes$/i,
    /^\.TemporaryItems$/i,
    /^\.metadata_never_index$/i,
    /^Thumbs\.db$/i,
    /^desktop\.ini$/i,
    /^~\$.*/,             // Office owner files
    /^\.~lock\..*#$/,     // LibreOffice lock files
    /^\.hidden$/i,
];

export function isJunkName(name: string): boolean {
    return JUNK_PATTERNS.some((pattern) => pattern.test(name));
}

export function isJunkPath(path: string): boolean {
    const segments = path.split("/").filter((segment) => segment.length > 0);
    return segments.some((segment) => isJunkName(segment));
}
