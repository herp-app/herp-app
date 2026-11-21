import { createHash, randomBytes } from 'node:crypto';
import Semver from 'semver';
import type { ICoreUpdateReview, ICoreUpdateStatus } from 'herp-types';
import { CORE_APP_HID } from 'herp-types';
import type { IContainerRuntime } from '../apps/runtime/ContainerRuntime.js';
import { ContainerState } from '../apps/runtime/ContainerRuntime.js';
import ContainerRuntimeService from '../apps/runtime/ContainerRuntimeService.js';
import type { IAppInstallation } from '../apps/AppService.js';
import { readFromImage, readManifestFromImage } from '../apps/package/installationSource.js';
import { selectMigrations } from '../apps/configuration/applyAppMigrations.js';
import { selectReleases } from '../apps/package/appReleases.js';
import { internalApiAddress } from '../apps/container/appCredentials.js';
import AppInstallDocumentService, { CORE_UPDATE_STEPS } from '../apps/live/AppInstallDocument.js';
import AppError from '../apps/AppError.js';
// Deferred use only (called inside methods) — the import cycle
// AppService → CoreUpdateService is safe at module evaluation time.
import AppService from '../apps/AppService.js';
import SystemLogMessageService from '../systemLogMessages/SystemLogMessageService.js';
import CoreIdentityService from './CoreIdentityService.js';
import CoreUpdateJournal from './CoreUpdateJournal.js';
import { coreCandidateContainerName, coreUpdaterContainerName, isUpdateCandidateBoot } from './coreBoot.js';
import { instanceLabels } from '../apps/container/containerNames.js';
import { inspectOwnContainerByName, removeOwnContainerByName } from '../apps/container/ownContainers.js';
import { getContainerRuntimeConfig, getServerConfigs } from '../../serverconfig/index.js';
import { consoleWarn } from '../utils/helper.js';

/**
 * @file The update of the core itself: find a newer version, review it, prove it with a candidate
 * container and swap through a one-shot updater container. With `containerRuntime.namespace` the
 * candidate and the updater carry the prefix and the label of this herp instance, so two instances
 * on one docker daemon never remove each other's containers.
 */

/** What a candidate reports back — its version when it booted, its error when it did not. */
interface ICandidateReport {
    version?: string;
    error?: string;
}

/**
 * The core's own update flow.
 *
 * The semantics are the apps' exactly: the followed reference is a moving tag, identity is
 * the manifest version read out of the image *as it lies on this host*, discovery pulls but never
 * installs, a review arms a checksum-bound consent, and a candidate proves the new version before
 * the old one goes. What differs follows from who the subject is: the core has no app record
 * (identity comes from {@link CoreIdentityService}, run state from {@link CoreUpdateJournal}),
 * its migrations run INSIDE the candidate (new code applies its own history), and the swap is a
 * one-shot updater container — a process cannot replace its own container from within.
 *
 * @class CoreUpdateService
 */
class CoreUpdateService {
    private static instance: CoreUpdateService;

    /** The pending answer, cached briefly: the card polls, and a manifest read per poll adds up. */
    private _pendingCache?: { at: number; pending?: { version: string } };
    /** Bumped on every invalidation so a recompute that started before a pull cannot re-cache
     *  its pre-pull answer over the fresher one (same race the apps' aggregate cache has). */
    private _pendingGeneration = 0;
    /** The hourly discovery timer, when armed. */
    private _updateCheckTimer?: ReturnType<typeof setInterval>;
    /**
     * Set while an update run is in flight (consent consumed, candidate/swap under way).
     * Discovery must never move the followed tag under a running update — the candidate and the
     * swap re-resolve it at container-run time, and a moved tag would boot bytes nobody reviewed.
     * Deliberately never reset on success: the process is about to be replaced.
     */
    private _updateRunning = false;
    /** The one candidate report the running update waits for, keyed by its one-time token. */
    private _reportWaiter?: { token: string; resolve: (report: ICandidateReport | undefined) => void };

