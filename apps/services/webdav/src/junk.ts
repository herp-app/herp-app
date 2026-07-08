/**
 * Files that must never become Assets: OS metadata, thumbnail caches, and —
 * crucially — the temp/lock companions editors write while saving. PUTs are
 * acknowledged without persisting, reads answer 404. This keeps the mounted
 * record trees clean AND stops an editor's save from failing: the companion
 * files it drops (many with extensions no AssetType allows) are swallowed
 * instead of tripping the upload gate.
 *
 * NOTE: only patterns that unambiguously denote temp/lock files are listed.
 * We deliberately do NOT swallow bare `.tmp` etc. — hiding a file a user
 * genuinely stored would be worse than rejecting it. Editors that save via
 * "write random temp, then rename over the target" are therefore only
 * partially supported; direct-PUT saving (the common WebDAV path) works.
 */
const JUNK_PATTERNS: Array<RegExp> = [
    // ── macOS ────────────────────────────────────────────────────────────
    /^\.DS_Store$/i,
    /^\._.*/,                     // AppleDouble companions
    /^\.Spotlight-V100$/i,
    /^\.Trashes$/i,
    /^\.TemporaryItems$/i,
    /^\.metadata_never_index$/i,
    /^\.fseventsd$/i,
    /^\.DocumentRevisions-V100$/i,
    /^\.apDisk$/i,
    /^\.sb-[A-Za-z0-9_-]+$/,      // atomic-save sandbox temp dirs
    // ── Windows ──────────────────────────────────────────────────────────
    /^Thumbs\.db$/i,
    /^ehthumbs\.db$/i,
    /^desktop\.ini$/i,
    // ── Office / LibreOffice ─────────────────────────────────────────────
    /^~\$.*/,                     // Office owner/lock files
    /^\.~lock\..*#$/,             // LibreOffice lock files
    // ── Editors (vim / emacs) ────────────────────────────────────────────
    /^\.#/,                       // emacs lock symlink
    /^#.*#$/,                     // emacs auto-save
    /\.swp$/i,                    // vim swap (kept narrow: .swf is Flash)
    /\.swo$/i,                    // vim swap (secondary)
    /~$/,                         // vim/emacs backup (trailing tilde)
    // ── Download / transfer in progress ──────────────────────────────────
    /\.crdownload$/i,             // Chrome
    /\.part$/i,                   // Firefox / general
    /\.partial$/i,
    /\.download$/i,               // Safari
    // ── Misc ─────────────────────────────────────────────────────────────
    /^\.hidden$/i,
];

export function isJunkName(name: string): boolean {
    return JUNK_PATTERNS.some((pattern) => pattern.test(name));
}

export function isJunkPath(path: string): boolean {
    const segments = path.split("/").filter((segment) => segment.length > 0);
    return segments.some((segment) => isJunkName(segment));
}
