import type { IValues } from "../system/fields/BaseCollection.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { IListResponse } from "../system/utils/query/IQuery.js";
import type { IReferenceFieldSite } from "../system/usages/UsageService.js";
import ContentResolver from "./ContentResolver.js";
import PermissionError from "../system/permissions/PermissionError.js";
import SystemLogMessageService from "../system/systemLogMessages/SystemLogMessageService.js";
import UsageService, { DYNAMIC_SCAN_LIMIT, dynamicSiteMatches } from "../system/usages/UsageService.js";
import User from "../system/user/User.js";
import { mapWithConcurrency } from "../system/utils/concurrency.js";
import { CONTENT_TYPE_ROOT, typeFamilyOf, typeOfHidOrType } from "herp-types";

/**
 * @file The usage resolver. It lists where a content record is referenced, grouped by the
 * referencing field, and shows only the records the caller may read.
 */

/** Usages of one target content, grouped by referencing field site. */
export interface IUsageGroup extends IReferenceFieldSite {
    /** Referencing records the caller may read, capped per site. */
    contents: IValues[];
    /** Live matches at this site the caller may read (may exceed `contents.length`). */
    readable: number;
    /**
     * Every live match at this site — the number the delete guard counts:
     * all tenants, ignoring read permissions. `total - readable` matches are
     * hidden from this caller.
     */
    total: number;
    /** Matches the caller cannot see (`total - readable`). */
    hidden: number;
}

/** The "used in" listing: groups plus the system-wide totals across them. */
export interface IUsageListResponse extends IListResponse<IUsageGroup> {
    /** Sum of every group's `total` — what {@link UsageService.countUsages} reports. */
    total: number;
    /** Sum of every group's `hidden`. */
    hidden: number;
}

/** Cap per site — the sidebar shows a linked sample, not a full report. */
const SITE_LIMIT = 25;

/**
 * Generic "used in" lookup: where is a content record referenced? Sites come
 * from {@link UsageService} (every reference/asset field path targeting the
 * record's type, plus the dynamic-document paths that can hold any hid);
 * each site is queried through ContentResolver, so the caller only ever
 * SEES referencing records they are allowed to read. No own permission tree
 * — record exposure IS the content permission.
 *
 * Next to the readable sample every group carries the site's system-level
 * `total` (the same number the delete guard counts) so the list and the
 * guard never contradict each other: what the caller cannot read is
 * reported as a `hidden` remainder, never as "no usages".
 */
class UsageResolver {
    private static instance: UsageResolver;

    private constructor() {}

    public static getInstance(): UsageResolver {
        if (!UsageResolver.instance) {
            UsageResolver.instance = new UsageResolver();
        }
        return UsageResolver.instance;
    }

    public async usages(args: { user: User; hid: string; tenant?: string }): Promise<IUsageListResponse> {
        const { user, hid, tenant } = args;
        const targetType = typeOfHidOrType(String(hid));

        // Only content records can be usage targets (config types are not
        // referenced through content fields).
        if (typeFamilyOf(targetType) !== CONTENT_TYPE_ROOT) {
            return { data: [], length: 0, total: 0, hidden: 0 };
        }

        // Every site is its own pair of queries; they run a few at a time
        // instead of strictly one site after another.
        const sites = UsageService.getInstance().collectReferenceSites(targetType, { includeDynamic: true });
        const perSite = await mapWithConcurrency(sites, 4, async (site) => {
            const [total, { contents, readable }] = await Promise.all([
                this._countSite(site, hid),
                this._listSite({ user, site, hid, tenant }),
            ]);
            // The count is system-wide and the listing is scoped, so the
            // count can never be below the readable number — but a site the
            // count could not query (0) must not turn readable hits negative.
            const hidden = Math.max(0, total - readable);
            return (contents.length > 0 || hidden > 0)
                ? { ...site, contents, readable, total: Math.max(total, readable), hidden }
                : undefined;
        });
        const groups: IUsageGroup[] = perSite.filter((group): group is IUsageGroup => group !== undefined);

        return {
            data: groups,
            length: groups.length,
            total: groups.reduce((sum, group) => sum + group.total, 0),
            hidden: groups.reduce((sum, group) => sum + group.hidden, 0),
        };
    }

