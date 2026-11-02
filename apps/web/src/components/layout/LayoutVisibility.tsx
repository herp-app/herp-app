import type { ConditionSource, IFilter, ILayoutCondition, ILayoutConfiguration, IValues } from 'herp-types';
import React, { createContext, useContext, useMemo } from 'react';
import { Query } from 'mingo';
import { useAtomValue } from 'jotai';
import { userAtom } from '../user/UserContext';
import { deviceAtom } from '../../app/AppContext';
import { useDataContextById, useMergedDataContext } from '../../app/dataContext/DataContext';
import { resolveContext } from '../../app/dataContext/useDataContextResolver';
import { buildContextFilterValues, type ContextFilterExtras } from '../filter/contextFilterFields';
import { presentation } from 'herp-context';
import type { PresentationValues } from '../../app/dataContext/presentationContext';

/**
 * @file Conditional-visibility runtime for layouts (see
 * notes/LAYOUT_CONDITIONS_PLAN.md). All visibility lives on the consumer
 * `ILayoutConfiguration` — never in the reusable `ILayout` structure:
 *
 *  - **Structural / shared** — `config.visibilityGroups`: each group's filter
 *    gates the node `id`s / `slotId`s it lists. Resolved here into a
 *    `memberId → compiled rule` map and exposed via `isNodeVisible(id)`.
 *  - **Per placement** — `ILayoutSlotMapping.condition`: an inline one-off,
 *    exposed via `isConditionVisible(condition)`.
 *
 * A filter is a JSON-serialized `IFilter`; we compile it to a memoised mingo
 * `Query` and run it against the source values (`form` / `content` / `user`,
 * default form→content) pulled from the surrounding data context. A missing
 * rule / unparsable filter → visible (fail-open: a reused template never
 * accidentally hides content a consumer didn't gate).
 *
 * Besides the record, a filter can match the `ctx_*` pseudo fields (see
 * `contextFilterFields`): the current user, the time, the enclosing host's
 * presentation mode (`ctx_presentation`, read from the `presentation` data
 * context — `read` in a display, `edit` / `create` in a form), the device
 * (`ctx_device`, from `deviceAtom` — `mobile` in the phone app, else `desktop`)
 * and the placement of the enclosing page area (`ctx_pageArea` — `placed` /
 * `inline`). The page-area value is no layout-wide fact: `withContext` derives
 * an API with extra pseudo values, which `LayoutPageArea` provides to the
 * structural nodes of its region and `Layout` uses for the placement conditions
 * of the slots inside it. Everything outside a page area — the page area's own
 * group membership included — is evaluated without it (`ctx_pageArea` unset).
 */

export interface LayoutVisibilityApi {
    /** Structural node (slot / region / fieldset / tabs / …) by its stable id. */
    isNodeVisible: (nodeId: string | undefined) => boolean;
    /** Per-placement inline condition. */
    isConditionVisible: (condition?: ILayoutCondition) => boolean;
    /** The same rules, evaluated with these pseudo values on top (e.g. the
     *  enclosing page area's placement). Returns a new API on every call, so a
     *  consumer memoises it. */
    withContext: (extra: ContextFilterExtras) => LayoutVisibilityApi;
}

const NOOP: LayoutVisibilityApi = { isNodeVisible: () => true, isConditionVisible: () => true, withContext: () => NOOP };

const LayoutVisibilityContext = createContext<LayoutVisibilityApi>(NOOP);

export const LayoutVisibilityProvider = LayoutVisibilityContext.Provider;

/** Structural nodes read visibility from context (set up by `Layout`). */
export function useLayoutVisibilityContext(): LayoutVisibilityApi {
    return useContext(LayoutVisibilityContext);
}

/** Parse a JSON-serialized IFilter into its mingo query object (`fields`).
 *  Returns undefined for empty / unparsable filters (→ fail-open). */
function parseFilterFields(filterJson: string | undefined): Record<string, unknown> | undefined {
    if (!filterJson) return undefined;
    try {
        const parsed = JSON.parse(filterJson) as IFilter;
        const fields = parsed?.fields as Record<string, unknown> | undefined;
        return fields && Object.keys(fields).length > 0 ? fields : undefined;
    } catch {
        return undefined;
    }
}

interface MemberRule {
    filter: string;
    source?: ConditionSource;
}

/**
 * Builds the visibility API from a layout config and the surrounding data
 * context. Called once by `Layout`; the result is used for placement-level
 * gating and provided to structural nodes via {@link LayoutVisibilityProvider}.
 */
