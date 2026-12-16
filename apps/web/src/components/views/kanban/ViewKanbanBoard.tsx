import type { IValues, IViewKanban, IViewProps } from "herp-types";
import { enumerationItems } from "herp-types";
import { Skeleton } from "herp-ui";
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
import styles from "./ViewKanbanBoard.module.css";

/**
 * @file Board of the kanban view: one column per configured column value (labelled by its item), with its cards.
 * It fills its parent and scrolls inside it (`fill`, a tab's page), or stays in the flow, grows with
 * its cards and scrolls only sideways (embedded).
 */

type Props = {
    kanban: IViewKanban;
    scrollColumnsSeparately?: boolean;
    orderFieldKey: string;
    /** Fill the positioned parent and scroll inside it. Without, the board grows with its cards. */
    fill?: boolean;
} & IViewProps;

export default function ViewKanbanBoard(props: Props) {
    const { kanban, disableActions, scrollColumnsSeparately, orderFieldKey, fill = false } = props;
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
    <div className={styles.scroll} data-layout={fill ? "fill" : "flow"}>
        <div
            className={styles.track}
            data-scroll-columns={scrollColumnsSeparately ? "" : undefined}
            style={{ minWidth: columns.length * columnWidth }}
        >
            <div className={styles.columns}>
                {columns.map(column => {
                    return <ViewKanbanColumn
                        {...props}
                        key={column.name}
                        value={column.name}
                        label={column.label}
                        columnWidth={columnWidth}
                        scrollColumnsSeparately={scrollColumnsSeparately}
                    >
                        {dataFetching && <div className={styles.loading}>
                            <Skeleton
                                variant="rectangular"
                                width="100%"
                                height="auto"
                            />
                        </div>}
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
                                            {kanban.itemActions && kanban.itemActions.length > 0 && !disableActions && <div className={styles.itemActions}>
                                            <ViewKanbanItemActions
                                                actions={kanban.itemActions}
                                                item={item}
                                            />
                                            </div>}
                                </ViewKanbanCard>
                                </div>
                                </EntryContextMenu>
                            </React.Fragment>
                        })}
                    </ViewKanbanColumn>
                })}

            </div>
        </div>
    </div>
    </KanbanDndContext>
}

