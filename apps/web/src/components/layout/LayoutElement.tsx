import type { ILayoutElement } from 'herp-types';
import { Box, Typography } from '@mui/material';
import LayoutRegion from './LayoutRegion';
import LayoutTabs from './LayoutTabs';
import LayoutFieldset from './LayoutFieldset';
import LayoutWrapper from './LayoutWrapper';
import LayoutFixToTop from './LayoutFixToTop';
import { getGap } from './LayoutUtils';
import LayoutCollapse from './LayoutCollapse';
import { useLayoutVisibilityContext } from './LayoutVisibility';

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
    const { isNodeVisible } = useLayoutVisibilityContext();
    const entry = getElementEntry(element);
    if (!entry) return null;
    const [key, data] = entry;

    // Structural / shared visibility: hide this node (and its subtree) when a
    // visibility group lists its stable `id` and the group's filter is false.
    // Every node variant carries `data.id`, so this gates them all uniformly.
    if (!isNodeVisible(data?.id)) return null;

    switch (key) {
        case 'slot': {
            const content = slotMap.get(data.id);
            const align: 'left' | 'center' | 'right' | undefined = data.align;
            if (data.layout === 'grid' && data.columns) {
                return <Box sx={{
                    display: 'grid',
                    gridTemplateColumns: data.columns.map((c: any) => `${c.span}fr`).join(' '),
                    gap: getGap(data.gap),
                    ...(align ? { justifyItems: align === 'center' ? 'center' : align === 'right' ? 'end' : 'start' } : {}),
                }}>{content ?? null}</Box>;
            }
            // Horizontal alignment: a flex column shrinks children to content
            // width and aligns them on the cross axis. Only applied when set, so
            // the default keeps full-width stacked children.
            if (align) {
                return <Box sx={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start',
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
        case 'wrapper':
            return <LayoutWrapper data={data} slotMap={slotMap} />;
        case 'fixToTop':
            return <LayoutFixToTop data={data} slotMap={slotMap} />;
        default:
            return null;
    }
}