    private get _runtime(): IContainerRuntime {
        return ContainerRuntimeService.getInstance().runtime;
    }

    public static getInstance(): CoreUpdateService {
        if (!CoreUpdateService.instance) {
            CoreUpdateService.instance = new CoreUpdateService();
        }
        return CoreUpdateService.instance;
    }

    /**
     * Close the journal a previous run left open, sweep leftover run containers, arm discovery.
     *
     * A candidate boot does none of this: the old core still owns the journal and the timers, and
     * the candidate IS the container the sweep would remove.
     */
    public async init(): Promise<void> {
        if (isUpdateCandidateBoot()) {
            return;
        }

        CoreUpdateJournal.getInstance().init();
        await this._closeJournalAfterBoot();

        if (this._updateCheckTimer) {
            clearInterval(this._updateCheckTimer);
            this._updateCheckTimer = undefined;
        }

        const container = await CoreIdentityService.getInstance().detectContainer();
        if (this._runtime.available && container) {
            // A core that died mid-update leaves its candidate behind — remove it, running or not:
            // nobody waits for its report any more. The updater is different: at the new core's
            // first boot it is usually STILL running (it started us and is watching health), so
            // only a stopped leftover goes.
            // With a container namespace both carry its prefix, and only a container with the
            // label of this instance is removed (see `apps/container/ownContainers.ts`).
            await removeOwnContainerByName(this._runtime, coreCandidateContainerName()).catch(() => undefined);
            const updater = await inspectOwnContainerByName(this._runtime, coreUpdaterContainerName());
            if (updater && updater.state !== ContainerState.Running) {
                await this._runtime.remove(updater.containerId).catch(() => undefined);
            }
        }

        const interval = Number(getContainerRuntimeConfig().updateCheckIntervalMs ?? 3_600_000);
        if (interval > 0 && this._runtime.available && container) {
            this._updateCheckTimer = setInterval(() => {
                void this._sweep();
            }, interval);
            // Never the reason the process stays alive.
            this._updateCheckTimer.unref?.();
        }
    }

    /** Whether an update run is in flight — the apps' install flows refuse to start under it. */
    public isUpdateRunning(): boolean {
        return this._updateRunning;
    }

    /**
     * The pinned card's one answer: who the core is, whether something newer waits, and what the
     * active or last update run says.
     */
    public async getStatus(): Promise<ICoreUpdateStatus> {
        const info = CoreIdentityService.getInstance().getVersionInfo();
        const run = await CoreUpdateJournal.getInstance().getLast().catch(() => undefined);
        const base: ICoreUpdateStatus = { ...info, ...(run ? { run } : {}) };

        if (!info.managed || !info.version || !info.image) {
            return base;
        }

        const pending = await this._getPendingUpdate(info.version, info.image);
        return pending ? { ...base, pending } : base;
    }

    /**
     * Fetch the followed image again and report whether it brings a newer version.
     *
     * The "check for updates" button, and the sweep's body: pull, then read the manifest of what
     * arrived. Nothing is started, so asking costs the operator nothing and commits them to
     * nothing. Refused while an update run is active — a pull moving the tag under a candidate
     * would boot bytes nobody reviewed.
     */
    public async checkForUpdate(): Promise<{ version: string } | undefined> {
        const info = CoreIdentityService.getInstance().getVersionInfo();
        if (!info.managed || !info.image) {
            throw new AppError('badData', 'The core does not manage its own container here — its updates happen outside herp.');
        }
        if (this._updateRunning) {
            throw new AppError('badData', 'A core update is already running.');
        }

        await this._runtime.pull(info.image);
        this._invalidatePending();

        const status = await this.getStatus();
        return status.pending;
    }

