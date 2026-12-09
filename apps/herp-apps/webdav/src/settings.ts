import { fillMountMessage, formatMountProblem, parseMountsText, usableMounts, type IParsedMounts } from "./mounts/mountTree.js";
import type { IDavDependencies } from "./dav.js";
import type { ILogger } from "./logger.js";
import type Notifier from "./notifier.js";
import type { Severity } from "./notifyCases.js";
import type WebdavResolver from "./resolver.js";
import type { INotifyConfig, IWebdavAppConfig } from "./types.js";

/**
 * @file From the app settings to the configuration the resolver and the notifier read. An admin
 * sets them in herp (the `settings` block of manifest.yml declares them). The folder tree is the
 * setting `mounts`, the JSON text of the mount list, which the editor widget writes. Only its
 * usable nodes are served; the problems go back to the caller for the log. The core stores an
 * unset value as null, which counts as unset here, so the readers keep their defaults.
 * `applySettings` reads them and hands them on, at start and each time an admin saves them.
 */

/** The notification settings as the core stores them. */
export interface IWebdavNotificationSettings {
    enabled?: boolean | null;
    throttleMs?: number | null;
    maxPerMinute?: number | null;
    minSeverity?: Severity | null;
    log?: boolean | null;
}

/** The app settings as the core hands them out (`app.settings()`). */
export interface IWebdavSettings {
    mounts?: string | null;
    listLimit?: number | null;
    listCacheTtlMs?: number | null;
    traceRequests?: boolean | null;
    notifications?: IWebdavNotificationSettings | null;
}

/** The configuration to apply, and the folder tree as it was read. */
export interface IAppliedSettings {
    config: IWebdavAppConfig;
    parsed: IParsedMounts;
}

/** The entries of an object without the unset ones. */
function withoutUnset<T extends object>(values: T): { [K in keyof T]?: Exclude<T[K], null> } {
    return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null && value !== undefined)) as { [K in keyof T]?: Exclude<T[K], null> };
}

/** The configuration the settings describe. */
export function configFromSettings(settings: IWebdavSettings): IAppliedSettings {
    const parsed = parseMountsText(settings.mounts);
    const config: IWebdavAppConfig = {
        mounts: usableMounts(parsed.mounts, parsed.problems),
        ...withoutUnset({ listLimit: settings.listLimit, listCacheTtlMs: settings.listCacheTtlMs, traceRequests: settings.traceRequests }),
    };
    if (settings.notifications) {
        config.notifications = withoutUnset(settings.notifications) as INotifyConfig;
    }
    return { config, parsed };
}

/** What the settings are handed to: the parts of the running app that follow them. */
export interface ISettingsTargets {
    resolver: Pick<WebdavResolver, "configure">;
    notifier: Pick<Notifier, "configure">;
    /** The dependencies of the DAV routes: the request trace reads its switch here per request. */
    deps: Pick<IDavDependencies, "traceRequests">;
    log: ILogger;
}

/**
 * Reads the settings and hands them to the running app. A left-out folder and a text that is no
 * JSON are written to the log. When the settings cannot be read, everything stays as it is.
 */
export async function applySettings(read: () => Promise<IWebdavSettings>, targets: ISettingsTargets): Promise<void> {
    let settings: IWebdavSettings;
    try {
        settings = await read();
    } catch (err) {
        targets.log.error({ err }, "reading the app settings failed, the folders stay as they are");
        return;
    }
    const { config, parsed } = configFromSettings(settings);
    targets.resolver.configure(config);
    targets.notifier.configure(config.notifications ?? {});
    targets.deps.traceRequests = config.traceRequests ?? false;

    if (parsed.syntaxError) {
        targets.log.error({ problem: fillMountMessage(parsed.syntaxError) }, "the folders of the app settings cannot be read, no folder is served");
    }
    for (const problem of parsed.problems) {
        targets.log.warn({ problem: formatMountProblem(parsed.mounts, problem) }, "a folder of the app settings is left out");
    }
    targets.log.info({ mounts: (config.mounts ?? []).map((mount) => mount.name) }, "app settings applied");
}
