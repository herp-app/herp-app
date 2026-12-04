import type AppService from '../AppService.js';
import type App from '../model/App.js';
import type { IAppInstallation } from '../package/consent.js';
import AppError from '../AppError.js';
import { matchesInstallationChecksum } from '../package/consent.js';
import { errorMessage } from '../../utils/errorMessage.js';

/**
 * @file The consent gate of the runs that apply a package again without a new review: the reapply
 * (reapplyConfiguration.ts), the later activation of features (activateFeatures.ts), and the
 * activation of features of another app that a run needs (coActivation.ts). The app must be
 * installed, its consent must have the current format, and the package must hash to that consent
 * under the installed version, the version the consent was recorded under. Each caller names its
 * own refusals. A caller that reads the package of another app gives the read a timeout and turns a
 * package that cannot be read into a refusal of its own.
 */

/** The refusals of one run that goes through the gate. */
export interface IConsentRefusals {
    /** The app is not installed. */
    notInstalled: string;
    /** The consent on record has an older format, so nothing can be checked against it. */
    legacyFormat: string;
    /** The package no longer matches the consent. `pending` is the newer version that waits, if one does. */
    changed: (pending: string | undefined) => string;
    /**
     * The package cannot be read, with the reason. Without it, the error of the read is thrown as it
     * is. With it, the gate refuses as bad data.
     */
    unreadable?: (reason: string) => string;
}

/** How the gate reads the package. */
export interface IConsentReadOptions {
    /** Bounds the ask of an app over its endpoint (AppService.readInstallation). */
    timeout?: number;
}

/** The installed app, its package and the version its consent covers, after the gate. */
export interface IConsentedInstallation {
    app: App;
    installation: IAppInstallation;
    version: string;
}

/**
 * Read the package of an installed app and check it against the consent on record. Refused before
 * any write, with the text of `refusals`, when the app is not installed, when its consent has the
 * old format, when the package no longer hashes to it, and, where the refusals say so, when the
 * package cannot be read.
 */
export async function consentedInstallation(
    service: AppService,
    id: string,
    refusals: IConsentRefusals,
    options: IConsentReadOptions = {},
): Promise<IConsentedInstallation> {
    const app = service.requireAppById(id);
    if (!app.values.installed) {
        throw new AppError('badData', refusals.notInstalled);
    }

    // A consent of the old format (bcrypt, or none at all) can never match, though the package may
    // not have changed. It gets its own refusal.
    const recorded = String(app.values.installationChecksum ?? '');
    if (!/^[0-9a-f]{64}$/.test(recorded)) {
        throw new AppError('invalidChecksum', refusals.legacyFormat);
    }

    // The consent is recorded under the installed version. A registration may move `version` ahead
    // without changing what was consented.
    const version = service.installedVersionOf(app);
    const unreadable = refusals.unreadable;
    const read = service.readInstallation(app, undefined, options);
    const { data: installation } = await (unreadable === undefined ? read : read.catch((error: unknown) => {
        throw new AppError('badData', unreadable(errorMessage(error)));
    }));
    if (!matchesInstallationChecksum(installation, version, recorded)) {
        const pending = await service.getPendingUpdate(id);
        throw new AppError('invalidChecksum', refusals.changed(pending?.version));
    }
    return { app, installation, version };
}
