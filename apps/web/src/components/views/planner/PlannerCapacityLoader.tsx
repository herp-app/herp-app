import type { IEntity, IValues, IViewPlannerLimitFromEntity } from "herp-types";
import type { Day } from "herp-times";
import { useEffect, useMemo } from "react";
import useBundleDirectory from "../../../utils/useBundleDirectory";
import { contentPathOf } from "../../../utils/bundleDirectory";
import { isQuietError } from "../../../utils/quietStatuses";
import useMergedViewFilter from "../useMergedViewFilter";
import useEntityArrival from "../useEntityArrival";
import { useWindowQuery } from "../window/useWindowQuery";
import { useHeldRecords } from "../window/useHeldRecords";
import { plannerFieldOf } from "./plannerKeys";
import { plannerDateWindowOf } from "./plannerQuery";
import { limitsFromRecords } from "./plannerLayout";

/**
 * @file Loads the limits of one planner capacity from the records of another entity (plan 4.4).
 * Hooks can not run in a loop, so the planner mounts one loader per capacity with such a limit,
 * keyed by the capacity key. It loads the same window as the planner, on the date field of the limit
 * entity, with the filter of the limit (it may hold expressions, e.g. the pot). Several records on
 * one day are summed. It reports the limits per day up in an effect, and undefined when it goes away.
 * The planner counts a capacity without a report as loading. A user who may not read the limit
 * entity (a quiet 403) sees the sums without limits. A limit that fails to load, or whose filter
 * waits for a context value longer than the grace period, reports no limits and `failed`, so the
 * planner shows the sums and a hint. The loader renders nothing.
 */

/** What a capacity loader reports up. */
export interface ICapacityReport {
    /** The limit per shown day. A day without a limit record has no key. */
    limits: Record<Day, number>;
    isLoading: boolean;
    /** The user may not read the limit entity, the day shows only its sum. */
    hidden: boolean;
    /** The limits could not be loaded (an error or a stalled context wait). The day shows only its sum. */
    failed: boolean;
}

export type PlannerCapacityLoaderProps = {
    capacityKey: string;
    limit: IViewPlannerLimitFromEntity["fromEntity"];
    firstDay: Day;
    /** The day after the last day of the window. */
    endDay: Day;
    /** The shown days. Limits of other days are left out. */
    days: ReadonlyArray<Day>;
    /** The tenant zone. A date field of the limit entity waits until it is known. */
    tenantZone: string | undefined;
    report: (key: string, report: ICapacityReport | undefined) => void;
};

const QUIET_FORBIDDEN = [403];
const NO_LIMITS: ICapacityReport = { limits: {}, isLoading: false, hidden: false, failed: false };
const NO_RECORDS: IValues[] = [];

export default function PlannerCapacityLoader({ capacityKey, limit, firstDay, endDay, days, tenantZone, report }: PlannerCapacityLoaderProps): null {
    const entity = typeof limit.entity === "object" && limit.entity ? limit.entity as IEntity : undefined;
    const { nameOf } = useBundleDirectory();
    const requestPath = contentPathOf(entity, nameOf) || undefined;
    const dateField = plannerFieldOf(entity, limit.dateField);
    const valueField = plannerFieldOf(entity, limit.valueField);
    const dateFieldType = dateField?.fieldType === "date" || dateField?.fieldType === "dateOnly" ? dateField.fieldType : undefined;
    // A limit that can not be read (no loaded entity, no date or value field) gives no limits. A
    // limit whose path waits for the bundle name still loads.
    const usable = !!entity && !!dateField && !!dateFieldType && !!valueField;
    const dateKey = dateField?.key;

    const merged = useMergedViewFilter({
        viewFilter: limit.filter,
        requestPath: usable ? requestPath : undefined,
        diagnostic: `Planner capacity ${capacityKey}`,
    });
    // a date field needs the tenant zone for its day bounds, a dateOnly field never reads it
    const zone = dateFieldType === "date" ? tenantZone : tenantZone ?? "UTC";
    const dateWindow = useMemo(
        () => (dateKey && dateFieldType && zone
            ? plannerDateWindowOf({ key: dateKey, fieldType: dateFieldType, firstDay, endDay, zone })
            : undefined),
        [dateKey, dateFieldType, firstDay, endDay, zone],
    );
    const canSend = usable && !!requestPath && !!dateWindow && merged.ready && !merged.gate.blocked;
    const query = useWindowQuery({
        requestPath: usable ? requestPath : undefined,
        filter: merged.sendableFilter,
        window: dateWindow?.window ?? { start: new Date(0), end: new Date(0) },
        rangeFilter: dateWindow?.rangeFilter ?? (() => ({ _hid: "", fields: {} })),
        enabled: canSend,
        // a user without read right on the limit entity sees the planner without these limits
        quietStatuses: QUIET_FORBIDDEN,
    });
    useEntityArrival(usable ? requestPath : undefined, query.refetch, {
        refetchOnUpdate: true,
        canLoad: canSend,
        blocked: merged.gate.blocked,
    });

    const hidden = isQuietError(query.error);
    // A stalled wait does not end by itself and an error is not quiet. Both give no limits, so the
    // planner can say so instead of a skeleton for good or a bar that looks like a day without limit.
    const failed = merged.gate.stalled || (!!query.error && !hidden);
    const isLoading = usable && !hidden && !failed && (!canSend || query.isLoading);
    const records = useHeldRecords(failed ? NO_RECORDS : query.records, isLoading, requestPath);
    const valueKey = valueField?.key;
    const limits = useMemo(
        () => (dateWindow && valueKey && !hidden ? limitsFromRecords(records, dateWindow.key, dateWindow.dayOf, valueKey, days) : {}),
        [dateWindow, valueKey, hidden, records, days],
    );
    const result = useMemo<ICapacityReport>(
        () => (usable ? { limits, isLoading, hidden, failed } : NO_LIMITS),
        [usable, limits, isLoading, hidden, failed],
    );

    useEffect(() => { report(capacityKey, result); }, [report, capacityKey, result]);
    useEffect(() => () => { report(capacityKey, undefined); }, [report, capacityKey]);
    return null;
}
