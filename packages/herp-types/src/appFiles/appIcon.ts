import type { IAppIcon } from "../IApp.js";
import type { IAppManifest } from "../IAppManifest.js";
import { matchesMagic, svgCarriesScript } from "./imageChecks.js";

/**
 * @file The icon of an app.
 * Says where the icon file is looked for and checks a delivered icon:
 * svg or png, real bytes, a small size and no script.
 */

/** The files an app's icon is looked for in, next to the manifest, in this order. */
export const ICON_FILES = ['icon.svg', 'icon.png'] as const;

/** What an icon may weigh. It renders at avatar size and travels inside installation reads. */
export const MAX_ICON_BYTES = 256 * 1024;

const ICON_MIME_BY_EXTENSION: Record<string, string> = {
    svg: 'image/svg+xml',
    png: 'image/png',
};

/**
 * The icon paths to try, relative to the working directory: the declared one alone — declaring is
 * an intent, and an intent that cannot be met is a broken package — or the conventions.
 */
export function iconCandidatesOf(manifest: IAppManifest): Array<string> {
    return manifest.icon ? [manifest.icon] : [...ICON_FILES];
}

/**
 * Validate a delivered icon, whichever way its bytes were obtained.
 *
 * The renderer is the real gate — an icon only ever renders through `<img>`, where svg script does
 * not execute — so what this enforces is the author-facing contract: svg or png, honest bytes
 * (a png must actually be one), a sane size, and no script in the svg at all. An app carrying
 * script in its icon is a mistake or an attempt; either way it is said out loud, at the author's
 * own startup or at the operator's add.
 */
export function validateAppIcon(filename: string, contentBase64: string, source: string): IAppIcon {
    const extension = filename.split('.').pop()?.toLowerCase() ?? '';
    const mimeType = ICON_MIME_BY_EXTENSION[extension];
    if (!mimeType) {
        throw new Error(`"${source}": an icon is svg or png — "${filename}" is neither`);
    }

    const bytes = Buffer.from(contentBase64, 'base64');
    if (bytes.length === 0) {
        throw new Error(`"${source}": icon "${filename}" is empty`);
    }
    if (bytes.length > MAX_ICON_BYTES) {
        throw new Error(`"${source}": icon "${filename}" weighs ${bytes.length} bytes — the limit is ${MAX_ICON_BYTES}. An icon renders at avatar size; ship it accordingly.`);
    }

    if (extension === 'svg') {
        if (svgCarriesScript(bytes.toString('utf8'))) {
            throw new Error(`"${source}": icon "${filename}" carries script (a <script> element, an on* handler, a javascript: reference or a <foreignObject>) — an icon is a plain image`);
        }
    } else if (!matchesMagic(bytes, 'png')) {
        throw new Error(`"${source}": icon "${filename}" is not actually a png`);
    }

    return { filename, mimeType, content: contentBase64 };
}
