import type App from '../model/App.js';
import type AppService from '../AppService.js';
import type { IContainerRuntime } from '../runtime/ContainerRuntime.js';
import AppError from '../AppError.js';

/**
 * @file Steering the container of an app the core runs: start, stop, restart, and what state it is
 * in right now.
 *
 * The lightest of the container operations — nothing is created or destroyed here, so unlike an
 * install or a redeploy these are safe to hand to an operator as buttons. Each one refuses an app
 * whose container the core does not run, because there would be nothing to steer.
 */

/** Resolve an app that the core actually manages a container for, or throw. */
function requireManagedContainer(service: AppService, id: string): { app: App; containerId: string } {
    const app = service.requireAppById(id);
    if (!app.managed || !app.containerId) {
        throw new AppError('badData', `App ${app.name} is not core-managed; its container cannot be controlled.`);
    }
    return { app, containerId: app.containerId };
}

/** Run a container lifecycle op, then persist the freshly inspected status onto the ledger. */
async function controlContainer(service: AppService, id: string, op: (runtime: IContainerRuntime, containerId: string) => Promise<void>): Promise<App> {
    const { app, containerId } = requireManagedContainer(service, id);
    await op(service.containerRuntime, containerId);
    const info = await service.containerRuntime.inspect(containerId);

    // What actually happened, not what was asked for: the state comes from the daemon.
    return await service.writeApp(app, { containerStatus: info.state });
}


/** Start a managed app's container. */
export function startApp(service: AppService, id: string): Promise<App> {
    return controlContainer(service, id, (runtime, containerId) => runtime.start(containerId));
}

/** Stop a managed app's container. */
export function stopApp(service: AppService, id: string): Promise<App> {
    return controlContainer(service, id, (runtime, containerId) => runtime.stop(containerId));
}

/** Restart a managed app's container (replaces the SDK process-exit self-restart). */
export function restartApp(service: AppService, id: string): Promise<App> {
    return controlContainer(service, id, (runtime, containerId) => runtime.restart(containerId));
}

/**
 * Live docker state of a managed app's container, for the manage page to poll — so a crashed
 * container is reflected instead of the last persisted status. Non-managed / unknown ⇒ 'unknown'.
 */
export async function getContainerState(service: AppService, id: string): Promise<{ state: string }> {
    const app = service.requireAppById(id);
    if (!app.managed || !app.containerId) {
        return { state: 'unknown' };
    }
    try {
        const info = await service.containerRuntime.inspect(app.containerId);
        return { state: info.state };
    } catch {
        return { state: 'unknown' };
    }
}
