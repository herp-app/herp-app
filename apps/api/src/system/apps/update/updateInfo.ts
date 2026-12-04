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
import { planDelivery, refuseProblemsOf } from '../configuration/deliveryPlan.js';
import { coActivationReviewsOf, deliveryContextOf } from '../configuration/coActivation.js';
import { migrationsOfUnits } from '../../features/deliverySelection.js';
import { selectionOf } from '../install/installInfo.js';
import { selectReleases } from '../package/appReleases.js';
import { releaseImagesFor } from '../package/releaseImages.js';
import { installationChecksum } from '../package/consent.js';

/**
 * @file The review of a pending update: what the new package would apply. Reading the review also
 * stores the consent for it (`updateChecksum`), which `performUpdate` checks the package against.
 * It is kept apart from the consent of the installation, so looking at an update and leaving does
 * not overwrite the consent that was already given. The consent is over the whole package,
 * whatever features are chosen. A review the plan refuses stores no consent.
 *
 * With features, the answer describes one run: the documents, changes and migrations of the
 * selected units only, as planDelivery selects them for an update with this choice, and the features
 * of the new package with their state. A feature that is not installed shows as 'off', also when it
 * is new in this version: the core keeps no list of the features an older package offered. The
 * migrations are those of the core and of the features the update runs them for (plan.runFeatures):
 * the installed ones, those adopted because a whole object of theirs already lies on the instance,
 * and one marked deleted whose objects still lie live, never one chosen now. A package without
 * features answers with no `features` key.
 *
 * What the units need is answered as the review of an install answers it (installInfo.ts): the
 * resolved requires of every feature, `requirements` for the cores that declare requires, and
 * `alsoActivates` for the features of other apps the update switches on first. Each key is there
 * only when it has something.
 */

/**
 * What the update of this app would apply. Describes the new package, not the running app.
 * `chosen` is the choice of features the operator switches on. A choice the package cannot
 * deliver is refused as bad data.
 */
export async function getUpdateInfo(service: AppService, id: string, chosen?: Array<string>) {
    const app = service.requireAppById(id);
    const pending = await service.getPendingUpdate(id);
    if (!pending) {
        throw new AppError('badData', 'There is no newer version of this app to install.');
    }

    const { data: result, releaseImages } = await service.readInstallation(app);

    // What an update with this choice delivers. A refused review was never shown, so it arms
    // nothing: the refusal comes before the consent. The consent stays over the whole package.
    const plan = await planDelivery(result, app.bundle, 'update', chosen, deliveryContextOf(service, app, 'review'));
    refuseProblemsOf(plan);
    const alsoActivates = await coActivationReviewsOf(plan);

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
        // Only the migrations this update runs. An app ships its whole history, and a feature
        // that is off or chosen now runs none.
        migrations: migrationsOfUnits(
            selectMigrations(
                (result.migrations ?? []).filter((migration) => Boolean(Semver.valid(migration.version))),
                { from: installedVersion, to: pending.version },
            ),
            plan.runFeatures,
        ),
        version: pending.version,
        installedVersion,
        // Most of what a package delivers is already installed. This tells the operator what
        // really changes, for the selected units only, so changes[i] describes configurations[i].
        changes: await appConfigurationChanges(plan.configurations, app.bundle, undefined, { package: result.configurations }),
        ...selectionOf(plan),
        ...alsoActivates.length > 0 ? { alsoActivates } : {},
    };
}
