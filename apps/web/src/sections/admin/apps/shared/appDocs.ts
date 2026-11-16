import type { AppDocImageScope, IAppReleaseImage } from "herp-types";
import { relativeDirOf, resolveRelativeRef } from "herp-types/utils";

/**
 * @file Helpers of the readme and the docs on the page of one app. The core sends the images of
 * all parts in one list with scoped paths (`readme/…`, `docs/…`, `release/…`). `docImagesOf` and
 * `docImageMap` pick the images of one part. `docPageLinkResolver` turns a link on a docs page into
 * the page it points at, by the same rule the core uses for images (relative to the page, never out
 * of the folder).
 */

/** The images of one part, with their path inside that part. */
export function docImagesOf(images: Array<IAppReleaseImage> | undefined, scope: AppDocImageScope): Array<IAppReleaseImage> {
    const prefix = `${scope}/`;
    return (images ?? [])
        .filter((image) => image.path.startsWith(prefix))
        .map((image) => ({ ...image, path: image.path.slice(prefix.length) }));
}

/** The images of one part by their path inside that part, as data URIs. */
export function docImageMap(images: Array<IAppReleaseImage> | undefined, scope: AppDocImageScope): Map<string, string> {
    return new Map(docImagesOf(images, scope).map((image) => [image.path, `data:${image.mimeType};base64,${image.content}`]));
}

/**
 * The link resolver of one docs page: a relative link to another `.md` page of the app gives that
 * page's name, everything else gives undefined. An anchor after the page name is dropped, the
 * page opens at its top.
 */
export function docPageLinkResolver(pageNames: Array<string>, fromPage: string): (href: string) => string | undefined {
    const fromDir = relativeDirOf(fromPage);
    return (href: string) => {
        const path = href.split("#")[0];
        if (!path.toLowerCase().endsWith(".md")) {
            return undefined;
        }
        const page = resolveRelativeRef(fromDir, path);
        return page && pageNames.includes(page) ? page : undefined;
    };
}
