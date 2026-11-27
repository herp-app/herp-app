import type { IDisplay, IEntity, IForm, IValues, IView, IViewPlanner, IViewPlannerCapacity, IViewPlannerLimitFromEntity } from "herp-types";
import type { Day } from "herp-times";
import type { ReactElement } from "react";
import type { ViewComponentProps } from "../viewTypeComponents";
import type { IPlannerSetup } from "./plannerKeys";
import type { IPlannerCardSetup } from "./PlannerCard";
import type { IPlannerDayCapacity } from "./PlannerDay";
import type { ICapacityReport } from "./PlannerCapacityLoader";
import type { PlannerDragData } from "./insertionIndex";
import type { PlannerDropPlace } from "./plannerDrop";
import type { ViewWriteFailure } from "../writes/useViewWrites";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { Alert, Skeleton } from "herp-ui";
import { useT } from "../../translation/Translation";
import { getHid } from "../../../utils/helper";
import useBundleDirectory from "../../../utils/useBundleDirectory";
import { contentPathOf } from "../../../utils/bundleDirectory";
import { isQuietError } from "../../../utils/quietStatuses";
import { useDisplayTimeZone, useTenantTimeZone } from "../../../utils/displayTimeZone";
import ViewFilter from "../viewFilter/ViewFilter";
import ViewSelectionBar from "../viewSelection/ViewSelectionBar";
import ViewSelectionToggle from "../viewSelection/ViewSelectionToggle";
import RecordRail from "../recordRail/RecordRail";
import RecordRailStrip from "../recordRail/RecordRailStrip";
import { viewDataAtom, viewQueryAtom, viewSelectedAtom, viewSelectionAtom } from "../ViewContext";
import { plannerFieldOf, plannerSetupOf } from "./plannerKeys";
import { plannerDaysOf } from "./plannerDays";
import { overflowDaysOf, plannerDateWindowOf } from "./plannerQuery";
import { capacityLoadOf, daySums, fixedLimits, hiddenDayCountsOf, splitByDay } from "./plannerLayout";
import { browserLocale } from "../time/dayFormat";
import { usePlannerStorage } from "./plannerStorage";
import { useToday } from "../time/useToday";
import { usePlannerRecords } from "./usePlannerRecords";
import { useArrivalGate, useViewWrites } from "../writes/useViewWrites";
import { loadedRecordsOf, shownRecordsOf } from "./plannerShown";
import { planDrop } from "./plannerDrop";
import PlannerDndContext from "./PlannerDndContext";
import { PlannerCardPreview } from "./PlannerCard";
import PlannerCapacityLoader from "./PlannerCapacityLoader";
import PlannerBacklog from "./PlannerBacklog";
import PlannerDay from "./PlannerDay";
import PlannerToolbar from "./PlannerToolbar";
import targetStyles from "../../../ui/section/PageAreaTargets.module.css";
import styles from "./ViewPlanner.module.css";

/**
 * @file The planner view (plan 4). Records are placed on days over some weeks, in a rank order per
 * day, with a sum per day against a limit for every capacity. A record without a day sits in the
 * backlog. A record on a hidden day (a hidden weekend) shows only as a count on the shown day next
 * to it, its sum counts on no day. The planner loads its records itself (ownLoading): the window of days and the backlog
 * with the query the view provider resolved, and the limits of each capacity in a child loader.
 * A day is a business day. For a date field it is the day in the tenant zone, so the planner waits
 * until that zone is known. "Today" is also the day in the tenant zone and moves at midnight.
 *
 * A planner without a date field, a rank field or a card display shows a hint and loads nothing.
 * So does a planner with a required date field, because the api drops `$exists` on a required
 * field and the backlog would show every record.
 *
 * The cards the planner shows go into viewDataAtom, so "select all on this page" of the selection
 * bar selects them. "Select N more" never shows, the shown cards are all there is. A click on a card
 * opens it in the record rail with the edit form and the item actions, like the kanban. A capacity
 * whose limits could not be loaded shows an inline hint, its bars show only the sums. The window
 * start and the collapsed groups are remembered per view (plannerStorage.ts).
 *
 * A card is dragged by its body and a group by its header (on touch only by the grip,
 * PlannerDragHandle) to a day, into its group or to the backlog (PlannerDndContext). planDrop gives
 * the writes, useViewWrites sends them one after another and shownRecordsOf lays them over the
 * loaded records at once, so the card shows on its new place until a load shows it. A drop that
 * is taken back shows an inline hint. The live load waits while own writes run. The preview of the
 * view designer is read only (`readOnly`, decision 23): nothing can be dragged there, and the rail
 * shows a card locked.
 */

