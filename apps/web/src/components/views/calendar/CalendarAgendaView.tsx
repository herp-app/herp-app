import type { ReactElement } from "react";
import type { ICalendarOccurrence, ICalendarSetup } from "./calendarTypes";
import type { ICalendarColorItems } from "./calendarEntryText";
import type { ICalendarEntrySetup } from "./CalendarEntry";
import type { ICalendarAgendaEntry } from "./calendarAgenda";
import { useMemo } from "react";
import { Text } from "herp-ui";
import { useT } from "../../translation/Translation";
import { dayLabelOf } from "../time/dayFormat";
import { agendaDaysOf } from "./calendarAgenda";
import { entryColorOf, entryTimeTextOf, entryTitleOf } from "./calendarEntryText";
import CalendarEntry from "./CalendarEntry";
import styles from "./ViewCalendar.module.css";

/**
 * @file The agenda of the calendar (plan 5.4): a list grouped by day, only days with entries. A day
 * shows its all-day entries first, then the timed ones by start. An entry over several days shows on
 * each of its days. The time column says "All day", the time in the display zone, or that the entry
 * goes on from or to another day. The entry itself shows the display of the view, else its title
 * (decision 19). Without entries the agenda says so.
 */

type Props = {
    days: ReadonlyArray<string>;
    occurrences: ReadonlyArray<ICalendarOccurrence>;
    setup: ICalendarSetup;
    entrySetup: ICalendarEntrySetup;
    colorItems?: ICalendarColorItems;
    displayZone: string;
    locale: string;
};

export default function CalendarAgendaView({ days, occurrences, setup, entrySetup, colorItems, displayZone, locale }: Props): ReactElement {
    const t = useT();
    const agenda = useMemo(() => agendaDaysOf(days, occurrences), [days, occurrences]);

    /** The time column of an entry on one day. */
    const timeOf = (entry: ICalendarAgendaEntry, day: string): string => {
        const { occurrence, continuesBefore, continuesAfter } = entry;
        if (occurrence.allDay) return t("All day");
        // an end at 00:00 of the next day ends this day, so it is the end of the day ("24:00")
        const endsAtNextMidnight = !continuesAfter && occurrence.endLocal.slice(0, 10) > day;
        const startsAtMidnight = !continuesBefore && occurrence.startLocal.slice(11, 16) === "00:00";
        if ((continuesBefore || startsAtMidnight) && (continuesAfter || endsAtNextMidnight)) return t("All day");
        const start = continuesBefore ? "" : occurrence.startLocal.slice(11, 16);
        const end = continuesAfter ? "" : endsAtNextMidnight ? "24:00" : occurrence.endLocal.slice(11, 16);
        return `${start}–${end}`;
    };

    if (agenda.length === 0) {
        return <div className={styles.agenda} data-calendar-agenda="">
            <Text variant="body" className={styles.agendaEmpty}>{t("No entries in this time.")}</Text>
        </div>;
    }
    return <div className={styles.agenda} data-calendar-agenda="">
        {agenda.map((day) => {
            const label = dayLabelOf(day.day, locale);
            return <section key={day.day} className={styles.agendaDay} data-calendar-agenda-day={day.day}>
                <Text variant="bodyStrong" className={styles.agendaDayHead}>{`${label.weekday} ${label.date}`}</Text>
                {day.entries.map((entry) => {
                    const { occurrence } = entry;
                    return <div key={`${day.day}-${occurrence.id}`} className={styles.agendaRow}>
                        <CalendarEntry
                            record={occurrence.record}
                            id={occurrence.id}
                            partKey={day.day}
                            hid={occurrence.hid}
                            draggable={false}
                            title={entryTitleOf(setup.title, occurrence.record)}
                            timeText={entryTimeTextOf(occurrence, displayZone, locale)}
                            color={entryColorOf(setup, colorItems, occurrence.record)}
                            variant="line"
                            label={timeOf(entry, day.day)}
                            showDisplay
                            continuesBefore={entry.continuesBefore}
                            continuesAfter={entry.continuesAfter}
                            setup={entrySetup}
                        />
                    </div>;
                })}
            </section>;
        })}
    </div>;
}
