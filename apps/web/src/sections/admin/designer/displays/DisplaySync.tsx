import type { IDisplay, ILayoutSlotElement, ILayoutSlotMapping, IValues } from 'herp-types';
import { useEffect, useMemo } from 'react';
import { isEqual } from 'lodash';
import { useChange, useDesignerSave } from '../_shared/save/DesignerSave';
import { useElementPlacer } from '../_shared/layout/ElementPlacer';
import type { PlacedField } from '../_shared/layout/placedField';
import { getHid } from '../../../../utils/helper';
import { asSlotElementBlock } from '../../../../components/layout/elementUtils';

/** Mirror of FormSync's loaded-form normalizer: collapse depth-1-populated
 *  slot.element values into the wire Block shape (`*Reference` carries a
 *  bare hid string). Without this `isEqual` fails on initial load and emits
 *  a phantom `display:update`. */
function normalizeLoadedDisplayLayouts(display: IDisplay): IValues['layouts'] {
    const layouts = (display as IDisplay & { layouts?: unknown[] }).layouts ?? [];
    return layouts.map((entry) => {
        const e = entry as { layout?: unknown; slots?: unknown[] };
        return {
            layout: typeof e.layout === 'string'
                ? e.layout
                : (e.layout ? getHid(e.layout as Parameters<typeof getHid>[0]) : ''),
            slots: (e.slots ?? []).map((slot) => {
                const s = slot as { slotId?: string; element?: unknown; widget?: unknown };
                const element = normalizeElement(s.element);
                const widget = s.widget
                    ? (typeof s.widget === 'string'
                        ? s.widget
                        : getHid(s.widget as Parameters<typeof getHid>[0]))
                    : undefined;
                return {
                    slotId: s.slotId ?? '',
                    element,
                    ...(widget ? { widget } : {}),
                };
            }),
        };
    }) as IValues['layouts'];
}

/** Mirror of FormSync's element normalizer. The API populates each variant's
 *  `*Reference` to depth 1 (embedded `{_hid, …}` object); collapse those back
 *  to a bare hid string so the wire-shape compare against the in-memory
 *  snapshot succeeds. */
function normalizeElement(raw: unknown): ILayoutSlotElement {
    const block = asSlotElementBlock(raw as ILayoutSlotMapping['element']);
    const out: ILayoutSlotElement = {};
    if (block.field) {
        const ref = block.field.fieldReference as unknown;
        out.field = {
            ...block.field,
            fieldReference: typeof ref === 'string'
                ? ref
                : getHid(ref as Parameters<typeof getHid>[0]),
        };
    }
    if (block.embeddedLayout) {
        const ref = block.embeddedLayout.embeddedReference as unknown;
        out.embeddedLayout = {
            ...block.embeddedLayout,
            embeddedReference: typeof ref === 'string'
                ? ref
                : getHid(ref as Parameters<typeof getHid>[0]),
        };
    }
    if (block.text) out.text = block.text;
    if (block.display) {
        const ref = block.display.displayReference as unknown;
        out.display = {
            ...block.display,
            displayReference: typeof ref === 'string'
                ? ref
                : getHid(ref as Parameters<typeof getHid>[0]),
        };
    }
    if (block.view) {
        const ref = block.view.viewReference as unknown;
        out.view = {
            ...block.view,
            viewReference: typeof ref === 'string'
                ? ref
                : getHid(ref as Parameters<typeof getHid>[0]),
        };
    }
    return out;
}

/**
 * Side-effect-only sync that watches the active layout choice and the
 * ElementPlacer's slot assignments, builds the display's `layouts` snapshot,
 * and pushes a single `display:update` ChangeOp into DesignerSave.
 *
 * Mirrors `FormSync`. Wire format:
 *   - `entity`           → hid string
 *   - `layouts[].layout` → hid string of the chosen layout
 *   - `layouts[].slots[].element` → Block shape (one variant key set)
 * TempHids on the variant's `*Reference` and on widget hids are rewritten
 * by `references.ts` at save time. See notes/STANDALONE_LAYOUT_ELEMENTS.md.
 */
export function DisplaySync({
    display, displayHid, entityHid, chosenLayoutHid,
}: {
    display: IDisplay;
    displayHid: string;
    entityHid: string;
    chosenLayoutHid?: string;
}) {
    const { pushChange } = useDesignerSave();
    const placer = useElementPlacer<PlacedField>();
    const displayChange = useChange('display', displayHid);

    const slots = useMemo<ILayoutSlotMapping[]>(() => {
        const out: ILayoutSlotMapping[] = [];
        for (const [slotId, ids] of Object.entries(placer.state.slotAssignments)) {
            for (const id of ids) {
                const el = placer.state.elements.find((e) => e.id === id);
                if (!el) continue;
                const element: ILayoutSlotElement = el.fieldHid.startsWith('LayoutEmbedded.')
                    ? { embeddedLayout: { embeddedReference: el.fieldHid } }
                    : { field: { fieldReference: el.fieldHid } };
                out.push({
                    slotId,
                    element,
                    ...(el.widget ? { widget: el.widget } : {}),
                });
            }
        }
        return out;
    }, [placer.state.slotAssignments, placer.state.elements]);

    const expectedDisplayData = useMemo<IValues>(() => {
        return {
            ...display,
            entity: entityHid,
            layouts: chosenLayoutHid
                ? [{ layout: chosenLayoutHid, slots }]
                : [],
        } as unknown as IValues;
    }, [display, entityHid, chosenLayoutHid, slots]);

    useEffect(() => {
        const current: IValues = displayChange?.kind === 'update'
            ? (displayChange.data as IValues)
            : ({
                ...display,
                entity: entityHid,
                layouts: chosenLayoutHid
                    ? [{ layout: chosenLayoutHid, slots }]
                    : [],
            } as unknown as IValues);
        if (isEqual(current, expectedDisplayData)) {
            if (!displayChange) {
                // Compare wire shapes on both sides — like FormSync, the
                // backend populates `display.layouts` to depth 1 so the raw
                // value carries embedded objects where we emit hid strings.
                const initialDisplayData = {
                    ...display,
                    entity: entityHid,
                    layouts: normalizeLoadedDisplayLayouts(display),
                } as unknown as IValues;
                if (isEqual(initialDisplayData, expectedDisplayData)) return;
            } else {
                return;
            }
        }
        pushChange({
            type: 'display',
            op: { kind: 'update', hid: displayHid, data: expectedDisplayData },
        });
    }, [expectedDisplayData, displayChange, display, displayHid, entityHid, chosenLayoutHid, slots, pushChange]);

    return null;
}
