import type { CSSProperties, ReactElement } from "react";
import type { Day } from "herp-times";
import type { IViewDay } from "../time/viewDays";
import type { ICalendarOccurrence, ICalendarSetup } from "./calendarTypes";
import type { ICalendarColorItems } from "./calendarEntryText";
import type { ICalendarEntrySetup } from "./CalendarEntry";
import type { ICalendarMonthWeek } from "./calendarMonth";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Popover, Text } from "herp-ui";
import { useT } from "../../translation/Translation";
import { dayLabelOf } from "../time/dayFormat";
import { daySpanOf, layoutMonthWeek, monthWeeksOf } from "./calendarMonth";
import { entryColorOf, entryTimeTextOf, entryTitleOf } from "./calendarEntryText";
import { canResize } from "./calendarDrop";
import CalendarEntry from "./CalendarEntry";
import { useElementSize } from "./useElementSize";
import styles from "./ViewCalendar.module.css";

/**
 * @file The month of the calendar (plan 5.4): always six rows of weeks (hidden weekends leave out
 * their columns). All-day entries and entries over several days are bars over the days of a row,
 * packed in lanes (calendarMonth). A timed entry of one day is a line "09:00 Title" with the colour
 * dot. A day that has more entries than its cell can show gets "+N more", which opens a popover with
 * every entry of that day. Days outside the month are dimmed, today is marked. The number of text
 * rows a cell can show comes from the height of a row.
 */

/** The height of one text row of a cell (a bar or a line) and of the day number on top, in px. */
const LINE_HEIGHT = 22;
const DAY_NUMBER_HEIGHT = 24;
/** The rows a cell shows while the height is not known yet (jsdom, the first frame). */
const DEFAULT_ROWS = 4;

type Props = {
    days: ReadonlyArray<IViewDay>;
    /** The month of the anchor, "YYYY-MM". Days of other months are dimmed. */
    month: string;
    occurrences: ReadonlyArray<ICalendarOccurrence>;
    setup: ICalendarSetup;
    entrySetup: ICalendarEntrySetup;
    colorItems?: ICalendarColorItems;
    displayZone: string;
    locale: string;
};

export default function CalendarMonthView({ days, month, occurrences, setup, entrySetup, colorItems, displayZone, locale }: Props): ReactElement {
    const gridRef = useRef<HTMLDivElement>(null);
    const { height } = useElementSize(gridRef);
    const weeks = useMemo(() => monthWeeksOf(days, occurrences), [days, occurrences]);
    // six rows share the height, each row keeps one text row for the day number
    const rows = height > 0 ? Math.max(2, Math.floor((height / Math.max(weeks.length, 1) - DAY_NUMBER_HEIGHT) / LINE_HEIGHT)) : DEFAULT_ROWS;
    const columns = weeks[0]?.days.length ?? 7;
    const headDays = weeks[0]?.days ?? [];

    return <div className={styles.month} data-calendar-month="">
        <div className={styles.monthHead} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
            {headDays.map((day) => <Text key={day} variant="caption" className={styles.weekday}>{dayLabelOf(day, locale).weekday}</Text>)}
        </div>
        <div ref={gridRef} className={styles.monthGrid}>
            {weeks.map((week) => <MonthWeek
                key={week.days[0]}
                week={week}
                rows={rows}
                days={days}
                month={month}
                setup={setup}
                entrySetup={entrySetup}
                colorItems={colorItems}
                displayZone={displayZone}
                locale={locale}
            />)}
        </div>
    </div>;
}

type WeekProps = {
    week: ICalendarMonthWeek;
    rows: number;
    days: ReadonlyArray<IViewDay>;
    month: string;
    setup: ICalendarSetup;
    entrySetup: ICalendarEntrySetup;
    colorItems?: ICalendarColorItems;
    displayZone: string;
    locale: string;
};

