import type { IApp } from 'herp-types';
import { isCloudAppPrefix } from 'herp-types/cloud';
import AppError from '../AppError.js';
import type App from '../model/App.js';
import type AppService from '../AppService.js';

/**
 * @file The public api prefix of an app: the first path part under which the cloud tunnel reaches
 * the app's api (`https://<slug>.cloud.herp.app/<prefix>/...`). One prefix belongs to one installed
 * app; an uninstalled app holds none, even when its record still carries one. The install or update
 * review grants it; afterwards the operator may move it or take it away (`setPublicApiPrefix`).
 */

/** The part of an app record the prefix rules read. */
export interface IPublicApiCandidate {
    _hid: { toString(): string } | string;
    name: string;
    values: Pick<IApp, 'installed' | 'publicApiPrefix'>;
}

/** The installed app that holds `prefix`, or undefined. */
export function findPublicApiApp<T extends IPublicApiCandidate>(apps: ReadonlyArray<T>, prefix: string): T | undefined {
    return apps.find((app) => app.values.installed === true && app.values.publicApiPrefix === prefix);
}

/** Throws when another installed app already holds `prefix`. */
export function assertPublicApiPrefixFree(apps: ReadonlyArray<IPublicApiCandidate>, appHid: string, prefix: string): void {
    const holder = findPublicApiApp(apps, prefix);
    if (holder !== undefined && holder._hid.toString() !== appHid) {
        throw new AppError(
            'badData',
            `The public api prefix "${prefix}" is already used by the app ${holder.name}. Change the prefix of that app first.`,
        );
    }
}

/**
 * Moves an app's public api to `prefix`, or takes it away with `null`. Only a public api the install
 * or update review granted is changed here: granting one anew needs the operator's consent to the
 * package that asks for it.
 */
export async function setPublicApiPrefix(service: AppService, id: string, prefix: string | null): Promise<App> {
    const app = service.requireAppById(id);
    if (prefix === null) {
        return service.writeApp(app, { publicApiPrefix: null });
    }
    if (!isCloudAppPrefix(prefix)) {
        throw new AppError('badData', `The public api prefix "${prefix}" is not usable: 1 to 32 lowercase letters, digits and inner hyphens, and not a name herp keeps for itself.`);
    }
    if (app.values.installed !== true || typeof app.values.publicApiPrefix !== 'string') {
        throw new AppError('badData', 'This app has no public api to change. It is granted in the install or update review of a version that asks for it.');
    }
    assertPublicApiPrefixFree(service.allApps, app._hid.toString(), prefix);
    return service.writeApp(app, { publicApiPrefix: prefix });
}