    /** The system-level match count of a site; 0 (logged) when it cannot be queried. */
    private async _countSite(site: IReferenceFieldSite, hid: string): Promise<number> {
        try {
            return await UsageService.getInstance().countSiteUsages(site, hid);
        } catch (error) {
            this._logSiteFailure("counting", site, hid, error);
            return 0;
        }
    }

    /**
     * The readable matches of a site: the capped sample plus how many there
     * are. A site the caller may not read at all yields nothing here (its
     * matches surface as `hidden`); any other failure is logged, not
     * swallowed.
     */
    private async _listSite(args: { user: User; site: IReferenceFieldSite; hid: string; tenant?: string }): Promise<{ contents: IValues[]; readable: number }> {
        const { user, site, hid, tenant } = args;
        try {
            return site.dynamic
                ? await this._listDynamicSite({ user, site, hid, tenant })
                : await this._listStaticSite({ user, site, hid, tenant });
        } catch (error) {
            if (!(error instanceof PermissionError)) {
                this._logSiteFailure("listing", site, hid, error);
            }
            return { contents: [], readable: 0 };
        }
    }

    /** Static (schema-typed) site: one `$eq` query on the path, permission-scoped. */
    private async _listStaticSite(args: { user: User; site: IReferenceFieldSite; hid: string; tenant?: string }): Promise<{ contents: IValues[]; readable: number }> {
        const { user, site, hid, tenant } = args;
        const found = await ContentResolver.getInstance().findContent({
            user,
            bundle: site.bundle,
            entity: site.entity,
            filter: { _hid: "", fields: { [site.path]: { $eq: hid } } } as IFilter,
            limit: SITE_LIMIT,
            tenant,
        });
        return { contents: found.data, readable: found.length };
    }

    /**
     * Dynamic (`dynamicDocumentValues`) site: the stored object's keys come
     * from a runtime schema, so no path query can hit the hid. Candidates are
     * narrowed by the queryable half (the path holds something) and matched
     * by VALUE in bounded pages — the same walk {@link UsageService} counts
     * with, run through the Provider so only readable records are seen.
     */
    private async _listDynamicSite(args: { user: User; site: IReferenceFieldSite; hid: string; tenant?: string }): Promise<{ contents: IValues[]; readable: number }> {
        const { user, site, hid, tenant } = args;
        const contents: IValues[] = [];
        let readable = 0;
        let skip = 0;
        for (;;) {
            const page = await ContentResolver.getInstance().findContent({
                user,
                bundle: site.bundle,
                entity: site.entity,
                filter: { _hid: "", fields: { [site.path]: { $exists: true } } } as IFilter,
                limit: DYNAMIC_SCAN_LIMIT,
                skip,
                tenant,
            });
            for (const values of page.data) {
                if (!dynamicSiteMatches(values, site, hid)) { continue; }
                readable++;
                if (contents.length < SITE_LIMIT) { contents.push(values); }
            }
            if (page.data.length < DYNAMIC_SCAN_LIMIT) { break; }
            skip += page.data.length;
        }
        return { contents, readable };
    }

    private _logSiteFailure(step: "counting" | "listing", site: IReferenceFieldSite, hid: string, error: unknown): void {
        SystemLogMessageService.getInstance().log({
            message: `Usages: ${step} usages of "${hid}" at ${site.bundle}/${site.entity} "${site.path}" failed`,
            variant: "error",
            source: "server",
            category: "data",
            readableOnUi: false,
            details: error instanceof Error ? (error.stack ?? error.message) : String(error),
        });
    }
}

export default UsageResolver;
