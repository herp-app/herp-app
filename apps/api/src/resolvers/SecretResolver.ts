import type { ISecretStoreStatus } from "herp-types";
import { isHid, parseContentHid } from "herp-types";
import type User from "../system/user/User.js";
import type { RequestCredential } from "../system/user/UserService.js";
import type { OwnSettingsRefusal } from "./AppResolver.js";
import AppResolver from "./AppResolver.js";
import ContentResolver from "./ContentResolver.js";
import ContentService from "../system/content/ContentService.js";
import EntityService from "../system/entities/EntityService.js";
import PermissionError from "../system/permissions/PermissionError.js";
import PermissionService from "../system/permissions/PermissionService.js";
import NotFoundError from "../system/systemLogMessages/NotFoundError.js";
import SecretService from "../system/secrets/SecretService.js";
import { isSecretFieldPath } from "../system/secrets/contentSecrets.js";

/**
 * @file Permission layer over the secret store. The value of a secret goes only to the app that
 * owns the entity of its record (decision F, notes/SECRETS_PLAN.md): no role permission reaches it,
 * an administrator's neither. The keyring's state is for those who may read the system state, its
 * recovery kit for administrators only.
 */

const permissionSystemRead = PermissionService.getInstance().createPermission({
    label: "Read the core version and update state",
    type: "allow",
    schema: "System",
    actions: ["read"],
});

/** Named in the refusal of a non-administrator; never registered, the administrator grant itself decides. */
const permissionRecoveryKit = PermissionService.getInstance().createPermission({
    label: "Download and confirm the secret recovery kit (administrators only)",
    type: "allow",
    schema: "System",
    actions: ["update"],
});

/** Why a reveal was refused before the record was looked at — the route maps each to a status. */
export type SecretRevealRefusal = OwnSettingsRefusal | 'notOwner';

class SecretResolver {
    private static instance: SecretResolver;

    private constructor() {
        // The same permission as CounterResolver's — the registry dedupes it, no role needs a grant.
        PermissionService.getInstance().register(permissionSystemRead);
    }

    public static getInstance(): SecretResolver {
        if (!SecretResolver.instance) {
            SecretResolver.instance = new SecretResolver();
        }
        return SecretResolver.instance;
    }

    /** The keyring's state and the recovery kit's, for the System Manager. */
    public async status(user: User): Promise<ISecretStoreStatus> {
        PermissionService.getInstance().checkPermission(permissionSystemRead, await user.getRoles());
        return SecretService.getInstance().status();
    }

    /** The recovery kit, until it is confirmed. Administrators only: it holds every key. */
    public async recoveryKit(user: User): Promise<{ kit: string }> {
        await this._assertAdministrator(user);
        return { kit: await SecretService.getInstance().recoveryKit(user._hid.toString()) };
    }

    public async confirmRecovery(user: User): Promise<ISecretStoreStatus> {
        await this._assertAdministrator(user);
        await SecretService.getInstance().confirmRecovery(user._hid.toString());
        return SecretService.getInstance().status();
    }

    private async _assertAdministrator(user: User): Promise<void> {
        if (!PermissionService.getInstance().isAdministrator(await user.getRoles())) {
            throw new PermissionError(permissionRecoveryKit);
        }
    }

    /**
     * The value of a content record's secret, for the app that owns the record's entity: the
     * caller is the installed app itself (AppResolver.appOfCaller), the entity lies in the app's
     * bundle, the path names a secret field, and the app's user may read the record. `value` is
     * null when nothing is stored. Every reveal is logged with the app's hid.
     */
    public async reveal(args: { user: User | undefined, credential: RequestCredential | undefined, owner: string, path: Array<string> }): Promise<{ value: string | null } | { refused: SecretRevealRefusal }> {
        const caller = await AppResolver.getInstance().appOfCaller(args.user, args.credential);
        if ('refused' in caller) {
            return caller;
        }
        const notFound = new NotFoundError({ message: `There is no secret ${args.path.join("/")} of ${args.owner}.` });

        const ref = isHid(args.owner) ? parseContentHid(args.owner) : undefined;
        if (!ref) {
            throw notFound;
        }
        const { bundle: bundleName, entity: entityName } = ref;
        const entity = EntityService.getInstance().getEntityByName(bundleName, entityName);
        if (!entity) {
            throw notFound;
        }
        if (entity.bundle.toString() !== caller.app.bundle.toString()) {
            return { refused: 'notOwner' };
        }
        const schema = ContentService.getInstance().getContentSchemaByName(bundleName, entityName);
        if (!Array.isArray(args.path) || !isSecretFieldPath(schema, args.path)) {
            throw notFound;
        }
        // The app's own permissions decide whether it may see the record at all.
        const record = await ContentResolver.getInstance().getContentById({ user: args.user!, bundle: bundleName, entity: entityName, id: args.owner });
        if (!record) {
            throw notFound;
        }
        const value = await SecretService.getInstance().reveal({ owner: args.owner, path: args.path }, caller.app._hid.toString());
        return { value: value ?? null };
    }
}

export default SecretResolver;
