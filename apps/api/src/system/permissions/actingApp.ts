import type { IRole } from "../user/Role.js";
import { ACTING_APP_ACTIONS, OWN_ACTIONS, grantSchemaCovers, isActingAppCheck, isActingAppEntry, isAdministratorGrant, isOwnAction } from "herp-types/utils";
import Role from "../user/Role.js";

/**
 * @file What an app acting as a user (a delegated request) keeps of the user's rights: the user's
 * data rights, an administrator's included, and the configuration reads — never administration.
 * actingAppRole copies each role, marked with the app, with the administrator grant turned into
 * allow entries on ACTING_APP_ACTIONS and without the entries only administration needs, so every
 * predicate reading role entries (isAdministrator, identity and Cloud management) answers no; the
 * permission checker lets a marked role pass no check outside actingAppMayCheck, which also keeps
 * system content read-only (asset records aside). Known limit: workflows a delegated request
 * starts (manual trigger, content events) run as the full user (Engine._resolveUser), without
 * this cap.
 */

/** The bundle of the platform's own records: identities, comments, notifications, workflow tasks, versions, vocabularies, assets, … */
const SYSTEM_CONTENT = "Content__system";

/** The system content an acting app may still write: AssetResolver writes the asset records of the user's files as the user, through the content resolver. */
const WRITABLE_SYSTEM_CONTENT: ReadonlySet<string> = new Set(["Content__system__assets"]);

/**
 * Whether a role an app acting as the user holds may count for a check of `actions` on `schema`:
 * isActingAppCheck, and system content (`Content__system`, `Content__system__…`) for reads only,
 * except WRITABLE_SYSTEM_CONTENT. Its rows are identities (users, roles, tenants, api keys, device
 * sessions) or are written by their own services on the system side (comments, notifications,
 * workflow tasks, versions, vocabulary terms), whose rules a write through the content routes
 * would skip. Own actions count as their base action.
 */
export function actingAppMayCheck(schema: string, actions: ReadonlyArray<string>): boolean {
    if (!isActingAppCheck(schema, actions)) {
        return false;
    }
    const readsOnly = actions.every((action) => (isOwnAction(action) ? OWN_ACTIONS[action] : action) === "read");
    return readsOnly || !grantSchemaCovers(SYSTEM_CONTENT, schema) || WRITABLE_SYSTEM_CONTENT.has(schema);
}

/**
 * The administrator grant as an acting app holds it: one `all` allow entry per root of
 * ACTING_APP_ACTIONS. `all` is safe — the checker drops the marked role from every check
 * actingAppMayCheck refuses — and it sorts before the role's own entries, so a disallow the
 * Admin role holds still narrows the app.
 */
function administratorAsActingApp(): IRole["permissions"] {
    return Object.keys(ACTING_APP_ACTIONS).map((schema) => ({
        label: `Administrator acting through an app: ${schema}`,
        type: "allow" as const,
        schema,
        actions: ["all"],
    }));
}

/**
 * The role as `app` (its record's hid) may use it acting for the holder: the administrator grant
 * becomes allow entries on ACTING_APP_ACTIONS, a plain entry whose root that list does not name is
 * dropped, patterns and data entries are kept (disallows and own grants included). Title, type and
 * hid stay; the input role is left unchanged.
 */
export function actingAppRole(role: Role, app: string): Role {
    const permissions = (role.permissions ?? []).flatMap((entry) =>
        isAdministratorGrant(entry) ? administratorAsActingApp() : isActingAppEntry(entry) ? [entry] : []);
    return new Role({ ...(role.values as IRole), permissions }, role.schema, { actingApp: app });
}
