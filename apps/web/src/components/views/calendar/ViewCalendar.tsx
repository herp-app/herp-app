import type { CalendarMode, IDisplay, IForm, IValues, IView, IViewCalendar } from "herp-types";
import type { IPendingWrite } from "../writes/pendingWrites";
import type { ViewWriteFailure } from "../writes/useViewWrites";
import type { CalendarTarget } from "./calendarDrop";
import type { ICalendarDragData } from "./CalendarDragSource";
import type { ReactElement } from "react";
import type { ViewComponentProps } from "../viewTypeComponents";
import type { ICalendarOccurrence, ICalendarSetup } from "./calendarTypes";
import { CALENDAR_DRAFT_HID } from "./calendarTypes";
import type { ICalendarColorItems } from "./calendarEntryText";
import type { ICalendarEntrySetup } from "./CalendarEntry";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CALENDAR_DEFAULT_DURATION_MINUTES } from "herp-types";
import { useAtomValue, useSetAtom } from "jotai";
import { Alert, LinearProgress, Select, Skeleton, ToggleGroup } from "herp-ui";
import { useT } from "../../translation/Translation";
import { getHid } from "../../../utils/helper";
import { derivePopulatePaths } from "../../../utils/referenceTemplate";
import useBundleDirectory from "../../../utils/useBundleDirectory";
import { contentPathOf } from "../../../utils/bundleDirectory";
import { isQuietError } from "../../../utils/quietStatuses";
import { useKnownDisplayTimeZone } from "../../../utils/displayTimeZone";
import ViewFilter from "../viewFilter/ViewFilter";
import ViewSelectionBar from "../viewSelection/ViewSelectionBar";
import ViewSelectionToggle from "../viewSelection/ViewSelectionToggle";
import RecordRail from "../recordRail/RecordRail";
import RecordRailStrip from "../recordRail/RecordRailStrip";
import RecordRailCreate, { canCreateInRail } from "../recordRail/RecordRailCreate";
import { clearViewSelectionAtom, setViewSelectionAtom, viewDataAtom, viewSelectedAtom, viewSelectionAtom } from "../ViewContext";
import DateNavigator from "../time/DateNavigator";
import { browserLocale } from "../time/dayFormat";
import { useToday } from "../time/useToday";
import { calendarSetupOf } from "./calendarSetup";
import { calendarDaysOf, calendarRangeLabelOf, calendarStep } from "./calendarDays";
import { occurrencesOf } from "./calendarOccurrences";
import { splitOccurrences } from "./calendarSplit";
import { useCalendarStorage } from "./calendarStorage";
import { useCalendarRecords } from "./useCalendarRecords";
import { applyPending } from "../writes/pendingWrites";
import { useArrivalGate, useViewWrites } from "../writes/useViewWrites";
import { isNoChange, planCreate, planMove, planResize } from "./calendarDrop";
import { shiftTarget } from "./calendarPointer";
import { menusAtom } from "../../menus/MenuContext";
import { useCalendarCreate } from "./useCalendarCreate";
import CalendarDndContext from "./CalendarDndContext";
import CalendarTimeGrid from "./CalendarTimeGrid";
import CalendarMonthView from "./CalendarMonthView";
import CalendarAgendaView from "./CalendarAgendaView";
import { useElementSize } from "./useElementSize";
import targetStyles from "../../../ui/section/PageAreaTargets.module.css";
import styles from "./ViewCalendar.module.css";

/**
 * @file The calendar view (plan 5, stages F1 and F2). It shows the records of the view's entity in a
 * month, a week, a work week, a day or an agenda, at their time in the display zone (drag, resize
 * and create in F3). An entry is dragged to move it and pulled at its edge to resize it
 * (CalendarDndContext, calendarDrop): the drop shows at once and writes one PUT (useViewWrites), a
 * refused write goes back with a hint. A press on an empty slot (or a pull over more time) starts
 * a new entry: a draft shows it, and the create form of the view's create action opens in the rail
 * with its time; after the save the rail shows the new record (useCalendarCreate,
 * RecordRailCreate). A narrow calendar (below NARROW_WIDTH) opens in the agenda unless the
 * person chose a mode, and its mode switch is a select (decisions 21, 22). The calendar loads its records itself (ownLoading) with the query
 * the view provider resolved (useCalendarRecords). It also loads the references the title template
 * reads through a chain (`customer.name`), like the text displays of references (decision 19).
 * Nothing draws or loads before the display zone is
 * known, so no entry jumps (decision 18). The mode and the shown day are remembered per view. A
 * click opens the entry in the record rail with the edit form and the item actions, like the kanban
 * and the planner. A read-only calendar (`editable: false`, or the designer preview with `readOnly`,
 * decision 23) does not drag, resize or create. In the preview the rail shows the entry locked. The shown records go into viewDataAtom, so "select all on this page" selects them.
 * A thin bar shows while entries load, a hint says when a day has more entries than one request
 * returns.
 */

