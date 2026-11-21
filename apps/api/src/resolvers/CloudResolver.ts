import type { ICloudConnectClaimRequest, ICloudConnectEntitlement, ICloudConnectStatus, ICloudConnectTunnelRequest } from 'herp-types';
import { isHidOfType } from 'herp-types';
import { CLOUD_CLAIM_LABEL_MAX_LENGTH, CLOUD_PAIRING_CODE_MAX_LENGTH } from 'herp-types/cloud';
import { CLOUD_PERMISSION_SCHEMA, isCloudManageEntry, isCloudManageGrant } from 'herp-types/utils';
import BundleService from '../system/bundles/BundleService.js';
import PermissionError from '../system/permissions/PermissionError.js';
import PermissionService from '../system/permissions/PermissionService.js';
import { viewerOf } from '../system/permissions/guardedEntities.js';
import CloudConnectService from '../system/cloud/CloudConnectService.js';
import { CloudConnectError } from '../system/cloud/cloudErrors.js';
import { isCloudTunnelContentAccess } from '../system/cloud/tunnel/tunnelRoutes.js';
import { CloudTunnelError } from '../system/cloud/tunnel/tunnelErrors.js';
import UserService from '../system/user/UserService.js';
import type Role from '../system/user/Role.js';
import type User from '../system/user/User.js';

/**
 * @file The permission layer of Cloud Connect: `System__cloud` read (status, entitlement) and manage
 * (pair, disconnect, reconnect; explicit grants and administrators only), and the decisions the
 * envelope guard asks for every tunnelled request — which callers may go on and which records the
 * tunnel may write.
 */

const permissionRead = PermissionService.getInstance().createPermission({
    label: 'Read the herp Cloud connection',
    type: 'allow',
    schema: CLOUD_PERMISSION_SCHEMA,
    actions: ['read'],
});

const permissionManage = PermissionService.getInstance().createPermission({
    label: 'Pair, disconnect and reconnect herp Cloud',
    type: 'allow',
    schema: CLOUD_PERMISSION_SCHEMA,
    actions: ['manage'],
});

/**
 * Whether a role manages Cloud Connect: it holds an explicit grant (`isCloudManageGrant`) and no
 * `disallow` entry that names the same takes it back. Judged on the exact entries of the one role,
 * like identity management: the permission check matches schemas as patterns, so a broad
 * `System: all` would otherwise stand in for it.
 */
function roleManagesCloud(role: Role): boolean {
    const entries = role?.permissions ?? [];
    return entries.some(isCloudManageGrant) && !entries.some((entry) => entry.type === 'disallow' && isCloudManageEntry(entry));
}

/** A route parameter as a string, when it is one. */
function parameterOf(params: unknown, name: string): string | undefined {
    if (typeof params !== 'object' || params === null) {
        return undefined;
    }
    const value: unknown = (params as Record<string, unknown>)[name];
    return typeof value === 'string' ? value : undefined;
}

/** Code points, the way cloud-api's schema counts a string's length. */
function lengthOf(value: string): number {
    return [...value].length;
}

/**
 * Permission layer over Cloud Connect (`System__cloud`).
 *
 * `read` shows the connection's state and, like any System permission, comes with a `System` read
 * grant. `manage` pairs, disconnects and reconnects: pairing makes the installation reachable from
 * the internet under an account outside it, so it never comes along with a grant made for something
 * else. Only administrators and roles granting exactly `System__cloud: manage` hold it, whatever
 * broader `System` grant a role has; and it is seeded on no role, not even the installation's
 * user role. Whoever manages may also read.
 *
 * It also decides who may go on through the tunnel, and to which records (`assertTunnelCaller`,
 * `assertTunnelTarget`), which the REST stack's envelope guard asks for every tunnelled request.
 *
 * @class CloudResolver
 */
