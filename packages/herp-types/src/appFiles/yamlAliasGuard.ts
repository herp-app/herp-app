/**
 * @file Guard against a yaml alias bomb.
 * Every yaml file of an app passes this check before it is parsed.
 * Internal to this folder, not part of the barrel.
 */

/**
 * Refuse a document whose anchor/alias density says "bomb" before the parser materialises it.
 *
 * js-yaml expands aliases eagerly, so a few kilobytes of nested anchors balloon to memory orders
 * of magnitude larger — inside the process doing the reading, which for an image is the core. The
 * byte cap upstream cannot catch that; a token count can, and no honest configuration comes
 * anywhere near this many anchors.
 */
const MAX_ALIAS_TOKENS = 100;

export function assertNoAliasBomb(content: string, source: string): void {
    const tokens = content.match(/[&*][A-Za-z0-9_-]/g)?.length ?? 0;
    if (tokens > MAX_ALIAS_TOKENS) {
        throw new Error(`"${source}" carries ${tokens} yaml anchor/alias tokens — refusing to parse what looks like an expansion bomb`);
    }
}
