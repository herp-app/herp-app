import type { ReactNode } from "react";
import { ADMIN_DASHBOARD_HID, SYSTEM_DASHBOARD_HID } from "herp-types";
import SystemCoreCard from "../../sections/admin/system/SystemCoreCard";
import SystemActionsCard from "../../sections/admin/system/SystemActionsCard";
import SystemSearchCard from "../../sections/admin/system/SystemSearchCard";
import SystemCloudCard from "../../sections/admin/system/SystemCloudCard";
import SystemCountersCard from "../../sections/admin/system/SystemCountersCard";
import SystemSecretsCard from "../../sections/admin/system/SystemSecretsCard";
import AdminOnboardingCard from "../../sections/admin/dashboard/AdminOnboardingCard";
import AdminInstallationCard from "../../sections/admin/dashboard/AdminInstallationCard";
import AdminServicesCard from "../../sections/admin/dashboard/AdminServicesCard";
import AdminAppUpdatesCard from "../../sections/admin/dashboard/AdminAppUpdatesCard";
import AdminWorkflowJobsCard from "../../sections/admin/dashboard/AdminWorkflowJobsCard";
import AdminOpenTasksCard from "../../sections/admin/dashboard/AdminOpenTasksCard";
import AdminLatestLogsCard from "../../sections/admin/dashboard/AdminLatestLogsCard";
import AdminBroadcastCard from "../../sections/admin/dashboard/AdminBroadcastCard";

/**
 * @file The code widgets mounted into slots of configured dashboards (System Manager, Admin
 * Overview), keyed by dashboard hid and slot id.
 */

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
        cloud: <SystemCloudCard />,
        counters: <SystemCountersCard />,
        secrets: <SystemSecretsCard />,
    },
    // The Admin Overview's live tiles. The config tiles (onboarding, latest
    // changes) are placed in the dashboard configuration itself.
    [ADMIN_DASHBOARD_HID]: {
        onboarding: <AdminOnboardingCard />,
        installKpi: <AdminInstallationCard />,
        systemVersion: <SystemCoreCard />,
        servicesHealth: <AdminServicesCard />,
        appUpdates: <AdminAppUpdatesCard />,
        openTasks: <AdminOpenTasksCard />,
        workflowJobs: <AdminWorkflowJobsCard />,
        latestLogs: <AdminLatestLogsCard />,
        notificationBroadcast: <AdminBroadcastCard />,
    },
};

/** The code overrides of a dashboard, or nothing — most dashboards have none. */
export function dashboardSlotOverridesOf(dashboardHid: string): Record<string, ReactNode> | undefined {
    return DASHBOARD_SLOT_OVERRIDES[dashboardHid];
}
