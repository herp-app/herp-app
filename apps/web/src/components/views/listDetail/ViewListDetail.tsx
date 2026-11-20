import type { IValues, IView, IViewListDetail, IViewProps } from "herp-types";
import { Text } from "herp-ui";
import { useCallback, useContext } from "react";
import { Box, Skeleton } from "@mui/material";
import { useAtom, useAtomValue } from "jotai";
import Display from "../../displays/Display";
import T from "../../translation/Translation";
import ViewFilter from "../viewFilter/ViewFilter";
import ViewKanbanSort from "../kanban/ViewKanbanSort";
import ViewKanbanItemActions from "../kanban/ViewKanbanItemActions";
import { EntryContextMenu } from "../entryActions";
import entryStyles from "../entryActions.module.css";
import ViewPagination from "../ViewPagination";
import ViewSelectionBar from "../viewSelection/ViewSelectionBar";
import ViewSelectionToggle from "../viewSelection/ViewSelectionToggle";
import { viewConfigAtom, viewDataAtom, viewDataFetchingAtom, viewOpenRecordAtom } from "../ViewContext";
import { ViewRecordBindingContext } from "../viewRecordBinding";
import ViewListDetailItem from "./ViewListDetailItem";
import ListDetailPane from "./ListDetailPane";
import ListDetailColumns from "./ListDetailColumns";
import { getHid } from "../../../utils/helper";
import { runWillNavigateHooks, useTabId } from "../../../app/tabs/TabContext";

/**
 * @file The list + detail view: two columns of its own — on the left a narrow list of records, each
 * drawn by the view's display, with the shared filter, sort, selection and pagination bar above it;
 * on the right the record a click opens. The divider between them moves, and the list's width is
 * remembered per view (ListDetailColumns). No sidebar: the app's right sidebar is a feature of its
 * own on top. As a tab's page the open record lives in the tab entry, so the URL names it; embedded
 * it lives in the view's own state.
 */

type Props = {
    view: IView;
} & IViewProps;

export default function ViewListDetail(props: Props) {
    const { view } = props;

    if (!view.viewType?.listDetail) {
        return <>Error: This view is not a listDetail</>;
    }

    return <ViewListDetailView listDetail={view.viewType.listDetail} view={view} disableActions={props.disableActions} />;
}

/** The open record and its setter: the tab entry's when the view is the tab's page, else the view's own. */
function useOpenRecord(viewHid: string): { openHid?: string; setOpenHid: (hid?: string) => void; bound: boolean } {
    const binding = useContext(ViewRecordBindingContext);
    const [local, setLocal] = useAtom(viewOpenRecordAtom);
    const tabId = useTabId();
    // Kept in its own state, a switch still asks a form with unsaved changes in the pane first.
    const setLocalChecked = useCallback((hid?: string) => {
        if (tabId) runWillNavigateHooks(tabId, () => setLocal(hid));
        else setLocal(hid);
    }, [tabId, setLocal]);
    if (binding && binding.viewHid === viewHid) {
        return { openHid: binding.contentId, setOpenHid: binding.setContentId, bound: true };
    }
    return { openHid: local, setOpenHid: setLocalChecked, bound: false };
}

function ViewListDetailView(props: { listDetail: IViewListDetail; view: IView; disableActions?: boolean }) {
    const { listDetail, view, disableActions } = props;
    const { openHid, setOpenHid, bound } = useOpenRecord(getHid(view._hid));

    // Block-level toggles. Absent reads as "feature enabled" (as for the other view types).
    const blockSettings = listDetail.settings ?? {};
    const disableFilter = !!blockSettings.disableFilter;
    const disableSorting = !!blockSettings.disableSorting;
    const disablePagination = !!blockSettings.disablePagination;
    const showSelectionToggle = !disableActions && !blockSettings.disableBulkOperations;

    const filterAddons = (!disableSorting || !disablePagination || showSelectionToggle) ? (
        <>
            {!disableSorting && <ViewKanbanSort />}
            {showSelectionToggle && <ViewSelectionToggle />}
            <Box flex={1} />
            {!disablePagination && <ViewPagination />}
        </>
    ) : null;
    const showFilterBar = !!view.filterSchema || !!filterAddons;

    const list = <Box sx={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
        <Box>
            <ViewSelectionBar />
            {showFilterBar && <ViewFilter
                filterSchema={view.filterSchema!}
                disableFilter={disableFilter || !view.filterSchema}
                filterAddons={filterAddons}
            />}
        </Box>
        <Box sx={{ flex: 1, position: "relative", minHeight: 0 }}>
            <ViewListDetailList
                listDetail={listDetail}
                openHid={openHid}
                onOpen={setOpenHid}
                disableActions={disableActions}
            />
        </Box>
    </Box>;

    const detail = openHid
        ? <Box sx={{ height: "100%", pl: 1 }}>
            <ListDetailPane
                contentId={openHid}
                listDetail={listDetail}
                entity={view.entity}
                onClose={() => setOpenHid(undefined)}
            />
        </Box>
        : <Box sx={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", p: 4 }}>
            <Text variant="body2" color="muted"><T>Pick an entry in the list to see it here.</T></Text>
        </Box>;

    const content = <ListDetailColumns storageKey={getHid(view._hid)} list={list} detail={detail} />;

    // As a tab's page the view fills the section; embedded (a dashboard, a display) nothing gives
    // it a height, so it takes one of its own — the list scrolls inside it.
    return bound ? content : <Box sx={{ height: "70vh", minHeight: 360 }}>{content}</Box>;
}

function ViewListDetailList(props: { listDetail: IViewListDetail; openHid?: string; onOpen: (hid: string) => void; disableActions?: boolean }) {
    const { listDetail, openHid, onOpen, disableActions } = props;
    const data = useAtomValue(viewDataAtom);
    const configuration = useAtomValue(viewConfigAtom);
    const dataFetching = useAtomValue(viewDataFetchingAtom);

    // In the designer the type can exist before a display is picked.
    const display = listDetail.display;
    if (!display) {
        return <Box sx={{ p: 4, textAlign: "center" }}>
            <Text variant="body2" color="muted">
                <T>Pick a display for the list items to preview this view.</T>
            </Text>
        </Box>;
    }

    return <Box sx={{ position: "absolute", inset: 0, overflow: "auto", pt: 1 }}>
        <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
            {dataFetching && Array.from({ length: 6 }).map((_, index) => (
                <Skeleton key={index} variant="rectangular" height={64} sx={{ borderRadius: 1 }} />
            ))}

            {!dataFetching && data && data.data.map((item: IValues) => {
                const hid = getHid(item._hid);
                return <EntryContextMenu key={hid} actions={listDetail.itemActions} item={item} disabled={disableActions}>
                <div className={entryStyles.contents}>
                <ViewListDetailItem item={item} open={hid === openHid} onOpen={onOpen}>
                    <Display
                        schema={configuration.entity.fields}
                        values={item}
                        layouts={display.layouts}
                        defaultLabelPlacement={display.defaultLabelPlacement}
                    />
                    {listDetail.itemActions && listDetail.itemActions.length > 0 && !disableActions && <Box
                        sx={{ position: "absolute", right: 1, top: 1 }}
                    >
                        <ViewKanbanItemActions actions={listDetail.itemActions} item={item} />
                    </Box>}
                </ViewListDetailItem>
                </div>
                </EntryContextMenu>;
            })}

            {!dataFetching && data && data.data.length === 0 && <Box sx={{ p: 4, textAlign: "center" }}>
                <Text variant="body2" color="muted"><T>No entries</T></Text>
            </Box>}
        </Box>
    </Box>;
}
