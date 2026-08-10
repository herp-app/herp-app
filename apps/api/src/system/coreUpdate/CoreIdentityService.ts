import * as Os from 'node:os';
import * as Path from 'node:path';
import * as Fs from 'node:fs';
import Semver from 'semver';
import type { ICoreVersionInfo } from 'herp-types';
import { MANIFEST_FILE, parseManifest } from 'herp-types/service';
import type { ContainerInfo } from '../microservices/runtime/ContainerRuntime.js';
import ContainerRuntimeService from '../microservices/runtime/ContainerRuntimeService.js';
import MigrationService from '../migrations/MigrationService.js';
import SystemLogMessageService from '../systemLogMessages/SystemLogMessageService.js';
import { CORE_APP_ROOTS } from './coreBoot.js';
import { getContainerRuntimeConfig } from '../../serverconfig/index.js';
import { consoleLog, consoleWarn } from '../utils/helper.js';

/**
 * The core knowing itself: which version runs, and which container it runs in.
 *
 * This is the identity half of the core self-update — deliberately apart from the update flow,
 * because it is useful alone (an instance that can finally say what version it is) and because it
 * is what the *new* core needs at boot to tell that an update completed: the previous version is
 * whatever `_herp_meta` still says, and the difference is the completion signal, wherever the swap
 * came from (the internal updater or a hand-run `compose pull && up -d`).
 *
 * @class CoreIdentityService
 */
class CoreIdentityService {
    private static instance: CoreIdentityService;

    private _version?: string;
    /** What `_herp_meta.herp` said before this boot stamped it — set only when it differed. */
    private _previousVersion?: string;
    /** The core's own container: `undefined` = not probed yet, `null` = probed, not containerized. */
    private _container?: ContainerInfo | null;

    public static getInstance(): CoreIdentityService {
        if (!CoreIdentityService.instance) {
            CoreIdentityService.instance = new CoreIdentityService();
        }
        return CoreIdentityService.instance;
    }

    /**
     * Read the own version, remember what `_herp_meta` said before, probe for the own container.
     *
     * Deliberately read-only: the version stamp is a separate step ({@link stampVersion}) because
     * the shipped core migrations select their range FROM the previous stamp — stamping first
     * would collapse the range to nothing on the very boot that has migrations to run. Runs right
     * after {@link MigrationService.init}, whose tracker models it needs.
     *
     * @param options.appRoots Test seam — where to look for manifest.yml / package.json.
     */
    public async init(options?: { appRoots?: Array<string> }): Promise<void> {
        this._version = this._readVersion(options?.appRoots ?? CORE_APP_ROOTS);
        this._container = undefined;
        await this.detectContainer();

        if (!this._version) {
            consoleWarn('The core carries no readable version (no manifest.yml, no package.json) — core updates are disabled.');
            return;
        }

        const previous = (await MigrationService.getInstance().tracker.getVersionManifest())?.herp;
        if (previous && previous !== this._version) {
            this._previousVersion = previous;
        }
    }

    /**
     * Write the running version into `_herp_meta` and say so when it changed.
     *
     * Runs after the shipped core migrations were applied — the stamp is the statement "this
     * version's history is in effect", and it must not be made before it is true. A candidate
     * boot never calls this: the old core is still what runs, and the stamp is the NEW core's
     * first normal boot's to make.
     */
    public async stampVersion(): Promise<void> {
        if (!this._version) {
            return;
        }

        const tracker = MigrationService.getInstance().tracker;
        const manifest = await tracker.getVersionManifest();
        const previous = manifest?.herp;

        if (previous && previous !== this._version) {
            const upgraded = Semver.valid(previous) && Semver.valid(this._version)
                ? Semver.gt(this._version, previous)
                : true;
            SystemLogMessageService.getInstance().log({
                message: upgraded
                    ? `herp core updated: ${previous} → ${this._version}`
                    : `herp core version changed: ${previous} → ${this._version} — not an upgrade; migrations that already ran stay applied.`,
                variant: upgraded ? 'success' : 'warning',
                source: 'server',
                category: 'administration',
            });
            consoleLog(`herp core version: ${previous} → ${this._version}`);
        } else {
            consoleLog(`herp core version: ${this._version}`);
        }

        if (previous !== this._version) {
            await tracker.setVersionManifest({
                herp: this._version,
                bundles: manifest?.bundles ?? {},
                services: manifest?.services ?? {},
            });
        }
    }

    /** The running core's version, or undefined when nothing readable carried one. */
    public get version(): string | undefined {
        return this._version;
    }

    /** The version `_herp_meta` carried before this boot — only set when this boot changed it. */
    public get previousVersion(): string | undefined {
        return this._previousVersion;
    }

    /**
     * The core's own container, found over the runtime.
     *
     * The handle is the configured name or the own hostname — inside a container that is the
     * short container id, which docker's inspect accepts. Probed once and cached: what container
     * this process runs in cannot change while it runs. A host-run core (dev), a `provider: none`
     * instance or an unreachable socket all answer "none", which downstream reads as "updates are
     * managed outside herp".
     */
    public async detectContainer(): Promise<ContainerInfo | undefined> {
        if (this._container !== undefined) {
            return this._container ?? undefined;
        }

        const runtime = ContainerRuntimeService.getInstance().runtime;
        if (!runtime.available) {
            this._container = null;
            return undefined;
        }

        const handle = getContainerRuntimeConfig().core?.containerName || Os.hostname();
        try {
            this._container = await runtime.inspect(handle);
        } catch {
            this._container = null;
        }
        return this._container ?? undefined;
    }

    /** The image reference the core follows for its own updates — the operator's compose file is
     *  the single place this is chosen; the config override exists for exotic setups. */
    public followedImage(): string | undefined {
        return getContainerRuntimeConfig().core?.image ?? this._container?.image ?? undefined;
    }

    /** The container the core runs in, when {@link detectContainer} found one. */
    public get container(): ContainerInfo | undefined {
        return this._container ?? undefined;
    }

    /** The identity answer the `/api/system` routes serve. */
    public getVersionInfo(): ICoreVersionInfo {
        const managed = Boolean(this._container);
        return {
            version: this._version,
            managed,
            ...(managed ? { image: this.followedImage() } : {}),
        };
    }

    /** Read the own version: the manifest is the one source; package.json is the dev fallback. */
    private _readVersion(appRoots: Array<string>): string | undefined {
        for (const root of appRoots) {
            const manifestPath = Path.join(root, MANIFEST_FILE);
            if (Fs.existsSync(manifestPath)) {
                try {
                    return parseManifest(Fs.readFileSync(manifestPath, 'utf8'), manifestPath).version;
                } catch (error) {
                    consoleWarn(`The core's own ${MANIFEST_FILE} is not readable — ${error instanceof Error ? error.message : String(error)}`);
                    return undefined;
                }
            }
        }

        for (const root of appRoots) {
            const packagePath = Path.join(root, 'package.json');
            if (Fs.existsSync(packagePath)) {
                try {
                    const version = (JSON.parse(Fs.readFileSync(packagePath, 'utf8')) as { version?: unknown }).version;
                    return typeof version === 'string' && version.trim() ? version : undefined;
                } catch {
                    return undefined;
                }
            }
        }
        return undefined;
    }
}

export default CoreIdentityService;
