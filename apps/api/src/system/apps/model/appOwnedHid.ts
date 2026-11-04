import { createHash } from 'node:crypto';
import { toHid } from 'herp-types';

/**
 * @file The hid of a document an app owns one of per installation: its AppInstance — and, with
 * the app-settings feature, its AppSettings — is named by a hid derived from the app's hid instead of
 * a random one. Derived, so it is the same in every installation, needs no migration and can be
 * recomputed by any core that dropped it from the yml; a stored hid is never trusted over it.
 */

/** The document types an app owns exactly one of. */
export type AppOwnedType = 'AppSettings' | 'AppInstance';

/**
 * `<type>.` and the first 24 hex characters of `sha256("herp:" + type + "\0" + appHid)`. The digest
 * scheme of a setting field's hid (`settingsFieldHid`: `<appHid>\0<path>`, its input starting with
 * the app hid's `App.`), separated from it by the `herp:` domain, so the hex part of an owned
 * document's hid never equals a setting field's.
 */
export function appOwnedHid(type: AppOwnedType, appHid: string): string {
    return toHid(type, createHash('sha256').update(`herp:${type}\u0000${appHid}`).digest('hex').slice(0, 24));
}
