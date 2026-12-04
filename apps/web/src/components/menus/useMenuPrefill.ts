import type { IMenu, IValues } from "herp-types";
import { useMemo } from "react";
import useDataContextResolver from "../../app/dataContext/useDataContextResolver";
import { withoutUnresolved } from "../../app/dataContext/unresolvedContext";

/**
 * @file The prefill of a menu (`{ field, source }` with herp-expressions in `source`), resolved
 * against the data context where the hook runs. Empty values and expressions that found no value
 * are left out, so a create form never gets a "Could not resolve …" text. It does the same as the
 * prefill of a menu click (MenuAction), for a host that opens the create form itself (the create
 * form in the rail of a view). MenuAction still has its own copy of these steps, until it moves to
 * herp-ui and can use this hook. Keep both the same.
 */

/** The resolved prefill of `menu`. Only `_hid` when the menu has no prefill. */
export default function useMenuPrefill(menu: IMenu | undefined): IValues {
    const input = useMemo<IValues | undefined>(() => {
        const prefill = menu && typeof menu === "object" ? menu.prefill : undefined;
        if (!prefill || prefill.length === 0) return undefined;
        const values: IValues = { _hid: "" };
        for (const entry of prefill) if (entry.field) values[entry.field] = entry.source;
        return values;
    }, [menu]);
    const { resolved, unresolved } = useDataContextResolver<IValues>(input);

    return useMemo<IValues>(() => {
        const prefill: IValues = { _hid: "" };
        for (const [key, value] of Object.entries(withoutUnresolved(resolved, unresolved) ?? {})) {
            if (key !== "_hid" && value !== undefined && value !== null && value !== "") prefill[key] = value;
        }
        return prefill;
    }, [resolved, unresolved]);
}
