import type { IField, IValues } from "herp-types";
import type { Day } from "herp-times";
import type { ReactElement } from "react";
import type { IPlannerGroupEntry } from "./plannerLayout";
import type { IPlannerCardSetup } from "./PlannerCard";
import type { PlannerDragData, PlannerDropData } from "./insertionIndex";
import { useRef } from "react";
import { useDroppable } from "@dnd-kit/core";
import { Icon, IconButton, Text } from "herp-ui";
import FieldDisplay from "../../fields/FieldDisplay";
import { getHid } from "../../../utils/helper";
import { useT } from "../../translation/Translation";
import PlannerCard from "./PlannerCard";
import { lineIndexOf, usePlannerDndState, withInsertLine } from "./PlannerDndContext";
import PlannerDragHandle, { usePlannerDragStart } from "./PlannerDragHandle";
import styles from "./ViewPlanner.module.css";

/**
 * @file A group of cards in a planner day: the cards of the day with the same value of the group
 * field. The header shows the value through the display widget of the field, the number of cards
 * and the sum of the first capacity. A group can be collapsed. The planner remembers it per group
 * value, so the group is collapsed on every day.
 *
 * The header drags all cards of the group in this day, its grip shows that. The collapse button and
 * a link in the value do not start a drag, on touch only the grip does (PlannerDragHandle). The
 * group is a drop target for a card of the same group value, which then lands among the group's
 * cards (with an insertion line). The group is one entry of its day, its cards are the entries of
 * its own list.
 */

/** How a group value shows: no label, only the value. */
const VALUE_DISPLAY = { _hid: "", displayLabel: "disable" as const, hideItemLabels: true };

type Props = {
    group: IPlannerGroupEntry<IValues>;
    /** The day the group is in. */
    day: Day;
    /** The group field, when the planner has its loaded object. Else the value shows as text. */
    groupField?: IField;
    /** The sum of the first capacity over the cards of the group. */
    firstSum?: { label: string; sum: number };
    collapsed: boolean;
    onToggle: (key: string) => void;
    cardSetup: IPlannerCardSetup;
};

export default function PlannerGroup({ group, day, groupField, firstSum, collapsed, onToggle, cardSetup }: Props): ReactElement {
    const t = useT();
    const dnd = usePlannerDndState();
    const hids = group.cards.map((record) => getHid(record._hid));
    const dragData: PlannerDragData = { type: "group", hids, groupKey: group.key };
    const dropData: PlannerDropData = { type: "group", day, groupKey: group.key };
    const canDrag = dnd.enabled && !cardSetup.disableActions;
    const groupRef = useRef<HTMLDivElement | null>(null);
    const dragStart = usePlannerDragStart();
    const droppable = useDroppable({ id: `drop-group:${day}:${group.key}`, data: dropData });
    const dragging = hids.length > 0 && hids.every((hid) => dnd.dragged?.has(hid));
    const line = <div key="insert-line" className={styles.insertLine} data-insert-line="" />;

    return <div
        ref={(node) => {
            groupRef.current = node;
            droppable.setNodeRef(node);
        }}
        className={styles.group}
        data-planner-group={group.key}
        data-planner-entry=""
        data-entry-hids={hids.join(" ")}
        data-collapsed={collapsed ? "" : undefined}
        data-dragging={dragging ? "" : undefined}
        data-drop-over={droppable.isOver ? "" : undefined}
    >
        <div className={styles.groupHeader} data-draggable={canDrag ? "" : undefined} onPointerDown={dragStart.onPointerDown}>
            {canDrag && <PlannerDragHandle id={`group:${day}:${group.key}`} data={dragData} nodeRef={groupRef} startRef={dragStart.startRef} className={styles.groupHandle} />}
            <IconButton
                size="small"
                aria-label={collapsed ? t("Open group") : t("Collapse group")}
                aria-expanded={!collapsed}
                onClick={() => onToggle(group.key)}
            >
                <Icon name={collapsed ? "chevron_right" : "expand_more"} size="md" />
            </IconButton>
            <div className={styles.groupValue}>
                {groupField
                    ? <FieldDisplay value={group.value} field={groupField} display={VALUE_DISPLAY} />
                    : <Text variant="label" noWrap>{group.key}</Text>}
            </div>
            <Text variant="caption" color="muted" data-group-count="">({group.cards.length})</Text>
            {firstSum && <Text variant="caption" color="muted" data-group-sum="">{String(Math.round(firstSum.sum * 100) / 100)}</Text>}
        </div>
        {!collapsed && <div className={styles.groupCards} data-planner-list="">
            {withInsertLine(
                group.cards.map((record) => {
                    const hid = getHid(record._hid);
                    return { key: hid, hids: [hid], node: <PlannerCard key={hid} record={record} setup={cardSetup} /> };
                }),
                lineIndexOf(dnd, { kind: "group", day, groupKey: group.key }),
                dnd.dragged,
                line,
            )}
        </div>}
    </div>;
}
