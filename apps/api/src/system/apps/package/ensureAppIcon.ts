import type { IAppIcon } from 'herp-types';
import type AppService from '../AppService.js';
import type App from '../model/App.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import UserService from '../../user/UserService.js';
import { appUserEmail } from '../model/appUser.js';
import { errorMessage } from '../../utils/errorMessage.js';
import { consoleLog, consoleWarn } from '../../utils/helper.js';
import { findIconAsset, iconAssetToReuse, storeAppIcon, syncAppUserAvatar } from './appIcon.js';
import { readFromEndpoint, readFromImage } from './installationSource.js';

/**
 * @file Keeps the icon of an app valid on this instance.
 *
 * The icon on an app record is the hid of an asset in the database of this instance. It is kept
 * in the instance file, so it does not travel. Still a reference can point at nothing: an older
 * record brought the hid of another instance, or somebody deleted the asset. Then the app shows
 * no icon, and nothing would repair it before the next update.
 *
 * The repair tries three things, the cheapest first:
 * 1. The recorded asset is here. Nothing to do.
 * 2. The avatar of the app user is an asset the app user created. It is the icon an earlier
 *    install or update stored here, so the record points at it again.
 * 3. The package of the app ships an icon. It is stored again. This is only tried for an installed
 *    app that has its user, because the asset belongs to that user.
 *
 * When nothing gives an icon, a reference that points at nothing is removed, and the system log
 * says so.
 *
 * It runs for every app at boot, and for an external app when it registers. An icon is only
 * decoration, so nothing here throws.
 */

/** How long a running app may take to answer with its package. The lock of the app is held meanwhile. */
const PACKAGE_READ_TIMEOUT_MS = 5000;

/** The user of an app, as far as the repair needs it. */
interface IAppUser {
    email: string;
    hid: string;
    avatarHid: string | undefined;
}

/**
 * Runs the repair for every app, one after the other. An app that has a run in flight is passed
 * over: that run writes the icon itself. Never throws.
 */
export async function ensureAllIconsPresent(service: AppService): Promise<void> {
    for (const app of [...service.allApps]) {
        const id = app._hid.toString();
        await service.exclusively(id, () => ensureIconPresent(service, id)).catch(() => undefined);
    }
}

/**
 * Repairs the icon of one app (see the top of this file). The caller holds the lock of the app.
 * Never throws: a failure is a line on the console, and the record stays as it is.
 */
export async function ensureIconPresent(service: AppService, id: string): Promise<void> {
    try {
        const app = service.requireAppById(id);
        const recorded = String(app.values.icon ?? '') || undefined;
        if (await findIconAsset(recorded)) {
            return;
        }

        const user = await readAppUser(app);
        const iconHid = await iconFromAvatar(user) ?? await iconFromPackage(service, app, user);
        if (iconHid) {
            await service.writeApp(service.requireAppById(id), { icon: iconHid });
            consoleLog(`The icon of app "${app.name}" was missing on this instance and is back.`);
            return;
        }
        if (recorded) {
            await service.writeApp(service.requireAppById(id), { icon: null });
            logRemovedReference(app.name);
        }
    } catch (error) {
        consoleWarn(`Checking the icon of an app failed: ${errorMessage(error)}`);
    }
}

/** The app user of this app, or nothing when there is none or the user is not an app user. */
async function readAppUser(app: App): Promise<IAppUser | undefined> {
    const email = appUserEmail(app.name);
    if (!await UserService.getInstance().hasUserWithEmail(email)) {
        return undefined;
    }
    const user = await UserService.getInstance().getUserByEmail(email);
    const userTypes = user.values.userType;
    if (!Array.isArray(userTypes) || !userTypes.includes('app')) {
        return undefined;
    }
    return { email, hid: user._hid.toString(), avatarHid: String(user.values.avatar ?? '') || undefined };
}

/** The avatar of the app user, when it is an asset the app user created itself. */
async function iconFromAvatar(user: IAppUser | undefined): Promise<string | undefined> {
    return user ? iconAssetToReuse(undefined, user.hid, user.avatarHid) : undefined;
}

/**
 * Stores the icon the package of the app ships, and gives it to the app user as its avatar. The
 * icon is no part of the consent of the operator, so the package is not checked against it.
 */
async function iconFromPackage(service: AppService, app: App, user: IAppUser | undefined): Promise<string | undefined> {
    if (!user || !app.values.installed) {
        return undefined;
    }
    const icon = await readPackageIcon(service, app);
    if (!icon) {
        return undefined;
    }
    const iconHid = await storeAppIcon(icon, user.hid);
    await syncAppUserAvatar(user.email, iconHid);
    return iconHid;
}

/** The icon in the package of the app, or nothing when the package cannot be read or ships none. */
async function readPackageIcon(service: AppService, app: App): Promise<IAppIcon | undefined> {
    if (app.values.managed) {
        const image = String(app.values.image ?? '');
        if (!image || !service.containerRuntime.available) {
            return undefined;
        }
        return (await readFromImage(service.containerRuntime, image).catch(() => undefined))?.icon;
    }
    if (!app.host || !app.port) {
        return undefined;
    }
    const read = await readFromEndpoint(String(app.host), Number(app.port), { timeout: PACKAGE_READ_TIMEOUT_MS }).catch(() => undefined);
    return read?.icon;
}

/** Says in the system log that the icon reference of an app was removed. The log write itself never fails the repair. */
function logRemovedReference(appName: string): void {
    const message = `The icon of app "${appName}" pointed at an asset that is not on this instance. The reference was removed. `
        + `The next update of the app stores its icon again.`;
    consoleLog(message);
    try {
        SystemLogMessageService.getInstance().log({ message, variant: 'info', source: 'server', details: 'app icon' });
    } catch {
        // Logging is bookkeeping.
    }
}
