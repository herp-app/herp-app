import { configTypeInfo, defineConfigType } from "../../configTypes/defineConfigType.js";

/**
 * @file Registers the app record as a configuration type. The record is the half of an app that
 * travels with the configuration tree. Its file is `system/apps/<name>.app.yml`.
 *
 * - Written by `persistApp` through ConfigurationDAO, read by `AppService.init`.
 * - Linkable: `resolve` returns the record, merged with the instance of this installation.
 * - Never captured, and an app may not ship one (validateAppConfigurations).
 * - Cached by the Resolver. It is the only `dao` type that is, so `cache` must be set here.
 * - Never reloaded: AppService keeps its list current at every write. It also owns appInstance
 *   and appSettings (LIFECYCLE_OWNERS).
 * - The schema class and AppService are imported only when they are needed.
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