    /**
     * What the pending update brings, and arming the consent for it.
     *
     * Describes the new package as it lies on this host: the release notes of the whole jump and
     * the shipped migrations the candidate will run. The consent checksum binds what was reviewed
     * to what may be applied — the same gate an app update passes.
     */
    public async getReview(): Promise<ICoreUpdateReview> {
        const info = CoreIdentityService.getInstance().getVersionInfo();
        if (!info.managed || !info.version || !info.image) {
            throw new AppError('badData', 'The core does not manage its own container here — its updates happen outside herp.');
        }
        if (this._updateRunning) {
            throw new AppError('badData', 'A core update is already running.');
        }

        // The review must describe what IS there, not a cached answer from before the last pull.
        this._invalidatePending();
        const pending = await this._getPendingUpdate(info.version, info.image);
        if (!pending) {
            throw new AppError('badData', 'There is no newer core version to install.');
        }

        const read = await readFromImage(this._runtime, info.image);
        await CoreUpdateJournal.getInstance().arm(
            info.version,
            pending.version,
            this._consentChecksum(read.data, pending.version),
        );

        return {
            version: pending.version,
            installedVersion: info.version,
            releaseNotes: selectReleases(read.data.releases, { from: info.version, to: pending.version }),
            migrations: selectMigrations(
                (read.data.migrations ?? []).filter((migration) => Boolean(Semver.valid(migration.version))),
                { from: info.version, to: pending.version },
            ),
        };
    }

    /**
     * Apply the reviewed update: candidate first, swap second, and this process does not survive.
     *
     * Validates everything, then returns while the run continues in the background — the caller's
     * connection is going to die with the swap anyway, so the answer that can honestly be given is
     * "the run has started"; the live document carries it from here, the journal across the gap.
     *
     * Deliberately no rollback, the apps' stance: migrations only run forwards, and the
     * candidate gate is what makes forward-only acceptable — the way forward is proven before the
     * way back is gone. The updater keeps the old container stopped under `<name>-old` as the
     * documented manual way back for the swap window itself.
     */
    public async performUpdate(): Promise<{ updating: boolean; version: string }> {
        const identity = CoreIdentityService.getInstance();
        const info = identity.getVersionInfo();
        if (!info.managed || !info.version || !info.image) {
            throw new AppError('badData', 'The core does not manage its own container here — its updates happen outside herp.');
        }
        if (this._updateRunning) {
            throw new AppError('badData', 'A core update is already running.');
        }
        // One restart at a time, whichever direction: an app run would die with the core.
        if (AppService.getInstance().hasActiveRuns()) {
            throw new AppError('badData', 'An app installation or update is running — the core cannot restart under it.');
        }

        const journal = CoreUpdateJournal.getInstance();
        const armed = await journal.getActive();
        if (!armed || armed.state !== 'reviewed') {
            throw new AppError('noPreinstallCheck', 'The update was not reviewed. Please fetch the update review first.');
        }

        this._invalidatePending();
        const pending = await this._getPendingUpdate(info.version, info.image);
        if (!pending) {
            throw new AppError('badData', 'There is no newer core version to install.');
        }
        if (pending.version !== armed.toVersion) {
            throw new AppError('invalidChecksum', 'The available version changed since the review. Please review the update again.');
        }

        const read = await readFromImage(this._runtime, info.image);
        if (this._consentChecksum(read.data, pending.version) !== armed.checksum) {
            throw new AppError('invalidChecksum', 'The update changed since it was reviewed. Please review it again.');
        }

        const container = await identity.detectContainer();
        if (!container) {
            throw new AppError('badData', 'The core lost sight of its own container — it cannot replace what it cannot find.');
        }

        this._updateRunning = true;
        // The run owns its failures — this promise never rejects.
        void this._runUpdate(pending.version, String(info.image), container.containerId, container.address);
        return { updating: true, version: pending.version };
    }

