import type HerpConnect from "herp-connect";
import type {
    HerpNavGroup,
    HerpNavigation,
    HerpPage,
    HerpSite,
    MinimalLogger,
    SyncResult,
    WebsiteServiceConfig,
} from "./types.js";
import { ProxyClient } from "./proxy-client.js";
import { transformNavigation, transformPage } from "./transform.js";

export type { SyncResult };

export class SyncManager {
    private readonly proxy: ProxyClient;
    private running = false;

    constructor(
        private readonly connector: HerpConnect,
        private readonly config: WebsiteServiceConfig,
        private readonly log: MinimalLogger,
    ) {
        this.proxy = new ProxyClient(config.proxyUrl);
    }

    get isRunning(): boolean {
        return this.running;
    }

    async syncAll(): Promise<SyncResult[]> {
        if (this.running) {
            this.log.warn("syncAll skipped: already running");
            return [];
        }
        this.running = true;
        try {
            const sites = await this.listSites();
            this.log.info({ count: sites.length }, "syncing sites");
            const results: SyncResult[] = [];
            for (const site of sites) {
                results.push(await this.syncSite(site));
            }
            return results;
        } finally {
            this.running = false;
        }
    }

    async syncSite(site: HerpSite): Promise<SyncResult> {
        const pages = await this.listPagesForSite(site._hid);
        const byHid = new Map(pages.map((p) => [p._hid, p] as const));
        const payloads = pages
            .filter((p) => !p.deleted)
            .map((p) => transformPage(p, byHid));
        await this.proxy.fullSync(site._hid, payloads);

        const [navigations, navGroups] = await Promise.all([
            this.listNavigationsForSite(site._hid),
            this.listNavGroupsForSite(site._hid),
        ]);
        const groupsByHid = new Map(
            navGroups.map((g) => [g._hid, g] as const),
        );
        const navPayloads = navigations
            .map((n) => transformNavigation(n, byHid, groupsByHid))
            .filter((n): n is NonNullable<typeof n> => n !== null);
        await this.proxy.replaceAllNavs(site._hid, navPayloads);

        this.log.info(
            {
                siteId: site._hid,
                pageCount: payloads.length,
                navCount: navPayloads.length,
            },
            "site synced",
        );
        return { siteId: site._hid, pageCount: payloads.length };
    }

    private async listSites(): Promise<HerpSite[]> {
        const response = await this.connector.content.listRaw<HerpSite>(
            this.config.websiteBundle,
            "site",
        );
        return response.data;
    }

    private async listNavigationsForSite(
        siteId: string,
    ): Promise<HerpNavigation[]> {
        const response = await this.connector.content.listRaw<HerpNavigation>(
            this.config.websiteBundle,
            "navigation",
            {
                filter: JSON.stringify({
                    fields: { website: { $eq: siteId } },
                }),
            },
        );
        return response.data;
    }

    private async listNavGroupsForSite(
        siteId: string,
    ): Promise<HerpNavGroup[]> {
        const response = await this.connector.content.listRaw<HerpNavGroup>(
            this.config.websiteBundle,
            "navGroup",
            {
                filter: JSON.stringify({
                    fields: { website: { $eq: siteId } },
                }),
            },
        );
        return response.data;
    }

    private async listPagesForSite(siteId: string): Promise<HerpPage[]> {
        // Filter syntax mirrors apps/services/integrator/src/transformers/resolve.ts:
        // JSON-stringified { fields: { fieldName: { $eq: value } } }.
        const response = await this.connector.content.listRaw<HerpPage>(
            this.config.websiteBundle,
            "page",
            {
                filter: JSON.stringify({
                    fields: { website: { $eq: siteId } },
                }),
            },
        );
        return response.data;
    }
}
