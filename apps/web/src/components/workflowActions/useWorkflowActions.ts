import type { IWorkflowMenuTrigger } from "herp-types";
import { parseContentHid } from "herp-types";
import useConfiguration from "../../utils/useConfiguration";

/**
 * @file The workflow actions of a record: the menu triggers of the record's entity the person may
 * execute (`GET /workflows/menu-triggers`). The list hangs on the entity, not on the record, so
 * every record of an entity shares one cached answer. What a single record adds (the entity gate,
 * "already ran") comes from the trigger metadata each button reads for itself.
 */

/** The path of the list for the entity of `recordHid`; undefined without a content record. */
export function workflowActionsPath(recordHid: string | undefined): string | undefined {
    const ref = parseContentHid(recordHid ?? "");
    if (!ref) return undefined;
    return `/workflows/menu-triggers?bundle=${encodeURIComponent(ref.bundle)}&entity=${encodeURIComponent(ref.entity)}`;
}

/**
 * The workflow actions of the record's entity, in the order the server sorted them (ungrouped
 * first, groups by their lowest weight, then by weight and label). `actions` is undefined while the
 * list loads, and an empty list without a record.
 */
export default function useWorkflowActions(recordHid: string | undefined): { actions: IWorkflowMenuTrigger[] | undefined } {
    const path = workflowActionsPath(recordHid);
    const { data } = useConfiguration<{ data: IWorkflowMenuTrigger[]; length: number }>(path, { staleTime: 1000 * 60 });
    if (!path) return { actions: [] };
    return { actions: data?.data };
}
