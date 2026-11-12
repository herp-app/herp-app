import type User from "../system/user/User.js";
import { isPrivileged, ruleFor, viewerOf } from "../system/permissions/guardedEntities.js";

/**
 * @file What the api key form needs to know of the viewer beyond the content api: whether they may
 * issue a key for another user. That is the administrator's alone (the guarded rule of api keys);
 * the create itself is judged again by the content api, which refuses another owner for anyone
 * else. Only the api key form asks this: the owner of other content is never chosen in a form.
 */
export interface IApiKeyIssueInfo {
    issueForOthers: boolean;
}

class ApiKeyResolver {
    private static instance: ApiKeyResolver;

    public static getInstance(): ApiKeyResolver {
        if (!ApiKeyResolver.instance) {
            ApiKeyResolver.instance = new ApiKeyResolver();
        }
        return ApiKeyResolver.instance;
    }

    /** Whether `user` may issue api keys for other users. */
    public async getIssueInfo(user: User): Promise<IApiKeyIssueInfo> {
        const rule = ruleFor("system", "userApiKeys");
        const viewer = viewerOf(user, await user.getRoles());
        return { issueForOthers: rule !== undefined && isPrivileged(rule, viewer) };
    }
}

export default ApiKeyResolver;
