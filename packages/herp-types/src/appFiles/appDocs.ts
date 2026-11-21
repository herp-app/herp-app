import type { IAppManifest } from "../IAppManifest.js";
import type { AppDocImageScope, IAppDocPage } from "../IAppDocs.js";
import type { IAppFile } from "./appFile.js";
import { MANIFEST_FILE } from "./appFile.js";
import { releaseImageRefsOf } from "./releaseImages.js";
import { splitFrontmatter } from "./frontmatter.js";
import { relativeDirOf, resolveRelativeRef } from "../utils/relativeRef.js";

/**
 * @file The readme and the documentation of an app package, shared by the SDK and the core. Both
 * read the files in their own way (the SDK from its working directory, the core out of the image of
 * the running container). What the files mean is decided here, so the two never disagree.
 *
 * The docs folder is read only when someone looks at it, never at install. Its entry page is
 * `index.md`. Without it there is no documentation, and no error either. A declared `paths.docs` or
 * `readme` that is missing is a broken package, like a declared icon. So is a declared readme
 * outside the app folder.
 */

/** The folder the documentation is looked for in when the manifest names none. */
export const DEFAULT_DOCS_PATH = 'docs';

/** The entry page of the documentation. Without it the docs folder is not read at all. */
export const DOCS_INDEX_FILE = 'index.md';

/** The files a readme is looked for in, next to the manifest, in this order. */
export const README_FILES = ['README.md', 'Readme.md', 'readme.md'] as const;

/** What one documentation image may weigh. Bigger than a release-note image, a docs page shows more. */
export const MAX_DOC_IMAGE_BYTES = 1024 * 1024;

/** How many images the readme and the docs pages may reference together. */
export const MAX_DOC_IMAGES = 50;

/** The folder of the documentation, relative to the working directory. */
export function docsPathOf(manifest: IAppManifest): string {
    return manifest.paths?.docs || DEFAULT_DOCS_PATH;
}

/** The readme paths to try: the declared one alone, or the conventions. */
export function readmeCandidatesOf(manifest: IAppManifest): Array<string> {
    return manifest.readme ? [manifest.readme] : [...README_FILES];
}

/** The scoped path of an image, as `IAppDocs.images` carries it. */
export function scopedImagePath(scope: AppDocImageScope, path: string): string {
    return `${scope}/${path}`;
}

/** What the readme and the docs folder of a package hold, before anything is fetched for them. */
export interface IAppDocsFiles {
    /** The readme, named by its normalised path relative to the working directory. */
    readme?: IAppFile;
    /** The markdown pages of the docs folder, `index.md` first. Absent without `index.md`. */
    pages?: Array<IAppFile>;
    /** The images the readme and the pages reference: `readme/<path>` and `docs/<path>`. */
    imageRefs: Array<string>;
}

/**
 * Make sense of the readme and the docs folder of a package.
 *
 * `readme` is the first readme candidate that exists, named by the candidate. `docs` is every file
 * of the docs folder, named relative to it, or undefined when the folder does not exist. Throws
 * only for a declared readme or docs folder that is missing, and for a declared readme outside the
 * app folder.
 */
export function appDocsFromFiles(
    manifest: Pick<IAppManifest, 'readme' | 'paths'>,
    files: { readme?: IAppFile; docs?: Array<IAppFile> },
): IAppDocsFiles {
    if (manifest.readme && resolveRelativeRef('', manifest.readme) === undefined) {
        throw new Error(`"${MANIFEST_FILE}" declares readme as "${manifest.readme}". The readme must be a relative path inside the app folder.`);
    }
    if (!files.readme && manifest.readme) {
        throw new Error(`"${MANIFEST_FILE}" declares readme as "${manifest.readme}", but that file does not exist`);
    }
    if (!files.docs && manifest.paths?.docs) {
        throw new Error(`"${MANIFEST_FILE}" declares paths.docs as "${manifest.paths.docs}", but that directory does not exist`);
    }

    const refs = new Set<string>();

    let readme: IAppFile | undefined;
    if (files.readme) {
        const name = resolveRelativeRef('', files.readme.name) ?? files.readme.name.split('/').pop() ?? files.readme.name;
        readme = { name, content: files.readme.content };
        for (const ref of releaseImageRefsOf(readme.content, relativeDirOf(name))) {
            refs.add(scopedImagePath('readme', ref));
        }
    }

    let pages: Array<IAppFile> | undefined;
    if (files.docs?.some((file) => file.name === DOCS_INDEX_FILE)) {
        pages = files.docs
            .filter((file) => file.name.endsWith('.md') && file.encoding !== 'base64')
            .sort((a, b) => a.name === DOCS_INDEX_FILE ? -1 : b.name === DOCS_INDEX_FILE ? 1 : a.name.localeCompare(b.name));
        for (const page of pages) {
            for (const ref of releaseImageRefsOf(page.content, relativeDirOf(page.name))) {
                refs.add(scopedImagePath('docs', ref));
            }
        }
    }

    return { readme, pages, imageRefs: [...refs] };
}

/**
 * Read one markdown page: the frontmatter `title`, else the first `#` heading, and the body below
 * the frontmatter. Never throws, like a release note.
 */
export function parseAppDocPage(file: { name: string; content: string }, onWarning?: (message: string) => void): IAppDocPage {
    const { attributes, body } = splitFrontmatter(file.content, onWarning);
    const title = attributes.title !== undefined ? String(attributes.title) : firstHeadingOf(body);
    return { name: file.name, ...(title ? { title } : {}), body };
}

/** A heading longer than this is cut. No one writes a title that long by hand. */
const MAX_HEADING_LENGTH = 500;

/**
 * The text of the first `# ` heading outside of code fences, or undefined.
 *
 * A plain line scan instead of a regex, like releaseImageRefsOf. The core runs this on text from
 * packages nobody has agreed to yet, and a regex with a lazy group backtracks badly on a long line
 * of spaces or `#` characters.
 */
function firstHeadingOf(body: string): string | undefined {
    let fence: string | undefined;
    for (const rawLine of body.split('\n')) {
        const line = rawLine.slice(0, MAX_HEADING_LENGTH + 2);
        const fenceMark = line.trimStart().slice(0, 3);
        if (fenceMark === '```' || fenceMark === '~~~') {
            // A fence ends at the same kind of mark it started with.
            fence = fence === undefined ? fenceMark : fence === fenceMark ? undefined : fence;
            continue;
        }
        if (fence !== undefined || line[0] !== '#' || (line[1] !== ' ' && line[1] !== '\t')) {
            continue;
        }
        const text = stripClosingHashes(line.slice(2).trim());
        if (text) {
            return text;
        }
    }
    return undefined;
}

/** Remove the optional closing `#` characters of a heading, and the spaces before them. */
function stripClosingHashes(text: string): string {
    let end = text.length;
    while (end > 0 && text[end - 1] === '#') {
        end -= 1;
    }
    // Closing hashes only count when a space comes before them, like in `# C#` they do not.
    if (end < text.length && end > 0 && text[end - 1] !== ' ' && text[end - 1] !== '\t') {
        return text;
    }
    return text.slice(0, end).trim();
}
