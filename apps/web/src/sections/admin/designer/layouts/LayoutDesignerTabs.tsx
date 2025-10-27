import type { ILayoutColumn, ILayoutComponentTabs } from "herp-types"
import type { LayoutPath } from "./LayoutDesignerContext";
import { get } from "lodash";
import { useMemo } from "react";
import { getUntrackedObject } from "react-tracked";
import { LayoutTabsRaw } from "../../../../components/layout/components/LayoutTabs";
import LayoutDesignerColumn from "./columns/LayoutDesignerColumn";
import { useLayoutDesignerState } from "./LayoutDesignerContext";

type Props = {
    path: LayoutPath;
    tabs: ILayoutComponentTabs;
}

export default function LayoutDesignerTabs(props: Props) {
    const {path} = props;
    const {layout} = useLayoutDesignerState();
    const columns = get(layout, [...path, "columns"]) as Array<ILayoutColumn>;
    const tabs = useMemo(() => {
        const untracked = getUntrackedObject(props.tabs);
        return untracked ? untracked : props.tabs;
    }, [props.tabs]);

    return <>
        <LayoutTabsRaw
            label={tabs.label}
            tabButtons={tabs.tabItems.map(label => ({label, errors: 0}))}
            tabPanels={columns.map((col, index) => ({
                label: index.toString(),
                children: <LayoutDesignerColumn
                    key={index}
                    index={index}
                    path={path}
                    columnsLength={columns.length}
                    disableAddControls={true}
                    disableSizeControls={true}
                    disableDelete={true}
                />
            }))}
        />
    </>
}



