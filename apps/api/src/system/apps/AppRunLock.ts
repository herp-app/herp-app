import AppError from './AppError.js';
// Used only inside a method, so the import cycle CoreUpdateService → AppService is safe.
import CoreUpdateService from '../coreUpdate/CoreUpdateService.js';

/**
 * @file The run lock of the apps. An install, update, uninstall or container action of one app
 * never runs twice at the same time: a second request is refused. Two runs at once would create
 * the app user twice, run the migrations in a wrong order and mix up the live document. The second
 * admin can watch the first run in the live document.
 *
 * A run that switches on features of other apps (coActivation.ts) also holds the lock of each such
 * app while it reads and applies its part (`hold`): one app at a time, without waiting, so two runs
 * never wait for each other. An app that is held already gets no lock, and the run lists it as
 * busy. A request for an app that another app's run holds is refused with the name of that app.
 */

/** The words of a refusal while the core is being updated. */
const CORE_UPDATE_RUNNING = 'A core update is running — app installations and updates wait until the core is back.';

export default class AppRunLock {
    /**
     * The hids of the apps that have a run in flight. For an app that the run of another app holds,
     * the label of that app.
     */
    private _activeRuns: Map<string, string | undefined> = new Map();

    /** Whether a run of this app is in flight, its own or one of another app that holds it. */
    public isRunning(appHid: string): boolean {
        return this._activeRuns.has(appHid);
    }

    /** Whether a run of any app is in flight. The core update does not start while one is. */
    public hasActiveRuns(): boolean {
        return this._activeRuns.size > 0;
    }

    /** Runs the work under the lock of this app. A second run of the same app is refused. */
    public async exclusively<T>(appHid: string, run: () => Promise<T>): Promise<T> {
        if (this._activeRuns.has(appHid)) {
            const holder = this._activeRuns.get(appHid);
            throw new AppError('badData', holder === undefined
                ? 'An installation or update of this app is already running.'
                : `A run of ${JSON.stringify(holder)} is switching on features of this app — try again when it is done.`);
        }
        // The api is about to be replaced. An app run that starts now would stop halfway with it.
        // The core update checks the same in the other direction (see `hasActiveRuns`).
        if (CoreUpdateService.getInstance().isUpdateRunning()) {
            throw new AppError('badData', CORE_UPDATE_RUNNING);
        }
        this._activeRuns.set(appHid, undefined);
        try {
            return await run();
        } finally {
            this._activeRuns.delete(appHid);
        }
    }

    /**
     * Takes the lock of this app for a run of the app labelled `holder`. It never waits: when the
     * lock is held, it answers undefined and takes nothing. Refused while a core update runs.
     * Answers the release, which lets go of the lock. A second call of the release does nothing.
     */
    public hold(appHid: string, holder: string): (() => void) | undefined {
        if (this._activeRuns.has(appHid)) {
            return undefined;
        }
        if (CoreUpdateService.getInstance().isUpdateRunning()) {
            throw new AppError('badData', CORE_UPDATE_RUNNING);
        }
        this._activeRuns.set(appHid, holder);
        let released = false;
        return () => {
            if (released) {
                return;
            }
            released = true;
            this._activeRuns.delete(appHid);
        };
    }
}
