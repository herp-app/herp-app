import type { CSSProperties, ReactElement } from "react";
import type { IViewDay } from "../time/viewDays";
import type { ICalendarSplit } from "./calendarSplit";
import type { ICalendarOccurrence, ICalendarSetup } from "./calendarTypes";
import type { ICalendarColorItems } from "./calendarEntryText";
import type { ICalendarEntrySetup } from "./CalendarEntry";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Text } from "herp-ui";
import { dayLabelOf } from "../time/dayFormat";
import { placeSegments } from "./calendarOverlap";
import { placeBars } from "./calendarLanes";
import { boxOf, hourHeightOf, msUntilNextMinute, nowMinuteOf, scrollTopOf } from "./calendarGrid";
import { entryColorOf, entryTimeTextOf, entryTitleOf } from "./calendarEntryText";
import { canResize } from "./calendarDrop";
import CalendarEntry from "./CalendarEntry";
import { useElementSize } from "./useElementSize";
import styles from "./ViewCalendar.module.css";

/**
 * @file The time grid of the week, the work week and the day (plan 5.4). On top a row with the day
 * headers and the all-day band: all-day entries and entries of 24 hours and more as bars in lanes
 * (calendarLanes). Below a scroller with the hours on the left and one column per day. The hours
 * from dayStartHour to dayEndHour fill the height of the scroller when it opens (an hour has a
 * minimum height), the rest of the day scrolls. Slot lines are one background per column. A timed
 * entry is a block at its wall minutes, side by side with the entries it overlaps
 * (calendarOverlap). Background entries lie as a band behind the blocks and take no column, an
 * all-day background entry tints its whole day. A line marks now in today's column, it moves once a
 * minute on its own timer, so the grid does not render again.
 */

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
/** A block shows the display of the view from this length on, a shorter one only its title. */
const DISPLAY_MIN_MINUTES = 45;

type Props = {
    days: ReadonlyArray<IViewDay>;
    split: ICalendarSplit;
    setup: ICalendarSetup;
    entrySetup: ICalendarEntrySetup;
    colorItems?: ICalendarColorItems;
    displayZone: string;
    locale: string;
};

