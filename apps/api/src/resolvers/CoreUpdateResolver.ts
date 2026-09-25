import PermissionService from '../system/permissions/PermissionService.js';
import MigrationService from '../system/migrations/MigrationService.js';
import type User from '../system/user/User.js';
import type { ICoreUpdateReview, ICoreUpdateStatus, ICoreVersionInfo } from 'herp-types';
import { CORE_APP_HID } from 'herp-types';
import type SharedDocumentUser from '../system/sharedDocument/SharedDocumentUser.js';
import type { AppInstallDocument } from '../system/apps/model/AppInstallDocument.js';
import AppInstallDocumentService from '../system/apps/model/AppInstallDocument.js';
import CoreIdentityService from '../system/coreUpdate/CoreIdentityService.js';
import CoreUpdateService from '../system/coreUpdate/CoreUpdateService.js';

const permissionRead = PermissionService.getInstance().createPermission({
    label: 'Read the core version and update state',
    type: 'allow',
    schema: 'System',
    actions: ['read'],
});

const permissionUpdate = PermissionService.getInstance().createPermission({
    label: 'Check for and apply core updates',
    type: 'allow',
    schema: 'System',
    actions: ['update'],
});

/**
 * Permission layer over the core's own identity and update flow.
 *
 * Two gates on the `System` schema: `read` shows the pinned card its state, `update` is the
 * operator tier that pulls and (later) applies. Deliberately not the App permissions —
 * updating the core is a decision about the whole instance, and a role built for app
 * administration must not inherit it silently. The installation's admin role passes both through
 * the Special-admin bypass; nothing needs granting there.
 *
 * @class CoreUpdateResolver
 */
class CoreUpdateResolver {
    private static instance: CoreUpdateResolver;

    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionRead);
        permissionService.register(permissionUpdate);
    }

    public static getInstance(): CoreUpdateResolver {
        if (!CoreUpdateResolver.instance) {
            CoreUpdateResolver.instance = new CoreUpdateResolver();
        }
        return CoreUpdateResolver.instance;
    }

    /**
     * The running core's identity — every authenticated user may ask.
     *
     * Deliberately permission-free: the update wizard's "restarting" phase polls this to see the
     * new version come up, and the about views show it; a version string reveals nothing a logged-in
     * user could not learn from behaviour anyway.
     */
    public getVersion(): ICoreVersionInfo {
        return CoreIdentityService.getInstance().getVersionInfo();
    }

    /** The pinned card's state — identity plus whether something newer waits. */
    public async getStatus(user: User): Promise<ICoreUpdateStatus> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionRead, roles);

        return CoreUpdateService.getInstance().getStatus();
    }

    /**
     * Pull the followed image and report what came with it. Update-tier although it changes
     * nothing about the running core: it reaches out to a registry with this instance's identity,
     * the same trust decision the apps' check is.
     */
    public async checkForUpdate(user: User): Promise<{ version: string } | { pending: false }> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionUpdate, roles);

        const pending = await CoreUpdateService.getInstance().checkForUpdate();
        return pending ?? { pending: false };
    }

    /** What the pending update brings — and arming the consent for exactly that. */
    public async getReview(user: User): Promise<ICoreUpdateReview> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionUpdate, roles);

        return CoreUpdateService.getInstance().getReview();
    }

    /** Apply the reviewed update — the call that ends with this process being replaced. */
    public async performUpdate(user: User): Promise<{ updating: boolean; version: string }> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionUpdate, roles);

        return CoreUpdateService.getInstance().performUpdate();
    }

    /** Restart the core's container — update-tier: it takes the whole instance down for a beat. */
    /** Run one migration by _mid now — gated like a restart, it changes the data the same way. */
    public async runMigration(mid: string, user: User): Promise<{ mid: string; label: string; applied: boolean; error?: string }> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionUpdate, roles);

        return MigrationService.getInstance().runMigration(mid);
    }

    public async restartCore(user: User): Promise<{ restarting: boolean }> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionUpdate, roles);

        return CoreUpdateService.getInstance().restartCore();
    }

    /**
     * Join the live document of the core's update run — gated like starting one: whoever may
     * update may watch, including a run somebody else started. Same create-then-seed order as the
     * apps' join, for the same stale-document race.
     */
    public async joinInstallDocument(user: User): Promise<{ room: AppInstallDocument; userDoc: SharedDocumentUser }> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionUpdate, roles);

        const app = AppInstallDocumentService.getInstance();
        const room = app.getOrCreate(CORE_APP_HID);

        const run = app.getRun(CORE_APP_HID);
        if (run) {
            room.setInitialDocument(JSON.parse(JSON.stringify(run)));
        }

        const userDoc = await room.join(user);
        return { room, userDoc };
    }
}

export default CoreUpdateResolver;