/** The hint of a drop that was taken back. */
const FAILURE_TEXTS: Record<ViewWriteFailure, string> = {
    denied: "You may not change this record. The entry went back to its place.",
    missing: "The record no longer exists. The entry went back to its place.",
    failed: "The entry could not be moved. It went back to its place.",
};

/** Below this width in px the calendar opens in the agenda and its mode switch is a select. */
const NARROW_WIDTH = 600;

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

export default function ViewCalendar({ view, disableActions, readOnly }: ViewComponentProps): ReactElement {
    const t = useT();
    const calendar = view.viewType?.calendar;
    const setup = useMemo(() => calendarSetupOf(view.entity, calendar), [view.entity, calendar]);
    if (!calendar?.time || !setup) {
        return <CalendarNotice>{t("This calendar is not set up yet. It needs the field of its time.")}</CalendarNotice>;
    }
    return <CalendarView view={view} calendar={calendar} setup={setup} disableActions={disableActions} readOnly={readOnly} />;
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
    /** The preview of the view designer: no drag, no resize, no create (decision 23). */
    readOnly?: boolean;
};

const NO_RECORDS: IValues[] = [];

function CalendarView({ view, calendar, setup, disableActions, readOnly }: CalendarViewProps): ReactElement {
    const t = useT();
    const locale = useMemo(() => browserLocale(), []);
    const zone = useKnownDisplayTimeZone();
    const today = useToday(zone);
    const storage = useCalendarStorage(getHid(view._hid));

    // --- mode and days ---
    const mainRef = useRef<HTMLDivElement>(null);
    const { width } = useElementSize(mainRef);
    // 0 is "not measured yet", then the calendar is not taken as narrow. The live width picks the
    // select or the toggle group of the mode switch.
    const narrow = width > 0 && width < NARROW_WIDTH;
    // The calendar OPENS in the agenda when it is narrow at its first measure (decision 22). A later
    // resize (the record rail opens, a scrollbar comes) does not switch the mode.
    const [openedNarrow, setOpenedNarrow] = useState<boolean>();
    useEffect(() => {
        if (openedNarrow === undefined && width > 0) setOpenedNarrow(width < NARROW_WIDTH);
    }, [width, openedNarrow]);
    const modes = setup.modes;
    const fallbackMode = (openedNarrow ?? narrow) && modes.includes("agenda") ? "agenda" : setup.defaultMode;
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
    const arrivalGate = useArrivalGate();
    // A title pill like `customer.name` needs the reference "customer" loaded with the record.
    const populate = useMemo(() => derivePopulatePaths(setup.title), [setup.title]);
    const records = useCalendarRecords({ time: setup.time, days: loadDays, displayZone: zone, backgroundFilter: calendar.background?.filter, populate, arrivalGate });

    // --- writes: a drop shows at once over the loaded records, a running drag shows where it lands ---
    const { nameOf } = useBundleDirectory();
    const contentPath = useMemo(() => contentPathOf(view.entity, nameOf), [view.entity, nameOf]);
    const writes = useViewWrites({ contentPath, gate: arrivalGate, load: records.refetch, loaded: records.records });
    const [preview, setPreview] = useState<IPendingWrite>();
    // a new entry while it is pulled open or its create form is open: its values and the draft record
    const [draft, setDraft] = useState<{ values: Record<string, unknown>; open: boolean }>();
    const written = useMemo(() => {
        const withWrites = applyPending(records.records, writes.pending);
        return draft ? [...withWrites, { ...draft.values, _hid: CALENDAR_DRAFT_HID, _label: t("New entry") } as IValues] : withWrites;
    }, [records.records, writes.pending, draft, t]);
    const shownWithPreview = useMemo(() => (preview ? applyPending(written, [preview]) : written), [written, preview]);
    const occurrencesOfRecords = useCallback(
        (list: ReadonlyArray<IValues>) => (records.window && zone ? occurrencesOf([...list], setup.time, records.window, zone, records.backgroundHids) : []),
        [records.window, records.backgroundHids, setup.time, zone],
    );
    // the entries as they are written (with the pending writes), the base of a drag
    const writtenOccurrences = useMemo(() => occurrencesOfRecords(written), [occurrencesOfRecords, written]);
    const occurrences = useMemo(
        () => (preview ? occurrencesOfRecords(shownWithPreview) : writtenOccurrences),
        [preview, occurrencesOfRecords, shownWithPreview, writtenOccurrences],
    );
    const split = useMemo(() => splitOccurrences(occurrences, shownDays), [occurrences, shownDays]);

    // The shown records, so "select all on this page" selects them. A record only on a hidden day
    // (a hidden weekend) is loaded but not shown, so it is left out.
    const shownRecords = useMemo(() => {
        const byHid = new Map<string, IValues>();
        const add = (occurrence: ICalendarOccurrence) => {
            if (!occurrence.background && occurrence.hid !== CALENDAR_DRAFT_HID) byHid.set(occurrence.hid, occurrence.record);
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

    // --- drag and drop ---
    const canDrag = setup.editable && !readOnly && !disableActions && !!contentPath && !!zone && !selectionMode;
    const patchOf = useCallback((drag: ICalendarDragData, target: CalendarTarget, grab: CalendarTarget | undefined) => {
        const occurrence = writtenOccurrences.find((candidate) => candidate.id === drag.id);
        if (!occurrence || !zone) return undefined;
        const defaultDurationMinutes = setup.time.kind === "fields" ? setup.time.defaultDuration : CALENDAR_DEFAULT_DURATION_MINUTES;
        // a move keeps the place where the entry was grabbed (shiftTarget), a resize follows the pointer
        return drag.type === "move"
            ? planMove({ time: setup.time, occurrence, target: shiftTarget(occurrence, grab, target), displayZone: zone, defaultDurationMinutes })
            : planResize({ time: setup.time, occurrence, target, displayZone: zone, snapMinutes: setup.snapMinutes });
    }, [writtenOccurrences, zone, setup.time, setup.snapMinutes]);
    const onPreview = useCallback((drag: ICalendarDragData, target: CalendarTarget | undefined, grab: CalendarTarget | undefined) => {
        const patch = target ? patchOf(drag, target, grab) : undefined;
        setPreview(patch ? { id: "preview", hid: drag.hid, patch } : undefined);
    }, [patchOf]);
    const writeDrop = writes.write;
    const onDrop = useCallback((drag: ICalendarDragData, target: CalendarTarget, grab: CalendarTarget | undefined) => {
        const patch = patchOf(drag, target, grab);
        const record = written.find((candidate) => getHid(candidate._hid) === drag.hid);
        // a drop where the entry already is writes nothing
        if (patch && !(record && isNoChange(setup.time, record, patch))) writeDrop([{ hid: drag.hid, patch }]);
    }, [patchOf, writeDrop, written, setup.time]);

    // --- create in the rail (decision 9) ---
    const createAction = calendar.createAction;
    // The menus of the user are the ones the api gave, so a create action that is not among them is
    // one the user may not use. While no menus are loaded the check waits for the api to refuse.
    const menus = useAtomValue(menusAtom);
    const createHid = createAction ? getHid(createAction._hid) : undefined;
    const mayCreate = menus.length === 0 || menus.some((menu) => getHid(menu._hid) === createHid);
    const canCreate = setup.editable && !readOnly && !disableActions && !!zone && !selectionMode && mayCreate && canCreateInRail(createAction);
    const setSelection = useSetAtom(setViewSelectionAtom);
    const clearSelection = useSetAtom(clearViewSelectionAtom);
    const valuesOf = useCallback((start: CalendarTarget, end: CalendarTarget | undefined) =>
        (zone ? planCreate({ time: setup.time, start, end, displayZone: zone }) : {}), [setup.time, zone]);
    useCalendarCreate({
        rootRef: mainRef,
        enabled: canCreate,
        snapMinutes: setup.snapMinutes,
        railOpen: !!contentId,
        closeRail: clearSelection,
        onPull: (start, end) => setDraft({ values: valuesOf(start, end), open: false }),
        onCreate: (start, end) => setDraft({ values: valuesOf(start, end), open: true }),
        onCancel: () => setDraft((current) => (current?.open ? current : undefined)),
    });
    const refetch = records.refetch;
    const onCreated = useCallback((hid: string) => {
        setDraft(undefined);
        // without an edit form there is no rail for the new record, so nothing is chosen
        if (editForm) setSelection([hid]);
        void refetch();
    }, [editForm, setSelection, refetch]);
    // a record the user may create but not read: the draft goes, the calendar loads (it will not show it)
    const onCreatedUnreadable = useCallback(() => {
        setDraft(undefined);
        void refetch();
    }, [refetch]);
    // A chosen entry or the selection mode ends a create: the rail shows that instead.
    const chosen = contentId !== undefined || selectionMode;
    useEffect(() => {
        if (chosen) setDraft(undefined);
    }, [chosen]);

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
            {modes.length > 1 && (narrow
                ? <Select
                    label={t("Calendar mode")}
                    hideLabel
                    size="small"
                    className={styles.modeSelect}
                    value={mode}
                    onValueChange={(next) => { if (next) storage.setMode(next as CalendarMode); }}
                    options={modes.map((option) => ({ value: option, label: t(MODE_LABELS[option]) }))}
                />
                : <ToggleGroup<CalendarMode>
                    aria-label={t("Calendar mode")}
                    size="small"
                    value={mode}
                    onValueChange={storage.setMode}
                    options={modes.map((option) => ({ value: option, label: t(MODE_LABELS[option]) }))}
                />)}
        </DateNavigator>
        : null;

    return <div className={styles.root}>
        <div ref={mainRef} className={styles.main} data-calendar="" data-mode={mode}>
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
            {writes.failure && <Alert severity="warning" variant="outlined" data-write-failure={writes.failure} onClose={writes.dismissFailure} closeText={t("Close")}>
                {t(FAILURE_TEXTS[writes.failure])}
            </Alert>}
            {errorHint && <Alert severity={isQuietError(records.error) ? "info" : "error"} variant="outlined">{errorHint}</Alert>}
            {records.overflow.length > 0 && <Alert severity="warning" variant="outlined" data-calendar-overflow="">
                {t("More entries in this time than the calendar can show. Narrow the filter.")}
            </Alert>}
            {/* lies over the top edge, so the grid below keeps its height while entries load */}
            {records.loading && windowDays && zone && <LinearProgress className={styles.loading} data-calendar-loading="" />}
            <CalendarDndContext rootRef={mainRef} enabled={canDrag} snapMinutes={setup.snapMinutes} onPreview={onPreview} onDrop={onDrop}>
            {!windowDays || !zone
                ? <Skeleton variant="rounded" height={160} data-calendar-waiting="" />
                : mode === "month"
                    ? <CalendarMonthView
                        days={windowDays.days}
                        month={(anchor ?? windowDays.firstDay).slice(0, 7)}
                        occurrences={occurrences}
                        setup={setup}
                        entrySetup={entrySetup}
                        colorItems={colorItems}
                        displayZone={zone}
                        locale={locale}
                    />
                    : mode === "agenda"
                        ? <CalendarAgendaView
                            days={shownDays}
                            occurrences={occurrences}
                            setup={setup}
                            entrySetup={entrySetup}
                            colorItems={colorItems}
                            displayZone={zone}
                            locale={locale}
                        />
                        : <CalendarTimeGrid
                            days={windowDays.days}
                            split={split}
                            setup={setup}
                            entrySetup={entrySetup}
                            colorItems={colorItems}
                            displayZone={zone}
                            locale={locale}
                        />}
            </CalendarDndContext>
        </div>
        {(editForm || canCreate) && <div ref={setRailPlace} className={targetStyles.sidebarRail} />}
        {draft?.open && createAction
            ? <RecordRailCreate menu={createAction} prefill={draft.values as IValues} target={railPlace} onCreated={onCreated} onCreatedUnreadable={onCreatedUnreadable} onCancel={() => setDraft(undefined)} />
            : editForm && (contentId
                ? <RecordRail form={editForm} entity={view.entity} contentId={contentId} target={railPlace} itemActions={calendar.itemActions} readOnly={readOnly} />
                : <RecordRailStrip form={editForm} target={railPlace} />)}
    </div>;
}
