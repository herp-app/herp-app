import React from "react";
import { HerpId } from "../../app/IApp";
import { getHid } from "../../utils/helper";
import HtmlComment from "../../utils/HtmlComment";
import { ILayoutConfiguration, ILayoutElement, ILayoutElementWithRegion } from "./ILayout";
import { useLayoutState } from "./LayoutContext"
import LayoutEmbedded from "./LayoutEmbedded";
import Row from "./Row";

type Props = {
    forElement?: HerpId;
    elements: Array<ILayoutElement>;
}
export default function Container (props: Props) {
    const { forElement, elements } = props;
    const { layouts } = useLayoutState();

    // Choose the correct layout from the list
    let layout = layouts.find((item: ILayoutConfiguration) => {
        if (forElement && item.for) {
            return getHid(forElement) === getHid(item.for);
        }
        if (!forElement && !item.for) {
            return true;
        }

        return false;
    });

    if (!layout) {
        return <>{elements.map(element => <React.Fragment key={element.key}>{element.component}</React.Fragment>)}</>;
    }

    let elementsWithRegion: Array<ILayoutElementWithRegion> = [];
    
    for (const element of elements) {
        const region = layout.elements.find(item => item.element === element.hid || ( typeof  item.element === "object" && item.element._hid === element.hid));
        if (region) {
            // extract weight from layout array position
            const weight = layout.elements.filter(item => (item.region === region.region)).findIndex(item => getHid(item.element) === getHid(element.hid));
            elementsWithRegion.push({
                ...element,
                component: region.widget ? {...element.component, props: {...element.component.props, widget: {...region.widget}}} // map the override widget to the component props
                                     : element.component, // no widget, just use the component
                region: region.region, 
                weight,
                size: region.size,
            });
        }
    }

    // --------------
    // Add components not deliverable via the elements prop and layout takes care of itself
    // --------------

    //  Embedded Elements
    const embeddedLayouts = layout.elements.filter(element => element.element && getHid(element.element).startsWith("LayoutEmbedded"));
    for (const elementPlacement of embeddedLayouts) {
        elementsWithRegion.push({
            hid: elementPlacement.element.toString(),
            key:  elementPlacement.element.toString(),
            region: elementPlacement.region,
            component: <LayoutEmbedded configurationId={getHid(elementPlacement.element)} />,
            weight: layout.elements.filter(item => (item.region === elementPlacement.region)).findIndex(item => item.element === elementPlacement.element),
        });
    }

    return <>
        <HtmlComment text={`Layout: ${layout.layout.label}`} />
        {layout.layout.rows.map((row, key) => <Row elements={elementsWithRegion} configuration={row} key={key} />)}
    </>;
}