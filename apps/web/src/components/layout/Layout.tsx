import type { ILayoutConfiguration, ILayoutElement, LayoutField } from 'herp-types';
import React from 'react';
import LayoutRegion from './LayoutRegion';
import LayoutEmbedded from '../layout/LayoutEmbedded';
import { getHid } from '../../utils/helper';
import HtmlComment from '../../utils/HtmlComment';
import { getSlotElementKind, getSlotEmbeddedHid, getSlotFieldHid } from './elementUtils';

type Props = {
    elements: Array<ILayoutElement>;
    configuration: LayoutField;
};

/** Resolve slot elements: map slotId → component(s) from the elements list */
function buildSlotMap(
    elements: Array<ILayoutElement>,
    config: ILayoutConfiguration,
): Map<string, React.ReactNode> {
    const map = new Map<string, React.ReactNode[]>();

    for (const slot of config.slots) {
        // Normalize to Block shape; legacy hid-string values pass through
        // `legacySlotElementToBlock` inside the helpers.
        const kind = getSlotElementKind(slot.element);

        if (kind === 'embeddedLayout') {
            const embeddedHid = getSlotEmbeddedHid(slot.element);
            if (!embeddedHid) continue;
            const arr = map.get(slot.slotId) ?? [];
            arr.push(<LayoutEmbedded key={embeddedHid} configurationId={embeddedHid} />);
            map.set(slot.slotId, arr);
            continue;
        }

        if (kind === 'field') {
            const fieldHid = getSlotFieldHid(slot.element);
            if (!fieldHid) continue;
            const match = elements.find(el => getHid(el.hid) === fieldHid);
            if (match) {
                const component = slot.widget
                    ? { ...match.component, props: { ...match.component.props, widget: { ...slot.widget } } }
                    : match.component;
                const arr = map.get(slot.slotId) ?? [];
                arr.push(<React.Fragment key={match.key ?? fieldHid}>{component}</React.Fragment>);
                map.set(slot.slotId, arr);
            }
            continue;
        }

        // text / display / view kinds: not yet implemented in the renderer.
        // Empty / unrecognised variants drop the slot silently — matches the
        // legacy renderer's behaviour when a hid didn't resolve.
    }

    // Convert arrays to fragments
    const result = new Map<string, React.ReactNode>();
    for (const [slotId, nodes] of map) {
        result.set(slotId, <>{nodes}</>);
    }
    return result;
}

export default function Layout({ elements, configuration }: Props) {
    if (!configuration || configuration.length === 0) {
        return <>{elements.map(el => <React.Fragment key={el.key}>{el.component}</React.Fragment>)}</>;
    }

    // After the `for`-removal each form/display carries exactly one layouts
    // entry; the renderer doesn't need to pick among siblings anymore.
    const config = configuration[0];
    const root = config.layout.root;
    const slotMap = buildSlotMap(elements, config);

    return <>
        <HtmlComment text={`Layout -- ${config.layout.label}`} />
        <LayoutRegion region={root} slotMap={slotMap} />
    </>
}
