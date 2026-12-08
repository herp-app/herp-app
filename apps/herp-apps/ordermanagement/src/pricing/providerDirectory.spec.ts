import { describe, expect, it, jest } from "@jest/globals";
import type { RestApiQueryString } from "herp-types";
import { createProviderSource, PROVIDER_ORDER_SETTING, ProviderDirectory, type InstalledAppsReader, type ProviderSource } from "./providerDirectory.js";

/**
 * @file Specs of the provider directory: which apps are installed and in which order providers win
 * a tie (the app setting first), read from the core and kept for a short while, and what a pricing
 * run gets when the core cannot tell.
 */

const OLDER = "App.6100000000000000000000a1";
const NEWER = "App.6a00000000000000000000b2";

function source(overrides: Partial<ProviderSource> = {}): ProviderSource & { appReads: number; settingReads: number } {
    const counts = { appReads: 0, settingReads: 0 };
    return Object.assign(counts, {
        installedApps: overrides.installedApps ?? (async () => {
            counts.appReads += 1;
            return [{ hid: NEWER, name: "contracts.example.com", label: "Contracts" }, { hid: OLDER, name: "supplier.example.com", label: "Supplier prices" }];
        }),
        settingOrder: overrides.settingOrder ?? (async () => {
            counts.settingReads += 1;
            return ["contracts.example.com"];
        }),
    });
}

describe("ProviderDirectory", () => {
    it("ranks the installed apps with the setting first and keeps the answer for a while", async () => {
        let now = 1_000;
        const read = source();
        const directory = new ProviderDirectory(read, 30_000, () => now);
        expect(await directory.ranking()).toEqual({ order: [NEWER, OLDER], labels: { [NEWER]: "Contracts", [OLDER]: "Supplier prices" } });
        now += 29_000;
        await directory.ranking();
        expect(read.appReads).toBe(1);
        now += 2_000;
        await directory.ranking();
        expect(read.appReads).toBe(2);
        // A saved setting is read on the next run.
        directory.invalidate();
        await directory.ranking();
        expect(read.settingReads).toBe(3);
    });

    it("answers nothing known when the core does not list the apps, so every entry stays offered", async () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
        const directory = new ProviderDirectory(source({ installedApps: async () => { throw new Error("403"); } }));
        expect(await directory.ranking()).toBeUndefined();
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });

    it("ranks by app hid when the setting cannot be read", async () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
        const directory = new ProviderDirectory(source({ settingOrder: async () => { throw new Error("notInstalled"); } }));
        expect((await directory.ranking())?.order).toEqual([OLDER, NEWER]);
        warn.mockRestore();
    });
});

describe("createProviderSource", () => {
    it("lists the installed apps of the core, uncached, and reads the setting", async () => {
        const calls: Array<{ path: string; params?: RestApiQueryString; options?: { cache?: boolean } }> = [];
        const reader: InstalledAppsReader = {
            async get<T>(path: string, params?: RestApiQueryString, options?: { cache?: boolean }): Promise<{ data: T }> {
                calls.push({ path, params, options });
                const data = { data: [
                    { _hid: OLDER, name: "supplier.example.com", label: "Supplier prices", installed: true },
                    { _hid: NEWER, name: "contracts.example.com", label: "Contracts", installed: false },
                    { _hid: "App.6900000000000000000000c3", name: "gone.example.com", label: "Gone", installed: true, deleted: true },
                ], length: 3 };
                return { data: data as unknown as T };
            },
        };
        const settings = async () => ({ [PROVIDER_ORDER_SETTING]: ["contracts.example.com", 7, ""], other: true });
        const made = createProviderSource(reader, settings);
        expect(await made.installedApps()).toEqual([{ hid: OLDER, name: "supplier.example.com", label: "Supplier prices" }]);
        expect(calls).toEqual([{ path: "/apps", params: { limit: 500 }, options: { cache: false } }]);
        expect(await made.settingOrder()).toEqual(["contracts.example.com", ""]);
        expect(await createProviderSource(reader, async () => ({})).settingOrder()).toBeUndefined();
    });
});
