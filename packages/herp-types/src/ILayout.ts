import { HerpId, IValues } from "./general.js";
import { IMicroservice } from "./IMicroservice.js";

export type GridSizes =  1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12

export interface ILayoutStyles {
    marginTop?: string;
    marginBottom?: string;
    justifyContent?: "flex-end" | "flex-start" | "space-between" | "center";
    flexBasis?: string;
    flexGrow?: number;
}

export interface ILayoutRegion extends IValues {
    name: string;
    style?: ILayoutStyles,
}

export interface ILayoutComponentFieldset extends IValues {
    label: string;
    collapsed?: boolean;
}

export interface ILayoutComponentFixToTop {
    enable: boolean;
}

export interface ILayoutComponentTabs extends IValues {
    label: string;
    tabItems: Array<string>;
}

export interface ILayoutColumn {
    size?: GridSizes,
    style?: ILayoutStyles,
    content: {
        region?: ILayoutRegion
        rows?: ILayout['rows'];
    };
    component?: {
        fieldset?: ILayoutComponentFieldset;
        fixToTop?: ILayoutComponentFixToTop;
    }
}

export interface ILayoutRow {
    _hid: HerpId;
    component?:{
        tabs?: ILayoutComponentTabs;
    };
    columns: Array<ILayoutColumn>;
    style?: ILayoutStyles,
}

export interface ILayout extends IValues {
    type: "layout";
    bundle: string;
    name: string;
    label: string;
    template?: boolean;
    rows: Array<ILayoutRow>;
}

// Feed data with defined element to a layout
export interface ILayoutElement {
    hid: HerpId,
    key?: string,
    size?: GridSizes,
    // component: React.ReactElement,
    component: any,
}

// Data from the backend
export interface ILayoutElementPlacement {
    element: HerpId | IValues;
    region: string;
    size?: GridSizes,
    // widget?: IFieldWidget;
    widget?: any;
}

// Converted into this in <Container>
// by using ILayoutElement and ILayoutElementPlacement -> merged by region key
export interface ILayoutElementWithRegion {
    hid: HerpId;
    key?: string;
    region: string;
    // component: React.ReactElement;
    component: any;
    weight: number;
    size?: GridSizes,
}


export interface ILayoutConfiguration {
    layout: ILayout;
    for?: HerpId; // detects if the layout is for a sub element with the filled hid of the element here
    elements: Array<ILayoutElementPlacement>;
}

export type LayoutField = Array<ILayoutConfiguration>;

export interface ILayoutState {
    layouts: LayoutField;
    loading?: boolean;
}

export interface ILayoutEmbedded extends IValues {
    type: "layoutEmbedded";
    bundle: string;
    name: string;
    label: string;
    embeddedType: {
        microservice?: {
            microservice: IMicroservice,
            endpoint: string;
        };
        custom?: {
            url: string;
        };
    };
}
