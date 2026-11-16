import { getContainerRuntimeConfig } from '../../../serverconfig/index.js';

/**
 * @file The wait for a container to report itself. A started app proves that it booted by
 * registering with the api. The deploy and the update both wait for that, for the same time at
 * most (`containerRuntime.updateConfirmTimeoutMs`, 90 seconds when it is not set).
 */

/** How long the core waits when the configuration names no time. */
const DEFAULT_CONFIRM_TIMEOUT_MS = 90_000;

/** The longest pause between two checks. */
const MAX_PAUSE_MS = 2_000;

/**
 * Asks `confirmed` again and again until it says yes or the time is over. The pause between two
 * checks is a thirtieth of the time, but at least `minPauseMs` and at most two seconds. After the
 * time is over it asks one last time: a report that came during the last pause still counts.
 */
export async function waitUntilConfirmed(confirmed: () => boolean, minPauseMs: number): Promise<boolean> {
    const timeout = Number(getContainerRuntimeConfig().updateConfirmTimeoutMs ?? DEFAULT_CONFIRM_TIMEOUT_MS);
    const pause = Math.max(minPauseMs, Math.min(MAX_PAUSE_MS, Math.floor(timeout / 30)));
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
        if (confirmed()) {
            return true;
        }
        await new Promise((resolve) => setTimeout(resolve, pause));
    }
    return confirmed();
}
