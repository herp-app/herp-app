import type { IAppManifestSidecar, IAppManifestVolume, IAppSidecarContainer } from 'herp-types';
import { sidecarEnvironmentKeys } from 'herp-types/app';
import { stableStringify } from 'herp-types/utils';
import type App from '../model/App.js';
import type AppService from '../AppService.js';
import type { ContainerSpec } from '../runtime/ContainerRuntime.js';
import { ContainerState } from '../runtime/ContainerRuntime.js';
import AppError from '../AppError.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import { getContainerRuntimeConfig } from '../../../serverconfig/index.js';
import { CORE_CANDIDATE_CONTAINER, CORE_UPDATER_CONTAINER } from '../../coreUpdate/coreBoot.js';
import { internalApiAddress } from '../package/appCredentials.js';
import { appAlias, runCandidate, runContainer } from './runContainer.js';
import { portsToPublish } from './publishedPorts.js';
import { appNetworkName, appVolumeName, candidateName, sidecarContainerName, sidecarContainerNames } from './containerNames.js';

/**
 * @file The sidecars of a managed app: helper containers the core runs next to it, like Gotenberg
 * for the pdf app or Samba for a file share.
 *
 * What runs is always the consented block: the sidecars and volumes the operator agreed to at the
 * install or the update (`sidecars`/`volumes` on the record that travels). Redeploy, reconcile and
 * the swap of an update start them only from there, never from what an image says. Which optional
 * sidecars run is the choice of this installation (`sidecarsEnabled`), and the containers that run
 * are written down per host (`sidecarContainers`).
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
 * A required sidecar that does not start fails the deploy. An optional one (`required: false`) does
 * not: the app runs without it, and the record keeps an entry for it
 * without a container id and with the status `failed`, so the app page can show it. This entry is
 * kept also when the deploy fails later. The env of the app names every enabled sidecar, also one
 * that did not start, so the app reaches it as soon as the reconcile brought it back, without a
 * redeploy. Until then the app gets a connection error, like with the short name. The reconcile
 * tries it again while the app runs, and so it does with a sidecar whose container is there but
 * does not run.
 *
 * The system log hears about an optional sidecar only when its status on the record changes. The
 * first failure, or a failure after it ran, writes a warning. A sidecar that failed before and now
 * runs again writes an info line, but only once the deploy succeeded: a deploy that fails later
 * removes the sidecars it started. When it fails again with the status `failed` on the record, for
 * example because its port stays taken, the hourly sweep, a redeploy and a start stay quiet. The
 * app page still shows it as failed. The log of the run (the install or update document) still gets
 * the line. The candidate of an update has no status on the record, so its `-next` sidecars always
 * warn.
 *
 * A sidecar with `startAfterApp` starts only after the app registered, for a sidecar that reads
 * what the app writes at its boot (a Samba config in a shared volume). After a host reboot docker
 * starts all containers in any order (`unless-stopped`). Samba then uses the config the app wrote
 * the last time. That is accepted. On a first install the record says installed before the
 * containers start (see install/performInstall.ts), so the app can read its settings at its first
 * boot and write that config from them.
 *
 * Each sidecar carries the labels `herp.app` (the hid of its app) and `herp.sidecar`. The app author
 * picks half of a sidecar's name, so a container under that name that does not carry the label of
 * this app is someone else's. herp never removes it, the deploy is refused instead.
 *
 * A deploy pulls every sidecar image and checks every name before it removes anything that runs. So
 * a pull that fails or a name that is taken leaves the old app and its sidecars running. When a later
 * step fails, the deploy removes the sidecars it started, and {@link deploymentOnHost} tells what
 * really runs, for the record.
 *
 * During the gate of an update the short names stay with the live sidecars: a `-next` sidecar gets
 * no short name, so the old app keeps reaching its own sidecars. The candidate reaches its `-next`
 * sidecars by the `_HOST` in its env. A candidate that uses the short name instead reaches the live
 * sidecar during the gate. That is fine for coming up and registering. At the swap the old sidecars
 * are removed and the new ones start with the short name, so from then on it reaches the new ones.
 *
 * The candidate of an update and its `-next` sidecars mount no named volume. During the gate the old
 * version still runs on these volumes. A candidate that writes its config at boot, or a second
 * database on the same data, would change or break the data of the live version, also when the gate
 * fails. So the candidate boots on empty storage. It only has to come up and register. An app whose
 * candidate cannot register without its old data fails the gate, and that is the safe side.
 */

