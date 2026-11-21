import type { IAppManifestSidecar } from 'herp-types';
import type App from '../model/App.js';
import AppError from '../AppError.js';
import { coreCandidateContainerName, coreUpdaterContainerName } from '../../coreUpdate/coreBoot.js';
import { internalApiAddress } from '../container/appCredentials.js';
import { appAlias } from '../container/runContainer.js';
import { appContainerName, dockerName, sidecarContainerNames, withoutCandidateSuffix } from '../container/containerNames.js';
import type { ISidecarBlock } from './sidecarBlock.js';

/**
 * @file The names of sidecars and the checks that keep them free of clashes.
 *
 * The sidecars sit in a network of their own, `herp-app-<alias>`. The app joins it next to the
 * network it shares with the api, so only the app reaches its sidecars. It finds them in its env as
 * `HERP_SIDECAR_<NAME>_HOST` and `_PORT`. In this network each sidecar also answers to its short
 * name, so an app can reach a sidecar named gotenberg as http://gotenberg:3000. The short name is
 * given only in the network of the app, never in the shared network, or the sidecars of two apps
 * would answer to the same name.
 *
 * The app is in the shared network too, and docker answers a name from any network the app is in.
 * So a short name must not be a name the app reaches there. A sidecar whose short name is the alias
 * or host of another app, a name of the core update, or the host of the api is refused, and an alias
 * that is the short name of a sidecar of another app is refused too. herp knows only these names. A
 * container of another stack in the shared network (like a `mongo`) is not checked. An app author
 * should not name a sidecar like it.
 *
 * A sidecar named like the alias of its own app is refused too: at the add, the install and the
 * update. In the app network the app answers to its alias, so both would answer to this name. The
 * message tells what the operator can do at that point (see {@link ALIAS_CLASH_ADVICE}).
 *
 * `_HOST` stays the full container name `<alias>-<sidecar>`. It is exact for the candidate of an
 * update too: there it is `<alias>-<sidecar>-next`. The short name always means the live sidecar.
 *
 * With `containerRuntime.namespace` a container has two names: the name on the docker host with
 * the prefix of the instance, and for an app also its alias. A container answers to both in its
 * networks. So the set of used names holds both, and a new name is checked in both forms
 * ({@link isNameInUse}). Without a namespace both forms are the same name.
 */

/**
 * The short name a sidecar answers to in the network of its app. A candidate gets none, so the
 * live app keeps reaching its own sidecar during the gate. A sidecar named like the alias of its
 * app gets none either: in that network the app itself answers to its alias. The add, the install
 * and the update refuse such a sidecar (see {@link assertNoSidecarNamedLikeAlias}), so this is only a
 * guard for a record written before that check.
 */
export function sidecarAliases(alias: string, sidecar: IAppManifestSidecar, candidate = false): Array<string> {
    return candidate || sidecar.name === alias ? [] : [sidecar.name];
}

/**
 * Every container name the apps of this instance may already use: their recorded host, their
 * alias, the docker name of their container, the docker names of their sidecars (with the
 * candidates), and the names of the core update. `exceptAppHid` leaves one app out, the one that asks.
 */
export function containerNamesInUse(apps: ReadonlyArray<App>, exceptAppHid?: string): Set<string> {
    const used = new Set<string>();
    // The core's own update runs under fixed container names. An app claiming one of them (or the
    // name whose "-next" is the core's candidate) would be removed mid-update.
    used.add(coreUpdaterContainerName());
    used.add(withoutCandidateSuffix(coreCandidateContainerName()));
    used.add(coreCandidateContainerName());
    for (const app of apps) {
        if (exceptAppHid && app._hid.toString() === exceptAppHid) {
            continue;
        }
        if (app.host) {
            used.add(app.host);
        }
        const alias = app.values.managed ? appAlias(app) : String(app.values.alias ?? '');
        if (alias) {
            used.add(alias);
            used.add(appContainerName(alias));
            for (const name of sidecarContainerNames(alias, app.values.sidecars)) {
                used.add(name);
            }
        }
    }
    return used;
}

