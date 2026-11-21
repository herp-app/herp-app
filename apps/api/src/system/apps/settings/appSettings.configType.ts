import { configTypeInfo, defineConfigType } from "../../configTypes/defineConfigType.js";

/**
 * @file Registers the app settings as a configuration type. The document holds the values an
 * admin entered for the settings of an app. Its file is `system/apps/<name>.appSettings.yml`,
 * next to the app record.
 *
 * - Written only by AppSettingsService through ConfigurationDAO. Its hid is derived from the hid
 *   of the app (appOwnedHid).
 * - Read raw: a `{{config()}}` substitution would put the values of this environment into the
 *   next save.
 * - Only server code can resolve it (`Resolver.resolveServer`), to the document as the settings
 *   schema of the app reads it. `resolve` refuses it, so no output carries the values.
 * - Never captured, and an app may not ship one (validateAppConfigurations).
 * - Not cached by the Resolver: every lookup is computed from the apps AppService holds now.
 * - Loaded together with the app records (LIFECYCLE_OWNERS: app).
 * - The schema class and AppService are imported only when they are needed.
 */

export const appSettingsConfigType = defineConfigType({
    info: configTypeInfo("appSettings"),
    noun: "app settings", nounCapitalized: "App settings",
    schema: async () => (await import("./AppSettingsSchema.js")).default,
    runtime: async () => {
        const { default: AppService } = await import("../AppService.js");
        return {
            getById: (hid: string) => AppService.getInstance().getAppSettingsByHid(hid),
        };
    },
    lifecycle: { owner: "app" },
    persistence: { kind: "dao", read: "raw" },
});
