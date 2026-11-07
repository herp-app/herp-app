import type { IMenu } from "herp-types";
import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { useDataContextHid } from "../../app/dataContext/DataContext";
import { isForbiddenError, workflowTriggerInfoPath } from "./useWorkflowMenuTrigger";

/**
 * @file `useVisibleMenus`: the menus a placement will actually show for the acting record — a
 * workflow arm the user may not execute (403 on its trigger metadata) is left out, as MenuAction
 * hides it. For placements that lay their entries out by count (inline buttons vs. an overflow
 * menu); it shares MenuAction's cached trigger-metadata query per path, so each is asked once.
 */

/** The menus whose trigger metadata was not refused (pure; see {@link useVisibleMenus}). */
export function visibleMenus(menus: ReadonlyArray<IMenu>, recordHid: string | undefined, forbiddenPaths: ReadonlySet<string>): IMenu[] {
    return menus.filter((menu) => {
        const path = workflowTriggerInfoPath(menu, recordHid);
        return !path || !forbiddenPaths.has(path);
    });
}

/**
 * The menus of `menus` the user can use on the record `recordHid` (the record MenuAction is handed
 * as `item`). A workflow arm whose metadata is still loading counts as visible — MenuAction shows
 * it locked meanwhile.
 */
export default function useVisibleMenus(menus: ReadonlyArray<IMenu>, recordHid: string | undefined): IMenu[] {
    const contextId = useDataContextHid();
    const paths = useMemo(() => {
        const unique = new Set<string>();
        for (const menu of menus) {
            const path = workflowTriggerInfoPath(menu, recordHid);
            if (path) unique.add(path);
        }
        return [...unique];
    }, [menus, recordHid]);
    // The options useConfiguration gives MenuAction's read of the same path (one shared query).
    const results = useQueries({
        queries: paths.map((path) => ({
            queryKey: [path],
            cacheTime: 1000 * 60 * 60 * 5,
            staleTime: Infinity,
            retry: false,
            meta: { headers: { HerpContextId: contextId } },
        })),
    });
    const forbiddenKey = paths.filter((_, index) => isForbiddenError(results[index]?.error)).join("\n");
    return useMemo(
        () => visibleMenus(menus, recordHid, new Set(forbiddenKey ? forbiddenKey.split("\n") : [])),
        [menus, recordHid, forbiddenKey],
    );
}
