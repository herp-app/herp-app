import type { ReactNode } from "react";
import { SYSTEM_DASHBOARD_HID } from "herp-types";
import SystemCoreCard from "../../sections/admin/system/SystemCoreCard";
import SystemActionsCard from "../../sections/admin/system/SystemActionsCard";
import SystemSearchCard from "../../sections/admin/system/SystemSearchCard";

/**
 * Code widgets for configured dashboards, keyed by dashboard hid and slot id.
 *
 * The dashboard stays a real system configuration — layout, placements, menu link — and code
 * contributes only what configuration cannot express: live widgets with their own data flows.
 * The underlying mechanism is the shared `Layout` dispatcher's `slotOverrides` (the same lever
 * the views' card slots use); an override wins over whatever the configuration placed in that
 * slot, and a slot nobody overrides renders its configured content as always.
 *
 * A closed const map like `LAYOUT_ELEMENT_RENDERERS` — the next system widget is one entry here
 * plus a slot in the dashboard's layout.
 */
const DASHBOARD_SLOT_OVERRIDES: Record<string, Record<string, ReactNode>> = {
    [SYSTEM_DASHBOARD_HID]: {
        core: <SystemCoreCard />,
        actions: <SystemActionsCard />,
        search: <SystemSearchCard />,
    },
};

/** The code overrides of a dashboard, or nothing — most dashboards have none. */
export function dashboardSlotOverridesOf(dashboardHid: string): Record<string, ReactNode> | undefined {
    return DASHBOARD_SLOT_OVERRIDES[dashboardHid];
}