/**
 * The status on the record of an optional sidecar that did not start. After a deploy it has no
 * container id. After a start or restart it keeps its container, so the next start tries it again.
 */
export const SIDECAR_FAILED_STATUS = 'failed';

/** The states of a container that is there but does not run. The reconcile starts such a sidecar again. */
const NOT_RUNNING: ReadonlySet<string> = new Set([ContainerState.Exited, ContainerState.Dead, ContainerState.Created]);

/** The consented sidecar block: what the install or the update agreed to. */
export interface ISidecarBlock {
    sidecars?: Array<IAppManifestSidecar>;
    volumes?: Array<IAppManifestVolume>;
}

/** What a deploy of an app leaves running. */
export interface IAppDeployment {
    containerId: string;
    /** Undefined when no sidecar runs. */
    sidecarContainers?: Array<IAppSidecarContainer>;
}

/** How {@link deployApp} and {@link deployCandidate} run. */
export interface IDeployOptions {
    /** The consented block to start the sidecars from. */
    block: ISidecarBlock;
    /** The choice of this installation for the optional sidecars. */
    choices?: Record<string, boolean>;
    /** Where to tell what happened, like the install document. */
    log?: (message: string) => void;
    /**
     * Told about each optional sidecar that did not start, with its record entry. A caller whose
     * deploy fails later passes them to {@link deploymentOnHost}, so the record still shows them.
     */
    onFailedSidecar?: (entry: IAppSidecarContainer) => void;
}

/** The consented block on the record of an app. */
export function sidecarBlockOfRecord(app: App): ISidecarBlock {
    return {
        ...(app.values.sidecars?.length ? { sidecars: app.values.sidecars } : {}),
        ...(app.values.volumes?.length ? { volumes: app.values.volumes } : {}),
    };
}

/** The block of an installation answer: present only when the package has one. */
export function sidecarBlockOfInstallation(installation: ISidecarBlock): ISidecarBlock {
    return {
        ...(installation.sidecars?.length ? { sidecars: installation.sidecars } : {}),
        ...(installation.volumes?.length ? { volumes: installation.volumes } : {}),
    };
}

/** Whether two blocks ask for the same, whatever the order of the keys. */
export function sameSidecarBlock(a: ISidecarBlock, b: ISidecarBlock): boolean {
    const normal = (block: ISidecarBlock) => stableStringify({ sidecars: block.sidecars ?? [], volumes: block.volumes ?? [] });
    return normal(a) === normal(b);
}

/** A required sidecar always runs. An optional one runs as chosen, else by its default. */
export function isSidecarEnabled(sidecar: IAppManifestSidecar, choices?: Record<string, boolean>): boolean {
    if (sidecar.required !== false) {
        return true;
    }
    return choices?.[sidecar.name] ?? sidecar.enabledByDefault === true;
}

/** The sidecars of a block that run on this installation. */
export function activeSidecars(block: ISidecarBlock, choices?: Record<string, boolean>): Array<IAppManifestSidecar> {
    return (block.sidecars ?? []).filter((sidecar) => isSidecarEnabled(sidecar, choices));
}

/**
 * Keep only the stored choices that still fit a block: optional sidecars that are still in it, with
 * true or false. For a choice made earlier, when the block may have changed since. A strict check
 * would fail on every boot then, and nobody could fix it.
 */
export function pruneSidecarChoices(block: ISidecarBlock, choices: Record<string, boolean> | undefined): Record<string, boolean> | undefined {
    const kept: Record<string, boolean> = {};
    for (const [name, value] of Object.entries(choices ?? {})) {
        const sidecar = (block.sidecars ?? []).find((entry) => entry.name === name);
        if (sidecar && sidecar.required === false && typeof value === 'boolean') {
            kept[name] = value;
        }
    }
    return Object.keys(kept).length ? kept : undefined;
}

/**
 * Check a choice of optional sidecars against a block: only optional sidecars of the block, only
 * true or false. A required sidecar cannot be switched off.
 */
