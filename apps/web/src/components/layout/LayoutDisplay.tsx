import type { IElementDisplayVariant, IDisplay, IValues } from 'herp-types';
import { Box, Card, CardContent, Grid, Skeleton, styled } from '@mui/material';
import { hasExpressions } from 'herp-expressions';
import { useMemo, useRef } from 'react';
import Display from '../displays/Display';
import useConfiguration from '../../utils/useConfiguration';
import { getHid, isValidHid } from '../../utils/helper';
import useDataContextResolver from '../../app/dataContext/useDataContextResolver';

const DisplayCard = styled(Card)(() => ({
    backgroundColor: 'inherit',
}));

/**
 * Renderer for `slot.element = { display: { displayReference, contentId, wrapper? } }`.
 *
 * Resolution model:
 *   - `displayReference` → `/displays/<hid>` → Display document.
 *   - `contentId` → optional herp-expressions template, resolved against the
 *     surrounding data-context chain (`formValues`, `contentValues`, …) before
 *     fetching the content record.
 *   - The resolved content arrives at `/content/<bundle>/<entity>/<hid>`.
 *
 * **Stability invariants** (critical for the canvas-typing experience):
 *
 * 1. **Always the same outer JSX shape.** Loading, loaded, and empty states
 *    share one Fragment + HtmlComment + wrapper Box. Only the inner content
 *    swaps. Without this, transitioning loaded → loading on keystroke-driven
 *    re-fetches would change the React tree shape and the unmount of
 *    Display's MUI portals / Lexical editors races with HtmlComment's
 *    DOM-comment-node mutation, producing `Node.removeChild: not a child`
 *    in commit phase.
 *
 * 2. **Keep last-good Display data mounted across re-fetches.** When the
 *    user types in the contentId field upstream, the new query key returns
 *    `contentValues = undefined` until the new fetch lands. Without a
 *    fallback we'd unmount Display on every keystroke. `lastGoodRef`
 *    preserves the previously-rendered doc + values so Display stays
 *    mounted with stale data until the new content arrives (or contentId is
 *    truly cleared, in which case we fall back to a Skeleton placeholder).
 */
export default function LayoutDisplay({ display: variant }: { display: IElementDisplayVariant }) {
    const wrapper = variant.wrapper ?? 'plain';

    const displayHid = typeof variant.displayReference === 'string'
        ? variant.displayReference
        : variant.displayReference
            ? getHid(variant.displayReference)
            : '';

    const rawContentId = variant.contentId ?? '';
    const resolveInput = useMemo<IValues | undefined>(
        () => (hasExpressions(rawContentId)
            ? ({ _hid: '__LayoutDisplay__', contentId: rawContentId } as IValues)
            : undefined),
        [rawContentId],
    );
    const { resolved } = useDataContextResolver<IValues & { contentId?: string }>(resolveInput);
    const contentId = (typeof resolved?.contentId === 'string' ? resolved.contentId : undefined) ?? rawContentId;

    // Only fire fetches against fully-formed hids. The settings form lets
    // the user type / clear the reference one char at a time; firing every
    // intermediate keystroke against the backend pumps 404/500 noise and —
    // worse — toggles `contentValues` between defined / undefined on each
    // re-fetch, which used to cycle the Display subtree's mount state.
    const { data: displayDoc } = useConfiguration<IDisplay>(
        isValidHid(displayHid) ? `/displays/${displayHid}` : undefined,
    );
    const contentPath = displayDoc && isValidHid(contentId)
        ? `/content/${displayDoc.entity.bundle}/${displayDoc.entity.name}/${contentId}`
        : undefined;
    const { data: contentValues } = useConfiguration<IValues>(contentPath);

    // Keep the last-good doc+values so we can hold Display mounted across
    // re-fetches. Cleared only when the user truly clears displayHid /
    // contentId (the placement is empty), so React unmounts the Display
    // tree in a single, predictable commit instead of on each keystroke.
    const lastGoodRef = useRef<{ doc: IDisplay; vals: IValues } | null>(null);
    if (displayDoc && contentValues) {
        lastGoodRef.current = { doc: displayDoc, vals: contentValues };
    }
    const truly_empty = !displayHid || !contentId;
    if (truly_empty) {
        lastGoodRef.current = null;
    }

    const showDoc = displayDoc ?? lastGoodRef.current?.doc;
    const showVals = contentValues ?? lastGoodRef.current?.vals;
    const haveContent = !!showDoc && !!showVals;

    // Compose the inner content once. Single switch per render: empty /
    // loading-without-prior-content / live (possibly stale during re-fetch).
    const inner = truly_empty
        ? null
        : haveContent && showDoc && showVals
            ? (
                <Display
                    schema={showDoc.entity.fields}
                    values={showVals}
                    layouts={showDoc.layouts}
                />
            )
            : (
                <Grid container spacing={1}>
                    {Array.from(Array(3).keys()).map((i) => (
                        <Grid item xs={4} key={i}>
                            <Skeleton variant="rectangular" height={32} />
                        </Grid>
                    ))}
                </Grid>
            );

    // Stable outer JSX — never returns a different shape so React doesn't
    // have to reconcile different top-level structures. The inner content
    // can swap freely because it's nested in the same Box.
    //
    // Important: `HtmlComment` is intentionally NOT used here. That helper
    // imperatively rewrites a `<div>` into a `<!-- … -->` node via
    // `outerHTML` in a useEffect, which leaves React's fiber tree pointing
    // at a `<div>` that no longer exists. On heavy unmount cascades (this
    // Display's subtree includes a full Form + MUI portals + Lexical
    // editors) React tries to remove the imagined `<div>` and throws
    // `Node.removeChild: not a child of this node`, taking down the root.
    // The debug-only comment is not worth that risk.
    if (wrapper === 'card') {
        return <DisplayCard><CardContent>{inner}</CardContent></DisplayCard>;
    }
    if (wrapper === 'none') {
        return <>{inner}</>;
    }
    return <Box sx={{ width: '100%' }}>{inner}</Box>;
}
