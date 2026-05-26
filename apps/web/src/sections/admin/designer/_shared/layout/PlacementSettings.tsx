import type { ILayoutSlotElement } from 'herp-types';
import { Box, Typography } from '@mui/material';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useElementPlacer } from './ElementPlacer';
import { placedElementKind, type PlacedField } from './placedField';
import { TextElementSettings } from './TextElementSettings';
import { ViewElementSettings } from './ViewElementSettings';
import { DisplayElementSettings } from './DisplayElementSettings';

/**
 * Right-sidebar entry point for non-field placement settings. Dispatches by
 * variant kind to the per-variant settings panel. `field` and `embeddedLayout`
 * are handled by `FieldEdit` / (future) `EmbeddedEdit` upstream — they keep
 * the `selection.fieldHid` pathway and never land here.
 *
 * The variant panels update the placement's `element` block via
 * `PLACED_UPDATE` — the change flows into `FormSync` / `DisplaySync` and
 * lands on `slot.element` at save time. No separate save plumbing.
 */
export function PlacementSettings({ placementId }: { placementId: string }) {
    const placer = useElementPlacer<PlacedField>();
    const placement = useMemo(
        () => placer.state.elements.find((e) => e.id === placementId),
        [placer.state.elements, placementId],
    );

    // Defer the dispatch by one animation frame so the settings-form's own
    // re-render (e.g. the Lexical pill editor refreshing after a value change)
    // commits before the canvas re-renders. Without this defer, both subtrees
    // mutate document.body portals in the same React commit batch and the
    // resulting cleanup race surfaces as `Node.removeChild: not a child` when
    // the canvas chip's LayoutDisplay (or similar) unmounts due to the new
    // empty value. `pendingRef` collapses rapid typing into a single dispatch
    // per frame.
    const pendingRef = useRef<{ raf: number; next: ILayoutSlotElement } | null>(null);
    useEffect(() => () => {
        // Cancel any in-flight RAF on unmount to avoid dispatching against a
        // torn-down placer instance.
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

    if (!placement) {
        return (
            <Box sx={{ p: 2, color: 'text.secondary', fontSize: 13 }}>
                <Typography variant="body2">Placement not found.</Typography>
            </Box>
        );
    }

    const kind = placedElementKind(placement);

    if (kind === 'text' && placement.element.text) {
        return (
            <TextElementSettings
                value={placement.element.text}
                onChange={(next) => updateElement({ text: next })}
            />
        );
    }
    if (kind === 'display' && placement.element.display) {
        return (
            <DisplayElementSettings
                value={placement.element.display}
                onChange={(next) => updateElement({ display: next })}
            />
        );
    }
    if (kind === 'view' && placement.element.view) {
        return (
            <ViewElementSettings
                value={placement.element.view}
                onChange={(next) => updateElement({ view: next })}
            />
        );
    }

    return (
        <Box sx={{ p: 2, color: 'text.secondary', fontSize: 13 }}>
            <Typography variant="body2">
                Placement has no editable settings for kind <code>{kind ?? '(empty)'}</code>.
            </Typography>
        </Box>
    );
}
