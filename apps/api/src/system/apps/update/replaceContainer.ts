import type { IAppSettingsSchema, IAppSidecarContainer } from 'herp-types';
import type AppService from '../AppService.js';
import AppError from '../AppError.js';
import AppInstallDocumentService from '../live/AppInstallDocument.js';
import { runStep } from '../live/runStep.js';
import { announceAppState } from '../live/appState.js';
import { waitUntilConfirmed } from '../container/confirmWait.js';
import type { IAppDeployment, ISidecarBlock } from '../sidecars/sidecars.js';
import { deployApp, deployCandidate, deploymentOnHost, removeCandidateSidecars, removeFailedCandidate } from '../sidecars/sidecars.js';
import { putSettingsSchemaInForce } from '../settings/settingsSchema.js';

/**
 * @file The two container steps of an update of a managed app.
 *
 * `proveCandidate` is the gate. The new version starts as a second container under a temporary
 * name, next to the old one, which keeps serving. Nothing is replaced until the candidate came up
 * and registered with the new version. An update has no way back after the swap, so the way
 * forward is proven first. A candidate that fails leaves the running app untouched, and the update
 * stays pending.
 *
 * `swapContainer` then replaces the old container and its sidecars with the new ones.
 */

/** The smallest pause between two checks for the report of the candidate. */
const MIN_REPORT_PAUSE_MS = 250;

/**
 * The candidate step: starts the candidate with its `-next` sidecars and waits until it reports
 * the new version. The candidate and its sidecars are removed again in every case.
 */
export async function proveCandidate(
    service: AppService,
    id: string,
    version: string,
    sidecarBlock: ISidecarBlock,
    sidecarChoices: Record<string, boolean> | undefined,
): Promise<void> {
    const appHid = service.requireAppById(id)._hid.toString();
    const updateRun = AppInstallDocumentService.getInstance();

    await runStep(appHid, 'candidate', async () => {
        let candidateId = '';
        try {
            const gateSince = Date.now();
            candidateId = await deployCandidate(service, service.requireAppById(id), {
                block: sidecarBlock,
                choices: sidecarChoices,
                log: (message) => updateRun.log(appHid, message),
            });
            updateRun.log(appHid, `Candidate container started — waiting for version ${version} to report itself.`);
            const reported = await awaitVersionReport(service, appHid, version, gateSince);
            await service.containerRuntime.remove(candidateId).catch(() => undefined);
            await removeCandidateSidecars(service, service.requireAppById(id), sidecarBlock);
            if (!reported) {
                throw new AppError(
                    'badData',
                    `The new version started but never reported itself. The running app was left untouched `
                    + `and the update stays pending — check the new image's logs and apply the update again.`,
                );
            }
        } catch (error) {
            if (candidateId) {
                await service.containerRuntime.remove(candidateId).catch(() => undefined);
            }
            await removeFailedCandidate(service, service.requireAppById(id), sidecarBlock).catch(() => undefined);
            throw error;
        }
    });
}

/**
 * The swap step: puts the settings schema of the new version in force and replaces the old
 * container and its sidecars. The schema goes first, because the new container may read its
 * settings while it boots. When that write fails, the old container keeps serving.
 *
 * When the deploy fails, the old container may be gone, or it may still run (a sidecar that could
 * not start fails the deploy before anything is removed). So the record then takes what really
 * runs under the names of the app. A dead container id on the record would make every later
 * start, stop and state call fail.
 */
export async function swapContainer(
    service: AppService,
    id: string,
    sidecarBlock: ISidecarBlock,
    declaredSettings: IAppSettingsSchema | undefined,
): Promise<IAppDeployment> {
    const appHid = service.requireAppById(id)._hid.toString();
    const updateRun = AppInstallDocumentService.getInstance();

    return runStep(appHid, 'swap', async () => {
        await putSettingsSchemaInForce(service, id, declaredSettings);
        const failedSidecars: Array<IAppSidecarContainer> = [];
        try {
            // Read again: the registration of the candidate replaced the record in memory. The
            // sidecars come from the new block. The record still holds the old one until the end.
            const current = service.requireAppById(id);
            return await deployApp(service, current, {
                block: sidecarBlock,
                choices: current.values.sidecarsEnabled,
                log: (message) => updateRun.log(appHid, message),
                onFailedSidecar: (entry) => failedSidecars.push(entry),
            });
        } catch (error) {
            await deploymentOnHost(service, service.requireAppById(id), sidecarBlock, failedSidecars)
                .then((onHost) => service.writeApp(service.requireAppById(id), onHost))
                .catch(() => undefined);
            announceAppState(appHid);
            throw error;
        }
    });
}

/**
 * Waits until the app registered with this version after `since`.
 *
 * The registration proves that the process booted, read its configuration and reached the api,
 * and it names the version that really came up. A report only counts when it came after the
 * candidate started: a deployed record may already carry the target version, and then the version
 * alone would pass the gate before the candidate ever booted.
 */
function awaitVersionReport(service: AppService, appHid: string, version: string, since: number): Promise<boolean> {
    return waitUntilConfirmed(() => {
        const current = service.getAppById(appHid);
        return String(current?.values.version ?? '') === version
            && service.lastRegistrationAt(appHid) > since;
    }, MIN_REPORT_PAUSE_MS);
}
