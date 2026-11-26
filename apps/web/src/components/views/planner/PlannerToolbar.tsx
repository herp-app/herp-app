import type { Day } from "herp-times";
import type { ReactElement } from "react";
import { addDays } from "herp-times";
import { Button, DatePicker, Icon, IconButton, Text, Tooltip } from "herp-ui";
import { useT } from "../../translation/Translation";
import { plannerRangeLabelOf } from "./plannerFormat";
import styles from "./ViewPlanner.module.css";

/**
 * @file The navigation of the planner: one week back, today, one week on, a jump to a date and the
 * range of the window. A step moves the window start by seven days. "Today" forgets the stored
 * start, so the window follows today again. The planner stores every other start per view.
 */

type Props = {
    firstDay: Day;
    /** The last shown day. */
    lastDay: Day;
    onStart: (day: Day | undefined) => void;
    locale: string;
};

export default function PlannerToolbar({ firstDay, lastDay, onStart, locale }: Props): ReactElement {
    const t = useT();
    return <div className={styles.toolbar} data-planner-toolbar="">
        <Tooltip title={t("Previous week")}>
            <IconButton size="small" aria-label={t("Previous week")} onClick={() => onStart(addDays(firstDay, -7))}>
                <Icon name="chevron_left" size="md" />
            </IconButton>
        </Tooltip>
        <Button size="small" variant="outlined" onClick={() => onStart(undefined)}>{t("Today")}</Button>
        <Tooltip title={t("Next week")}>
            <IconButton size="small" aria-label={t("Next week")} onClick={() => onStart(addDays(firstDay, 7))}>
                <Icon name="chevron_right" size="md" />
            </IconButton>
        </Tooltip>
        <Text variant="label" className={styles.rangeLabel} data-range="">{plannerRangeLabelOf(firstDay, lastDay, locale)}</Text>
        <div className={styles.jump}>
            <DatePicker
                size="small"
                label={t("Go to date")}
                hideLabel
                value={firstDay}
                onValueChange={(day) => { if (day) onStart(day); }}
            />
        </div>
    </div>;
}
