import { configTypeInfo, defineConfigType } from "../configTypes/defineConfigType.js";

/**
 * @file Dashboard as a registered configuration type: the keys its `ensureDashboard` writer
 * persists, its lifecycle slot and its owning service. Linkable, capture position and folder come
 * from its herp-types CONFIG_TYPES row: linkable true — `Resolver.resolve` reads a dashboard hid
 * from DashboardService and caches it, so outputs carry populated dashboards (the target of a menu
 * action) as before. DashboardService builds the params of a designer save from these keys
 * (`ConfigTypeRegistry.toParams`), so they are the one list of what a dashboard save sends. `layouts`
 * is a configuration list a delivery merges additively (configurationListMerge). Pure: the schema class and DashboardService
 * are reached lazily.
 */

export const dashboardConfigType = defineConfigType({
    info: configTypeInfo("dashboard"),
    noun: "dashboard", nounCapitalized: "Dashboard",
    schema: async () => (await import("./DashboardSchema.js")).default,
    runtime: async () => {
        const { default: DashboardService } = await import("./DashboardService.js");
        return {
            reload: () => DashboardService.getInstance().reload(),
            getById: (hid: string) => DashboardService.getInstance().getDashboardById(hid),
        };
    },
    lifecycle: { slot: "dashboard" },
    persistence: {
        kind: "migration", identity: ["name"], writeIdentifiers: ["name", "type"],
        keys: [
            // A create writes each when it is truthy; an update writes each value sent as it is, but deletes
            // the description for a cleared one (null or ""), so a description cleared in the designer leaves the yml.
            { key: "description", keepEmpty: "nullOrEmptyString" },
            // The placements are a configuration list: a delivery merges its own in and keeps the ones of the instance.
            { key: "layouts", merge: "slotList" },
            // An update writes it when a migration sends it; a create never does, a designer save never sends it.
            { key: "deleted", onCreate: "omit", param: false },
        ],
        remove: "soft", changeKind: "keys",
    },
});
