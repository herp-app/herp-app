import type {
    FieldDesignMode, HerpId, ILayoutCondition, ILayoutSlotElement, ILayoutSlotMapping, LabelPlacement,
    LayoutSlotElementVariantKey,
} from 'herp-types';
import { slotElementVariantKey } from 'herp-types';
import type { IElementPlacerState, IPlacedElement } from './ElementPlacer';
import { getHid } from '../../../../../utils/helper';
import { getSlotElementKind, normalizeSlotElementRefs } from '../../../../../components/layout/elementUtils';
import { toFieldDesign, toLabelPlacement } from '../../../../../components/fields/fieldPresentation';

/**
 * @file The designer's placement record (`PlacedField`) and its variant accessors and
 * constructors, plus the one mapping between a placement's per-placement overrides and the slot
 * mapping on the wire: the seed reader (`placementOverridesFromSlot`), the writer
 * (`placementToSlotMapping`, unset overrides as null) and the loaded-slot normalizer
 * (`normalizeLoadedSlotMapping`) that mirrors the writer exactly, and the host-level builders
 * on top (`buildPlacementSlotMappings`, `normalizeLoadedHostLayouts`), so a freshly loaded host
 * produces no phantom update in FormSync / DisplaySync / DashboardSync.
 */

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
    /** Read widget of a form placement (`slot.displayWidget`): display hosts render
     *  `displayWidget ?? widget`, forms ignore it. Set through the form designer's
     *  "Read widget" chooser; the display designer keeps writing `widget`. */
    displayWidget?: string;
    /** Per-placement field-design (box) override. Identical to
     *  `slot.fieldDesign` on the wire; only meaningful for field placements. */
    fieldDesign?: FieldDesignMode;
    /** Per-placement label-placement proposal. Identical to `slot.labelPlacement`
     *  on the wire; a widget instance or type setting still wins. */
    labelPlacement?: LabelPlacement;
    /** Per-placement inline visibility condition. Identical to
     *  `slot.condition` on the wire (see notes/LAYOUT_CONDITIONS_PLAN.md). */
    condition?: ILayoutCondition;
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

// `emptyPlacementElement` moved to `standaloneElements.tsx` (the central
// standalone-element registry) — see `emptyStandaloneElement`.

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

// ── Per-placement overrides ↔ slot mapping ───────────────────────────────

/** The per-placement override keys a slot mapping carries next to `element`. */
export type PlacementOverrides = Pick<PlacedField, 'widget' | 'displayWidget' | 'fieldDesign' | 'labelPlacement' | 'condition'>;

/** Bare hid of a widget reference (hid string or depth-1-populated widget), or
 *  `undefined` when unset or empty. */
export function widgetRefHid(ref: unknown): string | undefined {
    if (typeof ref === 'string') return ref || undefined;
    if (ref && typeof ref === 'object' && '_hid' in ref) {
        return getHid(ref as Parameters<typeof getHid>[0]) || undefined;
    }
    return undefined;
}

/** A loaded or live slot mapping, loosely typed (the API populates references to depth 1). */
type LooseSlotMapping = Partial<Record<keyof ILayoutSlotMapping, unknown>>;

/** Seed side: the overrides of a saved slot mapping, only the keys that are set. */
export function placementOverridesFromSlot(slot: LooseSlotMapping): PlacementOverrides {
    const widget = widgetRefHid(slot.widget);
    const displayWidget = widgetRefHid(slot.displayWidget);
    const fieldDesign = toFieldDesign(slot.fieldDesign);
    const labelPlacement = toLabelPlacement(slot.labelPlacement);
    const condition = slot.condition ? slot.condition as ILayoutCondition : undefined;
    return {
        ...(widget ? { widget } : {}),
        ...(displayWidget ? { displayWidget } : {}),
        ...(fieldDesign ? { fieldDesign } : {}),
        ...(labelPlacement ? { labelPlacement } : {}),
        ...(condition ? { condition } : {}),
    };
}

