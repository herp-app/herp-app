import type AppService from '../AppService.js';
import { applyAppConfigurations } from './applyAppConfigurations.js';
import { validateAppConfigurations } from './validateAppConfigurations.js';
import { planDelivery, refuseProblemsOf, warnOfStrictLines } from './deliveryPlan.js';
import { consentedInstallation, type IConsentRefusals } from './consentedInstallation.js';
import { deliveryContextOf } from './coActivation.js';

/**
 * @file Drift repair: put the delivered configuration back the way the app delivered it.
 *
 * Somebody edited what an app shipped, and the way back should not require faking an update. The
 * package is read again and must hash to the consent on record under the installed version (the
 * gate in consentedInstallation.ts, which the later activation of features uses too) — the ensure
 * operations are idempotent, so re-applying what was already agreed to is safe by construction. A
 * package that no longer matches is an update's business, version bump and review included.
 *
 * The features: a reapply delivers the core and the features installed on this instance, and
 * nothing else (deliveryPlan, run 'reapply'). It switches no feature on, not even one whose objects
 * are already there, and no feature of another app. The lines of the strict reference check do not
 * stop it: the package was consented before, so they are written as warnings.
 */

/** The refusals of the consent gate for a reapply. */
const REAPPLY_REFUSALS: IConsentRefusals = {
    notInstalled: 'The app is not installed — install it instead.',
    // The package did not change, and saying it did would send the operator hunting a difference
    // that does not exist.
    legacyFormat: 'The consent on record predates the current integrity format, so nothing can be verified against it. '
        + 'The next reviewed update re-records it — drift repair works from then on.',
    changed: () => 'The package no longer matches what was installed. Raise the version and go through the update — '
        + 're-applying unreviewed content would bypass the consent the review records.',
};

/**
 * Re-apply the delivered configuration of an installed app, under the consent on record.
 *
 * Drift repair: somebody edited what an app delivered, and the way back to the delivered
 * state should not require faking an update. The package is read again and must hash to the
 * recorded consent — the ensure operations are idempotent, so re-applying what was already
 * agreed to is safe by construction. A package that no longer matches is refused: new content
 * is an update's business, version bump and review included.
 */
export async function reapplyConfiguration(service: AppService, id: string): Promise<{ reapplied: boolean }> {
    const { app, installation: response } = await consentedInstallation(service, id, REAPPLY_REFUSALS);

    // The core and the installed features, read from this instance once. A reapply switches on
    // nothing of another app, so its context locks no other app.
    const plan = await planDelivery(response, app.bundle, 'reapply', undefined, deliveryContextOf(service, app, 'review'));

    // The same gate the install and the update run before their first write: the checksum
    // proves the payload was consented to, not that the environment still satisfies it —
    // and drift repair's premise is that somebody edited exactly that environment.
    refuseProblemsOf(plan);
    await validateAppConfigurations(plan.configurations, app.bundle, { package: response.configurations });
    // The validation passed, so the reapply goes on with them.
    warnOfStrictLines(plan, String(app.values.label ?? app.name));

    await applyAppConfigurations(app, plan.configurations, undefined, { package: response.configurations });
    return { reapplied: true };
}
