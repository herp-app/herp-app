import {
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
 * Block-shape access helpers for `ILayoutSlotMapping.element`. After the
 * cut-over (notes/STANDALONE_LAYOUT_ELEMENTS.md § Migration plan) `element`
 * is always already in Block shape, so this is now a thin type-narrowed
 * pass-through. Kept as a single read entry-point so future enrichments
 * (extra defensive coercion, telemetry, …) only need one touch point.
 */
export function asSlotElementBlock(
    element: ILayoutSlotMapping['element'] | undefined,
): ILayoutSlotElement {
    return element ?? {};
}

/** Variant key of a slot element, or `undefined` for an empty shape. */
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
 * this slot" (e.g. slot-id dedupe, form-schema computation from layout).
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

/**
 * Coerce a loaded slot.element into the wire/placer shape: every variant's
 * `*Reference` becomes a bare hid string. The API populates references to
 * depth 1, so a freshly-loaded element can carry `{ fieldReference: { _hid,
 * label, … } }` — we strip the populate layer here so FormSync deep-equals,
 * initial-seeding, and the renderer all see the same bare-string shape.
 *
 * `text` has no reference; its payload passes through unchanged.
 */
export function normalizeSlotElementRefs(element: ILayoutSlotElement | undefined): ILayoutSlotElement {
    const block = asSlotElementBlock(element);
    const out: ILayoutSlotElement = {};
    if (block.field) {
        out.field = { ...block.field, fieldReference: refToHidStr(block.field.fieldReference) };
    }
    if (block.embeddedLayout) {
        out.embeddedLayout = {
            ...block.embeddedLayout,
            embeddedReference: refToHidStr(block.embeddedLayout.embeddedReference),
        };
    }
    if (block.text) out.text = block.text;
    if (block.display) {
        out.display = {
            ...block.display,
            displayReference: refToHidStr(block.display.displayReference),
        };
    }
    if (block.view) {
        out.view = {
            ...block.view,
            viewReference: refToHidStr(block.view.viewReference),
        };
    }
    return out;
}

function refToHidStr(ref: HerpId): string {
    if (typeof ref === 'string') return ref;
    return getHid(ref);
}
