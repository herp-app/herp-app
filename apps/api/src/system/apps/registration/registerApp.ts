import type { IApp } from '../model/App.js';
import type AppService from '../AppService.js';
import type App from '../model/App.js';
import AppSchema from '../model/AppSchema.js';
import AppError from '../AppError.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import NodeTypeService from '../../workflows/engine/NodeTypeService.js';
import _ from 'lodash';
import { appBlocksIssues } from 'herp-blocks';
import { appUserEmail } from '../model/appUser.js';

/** What an app is allowed to change about itself by registering again. Everything outside this
 *  list belongs to the operator or to the core's own bookkeeping. */
const REGISTRATION_OWNED_FIELDS = ['label', 'description', 'version', 'host', 'port', 'endpoints', 'blocks'] as const;

/** What a *managed* app may still say. Its address is the core's — it assigned the alias and
 *  published the port — and its identity came out of the image before the container ran. What is
 *  left is what only a running process knows: the version that actually came up, the endpoints
 *  it serves and the document types it renders. */
const MANAGED_REGISTRATION_FIELDS = ['version', 'endpoints', 'blocks'] as const;

/**
 * @file An app reporting in, on every start.
 *
 * The one endpoint an app may reach without credentials — it cannot have any before it is
 * installed — so what a registration is allowed to say is deliberately small: the version that came
 * up, the endpoints the process offers and the document types it renders (its block registration,
 * checked here for names and shape). Everything the operator decided, and everything the core
 * worked out by reading the image itself, is never the app's to claim.
 *
 * The name is an app's identity — its files (`<name>.app.yml`, `<name>.appInstance.yml`) and its
 * user (`<name>@herp.app`) are named by it alone — so a first registration may not take a name the
 * core already knows, whatever bundle it names.
 *
 * Settings are never a registration's: the core takes an app's settings schema from its package
 * when the app is installed, updated or redeployed. Sidecars and their containers are never a
 * registration's either, nor whether the package ships features.
 *
 * An installed app has an api key, so from then on it has to sign its registration with it.
 *
 * The record is written through `service.persistRecord`, so the install mark of an install that
 * is still running does not reach the disk with a registration.
 */

/**
 * An app reporting in, on every start.
 *
 * This endpoint takes no authentication — it cannot, since an app that has never been
 * installed has no credentials to present. So what it is allowed to do has to be small, and it
 * has become smaller: it no longer creates an app the core manages. Those the core knows
 * before they run, having read their image and written their record itself; a registration only
 * tells it the two things it cannot know without the process running — which version came up,
 * and which tasks and workflow nodes that process offers.
 *
 * For an app the core does *not* run there is nothing else to go on, so an unknown one is
 * still created here, and a known one refreshed. Even then only what an app owns is taken
 * over: what the operator decided — `installed`, the consent checksums, the version the
 * configuration is at — is never the app's to claim.
 */
