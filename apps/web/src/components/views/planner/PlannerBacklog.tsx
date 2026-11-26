import type { IValues } from "herp-types";
import type { ReactElement } from "react";
import type { IPlannerCardSetup } from "./PlannerCard";
import type { PlannerDropData } from "./insertionIndex";
import { useState } from "react";
import { useDroppable } from "@dnd-kit/core";
import { Button, Icon, IconButton, Skeleton, Text } from "herp-ui";
import { useT } from "../../translation/Translation";
import { getHid } from "../../../utils/helper";
import PlannerCard from "./PlannerCard";
import { lineIndexOf, usePlannerDndState, withInsertLine } from "./PlannerDndContext";
import styles from "./ViewPlanner.module.css";

/**
 * @file The backlog of the planner: the records without a day, in the backlog order, with their
 * number and "load more" while the server has more. It sits left of the days, outside their
 * scroller, so it stays when the days scroll sideways. On a narrow planner it is a block on top,
 * and its toggle (only shown there, see the CSS) collapses it. The backlog is a drop target. It
 * shows an insertion line only when it is in rank order, a backlog with its own sort keeps the rank.
 */

type Props = {
    records: ReadonlyArray<IValues>;
    total: number;
    hasMore: boolean;
    onLoadMore: () => void;
    /** The records are not there yet. */
    loading: boolean;
    /** The backlog shows the rank order, so a drop lands between two cards. */
    byRank: boolean;
    cardSetup: IPlannerCardSetup;
};

const DROP_DATA: PlannerDropData = { type: "backlog" };

export default function PlannerBacklog({ records, total, hasMore, onLoadMore, loading, byRank, cardSetup }: Props): ReactElement {
    const t = useT();
    const [collapsed, setCollapsed] = useState(false);
    const dnd = usePlannerDndState();
    const droppable = useDroppable({ id: "backlog", data: DROP_DATA });
    const line = <div key="insert-line" className={styles.insertLine} data-insert-line="" />;
    return <aside
        ref={droppable.setNodeRef}
        className={styles.backlog}
        data-planner-backlog=""
        data-collapsed={collapsed ? "" : undefined}
        data-drop-over={droppable.isOver ? "" : undefined}
    >
        <div className={styles.backlogHeader}>
            <IconButton
                size="small"
                className={styles.backlogToggle}
                aria-label={collapsed ? t("Open backlog") : t("Collapse backlog")}
                aria-expanded={!collapsed}
                onClick={() => setCollapsed((value) => !value)}
            >
                <Icon name={collapsed ? "chevron_right" : "expand_more"} size="md" />
            </IconButton>
            <Text variant="heading" component="h2">{t("Backlog")}</Text>
            <Text variant="caption" color="muted" data-backlog-total="">({total})</Text>
        </div>
        <div className={styles.backlogBody} data-planner-list="">
            {loading && records.length === 0 && <Skeleton variant="rounded" height={64} data-backlog-loading="" />}
            {withInsertLine(
                records.map((record) => {
                    const hid = getHid(record._hid);
                    return { key: hid, hids: [hid], node: <PlannerCard key={hid} record={record} setup={cardSetup} /> };
                }),
                byRank ? lineIndexOf(dnd, { kind: "backlog" }) : undefined,
                dnd.dragged,
                line,
            )}
            {hasMore && <Button size="small" onClick={onLoadMore}>{t("Load more")}</Button>}
        </div>
    </aside>;
}
