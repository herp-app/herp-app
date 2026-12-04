import { jest } from '@jest/globals';
import CoreUpdateService from '../coreUpdate/CoreUpdateService.js';
import AppRunLock from './AppRunLock.js';

/**
 * @file Spec of the run lock of the apps (AppRunLock.ts). A run of one app holds its lock while it
 * runs (exclusively). A run that switches on features of another app also holds the lock of that
 * app (hold), one app at a time and without waiting, naming the app whose run holds it. An app that
 * is held already gets no release: the run lists it as busy. While a core update runs, nothing is
 * held. A run of an app that another app's run holds is refused with the name of that app.
 */

const X = 'App.6b100ff073e14db0409b5d46';
const Y = 'App.6b100ff07e4507e715c1fa3e';

/** An open run of an app under exclusively, until `finish`. */
function openRun(lock: AppRunLock, hid: string): { finish: () => Promise<void> } {
    let open: () => void = () => undefined;
    const held = new Promise<void>((resolve) => { open = resolve; });
    const run = lock.exclusively(hid, () => held);
    return {
        finish: async () => {
            open();
            await run;
        },
    };
}

describe('the run lock of the apps (AppRunLock)', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('holds an app for the run of another app, and its release lets go of it once', () => {
        const lock = new AppRunLock();

        const release = lock.hold(X, 'Depot');
        expect([lock.isRunning(X), lock.isRunning(Y)]).toEqual([true, false]);

        release?.();
        expect(lock.isRunning(X)).toBe(false);
        // A second call lets go of nothing more.
        const again = lock.hold(X, 'Depot');
        release?.();
        expect(lock.isRunning(X)).toBe(true);

        again?.();
        expect(lock.hasActiveRuns()).toBe(false);
    });

    it('answers no release for an app that is held already, and leaves it to its run', async () => {
        const lock = new AppRunLock();
        const run = openRun(lock, Y);

        expect(lock.hold(Y, 'Depot')).toBeUndefined();
        expect(lock.isRunning(Y)).toBe(true);

        await run.finish();
        expect(lock.hasActiveRuns()).toBe(false);
    });

    it('refuses while a core update runs, and holds nothing', () => {
        const lock = new AppRunLock();
        jest.spyOn(CoreUpdateService.getInstance(), 'isUpdateRunning').mockReturnValue(true);

        expect(() => lock.hold(X, 'Depot')).toThrow('A core update is running — app installations and updates wait until the core is back.');
        expect(lock.hasActiveRuns()).toBe(false);
    });

    it('refuses a run of an app the run of another app holds, naming that app, and a second run of its own with the words of a second run', async () => {
        const lock = new AppRunLock();
        const release = lock.hold(X, 'Depot');

        await expect(lock.exclusively(X, async () => 'ran')).rejects.toThrow('A run of "Depot" is switching on features of this app — try again when it is done.');
        release?.();
        const run = openRun(lock, X);
        await expect(lock.exclusively(X, async () => 'ran')).rejects.toThrow('An installation or update of this app is already running.');
        await run.finish();
        await expect(lock.exclusively(X, async () => 'ran')).resolves.toBe('ran');
    });
});
