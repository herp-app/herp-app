import { FEATURE_KEY, FEATURE_TYPE, isHid } from 'herp-types';

/**
 * @file The hids a delivered document points at. Every hid-shaped value at any depth counts: a
 * field map, a placement, a menu parent, a widget configuration, the config of a workflow node.
 * A value under a `_hid` key is the document's own (a nested block, the action block of a menu, the
 * stable id of a placement) and never counts, and neither does a value naming one of those own ids
 * (a placed card named as `parent`, a visibility group member). A caller can skip top-level keys: the validation of a
 * delivery skips `requires` of a bundle yml and a feature yml (requiresKeyOf), and the strict
 * reference check skips the keys that place a document (PLACING_KEYS). Pure.
 */

/**
 * The top-level keys that place a document instead of pointing somewhere: its own bundle, the
 * feature whose unit it belongs to, and what its unit needs (`requires` of a bundle yml or a
 * feature yml). The strict reference check skips them.
 */
export const PLACING_KEYS: ReadonlyArray<string> = ['bundle', FEATURE_KEY, 'requires'];

/**
 * The top-level key in which a document names what its unit needs: `requires` of a bundle yml (its
 * core) or of a feature yml. Those hids are requirements, not references. Any other document has none.
 */
export function requiresKeyOf(document: Readonly<Record<string, unknown>>): ReadonlyArray<string> {
    return document.type === 'bundle' || document.type === FEATURE_TYPE ? ['requires'] : [];
}

/** Adds every hid-shaped value below `value` to `into`, leaving out what lies under a `_hid` key. */
function collect(value: unknown, into: Set<string>): void {
    if (typeof value === 'string') {
        // `Type.<24 hex>`: a hid, whatever the type in front of the dot looks like.
        if (isHid(value)) {
            into.add(value);
        }
        return;
    }
    if (Array.isArray(value)) {
        for (const entry of value) {
            collect(entry, into);
        }
        return;
    }
    if (value && typeof value === 'object') {
        for (const [key, entry] of Object.entries(value)) {
            if (key !== '_hid') {
                collect(entry, into);
            }
        }
    }
}

/** Adds every hid under a nested `_hid` key below `value` to `into`: the ids the document holds itself. */
function collectOwn(value: unknown, into: Set<string>): void {
    if (Array.isArray(value)) {
        for (const entry of value) {
            collectOwn(entry, into);
        }
        return;
    }
    if (value && typeof value === 'object') {
        for (const [key, entry] of Object.entries(value)) {
            if (key === '_hid' && typeof entry === 'string' && isHid(entry)) {
                into.add(entry);
            } else {
                collectOwn(entry, into);
            }
        }
    }
}

/**
 * Every hid a document points at, each once, in the order the document holds them. A hid the
 * document holds itself under a nested `_hid` key is no reference, wherever it is named.
 *
 * @param skipTopLevel top-level keys whose values are left out; the same keys deeper down count
 */
export function hidReferencesOf(document: Readonly<Record<string, unknown>>, skipTopLevel: ReadonlyArray<string> = []): Set<string> {
    const references = new Set<string>();
    const own = new Set<string>();
    for (const [key, value] of Object.entries(document)) {
        if (key !== '_hid') {
            collectOwn(value, own);
        }
        if (key !== '_hid' && !skipTopLevel.includes(key)) {
            collect(value, references);
        }
    }
    for (const hid of own) {
        references.delete(hid);
    }
    return references;
}
