import { configTypeInfo, defineConfigType } from "../../configTypes/defineConfigType.js";

/**
 * @file Registers the app instance as a configuration type. The instance says where this
 * installation runs an app (host, container, ports). Its file is
 * `system/apps/<name>.appInstance.yml`, next to the app record, and it is gitignored.
 *
 * - Written only by AppService through ConfigurationDAO. Its hid is derived from the hid of the
 *   app (appOwnedHid).
 * - Only server code can resolve it (`Resolver.resolveServer`). `resolve` refuses it, so no output
 *   carries an instance.
 * - Never captured, and an app may not ship one (validateAppConfigurations).
 * - Not cached by the Resolver: every lookup is computed from the apps AppService holds now.
 * - Loaded together with the app records (LIFECYCLE_OWNERS: app).
 * - The schema class and AppService are imported only when they are needed.
 */

export const appInstanceConfigType = defineConfigType({
    info: configTypeInfo("appInstance"),
    noun: "app instance", nounCapitalized: "App instance",
    schema: async () => (await import("./AppInstanceSchema.js")).default,
    runtime: async () => {
        const { default: AppService } = await import("../AppService.js");
        return {
            getById: (hid: string) => AppService.getInstance().getAppInstanceByHid(hid),
        };
    },
    lifecycle: { owner: "app" },
    persistence: { kind: "dao", read: "substituted" },
});
