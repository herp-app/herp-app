import type { IAppIcon } from 'herp-types';
import { hidHex } from 'herp-types';
import * as Generator from 'generate-password';
import type App from '../model/App.js';
import type { IAppInstallation } from '../AppService.js';
import AppError from '../AppError.js';
import UserService from '../../user/UserService.js';
import ContentService from '../../content/ContentService.js';
import HerpId from '../../utils/idProvider/IdProvider.js';
import { consoleWarn } from '../../utils/helper.js';
import { errorMessage } from '../../utils/errorMessage.js';
import { sealApiKeySecret } from '../../secrets/apiKeySecrets.js';
import { storeAppIcon, discardIconAsset, syncAppUserAvatar } from '../package/appIcon.js';

/**
 * @file The user step of an install: the app gets its own user with a role and an api key.
 *
 * There are three cases. No user with the address of the app: a new one is created. Exactly one:
 * an uninstall kept it, or a failed install left it, so it is kept under the same hid, its role
 * is refreshed and it gets a new api key. Several: the install is refused, because old duplicates
 * must be cleaned up first.
 *
 * The icon of the package is stored here too, because the user shows it as its avatar. An icon is
 * only decoration, so a failure to store it never fails the install.
 */

/** The bundle of the system content types. The api keys of users live in it. */
const SYSTEM_BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/** What the user step leaves for the later steps of the install. */
export interface IInstallAppUser {
    /** The hid of the user of the app. */
    userId: HerpId;
    /** The password of a new user. Empty for a kept user: an app works with its api key only. */
    password: string;
    /** The asset the icon of the package was stored as, when it ships one and storing worked. */
    iconAssetHid?: string;
}

/** The api key pair the app signs its requests with. */
export interface IInstallApiKey {
    apiKeyHid: string;
    apiKeySecret: string;
}

/**
 * Creates the user of the app, or takes over the one that is already there (see the top of this
 * file). `log` gets a line for the log of the run.
 */
export async function prepareAppUser(
    app: App,
    email: string,
    installation: IAppInstallation,
    icon: IAppIcon | undefined,
    log: (message: string) => void,
): Promise<IInstallAppUser> {
    const existingUsers = await UserService.getInstance().countUsersWithEmail(email);

    if (existingUsers > 1) {
        throw new AppError(
            'badData',
            `There are ${existingUsers} users with the address ${email} — leftovers of earlier failed `
            + `installations. Remove all but one (or all) of them, then install again.`,
        );
    }
    if (existingUsers === 1) {
        return keepExistingUser(app, email, installation, icon, log);
    }
    return createUser(app, email, installation, icon);
}

/** Keeps the one user that already has the address of the app, and refreshes its role and avatar. */
async function keepExistingUser(
    app: App,
    email: string,
    installation: IAppInstallation,
    icon: IAppIcon | undefined,
    log: (message: string) => void,
): Promise<IInstallAppUser> {
    const existingUser = await UserService.getInstance().getUserByEmail(email);

    // Only an app user may be taken over. The address comes from the name in the manifest, which
    // the app author chooses. A staff account under that address must never get a new role or an
    // api key in its name.
    const userTypes = existingUser.values.userType;
    if (!Array.isArray(userTypes) || !userTypes.includes('app')) {
        throw new AppError(
            'badData',
            `${email} belongs to a regular user, not to an app. The app cannot `
            + `install under this name.`,
        );
    }

    const userId = existingUser._hid;
    await UserService.getInstance().setAppRolePermissions(email, installation.permissions ?? []);
    log('The app user already existed — kept, its role refreshed, a new api key issued.');

    let iconAssetHid: string | undefined;
    if (icon) {
        try {
            const reuse = await iconAssetToReuse(app, userId, String(existingUser.values.avatar ?? '') || undefined);
            iconAssetHid = await storeAppIcon(icon, userId.toString(), reuse);
            await syncAppUserAvatar(email, iconAssetHid);
        } catch (error) {
            consoleWarn(`Storing the icon of "${app.name}" failed — installing without it: ${errorMessage(error)}`);
        }
    }
    return { userId, password: '', iconAssetHid };
}

/**
 * The icon asset a new icon should be stored over, so no second asset is made. First the one on
 * the record. Else the avatar of the kept user, but only when the user itself created that asset:
 * then it is what a failed install left behind. An avatar is a normal field an admin can point at
 * any asset of the library, and such an asset is not the app's to overwrite.
 */
async function iconAssetToReuse(app: App, userId: HerpId, avatarHid: string | undefined): Promise<string | undefined> {
    const recorded = String(app.values.icon ?? '') || undefined;
    if (recorded || !avatarHid) {
        return recorded;
    }
    const avatar = await ContentService.getInstance().getByHerpId(new HerpId(avatarHid)).catch(() => undefined);
    return avatar && String(avatar.values.createdBy ?? '') === userId.toString() ? avatarHid : undefined;
}

/** Creates a new user for the app, with the icon of the package as its avatar. */
async function createUser(
    app: App,
    email: string,
    installation: IAppInstallation,
    icon: IAppIcon | undefined,
): Promise<IInstallAppUser> {
    const password = Generator.generate({ length: 32, strict: true, numbers: true, symbols: true });
    const userId = new HerpId('Content__system__users');

    // The asset first, the user second: the user is built with the avatar, so the asset must be
    // there. The asset can already name the new user id as its creator.
    let iconAssetHid: string | undefined;
    if (icon) {
        try {
            iconAssetHid = await storeAppIcon(icon, userId.toString(), String(app.values.icon ?? '') || undefined);
        } catch (error) {
            consoleWarn(`Storing the icon of "${app.name}" failed — installing without it: ${errorMessage(error)}`);
        }
    }

    try {
        await UserService.getInstance().createUser(
            {
                _hid: userId.toString(),
                email,
                password,
                realName: app.name,
                username: app.name,
                language: 'en',
                roles: [],
                userType: ["app"],
                // The same asset the app list and the app page show.
                ...(iconAssetHid ? { avatar: iconAssetHid } : {}),
            },
            {
                creatorUserId: userId.toString(),
                permissions: installation.permissions ? installation.permissions : [],
            },
        );
    } catch (error) {
        // A new asset goes away with the user that never used it. An asset that is already on the
        // record (from before an uninstall) was only reused, so it stays.
        if (iconAssetHid && iconAssetHid !== String(app.values.icon ?? '')) {
            await discardIconAsset(iconAssetHid).catch(() => undefined);
        }
        throw new AppError('badData', `User could not be created: \n ${error}`);
    }
    return { userId, password, iconAssetHid };
}

/**
 * Creates the api key of the app user. The app gets the secret with its credentials. The core
 * keeps it in the secret store when it can.
 */
export async function issueApiKey(app: App, userId: HerpId): Promise<IInstallApiKey> {
    const secret = Generator.generate({ length: 12, strict: true, numbers: true, symbols: false });
    const schema = ContentService.getInstance().getContentSchemaByName(SYSTEM_BUNDLE, "userApiKeys");
    const apiKey = await ContentService.getInstance().create(schema.build({
        label: `${app.name} API Access`,
        secret,
        createdBy: userId,
        updatedBy: userId,
        createdAt: new Date(),
        updatedAt: new Date(),
    }));
    const apiKeySecret = String(apiKey.values.secret);
    await sealApiKeySecret(apiKey._hid.toString(), apiKeySecret);
    return { apiKeyHid: hidHex(apiKey._hid.toString()), apiKeySecret };
}