export function useLayoutVisibility(config: ILayoutConfiguration | undefined): LayoutVisibilityApi {
    // `useDataContextById` walks the context chain (innermost → outermost), so a
    // layout nested inside a Form/Display still sees the form/content values
    // published higher up. These are the values a condition is matched against.
    const formValues = useDataContextById<IValues>('formValues');
    const contentValues = useDataContextById<IValues>('contentValues');
    const currentUser = useDataContextById<IValues>('currentUser');
    // The host's config-declared extra context (its `contextSchema`), so a
    // condition can gate directly on a declared key, e.g. `duplicate $eq true`.
    const hostCtx = useDataContextById<IValues>('hostContext');
    // Full merged context — used to resolve herp-expression comparands inside a
    // filter (e.g. `{{date(now-7d)}}`, `{{context(...)}}`) before evaluation.
    const mergedContext = useMergedDataContext();
    // App context (current user, roles, time) — exposed to conditions as the
    // `ctx_*` pseudo-fields (see `contextFilterFields`). Computed once per
    // evaluation pass; time-based conditions re-evaluate on the next render, not
    // on a live clock.
    const user = useAtomValue(userAtom);
    // How the nearest host presents its record (`read` / `edit` / `create`) —
    // the `ctx_presentation` pseudo field. Unset outside display/form hosts.
    const presentationMode = useDataContextById<PresentationValues>(presentation.key)?.mode;
    // The device the page runs on — the `ctx_device` pseudo field.
    const device = useAtomValue(deviceAtom);

    // memberId → rule. First group to claim a member wins (deterministic).
    const memberRules = useMemo(() => {
        const map = new Map<string, MemberRule>();
        for (const group of config?.visibilityGroups ?? []) {
            for (const member of group.members ?? []) {
                if (!map.has(member)) map.set(member, { filter: group.filter, source: group.source });
            }
        }
        return map;
    }, [config?.visibilityGroups]);

    return useMemo<LayoutVisibilityApi>(() => {
        const valuesFor = (source?: ConditionSource): IValues => {
            if (source === 'form') return (formValues ?? {}) as IValues;
            if (source === 'content') return (contentValues ?? {}) as IValues;
            if (source === 'user') return (currentUser ?? {}) as IValues;
            // Default: whatever record the data context provides — form values
            // (forms), else content values (displays), else the current user
            // (dashboards). The data context already knows which is present, so
            // no `source` needs to be authored for the common cases.
            return (formValues ?? contentValues ?? currentUser ?? {}) as IValues;
        };
        // One evaluation scope; `withContext` derives another with more pseudo values.
        const build = (extras: ContextFilterExtras): LayoutVisibilityApi => {
            const contextValues = buildContextFilterValues(user, extras);
            const passes = (filterJson: string | undefined, source?: ConditionSource): boolean => {
                const fields = parseFilterFields(filterJson);
                if (!fields) return true;
                // Resolve herp-expression comparands against the live context only
                // when present (keeps literal filters cheap). `{{date(...)}}` uses the
                // resolver's current date; ISO output compares correctly via $lt/$gt.
                const effective = filterJson && filterJson.includes('{{')
                    ? (resolveContext(fields as IValues, mergedContext) as Record<string, unknown>)
                    : fields;
                try {
                    // Merge the app-context pseudo-fields so a condition can match
                    // `ctx_currentUser`, `ctx_currentRoles`, `ctx_currentHour`, … in
                    // addition to the record's own fields. `hostContext` keys go
                    // first (lowest priority) so a real record field never gets
                    // shadowed by a same-named declared context key.
                    return new Query(effective).find([{ ...hostCtx, ...valuesFor(source), ...contextValues }]).count() > 0;
                } catch {
                    return true;
                }
            };
            return {
                isNodeVisible: (nodeId?: string) => {
                    if (!nodeId) return true;
                    const rule = memberRules.get(nodeId);
                    return rule ? passes(rule.filter, rule.source) : true;
                },
                isConditionVisible: (condition?: ILayoutCondition) => {
                    return condition ? passes(condition.filter, condition.source) : true;
                },
                withContext: (extra: ContextFilterExtras) => build({ ...extras, ...extra }),
            };
        };
        return build({ presentation: presentationMode, device });
    }, [memberRules, formValues, contentValues, currentUser, hostCtx, mergedContext, user, presentationMode, device]);
}
