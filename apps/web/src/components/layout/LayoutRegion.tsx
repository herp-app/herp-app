import type { ILayoutRegion } from 'herp-types';
import { Box } from '@mui/material';
import LayoutElement from './LayoutElement';
import { getGap, gridTemplateColumnsOf } from './LayoutUtils';
import HtmlComment from '../../utils/HtmlComment';

/**
 * @file Renders a layout region: its elements as a grid by columns or as a stack. A grid column
 * never grows past its share, so long content scrolls or wraps inside it. The layout's root region
 * tells its elements they sit at the root level, where page areas may leave the tree for their
 * page-host targets.
 */

type Props = {
    region: ILayoutRegion;
    slotMap: Map<string, React.ReactNode>;
    /** This is the layout's root region (only `Layout` sets it). */
    root?: boolean;
};

export default function LayoutRegion({ region, slotMap, root }: Props) {
    const gap = getGap(region.gap);
    const isGrid = region.layout === 'grid';

    if (isGrid && region.columns) {
        return (
            <Box sx={{
                display: 'grid',
                gridTemplateColumns: gridTemplateColumnsOf(region.columns),
                gap,
            }}>
                <HtmlComment text={`REGION: grid ${region.columns.length} col(s)`} />
                {(region.elements ?? []).map((element, idx) => (
                    <LayoutElement key={idx} element={element} slotMap={slotMap} atRoot={root} />
                ))}
            </Box>
        );
    }

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap }}>
            <HtmlComment text={`REGION: ${region.layout ?? 'flex'}`} />
            {(region.elements ?? []).map((element, idx) => (
                <LayoutElement key={idx} element={element} slotMap={slotMap} atRoot={root} />
            ))}
        </Box>
    );
}
