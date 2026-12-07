import UserService from '../../user/UserService.js';
import type { IAppInstallOptions } from '../AppService.js';
import type { IAppInstallation } from '../package/consent.js';
import { errorMessage } from '../../utils/errorMessage.js';
import type { ServiceConfiguration } from '../configuration/appConfigurationGroups.js';
import { ownedBundlesOf } from '../../features/deliveryUnits.js';

/**
 * @file What an app gives the default user role: the `userRolePermissions` of its manifest, so the
 * users of an instance can work with the content the app brings without an administrator setting
 * up every role first. The default user role is the same on every instance (DEFAULT_USER_ROLE_HID).
 *
 * An app may only open its own content to them: an `allow` on `Content__<own bundle>` or on one of
 * its entities. Everything else (other bundles, system content, special rights, configuration
 * types) stays the operator's to grant. The permissions are part of the payload the operator
 * consents to, the install review shows them, and the wizard can switch the grant off.
 *
 * Only a first install grants, and only what the role does not have. From then on the role is the
 * operator's: an update never adds to it, so a permission they took away stays away.
 */

type UserRolePermissions = NonNullable<IAppInstallation['userRolePermissions']>;

/**
 * The names of the bundles an app may open to its users: the bundle of its manifest and every
 * bundle whose bundle config it ships (the same bundles it delivers as their owner).
 *
 * @param knownBundles the bundles of this instance, for the name of a bundle the app does not ship
 */
export function ownBundleNamesOf(
    ownBundle: string,
    configurations: ReadonlyArray<ServiceConfiguration>,
    knownBundles: ReadonlyArray<{ _hid?: unknown; name?: unknown }>,
): Set<string> {
    const owned = ownedBundlesOf(configurations, ownBundle);
    const names = new Set<string>();
    for (const bundle of [...configurations.filter((configuration) => configuration.type === 'bundle'), ...knownBundles]) {
        if (owned.has(String(bundle._hid ?? '')) && typeof bundle.name === 'string' && bundle.name) {
            names.add(bundle.name);
        }
    }
    return names;
}

/** Why the default user role may not get these permissions from this app; none when it may. */
export function userRolePermissionProblems(permissions: UserRolePermissions | undefined, ownBundleNames: ReadonlySet<string>): Array<string> {
    const problems: Array<string> = [];
    for (const permission of permissions ?? []) {
        const schema = String(permission.schema ?? '');
        if (permission.type !== 'allow') {
            problems.push(`userRolePermissions: "${schema}" is a ${String(permission.type)} — an app gives its users access and takes none away`);
            continue;
        }
        // `Content__<bundle>` names the whole bundle, `Content__<bundle>__<entity>` one entity.
        const parts = schema.split('__');
        const bundle = parts[0] === 'Content' && parts.length >= 2 ? parts[1] : undefined;
        if (!bundle || !ownBundleNames.has(bundle)) {
            problems.push(
                `userRolePermissions: "${schema}" is not the app's own content — an app may open only `
                + `${[...ownBundleNames].map((name) => `Content__${name}`).join(', ') || 'the content of its own bundle'} to the users`,
            );
        }
    }
    return problems;
}

/**
 * The grant step of a first install: adds the permissions to the default user role. Never fails
 * the install — the app works without it, and the operator can grant by hand what is missing.
 */
export async function grantUserRolePermissions(
    permissions: UserRolePermissions | undefined,
    options: IAppInstallOptions | undefined,
    log: (line: string) => void,
): Promise<void> {
    if (!permissions?.length) {
        return;
    }
    if (options?.userRolePermissions === false) {
        log('The permissions for the default user role were not granted, as chosen in the install. Grant users access to the content of the app in their roles.');
        return;
    }
    try {
        const outcome = await UserService.getInstance().grantDefaultUserRolePermissions(permissions);
        log(outcome === 'granted' ? `The default user role got ${permissions.length} permission(s) on the content of the app.`
            : outcome === 'unchanged' ? 'The default user role already has the permissions the app asks for.'
                : 'This installation has no default user role, so no user got access to the content of the app. Grant it in the roles.');
    } catch (e) {
        log(`The permissions for the default user role could not be granted: ${errorMessage(e)}. Grant users access in their roles.`);
    }
}
