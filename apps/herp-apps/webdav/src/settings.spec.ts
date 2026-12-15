import { applySettings, configFromSettings, type ISettingsTargets, type IWebdavSettings } from "./settings.js";
import type { INotifyConfig, IWebdavAppConfig } from "./types.js";

/**
 * @file Specs of the step from the app settings to the configuration the resolver and the notifier
 * read: the `mounts` text is parsed and only its usable nodes are served, the other settings pass
 * as they are, and an empty or unset setting falls back to the defaults of the reader.
 */

describe("configFromSettings", () => {
    it("serves no folders and leaves every default to the reader when nothing is set", () => {
        const applied = configFromSettings({});
        expect(applied.config).toEqual({ mounts: [] });
        expect(applied.parsed).toEqual({ mounts: [], problems: [] });
    });

    it("treats values the core stores as null like unset ones", () => {
        const applied = configFromSettings({ mounts: null, listLimit: null, listCacheTtlMs: null, traceRequests: null, notifications: null });
        expect(applied.config).toEqual({ mounts: [] });
    });

    it("parses the folders and passes the other settings on", () => {
        const mounts = [{ name: "orders", label: "Aufträge", entity: "crm__order" }];
        const applied = configFromSettings({
            mounts: JSON.stringify(mounts),
            listLimit: 50,
            listCacheTtlMs: 0,
            traceRequests: true,
            notifications: { enabled: false, throttleMs: 1000, maxPerMinute: 3, minSeverity: "warning", log: false },
        });
        expect(applied.config).toEqual({
            mounts,
            listLimit: 50,
            listCacheTtlMs: 0,
            traceRequests: true,
            notifications: { enabled: false, throttleMs: 1000, maxPerMinute: 3, minSeverity: "warning", log: false },
        });
        expect(applied.parsed.problems).toEqual([]);
    });

    it("leaves out the notification values that are not set", () => {
        const applied = configFromSettings({ notifications: { enabled: true, throttleMs: null, maxPerMinute: null, minSeverity: null, log: null } });
        expect(applied.config.notifications).toEqual({ enabled: true });
    });

    it("serves only the usable folders and hands the problems back for the log", () => {
        const applied = configFromSettings({
            mounts: JSON.stringify([
                { name: "orders", entity: "crm__order" },
                { label: "no name", entity: "crm__order" },
            ]),
        });
        expect(applied.config.mounts).toEqual([{ name: "orders", entity: "crm__order" }]);
        expect(applied.parsed.problems).toHaveLength(1);
    });

    it("serves no folder of a text that is no JSON", () => {
        const applied = configFromSettings({ mounts: "[{" });
        expect(applied.config.mounts).toEqual([]);
        expect(applied.parsed.syntaxError?.message).toBe("The text is no valid JSON: {error}");
    });
});

/** Targets that record what they were given. */
function recordingTargets() {
    const resolved: Array<IWebdavAppConfig> = [];
    const notified: Array<INotifyConfig> = [];
    const lines: Array<{ level: "info" | "warn" | "error"; obj: unknown; msg?: string }> = [];
    const targets: ISettingsTargets = {
        resolver: { configure: (config) => { resolved.push(config); } },
        notifier: { configure: (config) => { notified.push(config); } },
        deps: { traceRequests: false },
        log: {
            info: (obj, msg) => { lines.push({ level: "info", obj, msg }); },
            warn: (obj, msg) => { lines.push({ level: "warn", obj, msg }); },
            error: (obj, msg) => { lines.push({ level: "error", obj, msg }); },
        },
    };
    return { targets, resolved, notified, lines };
}

describe("applySettings", () => {
    it("hands the settings to the resolver, the notifier and the request trace", async () => {
        const { targets, resolved, notified } = recordingTargets();
        const settings: IWebdavSettings = {
            mounts: JSON.stringify([{ name: "orders", entity: "crm__order" }]),
            listLimit: 20,
            traceRequests: true,
            notifications: { enabled: false },
        };
        await applySettings(async () => settings, targets);

        expect(resolved).toEqual([{ mounts: [{ name: "orders", entity: "crm__order" }], listLimit: 20, traceRequests: true, notifications: { enabled: false } }]);
        expect(notified).toEqual([{ enabled: false }]);
        expect(targets.deps.traceRequests).toBe(true);
    });

    it("switches the trace and the notifier back to their defaults when the settings are emptied", async () => {
        const { targets, notified } = recordingTargets();
        targets.deps.traceRequests = true;
        await applySettings(async () => ({}), targets);
        expect(targets.deps.traceRequests).toBe(false);
        expect(notified).toEqual([{}]);
    });

    it("writes every problem of the folders as one line to the log", async () => {
        const { targets, lines } = recordingTargets();
        await applySettings(async () => ({
            mounts: JSON.stringify([{ name: "orders", label: "Aufträge", entity: "crm__order", children: [{ reference: "" }] }]),
        }), targets);
        expect(lines).toContainEqual({ level: "warn", obj: { problem: "Aufträge › Folder: Choose a field" }, msg: "a folder of the app settings is left out" });
    });

    it("writes a broken text as an error, and serves no folders", async () => {
        const { targets, resolved, lines } = recordingTargets();
        await applySettings(async () => ({ mounts: "[" }), targets);
        expect(resolved[0]?.mounts).toEqual([]);
        expect(lines.some((line) => line.level === "error" && String(line.msg).includes("folders of the app settings"))).toBe(true);
    });

    it("keeps the configuration in force when the settings cannot be read", async () => {
        const { targets, resolved, notified, lines } = recordingTargets();
        targets.deps.traceRequests = true;
        await applySettings(async () => { throw new Error("the core refused the read"); }, targets);
        expect(resolved).toEqual([]);
        expect(notified).toEqual([]);
        expect(targets.deps.traceRequests).toBe(true);
        expect(lines).toEqual([expect.objectContaining({ level: "error", msg: "reading the app settings failed, the folders stay as they are" })]);
    });
});
