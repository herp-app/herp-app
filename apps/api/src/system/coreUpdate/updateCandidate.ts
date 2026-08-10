import Axios from 'axios';
import { bootstrapSystem } from '../../bootstrap.js';
import CoreIdentityService from './CoreIdentityService.js';
import { consoleError, consoleLog } from '../utils/helper.js';

/**
 * The update candidate's whole life: boot, report, exit.
 *
 * The candidate is the NEW image, started by the old core beside itself, and its job is to prove
 * the one thing the update must know before the old container goes: that the new version boots
 * against this instance's real configuration and database — and to apply its shipped migrations
 * while doing so, because new-version migrations are new-version code and only this process has
 * it. `bootstrapSystem` is exactly the right size: the full system layer, none of the serving
 * (REST, sockets, cron and the workflow runner are armed by the normal entry point only).
 *
 * The report is token-gated: the candidate has no user, what it has is the one-time token the
 * running update injected. Retried a few times — a report lost to a hiccup would fail an update
 * whose work all succeeded.
 */
export async function runUpdateCandidate(): Promise<void> {
    const api = process.env.HERP_UPDATE_API ?? '';
    const token = process.env.HERP_UPDATE_TOKEN ?? '';

    const report = async (payload: { version?: string; error?: string }): Promise<void> => {
        if (!api || !token) {
            consoleError('Update candidate: HERP_UPDATE_API / HERP_UPDATE_TOKEN missing — nobody to report to.');
            return;
        }
        let lastError: unknown;
        for (let attempt = 0; attempt < 3; attempt += 1) {
            try {
                await Axios.post(`${api}/api/system/update/report`, { token, ...payload }, { timeout: 10_000 });
                return;
            } catch (error) {
                lastError = error;
                await new Promise((resolve) => setTimeout(resolve, 2_000));
            }
        }
        consoleError(`Update candidate: reporting failed — ${lastError instanceof Error ? lastError.message : String(lastError)}`);
    };

    try {
        await bootstrapSystem();
        const version = CoreIdentityService.getInstance().version;
        await report({ version });
        consoleLog(`Update candidate: booted as ${version ?? '(unknown)'} and reported — exiting.`);
        process.exit(0);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        consoleError(`Update candidate: boot failed — ${message}`);
        await report({ error: message });
        process.exit(1);
    }
}
