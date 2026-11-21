import type { ContainerInfo, IContainerRuntime } from '../runtime/ContainerRuntime.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import { consoleWarn } from '../../utils/helper.js';
import { getContainerNamespace } from '../../../serverconfig/index.js';
import { INSTANCE_LABEL, isOwnContainer } from './containerNames.js';

/**
 * @file Finding and removing a container by its docker name, without touching one of somebody else.
 *
 * A name on the docker host can be held by a container this herp instance did not create: one of
 * another herp instance on the same daemon, or one somebody started by hand. With
 * `containerRuntime.namespace` set, the core only removes or takes over a container under a name
 * when it carries the label of this instance (`herp.instance`). A container without that label stays,
 * and the system log says so. The run that needed the name then fails with the name conflict of
 * docker, which is the right answer.
 *
 * Without a namespace nothing is checked: whatever holds the name is removed, as before the
 * namespace existed. A container that is addressed by its id (from the record of an app) is never
 * checked here. The id on the record was written by this instance.
 */

/**
 * The container under this docker name when it belongs to this instance, else nothing. Also
 * nothing when no container holds the name or it cannot be inspected.
 */
export async function inspectOwnContainerByName(runtime: IContainerRuntime, name: string): Promise<ContainerInfo | undefined> {
    const info = await runtime.inspect(name).catch(() => undefined);
    return info && isOwnContainer(info) ? info : undefined;
}

/**
 * Removes the container under this docker name when it belongs to this instance.
 *
 * Without a namespace this is the plain remove by name of before, and it throws when no container
 * holds the name. With a namespace no container under the name is no failure, a container of
 * somebody else stays and is reported, and a remove that fails throws.
 */
export async function removeOwnContainerByName(runtime: IContainerRuntime, name: string): Promise<void> {
    if (!getContainerNamespace()) {
        await runtime.remove(name);
        return;
    }
    const info = await runtime.inspect(name).catch(() => undefined);
    if (!info) {
        return;
    }
    if (!isOwnContainer(info)) {
        reportForeignContainer(name);
        return;
    }
    // By the id the inspect answered, so nothing else that takes the name in between is removed.
    await runtime.remove(info.containerId);
}

/** Says in the system log that a container under a name of this instance is not removed. */
function reportForeignContainer(name: string): void {
    const message = `A container named "${name}" is on the docker host, but it does not carry the label ${INSTANCE_LABEL} of this herp instance. `
        + 'herp does not remove it. Remove or rename it on the docker host, or check that no other herp instance uses the same namespace.';
    consoleWarn(message);
    try {
        SystemLogMessageService.getInstance().log({ message, variant: 'warning', source: 'server', details: 'container namespace' });
    } catch {
        // Logging is bookkeeping.
    }
}