function MonthWeek({ week, rows, days, month, setup, entrySetup, colorItems, displayZone, locale }: WeekProps): ReactElement {
    const t = useT();
    const layout = useMemo(() => layoutMonthWeek(week, rows), [week, rows]);
    const dayInfo = useMemo(() => new Map(days.map((day) => [day.day, day])), [days]);
    const [more, setMore] = useState<{ day: Day; anchor: HTMLElement } | undefined>(undefined);
    const textsOf = (occurrence: ICalendarOccurrence) => ({
        title: entryTitleOf(setup.title, occurrence.record),
        timeText: entryTimeTextOf(occurrence, displayZone, locale),
        color: entryColorOf(setup, colorItems, occurrence.record),
    });
    const gridStyle: CSSProperties = {
        gridTemplateColumns: `repeat(${week.days.length}, minmax(0, 1fr))`,
        // the last track takes the rest of the row, so the cells reach its bottom
        gridTemplateRows: `${DAY_NUMBER_HEIGHT}px repeat(${rows}, ${LINE_HEIGHT}px) minmax(0, 1fr)`,
    };

    // an entry over several days is a bar also in the list of "+N more", so it shows no start time on a later day
    const isBar = (occurrence: ICalendarOccurrence): boolean => {
        if (occurrence.allDay) return true;
        const span = daySpanOf(occurrence);
        return span.firstDay !== span.lastDay;
    };
    // The list of "+N more" closes when its day fits again (a refetch, a taller grid), its button is gone then.
    const moreFits = more !== undefined && (layout.cells[more.day]?.hidden ?? 0) === 0;
    useEffect(() => {
        if (moreFits) setMore(undefined);
    }, [moreFits]);

    // a line in the cell drags to another day, a line in the "+N more" list does not (it is not over the grid)
    const lineOf = (occurrence: ICalendarOccurrence, key: string, draggable = true) => {
        const texts = textsOf(occurrence);
        return <CalendarEntry
            key={key}
            record={occurrence.record}
            id={occurrence.id}
            partKey={key}
            hid={occurrence.hid}
            draggable={draggable}
            title={texts.title}
            timeText={texts.timeText}
            color={texts.color}
            variant={isBar(occurrence) ? "bar" : "line"}
            label={isBar(occurrence) ? undefined : occurrence.startLocal.slice(11, 16)}
            setup={entrySetup}
        />;
    };

    return <div className={styles.monthWeek} style={gridStyle}>
        {week.days.map((day, index) => {
            const info = dayInfo.get(day);
            const tinted = week.backgroundDays[day] ?? [];
            return <div
                key={`cell-${day}`}
                className={styles.monthCell}
                style={{ gridColumn: index + 1, gridRow: "1 / -1", ...(tinted[0] ? { "--entry-color": textsOf(tinted[0]).color } : {}) } as CSSProperties}
                data-calendar-month-day={day}
                data-outside={day.slice(0, 7) !== month ? "" : undefined}
                data-today={info?.isToday ? "" : undefined}
                data-background={tinted.length > 0 ? "" : undefined}
            >
                <Text variant="caption" className={styles.monthDayNumber}>{Number(day.slice(8, 10))}</Text>
                {layout.cells[day]?.items.map((occurrence, row) => <div key={occurrence.id} className={styles.monthLine} style={{ top: `${DAY_NUMBER_HEIGHT + (layout.barRows + row) * LINE_HEIGHT}px` }}>
                    {lineOf(occurrence, occurrence.id)}
                </div>)}
                {(layout.cells[day]?.hidden ?? 0) > 0 && <div className={styles.monthLine} style={{ top: `${DAY_NUMBER_HEIGHT + (rows - 1) * LINE_HEIGHT}px` }}>
                    <Button
                        size="small"
                        variant="text"
                        className={styles.more}
                        onClick={(event) => setMore({ day, anchor: event.currentTarget.closest<HTMLElement>("[data-calendar-month-day]") ?? event.currentTarget })}
                    >{t("+$count more", { $count: layout.cells[day].hidden })}</Button>
                </div>}
            </div>;
        })}
        {layout.bars.map((bar) => <div
            key={`bar-${bar.occurrence.id}-${bar.firstIndex}`}
            className={styles.monthBar}
            style={{ gridColumn: `${bar.firstIndex + 1} / ${bar.lastIndex + 2}`, gridRow: bar.lane + 2 }}
            data-calendar-month-bar={bar.occurrence.hid}
        >
            {(() => {
                const texts = textsOf(bar.occurrence);
                return <CalendarEntry
                    record={bar.occurrence.record}
                    id={bar.occurrence.id}
                    partKey={`${week.days[0]}-bar`}
                    hid={bar.occurrence.hid}
                    title={texts.title}
                    timeText={texts.timeText}
                    color={texts.color}
                    variant="bar"
                    continuesBefore={bar.continuesBefore}
                    continuesAfter={bar.continuesAfter}
                    resizable={canResize(setup.time) && bar.occurrence.allDay && !bar.continuesAfter}
                    setup={entrySetup}
                />;
            })()}
        </div>)}
        {more && !moreFits && <Popover
            open
            anchorEl={more.anchor}
            onClose={() => setMore(undefined)}
            placement="bottom-start"
            aria-label={dayLabelOf(more.day, locale).date}
            className={styles.morePanel}
        >
            <div className={styles.moreContent}>
                <Text variant="bodyStrong">{`${dayLabelOf(more.day, locale).weekday} ${dayLabelOf(more.day, locale).date}`}</Text>
                {(layout.cells[more.day]?.all ?? []).map((occurrence) => lineOf(occurrence, `more-${occurrence.id}`, false))}
            </div>
        </Popover>}
    </div>;
}
