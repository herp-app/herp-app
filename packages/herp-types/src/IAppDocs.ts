import type { IAppReleaseImage } from "./IApp.js";
import type { IParsedAppRelease } from "./IAppRelease.js";

/**
 * @file The readme and the documentation of an app. `IAppDocs` is what the core answers on
 * `GET /api/apps/:id/docs` for the page of one app. `IAppDocsDelivery` is what an app built on the
 * SDK answers the core on `GET /install/docs`, the raw files, which the core then reads.
 *
 * Images travel as bytes with the text and never as an external URL. Their path is scoped by the
 * part they belong to: `readme/<path in the working directory>`, `docs/<path in the docs folder>`
 * and `release/<path in the releases folder>`.
 */

/** One markdown page: its name relative to its root, its title and the markdown below the frontmatter. */
export interface IAppDocPage {
    /** Relative to the docs folder for a page, relative to the working directory for the readme. */
    name: string;
    /** The frontmatter `title`, or the first `#` heading. */
    title?: string;
    body: string;
}

/** The scopes an image path of {@link IAppDocs} starts with. */
export type AppDocImageScope = "readme" | "docs" | "release";

/** The readme, the documentation and the notes of the installed version of one app. */
export interface IAppDocs {
    readme?: IAppDocPage;
    /** Only when the app ships a docs folder with an `index.md`. The first page is `index.md`. */
    documentation?: { pages: Array<IAppDocPage> };
    /** The release note of the version that runs, when the app ships one. */
    release?: IParsedAppRelease;
    /** The images the parts above reference, with scoped paths (see the file comment). */
    images: Array<IAppReleaseImage>;
}

/** What the SDK answers on `GET /install/docs`. Raw files, the core reads them. */
export interface IAppDocsDelivery {
    /** The readme, named by its path relative to the working directory. */
    readme?: { name: string; content: string };
    /** The markdown pages of the docs folder, named relative to it. Absent without `index.md`. */
    pages?: Array<{ name: string; content: string }>;
    /** The images the readme and the pages reference, with `readme/` or `docs/` scoped paths. */
    images?: Array<IAppReleaseImage>;
}
