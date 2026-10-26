import type { IView, IViewKanban, IViewKanbanSettings, IViewProps } from "herp-types";
import ViewFilter from "../viewFilter/ViewFilter";
import ViewSelectionBar from "../viewSelection/ViewSelectionBar";
import ViewSelectionToggle from "../viewSelection/ViewSelectionToggle";
import { useAtomValue, useSetAtom } from "jotai";
import { viewSelectedAtom, viewSelectionAtom, viewSettingsAtom, clearViewSelectionAtom } from "../ViewContext";
import ViewKanbanBoard from "./ViewKanbanBoard";
import ViewKanbanSidebar from "./ViewKanbanSidebar";
import SidebarRight from "../../../ui/SidebarRight";
import { Box } from "@mui/material";
import { useMemo } from "react";
import ViewKanbanSort from "./ViewKanbanSort";
import { getKanbanOrderFieldName } from "./ViewKanbanUtils";
import { isOfType, getHid } from "../../../utils/helper";
import { ViewKanbanSettings } from "./ViewKanbanSettings";
import ViewPagination from "./../ViewPagination";

/**
 * @file Kanban view: the board of a kanban view with its selection and edit sidebar.
 */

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
        disableActions={props.disableActions}
    />
}

function ViewKanbanView(props: {kanban: IViewKanban, view: IView, disableActions?: boolean}) {
    const {kanban, view, disableActions} = props;
    const selected = useAtomValue(viewSelectedAtom);
    const selectionMode = useAtomValue(viewSelectionAtom);
    const settings = useAtomValue(viewSettingsAtom);
    // The edit sidebar belongs to the normal mode only — in selection mode the
    // selection is a set of checked cards, not "the card being edited".
    const open = selected.length === 1 && !selectionMode ? true : false;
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
    const showSelectionToggle = !disableActions && !blockSettings.disableBulkOperations;

    // The property name of the field storing ordering index
    const orderFieldKey = useMemo(() => {
        const val = getKanbanOrderFieldName(view);
        if (!val) {
            return kanban.weight.name;
        }
        return val;
    }, [view, kanban.weight.name]);

    const filterAddons = (!disableSorting || !disablePagination || showSelectionToggle) ? (
        <>
            {!disableSorting && <ViewKanbanSort orderFieldKey={orderFieldKey} />}
            <ViewKanbanSettings />
            {showSelectionToggle && <ViewSelectionToggle />}
            <Box flex={1} />
            {!disablePagination && <ViewPagination />}
        </>
    ) : null;

    // Mount the filter wrapper whenever there's a filterSchema OR the
    // addons need a host (e.g. filter disabled but pagination still on).
    const showFilterBar = !!view.filterSchema || !!filterAddons;

    return <SidebarRight
        id={getHid(view._hid)}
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
                    <ViewSelectionBar />
                    {showFilterBar && <ViewFilter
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
