import type { IAppManifestSidecar, IAppManifestVolume, IAppSidecarContainer } from 'herp-types';
import { stableStringify } from 'herp-types/utils';
import type App from '../model/App.js';
import type AppService from '../AppService.js';
import AppError from '../AppError.js';

/**
 * @file The consented sidecar block and the choice of optional sidecars. The block is what the
 * operator agreed to at the install or the update: the sidecars and volumes on the record. A
 * required sidecar always runs. An optional one runs as this installation chose
 * (`sidecarsEnabled`), or else by its default. Only pure helpers and the one write of the choice.
 */

/** The consented sidecar block: what the install or the update agreed to. */
export interface ISidecarBlock {
    sidecars?: Array<IAppManifestSidecar>;
    volumes?: Array<IAppManifestVolume>;
}

/** The consented block on the record of an app. */
export function sidecarBlockOfRecord(app: App): ISidecarBlock {
    return {
        ...(app.values.sidecars?.length ? { sidecars: app.values.sidecars } : {}),
        ...(app.values.volumes?.length ? { volumes: app.values.volumes } : {}),
    };
}

/** The block of an installation answer: present only when the package has one. */
export function sidecarBlockOfInstallation(installation: ISidecarBlock): ISidecarBlock {
    return {
        ...(installation.sidecars?.length ? { sidecars: installation.sidecars } : {}),
        ...(installation.volumes?.length ? { volumes: installation.volumes } : {}),
    };
}

/** Whether two blocks ask for the same, whatever the order of the keys. */
export function sameSidecarBlock(a: ISidecarBlock, b: ISidecarBlock): boolean {
    const normal = (block: ISidecarBlock) => stableStringify({ sidecars: block.sidecars ?? [], volumes: block.volumes ?? [] });
    return normal(a) === normal(b);
}

/** A required sidecar always runs. An optional one runs as chosen, else by its default. */
export function isSidecarEnabled(sidecar: IAppManifestSidecar, choices?: Record<string, boolean>): boolean {
    if (sidecar.required !== false) {
        return true;
    }
    return choices?.[sidecar.name] ?? sidecar.enabledByDefault === true;
}

/** The sidecars of a block that run on this installation. */
export function activeSidecars(block: ISidecarBlock, choices?: Record<string, boolean>): Array<IAppManifestSidecar> {
    return (block.sidecars ?? []).filter((sidecar) => isSidecarEnabled(sidecar, choices));
}

/**
 * Keep only the stored choices that still fit a block: optional sidecars that are still in it, with
 * true or false. For a choice made earlier, when the block may have changed since. A strict check
 * would fail on every boot then, and nobody could fix it.
 */
export function pruneSidecarChoices(block: ISidecarBlock, choices: Record<string, boolean> | undefined): Record<string, boolean> | undefined {
    const kept: Record<string, boolean> = {};
    for (const [name, value] of Object.entries(choices ?? {})) {
        const sidecar = (block.sidecars ?? []).find((entry) => entry.name === name);
        if (sidecar && sidecar.required === false && typeof value === 'boolean') {
            kept[name] = value;
        }
    }
    return Object.keys(kept).length ? kept : undefined;
}

/**
 * Check a choice of optional sidecars against a block: only optional sidecars of the block, only
 * true or false. A required sidecar cannot be switched off.
 */
export function checkSidecarChoices(block: ISidecarBlock, choices: unknown): Record<string, boolean> | undefined {
    if (choices === undefined || choices === null) {
        return undefined;
    }
    if (typeof choices !== 'object' || Array.isArray(choices)) {
        throw new AppError('badData', 'The choice of sidecars must be a mapping of sidecar names to true or false.');
    }
    const checked: Record<string, boolean> = {};
    for (const [name, value] of Object.entries(choices)) {
        const sidecar = (block.sidecars ?? []).find((entry) => entry.name === name);
        if (!sidecar) {
            throw new AppError('badData', `This app has no sidecar "${name}".`);
        }
        if (sidecar.required !== false) {
            throw new AppError('badData', `The sidecar "${name}" is required. It always runs and cannot be switched off.`);
        }
        if (typeof value !== 'boolean') {
            throw new AppError('badData', `The choice for the sidecar "${name}" must be true or false.`);
        }
        checked[name] = value;
    }
    return checked;
}

/** Whether a sidecar is optional, so that it may fail without failing the app. */
export function isOptionalSidecar(sidecar: IAppManifestSidecar | undefined): boolean {
    return sidecar?.required === false;
}

/** The entries in the order of the sidecars in the block. */
export function inOrderOf(sidecars: ReadonlyArray<IAppManifestSidecar>, entries: ReadonlyArray<IAppSidecarContainer>): Array<IAppSidecarContainer> {
    return sidecars
        .map((sidecar) => entries.find((entry) => entry.name === sidecar.name))
        .filter((entry): entry is IAppSidecarContainer => entry !== undefined);
}

/**
 * Change which optional sidecars run on this installation, after the install. It is checked against
 * the consented block on the record. The choice is written on the instance and takes effect at the
 * next redeploy, like a published port.
 */
export async function setSidecarChoices(service: AppService, id: string, choices: unknown): Promise<App> {
    const app = service.requireAppById(id);
    if (!app.values.managed) {
        throw new AppError('badData', 'Only an app whose container the core runs has sidecars.');
    }
    if (!app.values.installed) {
        throw new AppError('badData', 'The app is not installed. Choose its optional sidecars when you install it.');
    }
    const checked = checkSidecarChoices(sidecarBlockOfRecord(app), choices);
    return service.writeApp(app, { sidecarsEnabled: checked && Object.keys(checked).length ? checked : null });
}