/** Write side: one slot mapping per placement. Unset overrides go as null, never omitted
 *  (see ILayoutSlotMapping): the API keeps an omitted key's previous value per array index,
 *  so after a reorder a placement would inherit whatever sat there before. */
export function placementToSlotMapping(slotId: string, el: PlacedField): ILayoutSlotMapping {
    return {
        slotId,
        element: el.element,
        widget: el.widget ?? null,
        displayWidget: el.displayWidget ?? null,
        fieldDesign: el.fieldDesign ?? null,
        labelPlacement: el.labelPlacement ?? null,
        condition: el.condition ?? null,
    };
}

/** A loaded slot mapping in exactly the wire shape `placementToSlotMapping` produces for the
 *  placement seeded from it (`placementOverridesFromSlot`): element references collapsed to bare
 *  hids, every override present, unset ones as null. */
export function normalizeLoadedSlotMapping(slot: unknown): ILayoutSlotMapping {
    const s = (slot ?? {}) as LooseSlotMapping;
    const overrides = placementOverridesFromSlot(s);
    return placementToSlotMapping(
        typeof s.slotId === 'string' ? s.slotId : '',
        { id: '', element: normalizeSlotElementRefs(s.element as ILayoutSlotElement | undefined), ...overrides },
    );
}

/** A host's `layouts[]` entry in wire shape: layout hid, slot mappings, visibility groups when set. */
export interface ILayoutConfigurationWire {
    layout: string;
    slots: ILayoutSlotMapping[];
    visibilityGroups?: unknown;
}

/** Coerce a loaded host's `layouts` (populated by the backend to depth 1 —
 *  `layout` is an embedded ILayout object, `slots[].element` / `.widget` /
 *  `.displayWidget` may also be populated) into the same Block-shape wire form
 *  `buildPlacementSlotMappings` produces. Every slot carries every override key,
 *  unset ones as null, exactly like the writer — without this normalization
 *  `isEqual` returns false on initial load and the sync emits a phantom update
 *  before the user has done anything. */
export function normalizeLoadedHostLayouts(host: { layouts?: unknown }): ILayoutConfigurationWire[] {
    const layouts = Array.isArray(host.layouts) ? host.layouts as unknown[] : [];
    return layouts.map((entry) => {
        const e = entry as { layout?: unknown; slots?: unknown[]; visibilityGroups?: unknown };
        return {
            layout: typeof e.layout === 'string'
                ? e.layout
                : (e.layout ? getHid(e.layout as Parameters<typeof getHid>[0]) : ''),
            // Structural visibility groups round-trip as-is (filters are JSON
            // strings; members are plain id strings).
            ...(Array.isArray(e.visibilityGroups) && e.visibilityGroups.length
                ? { visibilityGroups: e.visibilityGroups }
                : {}),
            // Element references collapse to bare hids, widget references too;
            // overrides mirror `placementToSlotMapping`. Slots without a
            // recognised element are skipped, as the designers' seeds skip them.
            slots: (e.slots ?? [])
                .map(normalizeLoadedSlotMapping)
                .filter((slot) => getSlotElementKind(slot.element) !== undefined),
        };
    });
}

/** The placer's slot assignments as wire slot mappings, in slot / placement order. */
export function buildPlacementSlotMappings(state: Pick<IElementPlacerState<PlacedField>, 'slotAssignments' | 'elements'>): ILayoutSlotMapping[] {
    const out: ILayoutSlotMapping[] = [];
    for (const [slotId, ids] of Object.entries(state.slotAssignments)) {
        for (const id of ids) {
            const el = state.elements.find((e) => e.id === id);
            if (!el) continue;
            // Placement carries the Block-shape element directly — same shape
            // as `slot.element` on the wire. Unset overrides go as null.
            out.push(placementToSlotMapping(slotId, el));
        }
    }
    return out;
}
