import type { IValues, IViewKanban, IViewProps } from "herp-types";
import { enumerationItems } from "herp-types";
import { Box, Skeleton } from "@mui/material"
import React, { useMemo, useRef } from "react";
import Display from "../../displays/Display";
import { useAtomValue, useSetAtom } from "jotai";
import { viewDataAtom, viewConfigAtom, viewDataFetchingAtom, viewQueryAtom, kanbanSetIndexAtom } from "../ViewContext";
import ViewKanbanCard from "./ViewKanbanCard";
import ViewKanbanColumn from "./ViewKanbanColumn";
import ViewKanbanItemActions from "./ViewKanbanItemActions";
import { EntryContextMenu } from "../entryActions";
import entryStyles from "../entryActions.module.css";
import KanbanDndContext from "./KanbanDndContext";
import Axios from "axios";
import Config from "../../../Config";
import { getHid } from "../../../utils/helper";

/**
 * @file Board of the kanban view: one column per configured column value (labelled by its item), with its cards.
 */

type Props = {
    kanban: IViewKanban;
    scrollColumnsSeparately?: boolean;
    orderFieldKey: string
} & IViewProps;

export default function ViewKanbanBoard(props: Props) {
    const { kanban, disableActions, scrollColumnsSeparately, orderFieldKey } = props;
    const data = useAtomValue(viewDataAtom);
    const configuration = useAtomValue(viewConfigAtom);
    const dataFetching = useAtomValue(viewDataFetchingAtom);
    const query = useAtomValue(viewQueryAtom);
    const kanbanSetIndex = useSetAtom(kanbanSetIndexAtom);
    const customOrderMode = !!(query.sort && query.sort[orderFieldKey]);
    const columns: Array<{name: string; label: string}> = Object.entries(enumerationItems(kanban.columns)).map(([name, item]) => ({name, label: item.label}));
    const movingDirection = useRef<{index: number, direction: "up" | "down", column: string}>();
    const columnWidth = 300;

    // the property name of the field storing the related column
    const columnFieldKey = useMemo(() => {
        let val = kanban.columns.name;
        for (const [key, field] of Object.entries(configuration.entity.fields)) {
            if (field.name === kanban.columns.name) {
                val = key;
            }
        }
        return val;
    }, [configuration.entity.fields, kanban.columns.name]);


    const moveCard = (change: {item: IValues, toColumn: string}) => {
        const {item, toColumn} = change;
                kanbanSetIndex({
                    toIndex: movingDirection.current?.column === toColumn ? movingDirection.current.index : undefined,
                    column: toColumn,
                    item: {...item},
                    place: movingDirection.current?.column === toColumn && movingDirection.current.direction === "down" ? "above" : "below",
                });

                Axios.put(`${Config.backend_uri}/views/${configuration._hid}/kanban/card`, {
                    toIndex: movingDirection.current?.column === toColumn ? movingDirection.current.index : undefined,
                    toColumn: toColumn,
                    _hid: item._hid,
                    place: movingDirection.current?.column === toColumn && movingDirection.current.direction === "down" ? "above" : "below",
                }).catch((e) => {
                    console.log("Error on changing card order", e);
                });
    };

    const onMakeSpace = (data: {index: number, direction: "up" | "down", column: string}) => {
        movingDirection.current = data;
    }




    
    return <KanbanDndContext
        moveCard={moveCard}
        onMakeSpace={onMakeSpace}
        orderFieldKey={orderFieldKey}
        columnFieldKey={columnFieldKey}
        customOrderMode={customOrderMode}
    >
    <Box
        sx={{
            overflow: "auto",
            position: "absolute",
            top: 0,
            right: -16,
            bottom: -16,
            left: -16,
        }}
    >
        <Box
            sx={{
                minWidth: columns.length * columnWidth,
                height: scrollColumnsSeparately ? "100%" : "auto",
                paddingLeft: 2,
                paddingRight: 2,
            }}
        >    
            <Box
                sx={{
                    height: "100%",
                    display: "flex",
                }}
            >
                {columns.map(column => {
                    return <ViewKanbanColumn
                        {...props}
                        key={column.name}
                        value={column.name}
                        label={column.label}
                        columnWidth={columnWidth}
                        scrollColumnsSeparately={scrollColumnsSeparately}
                    >
                        {dataFetching && <Box
                            sx={{
                                alignItems: "stretch",
                                flexGrow: 1,
                                display: "flex",
                                height: "100%",
                            }}
                        >
                            <Skeleton 
                                variant="rectangular" 
                                width="100%"
                                height="auto"
                            />
                        </Box>}
                        {!dataFetching && data && data.data.filter(item => item[columnFieldKey] === column.name).map((item: IValues) => {

                            return <React.Fragment key={getHid(item._hid)}>
                                <EntryContextMenu actions={kanban.itemActions} item={item} disabled={disableActions}>
                                <div className={entryStyles.contents}>
                                <ViewKanbanCard
                                    item={item}
                                    column={column.name}
                                    hasActions={!!kanban.itemActions && kanban.itemActions.length > 0 && !disableActions}
                                >
                                            <Display schema={configuration.entity.fields} values={item} layouts={kanban.cardDisplay.layouts} defaultLabelPlacement={kanban.cardDisplay?.defaultLabelPlacement} />
                                            {kanban.itemActions && kanban.itemActions.length > 0 && !disableActions && <Box
                                                sx={{
                                                    position: "absolute",
                                                    right: 1,
                                                    top: 1,
                                                }}
                                            >
                                            <ViewKanbanItemActions
                                                actions={kanban.itemActions}
                                                item={item}
                                            />
                                            </Box>}
                                </ViewKanbanCard>
                                </div>
                                </EntryContextMenu>
                            </React.Fragment>
                        })}
                    </ViewKanbanColumn>
                })}

            </Box>
        </Box>
    </Box>
    </KanbanDndContext>
}

