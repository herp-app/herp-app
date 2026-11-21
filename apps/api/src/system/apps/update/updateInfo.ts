import type App from '../model/App.js';
import type { IApp } from '../model/App.js';
import type AppService from '../AppService.js';
import AppError from '../AppError.js';
import AppSchema from '../model/AppSchema.js';
import Semver from 'semver';
import { persistApp } from '../model/appInstance.js';
import { setConfiguration } from '../../configurations/ConfigurationUtils.js';
import { selectMigrations } from '../configuration/applyAppMigrations.js';
import { appConfigurationChanges } from '../configuration/appConfigurationChanges.js';
import { selectReleases } from '../package/appReleases.js';
import { releaseImagesFor } from '../package/releaseImages.js';
import { installationChecksum } from '../package/consent.js';

/**
 * @file The review of a pending update: what the new package would apply. Reading the review also
 * stores the consent for it (`updateChecksum`), which `performUpdate` checks the package against.
 * It is kept apart from the consent of the installation, so looking at an update and leaving does
 * not overwrite the consent that was already given.
 */

/** What the update of this app would apply. Describes the new package, not the running app. */
export async function getUpdateInfo(service: AppService, id: string) {
    const app = service.requireAppById(id);
    const pending = await service.getPendingUpdate(id);
    if (!pending) {
        throw new AppError('badData', 'There is no newer version of this app to install.');
    }

    const { data: result, releaseImages } = await service.readInstallation(app);

    const newApp = app.values;
    newApp.updateChecksum = installationChecksum(result, pending.version);

    await setConfiguration<IApp, AppSchema, App>(
        newApp,
        new AppSchema(),
        service.allApps,
        ms => ms.name === newApp.name && ms.bundle.toString() === newApp.bundle.toString(),
    );

    const changedApp = app.schema.build(newApp, app.values);
    await persistApp(changedApp.values);

    // The same lower bound the update itself uses, so the review lists exactly the migrations the
    // update will run.
    const installedVersion = service.installedVersionOf(app) || undefined;
    const { releases, ...manifest } = result;
    const releaseNotes = selectReleases(releases, { from: installedVersion, to: pending.version });
    return {
        ...manifest,
        releaseNotes,
        releaseImages: releaseImagesFor(releaseNotes, releaseImages),
        // Only the migrations this update runs. An app ships its whole history.
        migrations: selectMigrations(
            (result.migrations ?? []).filter((migration) => Boolean(Semver.valid(migration.version))),
            { from: installedVersion, to: pending.version },
        ),
        version: pending.version,
        installedVersion,
        // Most of what a package delivers is already installed. This tells the operator what
        // really changes.
        changes: await appConfigurationChanges(result.configurations ?? [], app.bundle),
    };
}