class CloudResolver {
    private static instance: CloudResolver;

    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionRead);
        permissionService.register(permissionManage);
    }

    public static getInstance(): CloudResolver {
        if (!CloudResolver.instance) {
            CloudResolver.instance = new CloudResolver();
        }
        return CloudResolver.instance;
    }

    /** The System card's state, with whether the viewer may act on it. */
    public async getStatus(user: User): Promise<ICloudConnectStatus> {
        const canManage = await this._readOrManage(user);
        return CloudConnectService.getInstance().getStatus(canManage);
    }

    /** The entitlement alone. */
    public async getEntitlement(user: User): Promise<ICloudConnectEntitlement> {
        await this._readOrManage(user);
        return CloudConnectService.getInstance().getEntitlement();
    }

    /** Pairs the instance with a code from the herp Cloud console, and answers the new state. */
    public async claim(user: User, request: ICloudConnectClaimRequest): Promise<ICloudConnectStatus> {
        await this._assertManage(user);
        const code = String(request.code ?? '').trim();
        const label = String(request.label ?? '').trim();
        if (lengthOf(code) < 1 || lengthOf(code) > CLOUD_PAIRING_CODE_MAX_LENGTH) {
            throw new CloudConnectError(400, 'input-invalid', `The pairing code needs 1 to ${CLOUD_PAIRING_CODE_MAX_LENGTH} characters.`);
        }
        if (lengthOf(label) < 1 || lengthOf(label) > CLOUD_CLAIM_LABEL_MAX_LENGTH) {
            throw new CloudConnectError(400, 'input-invalid', `The name of the instance needs 1 to ${CLOUD_CLAIM_LABEL_MAX_LENGTH} characters.`);
        }
        await CloudConnectService.getInstance().claim(code, label);
        return CloudConnectService.getInstance().getStatus(true);
    }

    /** Disconnects the instance ("Cloud trennen"), and answers the new state. */
    public async disconnect(user: User): Promise<ICloudConnectStatus> {
        await this._assertManage(user);
        await CloudConnectService.getInstance().disconnect();
        return CloudConnectService.getInstance().getStatus(true);
    }

    /**
     * Switches the tunnel on or off ("Von außen erreichbar"), and answers the new state. Off keeps the
     * pairing and the entitlement; nothing of the instance is reachable from outside.
     */
    public async setTunnel(user: User, request: ICloudConnectTunnelRequest): Promise<ICloudConnectStatus> {
        await this._assertManage(user);
        await CloudConnectService.getInstance().setTunnelEnabled(request.enabled);
        return CloudConnectService.getInstance().getStatus(true);
    }

    /** Reconnects now instead of waiting, and answers the new state. */
    public async reconnect(user: User): Promise<ICloudConnectStatus> {
        await this._assertManage(user);
        await CloudConnectService.getInstance().reconnect();
        return CloudConnectService.getInstance().getStatus(true);
    }

    /**
     * Lets the caller of a request that came through the herp Cloud tunnel on to its route, after the
     * api-key signature checked out. Two things count over the tunnel that do not count locally:
     * - the api key must allow it (`cloudAccess`, which only the privileged set); a key without it is
     *   treated as no key at all, `bearer-invalid`, so the operator decides which identities the
     *   internet may use, whatever secret has leaked;
     * - administrator rights do not apply, and neither does identity management: an administrator
     *   passes every permission check, and an identity manager (`System__identity: manage`) writes
     *   users, roles and tenants and can therefore give anyone the Admin role or reset any password.
     *   Either would put the admin plane behind one leaked key, so the request is refused
     *   (`forbidden`). Everyone else goes on with exactly the rights of their roles.
     *
     * @param user the user the api key authenticated
     * @param keyId the key the Bearer bridge signed with; it must be that user's own
     */
    public async assertTunnelCaller(user: User | undefined, keyId: string): Promise<void> {
        const key = await UserService.getInstance().getApiKeyCloudAccess(keyId);
        if (!user || !key || !key.cloudAccess || key.ownerHid !== user._hid?.toString()) {
            throw new CloudTunnelError('bearer-invalid', 'This api key is not allowed through herp Cloud.');
        }
        const viewer = viewerOf(user, await user.getRoles());
        if (viewer.isAdmin || viewer.canManageIdentity) {
            throw new CloudTunnelError('forbidden', 'Administrator and identity-management rights do not apply through herp Cloud; use the api key of a user without them.');
        }
    }

    /**
     * Lets a tunnelled request on to the records its route names, whoever asks: the guarded system
     * entities (users, roles, tenants, api keys, device sessions) are only read through herp Cloud,
     * never written (`isCloudTunnelContentAccess`); a write is refused as `path-not-allowed`, like
     * any other route the tunnel does not reach. Asked by the envelope guard right after routing,
     * before the api key is looked up.
     *
     * The route's bundle may be given as a bundle hid, which the content resolver reads as that
     * bundle's name; it is read the same way here, so the hid cannot stand in for `system`.
     *
     * @param method the request's method
     * @param params the route parameters as Fastify read them; content routes name `bundleName` and `entityName`
     */
    public assertTunnelTarget(method: string, params: unknown): void {
        const bundle = parameterOf(params, 'bundleName');
        const bundleName = isHidOfType(bundle, 'Bundle') ? BundleService.getInstance().getBundleById(bundle)?.name ?? bundle : bundle;
        if (!isCloudTunnelContentAccess(method, bundleName, parameterOf(params, 'entityName'))) {
            throw new CloudTunnelError('path-not-allowed', 'Users, roles, tenants, api keys and device sessions can only be read through herp Cloud.');
        }
    }

    /** Whether the roles manage Cloud Connect: an administrator, or a role that does (`roleManagesCloud`). */
    private _canManage(roles: ReadonlyArray<Role>): boolean {
        return PermissionService.getInstance().isAdministrator(roles) || roles.some(roleManagesCloud);
    }

    private async _assertManage(user: User): Promise<void> {
        if (!this._canManage(await user.getRoles())) {
            throw new PermissionError(permissionManage);
        }
    }

    /** Lets a reader or a manager through, and answers whether the user manages. */
    private async _readOrManage(user: User): Promise<boolean> {
        const roles = await user.getRoles();
        if (this._canManage(roles)) {
            return true;
        }
        PermissionService.getInstance().checkPermission(permissionRead, roles);
        return false;
    }
}

export default CloudResolver;
