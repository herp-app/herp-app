import type { IView, IViewKanban, IViewKanbanSettings, IViewProps } from "herp-types";
import ViewTableFilter from "../table/ViewTableFilter";
import { useAtomValue, useSetAtom } from "jotai";
import { viewSelectedAtom, viewSettingsAtom, clearViewSelectionAtom } from "../ViewContext";
import ViewKanbanBoard from "./ViewKanbanBoard";
import ViewKanbanSidebar from "./ViewKanbanSidebar";
import SidebarRight from "../../../ui/SidebarRight";
import { Box } from "@mui/material";
import { useMemo } from "react";
import ViewKanbanSort from "./ViewKanbanSort";
import { getKanbanOrderFieldName } from "./ViewKanbanUtils";
import { isOfType } from "../../../utils/helper";
import { ViewKanbanSettings } from "./ViewKanbanSettings";
import ViewKanbanPagination from "./ViewKanbanPagination";

type Props = {
    view: IView;
} & IViewProps;


export default function ViewKanban(props: Props) {
    const {view} = props;

    if (!view.viewType?.kanban) {
        return <>Error: This view is not a kanban</>
    }

    return <ViewKanbanView 
        kanban={view.viewType.kanban} 
        view={view}
    />
}

function ViewKanbanView(props: {kanban: IViewKanban, view: IView}) {
    const {kanban, view} = props;
    const selected = useAtomValue(viewSelectedAtom);
    const settings = useAtomValue(viewSettingsAtom);
    const open = selected.length === 1 ? true : false;
    const clearSelection = useSetAtom(clearViewSelectionAtom);
    const scrollColumnsSeparately = settings && isOfType<IViewKanbanSettings>(settings, "type", "kanbanSettings") && settings.scrollColumnsSeparately !== undefined ? settings.scrollColumnsSeparately : true;
    const editForm = kanban.editForm;
    const contentId = selected.length === 1 ? selected[0] : undefined;

    // Block-level toggles. Absent reads as "feature enabled" so
    // existing kanban ymls keep their current behaviour.
    const blockSettings = kanban.settings ?? {};
    const disableFilter = !!blockSettings.disableFilter;
    const disableSorting = !!blockSettings.disableSorting;
    const disablePagination = !!blockSettings.disablePagination;

    // The property name of the field storing ordering index
    const orderFieldKey = useMemo(() => {
        const val = getKanbanOrderFieldName(view);
        if (!val) {
            return kanban.weight.name;
        }
        return val;
    }, [view, kanban.weight.name]);

    const filterAddons = (!disableSorting || !disablePagination) ? (
        <>
            {!disableSorting && <ViewKanbanSort orderFieldKey={orderFieldKey} />}
            <ViewKanbanSettings />
            <Box flex={1} />
            {!disablePagination && <ViewKanbanPagination />}
        </>
    ) : null;

    // Mount the filter wrapper whenever there's a filterSchema OR the
    // addons need a host (e.g. filter disabled but pagination still on).
    const showFilterBar = !!view.filterSchema || !!filterAddons;

    return <SidebarRight
        id={view._hid.toString()}
        open={open}
        sidebar={<>
            {contentId && editForm && <ViewKanbanSidebar
                    key={contentId}
                    form={editForm}
                    entity={view.entity}
                    contentId={contentId}
                    handleClose={() => {
                        clearSelection();
                    }}
                />}
            </>}
        >
            <Box sx={{
                display: "flex",
                flexDirection: "column",
                height: "100%",
            }}>
                <Box>
                    {showFilterBar && <ViewTableFilter
                        filterSchema={view.filterSchema!}
                        disableFilter={disableFilter || !view.filterSchema}
                        filterAddons={filterAddons}
                    />}
                </Box>

                <Box sx={{
                    flex: 1,
                    position: "relative",
                }}>
                    <ViewKanbanBoard
                        kanban={kanban}
                        scrollColumnsSeparately={scrollColumnsSeparately}
                        orderFieldKey={orderFieldKey}
                    />
                </Box>
            </Box>
    </SidebarRight>
}