export default function CalendarTimeGrid({ days, split, setup, entrySetup, colorItems, displayZone, locale }: Props): ReactElement {
    const scrollerRef = useRef<HTMLDivElement>(null);
    const viewportHeight = useElementSize(scrollerRef).height;
    const hourHeight = hourHeightOf(viewportHeight, setup.dayStartHour, setup.dayEndHour);

    // Opens at the first visible hour: once at mount and once more when the height is first known.
    // A later change of the height (a resize) keeps the place the person scrolled to.
    const scrolledFor = useRef<string>();
    const heightKnown = viewportHeight > 0;
    useLayoutEffect(() => {
        const key = `${setup.dayStartHour}:${heightKnown}`;
        const scroller = scrollerRef.current;
        if (!scroller || scrolledFor.current === key) return;
        scrolledFor.current = key;
        scroller.scrollTop = scrollTopOf(setup.dayStartHour, hourHeight);
    }, [hourHeight, setup.dayStartHour, heightKnown]);

    const dayList = useMemo(() => days.map((day) => day.day), [days]);
    const resizable = canResize(setup.time);
    const textsOf = (occurrence: ICalendarOccurrence) => ({
        title: entryTitleOf(setup.title, occurrence.record),
        timeText: entryTimeTextOf(occurrence, displayZone, locale),
        color: entryColorOf(setup, colorItems, occurrence.record),
    });

    // --- the band: all-day entries and long entries as bars, background ones tint their days ---
    const bars = useMemo(() => placeBars(split.bars.filter((occurrence) => !occurrence.background), dayList), [split.bars, dayList]);
    const backgroundDays = useMemo(() => {
        const tinted = new Map<string, ICalendarOccurrence[]>();
        for (const bar of placeBars(split.bars.filter((occurrence) => occurrence.background), dayList)) {
            for (let index = bar.firstIndex; index <= bar.lastIndex; index++) {
                const day = dayList[index];
                tinted.set(day, [...(tinted.get(day) ?? []), bar.occurrence]);
            }
        }
        return tinted;
    }, [split.bars, dayList]);
    const laneCount = bars.reduce((count, bar) => Math.max(count, bar.lane + 1), 0);
    const columns: CSSProperties = { gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` };

    return <div className={styles.timeGrid} data-calendar-grid="">
        <div className={styles.gridHead}>
            <div className={styles.gutterHead} />
            <div className={styles.headDays} style={columns}>
                {days.map((day) => {
                    const label = dayLabelOf(day.day, locale);
                    return <div
                        key={day.day}
                        className={styles.dayHead}
                        data-today={day.isToday ? "" : undefined}
                        data-past={day.isPast ? "" : undefined}
                        data-week-start={day.startsWeek ? "" : undefined}
                    >
                        <Text variant="caption" className={styles.weekday}>{label.weekday}</Text>
                        <Text variant="bodyStrong">{label.date}</Text>
                    </div>;
                })}
            </div>
        </div>
        <div className={styles.bandRow}>
            <div className={styles.gutterHead} />
            <div
                className={styles.band}
                style={{ ...columns, gridTemplateRows: `repeat(${Math.max(laneCount, 1)}, auto)` }}
                data-calendar-band=""
            >
                {bars.map((bar) => {
                    const texts = textsOf(bar.occurrence);
                    return <CalendarEntry
                        key={bar.occurrence.id}
                        record={bar.occurrence.record}
                        id={bar.occurrence.id}
                        partKey="band"
                        hid={bar.occurrence.hid}
                        title={texts.title}
                        timeText={texts.timeText}
                        color={texts.color}
                        variant="bar"
                        continuesBefore={bar.continuesBefore}
                        continuesAfter={bar.continuesAfter}
                        resizable={resizable && bar.occurrence.allDay && !bar.continuesAfter}
                        style={{ gridColumn: `${bar.firstIndex + 1} / ${bar.lastIndex + 2}`, gridRow: bar.lane + 1 }}
                        setup={entrySetup}
                    />;
                })}
            </div>
        </div>
        <div ref={scrollerRef} className={styles.scroller} data-calendar-scroller="">
            <div className={styles.gridBody} style={{ height: `${24 * hourHeight}px` }}>
                <div className={styles.gutter}>
                    {HOURS.map((hour) => <div key={hour} className={styles.hourLabel} style={{ top: `${hour * hourHeight}px` }}>
                        {hour > 0 && <Text variant="caption">{`${String(hour).padStart(2, "0")}:00`}</Text>}
                    </div>)}
                </div>
                <div className={styles.columns} style={columns}>
                    {days.map((day) => {
                        const segments = split.segments[day.day] ?? [];
                        const placed = placeSegments(segments.filter((segment) => !segment.occurrence.background));
                        const backgroundSegments = segments.filter((segment) => segment.occurrence.background);
                        const allDayBackground = backgroundDays.get(day.day) ?? [];
                        const slotStyle = {
                            "--slot-height": `${(hourHeight * setup.slotMinutes) / 60}px`,
                            "--hour-height": `${hourHeight}px`,
                        } as CSSProperties;
                        return <div
                            key={day.day}
                            className={styles.dayColumn}
                            style={slotStyle}
                            data-calendar-day={day.day}
                            data-today={day.isToday ? "" : undefined}
                            data-past={day.isPast ? "" : undefined}
                            data-week-start={day.startsWeek ? "" : undefined}
                        >
                            {allDayBackground.map((occurrence) => {
                                const texts = textsOf(occurrence);
                                return <div
                                    key={`all-${occurrence.id}`}
                                    className={styles.backgroundDay}
                                    style={texts.color ? { "--entry-color": texts.color } as CSSProperties : undefined}
                                    title={`${texts.title}\n${texts.timeText}`}
                                    data-calendar-background={occurrence.hid}
                                ><span className={styles.backgroundLabel}>{texts.title}</span></div>;
                            })}
                            {backgroundSegments.map((segment) => {
                                const texts = textsOf(segment.occurrence);
                                const box = boxOf(segment.startMinute, segment.endMinute, hourHeight);
                                return <div
                                    key={`bg-${segment.occurrence.id}`}
                                    className={styles.background}
                                    style={{ top: `${box.top}px`, height: `${box.height}px`, ...(texts.color ? { "--entry-color": texts.color } : {}) } as CSSProperties}
                                    title={`${texts.title}\n${texts.timeText}`}
                                    data-calendar-background={segment.occurrence.hid}
                                ><span className={styles.backgroundLabel}>{texts.title}</span></div>;
                            })}
                            {placed.map((segment) => {
                                const texts = textsOf(segment.occurrence);
                                const box = boxOf(segment.startMinute, segment.endMinute, hourHeight);
                                return <CalendarEntry
                                    key={segment.occurrence.id}
                                    record={segment.occurrence.record}
                                    id={segment.occurrence.id}
                                    partKey={day.day}
                                    hid={segment.occurrence.hid}
                                    title={texts.title}
                                    timeText={texts.timeText}
                                    color={texts.color}
                                    variant="block"
                                    showDisplay={segment.endMinute - segment.startMinute >= DISPLAY_MIN_MINUTES}
                                    continuesBefore={segment.continuesBefore}
                                    continuesAfter={segment.continuesAfter}
                                    // the end can only move inside its day (decision 13), so only the last part resizes
                                    resizable={resizable && !segment.continuesAfter && !segment.continuesBefore}
                                    style={{
                                        top: `${box.top}px`,
                                        height: `${box.height}px`,
                                        left: `${(segment.column / segment.columns) * 100}%`,
                                        width: `${(segment.span / segment.columns) * 100}%`,
                                    }}
                                    setup={entrySetup}
                                />;
                            })}
                            {day.isToday && <NowLine displayZone={displayZone} hourHeight={hourHeight} day={day.day} />}
                        </div>;
                    })}
                </div>
            </div>
        </div>
    </div>;
}

/** The line at the current time in today's column. It moves once a minute with its own timer. */
function NowLine({ displayZone, hourHeight, day }: { displayZone: string; hourHeight: number; day: string }): ReactElement | null {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setTimeout(() => setNow(Date.now()), msUntilNextMinute(now));
        return () => clearTimeout(timer);
    }, [now]);
    const position = nowMinuteOf(new Date(now), displayZone);
    if (position.day !== day) return null;
    return <div className={styles.nowLine} style={{ top: `${(position.minute / 60) * hourHeight}px` }} data-calendar-now="" />;
}
