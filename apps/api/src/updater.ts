import Docker from 'dockerode';
import { deriveCreateOptions } from './system/apps/runtime/containerClone.js';
import { connectExtraNetworks } from './system/apps/runtime/containerNetworks.js';

/**
 * @file The one-shot core updater — `node build/updater.js` in its own container.
 *
 * A process cannot replace its own container, so the running core starts THIS (the new image,
 * command-overridden, docker socket mounted) and lets itself be replaced from outside:
 * inspect the target → keep the previous generation aside → stop and rename it to `<name>-old`
 * → recreate under the old identity from the new image → start → watch it come up.
 *
 * Inspect-and-recreate is the whole trick: the replacement carries the target's env, mounts,
 * network, labels (compose association!) and published ports exactly as the daemon reports them,
 * so a compose-managed core stays compose-managed and `up -d` afterwards is a no-op.
 *
 * Failure protocol: if the replacement cannot be created or started, the old container comes
 * back under its name and is started again — not a migration rollback (migrations ran in the
 * candidate and stay), just the refusal to leave the instance dead. The journal's boot-side
 * closing reads the outcome from which version answers.
 */

const TARGET = process.env.HERP_UPDATER_TARGET ?? '';
const IMAGE = process.env.HERP_UPDATER_IMAGE ?? '';
/** How long the replacement gets to come up before the updater stops watching (it stays up). */
const GRACE_MS = 120_000;
const POLL_MS = 2_000;

const log = (message: string): void => console.log(`[updater] ${message}`);

/** A dockerode error's HTTP status; 304 = already in the target state, 404 = already gone. */
function statusCode(error: unknown): number | undefined {
    if (error && typeof error === 'object' && 'statusCode' in error) {
        const code = (error as { statusCode?: unknown }).statusCode;
        return typeof code === 'number' ? code : undefined;
    }
    return undefined;
}

async function main(): Promise<number> {
    if (!TARGET || !IMAGE) {
        console.error('[updater] HERP_UPDATER_TARGET / HERP_UPDATER_IMAGE missing — nothing to do.');
        return 1;
    }

    const docker = new Docker({ socketPath: '/var/run/docker.sock' });
    const target = docker.getContainer(TARGET);
    const info = await target.inspect();
    const name = (info.Name ?? '').replace(/^\//, '');
    if (!name) {
        console.error(`[updater] ${TARGET} has no name — refusing to guess an identity.`);
        return 1;
    }
    const oldName = `${name}-old`;

    // The previous generation's insurance copy makes way for this one's.
    await docker.getContainer(oldName).remove({ force: true }).catch(() => undefined);

    log(`stopping ${name} (${IMAGE} takes over)…`);
    try {
        await target.stop({ t: 30 });
    } catch (error) {
        if (statusCode(error) !== 304) {
            throw error;
        }
    }
    await target.rename({ name: oldName });
    log(`previous container kept as ${oldName} (stopped) — the manual way back for this window.`);

    let created: Docker.Container | undefined;
    try {
        const overrides = { image: IMAGE, name, assumeIdentity: true, restartPolicy: 'unless-stopped' } as const;
        created = await docker.createContainer(deriveCreateOptions(info, overrides));
        // createContainer wires only the NetworkMode network; connect the core's other networks (DB
        // net, the app-proxy net carrying `herp-api`) before start, or the replacement comes up on a
        // single network — unable to reach mongodb and without the herp-api name apps depend on.
        await connectExtraNetworks(docker, created.id, info, overrides);
        await created.start();
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log(`replacement failed (${message}) — restoring the previous container.`);
        if (created) {
            await created.remove({ force: true }).catch(() => undefined);
        }
        await docker.getContainer(oldName).rename({ name }).catch(() => undefined);
        await docker.getContainer(name).start().catch((restoreError) => {
            console.error('[updater] restoring the previous container failed too:', restoreError);
        });
        return 1;
    }

    // Watch it come up. A container that dies inside the grace window is restored; one that runs
    // but has not answered health by the deadline is left running — killing a live core because
    // the updater could not reach its health endpoint would be the worse mistake.
    const healthUrl = process.env.HERP_UPDATER_HEALTH ?? '';
    const deadline = Date.now() + GRACE_MS;
    while (Date.now() < deadline) {
        const state = (await created.inspect().catch(() => undefined))?.State?.Status ?? 'unknown';
        if (state !== 'running' && state !== 'created' && state !== 'restarting') {
            log(`replacement is ${state} — restoring the previous container.`);
            await created.remove({ force: true }).catch(() => undefined);
            await docker.getContainer(oldName).rename({ name }).catch(() => undefined);
            await docker.getContainer(name).start().catch((restoreError) => {
                console.error('[updater] restoring the previous container failed too:', restoreError);
            });
            return 1;
        }

        if (healthUrl) {
            try {
                const response = await fetch(healthUrl, { signal: AbortSignal.timeout(2_000) });
                if (response.ok) {
                    log(`replacement answers ${healthUrl} — done.`);
                    return 0;
                }
            } catch {
                // Not up yet — keep watching.
            }
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }

    log(healthUrl
        ? `replacement is running but ${healthUrl} did not answer within ${GRACE_MS / 1000}s — leaving it up; check its logs.`
        : 'replacement is running — done (no health url to ask).');
    return 0;
}

main()
    .then((code) => process.exit(code))
    .catch((error) => {
        console.error('[updater] fatal:', error instanceof Error ? error.message : error);
        process.exit(1);
    });