/**
 * Whether a name inside this instance (like a new alias) is taken: as it is, or as the docker name
 * it would get. `used` comes from {@link containerNamesInUse}.
 */
export function isNameInUse(used: ReadonlySet<string>, name: string): boolean {
    return used.has(name) || used.has(dockerName(name));
}

/**
 * Refuse a block whose sidecar containers would take a name another app already uses: its alias,
 * or a sidecar of its own. The other direction, a new alias on a sidecar name, the add refuses.
 */
export function assertSidecarNamesFree(apps: ReadonlyArray<App>, app: App, block: ISidecarBlock): void {
    assertSidecarNamesFreeOf(containerNamesInUse(apps, app._hid.toString()), appAlias(app), block.sidecars, ALIAS_CLASH_ADVICE.added);
}

/** The host name of the api in the shared network, or undefined when it cannot be read. */
function apiHostName(): string | undefined {
    try {
        return new URL(internalApiAddress().host).hostname;
    } catch {
        return undefined;
    }
}

/**
 * What the operator can do about a sidecar named like the alias. While the app is added the alias
 * can still change. Once it is added, no path changes the alias, so it needs a new add.
 */
export const ALIAS_CLASH_ADVICE = {
    adding: 'Add the app under another alias, or ask the app author to rename the sidecar.',
    added: 'Ask the app author to rename the sidecar, or remove the app and add it again under another alias.',
} as const;

/**
 * Refuse a sidecar named like the alias of its own app. In the network of the app the app answers to
 * its alias, and the sidecar to its short name. With one name for both, the app could reach itself
 * instead of its sidecar. `advice` ends the message, see {@link ALIAS_CLASH_ADVICE}.
 */
export function assertNoSidecarNamedLikeAlias(
    alias: string,
    sidecars: ReadonlyArray<{ name: string }> | undefined,
    advice: string = ALIAS_CLASH_ADVICE.adding,
): void {
    const clash = (sidecars ?? []).find((sidecar) => sidecar.name === alias);
    if (clash) {
        throw new AppError(
            'badData',
            `The sidecar "${clash.name}" has the same name as the alias "${alias}" of its app. In the network of the app both would answer to this name. ${advice}`,
        );
    }
}

/**
 * Refuse sidecars of an app under `alias` that are named like the alias, whose container names are
 * in `used`, or whose short name is in `used` or is the host of the api (see the top of this file).
 * `advice` ends the message about a sidecar named like the alias.
 */
export function assertSidecarNamesFreeOf(
    used: ReadonlySet<string>,
    alias: string,
    sidecars: ReadonlyArray<{ name: string }> | undefined,
    advice: string = ALIAS_CLASH_ADVICE.adding,
): void {
    assertNoSidecarNamedLikeAlias(alias, sidecars, advice);
    for (const name of sidecarContainerNames(alias, sidecars)) {
        if (used.has(name)) {
            throw new AppError('badData', `The sidecar container "${name}" would take a name that another app already uses. Choose another alias for this app.`);
        }
    }
    const apiHost = apiHostName();
    for (const sidecar of sidecars ?? []) {
        if (used.has(sidecar.name) || sidecar.name === apiHost) {
            throw new AppError(
                'badData',
                `The sidecar "${sidecar.name}" would answer to a name that another app or the api already uses. The app could reach the wrong container under it.`,
            );
        }
    }
}

/**
 * The short names the sidecars of the apps answer to in their app networks. An alias must not take
 * one of them, because the app of that sidecar would find two containers under it. A sidecar named
 * like its own alias (only on a record from before that was refused) has no short name.
 */
export function sidecarShortNamesInUse(apps: ReadonlyArray<App>): Set<string> {
    const names = new Set<string>();
    for (const app of apps) {
        const alias = appAlias(app);
        for (const sidecar of app.values.sidecars ?? []) {
            if (sidecar.name !== alias) {
                names.add(sidecar.name);
            }
        }
    }
    return names;
}
