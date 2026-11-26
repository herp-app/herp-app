import * as React from "react";
import { DateFormatter } from "@internationalized/date";
import {
    Button as AriaButton,
    CalendarCell,
    CalendarGrid,
    CalendarYearPicker,
    ListBox,
    ListBoxItem,
    useLocale,
    type CalendarRenderProps,
} from "react-aria-components";
import { Icon } from "../Icon/Icon";
import styles from "./DatePicker.module.css";

/**
 * @file The content of the calendar popup shared by DatePicker and DateTimePicker: the header and
 * either the days or the year grid. The month heading is a button that switches to a grid of years
 * (as MUI's year view, a year picked goes back to its days, the month kept), previous / next beside
 * it. Internal, not exported from the package.
 */

/** Years shown in the year grid: a century around the shown year (MUI shows 1900–2099). */
const VISIBLE_YEARS = 101;

export function CalendarBody(props: { state: CalendarRenderProps["state"]; chooseYearLabel: string }) {
    const { state, chooseYearLabel } = props;
    const { locale } = useLocale();
    const [view, setView] = React.useState<"day" | "year">("day");
    const yearsRef = React.useRef<HTMLDivElement>(null);
    // The years open on the shown one, centred, not on the first of the century.
    React.useEffect(() => {
        if (view === "year") {
            yearsRef.current?.querySelector<HTMLElement>("[aria-selected=true]")?.scrollIntoView?.({ block: "center" });
        }
    }, [view]);
    const title = React.useMemo(
        () => new DateFormatter(locale, { month: "long", year: "numeric", timeZone: state.timeZone })
            .format(state.visibleRange.start.toDate(state.timeZone)),
        [locale, state.timeZone, state.visibleRange.start],
    );

    return (
        <>
            <header className={styles.calendarHeader}>
                {/* `slot={null}`: not one of the calendar's previous / next buttons. */}
                <AriaButton
                    slot={null}
                    className={styles.titleButton}
                    aria-label={`${title}, ${chooseYearLabel}`}
                    aria-expanded={view === "year"}
                    onPress={() => setView(view === "day" ? "year" : "day")}
                >
                    {title}
                    <Icon name="arrow_drop_down" size="md" className={styles.titleIcon} />
                </AriaButton>
                {view === "day" && (
                    <>
                        <AriaButton slot="previous" className={styles.navButton}><Icon name="chevron_left" size="md" /></AriaButton>
                        <AriaButton slot="next" className={styles.navButton}><Icon name="chevron_right" size="md" /></AriaButton>
                    </>
                )}
            </header>
            {view === "day"
                ? (
                    <CalendarGrid className={styles.grid}>
                        {(date) => <CalendarCell date={date} className={styles.day} />}
                    </CalendarGrid>
                )
                : (
                    <CalendarYearPicker visibleYears={VISIBLE_YEARS}>
                        {({ "aria-label": ariaLabel, value, onChange, items }) => (
                            <ListBox
                                ref={yearsRef}
                                aria-label={ariaLabel}
                                className={styles.years}
                                layout="grid"
                                selectionMode="single"
                                selectedKeys={[value]}
                                autoFocus
                                items={items}
                                onSelectionChange={(keys) => {
                                    // A press on the shown year deselects it: then only go back to the days.
                                    const next = keys === "all" ? undefined : [...keys][0];
                                    if (next !== undefined) {
                                        onChange(next);
                                    }
                                    setView("day");
                                }}
                            >
                                {(item) => <ListBoxItem id={item.id} textValue={item.formatted} className={styles.year}>{item.formatted}</ListBoxItem>}
                            </ListBox>
                        )}
                    </CalendarYearPicker>
                )}
        </>
    );
}
