import type { ILayoutRegion } from 'herp-types';
import { Box } from '@mui/material';
import LayoutElement from './LayoutElement';
import { getGap, gridTemplateColumnsOf } from './LayoutUtils';
import HtmlComment from '../../utils/HtmlComment';

/**
 * @file A region of a layout: its elements as a stack, or as a grid with column shares. A grid
 * column never grows past its share, so long content scrolls or wraps inside it.
 */

type Props = {
    region: ILayoutRegion;
    slotMap: Map<string, React.ReactNode>;
};

export default function LayoutRegion({ region, slotMap }: Props) {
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
                    <LayoutElement key={idx} element={element} slotMap={slotMap} />
                ))}
            </Box>
        );
    }

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap }}>
            <HtmlComment text={`REGION: ${region.layout ?? 'flex'}`} />
            {(region.elements ?? []).map((element, idx) => (
                <LayoutElement key={idx} element={element} slotMap={slotMap} />
            ))}
        </Box>
    );
}