export function checkSidecarChoices(block: ISidecarBlock, choices: unknown): Record<string, boolean> | undefined {
    if (choices === undefined || choices === null) {
        return undefined;
    }
    if (typeof choices !== 'object' || Array.isArray(choices)) {
        throw new AppError('badData', 'The choice of sidecars must be a mapping of sidecar names to true or false.');
    }
    const checked: Record<string, boolean> = {};
    for (const [name, value] of Object.entries(choices)) {
        const sidecar = (block.sidecars ?? []).find((entry) => entry.name === name);
        if (!sidecar) {
            throw new AppError('badData', `This app has no sidecar "${name}".`);
        }
        if (sidecar.required !== false) {
            throw new AppError('badData', `The sidecar "${name}" is required. It always runs and cannot be switched off.`);
        }
        if (typeof value !== 'boolean') {
            throw new AppError('badData', `The choice for the sidecar "${name}" must be true or false.`);
        }
        checked[name] = value;
    }
    return checked;
}

/** The env that tells the app where its sidecars are. */
export function sidecarEnvironment(alias: string, active: ReadonlyArray<IAppManifestSidecar>, candidate = false): Record<string, string> {
    const env: Record<string, string> = {};
    for (const sidecar of active) {
        const keys = sidecarEnvironmentKeys(sidecar.name);
        env[keys.host] = sidecarContainerName(alias, sidecar.name, candidate);
        if (sidecar.port !== undefined) {
            env[keys.port] = String(sidecar.port);
        }
    }
    return env;
}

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

/** The named volumes the app container itself mounts: the ones with a path. */
export function appVolumeMounts(alias: string, volumes: ReadonlyArray<IAppManifestVolume> | undefined): ContainerSpec['volumes'] {
    const mounts = (volumes ?? [])
        .filter((volume) => volume.path)
        .map((volume) => ({ name: appVolumeName(alias, volume.name), path: String(volume.path) }));
    return mounts.length ? mounts : undefined;
}

/**
 * Every container name the apps on this host may already use: their recorded host, their alias,
 * the names of their sidecars (with the candidates), and the fixed names of the core update.
 * `exceptAppHid` leaves one app out, the one that asks.
 */
export function containerNamesInUse(apps: ReadonlyArray<App>, exceptAppHid?: string): Set<string> {
    const used = new Set<string>();
    // The core's own update runs under fixed container names. An app claiming one of them (or the
    // name whose "-next" is the core's candidate) would be removed mid-update.
    used.add(CORE_UPDATER_CONTAINER);
    used.add(CORE_CANDIDATE_CONTAINER.replace(/-next$/, ''));
    used.add(CORE_CANDIDATE_CONTAINER);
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
            for (const name of sidecarContainerNames(alias, app.values.sidecars)) {
                used.add(name);
            }
        }
    }
    return used;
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

/** The label that names the app a sidecar belongs to. */
export const SIDECAR_APP_LABEL = 'herp.app';
/** The label that names the sidecar of a container. */
export const SIDECAR_NAME_LABEL = 'herp.sidecar';

/** The labels of a sidecar container. */
function sidecarLabels(appHid: string, sidecar: string): Record<string, string> {
    return { [SIDECAR_APP_LABEL]: appHid, [SIDECAR_NAME_LABEL]: sidecar };
}

/** How {@link reportOptionalSidecar} tells about a failure. */
export interface IOptionalSidecarReport {
    /** The log of the run, when there is one. It always gets the line. */
    log?: (message: string) => void;
    /** What ends the line. By default that the app runs without it. */
    after?: string;
    /**
     * The record says already that this sidecar failed. Then the status does not change, and the
     * system log does not get the same warning again.
     */
    failedBefore?: boolean;
}

/** Write a line about a sidecar to the system log (never a notification). It never fails the caller. */
function sidecarSystemLog(message: string, variant: 'warning' | 'info'): void {
    try {
        SystemLogMessageService.getInstance().log({ message, variant, source: 'server', details: 'app sidecar' });
    } catch {
        // The log is bookkeeping.
    }
}

/** Whether the record of the app says that this sidecar failed (status `failed`). */
export function sidecarFailedOnRecord(app: App, name: string): boolean {
    return (app.values.sidecarContainers ?? []).some((entry) => entry.name === name && entry.containerStatus === SIDECAR_FAILED_STATUS);
}