    /**
     * Restart the core's own container.
     *
     * The one lifecycle action that needs no candidate and no updater: `docker restart` is the
     * daemon's move, so it completes although the process asking for it dies mid-way. The answer
     * goes out first, the restart follows a beat later — the caller gets its 200, then watches
     * health come back. Refused while an update or an app run is in flight for the same
     * reason those refuse each other: a restart under either kills it half done.
     */
    public async restartCore(): Promise<{ restarting: boolean }> {
        const container = await CoreIdentityService.getInstance().detectContainer();
        if (!container) {
            throw new AppError('badData', 'The core does not manage its own container here — restart it the way it was started.');
        }
        if (this._updateRunning) {
            throw new AppError('badData', 'A core update is running — it restarts the core itself.');
        }
        if (AppService.getInstance().hasActiveRuns()) {
            throw new AppError('badData', 'An app installation or update is running — the core cannot restart under it.');
        }

        const containerId = container.containerId;
        setTimeout(() => {
            this._runtime.restart(containerId).catch((error) => {
                consoleWarn(`Core restart failed — ${error instanceof Error ? error.message : String(error)}`);
            });
        }, 500);
        return { restarting: true };
    }

    /**
     * A candidate reporting in — token-gated, since the route carries no user authentication (the
     * candidate has no user; what it has is the one-time token the run injected into it).
     */
    public handleCandidateReport(report: { token?: string; version?: string; error?: string }): { accepted: boolean } {
        const waiter = this._reportWaiter;
        if (!waiter || !report.token || report.token !== waiter.token) {
            throw new AppError('badData', 'No core update is waiting for a report.');
        }
        waiter.resolve({ version: report.version, error: report.error });
        return { accepted: true };
    }

