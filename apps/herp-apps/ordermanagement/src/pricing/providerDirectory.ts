import type { IListResponse, RestApiQueryString } from "herp-types";
import { getHid } from "herp-types";
import { rankProviders, type InstalledApp, type ProviderRanking } from "./providedPrices.js";

/**
 * @file Which apps are installed and in which order providers win a tie, for the price
 * resolution: the apps the core lists (the app's permission "List apps") and the app setting
 * "Price providers in order". The answer is kept for a short while, a pricing run of a whole order
 * asks once. When the core does not list the apps, nothing is known and every entry stays offered.
 */

/** The key of the app setting "Price providers in order" (manifest.yml). */
export const PROVIDER_ORDER_SETTING = "priceProviderOrder";

/** Where the directory reads from (mockable in specs). */
export interface ProviderSource {
    /** The apps the core lists as installed. */
    installedApps(): Promise<Array<InstalledApp>>;
    /** The setting "Price providers in order": app names or hids. Undefined when it is not set. */
    settingOrder(): Promise<ReadonlyArray<string> | undefined>;
}

/** The slice of herp-connect's REST client the source needs. */
export interface InstalledAppsReader {
    get<T>(path: string, params?: RestApiQueryString, options?: { cache?: boolean }): Promise<{ data: T }>;
}

interface AppRecord {
    _hid?: unknown;
    name?: unknown;
    label?: unknown;
    installed?: unknown;
    deleted?: unknown;
}

/** A source on the core: `GET /apps` read as this app, and the app's own settings. */
export function createProviderSource(reader: InstalledAppsReader, readSettings: () => Promise<Record<string, unknown>>): ProviderSource {
    return {
        async installedApps() {
            // Past the connector's GET cache: an app installed or removed a moment ago counts.
            const answer = await reader.get<IListResponse<AppRecord>>("/apps", { limit: 500 }, { cache: false });
            return (answer.data.data ?? [])
                .filter((app) => app.installed === true && app.deleted !== true)
                .map((app) => ({
                    hid: getHid(app._hid as Parameters<typeof getHid>[0]),
                    ...(typeof app.name === "string" ? { name: app.name } : {}),
                    ...(typeof app.label === "string" ? { label: app.label } : {}),
                }))
                .filter((app) => app.hid !== "");
        },
        async settingOrder() {
            const value = (await readSettings())[PROVIDER_ORDER_SETTING];
            return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : undefined;
        },
    };
}

/** The ranking of the installed providers, kept for `ttlMs` and read anew after `invalidate`. */
export class ProviderDirectory {
    private _kept?: { at: number; ranking: Promise<ProviderRanking | undefined> };

    constructor(
        private readonly _source: ProviderSource,
        private readonly _ttlMs = 30_000,
        private readonly _clock: () => number = () => Date.now(),
    ) {}

    /** The installed apps in the order they win a tie, or undefined when the core does not list them. */
    public ranking(): Promise<ProviderRanking | undefined> {
        const now = this._clock();
        if (!this._kept || now - this._kept.at >= this._ttlMs) {
            this._kept = { at: now, ranking: this._read() };
        }
        return this._kept.ranking;
    }

    /** Forget the kept answer, for example after an admin saved the settings. */
    public invalidate(): void {
        this._kept = undefined;
    }

    private async _read(): Promise<ProviderRanking | undefined> {
        let installed: Array<InstalledApp>;
        try {
            installed = await this._source.installedApps();
        } catch (error) {
            console.warn(`[providedPrices] the installed apps could not be read, every provided price stays offered: ${error instanceof Error ? error.message : String(error)}`);
            return undefined;
        }
        let setting: ReadonlyArray<string> | undefined;
        try {
            setting = await this._source.settingOrder();
        } catch (error) {
            console.warn(`[providedPrices] the setting "Price providers in order" could not be read, providers rank by app: ${error instanceof Error ? error.message : String(error)}`);
        }
        return rankProviders(installed, setting);
    }
}
