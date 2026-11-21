import nconf from 'nconf';
import { waitUntilConfirmed } from './confirmWait.js';

/**
 * @file Tests the wait for an app to report itself: it ends as soon as the check says yes, and it
 * gives up after the configured time, with one last check.
 */

describe('waitUntilConfirmed', () => {
    let before: unknown;
    beforeEach(() => {
        before = nconf.get('containerRuntime');
        nconf.set('containerRuntime', { provider: 'none', updateConfirmTimeoutMs: 300 });
    });
    afterEach(() => {
        nconf.set('containerRuntime', before);
    });

    it('says yes at once when the check already holds', async () => {
        const started = Date.now();

        await expect(waitUntilConfirmed(() => true, 250)).resolves.toBe(true);

        // No pause before the first check.
        expect(Date.now() - started).toBeLessThan(100);
    });

    it('says yes as soon as the check holds, before the time is over', async () => {
        let calls = 0;
        const started = Date.now();

        await expect(waitUntilConfirmed(() => ++calls >= 3, 10)).resolves.toBe(true);

        expect(calls).toBe(3);
        expect(Date.now() - started).toBeLessThan(250);
    });

    it('says no when the check never holds within the configured time', async () => {
        const started = Date.now();

        await expect(waitUntilConfirmed(() => false, 10)).resolves.toBe(false);

        expect(Date.now() - started).toBeGreaterThanOrEqual(290);
    });

    it('never asks more often than the smallest pause allows', async () => {
        let calls = 0;

        await waitUntilConfirmed(() => { calls += 1; return false; }, 100);

        // 300 ms with a pause of 100 ms: at most three checks in the loop and the last one after it.
        expect(calls).toBeLessThanOrEqual(5);
        expect(calls).toBeGreaterThanOrEqual(3);
    });

    it('checks one last time after the time is over', async () => {
        const started = Date.now();
        // False during the loop, true only once the time is over.
        const check = (): boolean => Date.now() - started >= 300;

        await expect(waitUntilConfirmed(check, 250)).resolves.toBe(true);
    });
});