export default function ViewPlanner(props: ViewComponentProps): ReactElement {
    const { view } = props;
    const t = useT();
    const planner = view.viewType?.planner;
    const setup = plannerSetupOf(view.entity, planner);
    const cardDisplay = isLoadedDisplay(planner?.cardDisplay) ? planner?.cardDisplay : undefined;

    if (!planner || !setup || !cardDisplay) {
        return <PlannerNotice>{t("This planner is not set up yet. It needs a date field, a rank field and a card display.")}</PlannerNotice>;
    }
    if (setup.dateOptional === false) {
        return <PlannerNotice>{t("The date field of this planner is required. A planner needs an optional date field, so a record can go back to the backlog.")}</PlannerNotice>;
    }
    return <PlannerView view={view} planner={planner} setup={setup} cardDisplay={cardDisplay} disableActions={props.disableActions} readOnly={props.readOnly} />;
}

/** A display the planner can render cards with. A plain hid is not loaded yet. */
function isLoadedDisplay(display: unknown): display is IDisplay {
    return !!display && typeof display === "object";
}

function PlannerNotice({ children }: { children: string }): ReactElement {
    return <div className={styles.notice}>
        <Alert severity="info" variant="outlined">{children}</Alert>
    </div>;
}

/** A capacity of the config with the key of its sum field and the kind of its limit. */
interface IResolvedCapacity {
    key: string;
    label: string;
    sumKey: string;
    fixed?: number;
    fromEntity?: IViewPlannerLimitFromEntity["fromEntity"];
}

/** The capacities the planner can sum. A capacity whose sum field is not in the entity is left out. */
function resolvedCapacitiesOf(entity: IEntity, capacities: ReadonlyArray<IViewPlannerCapacity> | undefined): IResolvedCapacity[] {
    const resolved: IResolvedCapacity[] = [];
    for (const capacity of capacities ?? []) {
        const sum = plannerFieldOf(entity, capacity.sumField);
        if (!sum || !capacity.key) continue;
        const limit = capacity.limit;
        resolved.push({
            key: capacity.key,
            label: capacity.label || capacity.key,
            sumKey: sum.key,
            fixed: typeof limit?.value === "number" ? limit.value : undefined,
            fromEntity: limit?.fromEntity ?? undefined,
        });
    }
    return resolved;
}

type PlannerViewProps = {
    view: IView;
    planner: IViewPlanner;
    setup: IPlannerSetup;
    cardDisplay: IDisplay;
    disableActions?: boolean;
    /** The preview of the view designer: no drag, so no writes and no rank numbers (decision 23). */
    readOnly?: boolean;
};

const NO_DAYS: Day[] = [];
const NO_COUNTS: Record<Day, number> = {};

