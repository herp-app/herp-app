/**
 * @file Resolve a link or image ref of a markdown page in an app package. The core, the SDK and the
 * browser use the same rule, so the files the core delivers are the files the page asks for.
 *
 * Only a plain relative path counts. It resolves relative to the folder of the page and is
 * normalised against the root of its folder (the docs folder, the releases folder, the working
 * directory). A ref that leaves that root is dropped. No node api here, the browser imports it too.
 */

/**
 * The root-relative path a ref points at, or undefined.
 *
 * `fromDir` is the folder of the page, relative to the root ('' for the root itself). Undefined
 * for an empty ref, a scheme (`https:`, `javascript:`, `herp-menu:`), a protocol-relative or
 * absolute path, an anchor, the `<…>` form, a backslash, and for anything that leaves the root.
 */
export function resolveRelativeRef(fromDir: string, ref: string): string | undefined {
    const target = ref.trim();
    if (target.length === 0 || target.startsWith('<') || target.includes('\\')) {
        return undefined;
    }
    if (/^([a-z][a-z0-9+.-]*:|\/\/|#|\/)/i.test(target)) {
        return undefined;
    }
    // `.` or `./` names the folder of the page, not a file in it.
    if (target.split('/').every((part) => part === '' || part === '.')) {
        return undefined;
    }

    const segments: Array<string> = [];
    for (const part of [...fromDir.split('/'), ...target.split('/')]) {
        if (part === '' || part === '.') {
            continue;
        }
        if (part === '..') {
            // Nothing left to go up from: the ref leaves the root.
            if (segments.length === 0) {
                return undefined;
            }
            segments.pop();
            continue;
        }
        segments.push(part);
    }
    return segments.length ? segments.join('/') : undefined;
}

/** The folder of a root-relative file name, '' for a file at the root. */
export function relativeDirOf(name: string): string {
    const index = name.lastIndexOf('/');
    return index < 0 ? '' : name.slice(0, index);
}