/**
 * Tell that an optional sidecar did not start, stop or restart: a warning in the system log and a
 * line in the log of the run, when there is one. When the record says already that it failed, only
 * the log of the run gets it (see the top of this file).
 */
export function reportOptionalSidecar(
    app: App,
    sidecar: IAppManifestSidecar,
    what: string,
    error: unknown,
    report: IOptionalSidecarReport = {},
): void {
    const reason = error instanceof Error ? error.message : String(error);
    const message = `The optional sidecar ${sidecar.label} of the app ${app.name} ${what}: ${reason}. ${report.after ?? 'The app runs without it.'}`;
    report.log?.(message);
    if (!report.failedBefore) {
        sidecarSystemLog(message, 'warning');
    }
}

/** Tell that an optional sidecar that had failed runs again: an info line in the system log and in the log of the run. */
export function reportSidecarRunsAgain(app: App, sidecar: IAppManifestSidecar, log?: (message: string) => void): void {
    const message = `The optional sidecar ${sidecar.label} of the app ${app.name} runs again.`;
    log?.(message);
    sidecarSystemLog(message, 'info');
}

/** The record entry of an optional sidecar that did not start. */
function failedSidecar(sidecar: IAppManifestSidecar): IAppSidecarContainer {
    return { name: sidecar.name, containerId: '', containerStatus: SIDECAR_FAILED_STATUS };
}

/** Whether a sidecar is optional, so that it may fail without failing the app. */
export function isOptionalSidecar(sidecar: IAppManifestSidecar | undefined): boolean {
    return sidecar?.required === false;
}

/** Pull the image of a sidecar when it is not on this host. run() never pulls. */
async function ensureImage(service: AppService, image: string): Promise<void> {
    if (!await service.containerRuntime.imageId(image)) {
        await service.containerRuntime.pull(image);
    }
}

/**
 * Pull the images of the sidecars that run with this block, when they are not on this host. An
 * update calls it in its validation, so a missing image fails before the migrations run. Only the
 * image of a required sidecar fails it. An optional sidecar whose image cannot be pulled is returned
 * with the reason, and the deploy runs the app without it.
 */
export async function ensureSidecarImages(
    service: AppService,
    block: ISidecarBlock,
    choices?: Record<string, boolean>,
): Promise<Array<{ sidecar: IAppManifestSidecar; error: unknown }>> {
    const failed: Array<{ sidecar: IAppManifestSidecar; error: unknown }> = [];
    for (const sidecar of activeSidecars(block, choices)) {
        try {
            await ensureImage(service, sidecar.image);
        } catch (error) {
            if (!isOptionalSidecar(sidecar)) {
                throw error;
            }
            failed.push({ sidecar, error });
        }
    }
    return failed;
}

/** The container under this name: undefined when there is none, else whether it is a sidecar of this app. */
async function ownerOf(service: AppService, appHid: string, name: string): Promise<{ own: boolean } | undefined> {
    const info = await service.containerRuntime.inspect(name).catch(() => undefined);
    return info ? { own: info.labels?.[SIDECAR_APP_LABEL] === appHid } : undefined;
}

/** Refuse when a container under one of these names runs that is not a sidecar of this app. */
async function assertOwnNames(service: AppService, appHid: string, names: Iterable<string>): Promise<void> {
    for (const name of names) {
        const owner = await ownerOf(service, appHid, name);
        if (owner && !owner.own) {
            throw new AppError(
                'badData',
                `A container named "${name}" runs on this host, but it is not a sidecar of this app. herp does not remove it. `
                + 'Remove or rename it on the docker host, or choose another alias for this app.',
            );
        }
    }
}

/** Remove the sidecars of this app under these names. A container of someone else stays. */
async function removeOwnByName(service: AppService, appHid: string, names: Iterable<string>, log?: (message: string) => void): Promise<void> {
    for (const name of names) {
        const owner = await ownerOf(service, appHid, name);
        if (!owner) {
            continue;
        }
        if (!owner.own) {
            log?.(`The container ${name} is not a sidecar of this app, so it stays.`);
            continue;
        }
        await service.containerRuntime.remove(name).catch(() => undefined);
    }
}

/**
 * Start one sidecar, replacing what held its name when that is a sidecar of this app. A candidate
 * publishes no port and mounts no named volume.
 */
