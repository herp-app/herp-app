import { readMarketplaceCatalog } from "herp-types";
import type { HerpId, IMarketplaceApp, IMarketplaceEntry } from "herp-types";
import AppError from "../AppError.js";
import { parseImageReference, sameRepository } from "../runtime/image/imageReference.js";
import type { IImageReference } from "../runtime/image/imageReference.js";
import { getHid } from "../../utils/helper.js";

/**
 * @file The marketplace catalog in the core. For now herp.app serves it as a static JSON; later a
 * marketplace api takes its place behind the same method. The catalog is fetched only when someone
 * opens the marketplace, kept for a while, and served from the last good copy when herp.app does not
 * answer. `matchMarketplaceApps` adds the app record that comes from the same image repository.
 *
 * The address is compiled in and deliberately not configurable, so no one points a core at another
 * marketplace.
 */

/** herp.app's catalog. */
export const MARKETPLACE_URL = "https://herp.app/marketplace/apps.json";

/**
 * Whether this herp can install apps from the marketplace: only a container runtime can pull an
 * app's image and run it.
 */
export function canInstallApps(provider: string | undefined): boolean {
    return provider !== undefined && provider !== "none";
}

/** How long a fetched catalog is used before it is fetched again. */
const CACHE_MS = 15 * 60 * 1000;
/** How long the core waits for herp.app. */
const TIMEOUT_MS = 10 * 1000;

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export interface IMarketplaceServiceOptions {
    url: string;
    fetch?: Fetch;
    now?: () => number;
    cacheMs?: number;
}

export default class MarketplaceService {
    private static instance: MarketplaceService;

    private readonly url: string;
    private readonly fetcher: Fetch;
    private readonly now: () => number;
    private readonly cacheMs: number;
    private cached?: { apps: Array<IMarketplaceApp>; at: number };

    constructor(options: IMarketplaceServiceOptions) {
        this.url = options.url;
        this.fetcher = options.fetch ?? ((url, init) => fetch(url, init));
        this.now = options.now ?? Date.now;
        this.cacheMs = options.cacheMs ?? CACHE_MS;
    }

    public static getInstance(): MarketplaceService {
        if (!MarketplaceService.instance) {
            MarketplaceService.instance = new MarketplaceService({ url: MARKETPLACE_URL });
        }
        return MarketplaceService.instance;
    }

    /**
     * The apps of the catalog. A fresh copy comes from the cache. A failed fetch falls back to the
     * last good copy, however old.
     *
     * @throws AppError `noConnection` when there is neither a catalog nor a copy of one.
     */
    public async getCatalog(): Promise<Array<IMarketplaceApp>> {
        if (this.cached && this.now() - this.cached.at < this.cacheMs) {
            return this.cached.apps;
        }
        try {
            const apps = await this.fetchCatalog();
            this.cached = { apps, at: this.now() };
            return apps;
        } catch (e) {
            if (this.cached) {
                console.warn(`Marketplace: ${(e as Error).message}, the last catalog is used`);
                return this.cached.apps;
            }
            throw new AppError("noConnection", `The marketplace is not reachable: ${(e as Error).message}`);
        }
    }

    private async fetchCatalog(): Promise<Array<IMarketplaceApp>> {
        const response = await this.fetcher(this.url, {
            headers: { accept: "application/json" },
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!response.ok) {
            throw new Error(`${this.url} answered ${response.status}`);
        }
        const { apps, skipped } = readMarketplaceCatalog(await response.json(), this.url);
        if (skipped.length) {
            console.warn(`Marketplace: entries left out: ${skipped.join("; ")}`);
        }
        return apps;
    }
}

function referenceOf(image: string | undefined): IImageReference | undefined {
    if (!image) {
        return undefined;
    }
    try {
        return parseImageReference(image);
    } catch {
        return undefined;
    }
}

/** What of an app record the match needs. */
export interface IMarketplaceAppRecord {
    _hid?: HerpId;
    name?: string;
    image?: string;
    installed?: boolean;
}

/**
 * Every catalog app with its app record: the one with the app's name (an app that runs elsewhere
 * has no image), or else the one from the same image repository, whatever tag either one names.
 */
export function matchMarketplaceApps(catalog: Array<IMarketplaceApp>, apps: Array<IMarketplaceAppRecord>): Array<IMarketplaceEntry> {
    const known = apps.map((app) => ({ app, reference: referenceOf(app.image) }));
    return catalog.map((entry) => {
        const reference = referenceOf(entry.image);
        const match = (entry.name ? known.find((item) => item.app.name === entry.name) : undefined)
            ?? (reference ? known.find((item) => item.reference !== undefined && sameRepository(item.reference, reference)) : undefined);
        if (!match) {
            return { ...entry };
        }
        return { ...entry, appId: getHid(match.app._hid), installed: match.app.installed === true };
    });
}