    /** The background half of {@link performUpdate}: candidate → swap, every failure landing on
     *  the live document and in the journal, the old core untouched until the swap. */
    private async _runUpdate(toVersion: string, image: string, ownContainerId: string, ownName?: string): Promise<void> {
        const doc = AppInstallDocumentService.getInstance();
        const journal = CoreUpdateJournal.getInstance();
        doc.start(CORE_APP_HID, 'herp', CORE_UPDATE_STEPS);

        const fail = async (step: string, error: unknown): Promise<void> => {
            const message = error instanceof Error ? error.message : String(error);
            doc.setStep(CORE_APP_HID, step, 'failed', message);
            doc.finish(CORE_APP_HID, 'failed', message);
            await journal.finish('failed', message).catch(() => undefined);
            SystemLogMessageService.getInstance().log({
                message: `Core update to ${toVersion} failed: ${message}`,
                variant: 'error',
                source: 'server',
                category: 'administration',
            });
            this._updateRunning = false;
        };

        // Everything behind this step ran in performUpdate — the step exists so the run reads
        // like an app update's.
        doc.setStep(CORE_APP_HID, 'validation', 'running');
        doc.setStep(CORE_APP_HID, 'validation', 'done');

        doc.setStep(CORE_APP_HID, 'candidate', 'running');
        try {
            await journal.setState('migrating');
            // A candidate a previous failed attempt left behind still holds the name.
            await removeOwnContainerByName(this._runtime, coreCandidateContainerName()).catch(() => undefined);

            const token = randomBytes(24).toString('hex');
            const api = internalApiAddress();
            const timeoutMs = Number(getContainerRuntimeConfig().core?.updateConfirmTimeoutMs ?? 300_000);
            const reported = this._awaitCandidateReport(token, timeoutMs);

            await this._runtime.runFrom(ownContainerId, {
                image,
                name: coreCandidateContainerName(),
                labels: instanceLabels(),
                env: {
                    HERP_BOOT_MODE: 'update-candidate',
                    HERP_UPDATE_TOKEN: token,
                    // `api.host` already carries the scheme (internalApiAddress returns e.g.
                    // "http://herp-api"), so no extra "http://" — prepending one made the candidate
                    // POST to "http://http://…" and fail with "getaddrinfo … http".
                    HERP_UPDATE_API: `${api.host}:${api.port}`,
                },
                // A crashing candidate must crash once, not loop under a restart policy the
                // source container may carry.
                restartPolicy: 'no',
            });
            doc.log(CORE_APP_HID, `Candidate started — the new version boots beside the running core and applies its migrations.`);

            const report = await reported;
            await removeOwnContainerByName(this._runtime, coreCandidateContainerName()).catch(() => undefined);

            if (!report) {
                throw new AppError(
                    'badData',
                    `The new version started but never reported itself within ${Math.round(Number(getContainerRuntimeConfig().core?.updateConfirmTimeoutMs ?? 300_000) / 1000)}s. `
                    + `The running core is untouched and the update stays pending — check the candidate's logs and apply the update again.`,
                );
            }
            if (report.error) {
                throw new AppError(
                    'badData',
                    `The new version failed to boot: ${report.error} — the running core is untouched; migrations that already ran are tracked, so applying the update again resumes.`,
                );
            }
            if (report.version !== toVersion) {
                throw new AppError(
                    'badData',
                    `The candidate reported version ${report.version ?? '(none)'} instead of ${toVersion} — the followed tag may have moved. Review the update again.`,
                );
            }
            doc.setStep(CORE_APP_HID, 'candidate', 'done');
        } catch (error) {
            await removeOwnContainerByName(this._runtime, coreCandidateContainerName()).catch(() => undefined);
            await fail('candidate', error);
            return;
        }

        doc.setStep(CORE_APP_HID, 'swap', 'running');
        try {
            await journal.setState('swapping');
            const socketPath = getContainerRuntimeConfig().socketPath ?? '/var/run/docker.sock';
            await removeOwnContainerByName(this._runtime, coreUpdaterContainerName()).catch(() => undefined);

            const updater = await this._runtime.runFrom(ownContainerId, {
                image,
                name: coreUpdaterContainerName(),
                labels: instanceLabels(),
                // The image ships only its build output (Dockerfile: `COPY /app ./`, CMD
                // `node build/index.js`), so the updater's entry is build/updater.js — a bare
                // 'updater.js' resolves to nothing and the container dies with MODULE_NOT_FOUND
                // before it can swap anything.
                command: ['node', 'build/updater.js'],
                env: {
                    HERP_UPDATER_TARGET: ownContainerId,
                    HERP_UPDATER_IMAGE: image,
                    // The replacement keeps the old container's name/alias, so that is where the
                    // updater watches health come up — over the shared network, like everything.
                    ...(ownName ? { HERP_UPDATER_HEALTH: `http://${ownName}:${Number(getServerConfigs()?.port ?? 5050)}/api/health` } : {}),
                },
                binds: [`${socketPath}:/var/run/docker.sock`],
                restartPolicy: 'no',
            });
            doc.log(CORE_APP_HID, 'Updater started — the core restarts now; the page reconnects on the new version.');
            // Deliberately neither step-done nor finish: the process writing this document is the
            // one being replaced. The journal carries the run across the gap; the new core closes it.
            // What IS watched is the updater dying before it got that far — see below.
            await this._watchUpdater(updater.containerId);
        } catch (error) {
            await fail('swap', error);
        }
    }

