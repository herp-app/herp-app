import type { CalendarMode, IDisplay, IForm, IValues, IView, IViewCalendar } from "herp-types";
import type { ReactElement } from "react";
import type { ViewComponentProps } from "../viewTypeComponents";
import type { ICalendarOccurrence, ICalendarSetup } from "./calendarTypes";
import type { ICalendarColorItems } from "./calendarEntryText";
import type { ICalendarEntrySetup } from "./CalendarEntry";
import { useEffect, useMemo, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { Alert, LinearProgress, Skeleton, ToggleGroup } from "herp-ui";
import { useT } from "../../translation/Translation";
import { getHid } from "../../../utils/helper";
import { isQuietError } from "../../../utils/quietStatuses";
import { useKnownDisplayTimeZone } from "../../../utils/displayTimeZone";
import ViewFilter from "../viewFilter/ViewFilter";
import ViewSelectionBar from "../viewSelection/ViewSelectionBar";
import ViewSelectionToggle from "../viewSelection/ViewSelectionToggle";
import RecordRail from "../recordRail/RecordRail";
import RecordRailStrip from "../recordRail/RecordRailStrip";
import { viewDataAtom, viewSelectedAtom, viewSelectionAtom } from "../ViewContext";
import DateNavigator from "../time/DateNavigator";
import { browserLocale } from "../time/dayFormat";
import { useToday } from "../time/useToday";
import { calendarSetupOf } from "./calendarSetup";
import { calendarDaysOf, calendarRangeLabelOf, calendarStep } from "./calendarDays";
import { occurrencesOf } from "./calendarOccurrences";
import { splitOccurrences } from "./calendarSplit";
import { useCalendarStorage } from "./calendarStorage";
import { useCalendarRecords } from "./useCalendarRecords";
import CalendarTimeGrid from "./CalendarTimeGrid";
import targetStyles from "../../../ui/section/PageAreaTargets.module.css";
import styles from "./ViewCalendar.module.css";

/**
 * @file The calendar view (plan 5, stage F1). It shows the records of the view's entity in a week,
 * a work week or a day, at their time in the display zone (the month and the agenda follow in F2,
 * drag, resize and create in F3). The calendar loads its records itself (ownLoading) with the query
 * the view provider resolved (useCalendarRecords). Nothing draws or loads before the display zone is
 * known, so no entry jumps (decision 18). The mode and the shown day are remembered per view. A
 * click opens the entry in the record rail with the edit form and the item actions, like the kanban
 * and the planner. The shown records go into viewDataAtom, so "select all on this page" selects them.
 * A thin bar shows while entries load, a hint says when a day has more entries than one request
 * returns.
 */

/** The modes this stage can draw, in the order of the switch. */
const GRID_MODES: ReadonlyArray<CalendarMode> = ["week", "workWeek", "day"];

const MODE_LABELS: Record<CalendarMode, string> = {
    month: "Month",
    week: "Week",
    workWeek: "Work week",
    day: "Day",
    agenda: "Agenda",
};

/** The texts of the step buttons of a mode. */
const STEP_LABELS: Record<CalendarMode, [string, string]> = {
    month: ["Previous month", "Next month"],
    week: ["Previous week", "Next week"],
    workWeek: ["Previous week", "Next week"],
    day: ["Previous day", "Next day"],
    agenda: ["Previous month", "Next month"],
};

export default function ViewCalendar({ view, disableActions }: ViewComponentProps): ReactElement {
    const t = useT();
    const calendar = view.viewType?.calendar;
    const setup = useMemo(() => calendarSetupOf(view.entity, calendar), [view.entity, calendar]);
    if (!calendar?.time || !setup) {
        return <CalendarNotice>{t("This calendar is not set up yet. It needs the field of its time.")}</CalendarNotice>;
    }
    return <CalendarView view={view} calendar={calendar} setup={setup} disableActions={disableActions} />;
}

function CalendarNotice({ children }: { children: string }): ReactElement {
    return <div className={styles.notice}>
        <Alert severity="info" variant="outlined">{children}</Alert>
    </div>;
}

/** A display or a form the calendar can use. A plain hid is not loaded yet. */
function isLoaded<T>(value: unknown): value is T {
    return !!value && typeof value === "object";
}

/** The items of the colour field, when the view colours by an enumeration. */
function colorItemsOf(calendar: IViewCalendar): ICalendarColorItems | undefined {
    const field = calendar.color?.field as { items?: unknown } | undefined;
    return field && typeof field === "object" && field.items && typeof field.items === "object"
        ? field.items as ICalendarColorItems
        : undefined;
}

type CalendarViewProps = {
    view: IView;
    calendar: IViewCalendar;
    setup: ICalendarSetup;
    disableActions?: boolean;
};

const NO_RECORDS: IValues[] = [];

function CalendarView({ view, calendar, setup, disableActions }: CalendarViewProps): ReactElement {
    const t = useT();
    const locale = useMemo(() => browserLocale(), []);
    const zone = useKnownDisplayTimeZone();
    const today = useToday(zone);
    const storage = useCalendarStorage(getHid(view._hid));

    // --- mode and days ---
    const modes = useMemo(() => {
        const offered = setup.modes.filter((mode) => GRID_MODES.includes(mode));
        return offered.length > 0 ? offered : ["week" as const];
    }, [setup.modes]);
    const fallbackMode = modes.includes(setup.defaultMode) ? setup.defaultMode : modes[0];
    const mode = storage.mode && modes.includes(storage.mode) ? storage.mode : fallbackMode;
    const anchor = storage.anchor ?? today;
    const windowDays = useMemo(
        () => (today && anchor ? calendarDaysOf(mode, anchor, setup, today) : undefined),
        [mode, anchor, setup, today],
    );
    const shownDays = useMemo(() => windowDays?.days.map((day) => day.day) ?? [], [windowDays]);

    // --- records and their entries ---
    const loadDays = useMemo(
        () => (windowDays ? { firstDay: windowDays.firstDay, endDay: windowDays.endDay } : undefined),
        [windowDays],
    );
    const records = useCalendarRecords({ time: setup.time, days: loadDays, displayZone: zone, backgroundFilter: calendar.background?.filter });
    const occurrences = useMemo(
        () => (records.window && zone ? occurrencesOf(records.records, setup.time, records.window, zone, records.backgroundHids) : []),
        [records.records, records.window, records.backgroundHids, setup.time, zone],
    );
    const split = useMemo(() => splitOccurrences(occurrences, shownDays), [occurrences, shownDays]);

    // The shown records, so "select all on this page" selects them. A record only on a hidden day
    // (a hidden weekend) is loaded but not shown, so it is left out.
    const shownRecords = useMemo(() => {
        const byHid = new Map<string, IValues>();
        const add = (occurrence: ICalendarOccurrence) => {
            if (!occurrence.background) byHid.set(occurrence.hid, occurrence.record);
        };
        split.bars.forEach(add);
        Object.values(split.segments).forEach((segments) => segments.forEach((segment) => add(segment.occurrence)));
        return byHid.size > 0 ? [...byHid.values()] : NO_RECORDS;
    }, [split]);
    const setViewData = useSetAtom(viewDataAtom);
    useEffect(() => {
        setViewData({ data: shownRecords, length: shownRecords.length });
    }, [shownRecords, setViewData]);

    // --- rail ---
    const selected = useAtomValue(viewSelectedAtom);
    const selectionMode = useAtomValue(viewSelectionAtom);
    const editForm = isLoaded<IForm>(calendar.editForm) ? calendar.editForm : undefined;
    const contentId = selected.length === 1 && !selectionMode ? selected[0] : undefined;
    const [railPlace, setRailPlace] = useState<HTMLDivElement | null>(null);

    const entrySetup = useMemo<ICalendarEntrySetup>(() => ({
        entity: view.entity,
        display: isLoaded<IDisplay>(calendar.display) ? calendar.display : undefined,
        itemActions: calendar.itemActions,
        editForm,
        disableActions,
    }), [view.entity, calendar.display, calendar.itemActions, editForm, disableActions]);
    const colorItems = useMemo(() => colorItemsOf(calendar), [calendar]);

    const blockSettings = calendar.settings ?? {};
    const showSelectionToggle = !disableActions && !blockSettings.disableBulkOperations;
    const [previousLabel, nextLabel] = STEP_LABELS[mode];
    const errorHint = records.error
        ? (isQuietError(records.error) ? t("You may not see the records of this calendar.") : t("The records could not be loaded."))
        : undefined;

    const toolbar = windowDays && anchor
        ? <DateNavigator
            label={calendarRangeLabelOf(mode, windowDays.days, locale)}
            previousLabel={t(previousLabel)}
            nextLabel={t(nextLabel)}
            jumpValue={anchor}
            onPrevious={() => storage.setAnchor(calendarStep(mode, anchor, -1))}
            onNext={() => storage.setAnchor(calendarStep(mode, anchor, 1))}
            onToday={() => storage.setAnchor(undefined)}
            onJump={storage.setAnchor}
        >
            {modes.length > 1 && <ToggleGroup<CalendarMode>
                aria-label={t("Calendar mode")}
                size="small"
                value={mode}
                onValueChange={storage.setMode}
                options={modes.map((option) => ({ value: option, label: t(MODE_LABELS[option]) }))}
            />}
        </DateNavigator>
        : null;

    return <div className={styles.root}>
        <div className={styles.main} data-calendar="">
            <ViewSelectionBar />
            <ViewFilter
                filterSchema={view.filterSchema!}
                disableFilter={!!blockSettings.disableFilter || !view.filterSchema}
                filterAddons={<>
                    {toolbar}
                    <div className={styles.spacer} />
                    {showSelectionToggle && <ViewSelectionToggle />}
                </>}
            />
            {errorHint && <Alert severity={isQuietError(records.error) ? "info" : "error"} variant="outlined">{errorHint}</Alert>}
            {records.overflow.length > 0 && <Alert severity="warning" variant="outlined" data-calendar-overflow="">
                {t("More entries in this time than the calendar can show. Narrow the filter.")}
            </Alert>}
            {records.loading && windowDays && zone && <LinearProgress className={styles.loading} data-calendar-loading="" />}
            {!windowDays || !zone
                ? <Skeleton variant="rounded" height={160} data-calendar-waiting="" />
                : <CalendarTimeGrid
                    days={windowDays.days}
                    split={split}
                    setup={setup}
                    entrySetup={entrySetup}
                    colorItems={colorItems}
                    displayZone={zone}
                    locale={locale}
                />}
        </div>
        {editForm && <div ref={setRailPlace} className={targetStyles.sidebarRail} />}
        {editForm && (contentId
            ? <RecordRail form={editForm} entity={view.entity} contentId={contentId} target={railPlace} itemActions={calendar.itemActions} />
            : <RecordRailStrip form={editForm} target={railPlace} />)}
    </div>;
}
