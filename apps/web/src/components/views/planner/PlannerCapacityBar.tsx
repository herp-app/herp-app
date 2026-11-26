import type { ReactElement } from "react";
import type { ICapacityLoad } from "./plannerLayout";
import { Icon, Skeleton, Text, Tooltip } from "herp-ui";
import { useT } from "../../translation/Translation";
import styles from "./ViewPlanner.module.css";

/**
 * @file The bar of one capacity in a day header: the label, the bar and "sum / limit". Over 100 %
 * the bar turns red, a drop stays allowed. Without a limit the day shows only the sum and no bar
 * fill. While a live filter or a search text is active the sum counts only the shown cards, so the
 * bar carries a filter mark (decision D5). While the limits of the capacity load, the value is a
 * skeleton.
 */

type Props = {
    label: string;
    load: ICapacityLoad;
    /** A live filter or a search text is active. */
    filtered: boolean;
    /** The limits of this capacity still load. */
    loading?: boolean;
};

/** A number as short text, at most two decimals. */
function numberText(value: number): string {
    return String(Math.round(value * 100) / 100);
}

export default function PlannerCapacityBar({ label, load, filtered, loading = false }: Props): ReactElement {
    const t = useT();
    const percent = load.ratio !== undefined ? Math.min(100, Math.max(0, load.ratio * 100)) : load.limit !== undefined && load.sum > 0 ? 100 : 0;
    return <div
        className={styles.capacity}
        data-capacity={label}
        data-over={load.over ? "" : undefined}
        data-filtered={filtered ? "" : undefined}
        data-loading={loading ? "" : undefined}
    >
        <Text variant="caption" color="muted" noWrap>{label}</Text>
        <div className={styles.bar}>
            {load.limit !== undefined && !loading && <div className={styles.barFill} style={{ width: `${percent}%` }} />}
        </div>
        {loading
            ? <Skeleton width={48} />
            : <Text variant="caption" className={styles.capacityValue}>
                {filtered && <Tooltip title={t("Filtered: the sum counts only the cards shown")}>
                    <span data-filter-mark=""><Icon name="filter_alt" size="sm" /></span>
                </Tooltip>}
                <span data-value="">{load.limit !== undefined ? `${numberText(load.sum)} / ${numberText(load.limit)}` : numberText(load.sum)}</span>
            </Text>}
    </div>;
}
