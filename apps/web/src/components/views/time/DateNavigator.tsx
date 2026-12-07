import type { Day } from "herp-times";
import type { ReactElement, ReactNode } from "react";
import { Button, DatePicker, Icon, IconButton, Text, Tooltip } from "herp-ui";
import { useT } from "../../translation/Translation";
import styles from "./DateNavigator.module.css";

/**
 * @file The date navigation of a time view (planner, calendar): one step back, today, one step on,
 * the range of the window and a jump to a date. The view decides what a step is (a week, a month, a
 * day) and gives the translated texts of the step buttons. Extra controls of the view, for example
 * the mode switch of the calendar, come as children after the navigation.
 */

type Props = {
    /** The shown range, already formatted. */
    label: string;
    /** Translated names of the step buttons, e.g. "Previous week". */
    previousLabel: string;
    nextLabel: string;
    /** The day the date jump shows. */
    jumpValue: Day;
    onPrevious: () => void;
    onNext: () => void;
    onToday: () => void;
    onJump: (day: Day) => void;
    children?: ReactNode;
};

export default function DateNavigator(props: Props): ReactElement {
    const { label, previousLabel, nextLabel, jumpValue, onPrevious, onNext, onToday, onJump, children } = props;
    const t = useT();
    return <div className={styles.navigator} data-date-navigator="">
        <Tooltip title={previousLabel}>
            <IconButton size="small" aria-label={previousLabel} onClick={onPrevious}>
                <Icon name="chevron_left" size="md" />
            </IconButton>
        </Tooltip>
        <Button size="small" variant="outlined" onClick={onToday}>{t("Today")}</Button>
        <Tooltip title={nextLabel}>
            <IconButton size="small" aria-label={nextLabel} onClick={onNext}>
                <Icon name="chevron_right" size="md" />
            </IconButton>
        </Tooltip>
        <Text variant="label" className={styles.rangeLabel} data-range="">{label}</Text>
        <div className={styles.jump}>
            <DatePicker
                size="small"
                label={t("Go to date")}
                hideLabel
                value={jumpValue}
                onValueChange={(day) => { if (day) onJump(day); }}
            />
        </div>
        {children}
    </div>;
}
