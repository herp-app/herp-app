import { configTypeInfo, defineConfigType } from "../../configTypes/defineConfigType.js";

/**
 * @file App as a registered configuration type: the app record, the half of an app that travels with
 * the configuration tree, filed as `system/apps/<name>.app.yml` and written by persistApp through
 * ConfigurationDAO (`dao`, read through ConfigurationService by AppService.init). Linkable,
 * capture and folder come from its herp-types CONFIG_TYPES row: linkable true — `resolve` hands a
 * record out, merged with this installation's instance as AppService holds it; `"never"` — a capture
 * skips it and an app may not ship one (validateAppConfigurations). The one `dao` type the Resolver
 * caches, so `cache` has to say so: without it a resolved app would be looked up anew on every call
 * and a primed one refused. Never reloaded (its lifecycle slot): AppService keeps its registry current
 * at every write and owns appInstance and appSettings (LIFECYCLE_OWNERS). Pure: the schema class and
 * AppService are reached lazily.
 */

export const appConfigType = defineConfigType({
    info: configTypeInfo("app"),
    noun: "app", nounCapitalized: "App",
    cache: true,
    schema: async () => (await import("./AppSchema.js")).default,
    runtime: async () => {
        const { default: AppService } = await import("../AppService.js");
        return {
            getById: (hid: string) => AppService.getInstance().getAppById(hid),
        };
    },
    lifecycle: { slot: "app" },
    persistence: { kind: "dao", read: "substituted" },
});
