import type { HerpId, ILayoutSlotElement, LayoutSlotElementVariantKey } from 'herp-types';
import { slotElementVariantKey } from 'herp-types';
import type { IPlacedElement } from './ElementPlacer';
import { getHid } from '../../../../../utils/helper';

/**
 * Designer-side placement record. Mirrors `ILayoutSlotMapping` on the wire:
 * `element` carries the Block-shape variant, `widget` the per-placement
 * override. `fieldName` is a designer-only convenience (used by
 * `EntityFieldsSync` for cross-entity reuse of `field` variants); it isn't
 * persisted.
 *
 * Name kept as `PlacedField` even though the shape is now variant-agnostic
 * — renaming would churn ~100 import sites for no behavioural change. Treat
 * the name as historical; everything except `element.field.*` variants is
 * also a valid placement.
 */
export interface PlacedField extends IPlacedElement {
    /** Block-shape variant payload. Identical to `slot.element` on save. */
    element: ILayoutSlotElement;
    /** For `field` variants: the field's `name` at placement time. Used by
     *  `EntityFieldsSync` to key the field into `entity.fields` for
     *  cross-entity reuse (advanced-mode drag of a field that belongs to a
     *  different entity). Undefined for non-field variants. */
    fieldName?: string;
    /** Per-placement widget override (the surviving `slot.widget` mechanism
     *  after the `for` removal — see `notes/WIDGET_OVERRIDES_MIGRATION.md`).
     *  Only meaningful when `element.field` is set. */
    widget?: string;
}

export interface EmbeddedLayout {
    _hid: string;
    name: string;
    label: string;
    bundle: string;
}

/** Embedded-layout hid prefix from the backend (`LayoutEmbedded.<id>`). Used
 *  by palette consumers and a handful of legacy sites; the placer state itself
 *  no longer relies on it for variant dispatch. */
export const EMBEDDED_HID_PREFIX = 'LayoutEmbedded.';

export function isEmbeddedHid(hid: string | undefined): boolean {
    return !!hid && hid.startsWith(EMBEDDED_HID_PREFIX);
}

// ── Variant accessors ────────────────────────────────────────────────────
//
// Every read site for "which hid does this placement target" used to read
// `placement.fieldHid`. With the Block shape on the placement, the hid is
// now nested under one of `element.<variant>.<refKey>`. These helpers
// expose the same answers without leaking the variant-key layout to call
// sites that only care about identity.

/** Variant key of the placement's element (`'field'` / `'embeddedLayout'`
 *  / `'text'` / `'display'` / `'view'`), or `undefined` for an empty
 *  placement. */
export function placedElementKind(p: Pick<PlacedField, 'element'>): LayoutSlotElementVariantKey | undefined {
    return slotElementVariantKey(p.element);
}

/** Hid the placement targets for `field` variants; `undefined` otherwise.
 *  References that arrive as depth-1-populated `{ _hid, … }` objects from
 *  the API are coerced to bare hid strings. */
export function placedFieldHid(p: Pick<PlacedField, 'element'>): string | undefined {
    return refToHid(p.element.field?.fieldReference);
}

/** Hid the placement targets for `embeddedLayout` variants; `undefined`
 *  otherwise. */
export function placedEmbeddedHid(p: Pick<PlacedField, 'element'>): string | undefined {
    return refToHid(p.element.embeddedLayout?.embeddedReference);
}

/** Single reference-hid that identifies the placement target across the
 *  reference-carrying variants (`field` / `embeddedLayout` / `display` /
 *  `view`). `text` returns `undefined` — it has no reference. Used by
 *  selection / lookup code that doesn't care which variant a placement
 *  targets, only what identifies it. */
export function placedReferenceHid(p: Pick<PlacedField, 'element'>): string | undefined {
    return refToHid(p.element.field?.fieldReference)
        ?? refToHid(p.element.embeddedLayout?.embeddedReference)
        ?? refToHid(p.element.display?.displayReference)
        ?? refToHid(p.element.view?.viewReference);
}

function refToHid(ref: HerpId | undefined): string | undefined {
    if (ref === undefined) return undefined;
    if (typeof ref === 'string') return ref;
    return getHid(ref);
}

// ── Variant constructors ─────────────────────────────────────────────────
//
// Write-side mirror of the accessors. Call sites that used to do
// `{ id, fieldHid }` now do `{ id, ...fieldPlacement(hid) }`.

export function fieldPlacementElement(fieldHid: string): ILayoutSlotElement {
    return { field: { fieldReference: fieldHid } };
}

export function embeddedLayoutPlacementElement(embeddedHid: string): ILayoutSlotElement {
    return { embeddedLayout: { embeddedReference: embeddedHid } };
}

/**
 * Build an "empty" placement element of the given variant — used by the
 * standalone-layout-element palette drops (text / display / view) where
 * the user hasn't configured anything yet. The settings sidebar (Phase 4)
 * fills in the variant payload from there.
 *
 * `field` and `embeddedLayout` are intentionally excluded — those always
 * arrive with a target hid from the palette drag payload, so callers use
 * `fieldPlacementElement` / `embeddedLayoutPlacementElement` instead.
 */
export function emptyPlacementElement(
    kind: 'text' | 'display' | 'view',
): ILayoutSlotElement {
    switch (kind) {
        case 'text': return { text: { body: '' } };
        case 'display': return { display: { displayReference: '', contentId: '' } };
        case 'view': return { view: { viewReference: '' } };
    }
}

/**
 * Return a copy of `element` with whichever variant's `*Reference` field is
 * set rewritten to `newHid`. Used by the post-save tempHid → realHid
 * rotation in the designer editors so the placer state catches up with
 * the just-persisted resource ids without dropping the variant's other
 * config (`wrapper`, `contentId`, …). No-op when `element` has no
 * reference-carrying variant set.
 */
export function rotateRefInElement(element: ILayoutSlotElement, newHid: string): ILayoutSlotElement {
    if (element.field) {
        return { ...element, field: { ...element.field, fieldReference: newHid } };
    }
    if (element.embeddedLayout) {
        return { ...element, embeddedLayout: { ...element.embeddedLayout, embeddedReference: newHid } };
    }
    if (element.display) {
        return { ...element, display: { ...element.display, displayReference: newHid } };
    }
    if (element.view) {
        return { ...element, view: { ...element.view, viewReference: newHid } };
    }
    return element;
}
