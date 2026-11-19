import type { IEntity, ILayoutSlotElement } from 'herp-types';
import { Text } from "herp-ui";
import { Box } from '@mui/material';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useElementPlacer } from './ElementPlacer';
import { placedElementKind, type PlacedField } from './placedField';
import { renderStandaloneSettings } from './standaloneElements';
import { useLayoutEntity } from './LayoutEntityContext';
import { DefaultFilterSetting } from '../DefaultFilterSetting';
import useConfiguration from '../../../../../utils/useConfiguration';
import { isHidOrTempId } from '../../../../../utils/helper';
import useBundleDirectory from '../../../../../utils/useBundleDirectory';
import { entityContentTypeOf } from '../../../../../utils/bundleDirectory';
import T from '../../../../../components/translation/Translation';
import u from "../../../../../ui/layout/utils.module.css";

/**
 * @file Right-sidebar settings of a non-field placement: the per-variant panel plus the shared
 * Visibility section. Its filter uses the host entity's content type with the bundle name.
 */

/**
 * Right-sidebar entry point for non-field placement settings. Dispatches by
 * variant kind to the per-variant settings panel, then appends a shared
 * "Visibility" section so any placement (badge / message / display / view / …)
 * can be gated by an inline condition. `field` and `embeddedLayout` are handled
 * by `FieldEdit` / (future) `EmbeddedEdit` upstream — they keep the
 * `selection.fieldHid` pathway and never land here.
 *
 * The variant panels update the placement's `element` block and the Visibility
 * section updates `condition` — both via `PLACED_UPDATE`, flowing into
 * `FormSync` / `DisplaySync` / `DashboardSync` and landing on the slot mapping
 * at save time. No separate save plumbing.
 */
export function PlacementSettings({ placementId, entityHid }: { placementId: string; entityHid?: string }) {
    const placer = useElementPlacer<PlacedField>();
    const placement = useMemo(
        () => placer.state.elements.find((e) => e.id === placementId),
        [placer.state.elements, placementId],
    );

    // Resolve the host entity → content-type so the Visibility filter builder
    // can load the matching filterable-fields schema. Entity-less hosts
    // (dashboards) carry a fixed content-type from the layout-entity context
    // (`Content__system__users`) so user/role/time conditions still work.
    const { contentType: fixedContentType } = useLayoutEntity();
    const { data: entity } = useConfiguration<IEntity>(
        !fixedContentType && entityHid && isHidOrTempId(entityHid) ? `/entities/${entityHid}` : undefined,
    );
    // The entity keeps its bundle as a hid. The type needs the bundle name, so there is no
    // type while the bundle list loads or when the list does not know the bundle.
    const { strictNameOf } = useBundleDirectory();
    const contentType = useMemo<string | undefined>(
        () => fixedContentType || entityContentTypeOf(entity, strictNameOf),
        [fixedContentType, entity, strictNameOf],
    );

    // Defer the element dispatch by one animation frame so the settings-form's
    // own re-render (e.g. the Lexical pill editor) commits before the canvas
    // re-renders — otherwise both subtrees mutate document.body portals in the
    // same React commit batch and the cleanup race surfaces as
    // `Node.removeChild: not a child`. `pendingRef` collapses rapid typing into
    // a single dispatch per frame.
    const pendingRef = useRef<{ raf: number; next: ILayoutSlotElement } | null>(null);
    useEffect(() => () => {
        if (pendingRef.current) cancelAnimationFrame(pendingRef.current.raf);
    }, []);
    const updateElement = useCallback((next: ILayoutSlotElement) => {
        if (pendingRef.current) cancelAnimationFrame(pendingRef.current.raf);
        const raf = requestAnimationFrame(() => {
            pendingRef.current = null;
            placer.dispatch({
                type: 'PLACED_UPDATE',
                id: placementId,
                data: { element: next } as Partial<PlacedField>,
            });
        });
        pendingRef.current = { raf, next };
    }, [placer, placementId]);

    // Persist the inline visibility condition. Empty filter → drop `condition`
    // (always visible). Preserve an existing `source` (the builder only edits
    // the filter).
    const updateCondition = useCallback((filterJson: string) => {
        const current = placer.state.elements.find((e) => e.id === placementId)?.condition;
        placer.dispatch({
            type: 'PLACED_UPDATE',
            id: placementId,
            data: {
                condition: filterJson
                    ? { filter: filterJson, ...(current?.source ? { source: current.source } : {}) }
                    : undefined,
            } as Partial<PlacedField>,
        });
    }, [placer, placementId]);

    if (!placement) {
        return (
            <Box sx={{ p: 2, color: 'text.secondary', fontSize: 13 }}>
                <Text variant="body2">Placement not found.</Text>
            </Box>
        );
    }

    const settings = renderStandaloneSettings(placement.element, updateElement);
    const kind = placedElementKind(placement);

    // Key the whole panel by placementId so switching between two same-kind
    // placements remounts the schema-initial-only <Form>s (variant settings AND
    // the Visibility filter) and they re-seed from the newly selected element.
    return (
        <Box key={placementId} sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            {settings ?? (
                <Box sx={{ p: 2, color: 'text.secondary', fontSize: 13 }}>
                    <Text variant="body2">
                        Placement has no editable settings for kind <code>{kind ?? '(empty)'}</code>.
                    </Text>
                </Box>
            )}

            {contentType && (
                <Box sx={{ borderTop: 1, borderColor: 'divider', pt: 1, mt: 1 }}>
                    <Text className={u.px1} variant="subtitle2"><T>Visibility</T></Text>
                    <Text className={`${u.px1} ${u.pb05} ${u.block}`} variant="caption" color="muted">
                        <T>Show this element only when the condition matches. Leave empty to always show.</T>
                    </Text>
                    <DefaultFilterSetting
                        contentType={contentType}
                        value={placement.condition?.filter ?? ''}
                        onChange={updateCondition}
                        contextFields
                    />
                </Box>
            )}
        </Box>
    );
}
