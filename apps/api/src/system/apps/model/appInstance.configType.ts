import { configTypeInfo, defineConfigType } from "../../configTypes/defineConfigType.js";

/**
 * @file AppInstance as a registered configuration type (B8a, D2): where this installation runs an
 * app, filed beside the app record as `system/apps/<name>.appInstance.yml` (gitignored) and written
 * by AppService alone through ConfigurationDAO (`dao`, read through ConfigurationService like the
 * record). Its hid is derived from the app's (appOwnedHid). Linkable, capture and folder come from
 * its herp-types CONFIG_TYPES row: `"server"` — server code resolves an instance hid through
 * `Resolver.resolveServer`, `resolve` refuses it, so no output ever carries one; `"never"` — a
 * capture skips it (G18 closed) and an app may not ship one (validateAppConfigurations). Never
 * cached by the Resolver (`dao`, design C5): the lookup is computed from AppService's loaded apps
 * on every call, so it follows every registration, install, update and removal. Loaded with the app
 * records (LIFECYCLE_OWNERS: app); no lifecycle slot. Pure: the schema class and AppService are
 * reached lazily.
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
