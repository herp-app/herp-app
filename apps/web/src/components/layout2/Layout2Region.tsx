import type { ILayout2Region } from 'herp-types';
import { Box } from '@mui/material';
import Layout2Element from './Layout2Element';
import { getGap } from './layout2Utils';
import HtmlComment from '../../utils/HtmlComment';

type Props = {
    region: ILayout2Region;
    slotMap: Map<string, React.ReactNode>;
};

export default function Layout2Region({ region, slotMap }: Props) {
    const gap = getGap(region.gap);
    const isGrid = region.layout === 'grid';

    if (isGrid && region.columns) {
        return (
            <Box sx={{
                display: 'grid',
                gridTemplateColumns: region.columns.map(c => `${c.span}fr`).join(' '),
                gap,
            }}>
                <HtmlComment text='Region Grid' />
                {region.elements.map((element, idx) => (
                    <Layout2Element key={idx} element={element} slotMap={slotMap} />
                ))}
            </Box>
        );
    }

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap }}>
            <HtmlComment text='Region Stack' />
            {region.elements.map((element, idx) => (
                <Layout2Element key={idx} element={element} slotMap={slotMap} />
            ))}
        </Box>
    );
}
