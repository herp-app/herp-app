import type AppService from '../AppService.js';
import type App from '../model/App.js';
import type { IApp } from '../model/App.js';
import AppSchema from '../model/AppSchema.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import { persistApp } from '../model/appInstance.js';
import { setConfiguration } from '../../configurations/ConfigurationUtils.js';
import { selectMigrations } from '../configuration/applyAppMigrations.js';
import { appConfigurationChanges } from '../configuration/appConfigurationChanges.js';
import { installationChecksum } from '../package/consent.js';

/**
 * @file What installing this app would apply — and the consent that arms the install.
 *
 * The operator sees exactly this before agreeing, so the answer is also what the consent digest is
 * taken over: the install refuses anything that no longer hashes to what was shown here.
 */

/**
 * returns all information's of an installation process
 *
 * @param {string} id identification of an registered app
 * @return {*}  {App}
 * @memberof AppService
 */
export async function getInstallInfo(service: AppService, id: string) {
    const app = service.requireAppById(id);

    const { data: result } = await service.readInstallation(app);

    // Arming is for an app that can still be installed. On an installed one the recorded
    // checksum IS the consent — drift repair verifies against it, and looking at the install
    // info must not quietly replace what the operator once agreed to with whatever the package
    // says today.
    if (!app.values.installed) {
        const newApp = app.values;
        newApp.installationChecksum = installationChecksum(result, String(app.values.version ?? ''));

        await setConfiguration<IApp, AppSchema, App>(
            newApp,
            new AppSchema(),
            service.allApps,
            ms => ms.name === newApp.name && ms.bundle.toString() === newApp.bundle.toString(),
        );

        const changedApp = app.schema.build(newApp, app.values);
        await persistApp(changedApp.values);
    }

    // The review of an install shows no release notes. A note says what changed from the version
    // before, and a first install has no version before it. The notes belong to the review of an
    // update (`update/updateInfo.ts`), and the page of the app shows the note of the version that
    // runs. The raw notes are taken out after the checksum, which must keep hashing what the app
    // actually answered.
    const { releases: _releases, ...manifest } = result;
    return {
        ...manifest,
        releaseNotes: [],
        releaseImages: [],
        // A fresh installation applies no migration — the shipped configuration already is the
        // target state — and the review says what *will happen*, not what the package carries.
        migrations: [],
        changes: await appConfigurationChanges(result.configurations ?? [], app.bundle),
    };
}
