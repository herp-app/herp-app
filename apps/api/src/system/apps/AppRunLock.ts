import AppError from './AppError.js';
// Used only inside a method, so the import cycle CoreUpdateService → AppService is safe.
import CoreUpdateService from '../coreUpdate/CoreUpdateService.js';

/**
 * @file The run lock of the apps. An install, update, uninstall or container action of one app
 * never runs twice at the same time: a second request is refused. Two runs at once would create
 * the app user twice, run the migrations in a wrong order and mix up the live document. The second
 * admin can watch the first run in the live document.
 */

export default class AppRunLock {
    /** The hids of the apps that have a run in flight. */
    private _activeRuns: Set<string> = new Set();

    /** Whether a run of this app is in flight. */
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
            throw new AppError('badData', 'An installation or update of this app is already running.');
        }
        // The api is about to be replaced. An app run that starts now would stop halfway with it.
        // The core update checks the same in the other direction (see `hasActiveRuns`).
        if (CoreUpdateService.getInstance().isUpdateRunning()) {
            throw new AppError('badData', 'A core update is running — app installations and updates wait until the core is back.');
        }
        this._activeRuns.add(appHid);
        try {
            return await run();
        } finally {
            this._activeRuns.delete(appHid);
        }
    }
}
