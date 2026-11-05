import { configTypeInfo, defineConfigType } from "../../configTypes/defineConfigType.js";

/**
 * @file AppSettings as a registered configuration type: the admin's values for an app's settings,
 * filed beside the app record as `system/apps/<name>.appSettings.yml` and written by
 * AppSettingsService alone through ConfigurationDAO (`dao`, read raw: a `{{config()}}` substitution
 * would carry this environment's values into the next save). Its hid is derived from the app's
 * (appOwnedHid). Linkable, capture and folder come from its herp-types CONFIG_TYPES row: `"server"`
 * — server code resolves a settings hid through `Resolver.resolveServer` to the document read
 * through the app's settings schema, `resolve` refuses it, so no output ever carries the values;
 * `"never"` — a capture skips it and an app may not ship one (validateAppConfigurations). Never
 * cached by the Resolver (`dao`): the lookup is computed from AppService's loaded apps on every
 * call. Loaded with the app records (LIFECYCLE_OWNERS: app); no lifecycle slot. Pure: the schema
 * class and AppService are reached lazily.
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
