import type { IElementDisplayVariant, IDisplay, IValues } from 'herp-types';
import { parseContentHid } from 'herp-types';
import { Box, Card, CardContent, Grid, Skeleton, styled } from '@mui/material';
import { hasExpressions } from 'herp-expressions';
import { useMemo, useRef } from 'react';
import Display from '../displays/Display';
import useConfiguration from '../../utils/useConfiguration';
import { getHid, isHidOrTempId } from '../../utils/helper';
import useBundleDirectory from '../../utils/useBundleDirectory';
import { contentPathOf } from '../../utils/bundleDirectory';
import useDataContextResolver from '../../app/dataContext/useDataContextResolver';
import HtmlComment from '../../utils/HtmlComment';

/**
 * @file Layout element that embeds another Display: resolves the display document and the record
 * (contentId template against the data context) and renders it as its own display host, with that
 * display's host defaults; keeps the last good render mounted across re-fetches. The record is read
 * under the key the live refresh uses (`/content/<bundle name>/<entity>/<hid>`, taken from the
 * content hid), so a content update shows up at once.
 */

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
 *   - The resolved content arrives at `/content/<bundle>/<entity>/<hid>`. A content hid
 *     names its bundle and entity itself. Only a temp id of the designer takes them from the
 *     display's entity, with the bundle name from the bundle list.
 *
 * **Stability invariants** (critical for the canvas-typing experience):
 *
 * 1. **Always the same outer JSX shape.** Loading, loaded, and empty states
 *    share one wrapper Box. Only the inner content swaps. Without this,
 *    transitioning loaded → loading on keystroke-driven re-fetches would
 *    change the React tree shape and force an unmount of Display's MUI
 *    portals / Lexical editors on every keystroke.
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

    // Only fire fetches against full hids or temp ids (`isHidOrTempId`). The settings form lets
    // the user type / clear the reference one char at a time; firing every
    // intermediate keystroke against the backend pumps 404/500 noise and —
    // worse — toggles `contentValues` between defined / undefined on each
    // re-fetch, which used to cycle the Display subtree's mount state.
    const { data: displayDoc } = useConfiguration<IDisplay>(
        isHidOrTempId(displayHid) ? `/displays/${displayHid}` : undefined,
    );
    const { nameOf } = useBundleDirectory();
    const contentPath = useMemo(() => {
        if (!displayDoc || !isHidOrTempId(contentId)) return undefined;
        // The same key as useContentById and the live refresh (contentQueryKeyOf).
        const ref = parseContentHid(contentId);
        if (ref) return `/content/${ref.bundle}/${ref.entity}/${contentId}`;
        // A temp id has no type. It waits until the bundle name is known.
        const listPath = contentPathOf(displayDoc.entity, nameOf);
        return listPath ? `/${listPath}/${contentId}` : undefined;
    }, [displayDoc, contentId, nameOf]);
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
                    defaultFieldDesign={showDoc.defaultFieldDesign}
                    defaultLabelPlacement={showDoc.defaultLabelPlacement}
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
    const marker = <HtmlComment text={`ELEMENT: LayoutDisplay: ${displayHid || '∅'} contentId=${contentId || '∅'}`} />;
    if (wrapper === 'card') {
        return <DisplayCard>{marker}<CardContent>{inner}</CardContent></DisplayCard>;
    }
    if (wrapper === 'none') {
        return <>{marker}{inner}</>;
    }
    return <Box sx={{ width: '100%' }}>{marker}{inner}</Box>;
}
