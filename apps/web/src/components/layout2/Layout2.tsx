import type { HerpId, ILayout2Configuration, ILayoutElement, Layout2Field } from 'herp-types';
import React from 'react';
import Layout2Region from './Layout2Region';
import LayoutEmbedded from '../layout/LayoutEmbedded';
import { getHid } from '../../utils/helper';
import HtmlComment from '../../utils/HtmlComment';

type Props = {
    elements: Array<ILayoutElement>;
    configuration: Layout2Field;
    forElement?: HerpId;
};

/** Resolve slot elements: map slotId → component(s) from the elements list */
function buildSlotMap(
    elements: Array<ILayoutElement>,
    config: ILayout2Configuration,
): Map<string, React.ReactNode> {
    const map = new Map<string, React.ReactNode[]>();

    for (const slot of config.slots) {
        const slotHid = getHid(slot.element);

        // Embedded layouts
        if (slotHid.startsWith('LayoutEmbedded')) {
            const arr = map.get(slot.slotId) ?? [];
            arr.push(<LayoutEmbedded key={slotHid} configurationId={slotHid} />);
            map.set(slot.slotId, arr);
            continue;
        }

        const match = elements.find(el => getHid(el.hid) === slotHid);
        if (match) {
            const component = slot.widget
                ? { ...match.component, props: { ...match.component.props, widget: { ...slot.widget } } }
                : match.component;
            const arr = map.get(slot.slotId) ?? [];
            arr.push(<React.Fragment key={match.key ?? slotHid}>{component}</React.Fragment>);
            map.set(slot.slotId, arr);
        }
    }

    // Convert arrays to fragments
    const result = new Map<string, React.ReactNode>();
    for (const [slotId, nodes] of map) {
        result.set(slotId, <>{nodes}</>);
    }
    return result;
}

export default function Layout2({ elements, configuration, forElement }: Props) {
    if (!configuration || configuration.length === 0) {
        return <>{elements.map(el => <React.Fragment key={el.key}>{el.component}</React.Fragment>)}</>;
    }

    // Select the matching layout config: match forElement against config.for
    const config = configuration.find(c => {
        if (forElement && c.for) {
            return getHid(forElement) === getHid(c.for);
        }
        if (!forElement && !c.for) {
            return true;
        }
        return false;
    });

    if (!config) {
        return <>{elements.map(el => <React.Fragment key={el.key}>{el.component}</React.Fragment>)}</>;
    }
    const root = config.layout.root;
    const slotMap = buildSlotMap(elements, config);

    return <>
        <HtmlComment text={`Layout2 -- ${config.layout.label}`} />
        <Layout2Region region={root} slotMap={slotMap} />
    </>
}
