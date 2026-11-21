import type App from '../model/App.js';
import type AppService from '../AppService.js';
import UserService from '../../user/UserService.js';
import NodeTypeService from '../../workflows/engine/NodeTypeService.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import { consoleWarn } from '../../utils/helper.js';
import { errorMessage } from '../../utils/errorMessage.js';
import { appAlias } from '../container/runContainer.js';
import { appContainerName, appNetworkName } from '../container/containerNames.js';
import { removeOwnContainerByName } from '../container/ownContainers.js';

/**
 * @file What an install undoes when its credentials or container step fails. The record gets the
 * values back it had before the install mark. After a failed first install the app container is
 * removed and the access of the app user is revoked too, so no process keeps running with live
 * credentials while the record says not installed.
 */

/**
 * Gives the record in memory the values it had before the install mark. The disk never had the
 * mark, so nothing is written. The app may have registered in the meantime, so the node types
 * are built again too. When that fails, the system log says so.
 */
export function takeBackInstallMark(service: AppService, id: string): void {
    service.releaseInstallMark(id, true);
    try {
        NodeTypeService.getInstance().registerAppNodeTypes();
    } catch (error) {
        const app = service.getAppById(id);
        logInstallProblem(`The install of "${app?.name ?? id}" failed, and its workflow nodes could not be updated: `
            + `${errorMessage(error)}. They are updated with the next registration of an app.`);
    }
}

/**
 * Cleans up after a failed first install: removes the app container and the network of its
 * sidecars, and revokes the access of the app user, like an uninstall does. The user itself stays,
 * and the next install takes it over. A reconcile does not come here: its record still says
 * installed.
 */
export async function undoFailedFirstInstall(service: AppService, app: App, appUserEmail: string, log: (line: string) => void): Promise<void> {
    if (app.values.managed) {
        const alias = appAlias(app);
        // Not there is fine: the container step may have failed before the app container ran.
        await removeOwnContainerByName(service.containerRuntime, appContainerName(alias)).catch(() => undefined);
        // deployApp could not remove the network while the app container was still in it.
        await service.containerRuntime.removeNetwork(appNetworkName(alias)).catch(() => undefined);
        log('The app container of this attempt was removed.');
    }
    try {
        await UserService.getInstance().revokeAppUserAccess(appUserEmail);
        log('The api key of this attempt was revoked.');
    } catch (error) {
        logInstallProblem(`The install of "${app.name}" failed, and the api key of its app user could not be revoked: `
            + `${errorMessage(error)}. Uninstall the app to revoke it.`);
    }
}

/** Writes a problem of a failed install that the operator has to know about to the system log. */
function logInstallProblem(message: string): void {
    consoleWarn(message);
    try {
        SystemLogMessageService.getInstance().log({ message, variant: 'error', source: 'server', details: 'app install' });
    } catch {
        // The log must never fail the caller.
    }
}