    /**
     * Watch the updater until it has taken this process down — or fail the run because it did not.
     *
     * A started container is not a working one: an updater that exits on its own (a wrong entry
     * point, a socket it cannot open, a target it cannot inspect) leaves the old core running with
     * a `swap` step nobody will ever close, which the operator sees as an install dialog spinning
     * forever. Since this process only lives while the swap has NOT happened, an exited updater
     * observed from here is always a failure, whatever its exit code.
     *
     * Resolving is the normal outcome and means nothing: the swap usually stops us mid-poll.
     */
    private async _watchUpdater(containerId: string): Promise<void> {
        const POLL_MS = 2_000;
        const deadline = Date.now() + Number(getContainerRuntimeConfig().core?.swapWatchMs ?? 60_000);
        while (Date.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, Math.min(POLL_MS, deadline - Date.now())));
            const state = await this._runtime.inspect(containerId)
                .then((info) => info.state)
                .catch(() => undefined);
            if (state === ContainerState.Exited || state === ContainerState.Dead) {
                throw new AppError(
                    'badData',
                    `The updater stopped without replacing the core — the old version is still running and untouched. `
                    + `Its container (${coreUpdaterContainerName()}) is kept: \`docker logs ${coreUpdaterContainerName()}\` says why.`,
                );
            }
        }
    }

    /** Wait for the candidate's one report — `undefined` is the timeout answer. */
    private _awaitCandidateReport(token: string, timeoutMs: number): Promise<ICandidateReport | undefined> {
        return new Promise((resolve) => {
            const timer = setTimeout(() => {
                this._reportWaiter = undefined;
                resolve(undefined);
            }, timeoutMs);
            timer.unref?.();
            this._reportWaiter = {
                token,
                resolve: (report) => {
                    clearTimeout(timer);
                    this._reportWaiter = undefined;
                    resolve(report);
                },
            };
        });
    }

    /**
     * The fingerprint the consent gate compares — the apps' recipe exactly: sha256 over the
     * whole reviewed payload, bound to the version it would install.
     */
    private _consentChecksum(installation: IAppInstallation, version: string): string {
        return createHash('sha256')
            .update(JSON.stringify({ version, installation }))
            .digest('hex');
    }

    /**
     * Close the journal a previous life left open — the boot side of the swap.
     *
     * Only the NEW core can tell how the run ended: `done` when the version that came up is the
     * one the run was for, `failed` when it is not — the updater restored the old version, or the
     * core died mid-run. An armed-but-unexecuted review stays armed.
     */
    private async _closeJournalAfterBoot(): Promise<void> {
        const journal = CoreUpdateJournal.getInstance();
        const active = await journal.getActive().catch(() => null);
        if (!active || active.state === 'reviewed') {
            return;
        }

        const version = CoreIdentityService.getInstance().version;
        if (version && version === active.toVersion) {
            await journal.finish('done');
            return;
        }

        const message = active.state === 'swapping'
            ? `The core update to ${active.toVersion} did not complete its swap — version ${version ?? '(unknown)'} is running. `
            + `If the updater restored the previous version, its logs say why the new one did not come up.`
            : `The core update to ${active.toVersion} was interrupted before the swap — the core restarted mid-run. `
            + `Migrations that already ran are tracked; reviewing and applying the update again resumes it.`;
        await journal.finish('failed', message);
        SystemLogMessageService.getInstance().log({
            message,
            variant: 'warning',
            source: 'server',
            category: 'administration',
        });
    }

    /** Newer = strictly greater, the apps' rule: equal is "you already have this", lower is a
     *  downgrade migrations cannot follow. Cached briefly with the generation guard. */
    private async _getPendingUpdate(installed: string, image: string): Promise<{ version: string } | undefined> {
        const CACHE_TTL_MS = 60_000;
        if (this._pendingCache && Date.now() - this._pendingCache.at < CACHE_TTL_MS) {
            return this._pendingCache.pending;
        }

        const generation = this._pendingGeneration;
        const available = await readManifestFromImage(this._runtime, image)
            .then((manifest) => manifest.version)
            .catch(() => '');

        const newer = Boolean(available)
            && (Semver.valid(available) && Semver.valid(installed)
                ? Semver.gt(available, installed)
                : available !== installed);
        const pending = newer ? { version: available } : undefined;

        if (generation === this._pendingGeneration) {
            this._pendingCache = { at: Date.now(), pending };
        }
        return pending;
    }

    /** Drop the cached pending answer AND outdate every recompute already in flight. */
    private _invalidatePending(): void {
        this._pendingGeneration += 1;
        this._pendingCache = undefined;
    }

    /** The timer's body: per-sweep failures are logged, never thrown — a registry being
     *  unreachable is a fact to note, not a crash. */
    private async _sweep(): Promise<void> {
        if (this._updateRunning) {
            return;
        }
        try {
            await this.checkForUpdate();
        } catch (error) {
            consoleWarn(`Core update check failed — ${error instanceof Error ? error.message : String(error)}`);
        }
    }
}

export default CoreUpdateService;