function PlannerView({ view, planner, setup, cardDisplay, disableActions, readOnly }: PlannerViewProps): ReactElement {
    const t = useT();
    const locale = useMemo(() => browserLocale(), []);
    const { dateKey, rankKey, groupKey, pinKey } = setup.keys;

    // The day of a date field is the day in the tenant zone, so it waits for that zone. A dateOnly
    // field needs no zone for its days, only for "today", and takes the display zone meanwhile.
    const tenantZone = useTenantTimeZone();
    const displayZone = useDisplayTimeZone();
    const zone = setup.dateFieldType === "date" ? tenantZone : tenantZone ?? displayZone;
    const today = useToday(zone);

    const storage = usePlannerStorage(getHid(view._hid));
    const windowDays = useMemo(
        () => (today ? plannerDaysOf(storage.start ?? today, planner.range, today) : undefined),
        [today, storage.start, planner.range],
    );
    const dayList = useMemo(() => windowDays?.days.map((day) => day.day) ?? NO_DAYS, [windowDays]);
    const dateWindow = useMemo(
        () => (windowDays && zone
            ? plannerDateWindowOf({ key: dateKey, fieldType: setup.dateFieldType, firstDay: windowDays.firstDay, endDay: windowDays.endDay, zone })
            : undefined),
        [windowDays, zone, dateKey, setup.dateFieldType],
    );

    // A reference group loads its record with the cards, so a group header does not load it alone.
    const groupField = plannerFieldOf(view.entity, planner.groupField);
    const populate = useMemo(
        () => (groupField?.fieldType === "reference" ? [groupField.key] : undefined),
        [groupField?.fieldType, groupField?.key],
    );
    const arrivalGate = useArrivalGate();
    const records = usePlannerRecords({ setup, dateWindow, backlog: planner.backlog, populate, arrivalGate });

    // --- writes: the drops show at once over the loaded records ---
    const { nameOf } = useBundleDirectory();
    const contentPath = useMemo(() => contentPathOf(view.entity, nameOf), [view.entity, nameOf]);
    const loaded = useMemo(() => loadedRecordsOf(records.window, records.backlog), [records.window, records.backlog]);
    const writes = useViewWrites({ contentPath, gate: arrivalGate, load: records.refetch, loaded });
    const shown = useMemo(
        () => shownRecordsOf(records.window, records.backlog, writes.pending, { dateKey, rankKey }, records.backlogByRank),
        [records.window, records.backlog, writes.pending, dateKey, rankKey, records.backlogByRank],
    );
    // the total of the server, with the cards a pending write moved in or out
    const backlogTotal = records.backlogTotal + shown.backlog.length - records.backlog.length;

    const split = useMemo(
        () => (dateWindow ? splitByDay(shown.window, dateKey, dateWindow.dayOf, dayList) : undefined),
        [shown.window, dateKey, dateWindow, dayList],
    );
    // the window loads whole weeks, so the cards on hidden days are there and only counted
    const hiddenCounts = useMemo(
        () => (dateWindow && windowDays
            ? hiddenDayCountsOf(shown.window, dateKey, dateWindow.dayOf, { firstDay: windowDays.firstDay, endDay: windowDays.endDay, days: dayList })
            : NO_COUNTS),
        [shown.window, dateKey, dateWindow, windowDays, dayList],
    );
    const overflowDays = useMemo(
        () => new Set(dateWindow ? overflowDaysOf(records.overflow, dayList, dateWindow) : []),
        [records.overflow, dayList, dateWindow],
    );

    // --- capacities ---
    const capacities = useMemo(() => resolvedCapacitiesOf(view.entity, planner.capacities), [view.entity, planner.capacities]);
    const [reports, setReports] = useState<Record<string, ICapacityReport>>({});
    const report = useCallback((key: string, next: ICapacityReport | undefined) => {
        setReports((previous) => {
            if (previous[key] === next) return previous;
            const copy = { ...previous };
            if (next) copy[key] = next;
            else delete copy[key];
            return copy;
        });
    }, []);
    const sums = useMemo(
        () => Object.fromEntries(capacities.map((capacity) => [capacity.key, split ? daySums(split.byDay, capacity.sumKey) : {}])),
        [capacities, split],
    );
    const capacitiesOfDay = (day: Day): IPlannerDayCapacity[] => capacities.map((capacity) => {
        const reported = reports[capacity.key];
        const limits = capacity.fixed !== undefined ? fixedLimits(capacity.fixed, [day]) : reported?.limits ?? {};
        return {
            key: capacity.key,
            label: capacity.label,
            sumKey: capacity.sumKey,
            load: capacityLoadOf(sums[capacity.key]?.[day] ?? 0, limits[day]),
            // a capacity whose loader did not report yet counts as loading
            loading: !!capacity.fromEntity && (!reported || reported.isLoading),
        };
    });

    // A limit that could not be loaded shows only the sum on its bars, so the planner says so once.
    const failedLabels = capacities.filter((capacity) => reports[capacity.key]?.failed).map((capacity) => capacity.label);

    // The bars count only the shown cards. A live filter or a search text marks them (D5).
    const liveQuery = useAtomValue(viewQueryAtom);
    const filtered = !!liveQuery.q || Object.keys(liveQuery.filter?.fields ?? {}).length > 0;

    // --- selection and rail ---
    const shownRecords = useMemo<IValues[]>(
        () => [...shown.backlog, ...dayList.flatMap((day) => split?.byDay[day] ?? [])],
        [shown.backlog, dayList, split],
    );
    const setViewData = useSetAtom(viewDataAtom);
    useEffect(() => {
        setViewData({ data: shownRecords, length: shownRecords.length });
    }, [shownRecords, setViewData]);

    const selected = useAtomValue(viewSelectedAtom);
    const selectionMode = useAtomValue(viewSelectionAtom);
    const editForm = isLoadedForm(planner.editForm) ? planner.editForm : undefined;
    const contentId = selected.length === 1 && !selectionMode ? selected[0] : undefined;
    const [railPlace, setRailPlace] = useState<HTMLDivElement | null>(null);

    const cardSetup = useMemo<IPlannerCardSetup>(() => ({
        entity: view.entity,
        cardDisplay,
        itemActions: planner.itemActions,
        editForm,
        pinKey,
        disableActions,
        groupKey,
    }), [view.entity, cardDisplay, planner.itemActions, editForm, pinKey, disableActions, groupKey]);
    const dayKeys = useMemo(() => ({ rankKey, groupKey }), [rankKey, groupKey]);

    const blockSettings = planner.settings ?? {};
    const showSelectionToggle = !disableActions && !blockSettings.disableBulkOperations;
    const lastDay = dayList[dayList.length - 1];

    // --- drag and drop ---
    const rootRef = useRef<HTMLDivElement>(null);
    const canDrop = !readOnly && !disableActions && !!contentPath && !!zone;
    const writeDrop = writes.write;
    const onDrop = useCallback((drag: PlannerDragData, place: PlannerDropPlace) => {
        if (!zone) return;
        const byHid = new Map(shownRecords.map((record) => [getHid(record._hid), record]));
        const dragged = drag.hids.map((hid) => byHid.get(hid)).filter((record): record is IValues => !!record);
        const target = place.kind === "backlog" ? shown.backlog : split?.byDay[place.day] ?? NO_RECORDS;
        writeDrop(planDrop({
            keys: setup.keys,
            fieldType: setup.dateFieldType,
            zone,
            dragged,
            target,
            place,
            backlogByRank: records.backlogByRank,
        }));
    }, [zone, shownRecords, shown.backlog, split, writeDrop, setup.keys, setup.dateFieldType, records.backlogByRank]);
    const renderOverlay = useCallback((drag: PlannerDragData) => {
        const byHid = new Map(shownRecords.map((record) => [getHid(record._hid), record]));
        const dragged = drag.hids.map((hid) => byHid.get(hid)).filter((record): record is IValues => !!record);
        return <PlannerCardPreview records={dragged} setup={cardSetup} />;
    }, [shownRecords, cardSetup]);

    const errorHint = records.error
        ? (isQuietError(records.error) ? t("You may not see the records of this planner.") : t("The records could not be loaded."))
        : undefined;

    return <div className={styles.root}>
        <div ref={rootRef} className={styles.main} data-planner="">
            <ViewSelectionBar />
            <ViewFilter
                filterSchema={view.filterSchema!}
                disableFilter={!!blockSettings.disableFilter || !view.filterSchema}
                filterAddons={<>
                    {windowDays && lastDay && <PlannerToolbar firstDay={windowDays.firstDay} lastDay={lastDay} onStart={storage.setStart} locale={locale} />}
                    <div className={styles.spacer} />
                    {showSelectionToggle && <ViewSelectionToggle />}
                </>}
            />
            {errorHint && <Alert severity={isQuietError(records.error) ? "info" : "error"} variant="outlined">{errorHint}</Alert>}
            {writes.failure && <Alert severity="warning" variant="outlined" data-write-failure={writes.failure} onClose={writes.dismissFailure} closeText={t("Close")}>
                {t(FAILURE_TEXTS[writes.failure])}
            </Alert>}
            {failedLabels.map((label) => <Alert key={label} severity="warning" variant="outlined" data-capacity-failed={label}>
                {t("The limits of $label could not be loaded.", { $label: label })}
            </Alert>)}
            {!windowDays
                ? <Skeleton variant="rounded" height={160} data-planner-waiting="" />
                : <PlannerDndContext rootRef={rootRef} enabled={canDrop} onDrop={onDrop} renderOverlay={renderOverlay}>
                <div className={styles.body}>
                    {records.backlogEnabled && <PlannerBacklog
                        records={shown.backlog}
                        total={backlogTotal}
                        hasMore={records.backlogHasMore}
                        onLoadMore={records.loadMoreBacklog}
                        loading={records.backlogLoading}
                        byRank={records.backlogByRank}
                        cardSetup={cardSetup}
                    />}
                    <div className={styles.days}>
                        <div className={styles.daysTrack}>
                        {windowDays.days.map((day) => <PlannerDay
                            key={day.day}
                            day={day}
                            records={split?.byDay[day.day] ?? NO_RECORDS}
                            keys={dayKeys}
                            capacities={capacitiesOfDay(day.day)}
                            filtered={filtered}
                            overflow={overflowDays.has(day.day)}
                            loading={records.windowLoading}
                            groupField={groupField?.field}
                            collapsed={storage.collapsed}
                            onToggleGroup={storage.toggleGroup}
                            cardSetup={cardSetup}
                            locale={locale}
                            hiddenCount={hiddenCounts[day.day]}
                        />)}
                        </div>
                    </div>
                </div>
                </PlannerDndContext>}
            {windowDays && capacities.map((capacity) => capacity.fromEntity
                ? <PlannerCapacityLoader
                    key={capacity.key}
                    capacityKey={capacity.key}
                    limit={capacity.fromEntity}
                    firstDay={windowDays.firstDay}
                    endDay={windowDays.endDay}
                    days={dayList}
                    tenantZone={tenantZone}
                    report={report}
                />
                : null)}
        </div>
        {editForm && <div ref={setRailPlace} className={targetStyles.sidebarRail} />}
        {editForm && (contentId
            ? <RecordRail form={editForm} entity={view.entity} contentId={contentId} target={railPlace} itemActions={planner.itemActions} readOnly={readOnly} />
            : <RecordRailStrip form={editForm} target={railPlace} />)}
    </div>;
}

const NO_RECORDS: IValues[] = [];

/** The hint of a drop that was taken back. */
const FAILURE_TEXTS: Record<ViewWriteFailure, string> = {
    denied: "You may not change this record. The card went back to its place.",
    missing: "The record no longer exists. The card went back to its place.",
    failed: "The card could not be moved. It went back to its place.",
};

/** A form the rail can show. A plain hid is not loaded yet. */
function isLoadedForm(form: unknown): form is IForm {
    return !!form && typeof form === "object";
}
