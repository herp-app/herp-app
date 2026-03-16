import type { HerpId, ILayoutConfiguration, ILayoutElement, LayoutField } from 'herp-types';
import React from 'react';
import LayoutRegion from './LayoutRegion';
import LayoutEmbedded from '../layout/LayoutEmbedded';
import { getHid } from '../../utils/helper';
import HtmlComment from '../../utils/HtmlComment';

type Props = {
    elements: Array<ILayoutElement>;
    configuration: LayoutField;
    forElement?: HerpId;
};

/** Resolve slot elements: map slotId → component(s) from the elements list */
function buildSlotMap(
    elements: Array<ILayoutElement>,
    config: ILayoutConfiguration,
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

export default function Layout({ elements, configuration, forElement }: Props) {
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
        <HtmlComment text={`Layout -- ${config.layout.label}`} />
        <LayoutRegion region={root} slotMap={slotMap} />
    </>
}
