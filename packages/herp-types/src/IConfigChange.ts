/**
 * @file What installing a delivered configuration object would do on this instance: the kind of
 * change, whether the object belongs to another unit (a dock), and which feature delivers it.
 */

/**
 * What an `ensure*` operation would do to the configuration it names.
 *
 * The core derives an app's operations from the config files it ships, and every one of them is
 * idempotent — running the lot is safe, and after the first install most of them do nothing at all.
 * Which is exactly why an operator reviewing an *update* needs this: without it the review lists
 * everything the package contains and says nothing about what would actually change, and a
 * two-file update is indistinguishable from a rewrite of the whole bundle.
 */
export type ConfigChangeKind =
    /** Nothing of this exists yet; the operation would create it. */
    | 'create'
    /** It exists and differs; the operation would write the difference. */
    | 'update'
    /** It exists and already says this. Running the operation is a no-op. */
    | 'unchanged'
    /** No detector for this kind of operation, so the answer is not known — never "nothing". */
    | 'unknown';

/**
 * One shipped configuration object and what installing it would do.
 *
 * A review answers `configurations` and `changes` side by side: `changes[i]` describes
 * `configurations[i]`, the document at the same position.
 */
export interface IConfigChange {
    /** The config object's hid, which is how the review matches it back to what was delivered. */
    hid: string;
    kind: ConfigChangeKind;
    /**
     * The object belongs to another unit: a foreign bundle, the own core, or another feature. The
     * document only adds entries to it (a field into an entity, placements into a form, columns
     * into a view). Its kind is never `create`: `update` means entries will be added, `unchanged`
     * that they are there.
     */
    dock?: boolean;
    /** The hid of the feature that delivers the document. Absent when the core delivers it. */
    feature?: string;
}
