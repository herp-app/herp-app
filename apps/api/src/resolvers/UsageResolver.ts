import type { IValues } from "../system/fields/BaseCollection.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { IListResponse } from "../system/utils/query/IQuery.js";
import type { IReferenceFieldSite } from "../system/usages/UsageService.js";
import ContentResolver from "./ContentResolver.js";
import UsageService from "../system/usages/UsageService.js";
import User from "../system/user/User.js";

/** Usages of one target content, grouped by referencing field site. */
export interface IUsageGroup extends IReferenceFieldSite {
    /** Referencing records (permission-filtered), capped per site. */
    contents: IValues[];
    /** Total matches at this site (may exceed `contents.length`). */
    total: number;
}

/** Cap per site — the sidebar shows a linked sample, not a full report. */
const SITE_LIMIT = 25;

/**
 * Generic "used in" lookup: where is a content record referenced? Sites come
 * from {@link UsageService} (every reference/asset field path targeting the
 * record's type); each site is queried through ContentResolver, so the
 * caller only ever sees referencing records they are allowed to read.
 * No own permission tree — result exposure IS the content permission.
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

    public async usages(args: { user: User; hid: string; tenant?: string }): Promise<IListResponse<IUsageGroup>> {
        const { user, hid, tenant } = args;
        const targetType = String(hid).split(".")[0] ?? "";

        // Only content records can be usage targets (config types are not
        // referenced through content fields).
        if (!targetType.startsWith("Content__")) {
            return { data: [], length: 0 };
        }

        const groups: IUsageGroup[] = [];
        for (const site of UsageService.getInstance().collectReferenceSites(targetType)) {
            try {
                const found = await ContentResolver.getInstance().findContent({
                    user,
                    bundle: site.bundle,
                    entity: site.entity,
                    filter: { _hid: "", fields: { [site.path]: { $eq: hid } } } as IFilter,
                    limit: SITE_LIMIT,
                    tenant,
                });
                if (found.data.length > 0) {
                    groups.push({ ...site, contents: found.data, total: found.length });
                }
            } catch {
                // Site not readable for this user (or not filterable) — the
                // usage list simply omits it.
            }
        }

        return { data: groups, length: groups.length };
    }
}

export default UsageResolver;
