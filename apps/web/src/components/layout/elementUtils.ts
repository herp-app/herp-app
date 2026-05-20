import {
    legacySlotElementToBlock,
    slotElementVariantKey,
    type HerpId,
    type ILayoutSlotElement,
    type ILayoutSlotMapping,
    type LayoutSlotElementVariantKey,
} from 'herp-types';
import { getHid } from '../../utils/helper';

/** Coerce a `HerpId` (string or `{ _hid }`) to a bare hid string. Wraps
 *  `getHid` so call sites that already know the value is set don't have to
 *  re-handle the undefined branch. */
function refToHid(ref: HerpId | undefined): string | undefined {
    if (ref === undefined) return undefined;
    if (typeof ref === 'string') return ref;
    return getHid(ref);
}

/**
 * Block-shape access helpers for `ILayoutSlotMapping.element`. Every read site
 * goes through here so the legacy hid-string / `{ _hid }` shapes stay confined
 * to a single normalization layer — the rest of the code only ever sees an
 * `ILayoutSlotElement` (one variant key set). When the yml migration ships,
 * the fallback inside `legacySlotElementToBlock` becomes a no-op and these
 * helpers stay unchanged.
 */
export function asSlotElementBlock(
    element: ILayoutSlotMapping['element'] | undefined,
): ILayoutSlotElement {
    if (!element) return {};
    return legacySlotElementToBlock(element);
}

/** Variant key of a slot element, or `undefined` for an empty / unrecognised
 *  shape. Reads through `asSlotElementBlock` so legacy values resolve too. */
export function getSlotElementKind(
    element: ILayoutSlotMapping['element'] | undefined,
): LayoutSlotElementVariantKey | undefined {
    return slotElementVariantKey(asSlotElementBlock(element));
}

/** Field hid for `field` variants, `undefined` otherwise. Most existing
 *  read sites (FieldChip, FormSync) only care about this one. */
export function getSlotFieldHid(
    element: ILayoutSlotMapping['element'] | undefined,
): string | undefined {
    return refToHid(asSlotElementBlock(element).field?.fieldReference);
}

/** Embedded-layout hid for `embeddedLayout` variants, `undefined` otherwise. */
export function getSlotEmbeddedHid(
    element: ILayoutSlotMapping['element'] | undefined,
): string | undefined {
    return refToHid(asSlotElementBlock(element).embeddedLayout?.embeddedReference);
}

/**
 * Pulls out the single reference-hid that identifies the placement target,
 * regardless of variant: `fieldReference` / `embeddedReference` /
 * `displayReference` / `viewReference`. Text variants have no reference and
 * return `undefined`. Used by code paths that only need "what hid identifies
 * this slot" (e.g. legacy save-path reference collection, slot-id dedupe).
 */
export function getSlotReferenceHid(
    element: ILayoutSlotMapping['element'] | undefined,
): string | undefined {
    const block = asSlotElementBlock(element);
    return refToHid(block.field?.fieldReference)
        ?? refToHid(block.embeddedLayout?.embeddedReference)
        ?? refToHid(block.display?.displayReference)
        ?? refToHid(block.view?.viewReference);
}

/** Build a `field`-variant block — the most common construction at write
 *  sites (palette drop of an ordinary field, FieldsLayer/EntityFields sync). */
export function fieldBlock(fieldHid: string): ILayoutSlotElement {
    return { field: { fieldReference: fieldHid } };
}

/** Build an `embeddedLayout`-variant block. */
export function embeddedLayoutBlock(embeddedHid: string): ILayoutSlotElement {
    return { embeddedLayout: { embeddedReference: embeddedHid } };
}
