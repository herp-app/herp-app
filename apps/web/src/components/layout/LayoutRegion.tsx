import type { ILayoutRegion } from 'herp-types';
import { Box } from '@mui/material';
import LayoutElement from './LayoutElement';
import { getGap } from './layoutUtils';
import HtmlComment from '../../utils/HtmlComment';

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
                gridTemplateColumns: region.columns.map(c => `${c.span}fr`).join(' '),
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
