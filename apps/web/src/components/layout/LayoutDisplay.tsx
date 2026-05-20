import type { IElementDisplayVariant, IDisplay, IValues } from 'herp-types';
import { Box, Card, CardContent, Grid, Skeleton, styled } from '@mui/material';
import Display from '../displays/Display';
import useConfiguration from '../../utils/useConfiguration';
import HtmlComment from '../../utils/HtmlComment';
import { getHid } from '../../utils/helper';

const DisplayCard = styled(Card)(() => ({
    backgroundColor: 'inherit',
}));

/**
 * Renderer for `slot.element = { display: { displayReference, contentId, wrapper? } }`.
 *
 * `displayReference` resolves to a Display configuration; `contentId` is the
 * hid of the entity-content record to render against that Display. The
 * Phase 1 implementation treats `contentId` as a literal hid string — the
 * resolved content is fetched via `/content/<bundle>/<entity>/<hid>` and
 * fed into the Display's layouts/schema.
 *
 * Phase 2 will allow `contentId` to be a herp-expressions template
 * resolved against the surrounding form/display context (e.g.
 * `{{context(field:./customerId;)}}` to display the customer linked from
 * the current record). The shape of `slot.element.display.contentId` is
 * already `string`, so promoting that to expression-aware doesn't change
 * the data shape.
 */
export default function LayoutDisplay({ display: variant }: { display: IElementDisplayVariant }) {
    const wrapper = variant.wrapper ?? 'plain';

    const displayHid = typeof variant.displayReference === 'string'
        ? variant.displayReference
        : variant.displayReference
            ? getHid(variant.displayReference)
            : '';
    const contentId = variant.contentId ?? '';

    const { data: displayDoc } = useConfiguration<IDisplay>(
        displayHid ? `/displays/${displayHid}` : undefined,
    );

    // Once we know the Display's entity we can fetch the record. The entity
    // info ships with the populated Display document.
    const contentPath = displayDoc && contentId
        ? `/content/${displayDoc.entity.bundle}/${displayDoc.entity.name}/${contentId}`
        : undefined;
    const { data: contentValues } = useConfiguration<IValues>(contentPath);

    if (!displayHid || !contentId) return null;

    if (!displayDoc || !contentValues) {
        return (
            <Grid container spacing={1}>
                {Array.from(Array(3).keys()).map((i) => (
                    <Grid item xs={4} key={i}>
                        <Skeleton variant="rectangular" height={32} />
                    </Grid>
                ))}
            </Grid>
        );
    }

    const inner = (
        <Display
            schema={displayDoc.entity.fields}
            values={contentValues}
            layouts={displayDoc.layouts}
        />
    );

    return (
        <>
            <HtmlComment text="Layout Element: display" />
            {wrapper === 'card' && <DisplayCard><CardContent>{inner}</CardContent></DisplayCard>}
            {wrapper === 'plain' && <Box sx={{ width: '100%' }}>{inner}</Box>}
            {wrapper === 'none' && inner}
        </>
    );
}