export async function registerApp(service: AppService, appConfiguration: IApp, signedBy?: string) {
    // The name ends up as a file name under configurations/system/apps, and this
    // endpoint takes no authentication — a name that could steer that path is refused outright.
    // Deliberately not the full manifest pattern: external apps predate it and re-register
    // with names it would refuse. What must never pass is a path.
    const name = String(appConfiguration.name ?? '');
    if (!name.trim() || /[/\\]|\.\./.test(name) || name.startsWith('.') || name.length > 64) {
        throw new AppError('badData', `"${name}" cannot be an app name.`);
    }

    // The block registration is stored as it comes, so it is checked before anything is taken:
    // its document types and own blocks carry this app's name, and every descriptor is in shape.
    if (appConfiguration.blocks !== undefined) {
        const issues = appBlocksIssues(appConfiguration.blocks, name);
        if (issues.length > 0) {
            throw new AppError('badData', `The block registration of "${name}" is refused: ${issues.slice(0, 5).join('; ')}.`);
        }
    }
    // An app that renders no documents says so with an empty registration. The core keeps nothing
    // for it then, so the record of such an app carries no empty key.
    const rendersNothing = appConfiguration.blocks !== undefined && appConfiguration.blocks.documentTypes.length === 0;
    const registration: IApp = rendersNothing ? _.omit(appConfiguration, 'blocks') as IApp : appConfiguration;

    const schema = new AppSchema();
    schema.forbidField("installed");
    schema.forbidField("installationChecksum");
    // What the configuration is at is the core's bookkeeping, never the app's claim.
    schema.forbidField("installedVersion");
    // The whole managed identity is the core's too: it wrote these fields after reading the
    // image itself. A registration claiming any of them is fabricating a record that looks
    // core-provisioned — with a containerId the operator's start/stop would then steer.
    schema.forbidField("managed");
    schema.forbidField("image");
    schema.forbidField("pullSource");
    schema.forbidField("configurationPath");
    schema.forbidField("containerId");
    schema.forbidField("containerStatus");
    schema.forbidField("alias");
    schema.forbidField("updateChecksum");
    schema.forbidField("icon");
    // The operator's grant to act as the user: written only from a consented package at install
    // and update. A refresh keeps the stored value — it is in neither list of owned fields.
    schema.forbidField("actAsUser");
    schema.forbidField("publicApiPrefix");
    // The core reads it from the app's package, never from what a process says about itself.
    schema.forbidField("settingsSchema");
    // The sidecars are the operator's consent and their containers are the core's. An app that
    // could claim them would run images nobody agreed to.
    schema.forbidField("sidecars");
    schema.forbidField("volumes");
    // Whether the consented package ships features: the core reads it from the package too.
    schema.forbidField("hasFeatures");
    schema.forbidField("sidecarsEnabled");
    schema.forbidField("sidecarContainers");

    const newApp = schema.build(registration);

    const existingAppArrayIndex = service.allApps.findIndex(
        (app) =>
            app.name === appConfiguration.name && app.bundle.toString() === appConfiguration.bundle,
    ); // name property has to be unique

    if (existingAppArrayIndex < 0) {
        // The name is the identity on disk and of the app's user, not name+bundle: a second record
        // under a taken name would replace the known app's record and instance files and share
        // its user. Compared without case — on a case-insensitive disk those files are one.
        const taken = service.allApps.find((app) => app.name.toLowerCase() === name.toLowerCase());
        if (taken) {
            throw new AppError('badData', `An app named "${taken.name}" already exists.`);
        }

        // A fresh registration may not claim the identity of an app the core already knows:
        // matching is by name+bundle, so a second record under an existing hid would shadow it
        // in every list and block the legitimate add of the managed app it belongs to.
        const claimedHid = newApp._hid.toString();
        if (service.allApps.some((app) => app._hid.toString() === claimedHid)) {
            throw new AppError('badData', `An app with the id ${claimedHid} already exists.`);
        }

        // Stored with the plain schema: the forbidding one above only sanitises the body. Kept on
        // the record, it would also drop what the core itself writes next — the consent the
        // review arms — and the app could not be installed before it registered a second time.
        const stored = new AppSchema().build(newApp.values);
        service.allApps.push(stored);
        await service.persistRecord(stored.values);
        return stored;
    }

    const existing = service.allApps[existingAppArrayIndex];

    // Once installed, the app holds its own api key, and the SDK signs with it. Without that
    // signature anybody who reaches this endpoint could move the app to another host, so the
    // core would send node calls, its users' requests and acting tokens there, or change the
    // node paths the core calls.
    if (existing.values.installed && signedBy !== appUserEmail(existing.values.name)) {
        throw new AppError('unauthorized', `"${existing.values.name}" is installed: it can only register again signed with its own api key.`);
    }

    // The app registered again — a restart, or the new container after an update. A managed
    // one may say less: the core gave it its address and pulled its image, so a registration
    // claiming otherwise is either wrong or someone else's.
    const owned = existing.values.managed ? MANAGED_REGISTRATION_FIELDS : REGISTRATION_OWNED_FIELDS;
    const refreshed: IApp = { ...existing.values };

    // An app installed before `installedVersion` existed re-registers with new code: the
    // record's current version is the last evidence of what the configuration is at. Stamp it
    // before the registration overwrites it — otherwise the migration range's lower bound
    // collapses to the new version and every migration is skipped without a trace.
    if (existing.values.installed && !existing.values.installedVersion
        && appConfiguration.version !== undefined
        && String(appConfiguration.version) !== String(existing.values.version ?? '')) {
        refreshed.installedVersion = String(existing.values.version ?? '');
    }

    for (const field of owned) {
        const value = registration[field];
        if (value !== undefined) {
            // The field union has differing value types, which narrows the assignment target to
            // `never`; the key is from a literal list, so writing through an index is safe.
            (refreshed as Record<string, unknown>)[field] = value;
        }
    }
    // The empty registration takes back what an earlier one said. A key left out would come back
    // from the stored record with the build below, null clears it.
    if (rendersNothing) {
        (refreshed as Record<string, unknown>).blocks = null;
    }

    const updatedApp = new AppSchema().build(refreshed, existing.values);
    service.allApps[existingAppArrayIndex] = updatedApp;
    await service.persistRecord(updatedApp.values);
    // When this registration ARRIVED — the candidate gate only trusts reports newer than the
    // candidate's start, not a version a deployed record already carried.
    service.noteRegistration(updatedApp._hid.toString(), Date.now());

    // The registration is the moment the new truth about an app's endpoints arrives — the
    // node palette follows it here, adding what the new code offers and dropping what it no
    // longer does, instead of waiting for the next install or restart.
    if (updatedApp.values.installed) {
        NodeTypeService.getInstance().registerAppNodeTypes();
    }

    return updatedApp;
}