async function runSidecar(
    service: AppService,
    app: App,
    sidecar: IAppManifestSidecar,
    options: { network: string; candidate?: boolean },
): Promise<IAppSidecarContainer> {
    const alias = appAlias(app);
    const appHid = app._hid.toString();
    const name = sidecarContainerName(alias, sidecar.name, options.candidate);
    await assertOwnNames(service, appHid, [name]);
    await service.containerRuntime.remove(name).catch(() => undefined);
    await ensureImage(service, sidecar.image);

    const volumes = options.candidate ? [] : (sidecar.volumes ?? []).map((mount) => ({
        name: appVolumeName(alias, mount.name),
        path: mount.path,
        ...(mount.readOnly ? { readOnly: true } : {}),
    }));
    const aliases = sidecarAliases(alias, sidecar, options.candidate);
    const info = await service.containerRuntime.run({
        image: sidecar.image,
        name,
        network: options.network,
        ...(aliases.length ? { aliases } : {}),
        ...(sidecar.env ? { env: { ...sidecar.env } } : {}),
        ...(sidecar.command ? { command: [...sidecar.command] } : {}),
        ...(sidecar.user ? { user: sidecar.user } : {}),
        ...(volumes.length ? { volumes } : {}),
        labels: sidecarLabels(appHid, sidecar.name),
        ports: options.candidate ? undefined : portsToPublish(app, false, 0, sidecar.name),
    });
    return { name: sidecar.name, containerId: info.containerId, containerStatus: info.state };
}

/**
 * Start one sidecar of a deploy. An optional one that does not start is reported and comes back as
 * a failed entry. A required one fails the deploy. The status on the record of `app` decides what
 * the system log hears (see the top of this file). A candidate has no status there. That a sidecar
 * runs again is told by the caller once it is sure, see {@link reportRecoveredSidecars}.
 */
async function runSidecarOfDeploy(
    service: AppService,
    app: App,
    sidecar: IAppManifestSidecar,
    options: { network: string; candidate?: boolean; log?: (message: string) => void },
): Promise<IAppSidecarContainer> {
    try {
        return await runSidecar(service, app, sidecar, options);
    } catch (error) {
        if (!isOptionalSidecar(sidecar)) {
            throw error;
        }
        const failedBefore = !options.candidate && sidecarFailedOnRecord(app, sidecar.name);
        const what = options.candidate ? 'did not start for the candidate of the update' : 'did not start';
        reportOptionalSidecar(app, sidecar, what, error, { log: options.log, failedBefore });
        return failedSidecar(sidecar);
    }
}

/**
 * Tell about each sidecar whose entry on the record of `app` says `failed` and that runs now. Called
 * only when the deploy succeeded, because a deploy that fails later removes the sidecars it started.
 */
function reportRecoveredSidecars(
    app: App,
    sidecars: ReadonlyArray<IAppManifestSidecar>,
    entries: ReadonlyArray<IAppSidecarContainer>,
    log?: (message: string) => void,
): void {
    for (const sidecar of sidecars) {
        const entry = entries.find((item) => item.name === sidecar.name);
        if (entry?.containerId && entry.containerStatus !== SIDECAR_FAILED_STATUS && sidecarFailedOnRecord(app, sidecar.name)) {
            reportSidecarRunsAgain(app, sidecar, log);
        }
    }
}

/**
 * Wait until the app registered after `since`. The registration proves that the app booted, so it
 * wrote what a startAfterApp sidecar reads. Bound by the same timeout as the gate of an update.
 */
export async function waitForRegistration(service: AppService, appHid: string, since: number): Promise<boolean> {
    const timeout = Number(getContainerRuntimeConfig().updateConfirmTimeoutMs ?? 90_000);
    const interval = Math.max(100, Math.min(2_000, Math.floor(timeout / 30)));
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
        if (service.lastRegistrationAt(appHid) > since) {
            return true;
        }
        await new Promise((resolve) => setTimeout(resolve, interval));
    }
    return service.lastRegistrationAt(appHid) > since;
}

/**
 * Run an app with its sidecars, replacing what ran before. The install, the swap of an update, the
 * redeploy and the reconcile all come here.
 *
 * The order: first every image is pulled and every name is checked, before anything is removed.
 * Then the old sidecars go (the ones of the record and the ones of the new block), the network is
 * ensured, the sidecars start, then the app, then the startAfterApp sidecars once the app
 * registered. Without a running sidecar the app runs as before, and a network left from an earlier
 * version is removed. When a step after the removal fails, the sidecars started here are removed
 * again, so none of them keeps running with its published ports.
 */
