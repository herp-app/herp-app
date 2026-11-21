import type { IAppReleaseImage } from "../IApp.js";
import { resolveRelativeRef } from "../utils/relativeRef.js";
import { matchesMagic, svgCarriesScript } from "./imageChecks.js";

/**
 * @file The images a markdown page of an app shows (release note, readme, docs page).
 * Finds the image references that point into the package and checks one image:
 * a known format, real bytes, a size limit and no script.
 */

/** What one release-note image may weigh — a screenshot, not an art print. */
export const MAX_RELEASE_IMAGE_BYTES = 512 * 1024;

/**
 * How many images a package's notes may reference in total. Sized WITH the notes under the 8 MB an
 * image read allows for the whole releases folder — a budget the folder cannot fit through the
 * archive read would be a promise the core cannot keep.
 */
export const MAX_RELEASE_IMAGES = 12;

const RELEASE_IMAGE_MIME_BY_EXTENSION: Record<string, string> = {
    svg: 'image/svg+xml',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
};

/**
 * The package-relative images a markdown page references (a release note, the readme, a docs page).
 *
 * Only those are the package's to serve: external URLs are never fetched (a changelog must not
 * learn when an operator reads it) and stay the renderer's business. A ref resolves relative to
 * `baseDir`, the folder of the page inside its root ('' for a page at the root, like every release
 * note). An absolute, backslashed or escaping path points at nothing the package delivers, and
 * CommonMark's `<…>` form is not supported — the browser-side markdown renderer does not resolve it
 * either, and the two parsers must agree on what ships. Paths come back normalised and relative to
 * the root (see `resolveRelativeRef`).
 *
 * A hand-rolled scan instead of a regex, deliberately: this runs on the core against notes from
 * unconsented packages, and an unterminated `![…](…` in a crafted note sends a backtracking regex
 * quadratic. The scan is linear, with bounded windows for label and target.
 */
export function releaseImageRefsOf(markdown: string, baseDir: string = ''): Array<string> {
    const refs = new Set<string>();

    for (let index = markdown.indexOf('!['); index >= 0; index = markdown.indexOf('![', index + 2)) {
        // A label longer than the window is no image reference anyone wrote by hand.
        const labelEnd = markdown.slice(index + 2, index + 502).indexOf(']');
        if (labelEnd < 0 || markdown[index + 2 + labelEnd + 1] !== '(') {
            continue;
        }
        const targetStart = index + 2 + labelEnd + 2;
        const window = markdown.slice(targetStart, targetStart + 600);
        const closing = window.indexOf(')');
        if (closing < 0) {
            continue;
        }
        const target = window.slice(0, closing).trim().split(/\s+/)[0] ?? '';
        const resolved = resolveRelativeRef(baseDir, target);
        if (resolved) {
            refs.add(resolved);
        }
    }
    return [...refs];
}

/**
 * Validate one referenced image of a markdown page, whichever way its bytes were obtained.
 *
 * The same contract as {@link validateAppIcon}, widened to the formats a screenshot comes in:
 * honest bytes for the extension, a sane size, no script in an svg. Rendered only ever through an
 * `<img>` with a `data:` source — this gate is the author-facing half. `kind` names the image in
 * the errors (a release-note image, a documentation image), and `maxBytes` is the limit of that
 * kind.
 */
export function validateReleaseImage(
    path: string,
    contentBase64: string,
    source: string,
    kind: string = 'release-note image',
    maxBytes: number = MAX_RELEASE_IMAGE_BYTES,
): IAppReleaseImage {
    const extension = path.split('.').pop()?.toLowerCase() ?? '';
    const mimeType = RELEASE_IMAGE_MIME_BY_EXTENSION[extension];
    if (!mimeType) {
        throw new Error(`"${source}": a ${kind} is svg, png, jpeg, gif or webp — "${path}" is none of them`);
    }

    const bytes = Buffer.from(contentBase64, 'base64');
    if (bytes.length === 0) {
        throw new Error(`"${source}": ${kind} "${path}" is empty`);
    }
    if (bytes.length > maxBytes) {
        throw new Error(`"${source}": ${kind} "${path}" weighs ${bytes.length} bytes — the limit is ${maxBytes}. It travels with the text that shows it; ship it smaller.`);
    }

    if (extension === 'svg') {
        if (svgCarriesScript(bytes.toString('utf8'))) {
            throw new Error(`"${source}": ${kind} "${path}" carries script (a <script> element, an on* handler, a javascript: reference or a <foreignObject>) — it must be a plain image`);
        }
    } else if (!matchesMagic(bytes, extension)) {
        throw new Error(`"${source}": ${kind} "${path}" is not actually a ${extension}`);
    }

    return { path, mimeType, content: contentBase64 };
}
