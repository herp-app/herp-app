import type { IView, IViewKanban, IViewKanbanSettings, IViewProps } from "herp-types";
import ViewFilter from "../viewFilter/ViewFilter";
import ViewSelectionBar from "../viewSelection/ViewSelectionBar";
import ViewSelectionToggle from "../viewSelection/ViewSelectionToggle";
import { useAtomValue, useSetAtom } from "jotai";
import { viewSelectedAtom, viewSelectionAtom, viewSettingsAtom, clearViewSelectionAtom } from "../ViewContext";
import ViewKanbanBoard from "./ViewKanbanBoard";
import ViewKanbanSidebar from "./ViewKanbanSidebar";
import ViewKanbanRailStrip from "./ViewKanbanRailStrip";
import { Box } from "@mui/material";
import { useMemo, useState } from "react";
import ViewKanbanSort from "./ViewKanbanSort";
import { getKanbanOrderFieldName } from "./ViewKanbanUtils";
import { isOfType } from "../../../utils/helper";
import { ViewKanbanSettings } from "./ViewKanbanSettings";
import ViewPagination from "./../ViewPagination";
import targetStyles from "../../../ui/section/PageAreaTargets.module.css";
import styles from "./ViewKanban.module.css";

/**
 * @file Kanban view: the board of a kanban view with its filter bar and selection, and right of it
 * the view's sidebar rail. The rail belongs to the form of the view's cards (`editForm`): with one
 * card chosen it shows that record, the form as its first section ("Edit") and then the sections of
 * the form layout's own rail (e.g. the activity), in the state the person left the rail in. Without
 * a chosen card (and in selection mode) the rail stays as its strip, as on a form or a display. A
 * view without `editForm` has no rail.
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

    // The place of the rail right of the board; the rail renders itself into it.
    const [railPlace, setRailPlace] = useState<HTMLDivElement | null>(null);

    return <div className={styles.root}>
        <div className={styles.board}>
            <Box>
                <ViewSelectionBar />
                {showFilterBar && <ViewFilter
                    filterSchema={view.filterSchema!}
                    disableFilter={disableFilter || !view.filterSchema}
                    filterAddons={filterAddons}
                />}
            </Box>

            <div className={styles.boardBody}>
                <ViewKanbanBoard
                    kanban={kanban}
                    scrollColumnsSeparately={scrollColumnsSeparately}
                    orderFieldKey={orderFieldKey}
                />
            </div>
        </div>
        {editForm && <div ref={setRailPlace} className={targetStyles.sidebarRail} />}
        {editForm && (open && contentId
            ? <ViewKanbanSidebar
                key={contentId}
                form={editForm}
                entity={view.entity}
                contentId={contentId}
                railTarget={railPlace}
                handleClose={() => {
                    clearSelection();
                }}
            />
            : <ViewKanbanRailStrip form={editForm} target={railPlace} />)}
    </div>
}