export async function deployApp(service: AppService, app: App, options: IDeployOptions): Promise<IAppDeployment> {
    const runtime = service.containerRuntime;
    const alias = appAlias(app);
    const appHid = app._hid.toString();
    const network = appNetworkName(alias);
    const active = activeSidecars(options.block, options.choices);
    const previous = sidecarBlockOfRecord(app);
    const names = new Set([
        ...sidecarContainerNames(alias, previous.sidecars),
        ...sidecarContainerNames(alias, options.block.sidecars),
    ]);

    // Nothing that runs is removed before this passes. An optional sidecar whose image is not
    // there does not stop the deploy, it just does not start.
    const unpulled = await ensureSidecarImages(service, options.block, options.choices);
    await assertOwnNames(service, appHid, names);

    for (const recorded of (app.values.sidecarContainers ?? []).filter((entry) => entry.containerId)) {
        await runtime.remove(recorded.containerId).catch(() => undefined);
    }
    await removeOwnByName(service, appHid, names, options.log);

    const volumes = appVolumeMounts(alias, options.block.volumes);
    if (!active.length) {
        const containerId = await runContainer(service, app, { volumes });
        if (previous.sidecars?.length || app.values.sidecarContainers?.length) {
            // A version or a choice without sidecars: the network of the old ones is not needed.
            await runtime.removeNetwork(network).catch((error: unknown) =>
                options.log?.(`The network ${network} stays: ${error instanceof Error ? error.message : String(error)}`));
        }
        return { containerId };
    }

    const sidecarContainers: Array<IAppSidecarContainer> = [];
    /** Note the entry of a sidecar of this deploy, and tell the caller when it did not start. */
    const note = (entry: IAppSidecarContainer): void => {
        sidecarContainers.push(entry);
        if (entry.containerStatus === SIDECAR_FAILED_STATUS) {
            options.onFailedSidecar?.(entry);
        }
    };
    for (const { sidecar, error } of unpulled) {
        reportOptionalSidecar(app, sidecar, 'did not start', error, { log: options.log, failedBefore: sidecarFailedOnRecord(app, sidecar.name) });
        note(failedSidecar(sidecar));
    }
    const toStart = active.filter((sidecar) => !unpulled.some((entry) => entry.sidecar.name === sidecar.name));
    try {
        await runtime.ensureNetwork(network);
        for (const sidecar of toStart.filter((entry) => !entry.startAfterApp)) {
            const started = await runSidecarOfDeploy(service, app, sidecar, { network, log: options.log });
            note(started);
            if (started.containerId) {
                options.log?.(`Sidecar ${sidecar.label} started.`);
            }
        }

        const since = Date.now();
        // The env names every enabled sidecar, also one that did not start: the reconcile may bring
        // it back while this container runs, and the app keeps this env until its next deploy.
        const containerId = await runContainer(service, app, {
            env: sidecarEnvironment(alias, active),
            extraNetworks: [{ network, aliases: [alias] }],
            volumes,
        });

        const afterApp = toStart.filter((entry) => entry.startAfterApp);
        if (afterApp.length) {
            const registered = await waitForRegistration(service, appHid, since);
            if (!registered) {
                options.log?.('The app did not register in time. Its startAfterApp sidecars start anyway, with what the app wrote the last time.');
            }
            for (const sidecar of afterApp) {
                const started = await runSidecarOfDeploy(service, app, sidecar, { network, log: options.log });
                note(started);
                if (started.containerId) {
                    options.log?.(`Sidecar ${sidecar.label} started after the app.`);
                }
            }
        }
        reportRecoveredSidecars(app, active, sidecarContainers, options.log);
        return { containerId, sidecarContainers: inOrderOf(active, sidecarContainers) };
    } catch (error) {
        for (const started of sidecarContainers.filter((entry) => entry.containerId)) {
            await runtime.remove(started.containerId).catch(() => undefined);
        }
        // This fails while an app container is still in the network, and then the network stays.
        await runtime.removeNetwork(network).catch(() => undefined);
        throw error;
    }
}

