import type { IContainerRuntime, RemoteDigest } from '../runtime/ContainerRuntime.js';
import type { IImageReference } from '../runtime/image/imageReference.js';
import type { SystemLogVariant } from '../../systemLogMessages/SystemLogMessageError.js';
import { parseImageReference, sameRepository } from '../runtime/image/imageReference.js';
import { errorMessage } from '../../utils/errorMessage.js';

/**
 * @file Whether the discovery sweep pulls an image — and what an operator should hear about it.
 *
 * The rule: skip only when the registry itself said something a pull would run into as well, or
 * when nothing moved. Pull when the registry could not be asked. The daemon may reach what the api
 * cannot — a private CA only the daemon trusts, a proxy only it uses — so not knowing is never
 * worse than before: the sweep then does exactly what it always did.
 */

/** The registry answers worth an operator's attention — every one but a plain digest. */
export type PullNoteKey = Exclude<RemoteDigest['kind'], 'found'>;

/** What the sweep should tell the operator about one decision. */
export interface IPullNote {
    key: PullNoteKey;
    /** `registry` for a condition of the whole registry (unreachable, rate-limited), `image` for
     *  one image's own (gone, refused). */
    scope: 'registry' | 'image';
    variant: SystemLogVariant;
    message: string;
}

/** Whether to pull one image, the registry that was asked, and what to report. */
export interface IPullDecision {
    pull: boolean;
    /** Set whenever the registry was asked — so a quiet answer can end a registry-wide condition. */
    registry?: string;
    note?: IPullNote;
}

/**
 * Ask the image's registry whether its tag moved, and decide whether the sweep pulls it.
 *
 * Never rejects: whatever cannot be read or asked falls back to the pull the sweep always made.
 */
export async function decidePull(runtime: IContainerRuntime, image: string): Promise<IPullDecision> {
    let reference: IImageReference;
    try {
        reference = parseImageReference(image);
    } catch {
        // Not a reference this check reads — the daemon has the last word.
        return { pull: true };
    }

    // A digest never moves; only a missing copy is worth a pull, and the registry is not asked.
    if (reference.digest) {
        return { pull: (await localDigestsOf(runtime, image)).length === 0 };
    }

    const { registry } = reference;
    const remote = await runtime.remoteDigest(image).catch((error: unknown): RemoteDigest => ({
        kind: 'unknown',
        reason: errorMessage(error),
    }));

    switch (remote.kind) {
        case 'found': {
            const local = await localDigestsOf(runtime, image);
            if (local.some((entry) => holds(entry, reference, remote.digest))) {
                return { pull: false, registry };
            }
            // The tag moved, but a pull now would be refused anyway — and would count.
            if (remote.remaining === 0) {
                return { pull: false, registry, note: rateLimited(registry, image) };
            }
            return { pull: true, registry };
        }
        case 'notFound':
            return {
                pull: false,
                registry,
                note: {
                    key: 'notFound',
                    scope: 'image',
                    variant: 'warning',
                    message: `${registry} no longer has ${image} — nothing to pull; the installed version keeps running.`,
                },
            };
        case 'denied':
            return {
                pull: false,
                registry,
                note: {
                    key: 'denied',
                    scope: 'image',
                    variant: 'warning',
                    message: `${registry} refused to say what ${image} points at (HTTP ${remote.status}) — the repository is private or gone; the installed version keeps running.`,
                },
            };
        case 'rateLimited':
            return { pull: false, registry, note: rateLimited(registry, image) };
        case 'unknown':
            return couldNotAsk(registry, image, remote.reason);
        default: {
            // Every answer a runtime gives is handled above, and the compiler holds a new kind to
            // that — the api builds without the checks that would otherwise let it fall through
            // to `undefined` here. One that still slips past is not read: pull.
            const unhandled: never = remote;
            return couldNotAsk(registry, image, `an answer this check does not read: ${String((unhandled as { kind?: unknown }).kind)}`);
        }
    }
}

/** The registry could not be asked, or its answer not read — the sweep pulls. */
function couldNotAsk(registry: string, image: string, reason: string): IPullDecision {
    return {
        pull: true,
        registry,
        note: {
            key: 'unknown',
            scope: 'registry',
            variant: 'warning',
            message: `could not ask ${registry} whether ${image} moved (${reason}) — pulling instead.`,
        },
    };
}

/** No further pulls for this host right now — a condition of the whole registry, not of one image. */
function rateLimited(registry: string, image: string): IPullNote {
    return {
        key: 'rateLimited',
        scope: 'registry',
        variant: 'warning',
        message: `${registry} grants this host no further pulls right now — ${image} waits for the next check.`,
    };
}

/** The registry digests this host holds the image under — none, when the runtime cannot say. */
function localDigestsOf(runtime: IContainerRuntime, image: string): Promise<Array<string>> {
    return runtime.localDigests(image).catch((): Array<string> => []);
}

/**
 * Whether one `RepoDigests` entry is the registry's digest for this very repository.
 *
 * The entry comes in Docker's familiar form (`nginx@sha256:…`), so it is read by the same rules as
 * the reference. The same digest under another repository — a mirror, a re-tag — says nothing
 * about where this repository's tag points.
 */
function holds(entry: string, reference: IImageReference, digest: string): boolean {
    try {
        const held = parseImageReference(entry);
        return held.digest === digest && sameRepository(held, reference);
    } catch {
        return false;
    }
}
