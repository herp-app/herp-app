import type { ILayoutElement } from 'herp-types';
import { Box, Typography } from '@mui/material';
import LayoutRegion from './LayoutRegion';
import LayoutTabs from './LayoutTabs';
import LayoutFieldset from './LayoutFieldset';
import LayoutFixToTop from './LayoutFixToTop';
import { getGap } from './layoutUtils';
import LayoutCollapse from './LayoutCollapse';

type Props = {
    element: ILayoutElement;
    slotMap: Map<string, React.ReactNode>;
};

function getElementEntry(element: ILayoutElement): [string, any] | null {
    const key = Object.keys(element).find(k => k !== '_hid');
    if (!key) return null;
    return [key, (element as any)[key]];
}

export default function LayoutElement({ element, slotMap }: Props) {
    const entry = getElementEntry(element);
    if (!entry) return null;
    const [key, data] = entry;

    switch (key) {
        case 'slot': {
            const content = slotMap.get(data.id);
            if (data.layout === 'grid' && data.columns) {
                return <Box sx={{
                    display: 'grid',
                    gridTemplateColumns: data.columns.map((c: any) => `${c.span}fr`).join(' '),
                    gap: getGap(data.gap),
                }}>{content ?? null}</Box>;
            }
            return <div>{content ?? null}</div>;
        }
        case 'heading':
            return (
                <Typography variant={`h${Math.min(data.props.level, 6)}` as any}>
                    {data.props.text}
                </Typography>
            );
        case 'region':
            return <LayoutRegion region={data} slotMap={slotMap} />;
        case 'tabs':
            return <LayoutTabs data={data} slotMap={slotMap} />;
        case 'collapse':
            return <LayoutCollapse data={data} slotMap={slotMap} />;
        case 'fieldset':
            return <LayoutFieldset data={data} slotMap={slotMap} />;
        case 'fixToTop':
            return <LayoutFixToTop data={data} slotMap={slotMap} />;
        default:
            return null;
    }
}