/** The entries in the order of the sidecars in the block. */
function inOrderOf(sidecars: ReadonlyArray<IAppManifestSidecar>, entries: ReadonlyArray<IAppSidecarContainer>): Array<IAppSidecarContainer> {
    return sidecars
        .map((sidecar) => entries.find((entry) => entry.name === sidecar.name))
        .filter((entry): entry is IAppSidecarContainer => entry !== undefined);
}

/**
 * What runs under the names of an app now: its container and its sidecars. After a failed deploy
 * the record takes this, so it does not claim a removed app while the old one still runs, or the
 * other way round. `failed` are the optional sidecars the deploy could not start (see
 * {@link IDeployOptions.onFailedSidecar}). One of them that has no container here keeps its failed
 * entry, so the app page still shows that it did not start.
 */
export async function deploymentOnHost(
    service: AppService,
    app: App,
    block: ISidecarBlock,
    failed: ReadonlyArray<IAppSidecarContainer> = [],
): Promise<{ containerId: string; containerStatus: string; sidecarContainers: Array<IAppSidecarContainer> | null }> {
    const runtime = service.containerRuntime;
    const alias = appAlias(app);
    const appHid = app._hid.toString();
    const running = await runtime.inspect(alias).catch(() => undefined);

    const sidecarContainers: Array<IAppSidecarContainer> = [];
    const names = new Set([...(app.values.sidecars ?? []), ...(block.sidecars ?? [])].map((sidecar) => sidecar.name));
    for (const name of names) {
        const info = await runtime.inspect(sidecarContainerName(alias, name)).catch(() => undefined);
        const failedEntry = failed.find((entry) => entry.name === name);
        if (info && info.labels?.[SIDECAR_APP_LABEL] === appHid) {
            sidecarContainers.push({ name, containerId: info.containerId, containerStatus: info.state });
        } else if (failedEntry) {
            sidecarContainers.push(failedEntry);
        }
    }
    return {
        containerId: running?.containerId ?? '',
        containerStatus: running?.state ?? 'removed',
        sidecarContainers: sidecarContainers.length ? sidecarContainers : null,
    };
}

/**
 * Run the candidate of an update with its sidecars as `-next`: in the same network, without
 * published ports, without named volumes and without short names (see the top of this file). Only
 * the sidecars that start before the app run for a candidate. The candidate only has to come up and
 * register, and a startAfterApp sidecar is not needed for that. An optional `-next` sidecar that does
 * not start is reported, and the candidate runs without it.
 *
 * @returns the container id of the candidate app
 */
export async function deployCandidate(service: AppService, app: App, options: IDeployOptions): Promise<string> {
    const alias = appAlias(app);
    const network = appNetworkName(alias);
    const active = activeSidecars(options.block, options.choices).filter((entry) => !entry.startAfterApp);

    await removeCandidateSidecars(service, app, options.block);
    const running: Array<IAppManifestSidecar> = [];
    if (active.length) {
        await service.containerRuntime.ensureNetwork(network);
        for (const sidecar of active) {
            const started = await runSidecarOfDeploy(service, app, sidecar, { network, candidate: true, log: options.log });
            if (started.containerId) {
                running.push(sidecar);
            }
        }
    }
    return runCandidate(service, app, {
        env: sidecarEnvironment(alias, running, true),
        extraNetworks: active.length ? [{ network, aliases: [candidateName(alias)] }] : undefined,
    });
}

/** Remove the `-next` sidecars of an update candidate, of this block and of the record. */
export async function removeCandidateSidecars(service: AppService, app: App, block: ISidecarBlock): Promise<void> {
    const alias = appAlias(app);
    const names = [...(block.sidecars ?? []), ...(app.values.sidecars ?? [])]
        .map((sidecar) => sidecarContainerName(alias, sidecar.name, true));
    await removeOwnByName(service, app._hid.toString(), new Set(names));
}

/**
 * Clean up after a candidate that failed: its `-next` sidecars, and the network when the live app
 * runs no sidecar. In that case only the candidate created the network.
 */
export async function removeFailedCandidate(service: AppService, app: App, block: ISidecarBlock): Promise<void> {
    await removeCandidateSidecars(service, app, block);
    if (!app.values.sidecarContainers?.length) {
        await service.containerRuntime.removeNetwork(appNetworkName(appAlias(app))).catch(() => undefined);
    }
}

