import type { IField, IValues } from "herp-types";
import type { ReactElement } from "react";
import type { IPlannerDay } from "./plannerDays";
import type { ICapacityLoad } from "./plannerLayout";
import type { IPlannerCardSetup } from "./PlannerCard";
import type { PlannerDropData } from "./insertionIndex";
import { useMemo } from "react";
import { useDroppable } from "@dnd-kit/core";
import { Skeleton, Text } from "herp-ui";
import { useT } from "../../translation/Translation";
import { getHid } from "../../../utils/helper";
import { layoutDay, sumOf } from "./plannerLayout";
import { plannerDayLabelOf } from "./plannerFormat";
import PlannerCapacityBar from "./PlannerCapacityBar";
import PlannerCard from "./PlannerCard";
import PlannerGroup from "./PlannerGroup";
import { lineIndexOf, usePlannerDndState, withInsertLine } from "./PlannerDndContext";
import styles from "./ViewPlanner.module.css";

/**
 * @file One day of the planner: a column with a sticky header (weekday, date and one bar per
 * capacity) and its cards in rank order. Cards with the same group value form a group, which sits
 * at the place of its smallest rank. A day with more records than one request returns shows a hint
 * to narrow the filter. The day next to hidden days (a hidden weekend) shows the count of their
 * cards in its header, as a text only. The column marks the start of a week, today and the past as data
 * attributes, the CSS draws them. The day is a drop target. While a drag is over it, the column is
 * marked and an insertion line shows where the drop lands among the entries of the day.
 */

/** A capacity as a day shows it. */
export interface IPlannerDayCapacity {
    key: string;
    label: string;
    /** The key of the sum field in the records. */
    sumKey: string;
    load: ICapacityLoad;
    loading: boolean;
}

type Props = {
    day: IPlannerDay;
    records: ReadonlyArray<IValues>;
    keys: { rankKey: string; groupKey?: string };
    capacities: ReadonlyArray<IPlannerDayCapacity>;
    filtered: boolean;
    /** The cards of this day are cut, there are more than one request returns. */
    overflow: boolean;
    /** The records are not there yet. */
    loading: boolean;
    groupField?: IField;
    collapsed: ReadonlySet<string>;
    onToggleGroup: (key: string) => void;
    cardSetup: IPlannerCardSetup;
    locale: string;
    /** The cards on hidden days next to this day. They show nowhere else. */
    hiddenCount?: number;
};

export default function PlannerDay(props: Props): ReactElement {
    const { day, records, keys, capacities, filtered, overflow, loading, groupField, collapsed, onToggleGroup, cardSetup, locale, hiddenCount = 0 } = props;
    const t = useT();
    const label = plannerDayLabelOf(day.day, locale);
    const entries = useMemo(() => layoutDay(records, keys), [records, keys]);
    const first = capacities[0];
    const dnd = usePlannerDndState();
    const dropData: PlannerDropData = { type: "day", day: day.day };
    const droppable = useDroppable({ id: `day:${day.day}`, data: dropData });
    const line = <div key="insert-line" className={styles.insertLine} data-insert-line="" />;

    return <section
        ref={droppable.setNodeRef}
        className={styles.day}
        data-drop-over={droppable.isOver ? "" : undefined}
        data-planner-day={day.day}
        data-today={day.isToday ? "" : undefined}
        data-past={day.isPast ? "" : undefined}
        data-week-start={day.startsWeek ? "" : undefined}
    >
        <header className={styles.dayHeader}>
            <div className={styles.dayTitle}>
                <Text variant="label" component="span">{label.weekday}</Text>
                <Text variant="caption" component="span">{label.date}</Text>
            </div>
            {capacities.map((capacity) => <PlannerCapacityBar
                key={capacity.key}
                label={capacity.label}
                load={capacity.load}
                filtered={filtered}
                loading={capacity.loading}
            />)}
            {hiddenCount > 0 && <Text variant="caption" color="muted" component="span" data-hidden-count={hiddenCount}>
                {t("$count {{d($count = 1 >> card; >> cards)}} on hidden days", { $count: hiddenCount })}
            </Text>}
        </header>
        <div className={styles.dayCards} data-planner-list="">
            {overflow && <Text variant="caption" color="warning" className={styles.overflow} data-overflow="">
                {t("More records on this day than the planner can show. Narrow the filter.")}
            </Text>}
            {loading && records.length === 0 && <Skeleton variant="rounded" height={64} data-day-loading="" />}
            {withInsertLine(entries.map((entry) => entry.kind === "group"
                ? {
                    key: `group:${entry.key}`,
                    hids: entry.cards.map((record) => getHid(record._hid)),
                    node: <PlannerGroup
                        key={`group:${entry.key}`}
                        group={entry}
                        day={day.day}
                        groupField={groupField}
                        firstSum={first ? { label: first.label, sum: sumOf(entry.cards, first.sumKey) } : undefined}
                        collapsed={collapsed.has(entry.key)}
                        onToggle={onToggleGroup}
                        cardSetup={cardSetup}
                    />,
                }
                : {
                    key: getHid(entry.record._hid),
                    hids: [getHid(entry.record._hid)],
                    node: <PlannerCard key={getHid(entry.record._hid)} record={entry.record} setup={cardSetup} />,
                }), lineIndexOf(dnd, { kind: "day", day: day.day }), dnd.dragged, line)}
        </div>
    </section>;
}
