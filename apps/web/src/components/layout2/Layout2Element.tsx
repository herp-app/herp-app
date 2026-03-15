import type { ILayout2Element } from 'herp-types';
import { Box, Typography } from '@mui/material';
import Layout2Region from './Layout2Region';
import Layout2Tabs from './Layout2Tabs';
import Layout2Fieldset from './Layout2Fieldset';
import Layout2FixToTop from './Layout2FixToTop';
import Layout2Collapse from './Layout2Collapse';
import { getGap } from './layout2Utils';

type Props = {
    element: ILayout2Element;
    slotMap: Map<string, React.ReactNode>;
};

function getElementEntry(element: ILayout2Element): [string, any] | null {
    const key = Object.keys(element).find(k => k !== '_hid');
    if (!key) return null;
    return [key, (element as any)[key]];
}

export default function Layout2Element({ element, slotMap }: Props) {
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
            return <Layout2Region region={data} slotMap={slotMap} />;
        case 'tabs':
            return <Layout2Tabs data={data} slotMap={slotMap} />;
        case 'collapse':
            return <Layout2Collapse data={data} slotMap={slotMap} />;
        case 'fieldset':
            return <Layout2Fieldset data={data} slotMap={slotMap} />;
        case 'fixToTop':
            return <Layout2FixToTop data={data} slotMap={slotMap} />;
        default:
            return null;
    }
}
