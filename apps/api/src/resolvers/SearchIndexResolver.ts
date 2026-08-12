import PermissionService from '../system/permissions/PermissionService.js';
import ReindexService from '../system/search/ReindexService.js';
import type {
    ReindexTypeResult,
    RepairTypeResult,
    SearchEnabledType,
} from '../system/search/ReindexService.js';
import type User from '../system/user/User.js';

const permissionManage = PermissionService.getInstance().createPermission({
    label: 'Manage the search index (reindex, drift repair)',
    type: 'allow',
    schema: `SearchIndex`,
    actions: ['manage'],
});

/** A `bundle/entity` type selector, or `undefined` for every search-enabled type. */
function parseType(type?: string): { bundle: string; entity: string } | undefined {
    if (!type) {
        return undefined;
    }
    const [bundle, entity] = type.split('/');
    if (!bundle || !entity) {
        throw new Error(`type must be in the form <bundle>/<entity>, got "${type}"`);
    }
    return { bundle, entity };
}

/**
 * Operating the search index from the outside — reindex and drift repair.
 *
 * Both are maintenance operations on the whole search subsystem, so they are gated on one
 * dedicated `SearchIndex / manage` permission rather than on any single content type's rights:
 * being allowed to edit orders is not the same as being allowed to rebuild the index. The work
 * itself runs through {@link ReindexService} (the same in-process path as the `reindex` CLI).
 */
class SearchIndexResolver {
    private static instance: SearchIndexResolver;

    private constructor() {
        PermissionService.getInstance().register(permissionManage);
    }

    public static getInstance(): SearchIndexResolver {
        if (!SearchIndexResolver.instance) {
            SearchIndexResolver.instance = new SearchIndexResolver();
        }
        return SearchIndexResolver.instance;
    }

    /** The search-enabled content types the card offers as targets. */
    public async types(user: User): Promise<SearchEnabledType[]> {
        await this._checkManage(user);
        return ReindexService.getInstance().searchEnabledTypes();
    }

    /**
     * Reindex — (re)index live content. `type` narrows it to one `bundle/entity`; omitted, it
     * runs every search-enabled type. Upsert-only: it never removes stale entries (use repair).
     */
    public async reindex(user: User, type?: string): Promise<{ types: ReindexTypeResult[]; indexed: number }> {
        await this._checkManage(user);
        const parsed = parseType(type);
        const results = parsed
            ? [{ type: `${parsed.bundle}__${parsed.entity}`, count: await ReindexService.getInstance().reindexType(parsed.bundle, parsed.entity) }]
            : await ReindexService.getInstance().reindexAll();
        return { types: results, indexed: results.reduce((sum, r) => sum + r.count, 0) };
    }

    /**
     * Drift repair — reconcile the index against the source of truth: (re)index live content and
     * delete entries the index holds that no longer exist as live content. `type` narrows it to
     * one `bundle/entity`; omitted, it repairs every search-enabled type.
     */
    public async repair(user: User, type?: string): Promise<{ types: RepairTypeResult[]; indexed: number; removed: number }> {
        await this._checkManage(user);
        const parsed = parseType(type);
        const results = parsed
            ? [await ReindexService.getInstance().repairType(parsed.bundle, parsed.entity)]
            : await ReindexService.getInstance().repairAll();
        return {
            types: results,
            indexed: results.reduce((sum, r) => sum + r.indexed, 0),
            removed: results.reduce((sum, r) => sum + r.removed, 0),
        };
    }

    private async _checkManage(user: User): Promise<void> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionManage, roles);
    }
}

export default SearchIndexResolver;
