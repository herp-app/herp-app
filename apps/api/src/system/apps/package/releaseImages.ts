import type { IAppReleaseImage } from 'herp-types';
import { releaseImageRefsOf } from 'herp-types/app';

/**
 * @file Which of a package's release-note images travel with a review.
 *
 * An app ships the images of its whole history; a review is about one step of it. Narrowing here
 * keeps a years-old changelog's screenshots out of every payload the operator is sent.
 */

/** Of everything the package delivers, the images the notes being shown actually reference. */
export function releaseImagesFor(releaseNotes: Array<{ body: string }>, delivered: Array<IAppReleaseImage> | undefined): Array<IAppReleaseImage> {
    const wanted = new Set(releaseNotes.flatMap((release) => releaseImageRefsOf(release.body)));
    return (delivered ?? []).filter((image) => wanted.has(image.path));
}
