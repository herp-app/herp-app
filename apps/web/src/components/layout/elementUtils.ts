import {
    slotElementVariantKey,
    type HerpId,
    type ILayoutSlotElement,
    type ILayoutSlotMapping,
    type LayoutSlotElementVariantKey,
} from 'herp-types';
import { getHid } from '../../utils/helper';

/**
 * @file Helpers to read and build layout slot elements (field, embedded layout,
 * text, display, view, …) and to reduce their references to bare hid strings.
 */

/** Coerce a `HerpId` (string or `{ _hid }`) to a bare hid string. Wraps
 *  `getHid` so call sites that already know the value is set don't have to
 *  re-handle the undefined branch. */
function refToHid(ref: HerpId | undefined): string | undefined {
    if (ref === undefined) return undefined;
    if (typeof ref === 'string') return ref;
    return getHid(ref);
}

/**
 * Block-shape access helpers for `ILayoutSlotMapping.element`. All ymls are
 * migrated, so `element` is always in Block shape and this is only a thin,
 * type-narrowed pass-through. It stays the single read entry point, so later
 * additions (extra coercion, telemetry, …) touch only one place.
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
    // Convention-based: a slot element has exactly one variant arm whose target
    // reference (if any) is named `*Reference` (fieldReference, displayReference,
    // viewReference, timelineReference, …). Looking it up by suffix means new
    // element variants need no edit here.
    const block = asSlotElementBlock(element) as Record<string, unknown>;
    for (const payload of Object.values(block)) {
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) continue;
        for (const [key, value] of Object.entries(payload as Record<string, unknown>)) {
            if (key.endsWith('Reference')) return refToHid(value as HerpId | undefined);
        }
    }
    return undefined;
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
    const block = asSlotElementBlock(element) as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    // Convention-based and variant-agnostic: copy each variant arm, collapsing
    // any `*Reference` field (the populated-to-depth-1 ones) to a bare hid
    // string. Non-reference payload (text.body, view.filterOverride,
    // display.contentId, wrapper, …) passes through untouched. New element
    // variants are handled automatically — no per-variant branch.
    for (const [variantKey, payload] of Object.entries(block)) {
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
            out[variantKey] = payload;
            continue;
        }
        const collapsed: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(payload as Record<string, unknown>)) {
            collapsed[key] = key.endsWith('Reference') ? refToHidStr(value as HerpId) : value;
        }
        out[variantKey] = collapsed;
    }
    return out as ILayoutSlotElement;
}

function refToHidStr(ref: HerpId): string {
    if (typeof ref === 'string') return ref;
    return getHid(ref);
}