/**
 * Bring back the sidecars of an app whose container still runs, when one of them is gone. Only from
 * the record, and only when `agreed` confirms that the record still is what the operator agreed to.
 * It is asked only when a sidecar is missing, so a sweep where all runs reads no image. A
 * startAfterApp sidecar starts right away here: the app runs already. A sidecar whose container is
 * there but does not run (exited, dead or only created) counts as missing too. Docker does not bring
 * it back when herp stopped it. An optional sidecar that did not start before (status `failed`)
 * counts as missing and is tried again. When it fails again it stays a failed entry, and the
 * system log does not hear it again. When it runs again, the system log gets an info line. The
 * caller asks only while the app runs: a stopped app keeps its sidecars stopped.
 *
 * @returns the sidecar containers now, or undefined when nothing had to change or nothing may change
 */
export async function ensureSidecarsPresent(
    service: AppService,
    app: App,
    agreed: () => Promise<boolean>,
): Promise<Array<IAppSidecarContainer> | undefined> {
    const active = activeSidecars(sidecarBlockOfRecord(app), app.values.sidecarsEnabled);
    if (!active.length) {
        return undefined;
    }
    const network = appNetworkName(appAlias(app));
    const recorded = app.values.sidecarContainers ?? [];
    const present: Array<IAppSidecarContainer> = [];
    const missing: Array<IAppManifestSidecar> = [];
    for (const sidecar of active) {
        const entry = recorded.find((container) => container.name === sidecar.name);
        // A failed entry is not asked about: it may have no container at all.
        const info = entry?.containerId && entry.containerStatus !== SIDECAR_FAILED_STATUS
            ? await service.containerRuntime.inspect(entry.containerId).catch(() => undefined)
            : undefined;
        if (entry && info && !NOT_RUNNING.has(info.state)) {
            present.push(entry);
        } else {
            missing.push(sidecar);
        }
    }
    if (!missing.length || !await agreed()) {
        return undefined;
    }
    await service.containerRuntime.ensureNetwork(network);
    for (const sidecar of missing) {
        present.push(await runSidecarOfDeploy(service, app, sidecar, { network }));
    }
    reportRecoveredSidecars(app, missing, present);
    return inOrderOf(active, present);
}

/**
 * Remove every sidecar of an app and its network, for the uninstall. The volumes stay: they hold
 * data, and a reinstall finds it again. Removing them is the operator's call on the docker host.
 */
export async function removeSidecars(service: AppService, app: App, log?: (message: string) => void): Promise<void> {
    const alias = appAlias(app);
    const block = sidecarBlockOfRecord(app);
    const recorded = app.values.sidecarContainers ?? [];
    if (!block.sidecars?.length && !recorded.length) {
        return;
    }
    for (const entry of recorded.filter((item) => item.containerId)) {
        await service.containerRuntime.remove(entry.containerId).catch(() => undefined);
    }
    await removeOwnByName(service, app._hid.toString(), sidecarContainerNames(alias, block.sidecars), log);
    const network = appNetworkName(alias);
    await service.containerRuntime.removeNetwork(network).catch((error: unknown) =>
        log?.(`The network ${network} stays: ${error instanceof Error ? error.message : String(error)}`));
    if (block.volumes?.length) {
        log?.(`The volumes stay on the docker host: ${block.volumes.map((volume) => appVolumeName(alias, volume.name)).join(', ')}.`);
    }
}

/**
 * Change which optional sidecars run on this installation, after the install. It is checked against
 * the consented block on the record. The choice is written on the instance and takes effect at the
 * next redeploy, like a published port.
 */
export async function setSidecarChoices(service: AppService, id: string, choices: unknown): Promise<App> {
    const app = service.requireAppById(id);
    if (!app.values.managed) {
        throw new AppError('badData', 'Only an app whose container the core runs has sidecars.');
    }
    if (!app.values.installed) {
        throw new AppError('badData', 'The app is not installed. Choose its optional sidecars when you install it.');
    }
    const checked = checkSidecarChoices(sidecarBlockOfRecord(app), choices);
    return service.writeApp(app, { sidecarsEnabled: checked && Object.keys(checked).length ? checked : null });
}
