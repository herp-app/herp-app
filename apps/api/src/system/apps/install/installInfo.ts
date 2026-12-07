import type AppService from '../AppService.js';
import type App from '../model/App.js';
import type { IApp } from '../model/App.js';
import AppSchema from '../model/AppSchema.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import { persistApp } from '../model/appInstance.js';
import { setConfiguration } from '../../configurations/ConfigurationUtils.js';
import { appConfigurationChanges } from '../configuration/appConfigurationChanges.js';
import { planDelivery, refuseProblemsOf } from '../configuration/deliveryPlan.js';
import { coActivationReviewsOf, deliveryContextOf } from '../configuration/coActivation.js';
import { installationChecksum } from '../package/consent.js';
import type { IAppReviewData } from 'herp-types';
import type { IDeliverySelection } from '../../features/deliverySelection.js';

/**
 * @file What installing this app would apply — and the consent that arms the install.
 *
 * The operator sees exactly this before agreeing, so the answer is also what the consent digest is
 * taken over: the install refuses anything that no longer hashes to what was shown here. The digest
 * is over the whole package, whatever features are chosen. A review the plan refuses stores no
 * consent.
 *
 * With features, the answer describes one run: the documents and changes of the selected units
 * only, as planDelivery selects them for an install with this choice, and the features of the
 * package with their state. Without a choice the features on by default are selected. A package
 * without features answers with no `features` key.
 *
 * What the units need: every requires entry of a feature says how it is met, the cores that declare
 * requires are listed under `requirements`, and the features of other apps the install switches on
 * first under `alsoActivates`, with the documents of each activation and their changes. Nothing of
 * another app is written. Each key is there only when it has something, so a package without
 * features and without requires answers as before.
 */

/**
 * The part of a review that only some packages have: the documents of the selected units and the
 * features with their state, for a package with features, and the cores that declare requires. A
 * package without features keeps its documents as delivered, which are the same documents, and has
 * no `features` key. Without a core that declares requires there is no `requirements` key.
 */
export function selectionOf(plan: Pick<IDeliverySelection, 'configurations' | 'features' | 'requirements'>): Pick<IAppReviewData, 'configurations' | 'features' | 'requirements'> {
    return {
        ...plan.features.length > 0 ? { configurations: plan.configurations, features: plan.features } : {},
        ...plan.requirements.length > 0 ? { requirements: plan.requirements } : {},
    };
}

/**
 * returns all information's of an installation process
 *
 * @param {string} id identification of an registered app
 * @param chosen the features the operator switches on. Left out, the features on by default
 *               are selected. A choice the package cannot deliver is refused as bad data.
 * @return {*}  {App}
 * @memberof AppService
 */
export async function getInstallInfo(service: AppService, id: string, chosen?: Array<string>) {
    const app = service.requireAppById(id);

    const { data: result } = await service.readInstallation(app);

    // What an install with this choice delivers. A refused review was never shown, so it arms
    // nothing: the refusal comes before the consent. The consent stays over the whole package.
    const plan = await planDelivery(result, app.bundle, 'install', chosen, deliveryContextOf(service, app, 'review'));
    refuseProblemsOf(plan);
    const alsoActivates = await coActivationReviewsOf(plan);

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
        // The selected units only, so changes[i] describes configurations[i].
        changes: await appConfigurationChanges(plan.configurations, app.bundle, undefined, { package: result.configurations }),
        ...selectionOf(plan),
        ...alsoActivates.length > 0 ? { alsoActivates } : {},
    };
}
